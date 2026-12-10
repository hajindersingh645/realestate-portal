import { beforeEach, expect, test, vi } from 'vitest';
import { testApp } from '../../test/app.js';
import * as service from './public.service.js';

vi.mock('./public.service.js');

beforeEach(() => {
  vi.resetAllMocks();
});

test('GET /listing/listings, without a token, passes the filters and drops fields not in the schema', async () => {
  const card = {
    id: 'a',
    slug: 's',
    title: 't',
    purpose: 'sale',
    propertyTypeId: 'p',
    cityId: 'c',
    localityId: null,
    price: '100',
    priceNegotiable: false,
    bedrooms: 2,
    areaValue: '10',
    areaUnit: 'sqft',
    areaNormalized: '10',
    sellerKind: 'owner' as const,
    publishedAt: '2026-11-05T00:00:00.000000Z',
    coverUrl: null,
  };
  vi.mocked(service.listPublicListings).mockResolvedValue({
    data: [{ ...card, phone: '+919815012345', createdBy: 'u' } as typeof card],
    nextCursor: null,
  });
  const { app } = await testApp();

  const res = await app.inject({ method: 'GET', url: '/listing/listings?bedrooms=2&purpose=rent' });

  expect(res.statusCode).toBe(200);
  expect(res.body).not.toMatch(/phone|createdBy/);
  expect(vi.mocked(service.listPublicListings).mock.calls[0]?.[2]).toEqual({
    bedrooms: 2,
    purpose: 'rent',
  });
});

test('GET /listing/listings, with a bad price, returns 400', async () => {
  const { app } = await testApp();

  const res = await app.inject({ method: 'GET', url: '/listing/listings?priceMin=1e5' });

  expect(res.statusCode).toBe(400);
});

test('GET /listing/listings/count, with propertyTypeIds, returns the count; a bad id list returns 400', async () => {
  vi.mocked(service.countPublicListings).mockResolvedValue({ count: 3, more: false });
  const { app } = await testApp();

  const ok = await app.inject({
    method: 'GET',
    url: '/listing/listings/count?propertyTypeIds=7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c01,7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c01',
  });
  const bad = await app.inject({
    method: 'GET',
    url: '/listing/listings/count?propertyTypeIds=x,y',
  });

  expect(ok.statusCode).toBe(200);
  expect(ok.json()).toEqual({ count: 3, more: false });
  expect(bad.statusCode).toBe(400);
  expect(service.countPublicListings).toHaveBeenCalledTimes(1);
});
