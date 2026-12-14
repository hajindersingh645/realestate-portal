import { EXCHANGES } from '@hanu/contracts';
import {
  audit,
  ConflictError,
  getSetting,
  sql,
  uuidv7,
  type Actor,
  type Em,
} from '@hanu/service-kit';

export type ChargeAction = 'lead.unlock' | 'listing.activation';

export interface ChargeInput {
  idempotencyKey: string;
  accountId: string;
  action: ChargeAction;
  referenceId: string;
}

export interface ChargeResult {
  status: 'applied' | 'declined' | 'refunded';
  source?: 'quota' | 'points';
  reason?: 'no_subscription' | 'insufficient_points';
}

export interface Entitlements {
  subscribed: boolean;
  /** Listings the running plan covers; 0 without one. */
  activeListings: number;
}

export interface Wallet {
  balance: number;
  subscription: {
    planName: string;
    periodEnd: string;
    leadUnlocks: number;
    leadUnlocksLeft: number;
    activeListings: number;
  } | null;
  ledger: { id: string; delta: number; reason: string; createdAt: string }[];
}

const CURRENT = `s.account_id = ? and s.status = 'active'
  and s.period_start <= now() and s.period_end > now()`;

function result(status: ChargeResult['status'], rest: Omit<ChargeResult, 'status'> = {}) {
  return { status, ...rest };
}

/** Takes `cost` points from the lots that expire first. False, taking nothing, if short. */
async function debit(
  tx: Em,
  accountId: string,
  cost: number,
  chargeId: string,
  reason: string,
): Promise<boolean> {
  // The locks make a second spender of the same account wait, then see what is left.
  const lots = await sql<{ id: string; left: number }>(
    tx,
    `select id, points_remaining as "left" from point_lots
      where account_id = ? and points_remaining > 0 and expires_at > now()
      order by expires_at, id for update`,
    [accountId],
  );
  if (lots.reduce((sum, lot) => sum + lot.left, 0) < cost) return false;
  let owed = cost;
  for (const lot of lots) {
    if (owed === 0) break;
    const take = Math.min(owed, lot.left);
    owed -= take;
    await sql(tx, 'update point_lots set points_remaining = points_remaining - ? where id = ?', [
      take,
      lot.id,
    ]);
    await sql(
      tx,
      `insert into point_ledger (id, account_id, lot_id, charge_id, delta, reason)
       values (?, ?, ?, ?, ?, ?)`,
      [uuidv7(), accountId, lot.id, chargeId, -take, reason],
    );
  }
  return true;
}

/** What a key that needs no new attempt answers. */
async function replay(tx: Em, input: ChargeInput): Promise<ChargeResult> {
  const [old] = await sql<{
    accountId: string | null;
    action: string | null;
    status: ChargeResult['status'];
    source: 'quota' | 'points' | null;
  }>(
    tx,
    `select account_id as "accountId", action, status, source from charges
      where idempotency_key = ?`,
    [input.idempotencyKey],
  );
  if (old === undefined) throw new ConflictError('Charge could not be read back');
  // A refund that came before its charge has no account or action to compare.
  const other =
    old.accountId !== null && (old.accountId !== input.accountId || old.action !== input.action);
  if (other) throw new ConflictError('This key was used for another charge');
  return result(old.status, old.source === null ? {} : { source: old.source });
}

/**
 * The only way quota or points are spent (architecture §9.3). The price comes from settings,
 * never from the caller. A repeated key returns what happened the first time, except that a
 * declined one is tried again (plan ruling 2).
 */
