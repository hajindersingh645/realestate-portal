import { sql, type Em, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createCatalogOrm } from '../../orm.js';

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

async function category(
  prefix: string,
  target: {
    kind?: string;
    purpose?: string | null;
    propertyKind?: string | null;
    accountType?: string | null;
  } = {},
): Promise<string> {
  const id = randomUUID();
  await sql(
    em(),
    `insert into categories (id, kind, url_prefix, name, purpose, property_kind, account_type, created_at, updated_at)
     values (?, ?, ?, 'Name', ?, ?, ?, now(), now())`,
    [
      id,
      target.kind ?? 'property',
      prefix,
      target.purpose === undefined ? 'sale' : target.purpose,
      target.propertyKind === undefined ? 'flat' : target.propertyKind,
      target.accountType ?? null,
    ],
  );
  return id;
}

async function city(): Promise<string> {
  const state = randomUUID();
  const id = randomUUID();
  await sql(
    em(),
    `insert into locations (id, type, name, slug, is_active, sort, created_at, updated_at)
     values (?, 'state', 'Punjab', ?, true, 0, now(), now())`,
    [state, `s-${state}`],
  );
  await sql(
    em(),
    `insert into locations (id, type, parent_id, parent_type, name, slug, is_active, sort, created_at, updated_at)
     values (?, 'city', ?, 'state', 'Mohali', ?, true, 0, now(), now())`,
    [id, state, `c-${id}`],
  );
  return id;
}

const seoPage = (categoryId: string, locationId: string) =>
  sql(
    em(),
    `insert into seo_pages (id, category_id, location_id, enabled, faqs, created_at, updated_at)
     values (?, ?, ?, true, '[]', now(), now())`,
    [randomUUID(), categoryId, locationId],
  );

test('categories, a property category without a property kind, is refused by the target check', async () => {
  await expect(category('flats-in', { propertyKind: null })).rejects.toThrow(
    /categories_target_check/,
  );
});

test('categories, a directory category with a purpose, is refused by the target check', async () => {
  await expect(
    category('agents-in', { kind: 'directory', propertyKind: null, accountType: 'agent' }),
  ).rejects.toThrow(/categories_target_check/);
});

test('categories, a prefix with capitals or a trailing dash, is refused', async () => {
  await expect(category('Flats-in')).rejects.toThrow(/categories_url_prefix_check/);
  await expect(category('flats-in-')).rejects.toThrow(/categories_url_prefix_check/);
});

test('categories, a prefix of a soft-deleted category, stays taken', async () => {
  const id = await category('flats-in');
  await sql(em(), 'update categories set deleted_at = now() where id = ?', [id]);

  await expect(category('flats-in', { propertyKind: 'house' })).rejects.toThrow(
    /categories_url_prefix_unique/,
  );
});

test('categories, a second live category for the same purpose and kind, is refused until the first is deleted', async () => {
  const id = await category('flats-for-sale-in');

  await expect(category('apartments-for-sale-in')).rejects.toThrow(
    /categories_property_target_unique/,
  );
  await sql(em(), 'update categories set deleted_at = now() where id = ?', [id]);
  await expect(category('apartments-for-sale-in')).resolves.toBeDefined();
});

test('seo_pages, a second live override for the same page, is refused until the first is deleted', async () => {
  const cat = await category('flats-in');
  const loc = await city();
  await seoPage(cat, loc);

  await expect(seoPage(cat, loc)).rejects.toThrow(/seo_pages_page_unique/);
  await sql(em(), 'update seo_pages set deleted_at = now()');
  await expect(seoPage(cat, loc)).resolves.toBeDefined();
});

test('slug_aliases, the same old city slug twice, is refused even with no scope', async () => {
  const add = () =>
    sql(
      em(),
      `insert into slug_aliases (id, entity_type, entity_id, scope_id, old_slug, created_at)
       values (?, 'location', ?, null, 'mohli', now())`,
      [randomUUID(), randomUUID()],
    );
  await add();

  await expect(add()).rejects.toThrow(/slug_aliases_slug_unique/);
});
