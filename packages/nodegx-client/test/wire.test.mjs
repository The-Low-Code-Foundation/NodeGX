/**
 * `@nodegx/client`'s own spec, on the built files: what goes on the wire for each call, pinned (the README's risk: "the
 * Parse wire's quirks become public API", so a wire change is a red test here and not a user's bug), and the parts a
 * real backend cannot easily produce (429, Cloudflare's plan limit, an address that cannot be reached).
 *
 * The same calls against a real, locked backend: `packages/nodegx-backend/tests/bos-001-client.test.ts`.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { createClient, memorySession, NodegxError } from '../dist/index.js';

const require = createRequire(import.meta.url);

/** A client whose fetch records each request and answers with `reply(req)` (default `{}` 200). */
function recorded(reply = () => ({ status: 200, body: {} }), options = {}) {
  const sent = [];
  const c = createClient({
    url: 'https://app.example/',
    session: memorySession(),
    ...options,
    fetch: async (url, init = {}) => {
      const req = {
        method: init.method,
        url: String(url),
        headers: { ...(init.headers ?? {}) },
        body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body
      };
      sent.push(req);
      const { status, body, headers } = reply(req);
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
    }
  });
  return { c, sent };
}

test('the CommonJS build is the same client', () => {
  const cjs = require('../dist/index.cjs');
  assert.deepEqual(Object.keys(cjs).sort(), ['NodegxError', 'createClient', 'localSession', 'memorySession']);
});

test('find is a POST that carries a GET; id is objectId in an order; a Date comes back a Date', async () => {
  const { c, sent } = recorded(() => ({ status: 200, body: { results: [{ objectId: 'r1', at: { __type: 'Date', iso: '2026-12-11T10:00:00.000Z' }, className: 'Score' }] } }));
  const rows = await c.records('Score').find({ where: { points: { $gte: 1 } }, order: ['-points', 'id'], limit: 5, skip: 10, keys: ['points'] });
  assert.deepEqual(sent[0], {
    method: 'POST',
    url: 'https://app.example/classes/Score',
    headers: { 'Content-Type': 'application/json' },
    body: { _method: 'GET', where: { points: { $gte: 1 } }, order: '-points,objectId', limit: 5, skip: 10, keys: 'points' }
  });
  assert.equal(rows[0].id, 'r1');
  assert.ok(rows[0].at instanceof Date);
  assert.equal('className' in rows[0], false);
});

test('create, update (guarded), remove, upsert, count, relate, unrelate: each request pinned', async () => {
  const { c, sent } = recorded((r) => ({ status: 200, body: r.method === 'POST' && r.body?._method ? { results: [], count: 7 } : { objectId: 'n1' } }));
  const s = c.records('Score');
  await s.create({ id: 'ignored', player: 'ada', at: new Date('2026-12-11T00:00:00Z'), createdAt: 'x' });
  await s.update('a/b', { points: 2 }, { ifMatch: { points: 1 } });
  await s.remove('n1');
  await s.upsert('player', { player: 'ada', points: 3 });
  assert.equal(await s.count({ level: 1 }), 7);
  await s.relate('n1', 'friends', '_User', 'u2');
  await s.unrelate('n1', 'friends', '_User', 'u2');
  assert.deepEqual(
    sent.map((r) => [r.method, r.url.replace('https://app.example', ''), r.headers, r.body]),
    [
      ['POST', '/classes/Score', { 'Content-Type': 'application/json' }, { player: 'ada', at: { __type: 'Date', iso: '2026-12-11T00:00:00.000Z' } }],
      ['PUT', '/classes/Score/a%2Fb', { 'X-NodeGX-If': '{"points":1}', 'Content-Type': 'application/json' }, { points: 2 }],
      ['DELETE', '/classes/Score/n1', {}, undefined],
      ['POST', '/classes/Score', { 'X-NodeGX-Upsert': 'player', 'Content-Type': 'application/json' }, { player: 'ada', points: 3 }],
      ['POST', '/classes/Score', { 'Content-Type': 'application/json' }, { _method: 'GET', where: { level: 1 }, limit: 0, count: 1 }],
      ['PUT', '/classes/Score/n1', { 'Content-Type': 'application/json' }, { friends: { __op: 'AddRelation', objects: [{ __type: 'Pointer', className: '_User', objectId: 'u2' }] } }],
      ['PUT', '/classes/Score/n1', { 'Content-Type': 'application/json' }, { friends: { __op: 'RemoveRelation', objects: [{ __type: 'Pointer', className: '_User', objectId: 'u2' }] } }]
    ]
  );
});

