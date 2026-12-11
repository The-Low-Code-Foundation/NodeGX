/**
 * P137 BOS-001, first slice — `@nodegx/client` against a real backend.
 *
 * The client lives in `packages/nodegx-client/src/index.ts`, not yet a workspace package (a new workspace needs a
 * lockfile entry, made in the primary checkout: BOS-001 §5). It is graded here, beside the service it talks to, over
 * real sockets on a locked backend (enforcement on), the way a plain-code game or script would use it.
 *
 * What it must cover is what four hand-written clients in real projects do (the backend audit, appendix A): a query
 * with a filter and an order, create, update, upsert by a field, paging through everything, a function call with a key
 * scoped to that function, a retry on 429, and "signed out" read from error 209.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';
import { createClient, memorySession, NodegxError, type NodegxRecord } from '../../nodegx-client/src/index';

jest.setTimeout(30000);

const POLICY = {
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' },
    creatorOwns: true
  },
  collections: {
    // A leaderboard: anyone reads it, a player changes only their own row. `update: 'creator'` with
    // `creatorOwns: false` is the documented shape for that (src/security/model.ts CREATOR_ATOM);
    // the defaults' `creatorOwns: true` would hide every other player's row from the board.
    Score: {
      permissions: { find: 'public', get: 'public', create: 'authenticated', update: 'creator', delete: 'nobody' },
      creatorOwns: false
    }
  },
  functions: {},
  files: { upload: 'authenticated', read: 'public', delete: 'nobody' },
  signup: 'public'
};

const ECHO = {
  components: [
    {
      name: '/#__cloud__/echo',
      nodes: [
        { id: 'req', type: 'noodl.cloud.request', x: 0, y: 0, parameters: { allowNoAuth: true }, ports: [], children: [] },
        { id: 'res', type: 'noodl.cloud.response', x: 0, y: 200, parameters: {}, ports: [], children: [] }
      ],
      connections: [{ sourceId: 'req', sourcePort: 'receive', targetId: 'res', targetPort: 'send' }],
      roots: []
    }
  ],
  settings: {},
  metadata: {}
};

interface Score extends NodegxRecord {
  player: string;
  points: number;
  level?: number;
  at?: Date;
}

describe('BOS-001 — @nodegx/client against a locked backend', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  let adminToken: string;

  const admin = async (method: string, p: string, body?: unknown) => {
    const res = await fetch(base + p, {
      method,
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-bos001-'));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(POLICY));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    fs.mkdirSync(path.join(dataDir, 'workflows'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'workflows', 'main.workflow.json'), JSON.stringify(ECHO));
    service = new BackendService({ dataDir, port: 0, backendId: 'bos001', backendName: 'BOS-001' });
    const started = await service.start();
    base = started.listen.url;
    expect(started.security.enforced).toBe(true);
    adminToken = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf-8')).adminToken;
    // One row per player: the unique index an upsert needs (FED-002).
    const made = await admin('POST', '/admin/schema', {
      action: 'createTable',
      table: 'Score',
      columns: [
        { name: 'player', type: 'String' },
        { name: 'points', type: 'Number' },
        { name: 'level', type: 'Number' },
        { name: 'at', type: 'Date' }
      ],
      indexes: [{ fields: ['player'], unique: true }]
    });
    expect(made.status).toBe(200);
  });

  afterAll(async () => {
    await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  /** A client whose session lives in memory, and a record of every header it sent. */
  function client(key?: string) {
    const sent: string[] = [];
    const c = createClient({
      url: base,
      key,
      session: memorySession(),
      fetch: (input, init) => {
        for (const h of Object.keys((init?.headers as Record<string, string>) ?? {})) sent.push(h.toLowerCase());
        return fetch(input, init);
      }
    });
    return { c, sent };
  }

  it('signs up, holds the session, and says so to a listener; the password and the token are not on the user', async () => {
    const { c } = client();
    const seen: (string | null)[] = [];
    c.auth.onChange((u) => seen.push(u ? String(u.username) : null));
    const user = await c.auth.signUp({ username: 'ada', password: 'pw-ada', email: 'ada@example.test' });
    expect(user.id).toMatch(/\S/);
    expect(user.username).toBe('ada');
    expect(user).not.toHaveProperty('password');
    expect(user).not.toHaveProperty('sessionToken');
    expect(c.auth.user?.id).toBe(user.id);
    expect(seen).toEqual(['ada']);
    expect((await c.auth.me())?.username).toBe('ada');
    await c.auth.logOut();
    expect(c.auth.user).toBeNull();
    expect(seen).toEqual(['ada', null]);
  });

  it('a wrong password is a NodegxError in the backend\'s words, and nobody is signed in', async () => {
    const { c } = client();
    await expect(c.auth.logIn('ada', 'not-it')).rejects.toMatchObject({ name: 'NodegxError', status: expect.any(Number) });
    expect(c.auth.user).toBeNull();
  });

  it('records: create, get, update, find with a filter, an order, a limit and keys; a Date comes back a Date', async () => {
    const { c } = client();
    await c.auth.logIn('ada', 'pw-ada');
    const scores = c.records<Score>('Score');
    const at = new Date('2026-12-04T10:00:00.000Z');
    const made = await scores.create({ player: 'ada', points: 10, level: 1, at });
    expect(made.id).toMatch(/\S/);
    expect(made.points).toBe(10);

    const got = await scores.get(made.id);
    expect(got.player).toBe('ada');
    expect(got.at).toBeInstanceOf(Date);
    expect((got.at as Date).toISOString()).toBe(at.toISOString());

    const changed = await scores.update(made.id, { points: 42 });
    expect(changed.points).toBe(42);
    expect((await scores.get(made.id)).level).toBe(1); // untouched fields are kept

    const found = await scores.find({ where: { points: { $gte: 40 } }, order: '-points', limit: 5, keys: ['points'] });
    expect(found.map((r) => r.id)).toEqual([made.id]);
    expect(found[0]).not.toHaveProperty('player');
    expect((await scores.first({ where: { player: 'nobody' } }))).toBeNull();
  });

  it('the rules stay in the backend: signed out it can read the board and not write to it; one player cannot change another\'s row', async () => {
    const { c: visitor } = client();
    expect((await visitor.records<Score>('Score').find()).length).toBeGreaterThan(0);
    await expect(visitor.records<Score>('Score').create({ player: 'ghost', points: 1 })).rejects.toBeInstanceOf(NodegxError);

    const { c: bob } = client();
    await bob.auth.signUp({ username: 'bob', password: 'pw-bob' });
    const adas = await bob.records<Score>('Score').first({ where: { player: 'ada' } });
    expect(adas).not.toBeNull();
    await expect(bob.records<Score>('Score').update((adas as Score).id, { points: 0 })).rejects.toBeInstanceOf(NodegxError);
    expect((await bob.records<Score>('Score').get((adas as Score).id)).points).toBe(42);
  });

  it('upsert by a unique field: created the first time, updated the second, one row', async () => {
    const { c } = client();
    await c.auth.signUp({ username: 'cy', password: 'pw-cy' });
    const scores = c.records<Score>('Score');
    const first = await scores.upsert('player', { player: 'cy', points: 5 });
    expect(first.upsert).toBe('created');
    const second = await scores.upsert('player', { player: 'cy', points: 7 });
    expect(second.upsert).toBe('updated');
    const rows = await scores.find({ where: { player: 'cy' } });
    expect(rows.map((r) => r.points)).toEqual([7]);
  });

  it('all() reads every match, page by page', async () => {
    const { c } = client();
    await c.auth.signUp({ username: 'dee', password: 'pw-dee' });
    const scores = c.records<Score>('Score');
    for (let i = 0; i < 23; i++) await scores.create({ player: `dee-${i}`, points: i, level: 99 });
    const every = await scores.all({ where: { level: 99 } }, 10);
    expect(every.length).toBe(23);
    expect(new Set(every.map((r) => r.id)).size).toBe(23);
  });

  it('a session the backend no longer knows is "signed out" (error 209), and the stored session is cleared', async () => {
    const store = memorySession();
    store.set({ token: 'r:not-a-real-session', user: { id: 'x', username: 'old' } });
    const c = createClient({ url: base, session: store });
    const changes: unknown[] = [];
    c.auth.onChange((u) => changes.push(u));
    const err = await c.records('Score').find().catch((e) => e);
    expect(err).toBeInstanceOf(NodegxError);
    expect(err.code).toBe(209);
    expect(err.signedOut).toBe(true);
    expect(store.get()).toBeNull();
    expect(changes).toEqual([null]);
    expect(await c.auth.me()).toBeNull();
  });

  it('a key scoped to one function calls it, and is refused the records (money-printer\'s per-website key)', async () => {
    const minted = await admin('POST', '/admin/keys', { name: 'site-echo', scopes: ['functions:echo'] });
    expect(minted.status).toBe(201);
    const { c } = client(String(minted.json.secret));
    // A Response node with no parameter ports wired answers `{ result: {} }`: the call got through.
    await expect(c.functions.call('echo', { n: 1 })).resolves.toEqual({});
    await expect(c.records('Score').create({ player: 'k', points: 1 })).rejects.toMatchObject({ status: 403 });
  });

  it('every header the client sends passes a cross-origin preflight (the fourth-time defect, EXP-011 §45 and FED-002)', async () => {
    const { c, sent } = client();
    await c.auth.signUp({ username: 'eve', password: 'pw-eve' });
    await c.records<Score>('Score').upsert('player', { player: 'eve', points: 1 });
    await c.records<Score>('Score').find();
    const { c: keyed, sent: keySent } = client('ngxk_never_minted');
    await keyed.functions.call('echo').catch(() => undefined);
    const asked = [...new Set([...sent, ...keySent])].sort();
    expect(asked).toEqual(expect.arrayContaining(['authorization', 'content-type', 'x-nodegx-upsert', 'x-parse-session-token']));
    const pre = await fetch(`${base}/classes/Score`, {
      method: 'OPTIONS',
      headers: { origin: 'https://game.example', 'access-control-request-method': 'POST', 'access-control-request-headers': asked.join(', ') }
    });
    const allowed = (pre.headers.get('access-control-allow-headers') || '').toLowerCase().split(/\s*,\s*/);
    for (const h of asked) expect(allowed).toContain(h);
    expect(pre.headers.get('access-control-allow-origin')).toBe('*');
  });
});

