import { createHmac } from 'node:crypto';
import { expect, test } from 'vitest';
import { signatureMatches } from './razorpay.js';

test('signatureMatches accepts only the HMAC-SHA256 of the exact data', () => {
  const good = createHmac('sha256', 'secret').update('order_1|pay_1').digest('hex');

  expect(signatureMatches('secret', 'order_1|pay_1', good)).toBe(true);
  expect(signatureMatches('secret', 'order_1|pay_2', good)).toBe(false);
  expect(signatureMatches('other', 'order_1|pay_1', good)).toBe(false);
  expect(signatureMatches('secret', 'order_1|pay_1', '')).toBe(false);
});
