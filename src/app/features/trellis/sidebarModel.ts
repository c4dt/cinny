/*
Trellis: what the overview sidebar shows.
SPDX-License-Identifier: AGPL-3.0-only

Port of model(), pick() and the ordering helpers of the Trellis prototype
(overview/matrix-overview.html). Pure functions: no DOM, no React, no Cinny imports and no
imports with values, so this file also runs under plain `node --test`.

The sidebar is a list of sections: "Direct messages" (DMs in no space), one section per
top-level space with its sub-spaces nested, and "Other rooms" (rooms in no space). Each
section shows only a budget of rooms; the rest hides behind "… N more".
*/
import type { BudgetPrefs } from './budget';

const DAY = 864e5;
const HALF_LIFE = 7 * DAY;
const MAX_VISITS = 100;

export const DM_SECTION = '__dm';
export const OTHER_SECTION = '__other';

export type OverviewRoom = {
  id: string;
  name: string;
  /** The room is a space. */
  space: boolean;
  /** For a space: the ids of its child rooms and spaces. */
  children: string[];
  /** The room is a direct message. */
  dm: boolean;
  /** Timestamp of the last activity, 0 if unknown. */
  ts: number;
  /** The server's notification count. */
  unread: number;
  /** Notifications that are highlights (mentions). */
  highlight: number;
  /** No notifications, but there is a message after the user's read receipt. */
  dot: boolean;
};

export type Section = {
  /** A space id, DM_SECTION or OTHER_SECTION. */
  id: string;
  name: string;
  /** 0 for a top-level section, 1 for a sub-space of it, and so on. */
  depth: number;
  /** How many rooms to show. */
  roomBudget: number;
  /** How many DMs to show. */
  dmBudget: number;
  dms: OverviewRoom[];
  rooms: OverviewRoom[];
  subs: Section[];
};

export type OverviewModel = {
  dmSection: Section;
  /** Top-level spaces, in the user's order. */
  sections: Section[];
  otherSection: Section;
};

export type ModelPrefs = {
  order: string[];
  extra: Record<string, string[]>;
  budget: BudgetPrefs;
};

/** Sum of the visits, each halved for every 7 days of age. */
export const decay = (visits: readonly number[] | undefined, now: number): number =>
  (visits || []).reduce((sum, t) => sum + 0.5 ** ((now - t) / HALF_LIFE), 0);

/** A stable hue (0 to 359) for a room or user id. */
export const hueOf = (id: string): number => {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) % 360;
  return h;
};

