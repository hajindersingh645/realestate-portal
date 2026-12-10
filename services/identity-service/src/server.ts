import { EXCHANGES } from '@hanu/contracts';
import { assertExchanges, connectRabbit, createBlobStore } from '@hanu/service-kit';
import { buildApp } from './app.js';
import { config } from './config.js';
import { startMessaging } from './messaging.js';
import { reconcileLogos } from './modules/accounts/index.js';
import { createIdentityOrm } from './orm.js';

const orm = await createIdentityOrm(config.databaseUrl, config.dbSchema);
// Professional logos: private uploads, public copies while the account is approved.
const blob = createBlobStore(config.blob);
await blob.ensureContainers();
const app = buildApp({ orm, config, blob });

let stopping = false;
const connection = await connectRabbit(config.rabbitmqUrl, (reason) => {
  if (stopping) return;
  app.log.fatal(
    { err: reason },
    'RabbitMQ connection lost; exiting so the runtime restarts the service',
  );
  process.exit(1);
});
await assertExchanges(connection, [EXCHANGES.identity]);
const messaging = await startMessaging({
  orm,
  connection,
  onError: (error) => {
    app.log.error({ err: error }, 'messaging error');
  },
});
messaging.relay.start();

await app.listen({ port: config.port, host: '0.0.0.0' });

// Hourly: repair logo public copies a crash left out of step with the account status.
async function fixLogos(): Promise<void> {
  try {
    const fixed = await reconcileLogos(orm.em.fork(), blob);
    if (fixed > 0) app.log.info({ fixed }, 'logo publication reconciled');
  } catch (error) {
    app.log.error({ err: error }, 'logo job failed');
  }
}
void fixLogos();
const logoTimer = setInterval(() => void fixLogos(), 60 * 60 * 1000);

async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  app.log.info({ signal }, 'shutting down');
  clearInterval(logoTimer);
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
