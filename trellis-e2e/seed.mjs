// Trellis: seeds an unencrypted room with threads and replies on the local test Synapse.
// SPDX-License-Identifier: AGPL-3.0-only
//
// The server comes from the prototype repo: `devbox run synapse` in ../trellis (users alice,
// bob and carol, password pass1234, on http://127.0.0.1:8008). Prints the new room's id.
//   node trellis-e2e/seed.mjs
// check.mjs imports seedRoom() to get a fresh room for every run.
import { fileURLToPath } from 'node:url';

export const HS = 'http://127.0.0.1:8008';
export const api = async (token, method, path, body) => {
  const r = await fetch(HS + '/_matrix/client/v3' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(path + ' ' + JSON.stringify(j));
  return j;
};
export const login = async (user) =>
  (
    await api(null, 'POST', '/login', {
      type: 'm.login.password',
      identifier: { type: 'm.id.user', user },
      password: 'pass1234',
      initial_device_display_name: 'plain seed',
    })
  ).access_token;

/** Creates the room, lets bob and carol join and posts 11 messages. Returns the room id. */
export async function seedRoom() {
  const T = { alice: await login('alice'), bob: await login('bob'), carol: await login('carol') };
  const room = (
    await api(T.alice, 'POST', '/createRoom', {
      name: 'Trellis plain test',
      preset: 'public_chat',
      invite: ['@bob:localhost', '@carol:localhost'],
    })
  ).room_id;
  await api(T.bob, 'POST', `/join/${encodeURIComponent(room)}`, {});
  await api(T.carol, 'POST', `/join/${encodeURIComponent(room)}`, {});
  let n = 0;
  const say = async (who, body, rel, html) => {
    const content = { msgtype: 'm.text', body };
    if (rel) content['m.relates_to'] = rel;
    if (html) {
      content.format = 'org.matrix.custom.html';
      content.formatted_body = html;
    }
    const r = await api(
      T[who],
      'PUT',
      `/rooms/${encodeURIComponent(room)}/send/m.room.message/seed${Date.now()}${n++}`,
      content
    );
    await new Promise((res) => setTimeout(res, 120));
    return r.event_id;
  };
  const reply = (id) => ({ 'm.in_reply_to': { event_id: id } });
  const thread = (id) => ({
    rel_type: 'm.thread',
    event_id: id,
    is_falling_back: true,
    'm.in_reply_to': { event_id: id },
  });
  const m1 = await say(
    'carol',
    'Proposal: we move the weekly sync to Thursdays because of the new seminar slot'
  );
  await say('bob', 'fine for me', thread(m1));
  await say('alice', 'Thursday works, but not before 10', thread(m1));
  const m4 = await say('bob', 'Has anyone looked at the failing CI on the main branch?');
  const m5 = await say('alice', 'yes, it is the cache, fixing it now', reply(m4));
  await say('carol', 'thanks!', reply(m5));
  await say(
    'carol',
    'Also, budget numbers for Q1 are in the **shared folder**: https://example.org/budget',
    null,
    'Also, budget numbers for Q1 are in the <strong>shared folder</strong>: <a href="https://example.org/budget">budget</a>'
  );
  await say('bob', 'great, will check later today');
  const m9 = await say('carol', 'Car sharing for Saturday: I have 3 free seats from Zurich HB');
  await say('bob', 'take me please', thread(m9));
  await say('carol', 'the CI is green again, thanks alice', thread(m4));
  for (const t of Object.values(T)) await api(t, 'POST', '/logout', {});
  return room;
}

/**
 * Puts the room into a new space that also has a sub-space with one room of its own.
 * Returns the ids of the space, the sub-space and the sub-space's room.
 */
export async function seedSpace(roomId) {
  const token = await login('alice');
  const stamp = new Date().toISOString().slice(11, 19);
  const create = async (name, isSpace) =>
    (
      await api(token, 'POST', '/createRoom', {
        name,
        preset: 'private_chat',
        ...(isSpace ? { creation_content: { type: 'm.space' } } : {}),
      })
    ).room_id;
  const addChild = (parent, child) =>
    api(
      token,
      'PUT',
      `/rooms/${encodeURIComponent(parent)}/state/m.space.child/${encodeURIComponent(child)}`,
      { via: ['localhost'] }
    );
  const space = await create(`Lab ${stamp}`, true);
  const sub = await create(`Reading group ${stamp}`, true);
  const subRoom = await create('weekly paper', false);
  await addChild(space, roomId);
  await addChild(space, sub);
  await addChild(sub, subRoom);
  await api(token, 'POST', '/logout', {});
  return { space, sub, subRoom };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify({ room: await seedRoom() }));
}