test('all() pages until a short page, in a stable order', async () => {
  let served = 0;
  const { c, sent } = recorded((r) => {
    const n = Math.min(r.body.limit, 25 - served);
    served += n;
    return { status: 200, body: { results: Array.from({ length: n }, (_, i) => ({ objectId: `r${served - n + i}` })) } };
  });
  const every = await c.records('Score').all({}, 10);
  assert.equal(every.length, 25);
  assert.deepEqual(sent.map((r) => [r.body.skip, r.body.limit, r.body.order]), [[0, 10, 'createdAt'], [10, 10, 'createdAt'], [20, 10, 'createdAt']]);
});

test('sign-in calls: login tunnel, sign-up merges what was sent, email code, exchange; the session rides on later calls', async () => {
  const { c, sent } = recorded((r) => {
    if (r.url.endsWith('/users')) return { status: 201, body: { objectId: 'u1', createdAt: '2026-12-11T00:00:00Z', sessionToken: 'r:1' } };
    if (r.url.endsWith('/login') || r.url.endsWith('/verify') || r.url.endsWith('/oauth/exchange'))
      return { status: 200, body: { objectId: 'u1', username: 'ada', sessionToken: 'r:2', roles: [], authOutcome: 'signed-in', authNotice: null } };
    return { status: 200, body: {} };
  });
  const made = await c.auth.signUp({ username: 'ada', password: 'pw', email: 'a@x.test' });
  assert.deepEqual(made, { id: 'u1', createdAt: '2026-12-11T00:00:00Z', username: 'ada', email: 'a@x.test' });
  await c.auth.logIn('ada', 'pw');
  await c.auth.requestEmailCode('a@x.test');
  const viaCode = await c.auth.verifyEmailCode('a@x.test', '123456');
  assert.equal('authOutcome' in viaCode, false);
  await c.auth.completeSignIn('https://game.example/?nodegx_auth=abc');
  await c.auth.requestMagicLink('a@x.test', 'https://game.example/');
  await c.auth.updateMe({ nickname: 'countess' });
  assert.equal(c.auth.user.nickname, 'countess');
  assert.deepEqual(
    sent.map((r) => [r.method, r.url.replace('https://app.example', ''), r.headers['X-Parse-Session-Token'] ?? null, r.body]),
    [
      ['POST', '/users', null, { username: 'ada', password: 'pw', email: 'a@x.test' }],
      ['POST', '/login', 'r:1', { username: 'ada', password: 'pw', _method: 'GET' }],
      ['POST', '/auth/email-code', 'r:2', { email: 'a@x.test' }],
      ['POST', '/auth/email-code/verify', 'r:2', { email: 'a@x.test', code: '123456' }],
      ['POST', '/oauth/exchange', 'r:2', { code: 'abc' }],
      ['POST', '/auth/magic-link', 'r:2', { email: 'a@x.test', redirect: 'https://game.example/' }],
      ['PUT', '/users/u1', 'r:2', { nickname: 'countess' }]
    ]
  );
});

test('files: the bytes are the body with no JSON type; private and readers are headers; url signs; remove deletes', async () => {
  const { c, sent } = recorded((r) => ({ status: r.method === 'POST' ? 201 : 200, body: r.url.endsWith('/sign') ? { url: 'https://app.example/files/x?exp=1&sig=2', expiresAt: '2026-12-11T00:05:00.000Z', ttlSeconds: 300 } : { name: 'ab_x.png', url: 'https://app.example/files/ab_x.png', size: 3 } }));
  const bytes = new Uint8Array([1, 2, 3]);
  await c.files.upload('my save.png', bytes, { private: true, readers: ['coach', 'admin'] });
  assert.deepEqual(await c.files.url('ab_x.png'), { url: 'https://app.example/files/x?exp=1&sig=2', expiresAt: '2026-12-11T00:05:00.000Z' });
  await c.files.remove('ab_x.png');
  assert.deepEqual(sent[0].headers, { 'X-NodeGX-File-Private': 'true', 'X-NodeGX-File-Readers': 'coach,admin' });
  assert.equal(sent[0].url, 'https://app.example/files/my%20save.png');
  assert.equal(sent[0].body, bytes);
  assert.deepEqual(sent.slice(1).map((r) => [r.method, r.url]), [
    ['GET', 'https://app.example/files/ab_x.png/sign'],
    ['DELETE', 'https://app.example/files/ab_x.png']
  ]);
});

