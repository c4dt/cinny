/*
Trellis: the room budget controls of Settings → Trellis.
SPDX-License-Identifier: AGPL-3.0-only

The page around them (Cinny's settings layout) is TrellisSettingsPage in cinnyOverview.tsx.
*/
import React from 'react';
import { Box, Button, color, Text, toRem } from 'folds';
import { useTrellisPrefs } from './cinny';
import { BUDGET_DEFAULTS, BUDGET_LIMITS, BudgetKey, BudgetPrefs, clampBudget } from './budget';
import { sectionBudget } from './sidebarModel';

export const BUDGET_ROWS: { key: BudgetKey; title: string; description: string; unit?: string }[] =
  [
    {
      key: 'top',
      title: 'Rooms in the first space',
      description: 'How many rooms the topmost space shows before "… more".',
    },
    {
      key: 'fall',
      title: 'Falloff per space',
      description: 'Each next space shows this share of the one above it.',
      unit: '%',
    },
    {
      key: 'min',
      title: 'Fewest rooms per space',
      description: 'No space or sub-space shows fewer rooms than this.',
    },
    {
      key: 'dm',
      title: 'DMs in the first space',
      description: 'Direct messages shown above the rooms; falls off like the rooms.',
    },
  ];

/** The budget and a setter that keeps every value within BUDGET_LIMITS. */
export function useBudget(): [BudgetPrefs, (key: BudgetKey, value: number) => void, () => void] {
  const [prefs, setPrefs] = useTrellisPrefs();
  const set = (key: BudgetKey, value: number) =>
    setPrefs((p) => ({ ...p, budget: clampBudget({ ...p.budget, [key]: value }) }));
  const reset = () => setPrefs((p) => ({ ...p, budget: { ...BUDGET_DEFAULTS } }));
  return [prefs.budget, set, reset];
}

type BudgetSliderProps = {
  budgetKey: BudgetKey;
  value: number;
  unit?: string;
  onChange: (key: BudgetKey, value: number) => void;
  label: string;
};

export function BudgetSlider({ budgetKey, value, unit, onChange, label }: BudgetSliderProps) {
  const { min, max, step } = BUDGET_LIMITS[budgetKey];
  return (
    <Box alignItems="Center" gap="200">
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(budgetKey, Number(e.target.value))}
        style={{ width: toRem(160), accentColor: color.Primary.Main }}
      />
      <Text size="T300" style={{ minWidth: toRem(40), textAlign: 'right' }}>
        {value}
        {unit}
      </Text>
    </Box>
  );
}

const PREVIEW_SPACES = 5;

/** "8, 6, 5, 4, 3 …": what the first few spaces show with this budget. */
export function budgetPreview(budget: BudgetPrefs): { rooms: string; dms: string } {
  const per = Array.from({ length: PREVIEW_SPACES }, (_, i) => sectionBudget(budget, i));
  return {
    rooms: `${per.map((b) => b.rooms).join(', ')} …`,
    dms: `${per.map((b) => b.dms).join(', ')} …`,
  };
}

export function BudgetPreview({ budget }: { budget: BudgetPrefs }) {
  const { rooms, dms } = budgetPreview(budget);
  return (
    <Text size="T200" priority="300">
      Spaces from the top show {rooms} rooms and {dms} DMs. Sub-spaces show 60 % of their parent.
      Pinned rooms and rooms with unread messages are always shown.
    </Text>
  );
}

export function BudgetResetButton({ onReset }: { onReset: () => void }) {
  return (
    <Button size="300" variant="Secondary" fill="Soft" radii="300" onClick={onReset}>
      <Text size="B300">Reset to defaults</Text>
    </Button>
  );
}
