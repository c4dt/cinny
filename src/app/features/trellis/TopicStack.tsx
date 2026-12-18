/*
Trellis: the topic stack.
SPDX-License-Identifier: AGPL-3.0-only

One row per topic (title, unread count, message count, people, last activity). Exactly one
topic is open: the latest, unless the user clicked another. Topics without activity for 14
days hide behind "… N older topics", except the latest 15 and the open one.
*/
import React, {
  Fragment,
  KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Badge, Scroll, Text } from 'folds';
import {
  TrellisMessage,
  TrellisTimeline,
  useMarkRoomRead,
  useMyUserId,
  useReadUpToTs,
  useRoomMessages,
  useSetComposeTarget,
  useIsTwoPersonRoom,
  useTopicJoins,
  useTopicStarts,
  useTrellisPrefs,
} from './cinny';
import {
  TopicComposer,
  TrellisFocusRef,
  useMessageRenderer,
  useTopicEditor,
} from './cinnyMessages';
import {
  group,
  hasThread,
  isOutside,
  joinFor,
  latestThread,
  outsideReason,
  OutsideReason,
  removable,
  replyThread,
  Topic,
  topicThread,
} from './topics';
import { ViewBar } from './ViewBar';
import * as css from './TopicStack.css';

const MIN = 6e4;
const HOUR = 36e5;
const DAY = 864e5;
const OLD_AFTER = 14 * DAY;
const ALWAYS_SHOWN = 15;
/* a message right after one by the same sender is shown without avatar and name */
const COLLAPSE_WITHIN = 2 * MIN;
/* this close to the bottom counts as "at the bottom" */
const STICK_DISTANCE = 48;

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

function ago(ts: number, now: number): string {
  const d = Math.max(0, now - ts);
  if (d < MIN) return 'now';
  if (d < HOUR) return `${Math.floor(d / MIN)} min`;
  if (d < DAY) return `${Math.floor(d / HOUR)} h`;
  return `${Math.floor(d / DAY)} d`;
}

function peopleOf(topic: Topic<TrellisMessage>, names: Record<string, string>): string {
  const people = [...topic.people].map((u) => names[u] || u);
  const more = people.length > 3 ? ` +${people.length - 3}` : '';
  return people.slice(0, 3).join(', ') + more;
}

const OUTSIDE_REASON: Record<OutsideReason, string> = {
  guess: 'placed here by timing and names',
  reply: 'a plain reply',
  thread: 'in another thread',
  join: 'kept here because you answered it here',
};

const SNIPPET = 32;
const snippet = (s: string) => {
  const line = s.replace(/\s+/g, ' ').trim();
  return line.length > SNIPPET ? `${line.slice(0, SNIPPET).trimEnd()}…` : line;
};

type OpenTopicProps = {
  timeline: TrellisTimeline;
  topic: Topic<TrellisMessage>;
  threadId: string;
  names: Record<string, string>;
  /** Show the topic's composer. */
  composing: boolean;
  highlightId?: string;
  showWhy: boolean;
  focusRef: TrellisFocusRef;
  onOpenEvent: (eventId: string) => void;
  /** Start a topic at this message, so that it leaves this one. */
  onRemove: (topic: Topic<TrellisMessage>, messageId: string) => void;
  /** Take back the user's choice that this message starts a topic. */
  onUndoStart: (messageId: string) => void;
  /** Keep this message in the topic of the other one. */
  onJoin: (messageId: string, anchorId: string) => void;
};

/* The messages of the open topic and its composer. Mounted once per thread id, so each
   topic has its own editor and its own draft. */
