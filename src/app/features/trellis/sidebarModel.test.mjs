/*
Trellis: tests for the overview sidebar's model.
SPDX-License-Identifier: AGPL-3.0-only

Run with:  node --test "src/app/features/trellis/*.test.mjs"   (Node 24, no test framework)
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DM_SECTION,
  OTHER_SECTION,
  buildModel,
  decay,
  firstUnread,
  moveSpace,
  pick,
  recordVisit,
  sectionBudget,
  sectionPath,
  sectionRooms,
  setExtraSpace,
  filedRooms,
  togglePin,
  unreadSum,
} from './sidebarModel.ts';

const DAY = 864e5;
const NOW = Date.UTC(2026, 11, 10, 12, 0);
const BUDGET = { top: 8, min: 2, fall: 80, dm: 4 };

const room = (id, name, more = {}) => ({
  id,
  name,
  space: false,
  children: [],
  dm: false,
  ts: 0,
  unread: 0,
  highlight: 0,
  dot: false,
  ...more,
});
const space = (id, name, children) => room(id, name, { space: true, children });
const mapOf = (...rooms) => new Map(rooms.map((r) => [r.id, r]));
const ids = (list) => list.map((r) => r.id);
const prefs = (more = {}) => ({ order: [], extra: {}, budget: BUDGET, ...more });

test('sections: spaces in the user order, sub-spaces nested, loose rooms and DMs apart', () => {
  const rooms = mapOf(
    space('!lab', 'Lab', ['!general', '!reading', '!anna']),
    space('!reading', 'Reading group', ['!paper']),
    space('!family', 'Family', ['!photos']),
    room('!general', 'general'),
    room('!paper', 'weekly paper'),
    room('!photos', 'photos'),
    room('!anna', 'Anna', { dm: true }),
    room('!bob', 'Bob', { dm: true }),
    room('!hq', 'Matrix HQ')
  );
  const m = buildModel(rooms, prefs({ order: ['!family', '!lab'] }));

  assert.deepEqual(ids(m.sections), ['!family', '!lab']);
  const lab = m.sections[1];
  assert.deepEqual(ids(lab.rooms), ['!general']);
  assert.deepEqual(ids(lab.dms), ['!anna']);
  assert.deepEqual(ids(lab.subs), ['!reading']);
  assert.equal(lab.subs[0].depth, 1);
  assert.deepEqual(ids(lab.subs[0].rooms), ['!paper']);

  assert.equal(m.dmSection.id, DM_SECTION);
  assert.deepEqual(ids(m.dmSection.dms), ['!bob']);
  assert.equal(m.otherSection.id, OTHER_SECTION);
  assert.deepEqual(ids(m.otherSection.rooms), ['!hq']);
  assert.deepEqual(ids(sectionRooms(lab)).sort(), ['!anna', '!general', '!paper']);
});

test('spaces not in the order come last, by name', () => {
  const rooms = mapOf(space('!b', 'Beta', []), space('!a', 'Alpha', []), space('!c', 'Gamma', []));
  assert.deepEqual(ids(buildModel(rooms, prefs({ order: ['!c'] })).sections), ['!c', '!a', '!b']);
});

test('budget: falls by 80 % per space, never below min; sub-spaces get 60 %', () => {
  const rooms = mapOf(
    ...Array.from({ length: 10 }, (_, i) => space(`!s${i}`, `Space ${i}`, i === 0 ? ['!sub'] : [])),
    space('!sub', 'Sub', [])
  );
  const m = buildModel(rooms, prefs({ order: Array.from({ length: 10 }, (_, i) => `!s${i}`) }));
  assert.deepEqual(
    m.sections.map((s) => s.roomBudget),
    [8, 6, 5, 4, 3, 3, 2, 2, 2, 2]
  );
  assert.deepEqual(
    m.sections.map((s) => s.dmBudget),
    [4, 3, 3, 2, 2, 1, 1, 1, 1, 1]
  );
  assert.equal(m.sections[0].subs[0].roomBudget, 5);
  assert.equal(m.sections[0].subs[0].dmBudget, 2);
  assert.equal(m.dmSection.dmBudget, 6);
  assert.equal(m.otherSection.roomBudget, 4);
});

test('"Show in spaces" puts a room or DM into extra spaces and out of the loose sections', () => {
  const rooms = mapOf(
    space('!lab', 'Lab', []),
    space('!family', 'Family', []),
    room('!anna', 'Anna', { dm: true }),
    room('!hq', 'Matrix HQ')
  );
  const extra = {
    '!anna': ['!lab', '!family'],
    '!hq': ['!lab'],
    '!gone': ['!lab'],
    '!bob': ['!nospace'],
  };
  const m = buildModel(rooms, prefs({ extra }));
  const [family, lab] = m.sections;
  assert.deepEqual(ids(lab.dms), ['!anna']);
  assert.deepEqual(ids(lab.rooms), ['!hq']);
  assert.deepEqual(ids(family.dms), ['!anna']);
  assert.deepEqual(m.dmSection.dms, []);
  assert.deepEqual(m.otherSection.rooms, []);
});

test('a space that contains its own ancestor does not loop', () => {
  const rooms = mapOf(
    space('!top', 'Top', ['!a']),
    space('!a', 'A', ['!b']),
    space('!b', 'B', ['!a'])
  );
  const m = buildModel(rooms, prefs());
  assert.deepEqual(ids(m.sections), ['!top']);
  assert.deepEqual(ids(m.sections[0].subs[0].subs), ['!b']);
  assert.deepEqual(m.sections[0].subs[0].subs[0].subs, []);
});

test('spaces that contain each other in a circle are still shown', () => {
  const rooms = mapOf(
    space('!a', 'A', ['!b', '!r']),
    space('!b', 'B', ['!a']),
    space('!free', 'Free', []),
    room('!r', 'room')
  );
  const m = buildModel(rooms, prefs());
  assert.deepEqual(ids(m.sections), ['!free', '!a']);
  assert.deepEqual(ids(m.sections[1].subs), ['!b']);
  assert.deepEqual(ids(m.sections[1].rooms), ['!r']);
});

test('pick: the n most visited, shown alphabetically', () => {
  const list = [
    room('!d', 'delta'),
    room('!a', '#alpha'),
    room('!c', 'Charlie'),
    room('!b', 'bravo'),
  ];
  const rvisits = { '!d': [NOW, NOW - DAY], '!b': [NOW - DAY], '!c': [NOW - 30 * DAY] };
  const p = pick(list, 2, { dm: false, pins: [], rvisits, expanded: false, now: NOW });
  assert.deepEqual(ids(p.shown), ['!b', '!d']);
  assert.deepEqual(ids(p.hidden), ['!c', '!a']);
  assert.equal(p.expanded, false);
});

test('pick: pinned, unread, dot and open rooms are always shown', () => {
  const list = [
    room('!a', 'a', { ts: 5 }),
    room('!b', 'b', { ts: 4 }),
    room('!pinned', 'pinned'),
    room('!unread', 'unread', { unread: 3 }),
    room('!dot', 'dot', { dot: true }),
    room('!open', 'open'),
    room('!quiet', 'quiet'),
  ];
  const o = {
    dm: false,
    pins: ['!pinned'],
    rvisits: {},
    selected: '!open',
    expanded: false,
    now: NOW,
  };
  const p = pick(list, 1, o);
  assert.deepEqual(ids(p.shown), ['!a', '!dot', '!open', '!pinned', '!unread']);
  assert.deepEqual(ids(p.hidden), ['!b', '!quiet']);
  assert.equal(unreadSum(p.hidden), 0);
});

test('pick: DMs are ranked by last activity; expanding shows all', () => {
  const list = [room('!old', 'Zoe', { dm: true, ts: 1 }), room('!new', 'Yan', { dm: true, ts: 9 })];
  const o = { dm: true, pins: [], rvisits: { '!old': [NOW] }, expanded: false, now: NOW };
  assert.deepEqual(ids(pick(list, 1, o).shown), ['!new']);
  const all = pick(list, 1, { ...o, expanded: true });
  assert.deepEqual(ids(all.shown), ['!new', '!old']);
  assert.equal(all.expanded, true);
  /* nothing was hidden, so there is nothing to collapse */
  assert.equal(pick(list, 5, { ...o, expanded: true }).expanded, false);
});

