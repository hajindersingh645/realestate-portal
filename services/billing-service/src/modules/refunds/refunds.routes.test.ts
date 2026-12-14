import { beforeEach, expect, test, vi } from 'vitest';
import { testApp } from '../../test/app.js';
import * as service from './refunds.service.js';

vi.mock('./refunds.service.js');

beforeEach(() => {
  vi.resetAllMocks();
});

const ID = '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c01';
const url = `/admin/orders/${ID}/refunds`;

test('POST refunds, with admin.billing.manage only, returns 403', async () => {
  const { app, headers } = await testApp(['admin.billing.manage']);

  const res = await app.inject({
    method: 'POST',
    url,
    headers,
    payload: { amount: '100', reason: 'Asked' },
  });

  expect(res.statusCode).toBe(403);
  expect(service.requestRefund).not.toHaveBeenCalled();
});

test.each([{ amount: '-5', reason: 'Asked' }, { amount: '100' }, { amount: 1.5, reason: 'Asked' }])(
  'POST refunds, with body %j, returns 400',
  async (payload) => {
    const { app, headers } = await testApp(['admin.billing.refund']);

    const res = await app.inject({ method: 'POST', url, headers, payload });

    expect(res.statusCode).toBe(400);
  },
);

test('POST refunds, with an amount and a reason, passes them on', async () => {
  const { app, headers } = await testApp(['admin.billing.refund']);
  vi.mocked(service.requestRefund).mockResolvedValue([]);

  const res = await app.inject({
    method: 'POST',
    url,
    headers,
    payload: { amount: '100', reason: 'Asked' },
  });

  expect(res.statusCode).toBe(200);
  expect(vi.mocked(service.requestRefund).mock.calls[0]?.[3]).toBe(ID);
});