export async function charge(em: Em, input: ChargeInput): Promise<ChargeResult> {
  return await em.transactional(async (tx) => {
    // A second request with this key waits on the unique index, or on the declined row.
    const [claim] = await sql<{ id: string }>(
      tx,
      `insert into charges (id, idempotency_key, account_id, action, reference_id, status)
       values (?, ?, ?, ?, ?, 'declined')
       on conflict (idempotency_key) do update set reference_id = excluded.reference_id
         where charges.status = 'declined' and charges.account_id = excluded.account_id
           and charges.action = excluded.action
       returning id`,
      [uuidv7(), input.idempotencyKey, input.accountId, input.action, input.referenceId],
    );
    if (claim === undefined) return await replay(tx, input);

    const apply = async (source: 'quota' | 'points', subscriptionId: string, points: number) => {
      await sql(
        tx,
        `update charges set status = 'applied', source = ?, subscription_id = ?, points = ?,
                decline_reason = null where id = ?`,
        [source, subscriptionId, points, claim.id],
      );
      return result('applied', { source });
    };
    const decline = async (reason: NonNullable<ChargeResult['reason']>) => {
      await sql(tx, 'update charges set decline_reason = ? where id = ?', [reason, claim.id]);
      return result('declined', { reason });
    };

    const [plan] = await sql<{ id: string }>(
      tx,
      `select s.id from subscriptions s where ${CURRENT}`,
      [input.accountId],
    );
    if (plan === undefined) return await decline('no_subscription');

    if (input.action === 'lead.unlock') {
      const [quota] = await sql(
        tx,
        `update subscriptions set lead_unlocks_used = lead_unlocks_used + 1
          where id = ? and lead_unlocks_used < (limits->>'leadUnlocks')::int returning id`,
        [plan.id],
      );
      if (quota !== undefined) return await apply('quota', plan.id, 0);
    }
    const cost = await getSetting<number>(
      tx,
      input.action === 'lead.unlock' ? 'points.unlockCost' : 'points.listingCost',
    );
    if (!(await debit(tx, input.accountId, cost, claim.id, input.action))) {
      return await decline('insufficient_points');
    }
    return await apply('points', plan.id, cost);
  });
}

/**
 * Gives back what the key spent, once. Points return as a new lot; quota returns to its period.
 * A key that has spent nothing is marked so that it never will (plan ruling 3).
 */
export async function refundCharge(em: Em, key: string): Promise<ChargeResult> {
  return await em.transactional(async (tx) => {
    const [tombstone] = await sql<{ id: string }>(
      tx,
      `insert into charges (id, idempotency_key, status, refunded_at)
       values (?, ?, 'refunded', now()) on conflict (idempotency_key) do nothing returning id`,
      [uuidv7(), key],
    );
    if (tombstone !== undefined) {
      await reverseRewards(tx, key, tombstone.id);
      return result('refunded');
    }
    const [old] = await sql<{
      id: string;
      accountId: string;
      status: string;
      source: string | null;
      subscriptionId: string | null;
      points: number;
    }>(
      tx,
      `select id, account_id as "accountId", status, source, subscription_id as "subscriptionId",
              points from charges where idempotency_key = ? for update`,
      [key],
    );
    if (old === undefined || old.status === 'refunded') return result('refunded');
    await sql(tx, `update charges set status = 'refunded', refunded_at = now() where id = ?`, [
      old.id,
    ]);
    await reverseRewards(tx, key, old.id);
    if (old.status !== 'applied') return result('refunded');
    if (old.source === 'quota') {
      await sql(
        tx,
        `update subscriptions set lead_unlocks_used = lead_unlocks_used - 1
          where id = ? and lead_unlocks_used > 0`,
        [old.subscriptionId],
      );
    } else {
      const months = await getSetting<number>(tx, 'points.validityMonths');
      const lot = uuidv7();
      await sql(
        tx,
        `insert into point_lots (id, account_id, points_total, points_remaining, expires_at, refund_charge_id)
         values (?, ?, ?, ?, now() + make_interval(months => ?), ?)`,
        [lot, old.accountId, old.points, old.points, months, old.id],
      );
      await sql(
        tx,
        `insert into point_ledger (id, account_id, lot_id, charge_id, delta, reason)
         values (?, ?, ?, ?, ?, 'refund')`,
        [uuidv7(), old.accountId, lot, old.id, old.points],
      );
    }
    return result('refunded');
  });
}

