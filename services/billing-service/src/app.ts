import {
  createApp,
  registerAuth,
  sql,
  type App,
  type BlobStore,
  type Orm,
} from '@hanu/service-kit';
import type { BillingConfig } from './load-config.js';
import { registerInvoiceRoutes } from './modules/invoices/index.js';
import { registerMandateRoutes } from './modules/mandates/index.js';
import { registerOrderRoutes } from './modules/orders/index.js';
import { registerRefundRoutes } from './modules/refunds/index.js';
import { registerCatalogueRoutes } from './modules/catalogue/index.js';
import { registerSettingRoutes } from './modules/settings/index.js';
import { registerWalletRoutes } from './modules/wallet/index.js';

/** Health, readiness and the billing routes, one module at a time. */
export function buildApp(deps: { orm: Orm; config: BillingConfig; blob: BlobStore }): App {
  const app = createApp({
    serviceName: deps.config.serviceName,
    logLevel: deps.config.logLevel,
    readyChecks: [
      async () => {
        await sql(deps.orm.em.fork(), 'select 1');
      },
    ],
  });
  registerAuth(app, { publicKeyPem: deps.config.jwtPublicKey });
  const routes = { orm: deps.orm, serviceName: deps.config.serviceName };
  registerCatalogueRoutes(app, routes);
  registerSettingRoutes(app, routes);
  registerWalletRoutes(app, routes);
  registerInvoiceRoutes(app, { orm: deps.orm, blob: deps.blob });
  registerOrderRoutes(app, { orm: deps.orm, orders: ordersConfig(deps.config) });
  registerRefundRoutes(app, {
    orm: deps.orm,
    config: ordersConfig(deps.config),
    serviceName: deps.config.serviceName,
  });
  registerMandateRoutes(app, {
    orm: deps.orm,
    ...(deps.config.razorpay === undefined ? {} : { razorpay: deps.config.razorpay }),
  });
  return app;
}

export function ordersConfig(config: BillingConfig) {
  return {
    ...(config.razorpay === undefined ? {} : { razorpay: config.razorpay }),
    leadUrl: config.leadInternalUrl,
    identityUrl: config.identityInternalUrl,
    currency: config.platform.currency,
    timezone: config.platform.timezone,
  };
}
