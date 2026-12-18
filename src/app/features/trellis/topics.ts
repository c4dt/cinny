/*
Trellis: topic grouping.
SPDX-License-Identifier: AGPL-3.0-only

Port of lib/topics.js from the Trellis prototype. Pure functions: no DOM, no React and no
imports, so this file also runs under plain `node --test` (see topics.test.mjs).

Each message goes to a topic by the first rule that applies:
  1. it is a thread reply         -> the topic of the thread root
  2. the caller marked it `start` -> a new topic
     the caller gave it a `join`  -> the topic of that message
  3. it is a reply                -> the topic of the replied-to message, unless that is
                                     older than rD days
  4. otherwise                    -> the recent topic with the best time + people score,
                                     or a new topic if no score reaches `th`

A topic can so hold messages that are not in its Matrix thread (rules 3 and 4, and whole
other threads whose first message joined by rule 3 or 4). isOutside(), replyThread() and
removable() at the end of this file tell them apart.
*/

const MIN = 6e4;
const H = 36e5;
const DAY = 864e5;

export type TopicParams = {
  /** Pause in minutes after which timing counts half. 0 = auto, see autoT(). */
  T: number;
  /** Score added when the sender already wrote in the topic. */
  wP: number;
  /** Score added when the message names someone in the topic, or was just addressed. */
  wM: number;
  /** A loose message joins the best topic if its score reaches this. */
  th: number;
  /** A reply to a message older than this many days starts a new topic. */
  rD: number;
  /** Naming the topic's last speaker links back this many hours. */
  mW: number;
  /** A message that others threaded on does not join an earlier topic by timing alone. */
  rootNew: boolean;
};

/* fitted on six hand-sorted real rooms (Dec 2026): plain timing joins within ~9 min, same
   person ~20 min, answering the last speaker by name 8 h */
export const DEFAULTS: TopicParams = {
  T: 5,
  wP: 0.25,
  wM: 0.4,
  th: 0.3,
  rD: 7,
  mW: 8,
  rootNew: true,
};

/** The event's `m.relates_to`, or `{}`. */
export type TopicRelation = {
  rel_type?: string;
  event_id?: string;
  'm.in_reply_to'?: { event_id?: string };
};

export type TopicMessage = {
  id: string;
  ts: number;
  sender: string;
  /** Plain text body. Grouping and titles never look at formatted bodies. */
  body: string;
  rel: TopicRelation;
  /** User ids from `m.mentions`. */
  mentions: string[];
  /** Set by the caller when the user posted this message as a new topic, or removed it
      from the topic it was sorted into. */
  start?: boolean;
  /** Set by the caller to keep this message in the topic of the message with this id:
      the user answered it from there, in a thread on it (see joinFor()). */
  join?: string;
};

export type MessageKind = 'start' | 'thread' | 'join' | 'reply' | 'guess';

export type GroupedMessage<M extends TopicMessage = TopicMessage> = M & {
  kind: MessageKind;
  /** Why the message is in its topic, for display. */
  why: string;
  /** The other senders this message addresses. */
  named: Set<string>;
  /* Topic and GroupedMessage refer to each other, so one has to come first */
  // eslint-disable-next-line no-use-before-define
  topic: Topic<M>;
};

export type Topic<M extends TopicMessage = TopicMessage> = {
  /** Id of the topic's first message. */
  id: string;
  msgs: GroupedMessage<M>[];
  people: Set<string>;
  /** Timestamp of the latest message. */
  last: number;
  lastMsg: GroupedMessage<M>;
  kinds: Partial<Record<MessageKind, number>>;
  title: string;
  /** Hue, 0 to 359, for the topic's colour stripe. */
  h: number;
};

export type Grouping<M extends TopicMessage = TopicMessage> = {
  /** In order of their first message. */
  topics: Topic<M>[];
  /** The pause actually used, in ms (differs from P.T when that is 0). */
  Tused: number;
};

