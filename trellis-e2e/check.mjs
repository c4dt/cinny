// Trellis: browser check of the topic stack against the local test Synapse.
// SPDX-License-Identifier: AGPL-3.0-only
//
// Needs: the Synapse from ../trellis running and seeded (see seed.mjs), Cinny's dev server
// (`npm start`, port 8080), Google Chrome, and playwright-core, which is taken from
// ../trellis/node_modules so that this repo's package.json stays as upstream has it.
//   node trellis-e2e/check.mjs
// Seeds a fresh room (or uses the one named in ROOM, which must be freshly seeded), signs in
// as alice, opens the room, writes in a topic and starts a new one. Exits with 1 if the
// topic stack or the messages on the server are not as expected.
// Screenshots go to the folder named in OUT (default: the system's temp folder).
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { api, login, seedRoom } from './seed.mjs';
import { fileURLToPath } from 'node:url';
const require = createRequire(
  fileURLToPath(new URL('../../trellis/package.json', import.meta.url))
);
const { chromium } = require('playwright-core');
const S = process.env.OUT || tmpdir();
const failures = [];
const expect = (ok, what) => {
  console.log((ok ? 'ok   ' : 'FAIL ') + what);
  if (!ok) failures.push(what);
};
const ROOM = process.env.ROOM || (await seedRoom());
console.log('room', ROOM);
const exe = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ executablePath: exe, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1300, height: 850 } });
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 400));
});
await p.goto('http://127.0.0.1:8080/login/' + encodeURIComponent('http://127.0.0.1:8008') + '/');
await p.locator('input[name=usernameInput]').fill('alice');
await p.locator('input[name=passwordInput]').fill('pass1234');
await p.getByRole('button', { name: 'Login' }).click();
await p.waitForTimeout(9000);
await p.screenshot({ path: S + '/after-login.png' });
console.log('url after login', p.url());
await p.goto('http://127.0.0.1:8080/home/' + encodeURIComponent(ROOM) + '/');
await p.waitForTimeout(7000);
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
const token = await login('alice');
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
await api(token, 'POST', '/logout', {});
console.log('screenshots in ' + S);
console.log([...new Set(errors)].slice(0, 12).join('\n'));
await browser.close();
process.exit(failures.length ? 1 : 0);
