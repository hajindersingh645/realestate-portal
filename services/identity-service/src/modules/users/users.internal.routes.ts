import { ErrorBody, UuidListQuery, type App, type Orm } from '@hanu/service-kit';
import { Type } from 'typebox';
import { getUserForService, lookupUsers } from './users.service.js';

const Params = Type.Object({ id: Type.String({ format: 'uuid' }) });
const Response = Type.Object({
  id: Type.String(),
  name: Type.String(),
  phone: Type.String(),
  registeredAs: Type.String(),
  status: Type.String(),
});

/** Asked by other services. `public` here; the gateway refuses every `/internal` path. */
export function registerUserInternalRoutes(app: App, deps: { orm: Orm }): void {
  app.get(
    '/internal/users/:id',
    {
      config: { public: true },
      schema: { params: Params, response: { 200: Response, 400: ErrorBody, 404: ErrorBody } },
    },
    async (request) => await getUserForService(deps.orm.em.fork(), request.params.id),
  );

  app.get(
    '/internal/users',
    {
      config: { public: true },
      schema: {
        querystring: UuidListQuery,
        response: {
          200: Type.Object({
            data: Type.Array(
              Type.Object({ id: Type.String(), name: Type.String(), phone: Type.String() }),
            ),
          }),
          400: ErrorBody,
        },
      },
    },
    async (request) => ({
      data: await lookupUsers(deps.orm.em.fork(), request.query.ids.split(',')),
    }),
  );
}
