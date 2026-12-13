import { Type } from 'typebox';

const Uuid = Type.String({ format: 'uuid' });
const Key = Type.String({ pattern: '^[A-Za-z0-9:_-]{1,100}$' });

export const ChargeBody = Type.Object({
  idempotencyKey: Key,
  accountId: Uuid,
  action: Type.Unsafe<'lead.unlock' | 'listing.activation'>({
    type: 'string',
    enum: ['lead.unlock', 'listing.activation'],
  }),
  referenceId: Uuid,
});
export const KeyParams = Type.Object({ key: Key });
export const AccountParams = Type.Object({ accountId: Uuid });
export const GrantBody = Type.Object({
  id: Uuid,
  points: Type.Integer({ minimum: 1, maximum: 1_000_000 }),
  reason: Type.String({ minLength: 3, maxLength: 300 }),
});

export const ChargeResult = Type.Object({
  status: Type.String(),
  source: Type.Optional(Type.String()),
  reason: Type.Optional(Type.String()),
});
export const Entitlements = Type.Object({
  subscribed: Type.Boolean(),
  activeListings: Type.Integer(),
});
export const Wallet = Type.Object({
  balance: Type.Integer(),
  subscription: Type.Union([
    Type.Object({
      planName: Type.String(),
      periodEnd: Type.String(),
      leadUnlocks: Type.Integer(),
      leadUnlocksLeft: Type.Integer(),
      activeListings: Type.Integer(),
    }),
    Type.Null(),
  ]),
  ledger: Type.Array(
    Type.Object({
      id: Type.String(),
      delta: Type.Integer(),
      reason: Type.String(),
      createdAt: Type.String(),
    }),
  ),
});
