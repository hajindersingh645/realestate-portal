import { LISTING_PURPOSES } from '@hanu/contracts';
import {
  CountView,
  ErrorBody,
  UuidList,
  type App,
  type BlobStore,
  type Orm,
} from '@hanu/service-kit';
import { Type, type TSchema } from 'typebox';
import { countPublicListings, getPublicListing, listPublicListings } from './public.service.js';

const Uuid = Type.String({ format: 'uuid' });
const Str = Type.String();
const Nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);
const Money = Type.String({ pattern: '^[0-9]{1,18}$' });

const Query = Type.Object({
  cityId: Type.Optional(Uuid),
  localityId: Type.Optional(Uuid),
  propertyTypeId: Type.Optional(Uuid),
  propertyTypeIds: Type.Optional(UuidList),
  purpose: Type.Optional(Type.Unsafe<string>(Type.String({ enum: [...LISTING_PURPOSES] }))),
  priceMin: Type.Optional(Money),
  priceMax: Type.Optional(Money),
  bedrooms: Type.Optional(Type.Integer({ minimum: 0, maximum: 20 })),
  areaMin: Type.Optional(Type.Number({ minimum: 0 })),
  areaMax: Type.Optional(Type.Number({ minimum: 0 })),
  sellerKind: Type.Optional(Type.Union([Type.Literal('account'), Type.Literal('owner')])),
  cursor: Type.Optional(Type.String({ maxLength: 200 })),
});
const CountQuery = Type.Omit(Query, ['cursor']);

const CardProps = {
  id: Str,
  slug: Str,
  title: Str,
  purpose: Str,
  propertyTypeId: Str,
  cityId: Str,
  localityId: Nullable(Str),
  price: Str,
  priceNegotiable: Type.Boolean(),
  bedrooms: Nullable(Type.Integer()),
  areaValue: Str,
  areaUnit: Str,
  areaNormalized: Str,
  sellerKind: Str,
  publishedAt: Str,
  coverUrl: Nullable(Str),
};
const Page = Type.Object({ data: Type.Array(Type.Object(CardProps)), nextCursor: Nullable(Str) });
const Detail = Type.Object({
  ...CardProps,
  description: Str,
  projectName: Nullable(Str),
  address: Nullable(Str),
  attributes: Type.Record(Str, Type.Unknown()),
  amenities: Type.Array(Str),
  projectLicenseNumber: Nullable(Str),
  expiresAt: Str,
  photos: Type.Array(Type.Object({ url: Str, kind: Str })),
  seller: Type.Object({ kind: Str, slug: Nullable(Str), displayName: Nullable(Str) }),
  enquiries: Type.Boolean(),
});

/** For the public site: live listings only. The response schemas drop anything not listed. */
export function registerPublicRoutes(
  app: App,
  deps: { orm: Orm; blob: BlobStore; identityUrl: string; billingUrl: string },
): void {
  app.get(
    '/listing/listings',
    {
      config: { public: true },
      schema: { querystring: Query, response: { 200: Page, 400: ErrorBody } },
    },
    async (request) => await listPublicListings(deps.orm.em.fork(), deps.blob, request.query),
  );

  // A static path wins over `/:slug` in Fastify's router, whatever the order.
  app.get(
    '/listing/listings/count',
    {
      config: { public: true },
      schema: { querystring: CountQuery, response: { 200: CountView, 400: ErrorBody } },
    },
    async (request) => await countPublicListings(deps.orm.em.fork(), request.query),
  );

  app.get(
    '/listing/listings/:slug',
    {
      config: { public: true },
      schema: {
        params: Type.Object({ slug: Type.String({ pattern: '^[a-z0-9-]{1,200}$' }) }),
        response: { 200: Detail, 400: ErrorBody, 404: ErrorBody },
      },
    },
    async (request) =>
      await getPublicListing(
        deps.orm.em.fork(),
        deps.blob,
        deps.identityUrl,
        deps.billingUrl,
        request.params.slug,
      ),
  );
}
