import { beforeEach, expect, test, vi } from 'vitest';
import { testApp } from '../../test/app.js';
import * as service from './listings.service.js';

vi.mock('./listings.service.js');

const ID = '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c01';
const body = {
  purpose: 'sale',
  propertyTypeId: ID,
  title: '3 BHK flat in Sector 70',
  description: 'Sunny corner flat on the 4th floor, near the market and the park.',
  price: '8500000000',
  cityId: ID,
  areaValue: '1650',
  areaUnit: 'sqft',
};

beforeEach(() => {
  vi.resetAllMocks();
});

test('POST /listing/listings, without listing.create, returns 403', async () => {
  const { app, headers } = await testApp(['requirement.create']);

  const res = await app.inject({
    method: 'POST',
    url: '/listing/listings',
    headers,
    payload: body,
  });

  expect(res.statusCode).toBe(403);
  expect(vi.mocked(service.createListing)).not.toHaveBeenCalled();
});

test('POST /listing/listings, with a zero price, returns 400 before the service', async () => {
  const { app, headers } = await testApp(['listing.create']);

  const res = await app.inject({
    method: 'POST',
    url: '/listing/listings',
    headers,
    payload: { ...body, price: '0' },
  });

  expect(res.statusCode).toBe(400);
  expect(vi.mocked(service.createListing)).not.toHaveBeenCalled();
});

test('POST /listing/listings, for a professional, passes the account claims to the service', async () => {
  vi.mocked(service.createListing).mockResolvedValue({ id: ID } as never);
  const { app, headers } = await testApp(['listing.create'], { acc: ID, accSt: 'approved' });

  await app.inject({ method: 'POST', url: '/listing/listings', headers, payload: body });

  expect(vi.mocked(service.createListing).mock.calls[0]?.[1]).toMatchObject({
    accountId: ID,
    accountStatus: 'approved',
  });
});
