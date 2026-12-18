/*
Trellis: the adapter to Cinny's data.
SPDX-License-Identifier: AGPL-3.0-only

This file and cinnyMessages.tsx are the only Trellis files that import from Cinny
(src/client, Cinny's hooks, atoms and components). Everything else in this folder imports
from here. When an upstream merge changes a Cinny API, the fix belongs in these two files.
*/
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { MessageEventWithoutRoomId, ReceiptType } from 'neurone/lib/api/types';
import { parseMatrixResp } from 'neurone/lib/matrix-request';
import {
  getMessages,
  GetMessagesOK,
  postReceiptEventId,
  PostReceiptEventIdOK,
} from 'neurone/lib/api/matrix/client/v3/rooms';
import { ClientContext } from '../../../client/context';
import { ReadMarker } from '../../../client/ReadMarker';
import { getReadReceiptId } from '../../../client/storage/collections';
import { Timeline } from '../../../client/room';
import {
  DecryptionManager,
  EventDecryptionIdle,
  EventDecryptionSuccess,
} from '../../../client/decryption';
import { MessageEvent, ThreadId } from '../../../types/matrix/room';
import { useClient } from '../../hooks/useClient';
import { useRoom } from '../../hooks/useRoom';
import { useIgnoredUsers } from '../../hooks/useIgnoredUsers';
import { useRoomMembersAPI, useRoomMembersAPIWithCache } from '../../hooks/useRoomMembers';
import { useUserReadReceipt } from '../../hooks/useReadReceipt';
import { useObservableValue } from '../../hooks/useObservableValue';
import { useSetting } from '../../state/hooks/settings';
import { getLatestEditEvent } from '../../utils/room';
import { useTimelineBatch, useTimelineRelations } from '../room/hooks/useTimeline';
import {
  ComposeTarget,
  composeTargetAtomFor,
  TopicJoins,
  topicJoinsAtomFor,
  topicStartsAtomFor,
} from './compose';
import { prefsAtomFor } from './prefs';
import { TopicMessage, TopicRelation } from './topics';

/** A room's main timeline, as Cinny holds it. Opaque to the rest of Trellis. */
export type TrellisTimeline = Timeline;
/** A Matrix event as Cinny holds it (still encrypted if the room is). Opaque to the rest of Trellis. */
export type TrellisEvent = MessageEventWithoutRoomId;

export type TrellisMessage = TopicMessage & {
  event: TrellisEvent;
  /** The text is not available (yet), so `body` is empty. */
  undecrypted: boolean;
};

export type RoomMessages = {
  /** In time order: messages and stickers, without redacted ones and ignored users. */
  msgs: TrellisMessage[];
  /** Display name per sender. */
  names: Record<string, string>;
  undecrypted: number;
  /** The beginning of the room is loaded. */
  atStart: boolean;
  loadingOlder: boolean;
  loadOlder: () => void;
};

const PAGE = 80;
/* stop asking for older messages after this many requests, whatever `depth` says */
const MAX_AUTO_PAGES = 60;

type Content = Record<string, unknown>;
const record = (v: unknown): Content => (v && typeof v === 'object' ? (v as Content) : {});
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

function relationOf(content: Content): TopicRelation {
  const relatesTo = record(content['m.relates_to']);
  const replyTo = record(relatesTo['m.in_reply_to']);
  const rel: TopicRelation = {};
  if (typeof relatesTo.rel_type === 'string') rel.rel_type = relatesTo.rel_type;
  if (typeof relatesTo.event_id === 'string') rel.event_id = relatesTo.event_id;
  if (typeof replyTo.event_id === 'string') rel['m.in_reply_to'] = { event_id: replyTo.event_id };
  return rel;
}

const hasRelation = (rel: TopicRelation) => !!rel.rel_type || !!rel['m.in_reply_to'];

const isMessageEvent = (event: TrellisEvent) =>
  event.type === MessageEvent.RoomMessage ||
  event.type === MessageEvent.Sticker ||
  event.type === MessageEvent.RoomMessageEncrypted;

type Decryptable = ReturnType<DecryptionManager['decryptableMessageEvent']>;

/* Starts decryption of the given events and returns a number that changes when one of
   them finishes, at most once per frame. */
function useDecryptionVersion(decryptables: Decryptable[]): number {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let frame = 0;
    const bump = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setVersion((v) => v + 1);
      });
    };
    const unsubscribe = decryptables.map((d) => {
      if (d.decryption.read instanceof EventDecryptionIdle) d.decrypt().catch(() => undefined);
      return d.decryption.subscribe(bump);
    });
    /* one may have finished between render and subscribe */
    bump();
    return () => {
      unsubscribe.forEach((u) => u());
      if (frame) cancelAnimationFrame(frame);
    };
  }, [decryptables]);

  return version;
}

/**
 * The room's loaded messages in the shape topic grouping needs. Loads older messages until
 * `depth` are there.
 */
