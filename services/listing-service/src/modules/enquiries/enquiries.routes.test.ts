import { beforeEach, expect, test, vi } from 'vitest';
import { testApp } from '../../test/app.js';
import * as service from './enquiries.service.js';

vi.mock('./enquiries.service.js');

const ID = '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c01';

beforeEach(() => {
  vi.resetAllMocks();
});

test('POST enquiries, without listing.enquire, returns 403', async () => {
  const { app, headers } = await testApp(['listing.manage_own']);

  const res = await app.inject({
    method: 'POST',
    url: `/listing/listings/${ID}/enquiries`,
    headers,
    payload: { message: 'Hi' },
  });

  expect(res.statusCode).toBe(403);
  expect(service.sendEnquiry).not.toHaveBeenCalled();
});

test('POST enquiries, with a blank message, returns 400', async () => {
  const { app, headers } = await testApp(['listing.enquire']);

  const res = await app.inject({
    method: 'POST',
    url: `/listing/listings/${ID}/enquiries`,
    headers,
    payload: { message: '   ' },
  });

  expect(res.statusCode).toBe(400);
});

test('GET enquiries mine, without listing.manage_own, returns 403', async () => {
  const { app, headers } = await testApp(['listing.enquire']);

  const res = await app.inject({ method: 'GET', url: '/listing/enquiries/mine', headers });

  expect(res.statusCode).toBe(403);
});
