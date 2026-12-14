import { ErrorBody, UnauthorizedError, type App, type Orm } from '@hanu/service-kit';
import { Timeline } from '../pipeline/index.js';
import * as s from './disputes.schemas.js';
import { raiseDispute } from './disputes.service.js';

const errors = {
  400: ErrorBody,
  401: ErrorBody,
  403: ErrorBody,
  404: ErrorBody,
  409: ErrorBody,
  503: ErrorBody,
};

/** Disputed leads (§7.6): professionals raise them here; staff work them in the admin. */
export function registerDisputeRoutes(app: App, deps: { orm: Orm; catalogUrl: string }): void {
  const em = () => deps.orm.em.fork();

  app.post(
    '/lead/my-leads/:id/dispute',
    {
      config: { permission: 'lead.manage_pipeline' },
      schema: { params: s.Params, body: s.RaiseBody, response: { 200: Timeline, ...errors } },
    },
    async (request) => {
      if (request.auth === undefined) throw new UnauthorizedError();
      return await raiseDispute(
        em(),
        deps.catalogUrl,
        request.auth,
        request.params.id,
        request.body,
      );
    },
  );
}
