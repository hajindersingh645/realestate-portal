import { LOOKUP_GROUPS, type LookupGroup } from '@hanu/contracts';
import { ErrorBody, type App, type Orm } from '@hanu/service-kit';
import { Type } from 'typebox';
import { lookupStates } from './lookups.service.js';

const Query = Type.Object({
  group: Type.Unsafe<LookupGroup>({ type: 'string', enum: [...LOOKUP_GROUPS] }),
});
const Response = Type.Object({
  data: Type.Array(
    Type.Object({
      code: Type.String(),
      label: Type.String(),
      isActive: Type.Boolean(),
      meta: Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Null()]),
    }),
  ),
});

/** Asked by other services. `public` here; the gateway refuses every `/internal` path. */
export function registerLookupInternalRoutes(app: App, deps: { orm: Orm }): void {
  app.get(
    '/internal/lookups',
    {
      config: { public: true },
      schema: { querystring: Query, response: { 200: Response, 400: ErrorBody } },
    },
    async (request) => ({ data: await lookupStates(deps.orm.em.fork(), request.query.group) }),
  );
}
