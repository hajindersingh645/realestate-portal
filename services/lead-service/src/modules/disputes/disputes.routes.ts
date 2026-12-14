import { actorOf, ErrorBody, UnauthorizedError, type App, type Orm } from '@hanu/service-kit';
import { Timeline } from '../pipeline/index.js';
import * as s from './disputes.schemas.js';
import {
  addDisputeEntry,
  decideDispute,
  getDisputeForStaff,
  listDisputesForStaff,
  raiseDispute,
  takeDispute,
} from './disputes.service.js';

const MODERATE = 'admin.lead.moderate';

const errors = {
  400: ErrorBody,
  401: ErrorBody,
  403: ErrorBody,
  404: ErrorBody,
  409: ErrorBody,
  503: ErrorBody,
};

/** Disputed leads (§7.6): professionals raise them here; staff work them in the admin. */
export function registerDisputeRoutes(
  app: App,
  deps: { orm: Orm; catalogUrl: string; serviceName: string },
): void {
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

  app.get(
    '/lead/admin/disputes',
    {
      config: { permission: MODERATE },
      schema: { querystring: s.ListQuery, response: { 200: s.List, ...errors } },
    },
    async (request) => await listDisputesForStaff(em(), request.query),
  );
  app.get(
    '/lead/admin/disputes/:id',
    {
      config: { permission: MODERATE },
      schema: { params: s.Params, response: { 200: s.Case, ...errors } },
    },
    async (request) => await getDisputeForStaff(em(), request.params.id),
  );
  app.post(
    '/lead/admin/disputes/:id/take',
    {
      config: { permission: MODERATE },
      schema: { params: s.Params, response: { 200: s.Case, ...errors } },
    },
    async (request) =>
      await takeDispute(em(), actorOf(request, deps.serviceName), request.params.id),
  );
  app.post(
    '/lead/admin/disputes/:id/entries',
    {
      config: { permission: MODERATE },
      schema: { params: s.Params, body: s.EntryBody, response: { 200: s.Case, ...errors } },
    },
    async (request) =>
      await addDisputeEntry(
        em(),
        deps.catalogUrl,
        actorOf(request, deps.serviceName),
        request.params.id,
        request.body,
      ),
  );
  app.post(
    '/lead/admin/disputes/:id/decide',
    {
      config: { permission: 'admin.lead.dispute.decide' },
      schema: { params: s.Params, body: s.DecideBody, response: { 200: s.Case, ...errors } },
    },
    async (request) =>
      await decideDispute(
        em(),
        deps.catalogUrl,
        actorOf(request, deps.serviceName),
        request.params.id,
        request.body,
      ),
  );
}
