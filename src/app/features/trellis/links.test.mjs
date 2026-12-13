/*
Trellis: tests for linking Cinny's space icon bar to the overview.
SPDX-License-Identifier: AGPL-3.0-only

Run with:  node --test "src/app/features/trellis/*.test.mjs"   (Node 24, no test framework)
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { flattenSidebar, iconIdFor, moveInSidebar, splinePath } from './links.ts';

const folder = { id: 'f1', name: 'Work', content: ['!c', '!d'] };
const ITEMS = ['!a', '!b', folder, '!e'];

test('flattenSidebar lists spaces in bar order, folder members in place', () => {
  assert.deepEqual(flattenSidebar(ITEMS), ['!a', '!b', '!c', '!d', '!e']);
  assert.deepEqual(flattenSidebar([]), []);
});

test('iconIdFor: the space itself, or the folder holding it', () => {
  assert.equal(iconIdFor(ITEMS, '!a'), '!a');
  assert.equal(iconIdFor(ITEMS, '!d'), 'f1');
  assert.equal(iconIdFor(ITEMS, '!nope'), undefined);
});

test('moveInSidebar moves a space up, down and to the top', () => {
  assert.deepEqual(moveInSidebar(ITEMS, '!b', -1), ['!b', '!a', folder, '!e']);
  assert.deepEqual(moveInSidebar(ITEMS, '!b', 1), ['!a', folder, '!b', '!e']);
  assert.deepEqual(moveInSidebar(ITEMS, '!e', 'top'), ['!e', '!a', '!b', folder]);
});

test('moveInSidebar stops at the edges and leaves unknown ids alone', () => {
  assert.deepEqual(moveInSidebar(ITEMS, '!a', -1), ITEMS);
  assert.deepEqual(moveInSidebar(ITEMS, '!e', 1), ITEMS);
  assert.deepEqual(moveInSidebar(ITEMS, '!nope', 'top'), ITEMS);
});

test('moveInSidebar moves a folder as a unit and does not modify its input', () => {
  const before = JSON.stringify(ITEMS);
  assert.deepEqual(moveInSidebar(ITEMS, '!d', 'top'), [folder, '!a', '!b', '!e']);
  assert.deepEqual(moveInSidebar(ITEMS, '!c', 1), ['!a', '!b', '!e', folder]);
  assert.equal(JSON.stringify(ITEMS), before);
});

test('splinePath leaves and arrives level', () => {
  assert.equal(
    splinePath({ x: 60, y: 200 }, { x: 160, y: 100 }),
    'M 60 200 C 120 200, 100 100, 160 100'
  );
  /* short horizontal distance: control points still at least 24 px out */
  assert.equal(
    splinePath({ x: 60, y: 200 }, { x: 80, y: 100 }),
    'M 60 200 C 84 200, 56 100, 80 100'
  );
});
