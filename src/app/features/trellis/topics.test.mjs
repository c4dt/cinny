/*
Trellis: tests for topic grouping.
SPDX-License-Identifier: AGPL-3.0-only

Run with:  node --test src/app/features/trellis/
Needs Node 24 (it loads topics.ts directly) and no test framework.

The conversations are the sample data of the Trellis prototype (sampleMsgs() in
overview/matrix-overview.html). The expected topics were produced by the prototype's
lib/topics.js, so these tests pin the port to the prototype's behaviour.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULTS,
  autoT,
  dur,
  group,
  hasThread,
  isOutside,
  joinFor,
  latestThread,
  outsideReason,
  removable,
  replyThread,
  titleOf,
  topicThread,
} from './topics.ts';

const MIN = 6e4;
const H = 36e5;
const DAY = 864e5;
const T0 = Date.UTC(2026, 10, 30, 9, 0);
const at = (d, h, m) => T0 + d * DAY + (h - 9) * H + m * MIN;

function conversation(rows) {
  return rows.map(([ts, who, body, rel, mentions], i) => ({
    id: `$s${i + 1}`,
    ts,
    sender: `@${who.toLowerCase()}:example.org`,
    body,
    rel: rel || {},
    mentions: mentions || [],
  }));
}
const reply = (id) => ({ 'm.in_reply_to': { event_id: id } });
const thread = (id) => ({ rel_type: 'm.thread', event_id: id, 'm.in_reply_to': { event_id: id } });

export const club = conversation([
  [
    at(0, 9, 2),
    'Tom',
    'Anyone up for the Ticino weekend at the end of the month? Thinking Ponte Brolla',
  ],
  [at(0, 9, 5), 'Lea', "I'm in! I can bring the 70m rope"],
  [
    at(0, 9, 6),
    'Marco',
    'Does someone have a spare harness I could borrow for the course on Tuesday?',
  ],
  [at(0, 9, 8), 'Tom', 'great, Lea let us sort out cars later', null, ['@lea:example.org']],
  [at(0, 9, 10), 'Anna', 'I have one, size M', reply('$s3')],
  [at(0, 9, 11), 'Marco', 'M is perfect, thanks!'],
  [
    at(0, 9, 30),
    'Lea',
    'Weather looks good for that weekend btw: https://www.meteoswiss.admin.ch/local-forecasts/locarno.html',
  ],
  [at(0, 18, 40), 'Jonas', 'The gym is closed on Monday, they are setting new routes'],
  [at(0, 18, 45), 'Anna', 'oh no, I wanted to train on Monday'],
  [at(0, 18, 47), 'Jonas', 'they reopen Tuesday morning'],
  [at(1, 8, 15), 'Tom', 'Car sharing for Ticino: I have 3 free seats from Zurich HB'],
  [at(1, 8, 20), 'Lea', 'Take me please', thread('$s11')],
  [at(1, 9, 2), 'Marco', 'me too, if there is space', thread('$s11')],
  [at(1, 12, 0), 'Priya', 'Is the bouldering session tonight still happening?'],
  [at(1, 12, 20), 'Jonas', 'yes, 19:00'],
  [at(1, 12, 21), 'Lea', 'Count me in'],
  [
    at(3, 20, 0),
    'Marco',
    'Anna the harness was great, I will return it on Thursday',
    reply('$s5'),
    ['@anna:example.org'],
  ],
  [at(4, 10, 0), 'Anna', "Who's coming to the AGM next week? We need a quorum"],
  [at(4, 10, 4), 'Tom', "I'll be there"],
  [at(4, 10, 6), 'Priya', 'me too'],
  [
    at(4, 16, 30),
    'Lea',
    'Ticino update: the hut is **booked** for 6 people, see https://example.org/hut',
  ],
]);

export const dm = conversation([
  [at(0, 7, 50), 'Anna', 'Morning! Did you see the flat viewing got moved to Thursday?'],
  [at(0, 8, 3), 'Me', 'yes, 17:30 works for me'],
  [at(0, 8, 4), 'Anna', 'great'],
  [at(2, 21, 10), 'Anna', 'Can you send me the slides from the seminar?'],
  [at(2, 21, 40), 'Me', 'sent!'],
  [at(3, 8, 0), 'Me', 'About the flat: the landlord wants a deposit of three months', reply('$s1')],
  [at(3, 8, 12), 'Anna', 'that is a lot, let us ask about a guarantee instead'],
  [at(3, 8, 14), 'Anna', 'flat-plan.png'],
]);

/* display names as in the prototype: the local part, capitalised */
export const names = Object.fromEntries(
  [...club, ...dm].map((m) => [
    m.sender,
    m.sender[1].toUpperCase() + m.sender.slice(2).split(':')[0],
  ])
);

