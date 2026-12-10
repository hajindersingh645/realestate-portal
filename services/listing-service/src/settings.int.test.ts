import { getSetting, type Orm } from '@hanu/service-kit';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createListingOrm } from './orm.js';

const DB_URL =
  process.env.TEST_LISTING_DATABASE_URL ??
  'postgresql://svc_listing:svc_listing@localhost:5433/real_estate_test';

let orm: Orm;

beforeAll(async () => {
  orm = await createListingOrm(DB_URL, 'listing');
  await orm.migrator.up();
});

afterAll(async () => {
  await orm.close();
});

test('getSetting, after migrate, returns the seeded listing settings', async () => {
  const em = orm.em.fork();

  expect(await getSetting(em, 'listing.validityDays')).toBe(60);
  expect(await getSetting(em, 'listing.activation.free')).toBe(true);
  expect(await getSetting(em, 'listing.media.maxBytes')).toBe(10485760);
  expect(await getSetting(em, 'listing.media.maxPhotos')).toBe(20);
  expect(await getSetting(em, 'listing.media.maxFloorPlans')).toBe(5);
});
