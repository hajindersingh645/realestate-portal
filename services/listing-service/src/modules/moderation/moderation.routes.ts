import {
  actorOf,
  ErrorBody,
  UnauthorizedError,
  type App,
  type BlobStore,
  type Orm,
} from '@hanu/service-kit';
import { Type } from 'typebox';
import { MyListingView } from '../listings/index.js';
import {
  Counts,
  CountsQuery,
  DecisionBody,
  FlagList,
  FlagsQuery,
  IdParams,
  MediaParams,
  StaffPage,
  StaffQuery,
  StaffView,
} from './moderation.schemas.js';
import {
  countListingsForStaff,
  decideListing,
  getListingForStaff,
  listFlags,
  listListingsForStaff,
  readMediaForStaff,
  refreshListing,
  resolveFlag,
} from './moderation.service.js';

const ERRORS = {
  400: ErrorBody,
  401: ErrorBody,
  403: ErrorBody,
  402: ErrorBody,
  404: ErrorBody,
  409: ErrorBody,
};
const MODERATE = { permission: 'admin.listing.moderate' };

/** Staff review of listings and duplicate flags, and the seller's refresh of an expired listing. */
export function registerModerationRoutes(
  app: App,
  deps: { orm: Orm; serviceName: string; blob: BlobStore; billingUrl: string },
): void {
  const em = () => deps.orm.em.fork();

  app.get(
    '/listing/admin/listings',
    {
      config: MODERATE,
      schema: { querystring: StaffQuery, response: { 200: StaffPage, ...ERRORS } },
    },
    async (request) => await listListingsForStaff(em(), request.query),
  );

  app.get(
    '/listing/admin/listings/counts',
    {
      config: MODERATE,
      schema: { querystring: CountsQuery, response: { 200: Counts, ...ERRORS } },
    },
    async (request) => await countListingsForStaff(em(), request.query.q),
  );

  app.get(
    '/listing/admin/listings/:id',
    { config: MODERATE, schema: { params: IdParams, response: { 200: StaffView, ...ERRORS } } },
    async (request) => await getListingForStaff(em(), request.params.id),
  );

  app.post(
    '/listing/admin/listings/:id/decision',
    {
      config: MODERATE,
      schema: { params: IdParams, body: DecisionBody, response: { 200: StaffView, ...ERRORS } },
    },
    async (request) =>
      await decideListing(
        em(),
        deps.blob,
        deps.billingUrl,
        actorOf(request, deps.serviceName),
        request.params.id,
        request.body.action,
        request.body.reason,
      ),
  );

  app.get(
    '/listing/admin/listings/:id/media/:mediaId',
    {
      config: MODERATE,
      schema: { params: MediaParams, response: { 200: Type.Unknown(), ...ERRORS } },
    },
    async (request, reply) => {
      const file = await readMediaForStaff(
        em(),
        deps.blob,
        request.params.id,
        request.params.mediaId,
      );
      return await reply
        .header('content-type', file.contentType)
        .header('cache-control', 'private, no-store')
        .send(file.body);
    },
  );

  app.get(
    '/listing/admin/flags',
    {
      config: MODERATE,
      schema: { querystring: FlagsQuery, response: { 200: FlagList, ...ERRORS } },
    },
    async (request) => await listFlags(em(), request.query.status ?? 'open'),
  );

  app.post(
    '/listing/admin/flags/:id/resolve',
    { config: MODERATE, schema: { params: IdParams, response: { 204: Type.Null(), ...ERRORS } } },
    async (request, reply) => {
      await resolveFlag(em(), actorOf(request, deps.serviceName), request.params.id);
      return await reply.status(204).send(null);
    },
  );

  app.post(
    '/listing/listings/mine/:id/refresh',
    {
      config: { permission: 'listing.manage_own' },
      schema: { params: IdParams, response: { 200: MyListingView, ...ERRORS } },
    },
    async (request) => {
      if (request.auth === undefined) throw new UnauthorizedError();
      return await refreshListing(
        em(),
        deps.blob,
        deps.billingUrl,
        request.auth,
        actorOf(request, deps.serviceName),
        request.params.id,
      );
    },
  );
}
