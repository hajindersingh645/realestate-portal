import { expect, test } from 'vitest';
import { invoiceRows, renderInvoice, type InvoiceData } from './pdf.js';

const invoice: InvoiceData = {
  number: 'HP/26-27/000001',
  issuedAt: new Date('2026-12-31T20:00:00Z'),
  currency: 'INR',
  seller: {
    legalName: 'Seller Pvt Ltd',
    address: 'Mohali',
    stateCode: '03',
    gstin: '03AAAAA0000A1Z5',
    pan: 'AAAAA0000A',
    sac: '998599',
  },
  customer: { name: 'Asha', address: 'SCO 1, Mohali', stateCode: '03' },
  lines: [{ description: '5000 points', sac: '998599', amount: '211864' }],
  tax: { ratePercent: 18, taxable: '211864', cgst: '19068', sgst: '19068' },
  total: '250000',
};

test('invoiceRows shows the number, local date, both tax halves and the total', () => {
  const text = invoiceRows(invoice, 'Asia/Kolkata').map((row) => row.join(' | '));

  expect(text).toContain('Invoice number | HP/26-27/000001');
  expect(text).toContain('Date | 01/01/2027');
  expect(text).toContain('CGST 9% | INR 190.68');
  expect(text).toContain('SGST 9% | INR 190.68');
  expect(text).toContain('Total | INR 2500.00');
});

test('invoiceRows for another state shows IGST at the full rate', () => {
  const inter = { ...invoice, tax: { ratePercent: 18, taxable: '211864', igst: '38136' } };

  const text = invoiceRows(inter, 'Asia/Kolkata').map((row) => row.join(' | '));

  expect(text).toContain('IGST 18% | INR 381.36');
  expect(text.some((row) => row.startsWith('CGST'))).toBe(false);
});

test('renderInvoice makes a PDF', async () => {
  const pdf = await renderInvoice(invoice, 'Asia/Kolkata');

  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
});

test('invoiceRows, for a credit note, names it and the invoice it corrects', () => {
  const rows = invoiceRows(
    { ...invoice, kind: 'credit_note', number: 'HPC/26-27/000001', against: 'HP/26-27/000007' },
    'Asia/Kolkata',
  );

  expect(rows).toContainEqual(['Credit note number', 'HPC/26-27/000001']);
  expect(rows).toContainEqual(['Against invoice', 'HP/26-27/000007']);
});
