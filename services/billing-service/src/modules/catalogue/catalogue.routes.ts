import { actorOf, ErrorBody, type App, type Orm } from '@hanu/service-kit';
import * as s from './catalogue.schemas.js';
import * as service from './catalogue.service.js';

const PERMISSION = 'admin.billing.manage';
const errors = { 400: ErrorBody, 401: ErrorBody, 403: ErrorBody, 404: ErrorBody, 409: ErrorBody };

/** Plans and point packs: what is on sale (public), and what staff manage. */
export function registerCatalogueRoutes(app: App, deps: { orm: Orm; serviceName: string }): void {
  const em = () => deps.orm.em.fork();

  app.get(
    '/plans',
    { config: { public: true }, schema: { response: { 200: s.PublicPlans } } },
    async () => ({ data: await service.listPlans(em()) }),
  );
  app.get(
    '/point-packs',
    { config: { public: true }, schema: { response: { 200: s.PublicPacks } } },
    async () => ({ data: await service.listPacks(em()) }),
  );

  app.get(
    '/admin/plans',
    { config: { permission: PERMISSION }, schema: { response: { 200: s.StaffPlans, ...errors } } },
    async () => ({ data: await service.listPlansForStaff(em()) }),
  );
  app.post(
    '/admin/plans',
    {
      config: { permission: PERMISSION },
      schema: { body: s.PlanBody, response: { 201: s.StaffPlan, ...errors } },
    },
    async (request, reply) => {
      const actor = actorOf(request, deps.serviceName);
      return await reply
        .status(201)
        .send(await service.createPlanVersion(em(), actor, request.body));
    },
  );
  app.post(
    '/admin/plans/:id/prices',
    {
      config: { permission: PERMISSION },
      schema: {
        params: s.IdParams,
        body: s.NewPriceBody,
        response: { 200: s.StaffPlan, ...errors },
      },
    },
    async (request) =>
      await service.setPlanPrice(
        em(),
        actorOf(request, deps.serviceName),
        request.params.id,
        request.body,
      ),
  );
  app.patch(
    '/admin/plans/:id',
    {
      config: { permission: PERMISSION },
      schema: {
        params: s.IdParams,
        body: s.PlanActiveBody,
        response: { 200: s.StaffPlan, ...errors },
      },
    },
    async (request) =>
      await service.setPlanActive(
        em(),
        actorOf(request, deps.serviceName),
        request.params.id,
        request.body.isActive,
      ),
  );

  app.get(
    '/admin/point-packs',
    { config: { permission: PERMISSION }, schema: { response: { 200: s.StaffPacks, ...errors } } },
    async () => ({ data: await service.listPacksForStaff(em()) }),
  );
  app.post(
    '/admin/point-packs',
    {
      config: { permission: PERMISSION },
      schema: { body: s.PackBody, response: { 201: s.StaffPack, ...errors } },
    },
    async (request, reply) => {
      const actor = actorOf(request, deps.serviceName);
      return await reply
        .status(201)
        .send(await service.createPackForStaff(em(), actor, request.body));
    },
  );
  app.post(
    '/admin/point-packs/:id/retire',
    {
      config: { permission: PERMISSION },
      schema: { params: s.IdParams, response: { 200: s.StaffPack, ...errors } },
    },
    async (request) =>
      await service.retirePack(em(), actorOf(request, deps.serviceName), request.params.id),
  );
}