describe('BOS-001 — retries and Cloudflare\'s plan limit, on a stub', () => {
  const answer = (status: number, body: string, headers: Record<string, string> = {}) =>
    new Response(body, { status, headers: { 'content-type': 'application/json', ...headers } });

  it('a 429 is asked again as the backend says, then succeeds', async () => {
    let calls = 0;
    const c = createClient({
      url: 'https://app.example',
      session: memorySession(),
      fetch: async () => (++calls < 3 ? answer(429, '{"error":"slow down"}', { 'retry-after': '0' }) : answer(200, '{"results":[]}'))
    });
    await expect(c.records('Score').find()).resolves.toEqual([]);
    expect(calls).toBe(3);
  });

  it('past the retries, the 429 is the error', async () => {
    const c = createClient({ url: 'https://app.example', session: memorySession(), retries: 1, fetch: async () => answer(429, '{"error":"slow down"}', { 'retry-after': '0' }) });
    await expect(c.records('Score').find()).rejects.toMatchObject({ status: 429, message: 'slow down' });
  });

  it('a Worker past its plan\'s limit is said in words and not retried', async () => {
    let calls = 0;
    const c = createClient({ url: 'https://app.example', session: memorySession(), fetch: async () => (calls++, answer(503, 'error code: 1027')) });
    const err = await c.functions.call('x').catch((e) => e);
    expect(err).toBeInstanceOf(NodegxError);
    expect(err.overPlanLimit).toBe(true);
    expect(calls).toBe(1);
  });

  it('an address that cannot be reached is status 0, and a missing address is refused at once', async () => {
    const c = createClient({ url: 'https://app.example', session: memorySession(), fetch: async () => { throw new TypeError('fetch failed'); } });
    await expect(c.records('Score').find()).rejects.toMatchObject({ status: 0 });
    expect(() => createClient({ url: 'app.example' })).toThrow(/address/);
  });
});
