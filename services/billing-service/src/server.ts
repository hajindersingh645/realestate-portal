import { EXCHANGES, ROUTING_KEYS, type InvoiceIssuedPayload } from '@hanu/contracts';
import {
  assertExchanges,
  connectRabbit,
  createBlobStore,
  createOutboxRelay,
  subscribe,
} from '@hanu/service-kit';
import { buildApp, ordersConfig } from './app.js';
import { config } from './config.js';
import { renderMissingInvoices, storeInvoicePdf } from './modules/invoices/index.js';
import { reconcileOrders } from './modules/orders/index.js';
import { createBillingOrm } from './orm.js';

const orm = await createBillingOrm(config.databaseUrl, config.dbSchema);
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
await assertExchanges(connection, [EXCHANGES.billing]);
const relay = createOutboxRelay({
  orm,
  connection,
  onError: (error) => {
    app.log.error({ err: error }, 'messaging error');
  },
});
relay.start();
const invoices = await subscribe<InvoiceIssuedPayload>({
  orm,
  connection,
  queue: 'billing-service.invoice.render',
  exchange: EXCHANGES.billing,
  keys: [ROUTING_KEYS.invoiceIssued],
  handler: async (envelope, em) => {
    await storeInvoicePdf(em, blob, config.platform.timezone, envelope.payload.invoiceId);
  },
  onError: (error) => {
    app.log.error({ err: error }, 'messaging error');
  },
});

// Every 5 minutes: orders the webhook and the browser both missed, and invoices without a PDF. Safe on every instance.
async function reconcile(): Promise<void> {
  const onError = (error: unknown) => {
    app.log.error({ err: error }, 'reconciliation failed');
  };
  try {
    await reconcileOrders(orm.em.fork(), ordersConfig(config), onError);
    await renderMissingInvoices(orm.em.fork(), blob, config.platform.timezone, onError);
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
  await invoices.close();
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
