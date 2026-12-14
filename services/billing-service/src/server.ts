import {
  EXCHANGES,
  ROUTING_KEYS,
  type InvoiceIssuedPayload,
  type AccountDecisionPayload,
  type LeadStageReachedPayload,
} from '@hanu/contracts';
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
import { cancelForAccount } from './modules/mandates/index.js';
import { reconcileRefunds } from './modules/refunds/index.js';
import { creditStageReward } from './modules/rewards/index.js';
import { reconcileOrders, renewSubscriptions } from './modules/orders/index.js';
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

// Stage rewards (§7.5): pays nothing while `points.stageRewards` is empty.
const rewards = await subscribe<LeadStageReachedPayload>({
  orm,
  connection,
  queue: 'billing-service.lead.stage.reached',
  exchange: EXCHANGES.lead,
  keys: [ROUTING_KEYS.leadStageReached],
  handler: async (envelope, em) => {
    await creditStageReward(em, config.platform.timezone, envelope.payload);
  },
  onError: (error) => {
    app.log.error({ err: error }, 'messaging error');
  },
});

// A suspended account is never debited.
const suspensions = await subscribe<AccountDecisionPayload>({
  orm,
  connection,
  queue: 'billing-service.account.suspended',
  exchange: EXCHANGES.identity,
  keys: [ROUTING_KEYS.accountSuspended],
  handler: async (envelope, em) => {
    await cancelForAccount(em, envelope.payload.accountId);
  },
  onError: (error) => {
    app.log.error({ err: error }, 'messaging error');
  },
});

// Hourly, so a restart cannot skip a day. Does nothing unless the renewal mode is `auto`.
async function renew(): Promise<void> {
  const onError = (error: unknown) => {
    app.log.error({ err: error }, 'renewal failed');
  };
  try {
    await renewSubscriptions(orm.em.fork(), ordersConfig(config), onError);
  } catch (error) {
    onError(error);
  }
}
const renewTimer = setInterval(() => void renew(), 60 * 60 * 1000);

// Every 5 minutes: orders and refunds the webhook and the browser both missed, and invoices without a PDF. Safe on every instance.
async function reconcile(): Promise<void> {
  const onError = (error: unknown) => {
    app.log.error({ err: error }, 'reconciliation failed');
  };
  try {
    await reconcileOrders(orm.em.fork(), ordersConfig(config), onError);
    await reconcileRefunds(orm.em.fork(), ordersConfig(config), onError);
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
  clearInterval(renewTimer);
  await suspensions.close();
  await rewards.close();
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
