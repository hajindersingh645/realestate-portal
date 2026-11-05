import {
  LISTING_PURPOSES,
  LISTING_STATUSES,
  type ListingPurpose,
  type ListingStatus,
} from '@hanu/contracts';
import { Type, type Static, type TSchema } from 'typebox';

const Uuid = Type.String({ format: 'uuid' });
const Purpose = Type.Unsafe<ListingPurpose>(Type.String({ enum: [...LISTING_PURPOSES] }));
const Status = Type.Unsafe<ListingStatus>(Type.String({ enum: [...LISTING_STATUSES] }));
/** Money in minor units, as a string so bigints survive JSON. */
const Money = Type.String({ pattern: '^[1-9][0-9]{0,15}$' });
const AreaValue = Type.String({ pattern: '^[0-9]{1,8}(\\.[0-9]{1,2})?$' });
const Code = Type.String({ minLength: 1, maxLength: 40, pattern: '^[a-z0-9_]+$' });
const Count = (max: number) => Type.Integer({ minimum: 0, maximum: max });
const Feet = Type.Number({ exclusiveMinimum: 0, maximum: 100000 });

/** Fields by property kind. Anything a location page filters on is a real column instead. */
export const ATTRIBUTES: ReadonlyMap<string, TSchema> = new Map<string, TSchema>([
  [
    'flat',
    Type.Object(
      {
        floor: Type.Optional(Count(200)),
        totalFloors: Type.Optional(Count(200)),
        bathrooms: Type.Optional(Count(20)),
        balconies: Type.Optional(Count(20)),
        parking: Type.Optional(Count(20)),
        lift: Type.Optional(Type.Boolean()),
        facing: Type.Optional(Code),
        furnishing: Type.Optional(Code),
      },
      { additionalProperties: false },
    ),
  ],
  [
    'house',
    Type.Object(
      {
        totalFloors: Type.Optional(Count(20)),
        bathrooms: Type.Optional(Count(20)),
        parking: Type.Optional(Count(20)),
        gated: Type.Optional(Type.Boolean()),
        facing: Type.Optional(Code),
        furnishing: Type.Optional(Code),
      },
      { additionalProperties: false },
    ),
  ],
  [
    'plot',
    Type.Object(
      {
        frontageFt: Type.Optional(Feet),
        depthFt: Type.Optional(Feet),
        roadWidthFt: Type.Optional(Feet),
        corner: Type.Optional(Type.Boolean()),
        boundaryWall: Type.Optional(Type.Boolean()),
        facing: Type.Optional(Code),
      },
      { additionalProperties: false },
    ),
  ],
  [
    'commercial',
    Type.Object(
      {
        floor: Type.Optional(Count(200)),
        totalFloors: Type.Optional(Count(200)),
        washrooms: Type.Optional(Count(20)),
        parking: Type.Optional(Count(50)),
        frontageFt: Type.Optional(Feet),
        furnishing: Type.Optional(Code),
      },
      { additionalProperties: false },
    ),
  ],
]);

/** The whole listing as the seller writes it; `PUT` sends it again in full. */
export const ListingBody = Type.Object(
  {
    purpose: Purpose,
    propertyTypeId: Uuid,
    title: Type.String({ minLength: 10, maxLength: 120 }),
    description: Type.String({ minLength: 30, maxLength: 5000 }),
    price: Money,
    priceNegotiable: Type.Optional(Type.Boolean()),
    cityId: Uuid,
    localityId: Type.Optional(Uuid),
    projectName: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
    address: Type.Optional(Type.String({ minLength: 3, maxLength: 300 })),
    bedrooms: Type.Optional(Count(20)),
    areaValue: AreaValue,
    areaUnit: Code,
    attributes: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    amenities: Type.Optional(Type.Array(Code, { maxItems: 40, uniqueItems: true })),
    projectLicenseNumber: Type.Optional(Type.String({ minLength: 3, maxLength: 60 })),
  },
  { additionalProperties: false },
);
export type ListingInput = Static<typeof ListingBody>;

const Nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);
const Str = Type.String();

export const MyListingView = Type.Object({
  id: Str,
  status: Status,
  purpose: Purpose,
  propertyTypeId: Str,
  title: Str,
  slug: Str,
  description: Str,
  price: Str,
  priceNegotiable: Type.Boolean(),
  cityId: Str,
  localityId: Nullable(Str),
  projectName: Nullable(Str),
  address: Nullable(Str),
  bedrooms: Nullable(Type.Integer()),
  areaValue: Str,
  areaUnit: Str,
  areaNormalized: Str,
  attributes: Type.Record(Str, Type.Unknown()),
  amenities: Type.Array(Str),
  projectLicenseNumber: Nullable(Str),
  submittedAt: Nullable(Str),
  publishedAt: Nullable(Str),
  expiresAt: Nullable(Str),
  createdAt: Str,
  /** The latest staff reason, only while the listing is rejected. */
  rejectReason: Nullable(Str),
});
export type MyListing = Static<typeof MyListingView>;

export const MyListingPage = Type.Object({
  data: Type.Array(MyListingView),
  nextCursor: Nullable(Str),
});
export const IdParams = Type.Object({ id: Uuid });
export const CursorQuery = Type.Object({ cursor: Type.Optional(Type.String({ maxLength: 200 })) });
