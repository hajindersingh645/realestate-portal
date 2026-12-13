import { beforeEach, expect, test, vi } from 'vitest';
import { testApp } from '../../test/app.js';
import * as service from './mandates.service.js';

vi.mock('./mandates.service.js');

beforeEach(() => {
  vi.resetAllMocks();
});

const ID = '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c01';
const none = { available: true, active: false, method: null };

test.each(['GET', 'DELETE'] as const)(
  '%s /mandate, without billing.purchase, returns 403',
  async (method) => {
    const { app, headers } = await testApp([]);

    const res = await app.inject({ method, url: '/mandate', headers });

    expect(res.statusCode).toBe(403);
  },
);

test('DELETE /mandate cancels for the caller’s own account only', async () => {
  vi.mocked(service.cancelForAccount).mockResolvedValue([]);
  vi.mocked(service.mandateOf).mockResolvedValue(none);
  const { app, headers } = await testApp(['billing.purchase'], { acc: ID, accSt: 'approved' });

  const res = await app.inject({ method: 'DELETE', url: '/mandate', headers });

  expect(res.json()).toEqual(none);
  expect(vi.mocked(service.cancelForAccount).mock.calls[0]?.[1]).toBe(ID);
});
