import type { Orm, ServiceConfig } from '@hanu/service-kit';
import { createTestKeys, signTestToken } from '@hanu/service-kit/testing';
import { beforeEach, expect, test, vi } from 'vitest';
import { buildApp } from '../../app.js';
import * as service from './categories.service.js';

vi.mock('./categories.service.js');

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
const view = {
  id: ID,
  kind: 'property',
  urlPrefix: 'flats-for-sale-in',
  name: 'Flats for sale',
  purpose: 'sale',
  propertyKind: 'flat',
  accountType: null,
  isActive: true,
  sort: 1,
};
const auth = async (perms = ['admin.seo.manage']) => ({
  authorization: `Bearer ${await signTestToken(keys.privateKey, { sub: 'u1', perms })}`,
});
const app = () => buildApp({ orm, config });

beforeEach(() => {
  vi.mocked(service.listCategories).mockReset();
  vi.mocked(service.createCategory).mockReset();
  vi.mocked(service.updateCategory).mockReset();
});

test('GET /categories, without a token, lists active categories only', async () => {
  vi.mocked(service.listCategories).mockResolvedValue([view]);

  const res = await app().inject({ method: 'GET', url: '/categories' });

  expect(res.statusCode).toBe(200);
  expect(vi.mocked(service.listCategories).mock.calls[0]?.[1]).toEqual({ activeOnly: true });
});

test('POST /admin/categories, without admin.seo.manage, returns 403', async () => {
  const res = await app().inject({
    method: 'POST',
    url: '/admin/categories',
    headers: await auth(['admin.catalog.manage']),
    payload: {
      kind: 'property',
      urlPrefix: 'flats-in',
      name: 'Flats',
      purpose: 'sale',
      propertyKind: 'flat',
    },
  });

  expect(res.statusCode).toBe(403);
  expect(service.createCategory).not.toHaveBeenCalled();
});

test('POST /admin/categories, with a valid body, returns 201', async () => {
  vi.mocked(service.createCategory).mockResolvedValue(view);

  const res = await app().inject({
    method: 'POST',
    url: '/admin/categories',
    headers: await auth(),
    payload: {
      kind: 'property',
      urlPrefix: 'flats-for-sale-in',
      name: 'Flats for sale',
      purpose: 'sale',
      propertyKind: 'flat',
    },
  });

  expect(res.statusCode).toBe(201);
  expect(res.json()).toEqual(view);
});

test('PATCH /admin/categories/:id, trying to change the target, returns 400', async () => {
  const res = await app().inject({
    method: 'PATCH',
    url: `/admin/categories/${ID}`,
    headers: await auth(),
    payload: { propertyKind: 'house' },
  });

  expect(res.statusCode).toBe(400);
  expect(service.updateCategory).not.toHaveBeenCalled();
});

test('PATCH /admin/categories/:id, with a new prefix, passes it to the service', async () => {
  vi.mocked(service.updateCategory).mockResolvedValue({
    ...view,
    urlPrefix: 'apartments-for-sale-in',
  });

  const res = await app().inject({
    method: 'PATCH',
    url: `/admin/categories/${ID}`,
    headers: await auth(),
    payload: { urlPrefix: 'apartments-for-sale-in' },
  });

  expect(res.statusCode).toBe(200);
  expect(vi.mocked(service.updateCategory).mock.calls[0]?.[2]).toEqual({
    urlPrefix: 'apartments-for-sale-in',
  });
});
