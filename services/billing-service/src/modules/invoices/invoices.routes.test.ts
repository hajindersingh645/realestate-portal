import { beforeEach, expect, test, vi } from 'vitest';
import { testApp } from '../../test/app.js';
import * as service from './invoices.service.js';

vi.mock('./invoices.service.js');

beforeEach(() => {
  vi.resetAllMocks();
});

const ID = '7f1f7f0e-7d5c-4a3e-9b1e-2a8f5a1f6c01';

test('GET /invoices/:id/pdf sends the file as a PDF attachment', async () => {
  vi.mocked(service.getInvoiceFile).mockResolvedValue({
    number: 'HP/26-27/000001',
    bytes: Buffer.from('%PDF-1.3'),
  });
  const { app, headers } = await testApp(['billing.purchase']);

  const res = await app.inject({ method: 'GET', url: `/invoices/${ID}/pdf`, headers });

  expect(res.statusCode).toBe(200);
  expect(res.headers['content-type']).toBe('application/pdf');
  expect(res.headers['content-disposition']).toBe('attachment; filename="HP-26-27-000001.pdf"');
});

test.each(['/invoices', `/invoices/${ID}/pdf`])(
  'GET %s, without billing.purchase, returns 403',
  async (url) => {
    const { app, headers } = await testApp([]);

    const res = await app.inject({ method: 'GET', url, headers });

    expect(res.statusCode).toBe(403);
  },
);

test.each(['/admin/invoices', `/admin/invoices/${ID}/pdf`])(
  'GET %s, without admin.billing.manage, returns 403',
  async (url) => {
    const { app, headers } = await testApp(['billing.purchase']);

    const res = await app.inject({ method: 'GET', url, headers });

    expect(res.statusCode).toBe(403);
  },
);
