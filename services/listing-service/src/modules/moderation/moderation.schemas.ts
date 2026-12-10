import { LISTING_DECISIONS, LISTING_STATUSES, type ListingStatus } from '@hanu/contracts';
import { Type, type TSchema } from 'typebox';
import { MyListingView } from '../listings/index.js';

const Uuid = Type.String({ format: 'uuid' });
const Str = Type.String();
const Nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);
const Status = Type.Unsafe<ListingStatus>(Type.String({ enum: [...LISTING_STATUSES] }));

export const IdParams = Type.Object({ id: Uuid });
export const MediaParams = Type.Object({ id: Uuid, mediaId: Uuid });

export const StaffQuery = Type.Object({
  status: Type.Optional(Status),
  q: Type.Optional(Type.String({ maxLength: 100 })),
  cursor: Type.Optional(Type.String({ maxLength: 200 })),
});
export const CountsQuery = Type.Object({ q: Type.Optional(Type.String({ maxLength: 100 })) });

const Row = Type.Object({
  id: Str,
  status: Status,
  title: Str,
  purpose: Str,
  propertyTypeId: Str,
  cityId: Str,
  sellerKind: Str,
  accountId: Nullable(Str),
  createdBy: Str,
  openFlags: Type.Integer(),
  submittedAt: Nullable(Str),
  createdAt: Str,
});
export const StaffPage = Type.Object({ data: Type.Array(Row), nextCursor: Nullable(Str) });
export const Counts = Type.Record(Str, Type.Integer());

export const StaffView = Type.Object({
  ...MyListingView.properties,
  sellerKind: Str,
  accountId: Nullable(Str),
  createdBy: Str,
  media: Type.Array(Type.Object({ id: Str, kind: Str, contentType: Str, sort: Type.Integer() })),
  transitions: Type.Array(
    Type.Object({
      fromStatus: Nullable(Str),
      toStatus: Str,
      reason: Nullable(Str),
      actorUserId: Nullable(Str),
      createdAt: Str,
    }),
  ),
  flags: Type.Array(
    Type.Object({
      id: Str,
      kind: Str,
      matchedListingId: Nullable(Str),
      status: Str,
      createdAt: Str,
    }),
  ),
});

export const DecisionBody = Type.Object(
  {
    action: Type.Unsafe<(typeof LISTING_DECISIONS)[number]>(
      Type.String({ enum: [...LISTING_DECISIONS] }),
    ),
    reason: Type.Optional(Type.String({ maxLength: 500 })),
  },
  { additionalProperties: false },
);

export const FlagsQuery = Type.Object({
  status: Type.Optional(Type.Union([Type.Literal('open'), Type.Literal('resolved')])),
});
export const FlagList = Type.Array(
  Type.Object({
    id: Str,
    listingId: Str,
    kind: Str,
    matchedListingId: Nullable(Str),
    createdAt: Str,
  }),
);
