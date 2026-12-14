import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { releaseCharge } from './index.js';

const net = setupServer(
  http.post('http://billing.test/internal/charges/:key/refund', () => {
    return new HttpResponse(null, { status: 503 });
  }),
);
beforeAll(() => {
  net.listen();
});
afterAll(() => {
  net.close();
});

test('releaseCharge, while billing is down, does not fail the activation that already happened', async () => {
  await expect(releaseCharge('http://billing.test', 'listing:x:1')).resolves.toBeUndefined();
});
