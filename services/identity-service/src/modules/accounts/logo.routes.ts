import {
  ErrorBody,
  UnauthorizedError,
  ValidationError,
  type App,
  type BlobStore,
  type Orm,
} from '@hanu/service-kit';
import { Type } from 'typebox';
import { putLogo, removeLogo } from './logo.service.js';

/** The hard ceiling for a logo upload. */
const MAX_LOGO = 2 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const ERRORS = { 400: ErrorBody, 401: ErrorBody, 404: ErrorBody, 413: ErrorBody };

/** The account owner's logo. It shows publicly only while the account is approved. */
export function registerLogoRoutes(app: App, deps: { orm: Orm; blob: BlobStore }): void {
  app.addContentTypeParser(
    IMAGE_TYPES,
    { parseAs: 'buffer', bodyLimit: MAX_LOGO },
    (_r, body, done) => {
      done(null, body);
    },
  );

  app.put(
    '/accounts/me/logo',
    {
      bodyLimit: MAX_LOGO,
      config: { authenticated: true },
      schema: {
        response: {
          200: Type.Object({ logoUrl: Type.Union([Type.String(), Type.Null()]) }),
          ...ERRORS,
        },
      },
    },
    async (request) => {
      if (request.auth === undefined) throw new UnauthorizedError();
      if (!Buffer.isBuffer(request.body)) {
        throw new ValidationError('body Upload a JPEG, PNG or WebP image');
      }
      return await putLogo(deps.orm.em.fork(), deps.blob, request.auth.userId, request.body);
    },
  );

  app.delete(
    '/accounts/me/logo',
    {
      config: { authenticated: true },
      schema: { response: { 204: Type.Null(), ...ERRORS } },
    },
    async (request, reply) => {
      if (request.auth === undefined) throw new UnauthorizedError();
      await removeLogo(deps.orm.em.fork(), deps.blob, request.auth.userId);
      return await reply.status(204).send(null);
    },
  );
}