const sortName = (r: OverviewRoom) => r.name.replace(/^[#\W]+/, '');
export const byName = (a: OverviewRoom, b: OverviewRoom): number =>
  sortName(a).localeCompare(sortName(b), undefined, { sensitivity: 'base' });

/**
 * Builds the sections.
 *
 * Budget: the first space in the order shows `top` rooms, each next one `fall` % of the one
 * before, never below `min`; sub-spaces get 60 % of their parent. DMs likewise, from `dm`.
 */
/** How many rooms and DMs the i-th top-level space shows (0 = first). */
export function sectionBudget(budget: BudgetPrefs, i: number): { rooms: number; dms: number } {
  const falloff = (budget.fall / 100) ** i;
  return {
    rooms: Math.max(budget.min, Math.round(budget.top * falloff)),
    dms: Math.max(1, Math.round(budget.dm * falloff)),
  };
}

export function buildModel(
  rooms: ReadonlyMap<string, OverviewRoom>,
  prefs: ModelPrefs
): OverviewModel {
  const all = [...rooms.values()];
  const spaces = all.filter((r) => r.space);
  const { budget } = prefs;

  const orderIndex = (id: string) => {
    const i = prefs.order.indexOf(id);
    return i < 0 ? 1e6 : i;
  };
  const bySpaceOrder = (a: OverviewRoom, b: OverviewRoom) =>
    orderIndex(a.id) - orderIndex(b.id) || a.name.localeCompare(b.name);

  /* spaces that are a child of another space, and rooms that are in some space */
  const childSpaces = new Set<string>();
  const placed = new Set<string>();
  spaces.forEach((s) =>
    s.children.forEach((c) => {
      const r = rooms.get(c);
      if (!r) return;
      if (r.space) childSpaces.add(c);
      else placed.add(c);
    })
  );

  /* "Show in spaces": the user's private mapping of a room into extra spaces */
  const extraIn = new Map<string, string[]>();
  Object.entries(prefs.extra).forEach(([roomId, spaceIds]) =>
    spaceIds.forEach((spaceId) => {
      if (!rooms.get(spaceId)?.space || !rooms.has(roomId)) return;
      extraIn.set(spaceId, [...(extraIn.get(spaceId) || []), roomId]);
      placed.add(roomId);
    })
  );

  const build = (
    space: OverviewRoom,
    depth: number,
    roomBudget: number,
    dmBudget: number,
    ancestors: ReadonlySet<string>
  ): Section => {
    /* `seen` stops a space that contains one of its ancestors from looping */
    const seen = new Set(ancestors).add(space.id);
    const ids = new Set([
      ...space.children.filter((c) => rooms.has(c) && !rooms.get(c)?.space),
      ...(extraIn.get(space.id) || []),
    ]);
    const list = [...ids].map((id) => rooms.get(id)).filter((r): r is OverviewRoom => !!r);
    const subs = space.children
      .map((c) => rooms.get(c))
      .filter((r): r is OverviewRoom => !!r && r.space && !seen.has(r.id))
      .sort(bySpaceOrder);
    return {
      id: space.id,
      name: space.name,
      depth,
      roomBudget,
      dmBudget,
      dms: list.filter((r) => r.dm),
      rooms: list.filter((r) => !r.dm),
      subs: subs.map((s) =>
        build(
          s,
          depth + 1,
          Math.max(budget.min, Math.round(roomBudget * 0.6)),
          Math.max(1, Math.round(dmBudget * 0.6)),
          seen
        )
      ),
    };
  };

  const tops = spaces.filter((s) => !childSpaces.has(s.id)).sort(bySpaceOrder);
  /* Spaces that contain each other in a circle are nobody's top level and would not be
     shown at all. Take the first of each such circle as a top-level space. */
  const reached = new Set<string>();
  const reach = (id: string) => {
    if (reached.has(id)) return;
    reached.add(id);
    rooms.get(id)?.children.forEach((c) => {
      if (rooms.get(c)?.space) reach(c);
    });
  };
  tops.forEach((s) => reach(s.id));
  [...spaces].sort(bySpaceOrder).forEach((s) => {
    if (reached.has(s.id)) return;
    tops.push(s);
    reach(s.id);
  });
  const sections = tops.map((s, i) => {
    const { rooms: roomBudget, dms: dmBudget } = sectionBudget(budget, i);
    return build(s, 0, roomBudget, dmBudget, new Set());
  });

  const loose = all.filter((r) => !r.space && !placed.has(r.id));
  return {
    dmSection: {
      id: DM_SECTION,
      name: 'Direct messages',
      depth: 0,
      roomBudget: 0,
      dmBudget: budget.dm + 2,
      dms: loose.filter((r) => r.dm),
      rooms: [],
      subs: [],
    },
    sections,
    otherSection: {
      id: OTHER_SECTION,
      name: 'Other rooms',
      depth: 0,
      roomBudget: budget.min + 2,
      dmBudget: 0,
      dms: [],
      rooms: loose.filter((r) => !r.dm),
      subs: [],
    },
  };
}

export type PickOptions = {
  /** DMs are ranked by last activity, rooms by how much the user visits them. */
  dm: boolean;
  pins: readonly string[];
  rvisits: Record<string, number[]>;
  /** The room that is open, if any. */
  selected?: string;
  /** The user expanded "… N more". */
  expanded: boolean;
  now: number;
};

export type Picked = {
  /** Alphabetical. */
  shown: OverviewRoom[];
  hidden: OverviewRoom[];
  /** Everything is shown because the user expanded the list ("Show less" applies). */
  expanded: boolean;
};

/**
 * Picks the `n` most used rooms (DMs: the most recent), always keeps pinned rooms, rooms
 * with unread messages and the open room, and returns them alphabetically.
 */
export function pick(list: readonly OverviewRoom[], n: number, o: PickOptions): Picked {
  const rank = [...list].sort(
    o.dm
      ? (a, b) => b.ts - a.ts
      : (a, b) => decay(o.rvisits[b.id], o.now) - decay(o.rvisits[a.id], o.now) || b.ts - a.ts
  );
  const keep = new Set(rank.slice(0, Math.max(0, n)).map((r) => r.id));
  list.forEach((r) => {
    if (o.pins.includes(r.id) || r.unread > 0 || r.dot || r.id === o.selected) keep.add(r.id);
  });
  const more = rank.some((r) => !keep.has(r.id));
  const shown = (o.expanded ? rank : rank.filter((r) => keep.has(r.id))).sort(byName);
  return {
    shown,
    hidden: rank.filter((r) => !shown.includes(r)),
    expanded: o.expanded && more,
  };
}

/** All rooms and DMs of a section and its sub-spaces. */
export const sectionRooms = (section: Section): OverviewRoom[] => [
  ...section.dms,
  ...section.rooms,
  ...section.subs.flatMap(sectionRooms),
];

const isUnread = (r: OverviewRoom) => r.unread > 0 || r.dot;

/**
 * The first room with unread messages (count or dot) as the section lists them: its DMs,
 * its rooms (both alphabetical), then its sub-spaces. `path` holds the ids of the sections
 * from this one down to the one listing the room.
 */
export function firstUnread(section: Section): { roomId: string; path: string[] } | undefined {
  const own =
    [...section.dms].sort(byName).find(isUnread) ?? [...section.rooms].sort(byName).find(isUnread);
  if (own) return { roomId: own.id, path: [section.id] };
  let found: { roomId: string; path: string[] } | undefined;
  section.subs.some((sub) => {
    found = firstUnread(sub);
    return !!found;
  });
  return found && { roomId: found.roomId, path: [section.id, ...found.path] };
}

/** The sections from a top-level one down to the section with this id (its first place). */
export function sectionPath(sections: readonly Section[], id: string): Section[] | undefined {
  let found: Section[] | undefined;
  sections.some((s) => {
    if (s.id === id) found = [s];
    else {
      const below = sectionPath(s.subs, id);
      if (below) found = [s, ...below];
    }
    return !!found;
  });
  return found;
}

export const unreadSum = (rooms: readonly OverviewRoom[]): number =>
  rooms.reduce((sum, r) => sum + r.unread, 0);

/**
 * Moves a space among its siblings and returns the new `order`.
 *
 * @param siblings ids of the spaces on the same level, in their current order.
 * @param to 'top', or a number of places to move (-1 = up, 1 = down).
 */
export function moveSpace(
  order: readonly string[],
  siblings: readonly string[],
  id: string,
  to: 'top' | number
): string[] {
  const sib = [...siblings];
  const i = sib.indexOf(id);
  if (i < 0) return [...order];
  sib.splice(i, 1);
  const j = to === 'top' ? 0 : Math.max(0, Math.min(sib.length, i + to));
  sib.splice(j, 0, id);
  return [...order.filter((x) => !sib.includes(x)), ...sib];
}

/** Adds a visit (newest first) and keeps the latest 100. */
export function recordVisit(
  visits: Record<string, number[]>,
  id: string,
  now: number
): Record<string, number[]> {
  return { ...visits, [id]: [now, ...(visits[id] || [])].slice(0, MAX_VISITS) };
}

/**
 * The rooms the user filed ("Show in spaces") under a space for which `inside` holds.
 * The icon bar uses it to count them in a space's unread badge.
 */
export function filedRooms(
  extra: Record<string, string[]>,
  inside: (spaceId: string) => boolean
): string[] {
  return Object.entries(extra)
    .filter(([, spaceIds]) => spaceIds.some(inside))
    .map(([roomId]) => roomId);
}

export const togglePin = (pins: readonly string[], roomId: string): string[] =>
  pins.includes(roomId) ? pins.filter((x) => x !== roomId) : [...pins, roomId];

/** Adds or removes a space in a room's "Show in spaces" list. */
export function setExtraSpace(
  extra: Record<string, string[]>,
  roomId: string,
  spaceId: string,
  on: boolean
): Record<string, string[]> {
  const current = new Set(extra[roomId] || []);
  if (on) current.add(spaceId);
  else current.delete(spaceId);
  const rest = Object.fromEntries(Object.entries(extra).filter(([id]) => id !== roomId));
  return current.size ? { ...rest, [roomId]: [...current] } : rest;
}
