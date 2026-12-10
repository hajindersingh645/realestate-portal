import { ConflictError, sql, ValidationError, type Em, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createCatalogOrm } from '../../orm.js';
import { resolvePage } from '../pages/pages.service.js';
import { createCategory, listCategories, updateCategory } from './categories.service.js';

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
const flats = {
  kind: 'property',
  urlPrefix: 'flats-for-sale-in',
  name: 'Flats for sale',
  purpose: 'sale',
  propertyKind: 'flat',
};

async function mohali(): Promise<void> {
  const state = randomUUID();
  await sql(
    em(),
    `insert into locations (id, type, name, slug, is_active, sort, created_at, updated_at)
     values (?, 'state', 'Punjab', 'punjab', true, 0, now(), now())`,
    [state],
  );
  await sql(
    em(),
    `insert into locations (id, type, parent_id, parent_type, name, slug, is_active, sort, created_at, updated_at)
     values (?, 'city', ?, 'state', 'Mohali', 'mohali', true, 0, now(), now())`,
    [randomUUID(), state],
  );
}

test('createCategory, for a property target, stores it and queues reference.changed and an audit row', async () => {
  const created = await createCategory(em(), flats, actor);

  expect(created).toMatchObject({ ...flats, accountType: null, isActive: true });
  const events = await sql<{ routingKey: string }>(
    em(),
    'select routing_key as "routingKey" from outbox_events order by routing_key',
  );
  expect(events.map((e) => e.routingKey)).toEqual(['audit.recorded', 'reference.changed']);
});

test('createCategory, a directory category with a purpose, throws ValidationError', async () => {
  await expect(
    createCategory(
      em(),
      {
        kind: 'directory',
        urlPrefix: 'agents-in',
        name: 'Agents',
        purpose: 'sale',
        accountType: 'agent',
      },
      actor,
    ),
  ).rejects.toThrow(ValidationError);
});

test('createCategory, a second category for the same target or prefix, throws ConflictError', async () => {
  await createCategory(em(), flats, actor);

  await expect(
    createCategory(em(), { ...flats, urlPrefix: 'apartments-for-sale-in' }, actor),
  ).rejects.toThrow(ConflictError);
  await expect(createCategory(em(), { ...flats, propertyKind: 'house' }, actor)).rejects.toThrow(
    ConflictError,
  );
});

test('createCategory, with a prefix that extends or is extended by another, throws ConflictError', async () => {
  await createCategory(em(), flats, actor);

  await expect(
    createCategory(
      em(),
      { ...flats, propertyKind: 'house', urlPrefix: 'flats-for-sale-in-tricity' },
      actor,
    ),
  ).rejects.toThrow(ConflictError);
  await expect(
    createCategory(em(), { ...flats, propertyKind: 'house', urlPrefix: 'flats-for-sale' }, actor),
  ).rejects.toThrow(ConflictError);
});

test('updateCategory, with a new prefix, redirects old paths; another category cannot take the old prefix', async () => {
  await mohali();
  const created = await createCategory(em(), flats, actor);

  const updated = await updateCategory(
    em(),
    created.id,
    { urlPrefix: 'apartments-for-sale-in' },
    actor,
  );

  expect(updated.urlPrefix).toBe('apartments-for-sale-in');
  expect(await resolvePage(em(), '/flats-for-sale-in-mohali')).toEqual({
    type: 'redirect',
    to: '/apartments-for-sale-in-mohali',
  });
  await expect(createCategory(em(), { ...flats, propertyKind: 'house' }, actor)).rejects.toThrow(
    ConflictError,
  );
});

test('updateCategory, deactivated, leaves the admin list but not the public list, and its pages 404', async () => {
  await mohali();
  const created = await createCategory(em(), flats, actor);

  await updateCategory(em(), created.id, { isActive: false, name: 'Flats' }, actor);

  expect(await listCategories(em(), { activeOnly: false })).toMatchObject([
    { name: 'Flats', isActive: false },
  ]);
  expect(await listCategories(em(), { activeOnly: true })).toEqual([]);
  expect(await resolvePage(em(), '/flats-for-sale-in-mohali')).toBeUndefined();
});

test('updateCategory, for an unknown id, throws NotFoundError', async () => {
  await expect(updateCategory(em(), randomUUID(), { sort: 2 }, actor)).rejects.toThrow(
    'Category not found',
  );
});
