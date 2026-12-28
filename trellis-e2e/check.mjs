// Trellis: browser check of the topic stack against the local test Synapse.
// SPDX-License-Identifier: AGPL-3.0-only
//
// Needs: the test Synapse running (`devbox run synapse`), Cinny's dev server (`npm start`,
// port 8080, or the address named in APP) and Google Chrome. Run with `devbox run e2e`, which installs playwright-core
// into trellis-e2e/node_modules (its own package.json, so the root one stays as upstream
// has it) and runs this file.
// Seeds a fresh room (or uses the one named in ROOM, which must be freshly seeded), signs in
// as alice, opens the room, writes in a topic and starts a new one. Exits with 1 if the
// topic stack or the messages on the server are not as expected.
// Screenshots go to the folder named in OUT (default: the system's temp folder).
import { tmpdir } from 'node:os';
import { chromium } from 'playwright-core';
import { api, login, seedDm, seedRoom, seedSpace } from './seed.mjs';
const S = process.env.OUT || tmpdir();
const failures = [];
const expect = (ok, what) => {
  console.log((ok ? 'ok   ' : 'FAIL ') + what);
  if (!ok) failures.push(what);
};
const APP = process.env.APP || 'http://127.0.0.1:8080';
const ROOM = process.env.ROOM || (await seedRoom());
console.log('room', ROOM);
const { space: SPACE, sub: SUB, subRoom: SUB_ROOM } = await seedSpace(ROOM);
await seedDm();
const ME = '@alice:localhost';
const PREFS = `/user/${encodeURIComponent(ME)}/account_data/app.matrix-overview.prefs`;
const token = await login('alice');
/* start from default prefs, whatever an earlier run left in the account */
await api(token, 'PUT', PREFS, {});
const exe = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ executablePath: exe, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1300, height: 850 } });
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 400));
});
await p.goto(APP + '/login/' + encodeURIComponent('http://127.0.0.1:8008') + '/');
await p.locator('input[name=usernameInput]').fill('alice');
await p.locator('input[name=passwordInput]').fill('pass1234');
await p.getByRole('button', { name: 'Login' }).click();
await p.waitForTimeout(9000);
await p.screenshot({ path: S + '/after-login.png' });
console.log('url after login', p.url());
expect(new URL(p.url()).pathname === '/trellis/', 'signing in lands on the Trellis overview');

// ---- the overview sidebar ----
await p.goto(APP + '/trellis/');
await p.waitForTimeout(5000);
await p.screenshot({ path: S + '/overview.png' });
const row = (roomId, sectionId) =>
  p.locator(`[data-room-id="${roomId}"][data-section-id="${sectionId}"]`);
const header = (sectionId) => p.locator(`[data-section="${sectionId}"]`);
expect(
  (await header(SPACE).count()) === 1 && (await header(SUB).count()) === 1,
  'the space and its sub-space have a header each'
);
expect((await row(ROOM, SPACE).count()) === 1, 'the room is listed under its space');
expect(
  (await row(SUB_ROOM, SUB).count()) === 1,
  "the sub-space's room is listed under the sub-space"
);
expect(
  (await p.locator(`[data-room-id="${ROOM}"]`).count()) === 1,
  'the room is not also under "Other rooms"'
);
// ---- the space icon bar and the overview ----
await header(SPACE)
  .getByRole('button', { name: /^Options for/ })
  .click();
await p.getByRole('button', { name: 'Move to top' }).click();
await p.waitForTimeout(3000);
const firstSection = await p.locator('[data-space-block]').first().getAttribute('data-space-block');
expect(firstSection === SPACE, '"Move to top" puts the space first in the overview');
const bar = await api(
  token,
  'GET',
  `/user/${encodeURIComponent(ME)}/account_data/in.cinny.spaces`
).catch(() => ({}));
expect(bar.sidebar?.[0] === SPACE, 'and first in the icon bar (in.cinny.spaces)');
const firstIcon = await p
  .locator('[data-id]')
  .evaluateAll((els) => els.map((e) => e.getAttribute('data-id')).find((id) => id.startsWith('!')));
