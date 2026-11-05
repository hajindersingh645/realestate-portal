import { createApp, registerAuth, sql, type App, type Orm } from '@hanu/service-kit';
import type { ListingConfig } from './load-config.js';
import { registerListingRoutes } from './modules/listings/index.js';

/** Health, readiness and the listing routes, one module at a time. */
export function buildApp(deps: { orm: Orm; config: ListingConfig }): App {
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
  registerListingRoutes(app, {
    orm: deps.orm,
    serviceName: deps.config.serviceName,
    listings: {
      catalogUrl: deps.config.catalogInternalUrl,
      areaBaseUnit: deps.config.platform.areaBaseUnit,
    },
  });
  return app;
}
