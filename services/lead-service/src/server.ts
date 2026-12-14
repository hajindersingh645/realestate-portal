import { EXCHANGES } from '@hanu/contracts';
import { assertExchanges, connectRabbit } from '@hanu/service-kit';
import { buildApp } from './app.js';
import { config } from './config.js';
import { startMessaging } from './messaging.js';
import { refundApprovedDisputes } from './modules/disputes/index.js';
import { sweepPendingUnlocks } from './modules/leads/index.js';
import { expireRequirements } from './modules/moderation/index.js';
import { createLeadOrm } from './orm.js';

const orm = await createLeadOrm(config.databaseUrl, config.dbSchema);
const app = buildApp({ orm, config });

let stopping = false;
const connection = await connectRabbit(config.rabbitmqUrl, (reason) => {
  if (stopping) return;
  app.log.fatal(
    { err: reason },
    'RabbitMQ connection lost; exiting so the runtime restarts the service',
  );
  process.exit(1);
});
await assertExchanges(connection, [EXCHANGES.lead, EXCHANGES.identity]);
const messaging = await startMessaging({
  orm,
  connection,
  serviceName: config.serviceName,
  onError: (error) => {
    app.log.error({ err: error }, 'messaging error');
  },
});
messaging.relay.start();

// Hourly: live requirements past their expiry leave the public list. Safe on every instance.
async function expire(): Promise<void> {
  try {
    const n = await expireRequirements(orm.em.fork());
    if (n > 0) app.log.info({ expired: n }, 'requirements expired');
  } catch (error) {
    app.log.error({ err: error }, 'expiry job failed');
  }
}
void expire();
const expiryTimer = setInterval(() => void expire(), 60 * 60 * 1000);

// Every minute: unlocks whose charge was never confirmed, and refunds of approved disputes.
async function sweep(): Promise<void> {
  const onError = (error: unknown) => {
    app.log.error({ err: error }, 'unlock sweep or dispute refund failed');
  };
  try {
    await sweepPendingUnlocks(
      orm.em.fork(),
      { billingUrl: config.billingInternalUrl, identityUrl: config.identityInternalUrl },
      config.serviceName,
      onError,
    );
    // Approved disputes whose lead has not been refunded yet.
    await refundApprovedDisputes(orm.em.fork(), config.billingInternalUrl, onError);
  } catch (error) {
    onError(error);
  }
}
const sweepTimer = setInterval(() => void sweep(), 60 * 1000);

await app.listen({ port: config.port, host: '0.0.0.0' });

async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  app.log.info({ signal }, 'shutting down');
  clearInterval(expiryTimer);
  clearInterval(sweepTimer);
  await app.close();
  await messaging.stop();
  await connection.close();
  await orm.close();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  app.log.fatal({ err: reason }, 'unhandled rejection');
  process.exit(1);
});
process.on('uncaughtException', (error) => {
  app.log.fatal({ err: error }, 'uncaught exception');
  process.exit(1);
});
