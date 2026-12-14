import { createHmac, randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import type { OrdersConfig } from '../modules/orders/index.js';

/** Test-only: Razorpay, lead-service and identity-service, intercepted at `fetch`. Nothing leaves the machine. */
export const CONFIG: OrdersConfig = {
  razorpay: { keyId: 'rzp_test_key', keySecret: 'key_secret', webhookSecret: 'hook_secret' },
  leadUrl: 'http://lead.test',
  identityUrl: 'http://identity.test',
  currency: 'INR',
  timezone: 'Asia/Kolkata',
};

export const hmac = (secret: string, data: string): string =>
  createHmac('sha256', secret).update(data).digest('hex');

export interface FakePayment {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
  method: string;
  token_id?: string;
}

export function fakeGateway() {
  const payments = new Map<string, FakePayment>();
  const requirements = new Map<string, { buyerId: string; status: string }>();
  const created: {
    amount: number;
    currency: string;
    receipt: string;
    customer_id?: string;
    token?: { max_amount: number };
  }[] = [];
  const debits: { order_id: string; amount: number; token: string }[] = [];
  const deletedTokens: string[] = [];
  const state = {
    debitFails: false,
    accountType: 'agent',
    /** What Razorpay answers to a new refund: its status, or `down` for no answer. */
    refund: 'processed' as 'processed' | 'pending' | 'down' | 'refused',
  };
  const refunds: {
    id: string;
    payment_id: string;
    amount: number;
    receipt: string;
    status: string;
  }[] = [];

  const fetchFake = vi.fn((url: string, init?: RequestInit) => {
    const { hostname, pathname } = new URL(url);
    if (hostname === 'lead.test') {
      const found = requirements.get(pathname.split('/').at(-1) ?? '');
      return Promise.resolve(
        found === undefined ? new Response(null, { status: 404 }) : Response.json(found),
      );
    }
    if (hostname === 'identity.test') {
      return Promise.resolve(Response.json({ data: [{ type: state.accountType }] }));
    }
    const ofPayment = /^\/v1\/payments\/([^/]+)\/refunds$/.exec(pathname);
    if (ofPayment !== null) {
      const paymentId = ofPayment[1] ?? '';
      if (init?.method !== 'POST') {
        return Promise.resolve(
          Response.json({ items: refunds.filter((r) => r.payment_id === paymentId) }),
        );
      }
      if (state.refund === 'refused') {
        return Promise.resolve(
          Response.json({ error: { code: 'BAD_REQUEST_ERROR' } }, { status: 400 }),
        );
      }
      const body = JSON.parse(init.body as string) as { amount: number; receipt: string };
      const refund = {
        id: `rfnd_${randomUUID()}`,
        payment_id: paymentId,
        amount: body.amount,
        receipt: body.receipt,
        status: state.refund === 'down' ? 'pending' : state.refund,
      };
      refunds.push(refund);
      if (state.refund === 'down') return Promise.reject(new Error('timeout'));
      return Promise.resolve(Response.json(refund));
    }
    if (pathname === '/v1/customers') {
      return Promise.resolve(Response.json({ id: 'cust_1' }));
    }
    if (pathname === '/v1/payments/create/recurring') {
      debits.push(JSON.parse(init?.body as string) as (typeof debits)[number]);
      return Promise.resolve(
        state.debitFails ? new Response(null, { status: 400 }) : Response.json({}),
      );
    }
    if (init?.method === 'DELETE') {
      deletedTokens.push(pathname.split('/').at(-1) ?? '');
      return Promise.resolve(Response.json({ deleted: true }));
    }
    if (pathname === '/v1/orders' && init?.method === 'POST') {
      created.push(JSON.parse(init.body as string) as (typeof created)[number]);
      return Promise.resolve(Response.json({ id: `order_${randomUUID()}` }));
    }
    const ofOrder = /^\/v1\/orders\/([^/]+)\/payments$/.exec(pathname);
    if (ofOrder !== null) {
      const items = [...payments.values()].filter((p) => p.order_id === ofOrder[1]);
      return Promise.resolve(Response.json({ items }));
    }
    const payment = payments.get(pathname.split('/').at(-1) ?? '');
    return Promise.resolve(
      payment === undefined ? new Response(null, { status: 400 }) : Response.json(payment),
    );
  });
  vi.stubGlobal('fetch', fetchFake);

  /** A captured payment for a gateway order, as Razorpay would report it. */
  function pay(gatewayOrderId: string, amount: number, extra: Partial<FakePayment> = {}) {
    const payment: FakePayment = {
      id: `pay_${randomUUID()}`,
      order_id: gatewayOrderId,
      amount,
      currency: 'INR',
      status: 'captured',
      method: 'upi',
      ...extra,
    };
    payments.set(payment.id, payment);
    return payment;
  }

  return { pay, requirements, created, debits, deletedTokens, refunds, state, fetch: fetchFake };
}

/** The webhook body Razorpay sends for a payment, with its signature. */
export function webhook(payment: FakePayment, event = 'payment.captured') {
  const body = JSON.stringify({ event, payload: { payment: { entity: payment } } });
  return { body, signature: hmac(CONFIG.razorpay?.webhookSecret ?? '', body) };
}

/** The webhook Razorpay sends when a refund settles or fails. */
export function refundWebhook(
  refund: { id: string; payment_id: string; amount: number; receipt: string },
  status: 'processed' | 'failed',
) {
  const body = JSON.stringify({
    event: `refund.${status}`,
    payload: { refund: { entity: { ...refund, status } } },
  });
  return { body, signature: hmac(CONFIG.razorpay?.webhookSecret ?? '', body) };
}
