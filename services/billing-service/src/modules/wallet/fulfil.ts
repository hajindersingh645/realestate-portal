import { getSetting, sql, uuidv7, type Em } from '@hanu/service-kit';

/*
 * What a paid order gives. Both run inside `markPaid`'s transaction, from the copy of the item
 * taken at order time, so a later price or plan change does not alter what was bought.
 */

/** A new paid period, starting where the account's last one ends. */
export async function startSubscription(
  tx: Em,
  input: {
    accountId: string;
    orderId: string;
    planPriceId: string;
    months: number;
    limits: { leadUnlocks: number; activeListings: number };
  },
): Promise<void> {
  await sql(
    tx,
    `insert into subscriptions (id, account_id, plan_price_id, order_id, status, period_start, period_end, limits)
     select ?, ?, ?, ?, 'active', t.start, t.start + make_interval(months => ?), ?::jsonb
       from (select greatest(now(), coalesce(max(period_end), now())) as start
               from subscriptions where account_id = ? and status = 'active') t`,
    [
      uuidv7(),
      input.accountId,
      input.planPriceId,
      input.orderId,
      input.months,
      JSON.stringify(input.limits),
      input.accountId,
    ],
  );
}

export async function creditPurchase(
  tx: Em,
  input: { accountId: string; orderId: string; points: number },
): Promise<void> {
  const months = await getSetting<number>(tx, 'points.validityMonths');
  const lot = uuidv7();
  await sql(
    tx,
    `insert into point_lots (id, account_id, points_total, points_remaining, expires_at, order_id)
     values (?, ?, ?, ?, now() + make_interval(months => ?), ?)`,
    [lot, input.accountId, input.points, input.points, months, input.orderId],
  );
  await sql(
    tx,
    `insert into point_ledger (id, account_id, lot_id, delta, reason)
     values (?, ?, ?, ?, 'purchase')`,
    [uuidv7(), input.accountId, lot, input.points],
  );
}