function OpenTopic({
  timeline,
  topic,
  threadId,
  names,
  composing,
  highlightId,
  showWhy,
  focusRef,
  onOpenEvent,
  onRemove,
  onUndoStart,
  onJoin,
}: OpenTopicProps) {
  const editor = useTopicEditor();
  const containerRef = useRef<HTMLDivElement>(null);
  /* an answer goes to the thread of the message it answers, or starts one on it; that
     is not always the topic's thread */
  const replyThreadOf = useCallback(
    (eventId: string) => {
      const m = topic.msgs.find((x) => x.id === eventId);
      return m ? replyThread(m) : threadId;
    },
    [topic, threadId]
  );
  /* What is written goes to the topic's latest message: into the topic's thread if that
     message is in it, else into a thread on that message (or the one it is in), so that
     other clients show the answer where it belongs. */
  const latest = latestThread(topic);
  const renderer = useMessageRenderer(timeline, editor, latest, replyThreadOf, onOpenEvent);
  const { sendThread, replying, sendTo, follow } = renderer;
  useEffect(() => follow(latest), [follow, latest]);

  /* In a room of more than two, the user can send to the topic's thread instead: Alt+Up
     and Alt+Down in the composer, or a click. In a conversation of two it does not matter
     to anyone, so there is nothing to choose. */
  const pair = useIsTwoPersonRoom();
  const targets = useMemo(
    () => [...new Set([threadId, latest, sendThread])],
    [threadId, latest, sendThread]
  );
  const choosing = !pair && !replying && targets.length > 1;
  const targetLabel = (target: string) => {
    if (target === threadId) return 'the topic’s thread';
    const m = topic.msgs.find((x) => x.id === target);
    return m ? `${names[m.sender] || m.sender}: “${snippet(m.body)}”` : 'another thread';
  };
  /* what the choice means for people who do not use Trellis */
  const targetHint = (target: string) =>
    target === threadId
      ? 'Other clients show your message in the topic’s thread.'
      : 'Other clients show your message in a thread on this message.';

  /* a thread on a loose message would make it a topic of its own: keep it here */
  const keepTogether = () => {
    const join = joinFor(topic, sendThread, threadId);
    if (join) onJoin(join.id, join.anchor);
  };

  const handleComposerKey = (evt: KeyboardEvent) => {
    keepTogether();
    const step = { ArrowUp: -1, ArrowDown: 1 }[evt.key];
    if (!step || !evt.altKey || evt.ctrlKey || evt.metaKey || evt.shiftKey || !choosing) return;
    evt.preventDefault();
    evt.stopPropagation();
    const next = targets[targets.indexOf(sendThread) + step];
    if (next) sendTo(next);
  };
  /* without a thread, the topic is a run of loose messages: none is marked, but each can
     still be removed */
  const threaded = useMemo(() => hasThread(topic, threadId), [topic, threadId]);

  return (
    <div ref={containerRef} className={css.TopicMessages}>
      {topic.msgs.map((m, i) => {
        const prev = topic.msgs[i - 1];
        const newDay = !prev || !sameDay(prev.ts, m.ts);
        const collapse =
          !!prev && !newDay && prev.sender === m.sender && m.ts - prev.ts < COLLAPSE_WITHIN;
        const message = renderer.message(m.event, collapse, m.id === highlightId);
        const outside = isOutside(m, threadId);
        const removeId = outside ? removable(m, topic, threadId) : undefined;
        /* one note per run of such messages */
        const noted = !prev || !isOutside(prev, threadId);
        /* the first message of a topic that the user started or split off */
        const chosen = !outside && i === 0 && !!m.start;
        /* a small button in the gap left of the message; always there on a marked
           message, else only on hover */
        const removeButton = (quiet: boolean) =>
          removeId && (
            <button
              className={quiet ? `${css.GutterButton} ${css.GutterButtonQuiet}` : css.GutterButton}
              type="button"
              title="Remove from topic: it starts a topic of its own"
              aria-label="Remove from topic"
              onClick={() => onRemove(topic, removeId)}
            >
              ✕
            </button>
          );
        return (
          <Fragment key={m.id}>
            {newDay && renderer.dayDivider(m.ts)}
            {outside && threaded && (
              <div className={css.Outside} data-outside={outsideReason(m)}>
                {message}
                {removeButton(false)}
                {noted && (
                  <Text className={css.MarkNote} size="T200">
                    Not in this thread: {OUTSIDE_REASON[outsideReason(m)]}
                  </Text>
                )}
              </div>
            )}
            {outside && !threaded && (
              <div className={css.Hoverable}>
                {message}
                {removeButton(true)}
              </div>
            )}
            {chosen && (
              <div className={css.Hoverable}>
                {message}
                <button
                  className={`${css.GutterButton} ${css.GutterButtonQuiet}`}
                  type="button"
                  title="Undo: this message starts a topic by your choice"
                  aria-label="Undo the start of a topic here"
                  onClick={() => onUndoStart(m.id)}
                >
                  ↶
                </button>
              </div>
            )}
            {!outside && !chosen && message}
            {showWhy && (
              <Text className={css.Why} size="T200">
                {m.why}
              </Text>
            )}
          </Fragment>
        );
      })}
      {composing && (
        // eslint-disable-next-line jsx-a11y/no-static-element-interactions
        <div
          className={css.TopicComposer}
          onKeyDownCapture={handleComposerKey}
          onPasteCapture={keepTogether}
          onDropCapture={keepTogether}
          onClickCapture={keepTogether}
        >
          {replying && sendThread !== threadId && (
            <Text className={css.ComposerNote} size="T200">
              <span className={css.Faint}>
                This reply goes into a thread on the message it answers, not into the topic&apos;s
                thread.
              </span>
            </Text>
          )}
          {choosing && (
            <Text className={css.ComposerNote} size="T200" data-send-to={sendThread}>
              <span className={css.Faint}>Send to</span>
              {targets.map((target) => (
                <button
                  key={target}
                  className={target === sendThread ? css.TargetOn : css.Target}
                  type="button"
                  aria-pressed={target === sendThread}
                  title={targetHint(target)}
                  onClick={() => sendTo(target)}
                >
                  {targetLabel(target)}
                </button>
              ))}
              <span
                className={css.Faint}
                title="While you write, Alt+↑ and Alt+↓ change where the message is sent. What you have typed moves along. Here it stays in this topic either way."
              >
                switch with Alt+↑ / Alt+↓
              </span>
            </Text>
          )}
          <TopicComposer
            editor={editor}
            threadId={sendThread}
            containerRef={containerRef}
            focusRef={focusRef}
          />
        </div>
      )}
    </div>
  );
}

