import { EXCHANGES } from '@hanu/contracts';
import { assertExchanges, connectRabbit, createOutboxRelay } from '@hanu/service-kit';
import { buildApp, ordersConfig } from './app.js';
import { config } from './config.js';
import { reconcileOrders } from './modules/orders/index.js';
import { createBillingOrm } from './orm.js';

const orm = await createBillingOrm(config.databaseUrl, config.dbSchema);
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
await assertExchanges(connection, [EXCHANGES.billing]);
const relay = createOutboxRelay({
  orm,
  connection,
  onError: (error) => {
    app.log.error({ err: error }, 'messaging error');
  },
});
relay.start();

// Every 5 minutes: orders the webhook and the browser both missed. Safe on every instance.
async function reconcile(): Promise<void> {
  const onError = (error: unknown) => {
    app.log.error({ err: error }, 'reconciliation failed');
  };
  try {
    await reconcileOrders(orm.em.fork(), ordersConfig(config), onError);
  } catch (error) {
    onError(error);
  }
}
const reconcileTimer = setInterval(() => void reconcile(), 5 * 60 * 1000);

await app.listen({ port: config.port, host: '0.0.0.0' });

async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  app.log.info({ signal }, 'shutting down');
  clearInterval(reconcileTimer);
  await app.close();
  await relay.stop();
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
