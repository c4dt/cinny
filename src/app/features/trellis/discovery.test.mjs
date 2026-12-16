import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeserverWellKnown, parseWellKnown } from './discovery.ts';

const answer = (status, body) => async () => ({ status, json: async () => body });

test('parseWellKnown keeps the other keys and trims the slash', () => {
  const info = parseWellKnown({
    'm.homeserver': { base_url: 'https://matrix.example.org/' },
    other: 1,
  });
  assert.equal(info['m.homeserver'].base_url, 'https://matrix.example.org');
  assert.equal(info.other, 1);
});

test('parseWellKnown refuses unusable files', () => {
  assert.equal(parseWellKnown(null), undefined);
  assert.equal(parseWellKnown('x'), undefined);
  assert.equal(parseWellKnown({}), undefined);
  assert.equal(parseWellKnown({ 'm.homeserver': { base_url: 'matrix.example.org' } }), undefined);
});

test('homeserverWellKnown asks the homeserver address', async () => {
  let asked;
  const info = await homeserverWellKnown(async (url) => {
    asked = url;
    return { status: 200, json: async () => ({ 'm.homeserver': { base_url: 'https://m.x' } }) };
  }, 'https://m.x/');
  assert.equal(asked, 'https://m.x/.well-known/matrix/client');
  assert.equal(info['m.homeserver'].base_url, 'https://m.x');
});

test('homeserverWellKnown gives undefined on 404, bad content and network errors', async () => {
  assert.equal(await homeserverWellKnown(answer(404, {}), 'https://m.x'), undefined);
  assert.equal(await homeserverWellKnown(answer(200, {}), 'https://m.x'), undefined);
  const failing = async () => {
    throw new TypeError('Failed to fetch');
  };
  assert.equal(await homeserverWellKnown(failing, 'https://m.x'), undefined);
});
