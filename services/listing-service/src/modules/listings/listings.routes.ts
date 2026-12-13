import {
  actorOf,
  ErrorBody,
  UnauthorizedError,
  type App,
  type BlobStore,
  type Orm,
} from '@hanu/service-kit';
import { Type } from 'typebox';
import {
  CursorQuery,
  IdParams,
  ListingBody,
  MyListingPage,
  MyListingView,
} from './listings.schemas.js';
import {
  createListing,
  deleteListing,
  getMyListing,
  listMyListings,
  submitListing,
  updateListing,
  type ListingDeps,
  type Seller,
} from './listings.service.js';

const ERRORS = {
  400: ErrorBody,
  401: ErrorBody,
  403: ErrorBody,
  402: ErrorBody,
  404: ErrorBody,
  409: ErrorBody,
};

/** The seller's own listings: professionals by account, private owners by user. */
export function registerListingRoutes(
  app: App,
  deps: {
    orm: Orm;
    serviceName: string;
    blob: BlobStore;
    billingUrl: string;
    listings: ListingDeps;
  },
): void {
  const em = () => deps.orm.em.fork();
  const seller = (caller: Seller | undefined): Seller => {
    if (caller === undefined) throw new UnauthorizedError();
    return caller;
  };

  app.post(
    '/listing/listings',
    {
      config: { permission: 'listing.create' },
      schema: { body: ListingBody, response: { 201: MyListingView, ...ERRORS, 503: ErrorBody } },
    },
    async (request, reply) => {
      const created = await createListing(
        em(),
        seller(request.auth),
        actorOf(request, deps.serviceName),
        deps.listings,
        request.body,
      );
      return await reply.status(201).send(created);
    },
  );

  app.get(
    '/listing/listings/mine',
    {
      config: { permission: 'listing.manage_own' },
      schema: { querystring: CursorQuery, response: { 200: MyListingPage, ...ERRORS } },
    },
    async (request) => await listMyListings(em(), seller(request.auth), request.query.cursor),
  );

  app.get(
    '/listing/listings/mine/:id',
    {
      config: { permission: 'listing.manage_own' },
      schema: { params: IdParams, response: { 200: MyListingView, ...ERRORS } },
    },
    async (request) => await getMyListing(em(), seller(request.auth), request.params.id),
  );

  app.put(
    '/listing/listings/mine/:id',
    {
      config: { permission: 'listing.manage_own' },
      schema: {
        params: IdParams,
        body: ListingBody,
        response: { 200: MyListingView, ...ERRORS, 503: ErrorBody },
      },
    },
    async (request) =>
      await updateListing(
        em(),
        deps.blob,
        seller(request.auth),
        actorOf(request, deps.serviceName),
        deps.listings,
        request.params.id,
        request.body,
      ),
  );

  app.post(
    '/listing/listings/mine/:id/submit',
    {
      config: { permission: 'listing.manage_own' },
      schema: { params: IdParams, response: { 200: MyListingView, ...ERRORS } },
    },
    async (request) =>
      await submitListing(
        em(),
        deps.billingUrl,
        seller(request.auth),
        actorOf(request, deps.serviceName),
        request.params.id,
      ),
  );

  app.delete(
    '/listing/listings/mine/:id',
    {
      config: { permission: 'listing.manage_own' },
      schema: { params: IdParams, response: { 204: Type.Null(), ...ERRORS } },
    },
    async (request, reply) => {
      await deleteListing(em(), seller(request.auth), request.params.id);
      return await reply.status(204).send(null);
    },
  );
}
