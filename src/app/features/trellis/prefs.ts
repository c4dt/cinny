/*
Trellis: the user's preferences.
SPDX-License-Identifier: AGPL-3.0-only

Same shape as the prototype's prefs object, so what is stored in the account data type
`app.matrix-overview.prefs` keeps working. No Cinny imports here.
*/
import { atom, PrimitiveAtom } from 'jotai';
import { DEFAULTS, TopicParams } from './topics';

export const PREFS_ACCOUNT_DATA_TYPE = 'app.matrix-overview.prefs';

export type TopicPrefs = TopicParams & {
  /** How many messages to load when a room is opened. */
  depth: number;
  /** 'stack' = topic stack, 'time' = Cinny's timeline. */
  view: 'stack' | 'time';
  /** Show next to each message why it is in its topic. */
  why: boolean;
};

export type BudgetPrefs = { top: number; min: number; fall: number; dm: number };

export type TrellisPrefs = {
  /** Space ids, in the order the user arranged them. */
  order: string[];
  /** Room ids that are always visible. */
  pins: string[];
  /** Room id -> extra spaces it is shown in. */
  extra: Record<string, string[]>;
  /** Room id -> timestamps of recent visits. */
  rvisits: Record<string, number[]>;
  /** Space id -> timestamps of recent visits. */
  visits: Record<string, number[]>;
  /** Ids of collapsed sections. */
  collapsed: string[];
  budget: BudgetPrefs;
  topics: TopicPrefs;
  /** "Open in" link base; unused in Cinny, kept so the synced object round-trips. */
  base: string;
  custom?: string;
};

export const topicDefaults = (): TopicPrefs => ({
  ...DEFAULTS,
  depth: 200,
  view: 'stack',
  why: false,
});

export const freshPrefs = (): TrellisPrefs => ({
  order: [],
  pins: [],
  extra: {},
  rvisits: {},
  visits: {},
  collapsed: [],
  budget: { top: 8, min: 2, fall: 80, dm: 4 },
  topics: topicDefaults(),
  base: 'https://app.element.io/#/room/',
});

/** Fills in defaults for missing keys and migrates the old `dmMap` key into `extra`. */
export function loadPrefs(stored: unknown): TrellisPrefs {
  const o = (stored && typeof stored === 'object' ? stored : {}) as Partial<TrellisPrefs> & {
    dmMap?: Record<string, string>;
  };
  const { dmMap, ...rest } = o;
  const p: TrellisPrefs = { ...freshPrefs(), ...rest };
  p.budget = { ...freshPrefs().budget, ...(o.budget || {}) };
  p.topics = { ...topicDefaults(), ...(o.topics || {}) };
  if (dmMap) {
    p.extra = { ...p.extra };
    Object.entries(dmMap).forEach(([roomId, spaceId]) => {
      p.extra[roomId] = [...new Set([...(p.extra[roomId] || []), spaceId])];
    });
  }
  return p;
}

const storageKey = (userId: string) => `mxov.prefs.${userId}`;

function readStored(userId: string): TrellisPrefs {
  try {
    return loadPrefs(JSON.parse(localStorage.getItem(storageKey(userId)) || 'null'));
  } catch {
    return freshPrefs();
  }
}

function writeStored(userId: string, prefs: TrellisPrefs) {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(prefs));
  } catch {
    /* storage full or blocked: the prefs then last only for this page load */
  }
}

const atoms = new Map<string, PrimitiveAtom<TrellisPrefs>>();

/** One prefs atom per signed-in user, kept in localStorage. */
export function prefsAtomFor(userId: string): PrimitiveAtom<TrellisPrefs> {
  let prefsAtom = atoms.get(userId);
  if (!prefsAtom) {
    const base = atom(readStored(userId));
    prefsAtom = atom(
      (get) => get(base),
      (get, set, update) => {
        const next = typeof update === 'function' ? update(get(base)) : update;
        set(base, next);
        writeStored(userId, next);
      }
    ) as PrimitiveAtom<TrellisPrefs>;
    atoms.set(userId, prefsAtom);
  }
  return prefsAtom;
}