expect(firstIcon === SPACE, 'the icon bar shows it first');
const rail = await p
  .locator(`[data-space-block="${SPACE}"]`)
  .evaluate((e) => getComputedStyle(e).borderLeftWidth);
expect(parseFloat(rail) > 0, 'the space has a colored rail');
const underlay = await p
  .locator(`[data-space-block="${SPACE}"]`)
  .evaluate((e) => getComputedStyle(e).backgroundColor);
expect(/\/ 0\.1\)/.test(underlay), `and a faint underlay in its color (${underlay})`);
expect(
  (await p.locator(`path[data-space-link="${SPACE}"]`).count()) === 1,
  'a line links its icon to its section'
);
/* rings: full color for spaces whose section is in view, faded for the others */
const rings = await p.locator('[data-space-block]').evaluateAll((blocks) =>
  blocks.map((block) => {
    const list = block.parentElement.parentElement.getBoundingClientRect();
    const r = block.getBoundingClientRect();
    const icon = document.querySelector(`[data-id="${block.getAttribute('data-space-block')}"]`);
    return {
      inView: Math.max(r.top, list.top, 0) < Math.min(r.bottom, list.bottom, window.innerHeight),
      shadow: icon ? getComputedStyle(icon).boxShadow : null,
    };
  })
);
const ringed = rings.filter((r) => r.shadow && r.shadow !== 'none');
const isFaded = (r) => /\/ 0\.3\)/.test(r.shadow);
console.log(
  'rings',
  ringed.length,
  'in view',
  ringed.filter((r) => r.inView).length,
  ringed.at(-1)?.shadow
);
expect(
  ringed.some((r) => r.inView) && ringed.filter((r) => r.inView).every((r) => !isFaded(r)),
  'the icons of the spaces in view have a ring in full color'
);
if (ringed.some((r) => !r.inView))
  expect(
    ringed.filter((r) => !r.inView).every(isFaded),
    'the rings of the spaces that are not in view are faded'
  );
else console.log('skip faded rings: every space is in view');
await p.screenshot({ path: S + '/overview-links.png' });

const dm = p.locator('[data-section-id="__dm"]').first();
const DM = await dm.getAttribute('data-room-id');
expect(!!DM, 'a DM that is in no space is under "Direct messages"');

await row(ROOM, SPACE)
  .getByRole('button', { name: /^Options for/ })
  .click();
await p.getByRole('button', { name: /^Pin/ }).click();
await p.waitForTimeout(300);
expect(
  (await row(ROOM, SPACE).locator('[aria-label="pinned"]').count()) === 1,
  'Pin marks the room as pinned'
);

await dm.getByRole('button', { name: /^Options for/ }).click();
/* textContent, not innerText: the header shows the name in capitals */
const spaceName = (await header(SPACE).locator('button').first().textContent())
  .replace('▼', '')
  .trim();
await p.getByRole('menuitemcheckbox', { name: spaceName, exact: true }).click();
await p.keyboard.press('Escape');
await p.waitForTimeout(300);
expect(
  (await row(DM, SPACE).count()) === 1 && (await row(DM, '__dm').count()) === 0,
  '"Show in spaces" files the DM under the space and takes it out of "Direct messages"'
);
await p.screenshot({ path: S + '/overview-filed.png' });

/* The unread badge on the space's icon: its number and color, or undefined without one. */
const iconBadge = (spaceId) =>
  p.evaluate((id) => {
    const icon = document.querySelector(`[data-id="${id}"]`);
    let item = icon?.parentElement;
    /* up to the icon's own sidebar item, not as far as the sub-spaces' icons */
    while (item && !item.querySelector('span') && !item.hasAttribute('data-space-box'))
      item = item.parentElement;
    const number = [...(item?.querySelectorAll('span') ?? [])].find(
      (el) => !icon.contains(el) && /^\d+$/.test(el.textContent.trim())
    );
    if (!number) return undefined;
    let box = number;
    while (box && getComputedStyle(box).backgroundColor === 'rgba(0, 0, 0, 0)')
      box = box.parentElement;
    const [r, g, b] = getComputedStyle(box).backgroundColor.match(/\d+/g).map(Number);
    return { count: Number(number.textContent), green: g > r && g > b };
  }, spaceId);
