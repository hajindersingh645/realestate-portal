import { sql, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createBillingOrm } from './orm.js';
import { runSeed } from './seed/run-seed.js';
import { charge, grantPoints, refundCharge } from './modules/wallet/wallet.service.js';
import { APP_DB_URL, DB_URL, staff } from './test/testing.js';

let appOrm: Orm;

beforeAll(async () => {
  const owner = await createBillingOrm(DB_URL, 'billing');
  await owner.migrator.up();
  await owner.close();
  appOrm = await createBillingOrm(APP_DB_URL, 'billing');
});
afterAll(async () => {
  await appOrm.close();
});

test.each([
  'update plans set limits = limits',
  'update plans set name = name',
  'delete from plans',
  'update plan_prices set amount = 1',
  'delete from plan_prices',
  'update point_packs set price = 1',
  'update point_packs set points = 1',
  'delete from point_packs',
  "update point_ledger set reason = 'x'",
  'delete from point_ledger',
  'update invoices set total_amount = 1',
  'delete from invoices',
  "update settings set value = '1'",
])('the billing runtime role cannot run: %s', async (statement) => {
  await expect(sql(appOrm.em.fork(), statement)).rejects.toThrow(/permission denied/);
});

test.each([
  'update plans set is_active = is_active, is_current = is_current where false',
  'update plan_prices set is_active = is_active where false',
  'update invoices set pdf_blob = pdf_blob where false',
  'update point_packs set is_active = is_active, retired_at = retired_at, retired_by = retired_by where false',
])('the billing runtime role can retire rows: %s', async (statement) => {
  await expect(sql(appOrm.em.fork(), statement)).resolves.toEqual([]);
});

test('the billing runtime role can grant, spend and refund points', async () => {
  const em = () => appOrm.em.fork();
  const account = randomUUID();
  const key = randomUUID();
  await em().transactional(runSeed);
  await sql(
    em(),
    `insert into subscriptions (id, account_id, plan_price_id, order_id, status, period_start, period_end, limits)
     select ?, ?, id, ?, 'active', now() - interval '1 day', now() + interval '1 day',
            '{"leadUnlocks": 0, "activeListings": 0}' from plan_prices limit 1`,
    [randomUUID(), account, randomUUID()],
  );
  await grantPoints(em(), staff(), account, { id: randomUUID(), points: 500, reason: 'test' });

  const spent = await charge(em(), {
    idempotencyKey: key,
    accountId: account,
    action: 'lead.unlock',
    referenceId: randomUUID(),
  });

  expect(spent).toEqual({ status: 'applied', source: 'points' });
  expect(await refundCharge(em(), key)).toEqual({ status: 'refunded' });
});
