/**
 * P138 BOS-002 — a workflow a signed-in person can call.
 *
 * Plain code needs server logic ("submit my score and keep my best"). A workflow marked `callable: true` answers
 * `POST /functions/<id>` where no graph function has the name, as the person who called it:
 *
 *   AC1 — a callable workflow (find the caller's row, branch, update or create, return) runs through the route with a
 *         session; the answer is its `return`, as `{ result }`.
 *   AC2 — its `functions` rule refuses a signed-out caller and a key not scoped to it, with the same status and code a
 *         graph function gets; its rate limit applies.
 *   AC3 — a record step acts as the caller: another player cannot change the first player's row through it. The
 *         security file's `runAs: "system"` is the one way to act as the app.
 *   AC4 — a name used by a graph function and a callable workflow is refused at write time, both ways, naming both.
 *   AC5 — `@nodegx/client`'s `functions.call` reaches it unchanged.
 *   AC6 — the mutants (every workflow callable; the rule not applied; the run as the app by default) each turn a test
 *         here red: the non-callable workflow's 404, the signed-out refusal, and the other player's refusal.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';
import { createClient, memorySession, NodegxError } from '../../nodegx-client/src/index';

jest.setTimeout(120000);

const POLICY = {
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' },
    creatorOwns: true
  },
  collections: {
    Score: {
      permissions: { find: 'public', get: 'public', create: 'authenticated', update: 'creator', delete: 'nobody' },
      creatorOwns: false
    }
  },
  functions: {
    // The opt-in: this one acts as the app, so whoever may call it may change any row it names.
    'reset-score': { call: 'authenticated', runAs: 'system' },
    // A tight budget, to see a callable workflow spend its own bucket.
    'ping-limited': { call: 'authenticated', rateLimit: { ratePerMinute: 1, burst: 2 } }
  },
  files: { upload: 'authenticated', read: 'public', delete: 'nobody' },
  signup: 'public'
};

/** A graph function that needs a signed-in caller (Allow Unauthenticated off), to compare refusals with. */
const LOCKED_ECHO = {
  components: [
    {
      name: '/#__cloud__/echo-locked',
      nodes: [
        { id: 'req', type: 'noodl.cloud.request', x: 0, y: 0, parameters: {}, ports: [], children: [] },
        { id: 'res', type: 'noodl.cloud.response', x: 0, y: 200, parameters: {}, ports: [], children: [] }
      ],
      connections: [{ sourceId: 'req', sourcePort: 'receive', targetId: 'res', targetPort: 'send' }],
      roots: []
    }
  ],
  settings: {},
  metadata: {}
};

/** "Submit my score and keep my best": the shape BOS-002 AC1 names. */
const SUBMIT_SCORE = {
  id: 'submit-score',
  name: 'Submit a score, keep the best',
  callable: true,
  entry: 'find',
  steps: [
    {
      id: 'find',
      kind: 'find-records',
      params: { table: 'Score', where: [{ field: 'player', op: 'eq', value: { $path: 'caller.id' } }], limit: 1 },
      routes: { empty: ['make'], nonempty: ['better'] }
    },
    { id: 'make', kind: 'create-record', params: { table: 'Score', fields: { player: { $path: 'caller.id' }, points: { $path: 'body.points' } } }, next: ['made'] },
    { id: 'made', kind: 'return', params: { value: { best: { $path: 'body.points' }, outcome: 'first', email: { $path: 'caller.email' } } } },
    {
      id: 'better',
      kind: 'branch',
      params: { condition: { left: { $path: 'body.points' }, op: 'gt', right: { $path: 'upstream.find.first.points' } } },
      routes: { ontrue: ['raise'], onfalse: ['kept'] }
    },
    { id: 'raise', kind: 'update-record', params: { table: 'Score', record: { $path: 'upstream.find.first' }, fields: { points: { $path: 'body.points' } } }, next: ['raised'] },
    { id: 'raised', kind: 'return', params: { value: { best: { $path: 'body.points' }, outcome: 'raised' } } },
    { id: 'kept', kind: 'return', params: { value: { best: { $path: 'upstream.find.first.points' }, outcome: 'kept' } } }
  ]
};

/** Sets the points of the row the body names: the door a cheat would try with someone else's row id. */
const setScore = (id: string) => ({
  id,
  callable: true,
  entry: 'set',
  steps: [
    { id: 'set', kind: 'update-record', params: { table: 'Score', record: { $path: 'body.row' }, fields: { points: { $path: 'body.points' } } }, next: ['done'] },
    { id: 'done', kind: 'return', params: { value: 'set' } }
  ]
});