const badgeBefore = await iconBadge(SPACE);
{
  const bob = await login('bob');
  await api(bob, 'PUT', `/rooms/${encodeURIComponent(DM)}/send/m.room.message/dm${Date.now()}`, {
    msgtype: 'm.text',
    body: 'a private message for the space icon',
  });
  await api(bob, 'POST', '/logout', {});
}
await p.waitForTimeout(3000);
const badgeAfter = await iconBadge(SPACE);
await p.screenshot({ path: S + '/overview-filed-dm-unread.png' });
expect(
  badgeAfter?.count === (badgeBefore?.count ?? 0) + 1 && badgeAfter.green,
  `a new message in a DM filed under a space adds to the badge of the space's icon, in green like a mention (${JSON.stringify(
    badgeBefore
  )} -> ${JSON.stringify(badgeAfter)})`
);

await header(SUB).getByRole('button', { expanded: true }).first().click();
await p.waitForTimeout(300);
expect((await row(SUB_ROOM, SUB).count()) === 0, 'collapsing a sub-space hides its rooms');

await p.waitForTimeout(2500);
const stored = await api(token, 'GET', PREFS);
expect(
  stored.pins?.includes(ROOM) &&
    stored.extra?.[DM]?.includes(SPACE) &&
    stored.collapsed?.includes(SUB),
  'pins, extra spaces and collapsed sections are written to account data'
);

/* What a new sign-in is told about the room: notification counts of the main timeline and
   of each thread. The filter differs on every call, because the server keeps the answer
   to an initial sync for a while. */
let syncs = 0;
const serverUnread = async () => {
  syncs += 1;
  const filter = {
    room: { rooms: [ROOM], timeline: { limit: syncs, unread_thread_notifications: true } },
  };
  const joined = (
    await api(token, 'GET', `/sync?timeout=0&filter=${encodeURIComponent(JSON.stringify(filter))}`)
  ).rooms?.join?.[ROOM];
  const threads = Object.values(joined?.unread_thread_notifications ?? {});
  return {
    main: joined?.unread_notifications?.notification_count ?? 0,
    threads: threads.reduce((sum, t) => sum + (t.notification_count ?? 0), 0),
  };
};
const unreadBefore = await serverUnread();
expect(
  unreadBefore.main > 0 &&
    unreadBefore.threads > 0 &&
    (await row(ROOM, SPACE).getAttribute('data-unread')) === 'true',
  `before it is opened, the room has unread messages, in threads too (${JSON.stringify(
    unreadBefore
  )})`
);

await row(ROOM, SPACE).locator('button').first().click();
await p.waitForTimeout(6000);
const unreadAfter = await serverUnread();
expect(
  unreadAfter.main === 0 && unreadAfter.threads === 0,
  `opening the room marks it as read on the server, threads included (${JSON.stringify(
    unreadAfter
  )})`
);
expect(
  (await row(ROOM, SPACE).getAttribute('data-unread')) === 'false',
  'the overview no longer marks it as unread'
);
expect(
  decodeURIComponent(p.url()).includes('/trellis/' + ROOM),
  'clicking the room opens it beside the overview'
);
expect(
  (await row(ROOM, SPACE).getAttribute('data-selected')) === 'true',
  'the open room is marked in the overview'
);

