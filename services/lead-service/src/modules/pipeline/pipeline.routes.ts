import { ErrorBody, UnauthorizedError, type App, type Orm } from '@hanu/service-kit';
import * as s from './pipeline.schemas.js';
import { addNote, getLead, leadsOfRequirement, recordStage } from './pipeline.service.js';

const PIPELINE = 'lead.manage_pipeline';
const errors = {
  400: ErrorBody,
  401: ErrorBody,
  403: ErrorBody,
  404: ErrorBody,
  409: ErrorBody,
  503: ErrorBody,
};

/** Where an unlocked lead has got to, and the account's own notes on it. */
export function registerPipelineRoutes(
  app: App,
  deps: { orm: Orm; identityUrl: string; catalogUrl: string; serviceName: string },
): void {
  const em = () => deps.orm.em.fork();

  app.get(
    '/lead/my-leads/:id',
    {
      config: { permission: PIPELINE },
      schema: { params: s.Params, response: { 200: s.Timeline, ...errors } },
    },
    async (request) => {
      if (request.auth === undefined) throw new UnauthorizedError();
      return await getLead(em(), request.auth, request.params.id);
    },
  );
  app.post(
    '/lead/my-leads/:id/stage',
    {
      config: { permission: PIPELINE },
      schema: { params: s.Params, body: s.StageBody, response: { 200: s.Timeline, ...errors } },
    },
    async (request) => {
      if (request.auth === undefined) throw new UnauthorizedError();
      return await recordStage(
        em(),
        deps.catalogUrl,
        deps.serviceName,
        request.auth,
        request.params.id,
        request.body,
      );
    },
  );
  app.post(
    '/lead/my-leads/:id/notes',
    {
      config: { permission: PIPELINE },
      schema: { params: s.Params, body: s.NoteBody, response: { 200: s.Timeline, ...errors } },
    },
    async (request) => {
      if (request.auth === undefined) throw new UnauthorizedError();
      return await addNote(em(), request.auth, request.params.id, request.body.body);
    },
  );

  app.get(
    '/lead/admin/requirements/:id/leads',
    {
      config: { permission: 'admin.lead.moderate' },
      schema: { params: s.Params, response: { 200: s.StaffLeads, ...errors } },
    },
    async (request) => await leadsOfRequirement(em(), deps.identityUrl, request.params.id),
  );
}
