import { http, HttpResponse } from 'msw/http';
import { beforeEach, expect, test } from 'vitest';
import { useSession } from '../session/session-store';
import { fakeToken, TEST_USER } from '../testing/tokens';
import { server } from '../testing/server';
import { api, apiBlob } from './client';
import { ApiError } from './errors';

beforeEach(() => {
  useSession.getState().signIn({ accessToken: fakeToken([]), user: TEST_USER });
});

test('api, when two calls get 401 at the same time, refreshes once and retries both', async () => {
  let refreshes = 0;
  const fresh = fakeToken(['admin.catalog.manage']);
  server.use(
    http.get('/api/v1/thing', ({ request }) =>
      request.headers.get('authorization') === `Bearer ${fresh}`
        ? HttpResponse.json({ ok: true })
        : HttpResponse.json(
            { error: { code: 'TOKEN_REVOKED', message: 'Token revoked' } },
            { status: 401 },
          ),
    ),
    http.post('/api/v1/auth/refresh', () => {
      refreshes += 1;
      return HttpResponse.json({ accessToken: fresh, user: TEST_USER });
    }),
  );

  const results = await Promise.all([api('/thing'), api('/thing')]);

  expect(refreshes).toBe(1);
  expect(results).toEqual([{ ok: true }, { ok: true }]);
});

test('api, when the retry after refresh is still 401, signs out and throws ApiError 401', async () => {
  server.use(
    http.get('/api/v1/thing', () =>
      HttpResponse.json({ error: { code: 'UNAUTHORIZED', message: 'No' } }, { status: 401 }),
    ),
    http.post('/api/v1/auth/refresh', () =>
      HttpResponse.json({ error: { code: 'UNAUTHORIZED', message: 'No' } }, { status: 401 }),
    ),
  );

  const call = api('/thing');

  await expect(call).rejects.toMatchObject({ status: 401 });
  expect(useSession.getState().status).toBe('signed-out');
});

test('api, on a 400 with body/name and body/slug errors, throws ApiError with fields.name and fields.slug', async () => {
  server.use(
    http.post('/api/v1/thing', () =>
      HttpResponse.json(
        {
          error: {
            code: 'VALIDATION',
            message:
              'body/name must NOT have fewer than 1 characters, body/slug must match pattern "^[a-z0-9-]+$"',
          },
        },
        { status: 400 },
      ),
    ),
  );

  const error = await api('/thing', { method: 'POST', body: {} }).catch((e: unknown) => e);

  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).fields).toEqual({
    name: 'must NOT have fewer than 1 characters',
    slug: 'must match pattern "^[a-z0-9-]+$"',
  });
});

test('api, on a 204, resolves to undefined', async () => {
  server.use(http.delete('/api/v1/thing', () => new HttpResponse(null, { status: 204 })));

  await expect(api('/thing', { method: 'DELETE' })).resolves.toBeUndefined();
});

test('api, for an /auth/ path that answers 401 (wrong password or code), throws without trying to refresh', async () => {
  let refreshes = 0;
  server.use(
    http.post('/api/v1/auth/staff/verify', () =>
      HttpResponse.json({ error: { code: 'INVALID_OTP', message: 'Wrong code' } }, { status: 401 }),
    ),
    http.post('/api/v1/auth/refresh', () => {
      refreshes += 1;
      return HttpResponse.json({ error: { code: 'UNAUTHORIZED', message: 'No' } }, { status: 401 });
    }),
  );

  const error = await api('/auth/staff/verify', { method: 'POST', body: {} }).catch(
    (e: unknown) => e,
  );

  expect(error).toMatchObject({ status: 401, code: 'INVALID_OTP' });
  expect(refreshes).toBe(0);
});

test('api, for a 202 with an empty body, resolves to undefined', async () => {
  server.use(http.post('/api/v1/auth/otp', () => new HttpResponse(null, { status: 202 })));

  await expect(
    api('/auth/otp', { method: 'POST', body: { phone: '9815020001' } }),
  ).resolves.toBeUndefined();
});

test('api, with a file, sends the raw bytes with the file type and the token', async () => {
  let seen: { type: string | null; auth: string | null; size: number } | undefined;
  server.use(
    http.put('/api/v1/logo', async ({ request }) => {
      seen = {
        type: request.headers.get('content-type'),
        auth: request.headers.get('authorization'),
        size: (await request.arrayBuffer()).byteLength,
      };
      return HttpResponse.json({ ok: true });
    }),
  );

  await api('/logo', { method: 'PUT', file: new Blob([new Uint8Array(3)], { type: 'image/png' }) });

  expect(seen).toEqual({ type: 'image/png', auth: expect.stringMatching(/^Bearer /), size: 3 });
});

test('apiBlob, for a private file, returns its bytes; for a 404, throws ApiError', async () => {
  server.use(
    http.get(
      '/api/v1/photo',
      () => new HttpResponse(new Uint8Array([1, 2]), { headers: { 'content-type': 'image/png' } }),
    ),
    http.get('/api/v1/gone', () =>
      HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 }),
    ),
  );

  const blob = await apiBlob('/photo');

  expect(blob.size).toBe(2);
  await expect(apiBlob('/gone')).rejects.toBeInstanceOf(ApiError);
});