/**
 * A refunded lead keeps no stage rewards: what is left in its reward lots is taken back. Points
 * already spent are not taken from other lots (plan ruling 6).
 */
async function reverseRewards(tx: Em, key: string, chargeId: string): Promise<void> {
  const lots = await sql<{ id: string; accountId: string; left: number }>(
    tx,
    `update point_lots l set points_remaining = 0
       from (select id, points_remaining from point_lots
              where starts_with(reward_key, ?) and points_remaining > 0 for update) old
      where l.id = old.id
      returning l.id, l.account_id as "accountId", old.points_remaining as "left"`,
    [`${key}:`],
  );
  for (const lot of lots) {
    await sql(
      tx,
      `insert into point_ledger (id, account_id, lot_id, charge_id, delta, reason)
       values (?, ?, ?, ?, ?, 'reward_reversed')`,
      [uuidv7(), lot.accountId, lot.id, chargeId, -lot.left],
    );
  }
}

export async function getEntitlements(em: Em, accountId: string): Promise<Entitlements> {
  const [row] = await sql<{ activeListings: number }>(
    em,
    `select (s.limits->>'activeListings')::int as "activeListings"
       from subscriptions s where ${CURRENT}`,
    [accountId],
  );
  return { subscribed: row !== undefined, activeListings: row?.activeListings ?? 0 };
}

export async function getWallet(em: Em, accountId: string): Promise<Wallet> {
  const [sum] = await sql<{ balance: number }>(
    em,
    `select coalesce(sum(points_remaining), 0)::int as balance from point_lots
      where account_id = ? and expires_at > now()`,
    [accountId],
  );
  const [plan] = await sql<NonNullable<Wallet['subscription']>>(
    em,
    `select p.name as "planName", s.period_end as "periodEnd",
            (s.limits->>'leadUnlocks')::int as "leadUnlocks",
            greatest((s.limits->>'leadUnlocks')::int - s.lead_unlocks_used, 0) as "leadUnlocksLeft",
            (s.limits->>'activeListings')::int as "activeListings"
       from subscriptions s
       join plan_prices pp on pp.id = s.plan_price_id
       join plans p on p.id = pp.plan_id
      where ${CURRENT}`,
    [accountId],
  );
  const ledger = await sql<Wallet['ledger'][number]>(
    em,
    `select id, delta, reason, created_at as "createdAt" from point_ledger
      where account_id = ? order by created_at desc, id desc limit 50`,
    [accountId],
  );
  return {
    balance: sum?.balance ?? 0,
    subscription:
      plan === undefined ? null : { ...plan, periodEnd: new Date(plan.periodEnd).toISOString() },
    ledger: ledger.map((row) => ({ ...row, createdAt: new Date(row.createdAt).toISOString() })),
  };
}

/** Staff give points. `id` is the lot's id, so a double click credits once. */
export async function grantPoints(
  em: Em,
  actor: Actor,
  accountId: string,
  input: { id: string; points: number; reason: string },
): Promise<Wallet> {
  return await em.transactional(async (tx) => {
    const months = await getSetting<number>(tx, 'points.validityMonths');
    const [lot] = await sql(
      tx,
      `insert into point_lots (id, account_id, points_total, points_remaining, expires_at, granted_by, grant_reason)
       values (?, ?, ?, ?, now() + make_interval(months => ?), ?, ?)
       on conflict (id) do nothing returning id`,
      [input.id, accountId, input.points, input.points, months, actor.userId, input.reason],
    );
    if (lot !== undefined) {
      await sql(
        tx,
        `insert into point_ledger (id, account_id, lot_id, delta, reason, created_by)
         values (?, ?, ?, ?, ?, ?)`,
        [uuidv7(), accountId, input.id, input.points, input.reason, actor.userId],
      );
      await audit(tx, EXCHANGES.billing, actor, {
        action: 'points.granted',
        targetType: 'account',
        targetId: accountId,
        diff: { after: input },
      });
    }
    return await getWallet(tx, accountId);
  });
}
