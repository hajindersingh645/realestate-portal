import { beforeEach, expect, test, vi } from 'vitest';
import { testApp } from '../../test/app.js';
import * as service from './moderation.service.js';

vi.mock('./moderation.service.js');

const ID = '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c01';

beforeEach(() => {
  vi.resetAllMocks();
});

test('GET admin listings, without admin.listing.moderate, returns 403', async () => {
  const { app, headers } = await testApp(['listing.manage_own']);

  const res = await app.inject({ method: 'GET', url: '/listing/admin/listings', headers });

  expect(res.statusCode).toBe(403);
  expect(service.listListingsForStaff).not.toHaveBeenCalled();
});

test('POST decision, with an unknown action, returns 400 without calling the service', async () => {
  const { app, headers } = await testApp(['admin.listing.moderate']);

  const res = await app.inject({
    method: 'POST',
    url: `/listing/admin/listings/${ID}/decision`,
    headers,
    payload: { action: 'publish' },
  });

  expect(res.statusCode).toBe(400);
  expect(service.decideListing).not.toHaveBeenCalled();
});

test('POST decision, as staff, passes the action and reason to the service', async () => {
  vi.mocked(service.decideListing).mockRejectedValue(new Error('stop'));
  const { app, headers } = await testApp(['admin.listing.moderate']);

  await app.inject({
    method: 'POST',
    url: `/listing/admin/listings/${ID}/decision`,
    headers,
    payload: { action: 'reject', reason: 'Blurry' },
  });

  expect(vi.mocked(service.decideListing).mock.calls[0]?.slice(3)).toEqual([
    ID,
    'reject',
    'Blurry',
  ]);
});

test('POST refresh, without listing.manage_own, returns 403', async () => {
  const { app, headers } = await testApp(['admin.listing.moderate']);

  const res = await app.inject({
    method: 'POST',
    url: `/listing/listings/mine/${ID}/refresh`,
    headers,
  });

  expect(res.statusCode).toBe(403);
});
