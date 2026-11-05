import { beforeEach, expect, test, vi } from 'vitest';
import { testApp } from '../../test/app.js';
import * as service from './media.service.js';

vi.mock('./media.service.js');

const ID = '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c01';
const url = `/listing/listings/mine/${ID}/media?kind=photo`;

beforeEach(() => {
  vi.resetAllMocks();
});

test('POST media, with an image body, passes the bytes and kind to the service', async () => {
  vi.mocked(service.addMedia).mockResolvedValue({
    id: ID,
    kind: 'photo',
    contentType: 'image/png',
    sort: 0,
  });
  const { app, headers } = await testApp(['listing.manage_own']);

  const res = await app.inject({
    method: 'POST',
    url,
    headers: { ...headers, 'content-type': 'image/png' },
    payload: Buffer.from([0x89, 0x50]),
  });

  expect(res.statusCode).toBe(201);
  const call = vi.mocked(service.addMedia).mock.calls[0];
  expect(call?.[5]).toBe('photo');
  expect(call?.[6]).toEqual(Buffer.from([0x89, 0x50]));
});

test('POST media, sent as text, returns 400 before the service', async () => {
  const { app, headers } = await testApp(['listing.manage_own']);

  const res = await app.inject({
    method: 'POST',
    url,
    headers: { ...headers, 'content-type': 'text/plain' },
    payload: 'hello',
  });

  expect(res.statusCode).toBe(400);
  expect(vi.mocked(service.addMedia)).not.toHaveBeenCalled();
});

test('POST media, over 10 MB, returns 413 before the service', async () => {
  const { app, headers } = await testApp(['listing.manage_own']);

  const res = await app.inject({
    method: 'POST',
    url,
    headers: { ...headers, 'content-type': 'image/jpeg' },
    payload: Buffer.alloc(10 * 1024 * 1024 + 1),
  });

  expect(res.statusCode).toBe(413);
  expect(vi.mocked(service.addMedia)).not.toHaveBeenCalled();
});

test('POST media, with an unknown kind, returns 400', async () => {
  const { app, headers } = await testApp(['listing.manage_own']);

  const res = await app.inject({
    method: 'POST',
    url: `/listing/listings/mine/${ID}/media?kind=video`,
    headers: { ...headers, 'content-type': 'image/jpeg' },
    payload: Buffer.from([0xff]),
  });

  expect(res.statusCode).toBe(400);
});