// ---- the topic stack ----
await p.screenshot({ path: S + '/room-stack.png' });
const topics = await p.locator('section[data-topic-id]').evaluateAll((els) =>
  els.map((e) => ({
    header: e.querySelector('button')?.innerText.replace(/\n/g, ' | '),
    open: e.querySelector('button')?.getAttribute('aria-expanded'),
    msgs: e.querySelectorAll('[data-message-id]').length,
  }))
);
expect(topics.length === 3, `3 topics (got ${topics.length})`);
expect(topics.filter((t) => t.open === 'true').length === 1, 'exactly one topic is open');
expect(
  topics.at(-1)?.open === 'true' && topics.at(-1)?.msgs === 6,
  'the latest topic is open and shows its 6 messages'
);
await p.locator('section[data-topic-id] > button').first().click();
await p.waitForTimeout(800);
await p.screenshot({ path: S + '/room-first-open.png' });
const afterClick = await p
  .locator('section[data-topic-id]')
  .evaluateAll((els) =>
    els.map((e) => [
      e.querySelector('button')?.getAttribute('aria-expanded'),
      e.querySelectorAll('[data-message-id]').length,
    ])
  );
expect(
  JSON.stringify(afterClick) === '[["true",3],["false",0],["false",0]]',
  'clicking the first topic opens it (3 messages) and closes the other'
);
await p.getByRole('button', { name: 'Timeline' }).click();
await p.waitForTimeout(1500);
await p.screenshot({ path: S + '/room-timeline.png' });
expect(
  (await p.locator('section[data-topic-id]').count()) === 0 &&
    (await p.locator('[data-message-id]').count()) > 0,
  "Timeline shows Cinny's timeline"
);
await p.getByRole('button', { name: 'Topics' }).click();
await p.waitForTimeout(1000);
expect((await p.locator('section[data-topic-id]').count()) === 3, 'Topics brings the stack back');

// ---- writing ----
const latest = async (n) =>
  (
    await api(token, 'GET', `/rooms/${encodeURIComponent(ROOM)}/messages?dir=b&limit=${n}`)
  ).chunk.filter((e) => e.type === 'm.room.message');
const firstOfLatestTopic = await p
  .locator('section[data-topic-id]')
  .last()
  .getAttribute('data-topic-id');
const composers = p.locator('[data-slate-editor="true"]');
expect(
  (await composers.count()) === 1,
  `one composer is shown, in the open topic (got ${await composers.count()})`
);
expect(
  (await p.locator('section[data-topic-id] [data-slate-editor="true"]').count()) === 1,
  'the composer is inside the open topic'
);
await p.keyboard.type('written in the topic');
await p.keyboard.press('Enter');
await p.waitForTimeout(2500);
let sent = (await latest(3))[0];
expect(
  sent?.content.body === 'written in the topic',
  'typing without clicking goes to the topic composer and Enter sends'
);
expect(
  sent?.content['m.relates_to']?.rel_type === 'm.thread' &&
    sent?.content['m.relates_to']?.event_id === firstOfLatestTopic &&
    sent?.content['m.relates_to']?.is_falling_back === true,
  "it is a thread reply to the topic's first message"
);
expect(
  (await p.locator('section[data-topic-id]').last().locator('[data-message-id]').count()) === 7 &&
    (await p.locator('section[data-topic-id]').count()) === 3,
  'it shows in the open topic (7 messages, still 3 topics)'
);

await p.getByRole('button', { name: '+ New topic' }).click();
await p.waitForTimeout(800);
expect(
  (await composers.count()) === 1 &&
    (await p.locator('section[data-topic-id] [data-slate-editor="true"]').count()) === 0,
  "+ New topic: only the room's composer below the pane is shown"
);
await p.screenshot({ path: S + '/room-new-topic.png' });
await p.keyboard.type('a brand new topic, right after the last message');
await p.keyboard.press('Enter');
await p.waitForTimeout(2500);
sent = (await latest(3))[0];
expect(
  sent?.content.body.startsWith('a brand new topic') && !sent?.content['m.relates_to'],
  'the new topic is a plain message'
);
const after = await p
  .locator('section[data-topic-id]')
  .evaluateAll((els) =>
    els.map((e) => [
      e.getAttribute('data-topic-id'),
      e.querySelector('button')?.getAttribute('aria-expanded'),
      e.querySelectorAll('[data-message-id]').length,
    ])
  );
