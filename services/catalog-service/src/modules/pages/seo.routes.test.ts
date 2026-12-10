import type { Orm, ServiceConfig } from '@hanu/service-kit';
import { createTestKeys, signTestToken } from '@hanu/service-kit/testing';
import { beforeEach, expect, test, vi } from 'vitest';
import { buildApp } from '../../app.js';
import * as service from './seo.service.js';

vi.mock('./seo.service.js');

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
const body = {
  categoryId: ID,
  locationId: ID,
  enabled: true,
  metaTitle: 'Flats',
  metaDescription: null,
  h1: null,
  intro: null,
  content: '<p>x</p>',
  faqs: [],
};
const auth = async (perms = ['admin.seo.manage']) => ({
  authorization: `Bearer ${await signTestToken(keys.privateKey, { sub: 'u1', perms })}`,
});
const app = () => buildApp({ orm, config });

beforeEach(() => {
  vi.mocked(service.saveSeoPage).mockReset();
  vi.mocked(service.deleteSeoPage).mockReset();
});

test('PUT /admin/seo-pages, with a valid body, returns the saved override', async () => {
  vi.mocked(service.saveSeoPage).mockResolvedValue({
    ...body,
    id: ID,
    path: '/flats-for-sale-in-mohali',
    updatedAt: '2026-12-10T00:00:00.000Z',
  });

  const res = await app().inject({
    method: 'PUT',
    url: '/admin/seo-pages',
    headers: await auth(),
    payload: body,
  });

  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({ path: '/flats-for-sale-in-mohali' });
});

test('PUT /admin/seo-pages, with a meta title over 70 characters or 21 FAQs, returns 400', async () => {
  const faq = { question: 'q', answer: 'a' };
  for (const payload of [
    { ...body, metaTitle: 'x'.repeat(71) },
    { ...body, faqs: Array.from({ length: 21 }, () => faq) },
  ]) {
    const res = await app().inject({
      method: 'PUT',
      url: '/admin/seo-pages',
      headers: await auth(),
      payload,
    });
    expect(res.statusCode).toBe(400);
  }
  expect(service.saveSeoPage).not.toHaveBeenCalled();
});

test('PUT /admin/seo-pages, without admin.seo.manage, returns 403', async () => {
  const res = await app().inject({
    method: 'PUT',
    url: '/admin/seo-pages',
    headers: await auth(['admin.catalog.manage']),
    payload: body,
  });

  expect(res.statusCode).toBe(403);
});

test('DELETE /admin/seo-pages/:id, for an existing override, returns 204', async () => {
  vi.mocked(service.deleteSeoPage).mockResolvedValue();

  const res = await app().inject({
    method: 'DELETE',
    url: `/admin/seo-pages/${ID}`,
    headers: await auth(),
  });

  expect(res.statusCode).toBe(204);
});
