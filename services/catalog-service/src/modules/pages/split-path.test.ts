import { expect, test } from 'vitest';
import { splitPath } from './pages.service.js';

test('splitPath, for one or two slug segments with stray slashes, returns them', () => {
  expect(splitPath('/flats-in-mohali/')).toEqual(['flats-in-mohali', null]);
  expect(splitPath('flats-in-mohali/sector-70')).toEqual(['flats-in-mohali', 'sector-70']);
});

test('splitPath, for capitals, empty, deep or odd segments, returns null', () => {
  for (const path of ['/', '/A', '/a/b/c', '/a//b', '/a b', '/a_b', '/a/-b']) {
    expect(splitPath(path), path).toBeNull();
  }
});
