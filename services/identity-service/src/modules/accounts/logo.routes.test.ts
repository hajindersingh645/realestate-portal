import { beforeEach, expect, test, vi } from 'vitest';
import { signTestToken } from '@hanu/service-kit/testing';
import { buildTestApp } from '../../test-app.js';
import * as service from './logo.service.js';

vi.mock('./logo.service.js');

beforeEach(() => {
  vi.resetAllMocks();
});

test('PUT /accounts/me/logo, without a token, returns 401', async () => {
  const { app } = buildTestApp();

  const res = await app.inject({
    method: 'PUT',
    url: '/accounts/me/logo',
    headers: { 'content-type': 'image/png' },
    payload: Buffer.from([0x89, 0x50]),
  });

  expect(res.statusCode).toBe(401);
});

test('PUT /accounts/me/logo, as a signed-in user, passes the bytes to putLogo', async () => {
  vi.mocked(service.putLogo).mockResolvedValue({ logoUrl: null });
  const { app, keys } = buildTestApp();
  const token = await signTestToken(keys.privateKey, { sub: 'u1' });

  const res = await app.inject({
    method: 'PUT',
    url: '/accounts/me/logo',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'image/png' },
    payload: Buffer.from([0x89, 0x50]),
  });

  expect(res.statusCode).toBe(200);
  expect(vi.mocked(service.putLogo).mock.calls[0]?.slice(2)).toEqual([
    'u1',
    Buffer.from([0x89, 0x50]),
  ]);
});
