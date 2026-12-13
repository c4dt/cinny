/*
Trellis: tests for the room budget settings.
SPDX-License-Identifier: AGPL-3.0-only

Run with:  node --test "src/app/features/trellis/*.test.mjs"   (Node 24, no test framework)
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { BUDGET_DEFAULTS, BUDGET_LIMITS, clampBudget } from './budget.ts';

test('defaults are the prototype values and lie within the limits', () => {
  assert.deepEqual(BUDGET_DEFAULTS, { top: 8, min: 2, fall: 80, dm: 4 });
  Object.entries(BUDGET_DEFAULTS).forEach(([k, v]) => {
    assert.ok(v >= BUDGET_LIMITS[k].min && v <= BUDGET_LIMITS[k].max, k);
  });
});

test('clampBudget keeps valid values', () => {
  assert.deepEqual(clampBudget({ top: 12, min: 3, fall: 60, dm: 5 }), {
    top: 12,
    min: 3,
    fall: 60,
    dm: 5,
  });
});

test('clampBudget clamps to the limits and rounds', () => {
  assert.deepEqual(clampBudget({ top: 500, min: -1, fall: 3, dm: 2.6 }), {
    top: BUDGET_LIMITS.top.max,
    min: BUDGET_LIMITS.min.min,
    fall: BUDGET_LIMITS.fall.min,
    dm: 3,
  });
});

test('clampBudget falls back to the defaults for missing or bad values', () => {
  assert.deepEqual(clampBudget({}), BUDGET_DEFAULTS);
  assert.deepEqual(clampBudget({ top: 'x', min: null, fall: NaN, dm: 6 }), {
    ...BUDGET_DEFAULTS,
    dm: 6,
  });
  assert.deepEqual(clampBudget(undefined), BUDGET_DEFAULTS);
});