expect(
  after.length === 4 &&
    after[3][0] === sent?.event_id &&
    after[3][1] === 'true' &&
    after[3][2] === 1,
  'it starts a 4th topic, which is open, although it came seconds after the previous message'
);
expect(
  (await p.locator('section[data-topic-id] [data-slate-editor="true"]').count()) === 1,
  'the new topic has its own composer again'
);
await p.screenshot({ path: S + '/room-after-writing.png' });
await p.reload();
await p.waitForTimeout(6000);
expect(
  (await p.locator('section[data-topic-id]').count()) === 4,
  'after a reload there are still 4 topics'
);
expect(
  (await row(DM, SPACE).count()) === 1 &&
    (await row(ROOM, SPACE).locator('[aria-label="pinned"]').count()) === 1,
  'and the overview still has the pin and the filed DM'
);

// ---- a click on a space's icon in the icon bar ----
await row(DM, SPACE).locator('button').first().click();
await p.waitForTimeout(1500);
const bob = await login('bob');
await api(bob, 'PUT', `/rooms/${encodeURIComponent(ROOM)}/send/m.room.message/icon${Date.now()}`, {
  msgtype: 'm.text',
  body: 'one more thing about Saturday',
});
await api(bob, 'POST', '/logout', {});
await p.waitForTimeout(3000);
expect(
  (await row(ROOM, SPACE).getAttribute('data-unread')) === 'true' &&
    (await row(ROOM, SPACE).getAttribute('data-selected')) === 'false',
  'a new message makes the room unread while another one is open'
);
/* a space further down: its section comes level with its icon, as far as the list scrolls */
const levels = async (id) =>
  p.evaluate((spaceId) => {
    const centre = (e) => e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2;
    const header = document.querySelector(`[data-section="${spaceId}"]`);
    let list = header.parentElement;
    while (!/auto|scroll/.test(getComputedStyle(list).overflowY)) list = list.parentElement;
    return {
      off: Math.round(centre(header) - centre(document.querySelector(`[data-id="${spaceId}"]`))),
      atEnd: list.scrollTop <= 0 || list.scrollTop >= list.scrollHeight - list.clientHeight - 1,
    };
  }, id);
const blockIds = await p
  .locator('[data-space-block]')
  .evaluateAll((els) => els.map((e) => e.getAttribute('data-space-block')));
for (const i of [3, 1]) {
  const id = blockIds[i];
  if (id && id !== SPACE && (await p.locator(`[data-id="${id}"]`).count()) === 1) {
    await p.locator(`[data-id="${id}"]`).click();
    await p.waitForTimeout(1500);
    const level = await levels(id);
    expect(
      Math.abs(level.off) <= 3 || level.atEnd,
      `a click on the icon of space ${
        i + 1
      } brings its section level with the icon (${JSON.stringify(level)})`
    );
    await p.screenshot({ path: S + `/space-level-${i + 1}.png` });
  }
}
await row(DM, SPACE).locator('button').first().click();
await p.waitForTimeout(1500);
const spaceIcon = p.locator(`[data-id="${SPACE}"]`);
await spaceIcon.click();
await p.waitForTimeout(150);
const flashes = await p
  .locator(`[data-space-block="${SPACE}"]`)
  .evaluate((e) => e.getAnimations().map((a) => a.effect.getTiming().duration));
