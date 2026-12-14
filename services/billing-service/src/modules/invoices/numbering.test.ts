import { expect, test } from 'vitest';
import { financialYear, splitGst } from './numbering.js';

test.each([
  ['2027-03-31T18:29:59Z', '26-27'],
  ['2027-03-31T18:30:00Z', '27-28'],
  ['2026-04-01T00:00:00Z', '26-27'],
  ['2099-12-31T00:00:00Z', '99-00'],
])('financialYear of %s in India is %s', (at, year) => {
  expect(financialYear(new Date(at), 'Asia/Kolkata')).toBe(year);
});

test('splitGst inside the seller’s state halves the tax, the odd paisa going to SGST', () => {
  expect(splitGst(7_627n, true)).toEqual({ cgst: '3813', sgst: '3814' });
});

test('splitGst for another state charges IGST', () => {
  expect(splitGst(7_627n, false)).toEqual({ igst: '7627' });
});
