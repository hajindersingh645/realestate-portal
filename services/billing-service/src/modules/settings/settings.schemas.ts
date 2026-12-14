import { Type, type TSchema } from 'typebox';
import { Amount } from '../catalogue/index.js';

const Points = Type.Integer({ minimum: 1, maximum: 10_000_000 });
const Line = Type.String({ minLength: 1, maxLength: 300 });

const Registration = Type.Object({
  legalName: Line,
  address: Line,
  stateCode: Type.String({ pattern: '^[0-9]{2}$' }),
  gstin: Type.String({ pattern: '^[0-9]{2}[A-Z0-9]{13}$' }),
  pan: Type.String({ pattern: '^[A-Z]{5}[0-9]{4}[A-Z]$' }),
  sac: Type.String({ pattern: '^[0-9]{4,8}$' }),
  /** Kept short so `PP/26-27/000001` stays within GST's 16 characters. */
  invoicePrefix: Type.String({ pattern: '^[A-Z0-9]{1,2}$' }),
  isDefault: Type.Boolean(),
});

/** The settings billing owns, and what each value may be. */
export const SETTING_VALUES = new Map<string, TSchema>([
  ['requirement.fee', Amount],
  ['points.unlockCost', Points],
  ['points.listingCost', Points],
  ['points.validityMonths', Type.Integer({ minimum: 1, maximum: 60 })],
  [
    'tax',
    Type.Object({
      ratePercent: Type.Integer({ minimum: 0, maximum: 28 }),
      splitWithinState: Type.Boolean(),
    }),
  ],
  ['seller.registrations', Type.Array(Registration, { minItems: 1, maxItems: 40 })],
  [
    'points.stageRewards',
    Type.Object(
      {
        contacted: Type.Optional(Points),
        interested: Type.Optional(Points),
        site_visit: Type.Optional(Points),
        negotiation: Type.Optional(Points),
        closed: Type.Optional(Points),
      },
      { additionalProperties: false },
    ),
  ],
  ['points.rewardMonthlyCap', Type.Integer({ minimum: 0, maximum: 1_000_000 })],
  ['subscription.renewalMode', Type.Union([Type.Literal('manual'), Type.Literal('auto')])],
]);

export const SettingParams = Type.Object({
  key: Type.Unsafe<string>({ type: 'string', enum: [...SETTING_VALUES.keys()] }),
});
export const SettingBody = Type.Object({ value: Type.Unknown() });
export const SettingView = Type.Object({ key: Type.String(), value: Type.Unknown() });
export const SettingList = Type.Object({ data: Type.Array(SettingView) });
