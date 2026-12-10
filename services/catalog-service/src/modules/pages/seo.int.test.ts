import { NotFoundError, sql, ValidationError, type Em, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createCatalogOrm } from '../../orm.js';
import { resolvePage } from './pages.service.js';
import { deleteSeoPage, listSeoPages, saveSeoPage } from './seo.service.js';
import type { SaveSeoPageInput } from './seo.schemas.js';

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

async function world(): Promise<{ state: string; city: string; locality: string; cat: string }> {
  const [state, city, locality, cat] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await sql(
    em(),
    `insert into locations (id, type, parent_id, parent_type, name, slug, is_active, sort, created_at, updated_at) values
       (?, 'state', null, null, 'Punjab', 'punjab', true, 0, now(), now()),
       (?, 'city', ?, 'state', 'Mohali', 'mohali', true, 0, now(), now()),
       (?, 'locality', ?, 'city', 'Sector 70', 'sector-70', true, 0, now(), now())`,
    [state, city, state, locality, city],
  );
  await sql(
    em(),
    `insert into categories (id, kind, url_prefix, name, purpose, property_kind, created_at, updated_at)
     values (?, 'property', 'flats-for-sale-in', 'Flats for sale', 'sale', 'flat', now(), now())`,
    [cat],
  );
  return { state, city, locality, cat };
}

const input = (categoryId: string, locationId: string): SaveSeoPageInput => ({
  categoryId,
  locationId,
  enabled: true,
  metaTitle: ' Flats for sale in Mohali ',
  metaDescription: null,
  h1: 'Flats in Mohali',
  intro: '',
  content: '<p>Good <script>alert(1)</script><a href="https://x.example">links</a></p>',
  faqs: [{ question: 'Is Mohali safe?', answer: 'Yes.' }],
});

test('saveSeoPage, for a new page, stores sanitised content, trims text, and the page resolves with it', async () => {
  const { cat, city } = await world();

  const saved = await saveSeoPage(em(), input(cat, city), actor);

  expect(saved).toMatchObject({
    path: '/flats-for-sale-in-mohali',
    metaTitle: 'Flats for sale in Mohali',
    intro: null,
    content: '<p>Good <a href="https://x.example" rel="nofollow noopener">links</a></p>',
  });
  expect(await resolvePage(em(), '/flats-for-sale-in-mohali')).toMatchObject({
    seo: { h1: 'Flats in Mohali', faqs: [{ question: 'Is Mohali safe?', answer: 'Yes.' }] },
  });
});

test('saveSeoPage, twice for the same page, updates the one row and audits created then updated', async () => {
  const { cat, locality } = await world();
  const first = await saveSeoPage(em(), input(cat, locality), actor);

  const second = await saveSeoPage(em(), { ...input(cat, locality), enabled: false }, actor);

  expect(second.id).toBe(first.id);
  expect(second.path).toBe('/flats-for-sale-in-mohali/sector-70');
  expect(await resolvePage(em(), '/flats-for-sale-in-mohali/sector-70')).toBeUndefined();
  const audits = await sql<{ action: string }>(
    em(),
    `select envelope->'payload'->>'action' as action from outbox_events
      where routing_key = 'audit.recorded' order by created_at`,
  );
  expect(audits.map((a) => a.action)).toEqual(['seo_page.created', 'seo_page.updated']);
});

test('saveSeoPage, for a state or an unknown category, throws ValidationError', async () => {
  const { state, cat, city } = await world();

  await expect(saveSeoPage(em(), input(cat, state), actor)).rejects.toThrow(ValidationError);
  await expect(saveSeoPage(em(), input(randomUUID(), city), actor)).rejects.toThrow(
    ValidationError,
  );
});

test('saveSeoPage, with content over 20 000 characters after sanitising, throws ValidationError', async () => {
  const { cat, city } = await world();

  await expect(
    saveSeoPage(em(), { ...input(cat, city), content: `<p>${'a'.repeat(20_001)}</p>` }, actor),
  ).rejects.toThrow(ValidationError);
});

test('listSeoPages, by city, returns the city page and its localities', async () => {
  const { cat, city, locality } = await world();
  await saveSeoPage(em(), input(cat, city), actor);
  await saveSeoPage(em(), input(cat, locality), actor);

  const list = await listSeoPages(em(), { cityId: city });

  expect(list.map((p) => p.path)).toEqual([
    '/flats-for-sale-in-mohali',
    '/flats-for-sale-in-mohali/sector-70',
  ]);
  expect(await listSeoPages(em(), { categoryId: randomUUID() })).toEqual([]);
});

test('deleteSeoPage, then saving again, falls back to the template and then creates a new row', async () => {
  const { cat, city } = await world();
  const saved = await saveSeoPage(em(), input(cat, city), actor);

  await deleteSeoPage(em(), saved.id, actor);

  expect(await resolvePage(em(), '/flats-for-sale-in-mohali')).toMatchObject({ seo: null });
  await expect(deleteSeoPage(em(), saved.id, actor)).rejects.toThrow(NotFoundError);
  const again = await saveSeoPage(em(), input(cat, city), actor);
  expect(again.id).not.toBe(saved.id);
});
