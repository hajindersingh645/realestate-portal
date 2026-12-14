import { sql, type Orm } from '@hanu/service-kit';
import { Value } from 'typebox/value';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createBillingOrm } from '../../orm.js';
import { DB_URL, staff } from '../../test/testing.js';
import { SETTING_VALUES } from './settings.schemas.js';
import { listSettings, saveSetting } from './settings.service.js';

let orm: Orm;

beforeAll(async () => {
  orm = await createBillingOrm(DB_URL, 'billing');
  await orm.migrator.up();
});
afterAll(async () => {
  await orm.close();
});

test('every seeded setting passes the schema staff edits are held to', async () => {
  const settings = await listSettings(orm.em.fork());

  expect(settings.map((s) => s.key)).toEqual([...SETTING_VALUES.keys()]);
  for (const { key, value } of settings) {
    const schema = SETTING_VALUES.get(key);
    expect(schema && Value.Check(schema, value), key).toBe(true);
  }
});

test('saving a setting adds a version, keeps the old one and is audited', async () => {
  const versions = async () => {
    const [row] = await sql<{ n: number }>(
      orm.em.fork(),
      "select count(*)::int n from settings where key = 'subscription.renewalMode'",
    );
    return row?.n ?? 0;
  };
  const before = await versions();

  await saveSetting(orm.em.fork(), staff(), 'subscription.renewalMode', 'auto');

  expect(await versions()).toBe(before + 1);
  const mode = (await listSettings(orm.em.fork())).find(
    (s) => s.key === 'subscription.renewalMode',
  );
  expect(mode?.value).toBe('auto');
  const audited = await sql(
    orm.em.fork(),
    "select 1 from outbox_events where envelope->'payload'->>'action' = 'setting.changed'",
  );
  expect(audited.length).toBeGreaterThan(0);
});