expect(
  flashes.includes(500),
  `a click on the space's icon flashes its section for 0.5 s (${flashes})`
);
await p.waitForTimeout(2500);
expect(
  decodeURIComponent(p.url()).includes('/trellis/' + ROOM) &&
    (await row(ROOM, SPACE).getAttribute('data-selected')) === 'true',
  "a click on the space's icon stays in the overview and opens its first unread room"
);
const inView = await p.locator(`[data-space-block="${SPACE}"]`).evaluate((e) => {
  const r = e.getBoundingClientRect();
  return r.top >= 0 && r.top < window.innerHeight;
});
expect(inView, 'and the space is in view');
const subIcon = p.locator(`[data-sub-space="${SUB}"]`);
expect((await subIcon.count()) === 1, 'and its sub-space unfolds as an icon in the icon bar');
expect(
  (await p
    .locator(`[data-space-box="${SPACE}"]`)
    .evaluate(
      (box, ids) =>
        parseFloat(getComputedStyle(box).borderTopWidth) > 0 &&
        getComputedStyle(box.querySelector(`[data-id="${ids[0]}"]`)).boxShadow === 'none' &&
        !!box.querySelector(`[data-id="${ids[0]}"]`) &&
        !!box.querySelector(`[data-sub-space="${ids[1]}"]`),
      [SPACE, SUB]
    )) && (await p.locator('[data-space-box]').count()) === 1,
  'with one rectangle around the space and its sub-space (no ring of its own), and around no other space'
);
await p.screenshot({ path: S + '/space-icon-first-click.png' });
await spaceIcon.click();
await p.waitForTimeout(2500);
expect(
  !new URL(p.url()).pathname.startsWith('/trellis/'),
  `a second click on the same icon opens Cinny's view of the space (${new URL(p.url()).pathname})`
);

// ---- Cinny's view of a space, as a file browser ----
const path = () => decodeURIComponent(new URL(p.url()).pathname);
/* the spaces in the room list (left) and their cards in the lobby (main pane) */
const treeRow = (id, kind) =>
  p.locator(`[data-space-list="${kind}"] [data-space-row="${id}"][data-kind="${kind}"]`);
const lobbyRow = (id, kind) =>
  p.locator(`[data-lobby-spaces="${kind}"] [data-lobby-space="${id}"]`);
const openCard = (card) => card.getByRole('button', { name: 'Open Room' }).click();
const yOf = async (locator) => (await locator.boundingBox()).y;
/* above "Rooms": the last "Rooms" on the page is the lobby's heading, the first the list's */
const aboveRooms = async (row, which = 'last') =>
  (await yOf(row)) < (await yOf(p.getByText('Rooms', { exact: true })[which]()));
/* links to a room in the space's room list (the lobby has buttons, not links) */
const navLinks = (roomId) =>
  p
    .locator('a[href]')
    .evaluateAll(
      (els, id) =>
        els.filter((e) => decodeURIComponent(e.getAttribute('href')).includes(id)).length,
      roomId
    );
expect(
  (await treeRow(SUB, 'sub').count()) === 1 &&
    (await aboveRooms(treeRow(SUB, 'sub'), 'first')) &&
    (await p.locator('[data-space-list="parent"]').count()) === 0 &&
    (await navLinks(ROOM)) > 0 &&
    (await navLinks(SUB_ROOM)) === 0,
  'its room list has "Sub-spaces" above "Rooms", without the sub-space\'s room, and no "Parent spaces"'
);
expect(
  (await lobbyRow(SUB, 'sub').count()) === 1 && (await aboveRooms(lobbyRow(SUB, 'sub'))),
  'the lobby has the sub-space as a card under "Sub Spaces", above "Rooms"'
);
expect(
  (await p.getByText('Trellis plain test', { exact: true }).count()) > 1 &&
    (await p.getByText('weekly paper', { exact: true }).count()) === 0,
  "the lobby lists the space's own room, and not the sub-space's room"
);
await p.screenshot({ path: S + '/space-icon-second-click.png' });
await treeRow(SUB, 'sub').click();
await p.waitForTimeout(2500);
expect(path().startsWith(`/${SUB}/`), `a click on the sub-space opens it (${path()})`);
expect(
  (await treeRow(SPACE, 'parent').count()) === 1 &&
    (await p.locator('[data-space-list="sub"]').count()) === 0 &&
    (await navLinks(SUB_ROOM)) > 0 &&
    (await navLinks(ROOM)) === 0,
  'its list has the parent space under "Parent spaces", no "Sub-spaces", and only its own room'
);
expect(
  (await lobbyRow(SPACE, 'parent').count()) === 1 &&
    (await aboveRooms(lobbyRow(SPACE, 'parent'))) &&
    /Members/.test(await lobbyRow(SPACE, 'parent').innerText()),
  'the sub-space\'s lobby has the parent as a card under "Parent Spaces", with its member count'
);
await p.screenshot({ path: S + '/sub-space-open.png' });
await openCard(lobbyRow(SPACE, 'parent'));
await p.waitForTimeout(2500);
expect(path().startsWith(`/${SPACE}/`), 'a click on the parent in the lobby goes up');
await openCard(lobbyRow(SUB, 'sub'));
await p.waitForTimeout(2500);
expect(path().startsWith(`/${SUB}/`), 'a click on the sub-space in the lobby opens it');
await treeRow(SPACE, 'parent').click();
await p.waitForTimeout(2500);
expect(path().startsWith(`/${SPACE}/`), 'a click on the parent goes back up');

