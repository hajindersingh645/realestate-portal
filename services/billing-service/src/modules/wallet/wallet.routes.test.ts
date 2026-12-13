import { beforeEach, expect, test, vi } from 'vitest';
import { testApp } from '../../test/app.js';
import * as service from './wallet.service.js';

vi.mock('./wallet.service.js');

beforeEach(() => {
  vi.resetAllMocks();
});

const ID = '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c01';
const body = { idempotencyKey: 'k', accountId: ID, action: 'lead.unlock', referenceId: ID };

test('POST /internal/charges answers 200 with the outcome, declined included', async () => {
  vi.mocked(service.charge).mockResolvedValue({ status: 'declined', reason: 'no_subscription' });
  const { app } = await testApp();

  const res = await app.inject({ method: 'POST', url: '/internal/charges', payload: body });

  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ status: 'declined', reason: 'no_subscription' });
});

test.each([{ action: 'lead.gift' }, { accountId: 'x' }, { idempotencyKey: '' }])(
  'POST /internal/charges, with %j, returns 400 and charges nothing',
  async (bad) => {
    const { app } = await testApp();

    const res = await app.inject({
      method: 'POST',
      url: '/internal/charges',
      payload: { ...body, ...bad },
    });

    expect(res.statusCode).toBe(400);
    expect(service.charge).not.toHaveBeenCalled();
  },
);

test('GET /wallet, for a user with no account, returns 403', async () => {
  const { app, headers } = await testApp(['billing.purchase']);

  const res = await app.inject({ method: 'GET', url: '/wallet', headers });

  expect(res.statusCode).toBe(403);
});

test('GET /wallet asks only for the caller’s own account', async () => {
  vi.mocked(service.getWallet).mockResolvedValue({ balance: 0, subscription: null, ledger: [] });
  const { app, headers } = await testApp(['billing.purchase'], { acc: ID });

  const res = await app.inject({ method: 'GET', url: '/wallet', headers });

  expect(res.statusCode).toBe(200);
  expect(service.getWallet).toHaveBeenCalledWith(expect.anything(), ID);
});

test.each([
  ['GET', `/admin/accounts/${ID}/wallet`],
  ['POST', `/admin/accounts/${ID}/points`],
] as const)('%s %s, without admin.billing.manage, returns 403', async (method, url) => {
  const { app, headers } = await testApp(['billing.purchase'], { acc: ID });

  const res = await app.inject({ method, url, headers, payload: {} });

  expect(res.statusCode).toBe(403);
});