test('a key is a Bearer; an app id and extra headers ride on every call; the admin credential has no option', async () => {
  const { c, sent } = recorded(() => ({ status: 200, body: { result: 5 } }), { key: 'ngxk_abc', appId: 'game-1', headers: { 'User-Agent': 'my-script/1' } });
  assert.equal(await c.functions.call('collect', { n: 1 }), 5);
  assert.deepEqual(sent[0].headers, { 'User-Agent': 'my-script/1', 'X-Parse-Application-Id': 'game-1', 'Content-Type': 'application/json', Authorization: 'Bearer ngxk_abc' });
  assert.equal(sent[0].url, 'https://app.example/functions/collect');
});

test('signInWith outside a browser answers the address and goes nowhere', () => {
  const { c, sent } = recorded();
  assert.equal(c.auth.signInWith('google', { redirect: 'https://game.example/' }), 'https://app.example/oauth/google/start?redirect=https%3A%2F%2Fgame.example%2F');
  assert.equal(sent.length, 0);
  assert.throws(() => c.auth.signInWith('../admin'), /provider/);
});

test('a 429 is asked again as Retry-After says; past the retries it is the error', async () => {
  let calls = 0;
  const { c } = recorded(() => (++calls < 3 ? { status: 429, body: { error: 'slow down' }, headers: { 'retry-after': '0' } } : { status: 200, body: { results: [] } }));
  assert.deepEqual(await c.records('Score').find(), []);
  assert.equal(calls, 3);
  const { c: impatient } = recorded(() => ({ status: 429, body: { error: 'slow down' }, headers: { 'retry-after': '0' } }), { retries: 0 });
  await assert.rejects(impatient.records('Score').find(), (e) => e instanceof NodegxError && e.status === 429 && e.message === 'slow down');
});

test('error 209 clears the session and says signedOut; Cloudflare\'s plan limit is words, not retried', async () => {
  const store = memorySession();
  store.set({ token: 'r:old', user: { id: 'u' } });
  const seen = [];
  const c = createClient({ url: 'https://app.example', session: store, fetch: async () => new Response('{"code":209,"error":"Invalid session token"}', { status: 400 }) });
  c.auth.onChange((u) => seen.push(u));
  await assert.rejects(c.records('Score').find(), (e) => e.signedOut === true && e.code === 209);
  assert.equal(store.get(), null);
  assert.deepEqual(seen, [null]);

  let calls = 0;
  const cf = createClient({ url: 'https://app.example', session: memorySession(), fetch: async () => (calls++, new Response('error code: 1102', { status: 503 })) });
  await assert.rejects(cf.functions.call('x'), (e) => e.overPlanLimit === true);
  assert.equal(calls, 1);
});

