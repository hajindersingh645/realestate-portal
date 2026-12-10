import { expect, test } from 'vitest';
import { sanitizeContent } from './sanitize.js';

test('sanitizeContent, with script, style and event handlers, drops them and keeps the text', () => {
  expect(
    sanitizeContent(
      '<p onclick="x()">Hi<script>alert(1)</script></p><style>p{}</style><img src=x onerror=y>',
    ),
  ).toBe('<p>Hi</p>');
});

test('sanitizeContent, with javascript:, data: and protocol-relative links, drops the href', () => {
  expect(sanitizeContent('<a href="javascript:alert(1)">a</a>')).toBe('<a>a</a>');
  expect(sanitizeContent('<a href="JaVaScRiPt&colon;alert(1)">a</a>')).toBe('<a>a</a>');
  expect(sanitizeContent('<a href="data:text/html,x">a</a>')).toBe('<a>a</a>');
  expect(sanitizeContent('<a href="//evil.example">a</a>')).toBe('<a>a</a>');
  expect(sanitizeContent('<a href="http://plain.example">a</a>')).toBe('<a>a</a>');
});

test('sanitizeContent, with external and relative links, marks only the external one nofollow, in any letter case', () => {
  expect(sanitizeContent('<a href="https://x.example" rel="dofollow" target="_blank">x</a>')).toBe(
    '<a href="https://x.example" rel="nofollow noopener">x</a>',
  );
  expect(sanitizeContent('<a href="/flats-for-sale-in-mohali">m</a>')).toBe(
    '<a href="/flats-for-sale-in-mohali">m</a>',
  );
  expect(sanitizeContent('<a href="HTTPS://x.example">x</a>')).toBe(
    '<a href="HTTPS://x.example" rel="nofollow noopener">x</a>',
  );
});

test('sanitizeContent, with allowed structure, keeps it; with only removed markup, returns null', () => {
  expect(sanitizeContent('<h2>T</h2><ul><li><strong>a</strong></li></ul>')).toBe(
    '<h2>T</h2><ul><li><strong>a</strong></li></ul>',
  );
  expect(sanitizeContent('<script>x</script>  ')).toBeNull();
});
