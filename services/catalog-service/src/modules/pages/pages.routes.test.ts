import type { Orm, ServiceConfig } from '@hanu/service-kit';
import { createTestKeys } from '@hanu/service-kit/testing';
import { beforeEach, expect, test, vi } from 'vitest';
import { buildApp } from '../../app.js';
import * as service from './pages.service.js';

vi.mock('./pages.service.js');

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
const ID = '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c01';

beforeEach(() => {
  vi.mocked(service.resolvePage).mockReset();
});

test('GET /pages/resolve, for a known path without a token, returns the page', async () => {
  vi.mocked(service.resolvePage).mockResolvedValue({
    type: 'page',
    path: '/flats-for-sale-in-mohali',
    category: {
      id: ID,
      kind: 'property',
      urlPrefix: 'flats-for-sale-in',
      name: 'Flats for sale',
      purpose: 'sale',
      propertyKind: 'flat',
      accountType: null,
    },
    city: { id: ID, name: 'Mohali', slug: 'mohali' },
    locality: null,
    seo: null,
  });

  const res = await buildApp({ orm, config }).inject({
    method: 'GET',
    url: '/pages/resolve?path=/flats-for-sale-in-mohali',
  });

  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({ type: 'page', city: { slug: 'mohali' } });
  expect(vi.mocked(service.resolvePage).mock.calls[0]?.[1]).toBe('/flats-for-sale-in-mohali');
});

test('GET /pages/resolve, for an unknown path, returns 404', async () => {
  vi.mocked(service.resolvePage).mockResolvedValue(undefined);

  const res = await buildApp({ orm, config }).inject({
    method: 'GET',
    url: '/pages/resolve?path=/nope',
  });

  expect(res.statusCode).toBe(404);
});

test('GET /pages/resolve, without a path, returns 400', async () => {
  const res = await buildApp({ orm, config }).inject({ method: 'GET', url: '/pages/resolve' });

  expect(res.statusCode).toBe(400);
  expect(service.resolvePage).not.toHaveBeenCalled();
});