describe('BOS-002 — a workflow a signed-in person can call', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  let adminToken: string;

  const raw = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + p, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };
  const admin = (method: string, p: string, body?: unknown) => raw(method, p, body, { authorization: `Bearer ${adminToken}` });
  const player = async (username: string) => {
    const c = createClient({ url: base, session: memorySession() });
    const user = await c.auth.signUp({ username, password: `pw-${username}`, email: `${username}@example.test` });
    return { c, user };
  };

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-bos002-'));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(POLICY));
    fs.mkdirSync(path.join(dataDir, 'workflows'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'workflows', 'main.workflow.json'), JSON.stringify(LOCKED_ECHO));
    service = new BackendService({ dataDir, port: 0, backendId: 'bos002', backendName: 'BOS-002' });
    const started = await service.start();
    base = started.listen.url;
    expect(started.security.enforced).toBe(true);
    adminToken = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf-8')).adminToken;
    expect(
      (
        await admin('POST', '/admin/schema', {
          action: 'createTable',
          table: 'Score',
          columns: [
            { name: 'player', type: 'String' },
            { name: 'points', type: 'Number' }
          ],
          indexes: [{ fields: ['player'], unique: true }]
        })
      ).status
    ).toBe(200);
    for (const def of [
      SUBMIT_SCORE,
      setScore('set-score'),
      setScore('reset-score'),
      { id: 'ping-limited', callable: true, entry: 'r', steps: [{ id: 'r', kind: 'return', params: { value: 'pong' } }] },
      // Not callable: a schedule's or a webhook's workflow is not a door.
      { id: 'nightly', entry: 'r', steps: [{ id: 'r', kind: 'return', params: { value: 'ran' } }] }
    ]) {
      const made = await admin('POST', '/admin/workflow-defs', def);
      if (made.status !== 201) throw new Error(`${def.id} refused: ${JSON.stringify(made.json)}`);
    }
  });

  afterAll(async () => {
    await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('AC1: a signed-in call runs the workflow as the caller and answers its return; the best is kept', async () => {
    const { c, user } = await player('ada');
    expect(await c.functions.call('submit-score', { points: 10 })).toEqual({ best: 10, outcome: 'first', email: 'ada@example.test' });
    expect(await c.functions.call('submit-score', { points: 7 })).toEqual({ best: 10, outcome: 'kept' });
    expect(await c.functions.call('submit-score', { points: 15 })).toEqual({ best: 15, outcome: 'raised' });
    const rows = await c.records('Score').find({ where: { player: user.id } });
    expect(rows.map((r) => r.points)).toEqual([15]);
    // The row is the caller's own: made with their session, so `update: 'creator'` lets them change it directly too.
    await expect(c.records('Score').update(rows[0].id, { points: 16 })).resolves.toMatchObject({ points: 16 });
  });

  it('AC2: a signed-out caller and a key not scoped to it are refused exactly as a graph function refuses them', async () => {
    const anon = await raw('POST', '/functions/submit-score', { points: 1 });
    const anonGraph = await raw('POST', '/functions/echo-locked', {});
    expect(anon.status).toBe(anonGraph.status);
    expect(anon.json.code).toBe(anonGraph.json.code);
    expect(anon.status).toBeGreaterThanOrEqual(401);

    const minted = await admin('POST', '/admin/keys', { name: 'other-fn', scopes: ['functions:echo-locked'] });
    expect(minted.status).toBe(201);
    const bearer = { authorization: `Bearer ${String(minted.json.secret)}` };
    const keyed = await raw('POST', '/functions/submit-score', { points: 1 }, bearer);
    const keyedGraph = await raw('POST', '/functions/echo-locked', {}, { authorization: `Bearer ${String((await admin('POST', '/admin/keys', { name: 'other-fn-2', scopes: ['functions:submit-score'] })).json.secret)}` });
    expect(keyed.status).toBe(403);
    expect(keyed.status).toBe(keyedGraph.status);
    expect(keyed.json.code).toBe(keyedGraph.json.code);
    expect(String(keyed.json.error)).toMatch(/cannot call "submit-score"/);
  });

  it('AC2: a key scoped to the workflow and bound to a person calls it as that person', async () => {
    const { user } = await player('kit');
    const minted = await admin('POST', '/admin/keys', { name: 'kit-script', scopes: ['functions:submit-score'], actsAsUserId: user.id });
    const script = createClient({ url: base, key: String(minted.json.secret), session: memorySession() });
    expect(await script.functions.call('submit-score', { points: 3 })).toMatchObject({ best: 3, outcome: 'first', email: 'kit@example.test' });
    const rows = await script.records('Score').find({ where: { player: user.id } }).catch(() => null);
    // The key has no classes scope: it reached the row only through the workflow.
    expect(rows).toBeNull();
  });

  it('AC2: its own rate limit is spent like a graph function\'s', async () => {
    const { c } = await player('rae');
    const fast = createClient({ url: base, session: memorySession(), retries: 0 });
    await fast.auth.logIn('rae', 'pw-rae');
    expect(await fast.functions.call('ping-limited')).toBe('pong');
    expect(await fast.functions.call('ping-limited')).toBe('pong');
    await expect(fast.functions.call('ping-limited')).rejects.toMatchObject({ status: 429 });
    expect(c.auth.user).not.toBeNull();
  });

  it('AC3: a record step acts as the caller; another player cannot change the first player\'s row through it', async () => {
    const { c: ada } = await player('ada2');
    const mine = await ada.records('Score').create({ player: 'ada2-row', points: 50 });
    const { c: bob } = await player('bob');
    const err = await bob.functions.call<never>('set-score', { row: mine.id, points: 0 }).catch((e: NodegxError) => e);
    expect(err).toBeInstanceOf(NodegxError);
    expect(err.status).toBe(400);
    expect(err.message).toMatch(/acted as the person who called the workflow/);
    expect((await ada.records('Score').get(mine.id)).points).toBe(50);
    // Its owner may, through the same door.
    expect(await ada.functions.call('set-score', { row: mine.id, points: 51 })).toBe('set');
    expect((await ada.records('Score').get(mine.id)).points).toBe(51);
  });

  it('AC3: runAs "system" in the security file is the one way a call acts as the app', async () => {
    const { c: ada } = await player('ada3');
    const mine = await ada.records('Score').create({ player: 'ada3-row', points: 5 });
    const { c: bob } = await player('bob3');
    expect(await bob.functions.call('reset-score', { row: mine.id, points: 0 })).toBe('set');
    expect((await ada.records('Score').get(mine.id)).points).toBe(0);
    // And the workflow cannot claim it for itself.
    const claimed = await admin('POST', '/admin/workflow-defs', { ...setScore('sneaky'), ignorePrivacyRules: true });
    expect(claimed.status).toBe(400);
    expect(String(claimed.json.error)).toMatch(/runAs.*system.*nodegx\.security\.json/);
  });

  it('AC4: a name used by a graph function and a callable workflow is refused at write time, both ways', async () => {
    const wf = await admin('POST', '/admin/workflow-defs', { ...setScore('echo-locked') });
    expect(wf.status).toBe(400);
    expect(String(wf.json.error)).toMatch(/workflow "echo-locked" is callable.*cloud function called "echo-locked".*bundle "main"/);
    // Not callable, the same id is fine: it is no door.
    expect((await admin('POST', '/admin/workflow-defs', { id: 'echo-locked', entry: 'r', steps: [{ id: 'r', kind: 'return', params: { value: 1 } }] })).status).toBe(201);

    const bundle = JSON.parse(JSON.stringify(LOCKED_ECHO));
    bundle.components[0].name = '/#__cloud__/submit-score';
    const fn = await admin('PUT', '/admin/workflows/other', bundle);
    expect(fn.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(fn.json)).toMatch(/the function \\"submit-score\\" would share POST \/functions\/submit-score with the callable workflow/);
  });

  it('AC6: a workflow not marked callable is no door (404); a graph function still answers its own name', async () => {
    const { c } = await player('dee');
    const err = await c.functions.call<never>('nightly').catch((e: NodegxError) => e);
    expect(err).toBeInstanceOf(NodegxError);
    expect(err.status).toBe(404);
    await expect(c.functions.call('echo-locked')).resolves.toEqual({});
  });

  it('AC5: @nodegx/client reaches it unchanged, and a failing step comes back in its own words', async () => {
    const { c } = await player('eve');
    await expect(c.functions.call('set-score', { row: 'no-such-row', points: 1 })).rejects.toMatchObject({ name: 'NodegxError', status: 400 });
  });
});
