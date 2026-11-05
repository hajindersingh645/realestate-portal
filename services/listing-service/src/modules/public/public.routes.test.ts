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