test('an address that cannot be reached is status 0; a missing address is refused at once', async () => {
  const c = createClient({ url: 'https://app.example', session: memorySession(), fetch: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(c.records('Score').find(), (e) => e.status === 0 && /Could not reach/.test(e.message));
  assert.throws(() => createClient({ url: 'app.example' }), /address/);
});

// ---- proposals (OVN1212-PROPOSEPAGELESS): the three routes of P139, with the person's session --------------------
// Against a real backend: `packages/nodegx-backend/tests/w3-client-proposals.test.ts`.

test('proposals: list, get, approve, edit, reject: each request pinned, the session on every one', async () => {
  const store = memorySession();
  store.set({ token: 'r:cafe', user: { id: 'u1' } });
  const { c, sent } = recorded((r) => (r.method === 'GET' && !r.url.includes('/proposals/') ? { status: 200, body: { proposals: [{ id: 'p1', status: 'waiting' }] } } : { status: 200, body: { proposal: { id: 'p/1', status: 'approved' }, run: { status: 'success' } } }), { session: store });
  assert.deepEqual(await c.proposals.list(), [{ id: 'p1', status: 'waiting' }]);
  await c.proposals.list({ status: 'all', limit: 20, skip: 40 });
  assert.deepEqual(await c.proposals.get('p/1'), { id: 'p/1', status: 'approved' });
  assert.deepEqual(await c.proposals.approve('p/1'), { proposal: { id: 'p/1', status: 'approved' }, run: { status: 'success' } });
  await c.proposals.edit('p1', { price: 15 }, { note: 'Milk went up' });
  await c.proposals.reject('p1', { note: 'No', wait: false });
  assert.deepEqual(
    sent.map((r) => [r.method, r.url.replace('https://app.example', ''), r.headers, r.body]),
    [
      ['GET', '/proposals', { 'X-Parse-Session-Token': 'r:cafe' }, undefined],
      ['GET', '/proposals?status=all&limit=20&skip=40', { 'X-Parse-Session-Token': 'r:cafe' }, undefined],
      ['GET', '/proposals/p%2F1', { 'X-Parse-Session-Token': 'r:cafe' }, undefined],
      ['POST', '/proposals/p%2F1/decide', { 'Content-Type': 'application/json', 'X-Parse-Session-Token': 'r:cafe' }, { decision: 'approve' }],
      ['POST', '/proposals/p1/decide', { 'Content-Type': 'application/json', 'X-Parse-Session-Token': 'r:cafe' }, { decision: 'edit', values: { price: 15 }, note: 'Milk went up' }],
      ['POST', '/proposals/p1/decide', { 'Content-Type': 'application/json', 'X-Parse-Session-Token': 'r:cafe' }, { decision: 'reject', note: 'No', wait: false }]
    ]
  );
  await assert.rejects(c.proposals.edit('p1'), /values you changed/);
  await assert.rejects(c.proposals.get(''), /id/);
  await assert.rejects(c.proposals.approve(''), /id/);
  assert.equal(sent.length, 6);
});

test('proposals.all pages until a short page and says each proposal once when one arrives between two pages', async () => {
  // Newest first: p5 p4 p3 p2 p1. After the first page a new one (p6) arrives, so the second page starts with p4 again.
  const rows = ['p5', 'p4', 'p3', 'p2', 'p1'].map((id) => ({ id }));
  let calls = 0;
  const { c, sent } = recorded((r) => {
    if (calls++ === 1) rows.unshift({ id: 'p6' });
    const q = new URL(r.url).searchParams;
    const skip = Number(q.get('skip') ?? 0);
    return { status: 200, body: { proposals: rows.slice(skip, skip + Number(q.get('limit'))) } };
  });
  const every = await c.proposals.all({ status: 'waiting' }, 2);
  assert.deepEqual(every.map((p) => p.id), ['p5', 'p4', 'p3', 'p2', 'p1']);
  assert.deepEqual(sent.map((r) => r.url.replace('https://app.example', '')), [
    '/proposals?status=waiting&limit=2',
    '/proposals?status=waiting&limit=2&skip=2',
    '/proposals?status=waiting&limit=2&skip=4',
    '/proposals?status=waiting&limit=2&skip=6'
  ]);
});

test('proposals.all ends against a backend that ignores skip (the same page every time)', async () => {
  const { c, sent } = recorded(() => ({ status: 200, body: { proposals: [{ id: 'p2' }, { id: 'p1' }] } }));
  assert.deepEqual((await c.proposals.all({}, 2)).map((p) => p.id), ['p2', 'p1']);
  assert.equal(sent.length, 2);
});

test('proposals.all never asks for a page larger than the backend answers (1000), so a full page is not read as the last', async () => {
  const { c, sent } = recorded((r) => {
    const q = new URL(r.url).searchParams;
    const skip = Number(q.get('skip') ?? 0);
    return { status: 200, body: { proposals: Array.from({ length: Math.max(0, Math.min(1000, Number(q.get('limit')), 1500 - skip)) }, (_, i) => ({ id: `p${skip + i}` })) } };
  });
  assert.equal((await c.proposals.all({}, 5000)).length, 1500);
  assert.deepEqual(sent.map((r) => r.url.replace('https://app.example', '')), ['/proposals?limit=1000', '/proposals?limit=1000&skip=1000']);
});

test('proposals: a 429 on a decision is asked again; 209 is signed out and the session is cleared', async () => {
  let calls = 0;
  const { c } = recorded(() => (++calls < 3 ? { status: 429, body: { error: 'slow down' }, headers: { 'retry-after': '0' } } : { status: 200, body: { proposal: { id: 'p1', status: 'rejected' }, run: null } }));
  assert.equal((await c.proposals.reject('p1')).proposal.status, 'rejected');
  assert.equal(calls, 3);

  const store = memorySession();
  store.set({ token: 'r:old', user: { id: 'u' } });
  const gone = createClient({ url: 'https://app.example', session: store, fetch: async () => new Response('{"code":209,"error":"Invalid session token"}', { status: 400 }) });
  await assert.rejects(gone.proposals.list(), (e) => e instanceof NodegxError && e.signedOut === true && e.code === 209);
  assert.equal(store.get(), null);
});
