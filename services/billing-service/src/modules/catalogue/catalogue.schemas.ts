import { ACCOUNT_TYPES } from '@hanu/contracts';
import { Type } from 'typebox';

export const Amount = Type.String({ pattern: '^[1-9][0-9]{0,14}$' });
const Count = Type.Integer({ minimum: 0, maximum: 1_000_000 });
const Interval = Type.Unsafe<'monthly' | 'quarterly' | 'yearly'>({
  type: 'string',
  enum: ['monthly', 'quarterly', 'yearly'],
});
const AccountTypeName = Type.Unsafe<(typeof ACCOUNT_TYPES)[number]>({
  type: 'string',
  enum: [...ACCOUNT_TYPES],
});
const Limits = Type.Object({ leadUnlocks: Count, activeListings: Count });
const PriceBody = Type.Object({ interval: Interval, amount: Amount });

export const IdParams = Type.Object({ id: Type.String({ format: 'uuid' }) });

export const PlanBody = Type.Object({
  code: Type.String({ pattern: '^[a-z][a-z0-9_]{1,30}$' }),
  name: Type.String({ minLength: 1, maxLength: 60 }),
  accountTypes: Type.Array(AccountTypeName, { minItems: 1, uniqueItems: true }),
  limits: Limits,
  sort: Type.Optional(Count),
  prices: Type.Array(PriceBody, { minItems: 1, maxItems: 3 }),
});
export const NewPriceBody = PriceBody;
export const PlanActiveBody = Type.Object({ isActive: Type.Boolean() });
export const PackBody = Type.Object({
  points: Type.Integer({ minimum: 1, maximum: 10_000_000 }),
  price: Amount,
});

const planFields = {
  id: Type.String(),
  code: Type.String(),
  name: Type.String(),
  accountTypes: Type.Array(Type.String()),
  limits: Limits,
  sort: Type.Integer(),
  prices: Type.Array(
    Type.Object({ id: Type.String(), interval: Type.String(), amount: Type.String() }),
  ),
};
const packFields = { id: Type.String(), points: Type.Integer(), price: Type.String() };

export const PublicPlans = Type.Object({ data: Type.Array(Type.Object(planFields)) });
export const StaffPlan = Type.Object({
  ...planFields,
  version: Type.Integer(),
  isCurrent: Type.Boolean(),
  isActive: Type.Boolean(),
});
export const StaffPlans = Type.Object({ data: Type.Array(StaffPlan) });
export const PublicPacks = Type.Object({ data: Type.Array(Type.Object(packFields)) });
export const StaffPack = Type.Object({ ...packFields, isActive: Type.Boolean() });
export const StaffPacks = Type.Object({ data: Type.Array(StaffPack) });
