/**
 * P138 BOS-001, first slice — `@nodegx/client` against a real backend.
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

jest.setTimeout(120000);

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
  files: { upload: 'authenticated', read: 'public', delete: 'authenticated' },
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
    // A device per row, as reminders.js keeps them: the upsert key is the push endpoint.
    expect(
      (
        await admin('POST', '/admin/schema', {
          action: 'createTable',
          table: 'Device',
          columns: [
            { name: 'endpoint', type: 'String' },
            { name: 'enabled', type: 'Boolean' }
          ],
          indexes: [{ fields: ['endpoint'], unique: true }]
        })
      ).status
    ).toBe(200);
    expect((await admin('POST', '/admin/schema', { action: 'addColumn', table: '_User', column: { name: 'nickname', type: 'String' } })).status).toBe(200);

    // Mail goes to a list, so a test can read the code or the link a person would read.
    service.getMailerForTesting()!.setTransportForTesting({
      sendMail: async (opts: Record<string, unknown>) => {
        mails.push({ to: String(opts.to), text: String(opts.text) });
      }
    });
    expect(
      (await admin('PUT', '/admin/email/config', { baseUrl: base, enabled: true, smtp: { host: 'smtp.test', port: 587, secure: false, username: 'u' }, fromAddress: 'noreply@test' }))
        .status
    ).toBe(200);
    expect(
      (await admin('PUT', '/admin/auth', { emailCode: { enabled: true, allowSignup: true }, magicLink: { enabled: true, allowSignup: true }, redirectAllowList: ['https://game.example'] }))
        .status
    ).toBe(200);
  });

  const mails: { to: string; text: string }[] = [];
  async function mailTo(address: string, before: number): Promise<string> {
    for (let i = 0; i < 200; i++) {
      const m = mails.slice(before).find((x) => x.to === address);
      if (m) return m.text;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`no mail reached ${address}`);
  }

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

  it('signs in with an emailed code; the user carries no sign-in bookkeeping', async () => {
    const { c } = client();
    const before = mails.length;
    await c.auth.requestEmailCode('Fay@Example.test');
    const code = (/\b(\d{6})\b/.exec(await mailTo('fay@example.test', before)) as RegExpExecArray)[1];
    const fay = await c.auth.verifyEmailCode('fay@example.test', code);
    expect(fay.email).toBe('fay@example.test');
    expect(fay).not.toHaveProperty('authOutcome');
    expect(fay).not.toHaveProperty('sessionToken');
    expect(c.auth.user?.id).toBe(fay.id);
    await expect(c.auth.verifyEmailCode('fay@example.test', '000000')).rejects.toBeInstanceOf(NodegxError);
  });

  it('a magic link comes back to the game with ?nodegx_auth=, and completeSignIn makes the session', async () => {
    const { c } = client();
    const before = mails.length;
    await c.auth.requestMagicLink('gus@example.test', 'https://game.example/play?level=3');
    const link = (/(http\S+\/auth\/magic-link\/callback\?token=[^\s"<]+)/.exec(await mailTo('gus@example.test', before)) as RegExpExecArray)[1];
    const token = new URL(link).searchParams.get('token') as string;
    const back = await fetch(`${base}/auth/magic-link/callback`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `token=${encodeURIComponent(token)}`,
      redirect: 'manual'
    });
    const landing = back.headers.get('location') as string;
    expect(landing).toMatch(/^https:\/\/game\.example\/play\?level=3&nodegx_auth=/);
    const gus = await c.auth.completeSignIn(landing);
    expect(gus?.email).toBe('gus@example.test');
    expect(c.auth.user?.id).toBe(gus?.id);
    // The code is single-use, and an address without one is no sign-in.
    await expect(createClient({ url: base, session: memorySession() }).auth.completeSignIn(landing)).rejects.toBeInstanceOf(NodegxError);
    expect(await c.auth.completeSignIn('https://game.example/play')).toBeNull();
    // A refused sign-in comes back as words.
    await expect(c.auth.completeSignIn('https://game.example/play?nodegx_auth_error=Sign-in+was+cancelled')).rejects.toMatchObject({ message: 'Sign-in was cancelled' });
    // A provider sign-in starts at the backend's own address; nothing is fetched to build it.
    expect(c.auth.signInWith('github', { redirect: 'https://game.example/play', go: false })).toBe(
      `${base}/oauth/github/start?redirect=${encodeURIComponent('https://game.example/play')}`
    );
  });

  it('updateMe changes the signed-in person\'s own fields, here and on the backend', async () => {
    const { c } = client();
    await c.auth.logIn('ada', 'pw-ada');
    const me = await c.auth.updateMe({ nickname: 'the countess' });
    expect(me.nickname).toBe('the countess');
    expect(c.auth.user?.nickname).toBe('the countess');
    expect((await c.auth.me())?.nickname).toBe('the countess');
    const { c: nobody } = client();
    await expect(nobody.auth.updateMe({ nickname: 'x' })).rejects.toMatchObject({ signedOut: true });
  });

  it('count, and an update guarded by what the row still holds (409 when it moved)', async () => {
    const { c } = client();
    await c.auth.logIn('ada', 'pw-ada');
    const scores = c.records<Score>('Score');
    expect(await scores.count({ level: 99 })).toBe(23);
    expect(await scores.count({ player: 'nobody' })).toBe(0);
    const row = (await scores.first({ where: { player: 'ada' } })) as Score;
    await expect(scores.update(row.id, { points: 43 }, { ifMatch: { points: 42 } })).resolves.toMatchObject({ points: 43 });
    const err = await scores.update(row.id, { points: 99 }, { ifMatch: { points: 42 } }).catch((e) => e);
    expect(err).toBeInstanceOf(NodegxError);
    expect(err.status).toBe(409);
    expect((await scores.get(row.id)).points).toBe(43);
  });

  it('files: upload, a signed address that serves the bytes, private to its uploader, and remove', async () => {
    const { c } = client();
    await c.auth.logIn('ada', 'pw-ada');
    const shown = await c.files.upload('save.txt', 'level 3, 42 points');
    expect(shown.name).toMatch(/save\.txt$/);
    expect(shown.size).toBe(18);
    expect(await (await fetch(shown.url)).text()).toBe('level 3, 42 points');

    const hidden = await c.files.upload('secret.bin', new Uint8Array([1, 2, 3, 4]), { private: true });
    expect((await fetch(hidden.url)).status).toBe(403);
    const signed = await c.files.url(hidden.name);
    expect(signed.expiresAt).toMatch(/^\d{4}-/);
    expect(Buffer.from(await (await fetch(signed.url)).arrayBuffer())).toEqual(Buffer.from([1, 2, 3, 4]));
    const { c: bob } = client();
    await bob.auth.logIn('bob', 'pw-bob');
    await expect(bob.files.url(hidden.name)).rejects.toMatchObject({ status: 403 });

    const { c: visitor } = client();
    await expect(visitor.files.upload('x.txt', 'no')).rejects.toBeInstanceOf(NodegxError);
    await expect(bob.files.remove(hidden.name)).rejects.toMatchObject({ status: 403 });
    await c.files.remove(hidden.name);
    await expect(c.files.url(hidden.name)).rejects.toMatchObject({ status: 404 });
  });

  /**
   * AC2: what each hand-written client does (the backend audit, appendix A), as one call. Admin operations
   * (lib.mjs's `ensureUser`, `ensureRole`, `mintKey`; vh-learning-hub's master-key `data`) are not here on purpose:
   * the client takes no admin credential (BOS-001 §2, "Never in it").
   */
  it('the hand-written clients\' operations are one call each (AC2)', async () => {
    const { c: owner } = client();
    const ownerUser = await owner.auth.logIn('ada', 'pw-ada');
    const keyed = await admin('POST', '/admin/keys', { name: 'review', scopes: ['classes:*', 'functions:echo'], actsAsUserId: ownerUser.id });
    expect(keyed.status).toBe(201);
    // hub.py: Hub(url, key) with a User-Agent of its own (Cloudflare's error 1010).
    const hub = createClient({ url: base, key: String(keyed.json.secret), session: memorySession(), headers: { 'User-Agent': 'money-printer-review/1' } });
    // hub.py rows(collection, where, keys): every row, 1000 a page
    const rows = await hub.records<Score>('Score').all({ where: { level: 99 }, keys: ['points'] });
    expect(rows.length).toBe(23);
    // hub.py function(name, body)
    await expect(hub.functions.call('echo', { day: '2026-12-11' })).resolves.toEqual({});
    // hub.py create / update / upsert(collection, key_field, row)
    const made = await hub.records<Score>('Score').create({ player: 'hub-site', points: 1 });
    await expect(hub.records<Score>('Score').update(made.id, { points: 2 })).resolves.toMatchObject({ points: 2 });
    await expect(hub.records<Score>('Score').upsert('player', { player: 'hub-site', points: 3 })).resolves.toMatchObject({ upsert: 'updated' });

    // lib.mjs call(method, path, { auth: { session } }) and { auth: { key } }: the same client, a session or a key.
    await expect(owner.records<Score>('Score').first({ where: { player: 'hub-site' } })).resolves.toMatchObject({ points: 3 });

    // Hearth todo.ts: query (a POST that carries a GET, with where/order/limit), create, update, and 209 = signed out.
    const todo = owner.records<Score>('Score');
    const q = await todo.find({ where: { level: 99 }, order: '-points', limit: 1000 });
    expect(q[0].points).toBe(22);
    const t = await todo.create({ player: 'hearth-task', points: 0 });
    await expect(todo.update(t.id, { points: 1 })).resolves.toMatchObject({ points: 1 });
    // (209 → signedOut and the stored session cleared: the test 'a session the backend no longer knows' above.)

    // reminders.js save(): a GET for the device's row, then a PUT or a POST, by hand. Now one upsert by the endpoint.
    const device = owner.records('Device');
    await expect(device.upsert('endpoint', { endpoint: 'https://push.example/1', enabled: true })).resolves.toMatchObject({ upsert: 'created' });
    await expect(device.upsert('endpoint', { endpoint: 'https://push.example/1', enabled: false })).resolves.toMatchObject({ upsert: 'updated' });
    expect(await device.count({ endpoint: 'https://push.example/1' })).toBe(1);

    // vh-learning-hub admin-client: as(session, …) is a client with that session; countOf and all are count and all.
    expect(await owner.records<Score>('Score').count({ level: 99 })).toBe(23);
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
    const err = await c.functions.call<never>('x').catch((e: NodegxError) => e);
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
