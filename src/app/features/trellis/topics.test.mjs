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
import { DEFAULTS, autoT, dur, group, titleOf } from './topics.ts';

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