export function useRoomMessages(timeline: TrellisTimeline, depth: number): RoomMessages {
  const ct = useClient();
  const roomId = useRoom();
  const { messageBatch, events } = useTimelineBatch(timeline);
  const { redacted, edits } = useTimelineRelations(timeline);
  const ignoredUsers = useIgnoredUsers();
  const membersAPI = useRoomMembersAPIWithCache(roomId, useRoomMembersAPI());

  /* the events to show, each with its latest edit (if any) */
  const shown = useMemo(() => {
    const ignored = new Set(ignoredUsers);
    return events
      .filter((e) => isMessageEvent(e) && !redacted.has(e.event_id) && !ignored.has(e.sender))
      .map((event) => ({
        event,
        edit: getLatestEditEvent(event, edits.get(event.event_id), redacted),
      }));
  }, [events, redacted, edits, ignoredUsers]);

  const decryptables = useMemo(() => {
    const map = new Map<string, Decryptable>();
    shown.forEach(({ event, edit }) => {
      [event, edit].forEach((e) => {
        if (e && e.type === MessageEvent.RoomMessageEncrypted) {
          map.set(e.event_id, ct.decryption.decryptableMessageEvent(roomId, e));
        }
      });
    });
    return map;
  }, [shown, ct, roomId]);
  const decryptionVersion = useDecryptionVersion(
    useMemo(() => [...decryptables.values()], [decryptables])
  );

  const { msgs, undecrypted } = useMemo(() => {
    /* the readable form of an event, or undefined while it is still encrypted */
    const clear = (e: TrellisEvent): TrellisEvent | undefined => {
      if (e.type !== MessageEvent.RoomMessageEncrypted) return e;
      const state = decryptables.get(e.event_id)?.decryption.read;
      return state instanceof EventDecryptionSuccess ? state.event : undefined;
    };

    let missing = 0;
    const list = shown.map(({ event, edit }): TrellisMessage => {
      const original = clear(event);
      const current = edit ? clear(edit) : original;
      const currentContent = record(current?.content);
      /* an edit carries the new text in m.new_content */
      const content = edit ? record(currentContent['m.new_content']) : currentContent;
      if (!current) missing += 1;

      /* relations of encrypted events are readable on the outside */
      let rel = relationOf(record(event.content));
      if (!hasRelation(rel) && original) rel = relationOf(record(original.content));

      const userIds = record(content['m.mentions']).user_ids;
      return {
        id: event.event_id,
        ts: event.origin_server_ts,
        sender: event.sender,
        body: text(content.body),
        rel,
        mentions: Array.isArray(userIds) ? userIds.filter((u) => typeof u === 'string') : [],
        event,
        undecrypted: !current,
      };
    });
    return { msgs: list, undecrypted: missing };
    // decryptionVersion: decryption results are read from `decryptables`, which stays the
    // same object while events get decrypted
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, decryptables, decryptionVersion]);

  /* display names; the key keeps `names` the same object until a name changes */
  const senders = useMemo(() => [...new Set(msgs.map((m) => m.sender))], [msgs]);
  const nameKey = senders.map((u) => membersAPI.getName(u)).join('\n');
  const names = useMemo(() => {
    const list = nameKey.split('\n');
    return Object.fromEntries(senders.map((u, i) => [u, list[i]]));
  }, [senders, nameKey]);

  const atStart = !!messageBatch.prev.end;
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loadOlder = useCallback(() => {
    setLoadingOlder(true);
    timeline
      .paginateBackward(PAGE)
      .catch(() => undefined)
      .finally(() => setLoadingOlder(false));
  }, [timeline]);

  const autoPages = useRef(0);
  const loaded = events.length;
  useEffect(() => {
    if (atStart || loadingOlder || loaded >= depth || autoPages.current >= MAX_AUTO_PAGES) return;
    autoPages.current += 1;
    loadOlder();
  }, [atStart, loadingOlder, loaded, depth, loadOlder]);

  return { msgs, names, undecrypted, atStart, loadingOlder, loadOlder };
}

/**
 * Where the next message goes in this room. For Cinny's RoomView: it shows its own composer
 * only for 'room'.
 */
export function useTrellisCompose(): ComposeTarget {
  const ct = useClient();
  const target = useAtomValue(composeTargetAtomFor(useRoom()));
  const { view } = useAtomValue(prefsAtomFor(ct.session.userId)).topics;
  return view === 'stack' ? target : 'room';
}

export function useSetComposeTarget(): (target: ComposeTarget) => void {
  return useSetAtom(composeTargetAtomFor(useRoom()));
}

/**
 * Ids of the messages that start a topic by the user's choice (posted as a new topic, or
 * removed from the topic they were sorted into), and functions to add and to drop some.
 */
export function useTopicStarts(): [Set<string>, (ids: string[]) => void, (ids: string[]) => void] {
  const ct = useClient();
  const [list, setList] = useAtom(topicStartsAtomFor(ct.session.userId));
  const starts = useMemo(() => new Set(list), [list]);
  const add = useCallback(
    (ids: string[]) => setList((prev) => [...prev, ...ids.filter((id) => !prev.includes(id))]),
    [setList]
  );
  const remove = useCallback(
    (ids: string[]) => setList((prev) => prev.filter((id) => !ids.includes(id))),
    [setList]
  );
  return [starts, add, remove];
}

