import {
  createApp,
  registerAuth,
  sql,
  type App,
  type BlobStore,
  type Orm,
} from '@hanu/service-kit';
import type { ListingConfig } from './load-config.js';
import { registerListingRoutes } from './modules/listings/index.js';
import { registerMediaRoutes } from './modules/media/index.js';
import { registerEnquiryRoutes } from './modules/enquiries/index.js';
import { registerModerationRoutes } from './modules/moderation/index.js';
import { registerPublicRoutes } from './modules/public/index.js';

/** Health, readiness and the listing routes, one module at a time. */
export function buildApp(deps: { orm: Orm; config: ListingConfig; blob: BlobStore }): App {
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
    billingUrl: deps.config.billingInternalUrl,
    serviceName: deps.config.serviceName,
    blob: deps.blob,
    listings: {
      catalogUrl: deps.config.catalogInternalUrl,
      areaBaseUnit: deps.config.platform.areaBaseUnit,
    },
  });
  registerMediaRoutes(app, {
    orm: deps.orm,
    serviceName: deps.config.serviceName,
    blob: deps.blob,
  });
  registerModerationRoutes(app, {
    orm: deps.orm,
    billingUrl: deps.config.billingInternalUrl,
    serviceName: deps.config.serviceName,
    blob: deps.blob,
  });
  registerPublicRoutes(app, {
    orm: deps.orm,
    billingUrl: deps.config.billingInternalUrl,
    blob: deps.blob,
    identityUrl: deps.config.identityInternalUrl,
  });
  registerEnquiryRoutes(app, {
    orm: deps.orm,
    billingUrl: deps.config.billingInternalUrl,
    identityUrl: deps.config.identityInternalUrl,
    timezone: deps.config.platform.timezone,
  });
  return app;
}
