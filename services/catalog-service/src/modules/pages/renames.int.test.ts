import { ConflictError, sql, ValidationError, type Em, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createCatalogOrm } from '../../orm.js';
import { createLocation, updateLocation } from '../locations/locations.service.js';
import { recordRename } from './aliases.js';
import { resolvePage } from './pages.service.js';

const DB_URL =
  process.env.TEST_CATALOG_DATABASE_URL ??
  'postgresql://svc_catalog:svc_catalog@localhost:5433/real_estate_test';
const actor = { service: 'catalog-service', userId: randomUUID(), ip: null };
let orm: Orm;

beforeAll(async () => {
  orm = await createCatalogOrm(DB_URL, 'catalog');
  await orm.migrator.up();
});

beforeEach(async () => {
  await sql(
    orm.em.fork(),
    'truncate seo_pages, slug_aliases, categories, locations, outbox_events cascade',
  );
});

afterAll(async () => {
  await orm.close();
});

const em = (): Em => orm.em.fork();
const resolve = (path: string) => resolvePage(em(), path);

async function world(): Promise<{ state: string; city: string; locality: string; cat: string }> {
  const state = await createLocation(
    em(),
    { type: 'state', name: 'Punjab', slug: 'punjab', code: 'PB' },
    actor,
  );
  const city = await createLocation(
    em(),
    { type: 'city', parentId: state.id, name: 'Mohali', slug: 'mohali' },
    actor,
  );
  const locality = await createLocation(
    em(),
    { type: 'locality', parentId: city.id, name: 'Sector 70', slug: 'sector-70' },
    actor,
  );
  const cat = randomUUID();
  await sql(
    em(),
    `insert into categories (id, kind, url_prefix, name, purpose, property_kind, created_at, updated_at)
     values (?, 'property', 'flats-for-sale-in', 'Flats for sale', 'sale', 'flat', now(), now())`,
    [cat],
  );
  return { state: state.id, city: city.id, locality: locality.id, cat };
}

test('updateLocation slug, for a city, redirects the old city pages and their localities to the new slug', async () => {
  const { city } = await world();

  await updateLocation(em(), city, { slug: 'sas-nagar' }, actor);

  expect(await resolve('/flats-for-sale-in-sas-nagar')).toMatchObject({ type: 'page' });
  expect(await resolve('/flats-for-sale-in-mohali')).toEqual({
    type: 'redirect',
    to: '/flats-for-sale-in-sas-nagar',
  });
  expect(await resolve('/flats-for-sale-in-mohali/sector-70')).toEqual({
    type: 'redirect',
    to: '/flats-for-sale-in-sas-nagar/sector-70',
  });
});

test('updateLocation slug, for a locality, redirects the old locality path', async () => {
  const { locality } = await world();

  await updateLocation(em(), locality, { slug: 'sector-70-mohali' }, actor);

  expect(await resolve('/flats-for-sale-in-mohali/sector-70')).toEqual({
    type: 'redirect',
    to: '/flats-for-sale-in-mohali/sector-70-mohali',
  });
});

test('updateLocation slug, renamed twice, sends the first slug straight to the current one', async () => {
  const { city } = await world();

  await updateLocation(em(), city, { slug: 'sas-nagar' }, actor);
  await updateLocation(em(), city, { slug: 'mohali-city' }, actor);

  expect(await resolve('/flats-for-sale-in-mohali')).toEqual({
    type: 'redirect',
    to: '/flats-for-sale-in-mohali-city',
  });
  expect(await resolve('/flats-for-sale-in-sas-nagar')).toEqual({
    type: 'redirect',
    to: '/flats-for-sale-in-mohali-city',
  });
});

test('updateLocation slug, renamed back, serves the original slug as a page and redirects the other', async () => {
  const { city } = await world();

  await updateLocation(em(), city, { slug: 'sas-nagar' }, actor);
  await updateLocation(em(), city, { slug: 'mohali' }, actor);

  expect(await resolve('/flats-for-sale-in-mohali')).toMatchObject({ type: 'page' });
  expect(await resolve('/flats-for-sale-in-sas-nagar')).toEqual({
    type: 'redirect',
    to: '/flats-for-sale-in-mohali',
  });
});

test("createLocation and updateLocation, with another city's old slug, throw ConflictError", async () => {
  const { state, city } = await world();
  await updateLocation(em(), city, { slug: 'sas-nagar' }, actor);
  const other = await createLocation(
    em(),
    { type: 'city', parentId: state, name: 'Kharar', slug: 'kharar' },
    actor,
  );

  await expect(
    createLocation(em(), { type: 'city', parentId: state, name: 'New', slug: 'mohali' }, actor),
  ).rejects.toThrow(ConflictError);
  await expect(updateLocation(em(), other.id, { slug: 'mohali' }, actor)).rejects.toThrow(
    ConflictError,
  );
});

test('updateLocation slug, for a state, throws ValidationError', async () => {
  const { state } = await world();

  await expect(updateLocation(em(), state, { slug: 'pb' }, actor)).rejects.toThrow(ValidationError);
});

test('updateLocation slug, to a slug a sibling has now, throws ConflictError and records no alias', async () => {
  const { city, locality } = await world();
  await createLocation(
    em(),
    { type: 'locality', parentId: city, name: 'Sector 71', slug: 'sector-71' },
    actor,
  );

  await expect(updateLocation(em(), locality, { slug: 'sector-71' }, actor)).rejects.toThrow(
    ConflictError,
  );
  expect(await sql(em(), 'select id from slug_aliases')).toHaveLength(0);
});

test('resolvePage, with an old category prefix, redirects to the current prefix', async () => {
  const { cat } = await world();
  await em().transactional(async (tx) => {
    await sql(tx, "update categories set url_prefix = 'apartments-for-sale-in' where id = ?", [
      cat,
    ]);
    await recordRename(tx, {
      entityType: 'category',
      entityId: cat,
      scopeId: null,
      oldSlug: 'flats-for-sale-in',
      newSlug: 'apartments-for-sale-in',
    });
  });

  expect(await resolve('/flats-for-sale-in-mohali/sector-70')).toEqual({
    type: 'redirect',
    to: '/apartments-for-sale-in-mohali/sector-70',
  });
});

test('resolvePage, with an old slug whose current page is disabled, returns nothing', async () => {
  const { city, cat } = await world();
  await updateLocation(em(), city, { slug: 'sas-nagar' }, actor);
  await sql(
    em(),
    `insert into seo_pages (id, category_id, location_id, enabled, faqs, created_at, updated_at)
     values (?, ?, ?, false, '[]', now(), now())`,
    [randomUUID(), cat, city],
  );

  expect(await resolve('/flats-for-sale-in-mohali')).toBeUndefined();
});
