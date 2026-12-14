import { beforeEach, expect, test, vi } from 'vitest';
import { testApp } from '../../test/app.js';
import * as service from './orders.service.js';

vi.mock('./orders.service.js');

beforeEach(() => {
  vi.resetAllMocks();
});

const ID = '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c01';
const body = {
  type: 'point_pack',
  packId: ID,
  billingDetails: { name: 'Asha', address: 'SCO 1, Mohali', stateCode: '03' },
};

test('POST /webhooks/razorpay, without a token, passes the exact raw body on', async () => {
  vi.mocked(service.handleWebhook).mockResolvedValue('handled');
  const { app } = await testApp();
  const raw = '{"event":"payment.captured",  "payload":{}}';

  const res = await app.inject({
    method: 'POST',
    url: '/webhooks/razorpay',
    headers: {
      'content-type': 'application/json',
      'x-razorpay-signature': 'sig',
      'x-razorpay-event-id': 'evt_1',
    },
    payload: raw,
  });

  expect(res.statusCode).toBe(200);
  expect(vi.mocked(service.handleWebhook).mock.calls[0]?.[2]).toEqual({
    body: raw,
    signature: 'sig',
    eventId: 'evt_1',
  });
});

test('POST /webhooks/razorpay, without a signature header, returns 400', async () => {
  const { app } = await testApp();

  const res = await app.inject({ method: 'POST', url: '/webhooks/razorpay', payload: {} });

  expect(res.statusCode).toBe(400);
  expect(service.handleWebhook).not.toHaveBeenCalled();
});

test('POST /orders, without an Idempotency-Key, returns 400', async () => {
  const { app, headers } = await testApp(['billing.purchase']);

  const res = await app.inject({ method: 'POST', url: '/orders', headers, payload: body });

  expect(res.statusCode).toBe(400);
});

test('POST /orders, with a key and billing details, answers 201 with the checkout', async () => {
  vi.mocked(service.createOrder).mockResolvedValue({
    orderId: ID,
    gatewayOrderId: 'order_1',
    keyId: 'k',
    amount: '250000',
    currency: 'INR',
  });
  const { app, headers } = await testApp(['billing.purchase']);

  const res = await app.inject({
    method: 'POST',
    url: '/orders',
    headers: { ...headers, 'idempotency-key': 'abcdefgh' },
    payload: body,
  });

  expect(res.statusCode).toBe(201);
  expect(res.json()).toMatchObject({ gatewayOrderId: 'order_1', amount: '250000' });
});

test('POST /orders, without billing.purchase, returns 403', async () => {
  const { app, headers } = await testApp([]);

  const res = await app.inject({ method: 'POST', url: '/orders', headers, payload: body });

  expect(res.statusCode).toBe(403);
});

test('GET /admin/orders, without admin.billing.manage, returns 403', async () => {
  const { app, headers } = await testApp(['billing.purchase']);

  const res = await app.inject({ method: 'GET', url: '/admin/orders', headers });

  expect(res.statusCode).toBe(403);
});