// ---- the sub-space's icon in the icon bar ----
await subIcon.click();
await p.waitForTimeout(2500);
expect(
  path().startsWith('/trellis/') &&
    (await header(SUB).evaluate((e) => {
      const r = e.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight;
    })),
  "a click on the sub-space's icon shows the sub-space in the overview"
);
await subIcon.click();
await p.waitForTimeout(2500);
expect(
  path().startsWith(`/${SUB}/`),
  `a second click on it opens Cinny's view of the sub-space alone (${path()})`
);
await p.screenshot({ path: S + '/sub-space-icon-second-click.png' });
await spaceIcon.click();
await p.waitForTimeout(2500);
expect(
  new URL(p.url()).pathname === '/trellis/' || decodeURIComponent(p.url()).includes('/trellis/!'),
  "from Cinny's view, one more click on the icon leads back to the overview"
);

// ---- messages outside the topic's thread ----
await p.goto(APP + '/trellis/');
await p.waitForTimeout(4000);
await row(ROOM, SPACE).locator('button').first().click();
await p.waitForTimeout(4000);
const post = async (as, body) =>
  (
    await api(
      as,
      'PUT',
      `/rooms/${encodeURIComponent(ROOM)}/send/m.room.message/out${Date.now()}`,
      { msgtype: 'm.text', body }
    )
  ).event_id;
