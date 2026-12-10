/*
Trellis: where the next message goes.
SPDX-License-Identifier: AGPL-3.0-only

No Cinny imports here.
*/
import { atom, PrimitiveAtom } from 'jotai';

/**
 * 'topic': the open topic has its own composer, so Cinny's composer below the pane is
 * hidden. 'room': Cinny's composer is shown and posts a plain message to the room (Timeline
 * view, an empty room, or the user chose "+ New topic").
 */
export type ComposeTarget = 'topic' | 'room';

const targets = new Map<string, PrimitiveAtom<ComposeTarget>>();

/** One atom per room. Starts as 'topic'; the topic stack corrects it once it knows better. */
export function composeTargetAtomFor(roomId: string): PrimitiveAtom<ComposeTarget> {
  let target = targets.get(roomId);
  if (!target) {
    target = atom<ComposeTarget>('topic');
    targets.set(roomId, target);
  }
  return target;
}

/* Ids of messages the user posted with "+ New topic". Grouping starts a topic at each, so
   that timing cannot glue it to the previous topic. Kept on this device only. */
const MAX_STARTS = 500;
const startsKey = (userId: string) => `mxov.starts.${userId}`;

function readStarts(userId: string): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(startsKey(userId)) || '[]');
    return Array.isArray(stored) ? stored.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

const starts = new Map<string, PrimitiveAtom<string[]>>();

/** One atom per signed-in user. Setting it also stores the latest 500 ids. */
export function topicStartsAtomFor(userId: string): PrimitiveAtom<string[]> {
  let startsAtom = starts.get(userId);
  if (!startsAtom) {
    const base = atom(readStarts(userId));
    startsAtom = atom(
      (get) => get(base),
      (get, set, update) => {
        const next = (typeof update === 'function' ? update(get(base)) : update).slice(-MAX_STARTS);
        set(base, next);
        try {
          localStorage.setItem(startsKey(userId), JSON.stringify(next));
        } catch {
          /* storage full or blocked: the ids then last only for this page load */
        }
      }
    ) as PrimitiveAtom<string[]>;
    starts.set(userId, startsAtom);
  }
  return startsAtom;
}
