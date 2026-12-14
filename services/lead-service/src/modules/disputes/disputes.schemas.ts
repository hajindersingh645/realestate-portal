import { Type } from 'typebox';

export const Params = Type.Object({ id: Type.String({ format: 'uuid' }) });
export const RaiseBody = Type.Object({
  reasonCode: Type.String({ minLength: 1, maxLength: 40 }),
  detail: Type.Optional(Type.String({ maxLength: 1000 })),
});

const Str = Type.String();
const Nullable = Type.Union([Type.String(), Type.Null()]);
export const ListQuery = Type.Object({
  status: Type.Optional(
    Type.Unsafe<string>({
      type: 'string',
      enum: ['open', 'investigating', 'approved', 'rejected'],
    }),
  ),
  cursor: Type.Optional(Type.String({ maxLength: 200 })),
});
export const EntryBody = Type.Object({
  actionCode: Type.String({ minLength: 1, maxLength: 40 }),
  note: Type.Optional(Type.String({ maxLength: 1000 })),
});
export const DecideBody = Type.Object({
  outcomeCode: Type.String({ minLength: 1, maxLength: 40 }),
  note: Type.String({ minLength: 3, maxLength: 1000, pattern: '\\S' }),
});
const RowFields = {
  id: Str,
  unlockId: Str,
  requirementId: Str,
  accountId: Str,
  reasonCode: Str,
  status: Str,
  parentDisputeId: Nullable,
  createdAt: Str,
};
export const List = Type.Object({
  data: Type.Array(Type.Object(RowFields)),
  nextCursor: Nullable,
});
export const Case = Type.Object({
  ...RowFields,
  raisedByUserId: Nullable,
  detail: Nullable,
  outcomeCode: Nullable,
  decidedBy: Nullable,
  decidedAt: Nullable,
  decisionNote: Nullable,
  unlockStatus: Str,
  unlockedAt: Str,
  buyerFakeCount: Type.Integer(),
  entries: Type.Array(
    Type.Object({ actorUserId: Str, actionCode: Str, note: Nullable, createdAt: Str }),
  ),
  stages: Type.Array(Type.Object({ stage: Str, note: Nullable, createdAt: Str })),
});