export const dur = (ms: number): string => {
  if (ms < H) return `${Math.round(ms / MIN)} min`;
  if (ms < 2 * DAY) return `${Math.round(ms / H)} h`;
  return `${Math.round(ms / DAY)} days`;
};

/** T = 0 means auto: 3 x the median gap between loose messages, clamped to 5-120 min. */
export function autoT(msgs: readonly TopicMessage[]): number {
  const loose = msgs.filter((m) => !m.rel.rel_type && !m.rel['m.in_reply_to']);
  const gaps: number[] = [];
  for (let i = 1; i < loose.length; i += 1) gaps.push(loose[i].ts - loose[i - 1].ts);
  if (!gaps.length) return 30 * MIN;
  gaps.sort((a, b) => a - b);
  return Math.min(120 * MIN, Math.max(5 * MIN, 3 * gaps[Math.floor(gaps.length / 2)]));
}

const cleanBody = (s: string): string =>
  s
    .split('\n')
    .filter((l) => !l.startsWith('>'))
    .join(' ')
    .replace(/[*_`~#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const wordCount = (s: string): number => s.split(' ').filter(Boolean).length;

/** First message, cleaned; if that has under 5 words, the first message with 5 or more. */
export function titleOf(topic: { msgs: readonly { body?: string }[] }): string {
  let s = cleanBody(topic.msgs[0]?.body || '');
  if (wordCount(s) < 5) {
    const alt = topic.msgs.find((m) => wordCount(cleanBody(m.body || '')) >= 5);
    if (alt) s = cleanBody(alt.body || '');
  }
  if (!s) return '(no text)';
  if (s.length <= 60) return s;
  const cut = s.slice(0, 60);
  const space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > 30 ? space : 60)}…`;
}

/* Does message m address user u? Either a structured mention, or a word (3+ characters) of
   the display name as a whole word, so that first names match. */
function addresser(names: Record<string, string>) {
  const cache = new Map<string, RegExp | null>();
  return (m: TopicMessage, u: string): boolean => {
    if (m.mentions.includes(u)) return true;
    const n = names[u];
    if (!n || !m.body) return false;
    let rx = cache.get(u);
    if (rx === undefined) {
      const tokens = n
        .split(/[^\p{L}\p{N}§]+/u)
        .filter((w) => w.length >= 3)
        .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      rx = tokens.length
        ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${tokens.join('|')})(?![\\p{L}\\p{N}])`, 'iu')
        : null;
      cache.set(u, rx);
    }
    return !!rx && rx.test(m.body);
  };
}

type Placement<M extends TopicMessage> = {
  /** The topic to join, or undefined to start a new one. */
  topic?: Topic<M>;
  kind: MessageKind;
  why: string;
};

/**
 * Sorts messages into topics.
 *
 * @param msgs messages in time order. Not modified; the result holds copies.
 * @param P parameters, see DEFAULTS.
 * @param names display name per user id, used to spot "Hi Anna" style addressing.
 */
export function group<M extends TopicMessage>(
  msgs: readonly M[],
  P: TopicParams,
  names: Record<string, string> = {}
): Grouping<M> {
  const T = P.T ? P.T * MIN : autoT(msgs);
  const addr = addresser(names);
  const senders = [...new Set(msgs.map((m) => m.sender))];
  const tsOf = new Map(msgs.map((m) => [m.id, m.ts]));
  const threadRoots = new Set(
    msgs.filter((m) => m.rel.rel_type === 'm.thread').map((m) => m.rel.event_id)
  );

  const topics: Topic<M>[] = [];
  /* message id (or id of a thread root that is not loaded) -> its topic */
  const topicOf = new Map<string, Topic<M>>();
  let lastTs: number | null = null;

  /* rule 4: score every recent topic for a message with no explicit link */
  const guess = (m: M, named: Set<string>): Placement<M> => {
    const best = {
      topic: undefined as Topic<M> | undefined,
      score: -1,
      time: 0,
      person: 0,
      mention: 0,
    };
    /* someone threaded on this message: timing alone does not attach it to an earlier topic */
    const root = P.rootNew && threadRoots.has(m.id);

    topics.forEach((x) => {
      const gap = m.ts - x.last;
      /* timing, "same person" and "was just addressed" only count within 10 T; naming
         someone reaches back mW hours */
      const near = gap <= 10 * T;
      if (!near && gap > P.mW * H) return;
      /* beyond the timing window, or for a message that starts a thread, only addressing
         the person who spoke last in the topic links */
      const strict = !near || root;
      const namesSomeone = strict
        ? named.has(x.lastMsg.sender)
        : [...named].some((u) => x.people.has(u));
      const wasAddressed = near && x.lastMsg.named.has(m.sender);
      const mention = namesSomeone || wasAddressed ? P.wM : 0;
      if (strict && !mention) return;

      const time = near && !root ? 0.5 ** (gap / T) : 0;
      const person = near && !root && x.people.has(m.sender) ? P.wP : 0;
      const score = time + person + mention;
      /* ties go to the most recent topic */
      if (score > best.score || (score === best.score && best.topic && x.last > best.topic.last)) {
        Object.assign(best, { topic: x, score, time, person, mention });
      }
    });

    if (best.topic && best.score >= P.th) {
      const parts = [
        `time ${best.time.toFixed(2)}`,
        best.person ? 'same person' : '',
        best.mention ? 'mention' : '',
      ].filter(Boolean);
      return {
        topic: best.topic,
        kind: 'guess',
        why: `fit ${best.score.toFixed(2)}: ${parts.join(' + ')}`,
      };
    }
    if (best.topic) return { kind: 'start', why: `best fit ${best.score.toFixed(2)} < ${P.th}` };
    if (lastTs === null) return { kind: 'start', why: 'first loaded message' };
    if (root) return { kind: 'start', why: 'starts a thread' };
    return { kind: 'start', why: `pause ${dur(m.ts - lastTs)}` };
  };

  const place = (m: M, named: Set<string>): Placement<M> => {
    const { rel } = m;
    const replyTo = rel['m.in_reply_to']?.event_id;

    if (rel.rel_type === 'm.thread' && rel.event_id) {
      const topic = topicOf.get(rel.event_id);
      if (topic) return { topic, kind: 'thread', why: 'thread' };
      return { kind: 'start', why: 'thread, start not loaded' };
    }
    if (m.start) return { kind: 'start', why: 'posted as a new topic' };
    if (m.join) {
      const topic = topicOf.get(m.join);
      if (topic) return { topic, kind: 'join', why: 'kept in the topic it was answered in' };
    }
    if (replyTo) {
      const topic = topicOf.get(replyTo);
      const repliedTs = tsOf.get(replyTo);
      if (!topic) return { kind: 'start', why: 'reply to a message not loaded' };
      if (repliedTs === undefined || m.ts - repliedTs <= P.rD * DAY) {
        return { topic, kind: 'reply', why: 'reply' };
      }
      return { kind: 'start', why: `reply to a ${dur(m.ts - repliedTs)} old message` };
    }
    return guess(m, named);
  };

  msgs.forEach((m) => {
    const named = new Set(senders.filter((u) => u !== m.sender && addr(m, u)));
    const placed = place(m, named);
    /* `topic` is filled in just below; the two objects point at each other */
    const g = { ...m, kind: placed.kind, why: placed.why, named } as GroupedMessage<M>;

    let { topic } = placed;
    if (!topic) {
      topic = {
        id: m.id,
        msgs: [],
        people: new Set(),
        last: m.ts,
        lastMsg: g,
        kinds: {},
        title: '',
        h: 0,
      };
      topics.push(topic);
      /* a thread whose root is not loaded: later replies in it find this topic */
      if (m.rel.rel_type === 'm.thread' && m.rel.event_id) topicOf.set(m.rel.event_id, topic);
    }
    g.topic = topic;
    topic.msgs.push(g);
    topic.people.add(m.sender);
    topic.last = m.ts;
    topic.lastMsg = g;
    topic.kinds[g.kind] = (topic.kinds[g.kind] || 0) + 1;
    topicOf.set(m.id, topic);
    lastTs = m.ts;
  });

  for (let i = 0; i < topics.length; i += 1) {
    const t = topics[i];
    t.title = titleOf(t);
    t.h = Math.round(i * 137.5) % 360;
  }
  return { topics, Tused: T };
}

/* ---- a topic and its Matrix thread ---- */

const threadOf = (m: TopicMessage): string | undefined =>
  m.rel.rel_type === 'm.thread' ? m.rel.event_id : undefined;

/**
 * The thread that a message written in the topic goes to: the topic's first message, or
 * the thread that message is in (when the thread's start is not loaded).
 */
export function topicThread(topic: { msgs: readonly TopicMessage[] }): string {
  const first = topic.msgs[0];
  return threadOf(first) || first.id;
}

/**
 * Is the message in the topic without being in the topic's Matrix thread? True for
 * everything but the thread's first message and its thread replies. Other clients do not
 * show such a message with the thread.
 */
export function isOutside(m: TopicMessage, threadId: string): boolean {
  return m.id !== threadId && threadOf(m) !== threadId;
}

/**
 * Did anyone answer in the topic's thread? If not, the topic is a run of loose messages
 * and there is no thread yet that a message could be outside of.
 */
export function hasThread(topic: { msgs: readonly TopicMessage[] }, threadId: string): boolean {
  return topic.msgs.some((m) => threadOf(m) === threadId);
}

export type OutsideReason = 'guess' | 'reply' | 'thread' | 'join';

/** How a message outside the topic's thread got into the topic. */
export function outsideReason(m: GroupedMessage): OutsideReason {
  if (threadOf(m)) return 'thread';
  if (m.kind === 'join') return 'join';
  return m.kind === 'reply' ? 'reply' : 'guess';
}

/**
 * The thread an answer to message m goes to: the thread m is in, else a thread on m
 * itself. For a message outside the topic's thread, the answer so stays with the message
 * it answers in every client, instead of landing in a thread that does not hold it.
 */
export function replyThread(m: TopicMessage): string {
  return threadOf(m) || m.id;
}

/**
 * Where a message written in the topic goes unless the user says otherwise: to the
 * topic's latest message, i.e. into its thread or a new thread on it. The same as
 * topicThread() while the latest message is in the topic's thread.
 */
export function latestThread(topic: { lastMsg: TopicMessage }): string {
  return replyThread(topic.lastMsg);
}

/**
 * Writing into a thread on a loose message of the topic would split the topic: with
 * `rootNew`, a message others threaded on no longer joins by timing. The topic stays one
 * if that message gets `join` = the id of the message before it. Returns both ids, or
 * undefined if nothing is needed: the thread is the topic's, its first message is not in
 * this topic, or it has a `join` already.
 */
export function joinFor(
  topic: { msgs: readonly TopicMessage[] },
  thread: string,
  threadId: string
): { id: string; anchor: string } | undefined {
  if (thread === threadId) return undefined;
  const i = topic.msgs.findIndex((m) => m.id === thread);
  if (i < 1 || topic.msgs[i].join) return undefined;
  return { id: thread, anchor: topic.msgs[i - 1].id };
}

/**
 * The message to mark `start` so that m leaves the topic: m itself, or the first message
 * of m's thread, since a thread stays together. undefined if m cannot leave: it is in
 * the topic's thread, or in another thread whose first message is not in this topic.
 */
export function removable(
  m: TopicMessage,
  topic: { msgs: readonly TopicMessage[] },
  threadId: string
): string | undefined {
  if (!isOutside(m, threadId)) return undefined;
  const own = threadOf(m);
  if (!own) return m.id;
  return topic.msgs.some((x) => x.id === own) ? own : undefined;
}
