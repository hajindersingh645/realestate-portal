import { sql, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createBillingOrm } from '../../orm.js';
import { CONFIG, fakeGateway, hmac, webhook } from '../../test/razorpay.js';
import { DB_URL, staff, truncateCatalogue } from '../../test/testing.js';
import { createPackForStaff, createPlanVersion } from '../catalogue/index.js';
import { getWallet } from '../wallet/index.js';
import {
  createOrder,
  handleWebhook,
  reconcileOrders,
  verifyOrder,
  type Buyer,
  type OrderInput,
} from './orders.service.js';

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
  await sql(em(), 'truncate orders, payments, webhook_events, point_lots, point_ledger cascade');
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

const professional = (): Buyer => ({
  userId: randomUUID(),
  accountId: randomUUID(),
  accountStatus: 'approved',
});
const order = (buyer: Buyer, input: OrderInput, key: string = randomUUID()) =>
  createOrder(em(), CONFIG, buyer, key, input);
const plan = (): OrderInput => ({ type: 'subscription', planPriceId: priceId, billingDetails });
const pack = (): OrderInput => ({ type: 'point_pack', packId, billingDetails });

const deliver = (payment: ReturnType<typeof gateway.pay>, eventId: string = randomUUID()) => {
  const { body, signature } = webhook(payment);
  return handleWebhook(em(), CONFIG, { body, signature, eventId });
};
const verify = (buyer: Buyer, o: { orderId: string; gatewayOrderId: string }, paymentId: string) =>
  verifyOrder(em(), CONFIG, buyer, o.orderId, {
    razorpayPaymentId: paymentId,
    razorpaySignature: hmac('key_secret', `${o.gatewayOrderId}|${paymentId}`),
  });
const count = async (table: 'payments' | 'point_lots' | 'subscriptions') =>
  (await sql<{ n: number }>(em(), `select count(*)::int n from ${table}`))[0]?.n;
const statusOf = async (id: string) =>
  (await sql<{ status: string }>(em(), 'select status from orders where id = ?', [id]))[0]?.status;

test('an order is priced on the server, with GST inside the price', async () => {
  const buyer = professional();

  const created = await order(buyer, plan());

  expect(created).toMatchObject({ amount: '99900', currency: 'INR', keyId: 'rzp_test_key' });
  const [row] = await sql(
    em(),
    'select amount::text, tax_amount::text as tax, total_amount::text as total from orders',
  );
  expect(row).toEqual({ amount: '84661', tax: '15239', total: '99900' });
});

test('the same idempotency key, in parallel, makes one order and one Razorpay order', async () => {
  const buyer = professional();

  const results = await Promise.all([1, 2, 3].map(() => order(buyer, pack(), 'same-key-1')));

  expect(new Set(results.map((r) => r.orderId)).size).toBe(1);
  expect(gateway.created).toHaveLength(1);
  await expect(order(buyer, plan(), 'same-key-1')).rejects.toThrow(/another/);
});

test.each(['pending', 'suspended'])('a %s account cannot buy a plan', async (accountStatus) => {
  await expect(order({ ...professional(), accountStatus }, plan())).rejects.toThrow(/approved/);
  expect(gateway.created).toHaveLength(0);
});

test('verify and webhook arriving together fulfil once', async () => {
  const buyer = professional();
  const created = await order(buyer, pack());
  const payment = gateway.pay(created.gatewayOrderId, 250_000);

  await Promise.all([verify(buyer, created, payment.id), deliver(payment), deliver(payment)]);

  expect(await statusOf(created.orderId)).toBe('paid');
  expect(await count('payments')).toBe(1);
  expect(await count('point_lots')).toBe(1);
  expect((await getWallet(em(), String(buyer.accountId))).balance).toBe(5000);
  const events = await sql(em(), "select 1 from outbox_events where routing_key = 'order.paid'");
  expect(events).toHaveLength(1);
});

test('a webhook delivered again with the same event id does nothing', async () => {
  const created = await order(professional(), pack());
  const payment = gateway.pay(created.gatewayOrderId, 250_000);

  expect(await deliver(payment, 'evt_1')).toBe('handled');
  expect(await deliver(payment, 'evt_1')).toBe('duplicate');
});

test('a webhook or a verify with a bad signature changes nothing', async () => {
  const buyer = professional();
  const created = await order(buyer, pack());
  const payment = gateway.pay(created.gatewayOrderId, 250_000);
  const { body } = webhook(payment);

  await expect(
    handleWebhook(em(), CONFIG, { body, signature: hmac('wrong', body), eventId: 'e' }),
  ).rejects.toThrow(/signature/i);
  await expect(
    verifyOrder(em(), CONFIG, buyer, created.orderId, {
      razorpayPaymentId: payment.id,
      razorpaySignature: hmac('wrong', `${created.gatewayOrderId}|${payment.id}`),
    }),
  ).rejects.toThrow(/signature/i);
  expect(await statusOf(created.orderId)).toBe('created');
});

test.each([
  ['amount', { amount: 100 }],
  ['currency', { currency: 'USD' }],
])('a payment with the wrong %s is not fulfilled and is audited', async (_name, wrong) => {
  const created = await order(professional(), pack());

  await deliver(gateway.pay(created.gatewayOrderId, 250_000, wrong));

  expect(await statusOf(created.orderId)).toBe('failed');
  expect(await count('point_lots')).toBe(0);
  const audits = await sql(
    em(),
    "select 1 from outbox_events where envelope->'payload'->>'action' = 'payment.mismatch'",
  );
  expect(audits).toHaveLength(1);
});