test('decay: a visit counts half after 7 days', () => {
  assert.equal(decay([NOW], NOW), 1);
  assert.equal(decay([NOW - 7 * DAY], NOW), 0.5);
  assert.equal(decay(undefined, NOW), 0);
});

test('moveSpace: up, down, to the top; other spaces keep their place in the order', () => {
  const order = ['!x', '!a', '!b', '!c'];
  const sib = ['!a', '!b', '!c'];
  assert.deepEqual(moveSpace(order, sib, '!c', -1), ['!x', '!a', '!c', '!b']);
  assert.deepEqual(moveSpace(order, sib, '!a', 1), ['!x', '!b', '!a', '!c']);
  assert.deepEqual(moveSpace(order, sib, '!c', 'top'), ['!x', '!c', '!a', '!b']);
  assert.deepEqual(moveSpace(order, sib, '!a', -1), ['!x', '!a', '!b', '!c']);
  assert.deepEqual(moveSpace(order, sib, '!nope', 1), order);
});

test('recordVisit keeps the latest 100, newest first; togglePin; setExtraSpace', () => {
  let visits = {};
  for (let i = 0; i < 120; i += 1) visits = recordVisit(visits, '!r', i);
  assert.equal(visits['!r'].length, 100);
  assert.equal(visits['!r'][0], 119);

  assert.deepEqual(togglePin(['!a'], '!b'), ['!a', '!b']);
  assert.deepEqual(togglePin(['!a', '!b'], '!a'), ['!b']);

  const extra = setExtraSpace({}, '!r', '!s1', true);
  assert.deepEqual(extra, { '!r': ['!s1'] });
  assert.deepEqual(setExtraSpace(extra, '!r', '!s2', true), { '!r': ['!s1', '!s2'] });
  assert.deepEqual(setExtraSpace(extra, '!r', '!s1', false), {});
});