/** Messages kept in a topic by the user (id -> id of the message before it), and a
    function to add one. */
export function useTopicJoins(): [TopicJoins, (id: string, anchor: string) => void] {
  const ct = useClient();
  const [joins, setJoins] = useAtom(topicJoinsAtomFor(ct.session.userId));
  const add = useCallback(
    (id: string, anchor: string) =>
      setJoins((prev) => (prev[id] === anchor ? prev : { ...prev, [id]: anchor })),
    [setJoins]
  );
  return [joins, add];
}

/** Is this a conversation of two (joined or invited), such as a DM? */
export function useIsTwoPersonRoom(): boolean {
  const ct = useClient();
  const summary = useObservableValue(ct.roomToSummary).get(useRoom());
  const count =
    (summary?.['m.joined_member_count'] ?? 0) + (summary?.['m.invited_member_count'] ?? 0);
  return count > 0 && count <= 2;
}

/** The user's Trellis preferences, with a setter that also stores them. */
export function useTrellisPrefs() {
  const ct = useClient();
  return useAtom(prefsAtomFor(ct.session.userId));
}

export function useMyUserId(): string {
  return useClient().session.userId;
}

/** Id of the room being shown. */
export function useRoomId(): string {
  return useRoom();
}

/** Timestamp of the user's read receipt in this room, if there is one. */
export function useReadUpToTs(): number | undefined {
  return useUserReadReceipt()?.ts;
}

const hasCount = (n?: { unread: { notification_count?: number; highlight_count?: number } }) =>
  !!n && ((n.unread.notification_count ?? 0) > 0 || (n.unread.highlight_count ?? 0) > 0);

/* Id of the room's newest event on the server. Cinny's store only keeps the events it
   shows, which may not include the newest one. */
async function newestEventId(ct: ClientContext, roomId: string): Promise<string | undefined> {
  try {
    const resp = await ct.requestAuthJSON(
      getMessages({ pathParams: { roomId }, searchParams: { limit: 1, dir: 'b' } })
    );
    const [err, result] = await parseMatrixResp<GetMessagesOK>(resp);
    return err ? undefined : result.chunk[0]?.event_id;
  } catch {
    return undefined;
  }
}

/* Sends one read receipt without a thread id for the room's newest event. Such a receipt
   covers the main timeline and every thread, so the room is read on all the user's
   sign-ins. Cinny's ReadMarker always sends a thread id ("main" for the room), and the
   server refuses that when the newest event is a thread reply, as it mostly is here:
   topic replies are thread replies. */
async function markRoomRead(ct: ClientContext, roomId: string, type: ReceiptType): Promise<void> {
  /* the counts and receipts are only known after the first sync */
  if (ct.firstSync.read) return;
  const me = ct.session.userId;
  const shown = ct.roomToLatestEvent.read.get(roomId);
  const mainId = getReadReceiptId(roomId, me, ThreadId.Main);
  const receipt = ct.userReadReceipt.read.find((r) => r.id === mainId);
  const threads = ct.threadNotifications.read.filter((n) => n.roomId === roomId);
  const counted =
    hasCount(ct.notifications.read.find((n) => n.id === roomId)) || threads.some(hasCount);
  if (!counted && receipt && shown && !ReadMarker.hasUnread(receipt, shown, me)) return;

  const eventId = (await newestEventId(ct, roomId)) ?? shown?.event_id;
  if (!eventId) return;
  const resp = await ct.requestAuthJSON(
    postReceiptEventId({ pathParams: { roomId, receiptType: type, eventId }, body: {} })
  );
  const [err] = await parseMatrixResp<PostReceiptEventIdOK>(resp);
  if (err) throw new Error(err.data.error ?? err.data.errcode ?? 'receipt refused');

  /* the same in Cinny's store, so the marks go without waiting for the next sync */
  await ct.storage.readReceipt.write.put({
    id: mainId,
    roomId,
    userId: me,
    type,
    eventId,
    ts: Date.now(),
    threadId: ThreadId.Main,
  });
  await ct.storage.unreadNotifications.write.delete(roomId);
  if (threads.length > 0) {
    await ct.storage.unreadThreadNotifications.write.deleteMultiple(threads.map((n) => n.id));
  }
}

/**
 * Marks the room, threads included, as read up to its newest message. The function is a
 * new one once the first sync is done, so an effect that depends on it runs again then.
 */
export function useMarkRoomRead(): () => void {
  const ct = useClient();
  const roomId = useRoom();
  const [hideActivity] = useSetting('hideActivity');
  const syncing = useObservableValue(ct.firstSync);
  return useCallback(() => {
    if (syncing) return;
    markRoomRead(ct, roomId, hideActivity ? 'm.read.private' : 'm.read').catch(() => undefined);
  }, [ct, roomId, hideActivity, syncing]);
}