test('a payment that is only authorised waits for its capture', async () => {
  const buyer = professional();
  const created = await order(buyer, pack());
  const payment = gateway.pay(created.gatewayOrderId, 250_000, { status: 'authorized' });

  expect(await verify(buyer, created, payment.id)).toEqual({ status: 'created' });
});

test('another user cannot verify an order', async () => {
  const created = await order(professional(), pack());
  const payment = gateway.pay(created.gatewayOrderId, 250_000);

  await expect(verify(professional(), created, payment.id)).rejects.toThrow(/not found/i);
});

test('two paid plan orders give consecutive periods', async () => {
  const buyer = professional();
  const orders = [await order(buyer, plan()), await order(buyer, plan())];

  await Promise.all(orders.map((o) => deliver(gateway.pay(o.gatewayOrderId, 99_900))));

  const periods = await sql<{ start: string; end: string }>(
    em(),
    'select period_start as "start", period_end as "end" from subscriptions order by period_start',
  );
  expect(periods).toHaveLength(2);
  expect(periods[1]?.start).toEqual(periods[0]?.end);
});

test('a second fee order for one requirement returns the open one', async () => {
  const buyer = { userId: randomUUID() };
  const requirementId = randomUUID();
  gateway.requirements.set(requirementId, { buyerId: buyer.userId, status: 'pending_payment' });
  const fee: OrderInput = { type: 'requirement_fee', requirementId, billingDetails };

  const first = await order(buyer, fee);
  const second = await order(buyer, fee);

  expect(second.orderId).toBe(first.orderId);
  expect(first.amount).toBe('50000');
  expect(gateway.created).toHaveLength(1);
});

test.each([
  ['someone else’s', { buyerId: randomUUID(), status: 'pending_payment' }],
  ['not awaiting payment', { buyerId: 'self', status: 'live' }],
])('a fee order for a requirement that is %s is refused', async (_name, requirement) => {
  const buyer = { userId: randomUUID() };
  const requirementId = randomUUID();
  gateway.requirements.set(requirementId, {
    ...requirement,
    buyerId: requirement.buyerId === 'self' ? buyer.userId : requirement.buyerId,
  });

  await expect(
    order(buyer, { type: 'requirement_fee', requirementId, billingDetails }),
  ).rejects.toThrow();
  expect(gateway.created).toHaveLength(0);
});

test('money captured on an expired order still fulfils it', async () => {
  const created = await order(professional(), pack());
  await sql(em(), "update orders set status = 'expired' where id = ?", [created.orderId]);

  await deliver(gateway.pay(created.gatewayOrderId, 250_000));

  expect(await statusOf(created.orderId)).toBe('paid');
});

test('a second paid fee order for a requirement is recorded for a refund, not fulfilled', async () => {
  const buyer = { userId: randomUUID() };
  const requirementId = randomUUID();
  gateway.requirements.set(requirementId, { buyerId: buyer.userId, status: 'pending_payment' });
  const fee: OrderInput = { type: 'requirement_fee', requirementId, billingDetails };
  const old = await order(buyer, fee);
  await sql(em(), "update orders set status = 'expired' where id = ?", [old.orderId]);
  const fresh = await order(buyer, fee);
  await deliver(gateway.pay(fresh.gatewayOrderId, 50_000));

  await deliver(gateway.pay(old.gatewayOrderId, 50_000));

  expect(await statusOf(old.orderId)).toBe('expired');
  expect(await count('payments')).toBe(2);
  const audits = await sql(
    em(),
    "select 1 from outbox_events where envelope->'payload'->>'action' = 'payment.needs_refund'",
  );
  expect(audits).toHaveLength(1);
});

test('reconciliation fulfils a paid order, and expires an unpaid one only after a day', async () => {
  const buyer = professional();
  const paid = await order(buyer, pack());
  const fresh = await order(buyer, pack());
  const stale = await order(buyer, pack());
  gateway.pay(paid.gatewayOrderId, 250_000);
  const age = (id: string, hours: number) =>
    sql(em(), 'update orders set created_at = now() - make_interval(hours => ?) where id = ?', [
      hours,
      id,
    ]);
  await age(paid.orderId, 1);
  await age(fresh.orderId, 1);
  await age(stale.orderId, 25);

  await reconcileOrders(em(), CONFIG, () => undefined);

  expect(await statusOf(paid.orderId)).toBe('paid');
  expect(await statusOf(fresh.orderId)).toBe('created');
  expect(await statusOf(stale.orderId)).toBe('expired');
});

test('without Razorpay keys, ordering answers PAYMENTS_UNAVAILABLE', async () => {
  const rest = {
    leadUrl: CONFIG.leadUrl,
    identityUrl: CONFIG.identityUrl,
    currency: CONFIG.currency,
    timezone: CONFIG.timezone,
  };

  await expect(
    createOrder(em(), rest, professional(), 'k-000000001', pack()),
  ).rejects.toMatchObject({ code: 'PAYMENTS_UNAVAILABLE', httpStatus: 503 });
});

test('a mismatched payment is audited once, however often reconciliation and the webhook see it', async () => {
  const created = await order(professional(), pack());
  const payment = gateway.pay(created.gatewayOrderId, 100);
  await sql(em(), "update orders set created_at = now() - interval '20 minutes'");

  await reconcileOrders(em(), CONFIG, () => undefined);
  await reconcileOrders(em(), CONFIG, () => undefined);
  await deliver(payment);

  const audits = await sql(
    em(),
    "select 1 from outbox_events where envelope->'payload'->>'action' = 'payment.mismatch'",
  );
  expect(audits).toHaveLength(1);
});

test('a plan that is not for the buyer account type cannot be bought', async () => {
  gateway.state.accountType = 'consultant';

  await expect(order(professional(), plan())).rejects.toThrow(/account type/);

  expect(gateway.created).toHaveLength(0);
});
