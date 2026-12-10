import { sql, type Em, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createCatalogOrm } from '../../orm.js';
import { resolvePage } from './pages.service.js';

const DB_URL =
  process.env.TEST_CATALOG_DATABASE_URL ??
  'postgresql://svc_catalog:svc_catalog@localhost:5433/real_estate_test';
let orm: Orm;

beforeAll(async () => {
  orm = await createCatalogOrm(DB_URL, 'catalog');
  await orm.migrator.up();
});

beforeEach(async () => {
  await sql(orm.em.fork(), 'truncate seo_pages, slug_aliases, categories, locations cascade');
});

afterAll(async () => {
  await orm.close();
});

const em = (): Em => orm.em.fork();

async function location(
  type: 'state' | 'city' | 'locality',
  slug: string,
  parentId: string | null = null,
  isActive = true,
): Promise<string> {
  const id = randomUUID();
  const parentType = type === 'state' ? null : type === 'city' ? 'state' : 'city';
  await sql(
    em(),
    `insert into locations (id, type, parent_id, parent_type, name, slug, is_active, sort, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, 0, now(), now())`,
    [id, type, parentId, parentType, slug.toUpperCase(), slug, isActive],
  );
  return id;
}

async function category(prefix: string, isActive = true, kind = 'flat'): Promise<string> {
  const id = randomUUID();
  await sql(
    em(),
    `insert into categories (id, kind, url_prefix, name, purpose, property_kind, is_active, created_at, updated_at)
     values (?, 'property', ?, 'Flats for sale', 'sale', ?, ?, now(), now())`,
    [id, prefix, kind, isActive],
  );
  return id;
}

async function override(categoryId: string, locationId: string, enabled = true): Promise<void> {
  await sql(
    em(),
    `insert into seo_pages (id, category_id, location_id, enabled, h1, content, faqs, created_at, updated_at)
     values (?, ?, ?, ?, 'Flats in Mohali', '<p>Hi</p>', '[{"question":"Q","answer":"A"}]', now(), now())`,
    [randomUUID(), categoryId, locationId, enabled],
  );
}

async function world(): Promise<{ cat: string; city: string; locality: string }> {
  const state = await location('state', 'punjab');
  const city = await location('city', 'mohali', state);
  const locality = await location('locality', 'sector-70', city);
  const cat = await category('flats-for-sale-in');
  return { cat, city, locality };
}

test('resolvePage, for a category and a city, returns the page with no override', async () => {
  const { cat, city } = await world();

  const page = await resolvePage(em(), '/flats-for-sale-in-mohali');

  expect(page).toMatchObject({
    type: 'page',
    path: '/flats-for-sale-in-mohali',
    category: { id: cat, kind: 'property', purpose: 'sale', propertyKind: 'flat' },
    city: { id: city, slug: 'mohali' },
    locality: null,
    seo: null,
  });
});

test('resolvePage, for a locality of the city, returns the locality page and its override', async () => {
  const { cat, locality } = await world();
  await override(cat, locality);

  const page = await resolvePage(em(), 'flats-for-sale-in-mohali/sector-70/');

  expect(page).toMatchObject({
    path: '/flats-for-sale-in-mohali/sector-70',
    locality: { id: locality, slug: 'sector-70' },
    seo: { h1: 'Flats in Mohali', content: '<p>Hi</p>', faqs: [{ question: 'Q', answer: 'A' }] },
  });
});

test('resolvePage, for a locality of another city, returns nothing', async () => {
  const { city } = await world();
  const state = await location('state', 'haryana');
  const other = await location('city', 'panchkula', state);
  await location('locality', 'sector-20', other);
  expect(city).toBeDefined();

  expect(await resolvePage(em(), '/flats-for-sale-in-mohali/sector-20')).toBeUndefined();
});

test('resolvePage, for unknown, malformed or too deep paths, returns nothing', async () => {
  await world();

  for (const path of [
    '/flats-for-sale-in-delhi',
    '/houses-for-sale-in-mohali',
    '/Flats-For-Sale-In-Mohali',
    '/flats-for-sale-in-mohali/sector-70/extra',
    '/flats-for-sale-in-',
    '/',
  ]) {
    expect(await resolvePage(em(), path), path).toBeUndefined();
  }
});

test('resolvePage, with an inactive city, locality or category, returns nothing', async () => {
  const state = await location('state', 'punjab');
  const city = await location('city', 'mohali', state);
  await location('locality', 'sector-70', city, false);
  await location('city', 'kharar', state, false);
  await category('flats-for-sale-in');
  await category('houses-for-sale-in', false, 'house');

  expect(await resolvePage(em(), '/flats-for-sale-in-mohali/sector-70')).toBeUndefined();
  expect(await resolvePage(em(), '/flats-for-sale-in-kharar')).toBeUndefined();
  expect(await resolvePage(em(), '/houses-for-sale-in-mohali')).toBeUndefined();
});

test('resolvePage, with a disabled override, returns nothing; a deleted override falls back to the template', async () => {
  const { cat, city } = await world();
  await override(cat, city, false);

  expect(await resolvePage(em(), '/flats-for-sale-in-mohali')).toBeUndefined();
  await sql(em(), 'update seo_pages set deleted_at = now()');
  expect(await resolvePage(em(), '/flats-for-sale-in-mohali')).toMatchObject({ seo: null });
});
