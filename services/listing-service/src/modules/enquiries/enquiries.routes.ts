import { ErrorBody, UnauthorizedError, type App, type Orm } from '@hanu/service-kit';
import { Type, type TSchema } from 'typebox';
import { listMyEnquiries, sendEnquiry } from './enquiries.service.js';

const Str = Type.String();
const Nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);
const EnquiryProps = { id: Str, listingId: Str, message: Str, createdAt: Str };
const ERRORS = { 400: ErrorBody, 401: ErrorBody, 403: ErrorBody, 404: ErrorBody, 409: ErrorBody };

export function registerEnquiryRoutes(
  app: App,
  deps: { orm: Orm; identityUrl: string; billingUrl: string; timezone: string },
): void {
  const em = () => deps.orm.em.fork();

  app.post(
    '/listing/listings/:id/enquiries',
    {
      config: { permission: 'listing.enquire' },
      schema: {
        params: Type.Object({ id: Type.String({ format: 'uuid' }) }),
        body: Type.Object(
          { message: Type.String({ minLength: 1, maxLength: 1000, pattern: '\\S' }) },
          { additionalProperties: false },
        ),
        response: { 201: Type.Object(EnquiryProps), ...ERRORS },
      },
    },
    async (request, reply) => {
      if (request.auth === undefined) throw new UnauthorizedError();
      const enquiry = await sendEnquiry(
        em(),
        deps.billingUrl,
        request.auth.userId,
        request.params.id,
        request.body.message,
        deps.timezone,
      );
      return await reply.status(201).send(enquiry);
    },
  );

  app.get(
    '/listing/enquiries/mine',
    {
      config: { permission: 'listing.manage_own' },
      schema: {
        querystring: Type.Object({ cursor: Type.Optional(Type.String({ maxLength: 200 })) }),
        response: {
          200: Type.Object({
            data: Type.Array(
              Type.Object({
                ...EnquiryProps,
                listingTitle: Str,
                buyerName: Nullable(Str),
                buyerPhone: Nullable(Str),
              }),
            ),
            nextCursor: Nullable(Str),
            contactsUnavailable: Type.Boolean(),
          }),
          ...ERRORS,
        },
      },
    },
    async (request) => {
      if (request.auth === undefined) throw new UnauthorizedError();
      return await listMyEnquiries(em(), deps.identityUrl, request.auth, request.query.cursor);
    },
  );
}