/* topics as lists of message numbers (1 = first message) */
export const shape = (g) => g.topics.map((t) => t.msgs.map((m) => Number(m.id.slice(2))));

test('club sample: 21 messages in 7 topics, as in the prototype', () => {
  const g = group(club, DEFAULTS, names);
  assert.equal(g.topics.length, 7);
  assert.equal(
    g.topics.reduce((n, t) => n + t.msgs.length, 0),
    21
  );
  assert.deepEqual(shape(g), [
    [1, 2, 3, 4, 5, 6, 7, 17],
    [8, 9, 10],
    [11, 12, 13],
    [14],
    [15, 16],
    [18, 19, 20],
    [21],
  ]);
  assert.equal(g.Tused, 5 * MIN);
});

test('club sample: each message says why it is in its topic', () => {
  const g = group(club, DEFAULTS, names);
  const byId = new Map(g.topics.flatMap((t) => t.msgs).map((m) => [m.id, m]));
  assert.equal(byId.get('$s1').why, 'first loaded message');
  assert.equal(byId.get('$s5').kind, 'reply');
  assert.equal(byId.get('$s12').kind, 'thread');
  /* a thread root starts a topic even though the previous message is recent enough */
  assert.equal(byId.get('$s11').kind, 'start');
  /* Tom names Lea, who is in the Ticino topic */
  assert.deepEqual([...byId.get('$s4').named], ['@lea:example.org']);
  assert.match(byId.get('$s4').why, /mention/);
});

test('DM sample: a reply days later goes back to its topic', () => {
  const g = group(dm, DEFAULTS, names);
  assert.deepEqual(shape(g), [[1, 6, 7, 8], [2, 3], [4], [5]]);
});

test('a longer pause merges topics', () => {
  const g = group(club, { ...DEFAULTS, T: 120 }, names);
  assert.ok(g.topics.length < 7);
});

test('a message posted as a new topic is not glued to the previous one', () => {
  const msgs = club.slice(0, 3).map((m, i) => (i === 1 ? { ...m, start: true } : m));
  const g = group(msgs, DEFAULTS, names);
  assert.equal(g.topics[1].msgs[0].id, '$s2');
  assert.equal(g.topics[1].msgs[0].why, 'posted as a new topic');
});

test('a reply to a message older than rD days starts a new topic', () => {
  const g = group(club, { ...DEFAULTS, rD: 1 }, names);
  const m17 = g.topics.flatMap((t) => t.msgs).find((m) => m.id === '$s17');
  assert.equal(m17.kind, 'start');
  assert.equal(m17.why, 'reply to a 3 days old message');
});

test('a thread whose root is not loaded becomes one topic', () => {
  const g = group(club.slice(11, 13), DEFAULTS, names);
  assert.deepEqual(shape(g), [[12, 13]]);
  assert.equal(g.topics[0].msgs[0].why, 'thread, start not loaded');
});

test('group() does not modify its input', () => {
  const before = JSON.stringify(club);
  group(club, DEFAULTS, names);
  assert.equal(JSON.stringify(club), before);
});

