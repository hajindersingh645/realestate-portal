import { ErrorBody, type App, type Orm } from '@hanu/service-kit';
import { Type } from 'typebox';
import { conversionsForCity } from './unit-conversions.service.js';

/** Asked by other services. `public` here; the gateway refuses every `/internal` path. */
export function registerUnitConversionInternalRoutes(app: App, deps: { orm: Orm }): void {
  app.get(
    '/internal/unit-conversions',
    {
      config: { public: true },
      schema: {
        querystring: Type.Object({ cityId: Type.String({ format: 'uuid' }) }),
        response: {
          200: Type.Object({
            data: Type.Array(Type.Object({ unitCode: Type.String(), factor: Type.Number() })),
          }),
          400: ErrorBody,
        },
      },
    },
    async (request) => ({
      data: await conversionsForCity(deps.orm.em.fork(), request.query.cityId),
    }),
  );
}
