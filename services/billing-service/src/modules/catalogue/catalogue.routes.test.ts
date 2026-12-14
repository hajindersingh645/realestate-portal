import { beforeEach, expect, test, vi } from 'vitest';
import { testApp } from '../../test/app.js';
import * as service from './catalogue.service.js';

vi.mock('./catalogue.service.js');

beforeEach(() => {
  vi.resetAllMocks();
});

const pack = { id: '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c01', points: 5000, price: '250000' };

test('GET /point-packs, without a token, returns packs and no staff fields', async () => {
  vi.mocked(service.listPacks).mockResolvedValue([{ ...pack, createdBy: 'leak' } as never]);
  const { app } = await testApp();

  const res = await app.inject({ method: 'GET', url: '/point-packs' });

  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ data: [pack] });
});

test.each([
  ['GET', '/admin/plans'],
  ['POST', '/admin/plans'],
  ['GET', '/admin/point-packs'],
  ['POST', '/admin/point-packs'],
] as const)('%s %s, without admin.billing.manage, returns 403', async (method, url) => {
  const { app, headers } = await testApp(['billing.purchase']);

  const res = await app.inject({ method, url, headers, payload: {} });

  expect(res.statusCode).toBe(403);
});

test.each(['0', '-1', '1.5', 'abc'])(
  'POST /admin/point-packs, with price %s, returns 400',
  async (price) => {
    const { app, headers } = await testApp(['admin.billing.manage']);

    const res = await app.inject({
      method: 'POST',
      url: '/admin/point-packs',
      headers,
      payload: { points: 10, price },
    });

    expect(res.statusCode).toBe(400);
    expect(service.createPackForStaff).not.toHaveBeenCalled();
  },
);
