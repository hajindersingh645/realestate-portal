import { sql, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createBillingOrm } from '../../orm.js';
import { CONFIG, fakeGateway, refundWebhook, webhook } from '../../test/razorpay.js';
import { DB_URL, staff, truncateCatalogue } from '../../test/testing.js';
import { createPackForStaff, createPlanVersion } from '../catalogue/index.js';
import { createOrder, handleWebhook, type Buyer, type OrderInput } from '../orders/index.js';
import { reconcileRefunds, requestRefund } from './refunds.service.js';

let orm: Orm;
let gateway: ReturnType<typeof fakeGateway>;
let priceId: string;
let packId: string;
const em = () => orm.em.fork();
const billingDetails = { name: 'Asha', address: 'SCO 1, Mohali', stateCode: '03' };

beforeAll(async () => {
  orm = await createBillingOrm(DB_URL, 'billing');
  await orm.migrator.up();
});
beforeEach(async () => {
  await truncateCatalogue(em());
  await sql(
    em(),
    'truncate orders, payments, refunds, webhook_events, point_lots, point_ledger, subscriptions cascade',
  );
  gateway = fakeGateway();
  const plan = await createPlanVersion(em(), staff(), {
    code: 'basic',
    name: 'Basic',
    accountTypes: ['agent'],
    limits: { leadUnlocks: 5, activeListings: 5 },
    prices: [{ interval: 'monthly', amount: '99900' }],
  });
  priceId = String(plan.prices[0]?.id);
  packId = (await createPackForStaff(em(), staff(), { points: 5000, price: '250000' })).id;
});
afterEach(() => {
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await orm.close();
});

const deliver = async (event: { body: string; signature: string }) =>
  await handleWebhook(em(), CONFIG, { ...event, eventId: randomUUID() });

async function paid(input: 'pack' | 'plan') {
  const buyer: Buyer = { userId: randomUUID(), accountId: randomUUID(), accountStatus: 'approved' };
  const body: OrderInput =
    input === 'pack'
      ? { type: 'point_pack', packId, billingDetails }
      : { type: 'subscription', planPriceId: priceId, billingDetails };
  const created = await createOrder(em(), CONFIG, buyer, randomUUID(), body);
  await deliver(webhook(gateway.pay(created.gatewayOrderId, input === 'pack' ? 250_000 : 99_900)));
  return { buyer, orderId: created.orderId };
}
const refund = (orderId: string, amount: string) =>
  requestRefund(em(), CONFIG, staff(), orderId, { amount, reason: 'Customer asked' });
const statuses = async () =>
  (await sql<{ status: string }>(em(), 'select status from refunds order by created_at')).map(
    (r) => r.status,
  );
const creditNotes = async () =>
  await sql<{ number: string; total: string; tax: { cgst?: string; sgst?: string } }>(
    em(),
    `select number, total_amount::text as total, tax from invoices where kind = 'credit_note'`,
  );
const pointsLeft = async (accountId: string | undefined) =>
  (
    await sql<{ n: number }>(
      em(),
      'select coalesce(sum(points_remaining), 0)::int n from point_lots where account_id = ?',
      [accountId],
    )
  )[0]?.n;

test('a full pack refund is processed, issues one credit note and takes back the points', async () => {
  const { buyer, orderId } = await paid('pack');

  await refund(orderId, '250000');

  expect(await statuses()).toEqual(['processed']);
  expect(gateway.refunds).toHaveLength(1);
  const [note] = await creditNotes();
  expect(note?.number).toMatch(/^[A-Z0-9]{1,2}C\/\d{2}-\d{2}\/\d{6}$/);
  expect(note?.total).toBe('250000');
  expect(await pointsLeft(buyer.accountId)).toBe(0);
});

test('two partial refunds at once over the paid amount: one is refused', async () => {
  const { orderId } = await paid('pack');

  const results = await Promise.allSettled([refund(orderId, '200000'), refund(orderId, '100000')]);

  expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(gateway.refunds).toHaveLength(1);
});

test('a pending refund settles once, however often its webhook arrives', async () => {
  const { orderId } = await paid('pack');
  gateway.state.refund = 'pending';
  await refund(orderId, '100000');
  const sent = gateway.refunds[0];
  if (sent === undefined) throw new Error('no refund sent');

  await deliver(refundWebhook(sent, 'processed'));
  await deliver(refundWebhook(sent, 'processed'));

  expect(await statuses()).toEqual(['processed']);
  expect(await creditNotes()).toHaveLength(1);
});

