import { LISTING_MEDIA_KINDS, type ListingMediaKind } from '@hanu/contracts';
import {
  actorOf,
  ErrorBody,
  UnauthorizedError,
  type App,
  type BlobStore,
  type Orm,
} from '@hanu/service-kit';
import { Type } from 'typebox';
import { getMyListing, type Seller } from '../listings/index.js';
import { addMedia, listMedia, readMyMedia, removeMedia, reorderMedia } from './media.service.js';

/** The hard ceiling for one upload; the `listing.media.maxBytes` setting can only be lower. */
const MAX_UPLOAD = 10 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const Uuid = Type.String({ format: 'uuid' });
const Params = Type.Object({ id: Uuid });
const MediaParams = Type.Object({ id: Uuid, mediaId: Uuid });
const Media = Type.Object({
  id: Type.String(),
  kind: Type.String(),
  contentType: Type.String(),
  sort: Type.Integer(),
});
const ERRORS = { 400: ErrorBody, 401: ErrorBody, 403: ErrorBody, 404: ErrorBody, 409: ErrorBody };

export function registerMediaRoutes(
  app: App,
  deps: { orm: Orm; serviceName: string; blob: BlobStore },
): void {
  const em = () => deps.orm.em.fork();
  const seller = (caller: Seller | undefined): Seller => {
    if (caller === undefined) throw new UnauthorizedError();
    return caller;
  };
  // The image is the request body; its real type is checked from the bytes.
  app.addContentTypeParser(
    IMAGE_TYPES,
    { parseAs: 'buffer', bodyLimit: MAX_UPLOAD },
    (_r, body, done) => {
      done(null, body);
    },
  );

  app.post(
    '/listing/listings/mine/:id/media',
    {
      bodyLimit: MAX_UPLOAD,
      config: { permission: 'listing.manage_own' },
      schema: {
        params: Params,
        querystring: Type.Object({
          kind: Type.Unsafe<ListingMediaKind>(Type.String({ enum: [...LISTING_MEDIA_KINDS] })),
        }),
        response: { 201: Media, ...ERRORS, 413: ErrorBody },
      },
    },
    async (request, reply) => {
      if (!Buffer.isBuffer(request.body)) {
        return await reply.status(400).send({
          error: { code: 'VALIDATION', message: 'body must be a JPEG, PNG or WebP image' },
        });
      }
      const saved = await addMedia(
        em(),
        deps.blob,
        seller(request.auth),
        actorOf(request, deps.serviceName),
        request.params.id,
        request.query.kind,
        request.body,
      );
      return await reply.status(201).send(saved);
    },
  );

  app.get(
    '/listing/listings/mine/:id/media',
    {
      config: { permission: 'listing.manage_own' },
      schema: {
        params: Params,
        response: { 200: Type.Object({ data: Type.Array(Media) }), ...ERRORS },
      },
    },
    async (request) => {
      await getMyListing(em(), seller(request.auth), request.params.id);
      return { data: await listMedia(em(), request.params.id) };
    },
  );

  app.get(
    '/listing/listings/mine/:id/media/:mediaId',
    {
      config: { permission: 'listing.manage_own' },
      schema: { params: MediaParams, response: { 200: Type.Unknown(), ...ERRORS } },
    },
    async (request, reply) => {
      const file = await readMyMedia(
        em(),
        deps.blob,
        seller(request.auth),
        request.params.id,
        request.params.mediaId,
      );
      return await reply
        .header('content-type', file.contentType)
        .header('cache-control', 'private, no-store')
        .send(file.body);
    },
  );

  app.delete(
    '/listing/listings/mine/:id/media/:mediaId',
    {
      config: { permission: 'listing.manage_own' },
      schema: { params: MediaParams, response: { 204: Type.Null(), ...ERRORS } },
    },
    async (request, reply) => {
      await removeMedia(
        em(),
        deps.blob,
        seller(request.auth),
        actorOf(request, deps.serviceName),
        request.params.id,
        request.params.mediaId,
      );
      return await reply.status(204).send(null);
    },
  );

  app.put(
    '/listing/listings/mine/:id/media/order',
    {
      config: { permission: 'listing.manage_own' },
      schema: {
        params: Params,
        body: Type.Object(
          { ids: Type.Array(Uuid, { minItems: 1, maxItems: 40, uniqueItems: true }) },
          { additionalProperties: false },
        ),
        response: { 200: Type.Object({ data: Type.Array(Media) }), ...ERRORS },
      },
    },
    async (request) => ({
      data: await reorderMedia(
        em(),
        deps.blob,
        seller(request.auth),
        actorOf(request, deps.serviceName),
        request.params.id,
        request.body.ids,
      ),
    }),
  );
}
