// Which tab of the section bar is marked at each scroll position.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sectionAt } from '../site/js/nav.js';

test('the marked tab follows the scroll, down and up', () => {
  const at = (scroll) => sectionAt([400, 1000, 2000, 3000], scroll, 5000, 300);
  assert.deepEqual([0, 600, 700, 1700, 2700, 5000, 1700, 0].map(at), [0, 0, 1, 2, 3, 3, 2, 0]);
});

test('short sections at the end of the page all get their turn', () => {
  const at = (scroll) => sectionAt([400, 1000, 2000, 2200, 2400], scroll, 1500, 300);
  assert.deepEqual([700, 960, 1000, 1240, 1498, 1500].map(at), [1, 1, 2, 3, 3, 4]);
});

test('a page that does not scroll marks the first tab', () => {
  assert.equal(sectionAt([400], 0, 0, 300), 0);
  assert.equal(sectionAt([400, 600], 0, 0, 300), 0);
});
