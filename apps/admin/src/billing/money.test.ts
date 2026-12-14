import { expect, test } from 'vitest';
import { fromMinor, toMinor } from './money';

test.each([
  ['999', '99900'],
  ['999.5', '99950'],
  [' 0.01 ', '1'],
])('toMinor reads %s rupees as %s paise', (text, minor) => {
  expect(toMinor(text)).toBe(minor);
});

test.each(['', '0', '-1', '1,000', '1.234', '1.2.3', 'ten'])('toMinor refuses "%s"', (text) => {
  expect(toMinor(text)).toBeNull();
});

test('fromMinor shows paise only when there are some', () => {
  expect([fromMinor('99900'), fromMinor('99905')]).toEqual(['999', '999.05']);
});