type TopicStackProps = {
  timeline: TrellisTimeline;
  focusRef: TrellisFocusRef;
};

export function TopicStack({ timeline, focusRef }: TopicStackProps) {
  const [prefs] = useTrellisPrefs();
  const me = useMyUserId();
  const {
    msgs: loaded,
    names,
    undecrypted,
    atStart,
    loadingOlder,
    loadOlder,
  } = useRoomMessages(timeline, prefs.topics.depth);

  /* messages the user posted with "+ New topic" start a topic, whatever the timing says */
  const [starts, addStarts, removeStarts] = useTopicStarts();
  /* ... and messages the user answered inside a topic stay in it */
  const [joins, addJoin] = useTopicJoins();
  const msgs = useMemo(
    () =>
      loaded.some((m) => starts.has(m.id) || joins[m.id])
        ? loaded.map((m) =>
            starts.has(m.id) || joins[m.id]
              ? { ...m, start: starts.has(m.id) || undefined, join: joins[m.id] }
              : m
          )
        : loaded,
    [loaded, starts, joins]
  );

  /* unread marks are counted against the read receipt as it was when the room was opened,
     so they stay while the room is open */
  const readUpToTs = useReadUpToTs();
  const openedReadTs = useRef(readUpToTs);
  if (openedReadTs.current === undefined) openedReadTs.current = readUpToTs;

  const { topics } = useMemo(() => group(msgs, prefs.topics, names), [msgs, prefs.topics, names]);
  const sorted = useMemo(() => [...topics].sort((a, b) => a.last - b.last), [topics]);
  const topicOfMessage = useMemo(() => {
    const map = new Map<string, Topic<TrellisMessage>>();
    topics.forEach((t) => t.msgs.forEach((m) => map.set(m.id, t)));
    return map;
  }, [topics]);

  /* The open topic is remembered by one of its messages, because a topic's id (its first
     message) changes when older messages get loaded. undefined = the latest topic. */
  const [openAnchor, setOpenAnchor] = useState<string>();
  const [showOld, setShowOld] = useState(false);
  const [highlightId, setHighlightId] = useState<string>();
  const latest = sorted[sorted.length - 1];
  const open = (openAnchor && topicOfMessage.get(openAnchor)) || latest;

  const now = Date.now();
  const recent = sorted.filter(
    (t, i) => now - t.last < OLD_AFTER || i >= sorted.length - ALWAYS_SHOWN || t === open
  );
  const oldCount = sorted.length - recent.length;
  const shown = showOld ? sorted : recent;

  /* ---- scrolling ---- */
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  /* a message to bring into view after the next render */
  const scrollTarget = useRef<string>();

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_DISTANCE;
  }, []);

  /* while at the bottom, stay there when the content grows (new message, image loaded) */
  useEffect(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return undefined;
    const observer = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(content);
    /* the pane itself shrinks when Cinny's composer appears below it */
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const openId = open?.id;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !openId) return;
    if (scrollTarget.current) {
      const target = el.querySelector(`[data-message-id="${CSS.escape(scrollTarget.current)}"]`);
      scrollTarget.current = undefined;
      if (target) {
        stick.current = false;
        target.scrollIntoView({ block: 'center' });
        return;
      }
    }
    if (open === latest) {
      stick.current = true;
      el.scrollTop = el.scrollHeight;
      return;
    }
    stick.current = false;
    el.querySelector(`[data-topic-id="${CSS.escape(openId)}"]`)?.scrollIntoView({
      block: 'nearest',
    });
    // only when another topic opens, not on every new message
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, highlightId]);

  /* ---- actions ---- */
  const handleTopicClick = (topic: Topic<TrellisMessage>) => {
    setHighlightId(undefined);
    setOpenAnchor(topic === latest ? undefined : topic.lastMsg.id);
  };

  /* the user clicked the quoted message above a reply */
  const handleOpenEvent = useCallback(
    (eventId: string) => {
      if (!topicOfMessage.has(eventId)) return;
      scrollTarget.current = eventId;
      setOpenAnchor(eventId);
      setHighlightId(eventId);
    },
    [topicOfMessage]
  );

  /* the topic the user is reading stays open; the message becomes a topic of its own,
     and loose messages after it are sorted again */
  const handleRemove = useCallback(
    (topic: Topic<TrellisMessage>, messageId: string) => {
      addStarts([messageId]);
      setHighlightId(undefined);
      setOpenAnchor(topic.msgs[0].id);
    },
    [addStarts]
  );

  const handleUndoStart = useCallback(
    (messageId: string) => {
      removeStarts([messageId]);
      setHighlightId(undefined);
      setOpenAnchor(messageId);
    },
    [removeStarts]
  );

  /* ---- writing ---- */
  /* "+ New topic": Cinny's composer below the pane takes the next message, as a plain
     message. Holds the timestamp of the latest message at the moment of the click. */
  const [newTopicSince, setNewTopicSince] = useState<number>();
  const composingNew = newTopicSince !== undefined;
  useEffect(() => {
    if (newTopicSince === undefined) return;
    const mine = msgs.filter(
      (m) => m.sender === me && m.ts > newTopicSince && !m.rel.rel_type && !m.rel['m.in_reply_to']
    );
    if (mine.length === 0) return;
    addStarts(mine.map((m) => m.id));
    setNewTopicSince(undefined);
    setOpenAnchor(undefined);
  }, [msgs, newTopicSince, me, addStarts]);

  const emptyRoom = msgs.length === 0 && atStart;
  const composeTarget = composingNew || emptyRoom ? 'room' : 'topic';
  const setComposeTarget = useSetComposeTarget();
  useEffect(() => setComposeTarget(composeTarget), [composeTarget, setComposeTarget]);
  /* back to the default when the stack goes away */
  useEffect(() => () => setComposeTarget('topic'), [setComposeTarget]);

  /* read receipt: when the room is opened, for messages arriving while it is visible, and
     when the page comes back into view */
  const markRead = useMarkRoomRead();
  const latestMessageId = msgs[msgs.length - 1]?.id;
  useEffect(() => {
    if (!latestMessageId) return undefined;
    const markIfVisible = () => {
      if (document.visibilityState === 'visible') markRead();
    };
    markIfVisible();
    document.addEventListener('visibilitychange', markIfVisible);
    return () => document.removeEventListener('visibilitychange', markIfVisible);
  }, [latestMessageId, markRead]);

  /* ---- render ---- */
  const unreadIn = (topic: Topic<TrellisMessage>) => {
    const since = openedReadTs.current;
    if (since === undefined) return 0;
    return topic.msgs.filter((m) => m.ts > since && m.sender !== me).length;
  };

  let summary = '';
  if (msgs.length > 0) {
    summary = `${msgs.length} messages in ${topics.length} topics`;
    if (undecrypted > 0) summary += ` · ${undecrypted} not decrypted`;
  }

  return (
    <>
      <ViewBar summary={summary} />
      <Scroll ref={scrollRef} visibility="Hover" onScroll={handleScroll}>
        <div ref={contentRef} className={css.Stack}>
          {msgs.length === 0 && (
            <Text className={css.Note} size="T300" priority="300">
              {loadingOlder || !atStart ? 'Loading messages…' : 'No messages here yet.'}
            </Text>
          )}
          {msgs.length > 0 && !atStart && (
            <Text className={css.Note} size="T200">
              {loadingOlder ? (
                'Loading older messages…'
              ) : (
                <button className={css.LinkButton} type="button" onClick={loadOlder}>
                  Load older messages
                </button>
              )}
            </Text>
          )}
          {(oldCount > 0 || showOld) && (
            <Text size="T200">
              <button className={css.LinkButton} type="button" onClick={() => setShowOld(!showOld)}>
                {showOld ? 'Hide older topics' : `… ${oldCount} older topics`}
              </button>
            </Text>
          )}
          {shown.map((topic) => {
            const isOpen = topic === open;
            const unread = unreadIn(topic);
            return (
              <section
                key={topic.id}
                className={css.Topic}
                data-topic-id={topic.id}
                style={{ borderLeftColor: `hsl(${topic.h} 55% 50%)` }}
              >
                <button
                  className={css.TopicHeader}
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => handleTopicClick(topic)}
                >
                  <Text
                    className={
                      isOpen || unread > 0
                        ? `${css.TopicTitle} ${css.TopicTitleStrong}`
                        : css.TopicTitle
                    }
                    size="T300"
                    truncate
                  >
                    {topic.title}
                  </Text>
                  {unread > 0 && (
                    <Badge variant="Success" fill="Solid" radii="Pill" size="400">
                      <Text as="span" size="L400">
                        {unread}
                      </Text>
                    </Badge>
                  )}
                  <Text className={css.TopicMeta} size="T200">
                    {topic.msgs.length} · {peopleOf(topic, names)} · {ago(topic.last, now)}
                  </Text>
                </button>
                {isOpen && (
                  <OpenTopic
                    key={topicThread(topic)}
                    timeline={timeline}
                    topic={topic}
                    threadId={topicThread(topic)}
                    names={names}
                    composing={!composingNew}
                    highlightId={highlightId}
                    showWhy={prefs.topics.why}
                    focusRef={focusRef}
                    onOpenEvent={handleOpenEvent}
                    onRemove={handleRemove}
                    onUndoStart={handleUndoStart}
                    onJoin={addJoin}
                  />
                )}
              </section>
            );
          })}
          {msgs.length > 0 && (
            <Text size="T200">
              {composingNew ? (
                <>
                  New topic: write its first message below.{' '}
                  <button
                    className={css.LinkButton}
                    type="button"
                    onClick={() => setNewTopicSince(undefined)}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  className={css.LinkButton}
                  type="button"
                  onClick={() => setNewTopicSince(msgs[msgs.length - 1].ts)}
                >
                  + New topic
                </button>
              )}
            </Text>
          )}
        </div>
      </Scroll>
    </>
  );
}
