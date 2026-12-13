import {
  createApp,
  registerAuth,
  sql,
  type App,
  type Orm,
  type ServiceConfig,
} from '@hanu/service-kit';
import { registerCatalogueRoutes } from './modules/catalogue/index.js';
import { registerSettingRoutes } from './modules/settings/index.js';
import { registerWalletRoutes } from './modules/wallet/index.js';

/** Health, readiness and the billing routes, one module at a time. */
export function buildApp(deps: { orm: Orm; config: ServiceConfig }): App {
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
  return app;
}
