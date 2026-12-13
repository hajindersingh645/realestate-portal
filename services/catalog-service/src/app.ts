import {
  createApp,
  registerAuth,
  sql,
  type App,
  type Orm,
  type ServiceConfig,
} from '@hanu/service-kit';
import { registerCategoryRoutes } from './modules/categories/index.js';
import { registerContentBlockRoutes } from './modules/content-blocks/index.js';
import {
  registerLocationInternalRoutes,
  registerLocationRoutes,
} from './modules/locations/index.js';
import { registerLookupInternalRoutes, registerLookupRoutes } from './modules/lookups/index.js';
import { registerPageRoutes, registerSeoRoutes } from './modules/pages/index.js';
import {
  registerPropertyTypeInternalRoutes,
  registerPropertyTypeRoutes,
} from './modules/property-types/index.js';
import { registerReferenceRoutes } from './modules/reference/index.js';
import {
  registerUnitConversionInternalRoutes,
  registerUnitConversionRoutes,
} from './modules/unit-conversions/index.js';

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
  registerLookupRoutes(app, { orm: deps.orm, serviceName: deps.config.serviceName });
  registerPropertyTypeRoutes(app, { orm: deps.orm, serviceName: deps.config.serviceName });
  registerLocationRoutes(app, { orm: deps.orm, serviceName: deps.config.serviceName });
  registerUnitConversionRoutes(app, { orm: deps.orm, serviceName: deps.config.serviceName });
  registerReferenceRoutes(app, { orm: deps.orm, platform: deps.config.platform });
  registerPageRoutes(app, { orm: deps.orm });
  registerCategoryRoutes(app, { orm: deps.orm, serviceName: deps.config.serviceName });
  registerSeoRoutes(app, { orm: deps.orm, serviceName: deps.config.serviceName });
  registerContentBlockRoutes(app, {
    orm: deps.orm,
    serviceName: deps.config.serviceName,
    platform: deps.config.platform,
  });
  registerLocationInternalRoutes(app, { orm: deps.orm });
  registerLookupInternalRoutes(app, { orm: deps.orm });
  registerPropertyTypeInternalRoutes(app, { orm: deps.orm });
  registerUnitConversionInternalRoutes(app, { orm: deps.orm });
  return app;
}
