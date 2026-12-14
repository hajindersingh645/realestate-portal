import {
  AppError,
  ConflictError,
  NotFoundError,
  sql,
  uuidv7,
  ValidationError,
  type Em,
} from '@hanu/service-kit';
import { Type } from 'typebox';
import { Value } from 'typebox/value';
import type { RazorpayKeys } from '../../load-config.js';
import {
  createCustomer,
  createGatewayOrder,
  deleteGatewayToken,
  fetchOrderPayments,
  fetchPayment,
  signatureMatches,
  type GatewayPayment,
} from '../../razorpay.js';
import { autoRenewOpen, cancelByToken, recordConsent, type Cancelled } from '../mandates/index.js';
import { settleRefund } from '../refunds/refunds.service.js';
import { markPaid } from './mark-paid.js';
import { itemId, price, splitTax, type Buyer, type OrderInput } from './pricing.js';

export type { Buyer, OrderInput } from './pricing.js';

export interface OrdersConfig {
  razorpay?: RazorpayKeys;
  leadUrl: string;
  identityUrl: string;
  currency: string;
  timezone: string;
}

export interface Checkout {
  orderId: string;
  gatewayOrderId: string;
  keyId: string;
  amount: string;
  currency: string;
  customerId?: string;
}

export class PaymentsUnavailableError extends AppError {
  constructor() {
    super('PAYMENTS_UNAVAILABLE', 'Payments are not open yet', 503);
  }
}

function keysOf(config: OrdersConfig): RazorpayKeys {
  if (config.razorpay === undefined) throw new PaymentsUnavailableError();
  return config.razorpay;
}

interface Stored {
  id: string;
  userId: string;
  purpose: string;
  itemId: string;
  status: string;
}

const STORED = `id, user_id as "userId", purpose, item->>'id' as "itemId", status`;

async function byKey(em: Em, userId: string, key: string): Promise<Stored | undefined> {
  const [row] = await sql<Stored>(
    em,
    `select ${STORED} from orders where user_id = ? and idempotency_key = ?`,
    [userId, key],
  );
  return row;
}

/** The order this request means: the key's own, a new one, or the open fee order. */
async function findOrCreate(
  em: Em,
  config: OrdersConfig,
  buyer: Buyer,
  key: string,
  input: OrderInput,
): Promise<string> {
  const same = (order: Stored): string => {
    if (order.purpose !== input.type || order.itemId !== itemId(input)) {
      throw new ConflictError('This Idempotency-Key was used for another order');
    }
    return order.id;
  };
  const existing = await byKey(em, buyer.userId, key);
  if (existing !== undefined) return same(existing);

  const priced = await price(em, config, buyer, input);
  const [tax] = await sql<{ rate: number }>(
    em,
    `select (value->>'ratePercent')::int as rate from settings where key = 'tax'
      order by version desc limit 1`,
  );
  const split = splitTax(priced.total, tax?.rate ?? 0);
  const [created] = await sql<{ id: string }>(
    em,
    `insert into orders (id, user_id, account_id, purpose, item, reference_id, currency, amount,
                         tax_amount, total_amount, billing_details, idempotency_key)
     values (?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?, ?::jsonb, ?)
     on conflict do nothing returning id`,
    [
      uuidv7(),
      buyer.userId,
      priced.accountId,
      input.type,
      JSON.stringify({ ...priced.item, taxRate: tax?.rate ?? 0 }),
      priced.referenceId,
      config.currency,
      String(split.amount),
      String(split.tax),
      String(priced.total),
      JSON.stringify(input.billingDetails),
      key,
    ],
  );
  if (created !== undefined) return created.id;
  const raced = await byKey(em, buyer.userId, key);
  if (raced !== undefined) return same(raced);
  // The one other unique rule: a requirement has one open or paid fee order (plan ruling 6).
  const [open] = await sql<Stored>(
    em,
    `select ${STORED} from orders
      where purpose = 'requirement_fee' and reference_id = ? and status in ('created', 'paid')`,
    [priced.referenceId],
  );
  if (open?.userId !== buyer.userId || open.status !== 'created') {
    throw new ConflictError('This requirement fee is already paid');
  }
  return open.id;
}

