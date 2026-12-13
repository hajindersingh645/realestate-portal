import { beforeEach, expect, test, vi } from 'vitest';
import { testApp } from '../../test/app.js';
import * as service from './settings.service.js';

vi.mock('./settings.service.js', async (load) => ({
  ...(await load<typeof service>()),
  saveSetting: vi.fn(),
  listSettings: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
});

test('PUT /admin/settings/:key, without admin.billing.manage, returns 403', async () => {
  const { app, headers } = await testApp([]);

  const res = await app.inject({
    method: 'PUT',
    url: '/admin/settings/requirement.fee',
    headers,
    payload: { value: '1' },
  });

  expect(res.statusCode).toBe(403);
});

test.each([
  ['requirement.fee', 50_000],
  ['requirement.fee', '0'],
  ['points.unlockCost', 0],
  ['subscription.renewalMode', 'sometimes'],
  ['tax', { ratePercent: 101, splitWithinState: true }],
  ['seller.registrations', []],
  ['unknown.key', 1],
])('PUT /admin/settings/%s, with %j, returns 400', async (key, value) => {
  const { app, headers } = await testApp(['admin.billing.manage']);

  const res = await app.inject({
    method: 'PUT',
    url: `/admin/settings/${key}`,
    headers,
    payload: { value },
  });

  expect(res.statusCode).toBe(400);
  expect(service.saveSetting).not.toHaveBeenCalled();
});
