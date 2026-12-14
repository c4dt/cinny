/*
Trellis: the topic stack.
SPDX-License-Identifier: AGPL-3.0-only

One row per topic (title, unread count, message count, people, last activity). Exactly one
topic is open: the latest, unless the user clicked another. Topics without activity for 14
days hide behind "… N older topics", except the latest 15 and the open one.
*/
import React, {
  Fragment,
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
  useTopicStarts,
  useTrellisPrefs,
} from './cinny';
import {
  TopicComposer,
  TrellisFocusRef,
  useMessageRenderer,
  useTopicEditor,
} from './cinnyMessages';
import { group, Topic } from './topics';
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

/* A message written in a topic is a thread reply to the topic's first message. If that
   message is itself in a thread (whose start is not loaded), that thread is used. */
function threadIdOf(topic: Topic<TrellisMessage>): string {
  const first = topic.msgs[0];
  return first.rel.rel_type === 'm.thread' && first.rel.event_id ? first.rel.event_id : first.id;
}

type OpenTopicProps = {
  timeline: TrellisTimeline;
  topic: Topic<TrellisMessage>;
  threadId: string;
  /** Show the topic's composer. */
  composing: boolean;
  highlightId?: string;
  showWhy: boolean;
  focusRef: TrellisFocusRef;
  onOpenEvent: (eventId: string) => void;
};

/* The messages of the open topic and its composer. Mounted once per thread id, so each
   topic has its own editor and its own draft. */
function OpenTopic({
  timeline,
  topic,
  threadId,
  composing,
  highlightId,
  showWhy,
  focusRef,
  onOpenEvent,
}: OpenTopicProps) {
  const editor = useTopicEditor();
  const containerRef = useRef<HTMLDivElement>(null);
  const renderer = useMessageRenderer(timeline, editor, threadId, onOpenEvent);

  return (
    <div ref={containerRef} className={css.TopicMessages}>
      {topic.msgs.map((m, i) => {
        const prev = topic.msgs[i - 1];
        const newDay = !prev || !sameDay(prev.ts, m.ts);
        const collapse =
          !!prev && !newDay && prev.sender === m.sender && m.ts - prev.ts < COLLAPSE_WITHIN;
        return (
          <Fragment key={m.id}>
            {newDay && renderer.dayDivider(m.ts)}
            {renderer.message(m.event, collapse, m.id === highlightId)}
            {showWhy && (
              <Text className={css.Why} size="T200">
                {m.why}
              </Text>
            )}
          </Fragment>
        );
      })}
      {composing && (
        <div className={css.TopicComposer}>
          <TopicComposer
            editor={editor}
            threadId={threadId}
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
  const [starts, addStarts] = useTopicStarts();
  const msgs = useMemo(
    () =>
      loaded.some((m) => starts.has(m.id))
        ? loaded.map((m) => (starts.has(m.id) ? { ...m, start: true } : m))
        : loaded,
    [loaded, starts]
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
                    key={threadIdOf(topic)}
                    timeline={timeline}
                    topic={topic}
                    threadId={threadIdOf(topic)}
                    composing={!composingNew}
                    highlightId={highlightId}
                    showWhy={prefs.topics.why}
                    focusRef={focusRef}
                    onOpenEvent={handleOpenEvent}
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