export async function createOrder(
  em: Em,
  config: OrdersConfig,
  buyer: Buyer,
  idempotencyKey: string,
  input: OrderInput,
): Promise<Checkout> {
  const keys = keysOf(config);
  const mandate = input.type === 'subscription' ? input.autoRenew : undefined;
  if (mandate !== undefined && !(await autoRenewOpen(em))) {
    throw new ConflictError('Automatic renewal is not available');
  }
  const orderId = await findOrCreate(em, config, buyer, idempotencyKey, input);
  // The row lock is held across the gateway call, so a retry cannot open a second gateway order.
  return await em.transactional(async (tx) => {
    const [order] = await sql<{ gatewayOrderId: string | null; total: string; currency: string }>(
      tx,
      `select gateway_order_id as "gatewayOrderId", total_amount::text as total, currency
         from orders where id = ? for update`,
      [orderId],
    );
    if (order === undefined) throw new NotFoundError('Order not found');
    let { gatewayOrderId } = order;
    let customerId: string | undefined;
    if (gatewayOrderId === null) {
      let authorise = {};
      if (mandate !== undefined && buyer.accountId !== undefined) {
        customerId = await createCustomer(keys, {
          name: input.billingDetails.name,
          email: mandate.email,
          contact: mandate.phone,
        });
        authorise = {
          customer_id: customerId,
          method: mandate.method,
          token: { max_amount: Number(order.total), frequency: 'as_presented' },
        };
        await recordConsent(tx, {
          ...mandate,
          accountId: buyer.accountId,
          userId: buyer.userId,
          orderId,
          gatewayCustomerId: customerId,
          maxAmount: order.total,
        });
      }
      gatewayOrderId = await createGatewayOrder(keys, {
        amount: Number(order.total),
        currency: order.currency,
        receipt: orderId,
        ...authorise,
      });
      await sql(tx, 'update orders set gateway_order_id = ? where id = ?', [
        gatewayOrderId,
        orderId,
      ]);
    } else if (mandate !== undefined) {
      const [kept] = await sql<{ id: string }>(
        tx,
        'select gateway_customer_id as id from payment_mandates where order_id = ?',
        [orderId],
      );
      customerId = kept?.id;
    }
    return {
      ...(customerId === undefined ? {} : { customerId }),
      orderId,
      gatewayOrderId,
      keyId: keys.keyId,
      amount: order.total,
      currency: order.currency,
    };
  });
}

/** Tidying only: the mandate is already cancelled here, so a failed delete stops no renewal. */
async function dropTokens(keys: RazorpayKeys | undefined, gone: Cancelled[]): Promise<void> {
  if (keys === undefined) return;
  await Promise.allSettled(
    gone.map(async ({ customerId, tokenId }) => {
      if (tokenId !== null) await deleteGatewayToken(keys, customerId, tokenId);
    }),
  );
}

async function fulfil(
  em: Em,
  config: OrdersConfig,
  keys: RazorpayKeys,
  orderId: string,
  payment: GatewayPayment,
): Promise<void> {
  const replaced: Cancelled[] = [];
  await markPaid(em, orderId, payment, config.timezone, replaced);
  await dropTokens(keys, replaced);
}

/** The browser's report after checkout. The payment itself is read from the gateway. */
export async function verifyOrder(
  em: Em,
  config: OrdersConfig,
  buyer: Buyer,
  orderId: string,
  proof: { razorpayPaymentId: string; razorpaySignature: string },
): Promise<{ status: string }> {
  const keys = keysOf(config);
  const [order] = await sql<{ gatewayOrderId: string }>(
    em,
    `select gateway_order_id as "gatewayOrderId" from orders
      where id = ? and user_id = ? and gateway_order_id is not null`,
    [orderId, buyer.userId],
  );
  if (order === undefined) throw new NotFoundError('Order not found');
  const signed = `${order.gatewayOrderId}|${proof.razorpayPaymentId}`;
  if (!signatureMatches(keys.keySecret, signed, proof.razorpaySignature)) {
    throw new ValidationError('Invalid payment signature');
  }
  const payment = await fetchPayment(keys, proof.razorpayPaymentId);
  if (payment.order_id !== order.gatewayOrderId) {
    throw new ValidationError('That payment belongs to another order');
  }
  await fulfil(em, config, keys, orderId, payment);
  const [after] = await sql<{ status: string }>(em, 'select status from orders where id = ?', [
    orderId,
  ]);
  return { status: after?.status ?? 'created' };
}

