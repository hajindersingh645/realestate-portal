import { sql, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createBillingOrm } from '../../orm.js';
import { DB_URL, staff, truncateCatalogue } from '../../test/testing.js';
import { createPlanVersion } from '../catalogue/index.js';
import {
  charge,
  getEntitlements,
  getWallet,
  grantPoints,
  refundCharge,
  type ChargeAction,
} from './wallet.service.js';

let orm: Orm;
let priceId: string;
const em = () => orm.em.fork();

beforeAll(async () => {
  orm = await createBillingOrm(DB_URL, 'billing');
  await orm.migrator.up();
});
beforeEach(async () => {
  await truncateCatalogue(em());
  await sql(em(), 'truncate point_lots, point_ledger, charges cascade');
  const plan = await createPlanVersion(em(), staff(), {
    code: 'basic',
    name: 'Basic',
    accountTypes: ['agent'],
    limits: { leadUnlocks: 2, activeListings: 3 },
    prices: [{ interval: 'monthly', amount: '99900' }],
  });
  priceId = String(plan.prices[0]?.id);
});
afterAll(async () => {
  await orm.close();
});

async function subscriber(): Promise<string> {
  const account = randomUUID();
  await sql(
    em(),
    `insert into subscriptions (id, account_id, plan_price_id, order_id, status, period_start, period_end, limits)
     values (?, ?, ?, ?, 'active', now() - interval '1 day', now() + interval '29 days',
             '{"leadUnlocks": 2, "activeListings": 3}')`,
    [randomUUID(), account, priceId, randomUUID()],
  );
  return account;
}

const grant = (account: string, points: number) =>
  grantPoints(em(), staff(), account, { id: randomUUID(), points, reason: 'test' });

const spend = (account: string, key: string = randomUUID(), action: ChargeAction = 'lead.unlock') =>
  charge(em(), { idempotencyKey: key, accountId: account, action, referenceId: randomUUID() });

const balance = async (account: string) => (await getWallet(em(), account)).balance;
const quotaLeft = async (account: string) =>
  (await getWallet(em(), account)).subscription?.leadUnlocksLeft;

test('the same key sent in parallel is charged once and answers the same each time', async () => {
  const account = await subscriber();
  const input = {
    idempotencyKey: 'k1',
    accountId: account,
    action: 'lead.unlock' as const,
    referenceId: randomUUID(),
  };

  const results = await Promise.all(Array.from({ length: 8 }, () => charge(em(), input)));

  expect(results).toEqual(Array(8).fill({ status: 'applied', source: 'quota' }));
  expect(await quotaLeft(account)).toBe(1);
});

test('a key reused for another account or action is refused', async () => {
  const account = await subscriber();
  await spend(account, 'k1');

  await expect(spend(await subscriber(), 'k1')).rejects.toThrow(/another/);
  await expect(spend(account, 'k1', 'listing.activation')).rejects.toThrow(/another/);
});

test('20 parallel unlocks use the quota, then the points, and never more', async () => {
  const account = await subscriber();
  await grant(account, 1600);

  const results = await Promise.all(Array.from({ length: 20 }, () => spend(account)));

  const by = (source: string) => results.filter((r) => r.source === source).length;
  expect([by('quota'), by('points')]).toEqual([2, 3]);
  expect(results.filter((r) => r.reason === 'insufficient_points')).toHaveLength(15);
  expect(await balance(account)).toBe(100);
});

test('without an active plan, a charge is declined even with points', async () => {
  const account = randomUUID();
  await grant(account, 1000);

  expect(await spend(account)).toEqual({ status: 'declined', reason: 'no_subscription' });
  expect(await balance(account)).toBe(1000);
});

test('a listing is paid in points, not from the unlock quota', async () => {
  const account = await subscriber();
  await grant(account, 500);

  expect(await spend(account, 'l:1', 'listing.activation')).toEqual({
    status: 'applied',
    source: 'points',
  });
  expect(await balance(account)).toBe(300);
  expect(await quotaLeft(account)).toBe(2);
});

test('points are taken from the lot that expires first, and expired lots are ignored', async () => {
  const account = await subscriber();
  await grant(account, 150);
  await grant(account, 150);
  await grant(account, 999);
  const lots = await sql<{ id: string }>(em(), 'select id from point_lots order by created_at, id');
  const setExpiry = (i: number, days: number) =>
    sql(em(), 'update point_lots set expires_at = now() + make_interval(days => ?) where id = ?', [
      days,
      lots.at(i)?.id,
    ]);
  await setExpiry(0, 200);
  await setExpiry(1, 100);
  await setExpiry(2, -1);

  await spend(account, 'l:1', 'listing.activation');

  const after = await sql<{ n: number }>(
    em(),
    'select points_remaining n from point_lots order by created_at, id',
  );
  expect(after.map((r) => r.n)).toEqual([100, 0, 999]);
  expect(await balance(account)).toBe(100);
});

test('a declined key is tried again after points arrive', async () => {
  const account = await subscriber();
  expect(await spend(account, 'l:1', 'listing.activation')).toEqual({
    status: 'declined',
    reason: 'insufficient_points',
  });
  await grant(account, 200);

  expect((await spend(account, 'l:1', 'listing.activation')).status).toBe('applied');
  expect(await balance(account)).toBe(0);
});

test('a points charge refunded twice returns the points once, as a new lot', async () => {
  const account = await subscriber();
  await grant(account, 200);
  await spend(account, 'l:1', 'listing.activation');

  await Promise.all([refundCharge(em(), 'l:1'), refundCharge(em(), 'l:1')]);
  await refundCharge(em(), 'l:1');

  expect(await balance(account)).toBe(200);
  expect((await spend(account, 'l:1', 'listing.activation')).status).toBe('refunded');
});

test('refunding a quota charge gives the unlock back to the period', async () => {
  const account = await subscriber();
  await spend(account, 'u1');

  await refundCharge(em(), 'u1');
  await refundCharge(em(), 'u1');

  expect(await quotaLeft(account)).toBe(2);
});

test('a refund that arrives before its charge blocks the charge', async () => {
  const account = await subscriber();

  expect(await refundCharge(em(), 'late')).toEqual({ status: 'refunded' });

  expect((await spend(account, 'late')).status).toBe('refunded');
  expect(await quotaLeft(account)).toBe(2);
});

test('a refunded decline cannot be charged later', async () => {
  const account = await subscriber();
  await spend(account, 'l:1', 'listing.activation');
  await refundCharge(em(), 'l:1');
  await grant(account, 200);

  expect((await spend(account, 'l:1', 'listing.activation')).status).toBe('refunded');
  expect(await balance(account)).toBe(200);
});

test('a grant sent twice is credited once and recorded in the ledger and audit', async () => {
  const account = randomUUID();
  const input = { id: randomUUID(), points: 50, reason: 'goodwill' };

  await grantPoints(em(), staff(), account, input);
  await grantPoints(em(), staff(), account, input);

  const wallet = await getWallet(em(), account);
  expect(wallet.balance).toBe(50);
  expect(wallet.ledger.map((l) => [l.delta, l.reason])).toEqual([[50, 'goodwill']]);
  const audits = await sql(
    em(),
    "select 1 from outbox_events where envelope->'payload'->>'action' = 'points.granted'",
  );
  expect(audits).toHaveLength(1);
});

test('entitlements say whether a plan is running and how many listings it allows', async () => {
  expect(await getEntitlements(em(), await subscriber())).toEqual({
    subscribed: true,
    activeListings: 3,
  });
  expect(await getEntitlements(em(), randomUUID())).toEqual({
    subscribed: false,
    activeListings: 0,
  });
});
