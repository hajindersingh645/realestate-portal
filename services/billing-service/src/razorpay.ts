import { createHmac, timingSafeEqual } from 'node:crypto';
import { UpstreamError } from '@hanu/service-kit';
import type { RazorpayKeys } from './load-config.js';

/** Everything that talks to the payment gateway. Another gateway means rewriting this file. */
const BASE = 'https://api.razorpay.com/v1';

export interface GatewayPayment {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
  method?: string;
  /** Set on payments that authorise or use a mandate. */
  token_id?: string;
}

/** A definite no (4xx): sending the same request again will not change the answer. */
export class GatewayRefusedError extends UpstreamError {}

async function call<T>(
  keys: RazorpayKeys,
  path: string,
  body?: object,
  method = body === undefined ? 'GET' : 'POST',
): Promise<T> {
  const basic = Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString('base64');
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      headers: { authorization: `Basic ${basic}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new UpstreamError('The payment gateway did not answer');
  }
  if (response.status >= 400 && response.status < 500) {
    throw new GatewayRefusedError('The payment gateway refused the request');
  }
  if (!response.ok) throw new UpstreamError('The payment gateway did not answer');
  return (await response.json()) as T;
}

export async function createGatewayOrder(
  keys: RazorpayKeys,
  order: {
    amount: number;
    currency: string;
    receipt: string;
    /** For an order that also authorises a mandate. */
    customer_id?: string;
    method?: 'card' | 'upi';
    token?: { max_amount: number; frequency: 'as_presented' };
  },
): Promise<string> {
  const created = await call<{ id: string }>(keys, '/orders', { ...order, payment_capture: true });
  return created.id;
}

export async function fetchPayment(keys: RazorpayKeys, id: string): Promise<GatewayPayment> {
  return await call<GatewayPayment>(keys, `/payments/${encodeURIComponent(id)}`);
}

export async function fetchOrderPayments(
  keys: RazorpayKeys,
  gatewayOrderId: string,
): Promise<GatewayPayment[]> {
  const path = `/orders/${encodeURIComponent(gatewayOrderId)}/payments`;
  return (await call<{ items: GatewayPayment[] }>(keys, path)).items;
}

export async function createCustomer(
  keys: RazorpayKeys,
  customer: { name: string; email: string; contact: string },
): Promise<string> {
  const created = await call<{ id: string }>(keys, '/customers', {
    ...customer,
    fail_existing: '0',
  });
  return created.id;
}

export interface GatewayRefund {
  id: string;
  payment_id: string;
  amount: number;
  /** Our refund id, sent when it was created. */
  receipt?: string | null;
  status: string;
}

/** Asks for money back on a captured payment; our refund id goes as the receipt. */
export async function createRefund(
  keys: RazorpayKeys,
  paymentId: string,
  refund: { amount: number; receipt: string },
): Promise<GatewayRefund> {
  const path = `/payments/${encodeURIComponent(paymentId)}/refunds`;
  return await call<GatewayRefund>(keys, path, { ...refund, speed: 'normal' });
}

export async function fetchPaymentRefunds(
  keys: RazorpayKeys,
  paymentId: string,
): Promise<GatewayRefund[]> {
  const path = `/payments/${encodeURIComponent(paymentId)}/refunds?count=100`;
  return (await call<{ items: GatewayRefund[] }>(keys, path)).items;
}

/** Debits a mandate for an order. The result also arrives by webhook. */
export async function chargeToken(
  keys: RazorpayKeys,
  payment: {
    email: string;
    contact: string;
    amount: number;
    currency: string;
    order_id: string;
    customer_id: string;
    token: string;
  },
): Promise<void> {
  await call(keys, '/payments/create/recurring', { ...payment, recurring: '1' });
}

export async function deleteGatewayToken(
  keys: RazorpayKeys,
  customerId: string,
  tokenId: string,
): Promise<void> {
  const path = `/customers/${encodeURIComponent(customerId)}/tokens/${encodeURIComponent(tokenId)}`;
  await call(keys, path, undefined, 'DELETE');
}

/** HMAC-SHA256 in hex, compared in constant time. */
export function signatureMatches(secret: string, data: string, signature: string): boolean {
  const expected = Buffer.from(createHmac('sha256', secret).update(data).digest('hex'));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
