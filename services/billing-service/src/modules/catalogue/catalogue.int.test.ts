import { sql, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createBillingOrm } from '../../orm.js';
import { runSeed } from '../../seed/run-seed.js';
import { DB_URL, staff, truncateCatalogue } from '../../test/testing.js';
import {
  createPackForStaff,
  createPlanVersion,
  listPacks,
  listPlans,
  listPlansForStaff,
  retirePack,
  setPlanActive,
  setPlanPrice,
} from './catalogue.service.js';

let orm: Orm;
const basic = {
  code: 'basic',
  name: 'Basic',
  accountTypes: ['agent' as const],
  limits: { leadUnlocks: 5, activeListings: 5 },
  prices: [{ interval: 'monthly' as const, amount: '99900' }],
};

beforeAll(async () => {
  orm = await createBillingOrm(DB_URL, 'billing');
  await orm.migrator.up();
});
beforeEach(async () => {
  await truncateCatalogue(orm.em.fork());
});
afterAll(async () => {
  await orm.close();
});

test('seed, run twice, adds one plan, one price and one pack', async () => {
  const first = await orm.em.fork().transactional(runSeed);
  const second = await orm.em.fork().transactional(runSeed);

  expect(first).toEqual({ plans: 1, prices: 1, packs: 1 });
  expect(second).toEqual({ plans: 0, prices: 0, packs: 0 });
  const [plan] = await listPlans(orm.em.fork());
  expect(plan?.limits).toEqual({ leadUnlocks: 5, activeListings: 5 });
  expect(plan?.prices.map((p) => p.amount)).toEqual(['99900']);
  expect((await listPacks(orm.em.fork())).map((p) => [p.points, p.price])).toEqual([
    [5000, '250000'],
  ]);
});

test('a plan change makes the next version current and keeps the old row', async () => {
  await createPlanVersion(orm.em.fork(), staff(), basic);
  await createPlanVersion(orm.em.fork(), staff(), { ...basic, name: 'Basic+' });

  const all = await listPlansForStaff(orm.em.fork());
  expect(all.map((p) => [p.version, p.isCurrent, p.name])).toEqual([
    [2, true, 'Basic+'],
    [1, false, 'Basic'],
  ]);
  expect((await listPlans(orm.em.fork())).map((p) => p.name)).toEqual(['Basic+']);
});

test('a new price retires the old one; a retired plan is no longer sold', async () => {
  const plan = await createPlanVersion(orm.em.fork(), staff(), basic);

  await setPlanPrice(orm.em.fork(), staff(), plan.id, { interval: 'monthly', amount: '119900' });

  expect((await listPlans(orm.em.fork()))[0]?.prices.map((p) => p.amount)).toEqual(['119900']);
  const [rows] = await sql<{ n: number }>(orm.em.fork(), 'select count(*)::int n from plan_prices');
  expect(rows?.n).toBe(2);

  await setPlanActive(orm.em.fork(), staff(), plan.id, false);
  expect(await listPlans(orm.em.fork())).toEqual([]);
});

test('a retired pack is not sold, and retiring it again is not found', async () => {
  const pack = await createPackForStaff(orm.em.fork(), staff(), { points: 100, price: '5000' });

  await retirePack(orm.em.fork(), staff(), pack.id);

  expect(await listPacks(orm.em.fork())).toEqual([]);
  await expect(retirePack(orm.em.fork(), staff(), pack.id)).rejects.toThrow(/not found/i);
});

test('the database refuses two overlapping active periods for one account', async () => {
  const plan = await createPlanVersion(orm.em.fork(), staff(), basic);
  const account = randomUUID();
  const add = (from: string, to: string) =>
    sql(
      orm.em.fork(),
      `insert into subscriptions (id, account_id, plan_price_id, order_id, status, period_start, period_end, limits)
       values (?, ?, ?, ?, 'active', ?::timestamptz, ?::timestamptz, '{}')`,
      [randomUUID(), account, plan.prices[0]?.id, randomUUID(), from, to],
    );

  await add('2027-01-01', '2027-02-01');
  await add('2027-02-01', '2027-03-01');

  await expect(add('2027-01-15', '2027-02-15')).rejects.toThrow();
});