const bob2 = await login('bob');
await post(token, 'which day shall we take for the planning meeting');
const stray = await post(bob2, 'unrelated: the printer is out of paper');
await api(bob2, 'POST', '/logout', {});
await p.waitForTimeout(3000);
const openTopic = p.locator('section[data-topic-id]:has(> button[aria-expanded="true"])');
const openId = await openTopic.getAttribute('data-topic-id');
const strayBox = p.locator(`[data-outside]:has([data-message-id="${stray}"])`);
expect(
  (await strayBox.getAttribute('data-outside').catch(() => null)) === 'guess' &&
    (await openTopic.getByText('Not in this thread').count()) > 0 &&
    (await strayBox.getByRole('button', { name: 'Remove from topic' }).isVisible()),
  "a loose message glued to the topic by timing is marked as not in the topic's thread"
);
await p.screenshot({ path: S + '/outside-mark.png' });
const topicCount = await p.locator('section[data-topic-id]').count();
const sendTo = openTopic.locator('[data-send-to]');
expect(
  (await sendTo.getAttribute('data-send-to').catch(() => null)) === stray &&
    (await sendTo.getByRole('button').count()) === 2 &&
    (await sendTo.getByRole('button', { pressed: true }).innerText()).includes('unrelated'),
  "the composer offers the topic's thread and that message, and is set to that message"
);
await p.keyboard.type('I will refill it');
await p.keyboard.press('Enter');
await p.waitForTimeout(2500);
sent = (await latest(3))[0];
expect(
  sent?.content.body === 'I will refill it' &&
    sent?.content['m.relates_to']?.rel_type === 'm.thread' &&
    sent?.content['m.relates_to']?.event_id === stray,
  "what is typed then is a thread reply to that message, not to the topic's first message"
);
expect(
  (await p.locator('section[data-topic-id]').count()) === topicCount &&
    (await openTopic.getAttribute('data-topic-id')) === openId &&
    (await openTopic.locator(`[data-message-id="${sent?.event_id}"]`).count()) === 1 &&
    (await sendTo.getAttribute('data-send-to').catch(() => null)) === stray,
  'the topic stays in one piece, and the composer stays on that thread'
);
await p.screenshot({ path: S + '/outside-answered.png' });
await p.keyboard.type('Thursday');
await p.keyboard.press('Alt+ArrowUp');
await p.waitForTimeout(800);
expect(
  (await sendTo.getAttribute('data-send-to').catch(() => null)) === openId,
  "Alt+Up in the composer switches to the topic's thread"
);
await p.keyboard.type(' then');
await p.keyboard.press('Enter');
await p.waitForTimeout(2500);
sent = (await latest(3))[0];
expect(
  sent?.content.body === 'Thursday then' &&
    sent?.content['m.relates_to']?.rel_type === 'm.thread' &&
    sent?.content['m.relates_to']?.event_id === openId,
  `the text typed before and after the switch goes to the topic's thread (${sent?.content.body})`
);
expect(
  (await sendTo.count()) === 0,
  "with the latest message in the topic's thread there is nothing to choose"
);
await strayBox.locator('[data-message-id]').hover();
await strayBox.locator(`button[data-event-id="${stray}"]`).nth(1).click();
await p.waitForTimeout(800);
expect(
  (await openTopic.getByText('This reply goes into a thread on the message').count()) === 1,
  'Reply on the message: the composer says that the reply goes into a thread on it'
);
await p.keyboard.type('paper is in the cupboard');
await p.keyboard.press('Enter');
await p.waitForTimeout(2500);
sent = (await latest(3))[0];
expect(
  sent?.content['m.relates_to']?.rel_type === 'm.thread' &&
    sent?.content['m.relates_to']?.event_id === stray &&
    sent?.content['m.relates_to']?.['m.in_reply_to']?.event_id === stray &&
    (await p.locator('section[data-topic-id]').count()) === topicCount,
  'the reply is in the thread on that message, and the topic is still one'
);
await strayBox.getByRole('button', { name: 'Remove from topic' }).click();
await p.waitForTimeout(1500);
expect(
  (await p.locator('section[data-topic-id]').count()) === topicCount + 1 &&
    (await openTopic.getAttribute('data-topic-id')) === openId &&
    (await openTopic.locator(`[data-message-id="${stray}"]`).count()) === 0,
  '"Remove from topic" makes it a topic of its own; the topic read stays open'
);
await p.locator(`section[data-topic-id="${stray}"] > button`).click();
await p.waitForTimeout(1000);
expect(
  (await openTopic.getAttribute('data-topic-id')) === stray &&
    (await openTopic.locator('[data-message-id]').count()) === 3,
  'the new topic holds the message and its thread'
);
await p.screenshot({ path: S + '/outside-removed.png' });
await p.locator(`[data-message-id="${stray}"]`).hover();
await p.getByRole('button', { name: 'Undo' }).click();
await p.waitForTimeout(1500);
expect(
  (await p.locator('section[data-topic-id]').count()) === topicCount &&
    (await strayBox.count()) === 1,
  '"Undo" on its first message puts it back'
);

await api(token, 'POST', '/logout', {});
console.log('screenshots in ' + S);
console.log([...new Set(errors)].slice(0, 12).join('\n'));
await browser.close();
process.exit(failures.length ? 1 : 0);