test('titleOf: cleans markdown, skips short openers, cuts at a word', () => {
  assert.equal(
    titleOf({ msgs: [{ body: '> quoted\n**Hut** is `booked` now, bring bags' }] }),
    'Hut is booked now, bring bags'
  );
  assert.equal(
    titleOf({ msgs: [{ body: 'hi' }, { body: 'shall we meet at the station tomorrow' }] }),
    'shall we meet at the station tomorrow'
  );
  assert.equal(titleOf({ msgs: [{ body: '' }] }), '(no text)');
  const long = titleOf({ msgs: [{ body: club[6].body }] });
  assert.ok(long.length <= 61 && long.endsWith('…'));
});

test('autoT and dur', () => {
  assert.equal(autoT([]), 30 * MIN);
  assert.equal(autoT(club), 15 * MIN);
  assert.equal(dur(9 * MIN), '9 min');
  assert.equal(dur(5 * H), '5 h');
  assert.equal(dur(4 * DAY), '4 days');
});

/* ---- a topic and its Matrix thread ---- */

/* Tom starts, Lea answers in the thread, Marco's loose message is glued on because it
   names Lea, Anna answers Marco with a plain reply, Jonas threads on Marco's message */
const mixed = conversation([
  [at(0, 9, 0), 'Tom', 'Shall we order the new ropes this week or wait for the sale?'],
  [at(0, 9, 1), 'Lea', 'this week please', thread('$s1')],
  [at(0, 9, 2), 'Marco', 'Lea, who has the key to the storage room?'],
  [at(0, 9, 3), 'Anna', 'I do', reply('$s3')],
  [at(0, 9, 4), 'Jonas', 'me too, got a copy', thread('$s3')],
  [at(0, 9, 5), 'Tom', 'ok, ordering today', thread('$s1')],
]);
const mixedTopic = (msgs = mixed) => {
  const g = group(msgs, DEFAULTS, names);
  return { g, topic: g.topics[0], byId: new Map(g.topics[0].msgs.map((m) => [m.id, m])) };
};

test('messages outside the thread of their topic are told apart', () => {
  const { g, topic, byId } = mixedTopic();
  assert.deepEqual(shape(g), [[1, 2, 3, 4, 5, 6]]);
  const tid = topicThread(topic);
  assert.equal(tid, '$s1');
  assert.deepEqual(
    topic.msgs.map((m) => isOutside(m, tid)),
    [false, false, true, true, true, false]
  );
  assert.ok(hasThread(topic, tid));
  /* a run of loose messages has no thread yet */
  const chat = group(club.slice(7, 10), DEFAULTS, names).topics[0];
  assert.equal(chat.msgs.length, 3);
  assert.equal(hasThread(chat, topicThread(chat)), false);
  assert.equal(outsideReason(byId.get('$s3')), 'guess');
  assert.equal(outsideReason(byId.get('$s4')), 'reply');
  assert.equal(outsideReason(byId.get('$s5')), 'thread');
});

test('an answer goes to the thread of the answered message, or starts one on it', () => {
  const { byId } = mixedTopic();
  const to = (id) => replyThread(byId.get(id));
  assert.equal(to('$s1'), '$s1');
  assert.equal(to('$s2'), '$s1');
  /* Marco's message has a thread of its own */
  assert.equal(to('$s3'), '$s3');
  assert.equal(to('$s5'), '$s3');
  /* a plain reply is in no thread: the answer starts one on it */
  assert.equal(to('$s4'), '$s4');
});

test('a loose message that gets a thread becomes a topic of its own', () => {
  const glued = mixed
    .slice(0, 2)
    .concat([{ ...mixed[2], body: 'who has the key to the storage room?' }]);
  assert.deepEqual(shape(group(glued, DEFAULTS, names)), [[1, 2, 3]]);
  const answered = glued.concat([{ ...mixed[4] }]);
  assert.deepEqual(shape(group(answered, DEFAULTS, names)), [
    [1, 2],
    [3, 5],
  ]);
});

