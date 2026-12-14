import {
  ConflictError,
  ForbiddenError,
  getSetting,
  internalGet,
  NotFoundError,
  sql,
  type Em,
} from '@hanu/service-kit';

import type { MandateRequest } from '../mandates/index.js';

export interface Buyer {
  userId: string;
  accountId?: string;
  accountStatus?: string;
}

export interface BillingDetails {
  name: string;
  address: string;
  stateCode: string;
  gstin?: string;
}

export type OrderInput = { billingDetails: BillingDetails } & (
  | { type: 'subscription'; planPriceId: string; autoRenew?: MandateRequest }
  | { type: 'point_pack'; packId: string }
  | { type: 'requirement_fee'; requirementId: string }
);

export interface Priced {
  item: Record<string, unknown>;
  referenceId: string | null;
  accountId: string | null;
  total: bigint;
}

/** What the order is for: the thing that must match when a key is sent again. */
export function itemId(input: OrderInput): string {
  if (input.type === 'subscription') return input.planPriceId;
  return input.type === 'point_pack' ? input.packId : input.requirementId;
}

/** Net and GST of a price that already includes the tax, in whole minor units. */
export function splitTax(total: bigint, ratePercent: number): { amount: bigint; tax: bigint } {
  const whole = 100n + BigInt(ratePercent);
  const amount = (total * 100n + whole / 2n) / whole;
  return { amount, tax: total - amount };
}

const MONTHS = new Map([
  ['monthly', 1],
  ['quarterly', 3],
  ['yearly', 12],
]);

function approvedAccount(buyer: Buyer): string {
  if (buyer.accountId === undefined || buyer.accountStatus !== 'approved') {
    throw new ForbiddenError('Only an approved professional account can buy this');
  }
  return buyer.accountId;
}

/** Priced from billing's own rows. The client names what it buys, never what it costs. */
export async function price(
  em: Em,
  urls: { leadUrl: string; identityUrl: string },
  buyer: Buyer,
  input: OrderInput,
): Promise<Priced> {
  const id = itemId(input);
  if (input.type === 'subscription') {
    const accountId = approvedAccount(buyer);
    const [row] = await sql<{
      name: string;
      interval: string;
      amount: string;
      limits: unknown;
      accountTypes: string[];
    }>(
      em,
      `select p.name, pp."interval", pp.amount::text as amount, p.limits,
              p.account_types as "accountTypes"
         from plan_prices pp join plans p on p.id = pp.plan_id
        where pp.id = ? and pp.is_active and p.is_active and p.is_current`,
      [id],
    );
    if (row === undefined) throw new NotFoundError('That plan is not on sale');
    const { data } = await internalGet<{ data: { type: string }[] }>(
      urls.identityUrl,
      `/internal/accounts?ids=${accountId}`,
    );
    if (!row.accountTypes.includes(data[0]?.type ?? '')) {
      throw new ForbiddenError('That plan is not sold to your account type');
    }
    return {
      item: {
        type: input.type,
        id,
        name: `${row.name} plan (${row.interval})`,
        unitAmount: row.amount,
        months: MONTHS.get(row.interval),
        limits: row.limits,
      },
      referenceId: null,
      accountId,
      total: BigInt(row.amount),
    };
  }
  if (input.type === 'point_pack') {
    const accountId = approvedAccount(buyer);
    const [row] = await sql<{ points: number; price: string }>(
      em,
      'select points, price::text as price from point_packs where id = ? and is_active',
      [id],
    );
    if (row === undefined) throw new NotFoundError('That point pack is not on sale');
    return {
      item: {
        type: input.type,
        id,
        name: `${String(row.points)} points`,
        unitAmount: row.price,
        points: row.points,
      },
      referenceId: null,
      accountId,
      total: BigInt(row.price),
    };
  }
  const requirement = await internalGet<{ buyerId: string; status: string }>(
    urls.leadUrl,
    `/internal/requirements/${id}`,
  );
  if (requirement.buyerId !== buyer.userId) throw new NotFoundError('Requirement not found');
  if (requirement.status !== 'pending_payment') {
    throw new ConflictError('This requirement is not waiting for payment');
  }
  const fee = await getSetting<string>(em, 'requirement.fee');
  return {
    item: { type: input.type, id, name: 'Requirement posting fee', unitAmount: fee },
    referenceId: id,
    accountId: null,
    total: BigInt(fee),
  };
}