const WebhookBody = Type.Object({
  event: Type.String(),
  payload: Type.Object({
    payment: Type.Object({
      entity: Type.Object({
        id: Type.String(),
        order_id: Type.String(),
        amount: Type.Integer(),
        currency: Type.String(),
        status: Type.String(),
      }),
    }),
  }),
});
const PAID_EVENTS = new Set(['payment.captured', 'order.paid']);
const TokenBody = Type.Object({
  event: Type.String(),
  payload: Type.Object({
    token: Type.Object({ entity: Type.Object({ id: Type.String() }) }),
  }),
});
const WITHDRAWN = new Set(['token.cancelled', 'token.rejected', 'token.paused']);
const RefundBody = Type.Object({
  event: Type.String(),
  payload: Type.Object({
    refund: Type.Object({
      entity: Type.Object({
        id: Type.String(),
        payment_id: Type.String(),
        amount: Type.Integer(),
        receipt: Type.Optional(Type.Union([Type.String(), Type.Null()])),
        status: Type.String(),
      }),
    }),
  }),
});
const REFUND_EVENTS = new Set(['refund.processed', 'refund.failed']);

/** False when this delivery was already handled. Written in the caller's transaction. */
async function remember(tx: Em, delivery: { body: string; eventId: string }): Promise<boolean> {
  const [fresh] = await sql(
    tx,
    `insert into webhook_events (id, gateway, event_id, payload, processed_at)
     values (?, 'razorpay', ?, ?::jsonb, now()) on conflict (gateway, event_id) do nothing
     returning id`,
    [uuidv7(), delivery.eventId, delivery.body],
  );
  return fresh !== undefined;
}

/**
 * The signature is checked over the exact bytes received. The event is remembered in the same
 * transaction that acts on it, so a delivery that fails is tried again.
 */
export async function handleWebhook(
  em: Em,
  config: OrdersConfig,
  delivery: { body: string; signature: string; eventId: string },
): Promise<'handled' | 'duplicate' | 'ignored'> {
  const keys = keysOf(config);
  if (!signatureMatches(keys.webhookSecret, delivery.body, delivery.signature)) {
    throw new ValidationError('Invalid webhook signature');
  }
  const parsed: unknown = JSON.parse(delivery.body);
  if (Value.Check(TokenBody, parsed) && WITHDRAWN.has(parsed.event)) {
    // Safe to repeat: a cancelled mandate stays cancelled.
    await cancelByToken(em, parsed.payload.token.entity.id);
    return 'handled';
  }
  if (Value.Check(RefundBody, parsed) && REFUND_EVENTS.has(parsed.event)) {
    const refund = parsed.payload.refund.entity;
    return await em.transactional(async (tx) => {
      if (!(await remember(tx, delivery))) return 'duplicate';
      await settleRefund(tx, config.timezone, refund);
      return 'handled';
    });
  }
  if (!Value.Check(WebhookBody, parsed) || !PAID_EVENTS.has(parsed.event)) return 'ignored';
  const payment = parsed.payload.payment.entity;
  const replaced: Cancelled[] = [];
  const result = await em.transactional(async (tx) => {
    if (!(await remember(tx, delivery))) return 'duplicate';
    const [order] = await sql<{ id: string }>(
      tx,
      'select id from orders where gateway_order_id = ?',
      [payment.order_id],
    );
    if (order === undefined) return 'ignored';
    await markPaid(tx, order.id, payment, config.timezone, replaced);
    return 'handled';
  });
  await dropTokens(config.razorpay, replaced);
  return result;
}

/**
 * Covers a lost webhook with a closed browser tab: asks the gateway about orders still open
 * after 15 minutes, and expires those unpaid after a day.
 */
export async function reconcileOrders(
  em: Em,
  config: OrdersConfig,
  onError: (error: unknown) => void,
): Promise<void> {
  const keys = config.razorpay;
  if (keys === undefined) return;
  // ponytail: 500 per run, oldest first; page through them if more are ever open in one day.
  const open = await sql<{ id: string; gatewayOrderId: string | null }>(
    em,
    `select id, gateway_order_id as "gatewayOrderId" from orders
      where status = 'created' and created_at < now() - interval '15 minutes'
      order by created_at limit 500`,
  );
  for (const order of open) {
    try {
      const payments =
        order.gatewayOrderId === null ? [] : await fetchOrderPayments(keys, order.gatewayOrderId);
      const captured = payments.find((payment) => payment.status === 'captured');
      if (captured !== undefined) await fulfil(em, config, keys, order.id, captured);
      else {
        await sql(
          em,
          `update orders set status = 'expired'
            where id = ? and status = 'created' and created_at < now() - interval '24 hours'`,
          [order.id],
        );
      }
    } catch (error) {
      onError(error);
    }
  }
}
