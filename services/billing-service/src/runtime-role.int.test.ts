import { sql, type Orm } from '@hanu/service-kit';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createBillingOrm } from './orm.js';
import { APP_DB_URL, DB_URL } from './test/testing.js';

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
  "update settings set value = '1'",
])('the billing runtime role cannot run: %s', async (statement) => {
  await expect(sql(appOrm.em.fork(), statement)).rejects.toThrow(/permission denied/);
});

test.each([
  'update plans set is_active = is_active, is_current = is_current where false',
  'update plan_prices set is_active = is_active where false',
  'update point_packs set is_active = is_active, retired_at = retired_at, retired_by = retired_by where false',
])('the billing runtime role can retire rows: %s', async (statement) => {
  await expect(sql(appOrm.em.fork(), statement)).resolves.toEqual([]);
});
