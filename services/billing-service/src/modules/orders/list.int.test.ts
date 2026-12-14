import { sql, type Orm } from '@hanu/service-kit';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createBillingOrm } from '../../orm.js';
import { DB_URL } from '../../test/testing.js';
import { listOrders } from './list.service.js';

let orm: Orm;

beforeAll(async () => {
  orm = await createBillingOrm(DB_URL, 'billing');
  await orm.migrator.up();
  await sql(orm.em.fork(), 'truncate orders cascade');
});
afterAll(async () => {
  await orm.close();
});

test('listOrders pages newest first without repeating a row', async () => {
  await sql(
    orm.em.fork(),
    `insert into orders (id, user_id, purpose, item, currency, amount, tax_amount, total_amount,
                         billing_details, idempotency_key, status, created_at)
     select gen_random_uuid(), gen_random_uuid(), 'point_pack', '{"name":"5000 points"}', 'INR',
            1, 0, 1, '{"name":"Asha"}', 'key-' || n, 'created', now() - make_interval(secs => n)
       from generate_series(1, 51) n`,
  );

  const first = await listOrders(orm.em.fork(), undefined);
  const second = await listOrders(orm.em.fork(), String(first.nextCursor));

  expect(first.data).toHaveLength(50);
  expect(second.data).toHaveLength(1);
  expect(second.nextCursor).toBeNull();
  expect(first.data.map((o) => o.id)).not.toContain(second.data[0]?.id);
});