test('what "Remove from topic" marks as a start', () => {
  const { topic, byId } = mixedTopic();
  const id = (m) => removable(byId.get(m), topic, '$s1');
  assert.equal(id('$s1'), undefined);
  assert.equal(id('$s2'), undefined);
  assert.equal(id('$s3'), '$s3');
  assert.equal(id('$s4'), '$s4');
  /* a thread reply leaves with the first message of its thread */
  assert.equal(id('$s5'), '$s3');
  /* ... which has to be in the topic */
  const loose = { ...byId.get('$s5'), rel: thread('$elsewhere') };
  assert.equal(removable(loose, topic, '$s1'), undefined);
});

test('a removed message starts a topic and takes its replies and its thread along', () => {
  const marked = (ids) => mixed.map((m) => (ids.includes(m.id) ? { ...m, start: true } : m));
  assert.deepEqual(shape(group(marked(['$s3']), DEFAULTS, names)), [
    [1, 2, 6],
    [3, 4, 5],
  ]);
  /* start beats a plain reply */
  assert.deepEqual(shape(group(marked(['$s4']), DEFAULTS, names)), [[1, 2, 3, 5, 6], [4]]);
  /* but not a thread relation */
  assert.deepEqual(shape(group(marked(['$s5']), DEFAULTS, names)), [[1, 2, 3, 4, 5, 6]]);
});

test('a thread whose start is not loaded: its messages are inside', () => {
  const g = group(club.slice(11, 13), DEFAULTS, names);
  const tid = topicThread(g.topics[0]);
  assert.equal(tid, '$s11');
  assert.ok(g.topics[0].msgs.every((m) => !isOutside(m, tid)));
});

test('writing goes to the latest message; a join keeps the topic in one piece', () => {
  const glued = mixed
    .slice(0, 2)
    .concat([{ ...mixed[2], body: 'who has the key to the storage room?' }]);
  const topic = group(glued, DEFAULTS, names).topics[0];
  assert.equal(topicThread(topic), '$s1');
  /* the latest message is loose: an answer starts a thread on it */
  assert.equal(latestThread(topic), '$s3');
  assert.deepEqual(joinFor(topic, '$s3', '$s1'), { id: '$s3', anchor: '$s2' });
  assert.equal(joinFor(topic, '$s1', '$s1'), undefined);
  assert.equal(joinFor(topic, '$elsewhere', '$s1'), undefined);

  /* the answer in that thread would split the topic; with the join it does not */
  const answer = { ...mixed[4] };
  const joined = glued.map((m) => (m.id === '$s3' ? { ...m, join: '$s2' } : m)).concat([answer]);
  const g = group(joined, DEFAULTS, names);
  assert.deepEqual(shape(g), [[1, 2, 3, 5]]);
  const m3 = g.topics[0].msgs[2];
  assert.equal(m3.kind, 'join');
  assert.equal(outsideReason(m3), 'join');
  assert.equal(joinFor(g.topics[0], '$s3', '$s1'), undefined);
  /* the conversation goes on in that thread, until someone writes in the topic's */
  assert.equal(latestThread(g.topics[0]), '$s3');
  const back = group(joined.concat([{ ...mixed[5] }]), DEFAULTS, names).topics[0];
  assert.equal(latestThread(back), '$s1');
  /* "Remove from topic" still wins */
  const removed = joined.map((m) => (m.id === '$s3' ? { ...m, start: true } : m));
  assert.deepEqual(shape(group(removed, DEFAULTS, names)), [
    [1, 2],
    [3, 5],
  ]);
  /* a join to a message that is not loaded is ignored */
  const lost = glued.map((m) => (m.id === '$s3' ? { ...m, join: '$gone' } : m)).concat([answer]);
  assert.deepEqual(shape(group(lost, DEFAULTS, names)), [
    [1, 2],
    [3, 5],
  ]);
});