test('sectionBudget: first space gets top and dm, later ones fall off, with floors', () => {
  assert.deepEqual(sectionBudget(BUDGET, 0), { rooms: 8, dms: 4 });
  assert.deepEqual(sectionBudget(BUDGET, 1), { rooms: 6, dms: 3 });
  assert.deepEqual(sectionBudget(BUDGET, 2), { rooms: 5, dms: 3 });
  assert.deepEqual(sectionBudget(BUDGET, 20), { rooms: 2, dms: 1 });
  assert.deepEqual(sectionBudget({ ...BUDGET, dm: 0 }, 0), { rooms: 8, dms: 1 });
});

test('firstUnread: DMs before rooms, alphabetical, then sub-spaces; a dot counts', () => {
  const rooms = mapOf(
    space('!lab', 'Lab', ['!general', '!reading', '!anna', '!zoe']),
    space('!reading', 'Reading group', ['!paper']),
    room('!general', 'general'),
    room('!paper', 'weekly paper', { unread: 3 }),
    room('!anna', 'Anna', { dm: true, dot: true }),
    room('!zoe', 'Zoe', { dm: true })
  );
  const m = buildModel(rooms, prefs({ order: ['!lab'] }));
  /* the DM with a dot wins over the sub-space's room with a count */
  assert.deepEqual(firstUnread(m.sections[0]), { roomId: '!anna', path: ['!lab'] });
  /* no DM: the sub-space's unread room, with the chain of sections down to it */
  const noDm = buildModel(
    mapOf(
      space('!lab', 'Lab', ['!general', '!reading']),
      space('!reading', 'Reading group', ['!paper']),
      room('!general', 'general'),
      room('!paper', 'weekly paper', { unread: 3 })
    ),
    prefs({ order: ['!lab'] })
  );
  assert.deepEqual(firstUnread(noDm.sections[0]), { roomId: '!paper', path: ['!lab', '!reading'] });
  /* nothing unread */
  const quiet = buildModel(
    mapOf(space('!lab', 'Lab', ['!general']), room('!general', 'general')),
    prefs()
  );
  assert.equal(firstUnread(quiet.sections[0]), undefined);
});

test('sectionPath: the chain from a top-level section down to the one with the id', () => {
  const rooms = mapOf(
    space('!lab', 'Lab', ['!general', '!reading']),
    space('!reading', 'Reading group', ['!paper']),
    space('!family', 'Family', []),
    room('!general', 'general'),
    room('!paper', 'weekly paper')
  );
  const m = buildModel(rooms, prefs({ order: ['!family', '!lab'] }));
  assert.deepEqual(
    sectionPath(m.sections, '!family')?.map((s) => s.id),
    ['!family']
  );
  assert.deepEqual(
    sectionPath(m.sections, '!reading')?.map((s) => s.id),
    ['!lab', '!reading']
  );
  assert.equal(sectionPath(m.sections, '!nope'), undefined);
});

test('filedRooms lists the rooms filed under a space that is inside', () => {
  const extra = { '!dm': ['!s1'], '!r': ['!s2', '!s3'], '!x': ['!s4'] };
  assert.deepEqual(
    filedRooms(extra, (s) => s === '!s1' || s === '!s3'),
    ['!dm', '!r']
  );
  assert.deepEqual(
    filedRooms(extra, () => false),
    []
  );
  assert.deepEqual(
    filedRooms({}, () => true),
    []
  );
});
