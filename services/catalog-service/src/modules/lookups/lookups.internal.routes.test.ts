import { type Orm, type ServiceConfig } from '@hanu/service-kit';
import { createTestKeys } from '@hanu/service-kit/testing';
import { beforeEach, expect, test, vi } from 'vitest';
import { buildApp } from '../../app.js';
import * as service from './lookups.service.js';

vi.mock('./lookups.service.js');

const keys = createTestKeys();
const config = {
  serviceName: 'catalog-service',
  logLevel: 'silent',
  jwtPublicKey: keys.publicKeyPem,
  platform: {
    country: 'IN',
    currency: 'INR',
    locale: 'en-IN',
    timezone: 'Asia/Kolkata',
    areaBaseUnit: 'sqft',
  },
} as ServiceConfig;
const orm = { em: { fork: () => ({}) } } as unknown as Orm;
beforeEach(() => {
  vi.resetAllMocks();
});

const get = async (group: string) => {
  const app = buildApp({ orm, config });
  return await app.inject({ method: 'GET', url: `/internal/lookups?group=${group}` });
};

test('GET /internal/lookups, for a known group, returns its codes without a token', async () => {
  vi.mocked(service.lookupStates).mockResolvedValue([
    { code: 'budget', label: 'Budget', isActive: true, meta: null },
  ]);

  const res = await get('lost_reason');

  expect(res.json()).toEqual({
    data: [{ code: 'budget', label: 'Budget', isActive: true, meta: null }],
  });
});

test('GET /internal/lookups, for an unknown group, returns 400', async () => {
  const res = await get('nope');

  expect(res.statusCode).toBe(400);
  expect(service.lookupStates).not.toHaveBeenCalled();
});

test('GET /internal/lookups, for dispute_outcome, returns each code with its label and meta', async () => {
  const outcome = {
    code: 'wrong_number',
    label: 'Wrong number',
    isActive: true,
    meta: { refund: true, markFake: true },
  };
  vi.mocked(service.lookupStates).mockResolvedValue([outcome]);

  const res = await get('dispute_outcome');

  expect(res.json()).toEqual({ data: [outcome] });
});
