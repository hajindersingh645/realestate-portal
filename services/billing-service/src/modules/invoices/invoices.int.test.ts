import { sql, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createBillingOrm } from '../../orm.js';
import { fakeBlob } from '../../test/blob.js';
import { DB_URL } from '../../test/testing.js';
import { markPaid } from '../orders/index.js';
import {
  getInvoiceFile,
  listInvoices,
  renderMissingInvoices,
  storeInvoicePdf,
} from './invoices.service.js';

let orm: Orm;
const em = () => orm.em.fork();
const TZ = 'Asia/Kolkata';

beforeAll(async () => {
  orm = await createBillingOrm(DB_URL, 'billing');
  await orm.migrator.up();
});
beforeEach(async () => {
  await sql(
    em(),
    'truncate orders, payments, invoices, invoice_counters, point_lots, point_ledger, outbox_events cascade',
  );
});
afterAll(async () => {
  await orm.close();
});

/** A paid-for-able fee order: the simplest thing that gets an invoice. */
async function order(stateCode = '03', total = 50_000) {
  const id = randomUUID();
  const userId = randomUUID();
  const tax = total - Math.floor((total * 100 + 59) / 118);
  await sql(
    em(),
    `insert into orders (id, user_id, purpose, item, reference_id, currency, amount, tax_amount,
                         total_amount, billing_details, idempotency_key)
     values (?, ?, 'requirement_fee', ?::jsonb, ?, 'INR', ?, ?, ?, ?::jsonb, ?)`,
    [
      id,
      userId,
      JSON.stringify({ id: 'x', name: 'Requirement posting fee', taxRate: 18 }),
      randomUUID(),
      total - tax,
      tax,
      total,
      JSON.stringify({ name: 'Asha', address: 'SCO 1, Mohali', stateCode }),
      id,
    ],
  );
  const payment = {
    id: `pay_${id}`,
    order_id: 'o',
    amount: total,
    currency: 'INR',
    status: 'captured',
  };
  return { id, userId, payment };
}

const pay = (o: Awaited<ReturnType<typeof order>>) => markPaid(em(), o.id, o.payment, TZ);
const numbers = async () =>
  (await sql<{ number: string }>(em(), 'select number from invoices order by number')).map(
    (r) => r.number,
  );

test('payments arriving together get consecutive numbers, and a repeat gets none', async () => {
  const orders = await Promise.all(Array.from({ length: 5 }, () => order()));

  await Promise.all([...orders, ...orders].map(pay));

  const issued = await numbers();
  expect(issued.map((n) => n.slice(-6))).toEqual([1, 2, 3, 4, 5].map((n) => `00000${String(n)}`));
  expect(issued[0]).toMatch(/^HP\/\d\d-\d\d\/000001$/);
  const events = await sql(
    em(),
    "select 1 from outbox_events where routing_key = 'invoice.issued'",
  );
  expect(events).toHaveLength(5);
});

test('a payment that is rolled back leaves no gap in the numbers', async () => {
  const first = await order();

  await expect(
    em().transactional(async (tx) => {
      await markPaid(tx, first.id, first.payment, TZ);
      throw new Error('crash');
    }),
  ).rejects.toThrow('crash');
  await pay(await order());

  expect((await numbers()).map((n) => n.slice(-6))).toEqual(['000001']);
});

test.each([
  ['03', { cgst: '3813', sgst: '3814' }],
  ['07', { igst: '7627' }],
])('an invoice for state %s copies seller, customer and tax in', async (state, split) => {
  await pay(await order(state));

  const [row] = await sql<{
    seller: { legalName: string };
    customer: unknown;
    tax: unknown;
    total: string;
  }>(em(), 'select seller, customer, tax, total_amount::text as total from invoices');

  expect(row?.seller.legalName).toContain('PLACEHOLDER');
  expect(row?.customer).toMatchObject({ name: 'Asha', stateCode: state });
  expect(row?.tax).toEqual({ ratePercent: 18, taxable: '42373', ...split });
  expect(row?.total).toBe('50000');
});

test('the PDF is stored once, and only its owner can read it', async () => {
  const o = await order();
  await pay(o);
  const { blob, files } = fakeBlob();
  const owner = { userId: o.userId };
  const [invoice] = (await listInvoices(em(), owner, undefined)).data;
  const id = String(invoice?.id);

  expect(invoice?.ready).toBe(false);
  await expect(getInvoiceFile(em(), blob, owner, id)).rejects.toMatchObject({ httpStatus: 409 });
  await storeInvoicePdf(em(), blob, TZ, id);
  await storeInvoicePdf(em(), blob, TZ, id);

  expect(files.size).toBe(1);
  const file = await getInvoiceFile(em(), blob, owner, id);
  expect(file.bytes.subarray(0, 5).toString()).toBe('%PDF-');
  await expect(getInvoiceFile(em(), blob, { userId: randomUUID() }, id)).rejects.toThrow(
    /not found/i,
  );
  expect((await listInvoices(em(), { userId: randomUUID() }, undefined)).data).toEqual([]);
  expect((await getInvoiceFile(em(), blob, null, id)).number).toBe(invoice?.number);
});

test('invoices whose PDF was never made are picked up later', async () => {
  await pay(await order());
  await sql(em(), "update invoices set issued_at = now() - interval '10 minutes'");
  const { blob, files } = fakeBlob();

  await renderMissingInvoices(em(), blob, TZ, () => undefined);

  expect(files.size).toBe(1);
});
