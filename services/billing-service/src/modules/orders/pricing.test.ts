import { expect, test } from 'vitest';
import { splitTax } from './pricing.js';

test.each([
  [50_000n, 18, 42_373n, 7_627n],
  [99_900n, 18, 84_661n, 15_239n],
  [1n, 18, 1n, 0n],
  [100n, 0, 100n, 0n],
])('splitTax of %s at %s%% gives net %s and tax %s', (total, rate, amount, tax) => {
  expect(splitTax(total, rate)).toEqual({ amount, tax });
});
