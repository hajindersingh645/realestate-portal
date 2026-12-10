import { sql, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createListingOrm } from './orm.js';

const OWNER_URL =
  process.env.TEST_LISTING_DATABASE_URL ??
  'postgresql://svc_listing:svc_listing@localhost:5433/real_estate_test';
const APP_URL =
  process.env.TEST_LISTING_APP_DATABASE_URL ??
  'postgresql://svc_listing_app:svc_listing_app@localhost:5433/real_estate_test';

let appOrm: Orm;

beforeAll(async () => {
  const owner = await createListingOrm(OWNER_URL, 'listing');
  await owner.migrator.up();
  await owner.close();
  appOrm = await createListingOrm(APP_URL, 'listing');
});

afterAll(async () => {
  await appOrm.close();
});

test('the listing runtime role, on listings, can insert, update and delete', async () => {
  const em = appOrm.em.fork();
  const id = randomUUID();

  await sql(
    em,
    `insert into listings (id, created_by, purpose, property_type_id, title, slug, description, city_id,
                           price, area_value, area_unit, area_normalized, created_at, updated_at)
     values (?, ?, 'sale', ?, 'Probe', ?, 'Probe', ?, 1, 1, 'sqft', 1, now(), now())`,
    [id, randomUUID(), randomUUID(), `probe-${id}`, randomUUID()],
  );
  await sql(em, "update listings set title = 'Probe 2' where id = ?", [id]);
  await sql(em, 'delete from listings where id = ?', [id]);

  expect(await sql(em, 'select id from listings where id = ?', [id])).toHaveLength(0);
});

test('the listing runtime role, on settings, cannot update or delete', async () => {
  const em = appOrm.em.fork();

  await expect(
    sql(em, "update settings set value = '9' where key = 'listing.validityDays'"),
  ).rejects.toThrow(/permission denied/);
  await expect(sql(em, "delete from settings where key = 'listing.validityDays'")).rejects.toThrow(
    /permission denied/,
  );
});