test('a failed refund issues nothing and frees its amount for another', async () => {
  const { orderId } = await paid('pack');
  gateway.state.refund = 'pending';
  await refund(orderId, '250000');
  const sent = gateway.refunds[0];
  if (sent === undefined) throw new Error('no refund sent');

  await deliver(refundWebhook(sent, 'failed'));
  gateway.state.refund = 'processed';
  await refund(orderId, '250000');

  expect(await statuses()).toEqual(['failed', 'processed']);
  expect(await creditNotes()).toHaveLength(1);
});

test('a refund whose answer was lost is found by reconciliation, not sent twice', async () => {
  const { orderId } = await paid('pack');
  gateway.state.refund = 'down';
  await refund(orderId, '100000');
  expect(await statuses()).toEqual(['pending']);
  const sent = gateway.refunds[0];
  if (sent !== undefined) sent.status = 'processed';
  await sql(
    em(),
    "update refunds set created_at = now() - interval '10 minutes', attempted_at = now() - interval '10 minutes'",
  );

  await reconcileRefunds(em(), CONFIG, () => undefined);

  expect(gateway.refunds).toHaveLength(1);
  expect(await statuses()).toEqual(['processed']);
});

test('a refund never sent is sent again by reconciliation with the same receipt', async () => {
  const { orderId } = await paid('pack');
  gateway.state.refund = 'down';
  await refund(orderId, '100000');
  gateway.refunds.length = 0;
  gateway.state.refund = 'processed';
  await sql(
    em(),
    "update refunds set created_at = now() - interval '10 minutes', attempted_at = now() - interval '10 minutes'",
  );

  await reconcileRefunds(em(), CONFIG, () => undefined);

  expect(gateway.refunds).toHaveLength(1);
  expect(await statuses()).toEqual(['processed']);
});

test('a full plan refund ends the period; a partial one keeps it', async () => {
  const [full, part] = [await paid('plan'), await paid('plan')];

  await refund(full.orderId, '99900');
  await refund(part.orderId, '10000');

  const live = await sql<{ account: string }>(
    em(),
    `select account_id as account from subscriptions where period_end > now()`,
  );
  expect(live.map((l) => l.account)).toEqual([part.buyer.accountId]);
});

test('a half pack refund takes back half the points, capped at what is left', async () => {
  const { buyer, orderId } = await paid('pack');
  await sql(em(), 'update point_lots set points_remaining = 1000');

  await refund(orderId, '125000');

  expect(await pointsLeft(buyer.accountId)).toBe(0);
  const [note] = await creditNotes();
  const { taxable, ratePercent, ...parts } = note?.tax as Record<string, string | number>;
  expect([taxable, ratePercent]).toEqual(['105932', 18]);
  expect(Object.values(parts).reduce((sum: number, v) => sum + Number(v), 0)).toBe(19068);
});

test('two reconciliations of a lost refund at once send it once', async () => {
  const { orderId } = await paid('pack');
  gateway.state.refund = 'down';
  await refund(orderId, '100000');
  gateway.refunds.length = 0;
  gateway.state.refund = 'processed';
  await sql(
    em(),
    "update refunds set created_at = now() - interval '10 minutes', attempted_at = now() - interval '10 minutes'",
  );
  await sql(em(), "update refunds set attempted_at = now() - interval '10 minutes'");

  await Promise.all([
    reconcileRefunds(em(), CONFIG, () => undefined),
    reconcileRefunds(em(), CONFIG, () => undefined),
  ]);

  expect(gateway.refunds).toHaveLength(1);
  expect(await statuses()).toEqual(['processed']);
});

test('a refund Razorpay refuses is marked failed and frees its amount', async () => {
  const { orderId } = await paid('pack');
  gateway.state.refund = 'refused';

  await refund(orderId, '250000');

  expect(await statuses()).toEqual(['failed']);
  gateway.state.refund = 'processed';
  await refund(orderId, '250000');
  expect(await statuses()).toEqual(['failed', 'processed']);
});

test('a captured payment on an order that never became paid can be refunded, without a credit note', async () => {
  const buyer: Buyer = { userId: randomUUID(), accountId: randomUUID(), accountStatus: 'approved' };
  const created = await createOrder(em(), CONFIG, buyer, randomUUID(), {
    type: 'point_pack',
    packId,
    billingDetails,
  });
  await sql(
    em(),
    `insert into payments (id, order_id, gateway_payment_id, status, amount, raw)
     values (?, ?, ?, 'captured', 250000, '{}')`,
    [randomUUID(), created.orderId, `pay_${randomUUID()}`],
  );
  await sql(em(), `update orders set status = 'expired' where id = ?`, [created.orderId]);

  await refund(created.orderId, '250000');

  expect(await statuses()).toEqual(['processed']);
  expect(await creditNotes()).toHaveLength(0);
});
