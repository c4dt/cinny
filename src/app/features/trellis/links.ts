/*
Trellis: linking Cinny's space icon bar to the overview.
SPDX-License-Identifier: AGPL-3.0-only

The icon bar's order (account data `in.cinny.spaces`, a list of space ids and folders) is the
order of the overview's top-level spaces, and the overview's "Move" menu writes it back.
SpaceLinks.tsx draws a line from each space icon to its section with splinePath().
Pure functions, no imports with values, so this file also runs under plain `node --test`.
*/

/** A folder in Cinny's icon bar: several spaces behind one icon. */
export type BarFolder = { id: string; name?: string; content: string[] };
/** One icon of Cinny's icon bar: a space id or a folder. */
export type BarItem = string | BarFolder;

const holds = (item: BarItem, spaceId: string) =>
  typeof item === 'string' ? item === spaceId : item.content.includes(spaceId);

/** The bar's space ids in order, folder members in place. */
export const flattenSidebar = (items: readonly BarItem[]): string[] =>
  items.flatMap((item) => (typeof item === 'string' ? [item] : item.content));

/** The `data-id` of the icon showing the space: its own, or its folder's. */
export function iconIdFor(items: readonly BarItem[], spaceId: string): string | undefined {
  const item = items.find((i) => holds(i, spaceId));
  if (item === undefined) return undefined;
  return typeof item === 'string' ? item : item.id;
}

/**
 * Moves the bar item holding the space (the space, or its whole folder) up (-1), down (+1)
 * or to the top. Returns new items; the input is not modified.
 */
export function moveInSidebar(
  items: readonly BarItem[],
  spaceId: string,
  to: 'top' | number
): BarItem[] {
  const out = [...items];
  const i = out.findIndex((item) => holds(item, spaceId));
  if (i < 0) return out;
  const [item] = out.splice(i, 1);
  const j = to === 'top' ? 0 : Math.max(0, Math.min(out.length, i + to));
  out.splice(j, 0, item);
  return out;
}

export type Point = { x: number; y: number };

/** A cubic Bézier from a to b that leaves a and arrives at b horizontally. */
export function splinePath(a: Point, b: Point): string {
  const pull = Math.max(24, Math.abs(b.x - a.x) * 0.6);
  const r = (n: number) => Math.round(n * 10) / 10;
  return `M ${r(a.x)} ${r(a.y)} C ${r(a.x + pull)} ${r(a.y)}, ${r(b.x - pull)} ${r(b.y)}, ${r(
    b.x
  )} ${r(b.y)}`;
}

/**
 * Colors of the top-level spaces (rail, line and the ring around the icon), by position in
 * the icon bar. Pastel versions of clearly different hues, one blue and one green only;
 * ordered so that neighbours are far apart.
 */
export const SPACE_COLORS: readonly string[] = [
  '#f2a3a3', // red
  '#9fbff0', // blue
  '#ecd27f', // yellow
  '#c8a9e4', // purple
  '#a3d8a8', // green
  '#f7c08f', // orange
  '#efa9d9', // pink
  '#cdb197', // brown
  '#b3bdca', // slate
];

/** The color of the i-th top-level space (0 = first). */
export const spaceColorAt = (i: number): string => SPACE_COLORS[i % SPACE_COLORS.length];

const cssString = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

/**
 * CSS giving the space's color to the rectangle around its icon and its unfolded sub-space
 * icons in the icon bar (`[data-space-box="<space id>"]`, set by TrellisSpaceTab);
 * `!important` because the rectangle's neutral color is an inline style.
 */
export function boxCss(spaceId: string, color: string): string {
  const id = cssString(spaceId);
  return `[data-space-box="${id}"] { border-color: ${color} !important; }`;
}

/** CSS taking the ring off an icon inside such a rectangle: one border around the space and
    its sub-spaces, not a second one around the space. */
export const NO_RING_IN_BOX_CSS =
  '[data-space-box] [data-id][data-id][data-id] { box-shadow: none; }';

/** How long a ring or rectangle takes to fade when its section comes into or leaves view. */
export const FADE_MS = 600;

/** CSS making the rings and rectangles change color slowly instead of at once. */
export const FADE_CSS = `[data-id] { transition: box-shadow ${FADE_MS}ms ease; }
[data-space-box] { transition: border-color ${FADE_MS}ms ease; }`;

/** A very faint tint of the space's color, behind its section in the overview. */
export const underlayColor = (color: string): string =>
  `color-mix(in srgb, ${color} 10%, transparent)`;

/** How long, and in which tint, a section lights up after a click on its space's icon. */
export const FLASH_MS = 500;
export const flashColor = (color: string): string =>
  `color-mix(in srgb, ${color} 55%, transparent)`;

/** The color for the ring or rectangle of a space whose section is not in view. */
export const fadedColor = (color: string): string =>
  `color-mix(in srgb, ${color} 30%, transparent)`;

/**
 * CSS for a ring in the color around the icon with this `data-id` in Cinny's icon bar: a
 * thin gap in the bar's background (`--trellis-ring-gap`), then the color. The attribute is
 * repeated to win over Cinny's own styles of the same specificity.
 */
export function ringCss(iconId: string, color: string): string {
  const id = cssString(iconId);
  return `[data-id="${id}"][data-id] { box-shadow: 0 0 0 2px var(--trellis-ring-gap, #fff), 0 0 0 5px ${color}; }`;
}
