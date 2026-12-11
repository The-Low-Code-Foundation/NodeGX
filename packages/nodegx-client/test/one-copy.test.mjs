/**
 * AC5, one copy: the same call through `@nodegx/client` and through the client the React export writes into every
 * exported app sends the same request (method, path, headers, body), until the export imports this package (phase
 * 138 README §6). A second copy drifts silently; this is the alarm.
 *
 * The export's client is its golden, `packages/nodegx-export/tests/goldens/exp009/client.ts.golden`, which the
 * export's own `tests/backend-client.test.ts` holds equal to what the emitter writes today. It is compiled here with
 * esbuild and run against a recording `fetch` and a `localStorage` holding the same session.
 *
 * One difference is known and allowed, and asserted so that it stays the only one: the export sends
 * `Content-Type: application/json` on a request with no body (a GET, a DELETE); the client sends it only with a body.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createClient, memorySession } from '../dist/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const GOLDEN = join(here, '../../nodegx-export/tests/goldens/exp009/client.ts.golden');
const ENDPOINT = 'http://localhost:8581';

const sent = [];
function recordingFetch(url, init = {}) {
  const headers = {};
  for (const [k, v] of Object.entries(init.headers ?? {})) headers[k.toLowerCase()] = v;
  let body = init.body;
  if (typeof body === 'string') body = JSON.parse(body);
  sent.push({ method: init.method ?? 'GET', path: String(url).slice(ENDPOINT.length), headers, body });
  const answer = String(url).includes('/sign') ? { url: 'x', expiresAt: 'y', ttlSeconds: 1 } : { objectId: 'u1', sessionToken: 'r:same', results: [], result: {} };
  return Promise.resolve(new Response(JSON.stringify(answer), { status: 200 }));
}

async function loadExportClient() {
  const { build } = require('esbuild');
  const source = readFileSync(GOLDEN, 'utf8');
  const appId = /VITE_NODEGX_APP_ID \?\? '([^']+)'/.exec(source)[1];
  const out = await build({
    stdin: { contents: source, loader: 'ts', sourcefile: 'client.ts' },
    format: 'esm',
    write: false,
    define: { 'import.meta.env': '{}' },
    logLevel: 'silent'
  });
  const dir = mkdtempSync(join(tmpdir(), 'bos001-export-client-'));
  const file = join(dir, 'client.mjs');
  writeFileSync(file, out.outputFiles[0].text);
  try {
    return { mod: await import(pathToFileURL(file).href), appId };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the same call sends the same request through both clients', async () => {
  // Like the browser's: the export reads `localStorage[key]` as a property as well as through getItem.
  class FakeStorage {
    getItem(k) {
      return Object.prototype.hasOwnProperty.call(this, k) ? this[k] : null;
    }
    setItem(k, v) {
      this[k] = String(v);
    }
    removeItem(k) {
      delete this[k];
    }
  }
  const area = new FakeStorage();
  const store = { set: (k, v) => area.setItem(k, v) };
  globalThis.localStorage = area;
  globalThis.fetch = recordingFetch;
  const { mod: ex, appId } = await loadExportClient();
  store.set(`Parse/${appId}/currentUser`, JSON.stringify({ objectId: 'u1', sessionToken: 'r:same', username: 'ada' }));

  const session = memorySession();
  session.set({ token: 'r:same', user: { id: 'u1', username: 'ada' } });
  const c = createClient({ url: ENDPOINT, appId, session, fetch: recordingFetch });
  const file = new File([new Uint8Array([1, 2, 3])], 'save.png');

  /** [name, the export's call, the client's call] — every request the export's client can make. */
  const pairs = [
    ['query', () => ex.query('Score', { where: { level: 1 }, sort: ['-points'], limit: 5, skip: 10 }), () => c.records('Score').find({ where: { level: 1 }, order: '-points', limit: 5, skip: 10 })],
    ['fetchOne', () => ex.fetchOne('Score', 'a/b'), () => c.records('Score').get('a/b')],
    ['create', () => ex.create('Score', { player: 'ada', points: 1 }), () => c.records('Score').create({ player: 'ada', points: 1 })],
    ['update', () => ex.update('Score', 'r1', { points: 2 }), () => c.records('Score').update('r1', { points: 2 })],
    ['remove', () => ex.remove('Score', 'r1'), () => c.records('Score').remove('r1')],
    ['addRelation', () => ex.addRelation('Score', 'r1', 'friends', 'u2', '_User'), () => c.records('Score').relate('r1', 'friends', '_User', 'u2')],
    ['removeRelation', () => ex.removeRelation('Score', 'r1', 'friends', 'u2', '_User'), () => c.records('Score').unrelate('r1', 'friends', '_User', 'u2')],
    ['updateUser', () => ex.updateUserRequest({ nickname: 'x' }), () => c.auth.updateMe({ nickname: 'x' })],
    ['magicLink', () => ex.requestMagicLinkRequest('a@x.test', 'https://game.example/'), () => c.auth.requestMagicLink('a@x.test', 'https://game.example/')],
    ['upload', () => ex.uploadFileRequest(file, true, 'coach'), () => c.files.upload('save.png', file, { private: true, readers: ['coach'] })],
    ['signFile', () => ex.signFileUrlRequest('ab_save.png'), () => c.files.url('ab_save.png')],
    ['function', () => ex.callFunction('collect', { n: 1 }), () => c.functions.call('collect', { n: 1 })],
    ['logIn', () => ex.logInRequest('ada', 'pw'), () => c.auth.logIn('ada', 'pw')],
    ['logOut', () => ex.logOutRequest(), () => c.auth.logOut()],
    ['signUp', () => ex.signUpRequest({ username: 'ada', password: 'pw', email: 'a@x.test' }), () => c.auth.signUp({ username: 'ada', password: 'pw', email: 'a@x.test' })]
  ];

  for (const [name, viaExport, viaClient] of pairs) {
    // Signed in again before each pair, on both sides: logOut and the 'u1' answers change the stores.
    store.set(`Parse/${appId}/currentUser`, JSON.stringify({ objectId: 'u1', sessionToken: 'r:same', username: 'ada' }));
    session.set({ token: 'r:same', user: { id: 'u1', username: 'ada' } });
    sent.length = 0;
    await viaExport();
    const a = sent.filter((r) => !r.path.startsWith('/__nodegx/'));
    sent.length = 0;
    await viaClient();
    const b = [...sent];
    assert.equal(a.length, 1, `${name}: the export made ${a.length} requests`);
    assert.equal(b.length, 1, `${name}: the client made ${b.length} requests`);
    const [ea, cb] = [a[0], b[0]];
    // The one allowed difference: a content type on a request with nothing to describe.
    if (ea.body === undefined && cb.body === undefined) delete ea.headers['content-type'];
    assert.deepEqual(cb, ea, `${name}: the two clients sent different requests`);
  }
});
