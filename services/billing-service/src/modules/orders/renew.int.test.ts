import { sql, type Orm } from '@hanu/service-kit';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createBillingOrm } from '../../orm.js';
import { CONFIG, fakeGateway, hmac, webhook } from '../../test/razorpay.js';
import { DB_URL, staff, truncateCatalogue } from '../../test/testing.js';
import { createPlanVersion } from '../catalogue/index.js';
import { cancelForAccount, mandateOf } from '../mandates/index.js';
import { createOrder, handleWebhook, type Buyer, type OrderInput } from './orders.service.js';
import { renewSubscriptions } from './renew.service.js';

let orm: Orm;
let gateway: ReturnType<typeof fakeGateway>;
let priceId: string;
let errors: unknown[];
const em = () => orm.em.fork();
const billingDetails = { name: 'Asha', address: 'SCO 1, Mohali', stateCode: '03' };
const autoRenew = { method: 'upi' as const, email: 'asha@example.com', phone: '+919815012345' };

const mode = (value: 'manual' | 'auto') =>
  sql(
    em(),
    `insert into settings (key, version, value, changed_at)
     select key, max(version) + 1, ?::jsonb, now() from settings
      where key = 'subscription.renewalMode' group by key`,
    [JSON.stringify(value)],
  );

beforeAll(async () => {
  orm = await createBillingOrm(DB_URL, 'billing');
  await orm.migrator.up();
});
beforeEach(async () => {
  await truncateCatalogue(em());
  await sql(em(), 'truncate orders, payments, webhook_events cascade');
  await sql(em(), "delete from settings where key = 'subscription.renewalMode' and version > 1");
  await mode('auto');
  gateway = fakeGateway();
  errors = [];
  const plan = await createPlanVersion(em(), staff(), {
    code: 'basic',
    name: 'Basic',
    accountTypes: ['agent'],
    limits: { leadUnlocks: 5, activeListings: 5 },
    prices: [{ interval: 'monthly', amount: '99900' }],
  });
  priceId = String(plan.prices[0]?.id);
});
afterEach(() => {
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await sql(em(), "delete from settings where key = 'subscription.renewalMode' and version > 1");
  await orm.close();
});

const professional = (): Buyer => ({
  userId: randomUUID(),
  accountId: randomUUID(),
  accountStatus: 'approved',
});

const deliver = async (event: ReturnType<typeof webhook>) =>
  await handleWebhook(em(), CONFIG, { ...event, eventId: randomUUID() });

/** Buys the plan, with a mandate unless told not to, and moves its end to in twelve hours. */
async function ending(mandate = true) {
  const buyer = professional();
  const input: OrderInput = {
    type: 'subscription',
    planPriceId: priceId,
    billingDetails,
    ...(mandate ? { autoRenew } : {}),
  };
  const checkout = await createOrder(em(), CONFIG, buyer, randomUUID(), input);
  await deliver(
    webhook(gateway.pay(checkout.gatewayOrderId, 99900, mandate ? { token_id: 'token_1' } : {})),
  );
  await sql(
    em(),
    `update subscriptions set period_start = now() - interval '29 days',
            period_end = now() + interval '12 hours' where account_id = ?`,
    [buyer.accountId],
  );
  return { buyer, checkout };
}

const renew = () => renewSubscriptions(em(), CONFIG, (error) => errors.push(error));
const periods = (buyer: Buyer) =>
  sql<{ autoRenew: boolean }>(
    em(),
    `select auto_renew as "autoRenew" from subscriptions where account_id = ? order by period_start`,
    [buyer.accountId],
  );

test('checkout with autoRenew authorises a mandate, active once the payment is captured', async () => {
  const { buyer, checkout } = await ending();

  expect(checkout.customerId).toBe('cust_1');
  expect(gateway.created[0]).toMatchObject({ customer_id: 'cust_1', token: { max_amount: 99900 } });
  expect(await mandateOf(em(), buyer.accountId)).toMatchObject({ active: true, method: 'upi' });
  expect(await periods(buyer)).toEqual([{ autoRenew: true }]);
});

test('checkout with autoRenew while the mode is manual is refused and creates no order', async () => {
  await mode('manual');

  await expect(ending()).rejects.toMatchObject({ httpStatus: 409 });
  expect(gateway.created).toHaveLength(0);
});

test('the job run twice orders and debits once; the captured debit adds the next period', async () => {
  const { buyer } = await ending();

  await renew();
  await renew();

  expect(errors).toEqual([]);
  expect(gateway.created).toHaveLength(2);
  expect(gateway.debits).toEqual([expect.objectContaining({ amount: 99900, token: 'token_1' })]);
  const debit = gateway.debits[0];
  await deliver(webhook(gateway.pay(String(debit?.order_id), 99900, { token_id: 'token_1' })));
  expect(await periods(buyer)).toEqual([{ autoRenew: true }, { autoRenew: true }]);
});

test('switching the mode takes effect on the next run, without a restart', async () => {
  await ending();
  await mode('manual');
  await renew();
  expect(gateway.debits).toHaveLength(0);

  await mode('auto');
  await renew();

  expect(gateway.debits).toHaveLength(1);
});

test('an account without a mandate, or that cancelled it, is left alone', async () => {
  await ending(false);
  const { buyer } = await ending();
  await cancelForAccount(em(), String(buyer.accountId));

  await renew();

  expect(gateway.debits).toHaveLength(0);
  expect(await periods(buyer)).toEqual([{ autoRenew: false }]);
});

test('a mandate withdrawn at the gateway is cancelled', async () => {
  const { buyer } = await ending();
  const body = JSON.stringify({
    event: 'token.cancelled',
    payload: { token: { entity: { id: 'token_1' } } },
  });
  const signature = hmac(CONFIG.razorpay?.webhookSecret ?? '', body);

  await deliver({ body, signature });
  await renew();

  expect(await mandateOf(em(), buyer.accountId)).toMatchObject({ active: false });
  expect(gateway.debits).toHaveLength(0);
});

test('a refused debit is reported, not asked again, and the plan is left to lapse', async () => {
  const { buyer } = await ending();
  gateway.state.debitFails = true;

  await renew();
  await renew();

  expect(gateway.debits).toHaveLength(1);
  expect(errors).toHaveLength(1);
  expect(await periods(buyer)).toHaveLength(1);
});

test('a price now above what was consented to is not debited', async () => {
  await ending();
  await createPlanVersion(em(), staff(), {
    code: 'basic',
    name: 'Basic',
    accountTypes: ['agent'],
    limits: { leadUnlocks: 5, activeListings: 5 },
    prices: [{ interval: 'monthly', amount: '129900' }],
  });

  await renew();

  expect(gateway.debits).toHaveLength(0);
});

test('authorising a new mandate deletes the replaced token at the gateway', async () => {
  const { buyer } = await ending();
  const input: OrderInput = {
    type: 'subscription',
    planPriceId: priceId,
    billingDetails,
    autoRenew,
  };
  const again = await createOrder(em(), CONFIG, buyer, randomUUID(), input);

  await deliver(webhook(gateway.pay(again.gatewayOrderId, 99900, { token_id: 'token_2' })));

  expect(gateway.deletedTokens).toEqual(['token_1']);
});
