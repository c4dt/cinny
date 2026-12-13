/*
Trellis: the room budget, i.e. how many rooms and DMs each overview section shows.
SPDX-License-Identifier: AGPL-3.0-only

Pure, no imports, so this file also runs under plain `node --test` (see budget.test.mjs).
How the budget is spread over the sections: sectionBudget() in sidebarModel.ts.
*/

export type BudgetPrefs = {
  /** Rooms shown in the first space. */
  top: number;
  /** Fewest rooms any space shows. */
  min: number;
  /** Each next space shows this many percent of the one before. */
  fall: number;
  /** DMs shown in the first space. */
  dm: number;
};

export type BudgetKey = keyof BudgetPrefs;

export const BUDGET_DEFAULTS: BudgetPrefs = { top: 8, min: 2, fall: 80, dm: 4 };

/** Range of each value, as offered in Settings → Trellis. */
export const BUDGET_LIMITS: Record<BudgetKey, { min: number; max: number; step: number }> = {
  top: { min: 1, max: 30, step: 1 },
  min: { min: 1, max: 10, step: 1 },
  fall: { min: 10, max: 100, step: 5 },
  dm: { min: 1, max: 15, step: 1 },
};

const KEYS: BudgetKey[] = ['top', 'min', 'fall', 'dm'];

/** A budget with every value a whole number within BUDGET_LIMITS; bad or missing values
    become the default. */
export function clampBudget(stored: unknown): BudgetPrefs {
  const o = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  const out = { ...BUDGET_DEFAULTS };
  KEYS.forEach((k) => {
    const v = o[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) return;
    const { min, max } = BUDGET_LIMITS[k];
    out[k] = Math.min(max, Math.max(min, Math.round(v)));
  });
  return out;
}
