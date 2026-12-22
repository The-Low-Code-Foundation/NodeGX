/**
 * OVN1212-PROPOSEPAGELESS — `@nodegx/client`'s `proposals` against a real, locked backend: the inbox a `propose`
 * workflow step fills, read and decided from plain code with a person's own session (P139's three routes).
 *
 * The people: `cafe` is in `approver` (the step's default deciders); `boss` is in `manager`, the deciders of a second
 * workflow; `passer` is signed in and in neither; a visitor is not signed in. None is an admin. What each may see and
 * decide is the backend's (`ProposalService`); the client only carries the session and says the refusal in its words.
 *
 * Also graded here, because the client's paging stands on it: W3-PROPOSALPAGEBLIND, `limit` and `skip` count the
 * proposals the CALLER may see (the last test: before the fix, more than 200 of another role's proposals hid a
 * decider's own).
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';
import { createClient, memorySession, NodegxError, type Client, type Proposal } from '../../nodegx-client/src/index';

jest.setTimeout(180000);

const POLICY = {
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' },
    creatorOwns: true
  },
  collections: {},
  functions: {},
  files: { upload: 'authenticated', read: 'public', delete: 'authenticated' },
  signup: 'public'
};

/** A price change a person decides; only `price` may be edited. */
const flow = (id: string, deciders?: string[]) => ({
  id,
  entry: 'ask',
  steps: [
    {
      id: 'ask',
      kind: 'propose',
      params: {
        title: 'Change the price',
        reason: 'The supplier put it up',
        values: { item: { $path: 'body.item' }, price: { $path: 'body.price' } },
        editable: ['price'],
        ...(deciders ? { deciders } : {})
      },
      routes: { approved: ['set'], rejected: ['keep'] }
    },
    { id: 'set', kind: 'transform', params: { output: { item: { $path: 'previous.values.item' }, price: { $path: 'previous.values.price' } } } },
    { id: 'keep', kind: 'transform', params: { output: { kept: true } } }
  ]
});

describe('OVN1212-PROPOSEPAGELESS — @nodegx/client proposals against a locked backend', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  let adminToken: string;
  let cafe: Client;
  let boss: Client;
  let passer: Client;
  const ids: Record<string, string> = {};

  const admin = async (method: string, p: string, body?: unknown) => {
    const res = await fetch(base + p, {
      method,
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as any };
  };
  const propose = async (workflow: string, item: string, price: number): Promise<string> => {
    const ran = await admin('POST', `/admin/workflow-defs/${workflow}/run`, { item, price });
    expect(ran.json.run.status).toBe('waiting');
    return ran.json.run.waitingOn.proposalId as string;
  };
  const person = async (name: string, role?: string): Promise<Client> => {
    const c = createClient({ url: base, session: memorySession() });
    const me = await c.auth.signUp({ username: name, password: `pw-${name}-1234` });
    ids[name] = me.id;
    if (role) expect((await admin('POST', `/admin/roles/${role}/users`, { userId: me.id })).status).toBe(200);
    return c;
  };
  const refusal = async (p: Promise<unknown>): Promise<NodegxError> => {
    const e = await p.then(
      () => null,
      (x) => x
    );
    expect(e).toBeInstanceOf(NodegxError);
    return e as NodegxError;
  };

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-w3-proposals-'));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(POLICY));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    service = new BackendService({ dataDir, port: 0, backendId: 'w3prop', backendName: 'W3 proposals' });
    const started = await service.start();
    base = started.listen.url;
    expect(started.security.enforced).toBe(true);
    adminToken = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf-8')).adminToken;
    expect((await admin('POST', '/admin/roles', { name: 'manager' })).status).toBeLessThan(300);
    expect((await admin('POST', '/admin/workflow-defs', flow('price'))).status).toBe(201);
    expect((await admin('POST', '/admin/workflow-defs', flow('big-price', ['manager']))).status).toBe(201);
    cafe = await person('cafe', 'approver');
    boss = await person('boss', 'manager');
    passer = await person('passer');
    // Roles are read when the session is made, so sign in again now that the roles are given.
    await cafe.auth.logIn('cafe', 'pw-cafe-1234');
    await boss.auth.logIn('boss', 'pw-boss-1234');
  });

  afterAll(async () => {
    if (service) await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('the signed-in approver lists what waits for them, reads one, and edits it: the run finishes with the edited value', async () => {
    const id = await propose('price', 'flat white', 3.2);
    const other = await propose('big-price', 'espresso machine', 4000);

    const waiting = await cafe.proposals.list();
    expect(waiting.map((p) => p.id)).toContain(id);
    // The manager's proposal is not this person's to see.
    expect(waiting.map((p) => p.id)).not.toContain(other);

    const one = await cafe.proposals.get(id);
    expect(one).toMatchObject({ id, status: 'waiting', title: 'Change the price', reason: 'The supplier put it up', values: { item: 'flat white', price: 3.2 }, deciders: ['approver'], editable: ['price'] });
    expect(typeof one.createdAt).toBe('string');
    // The run's continuation never leaves the backend.
    expect('snapshot' in one).toBe(false);

    const decided = await cafe.proposals.edit(id, { price: 3.4 }, { note: 'Milk went up' });
    expect(decided.run).toMatchObject({ status: 'success', output: { item: 'flat white', price: 3.4 } });
    expect(decided.proposal).toMatchObject({ status: 'approved', decision: { decision: 'approved', edited: true, note: 'Milk went up', values: { item: 'flat white', price: 3.4 }, decidedBy: { kind: 'user', userId: ids.cafe } } });

    expect((await cafe.proposals.list()).map((p) => p.id)).not.toContain(id);
    expect((await cafe.proposals.list({ status: 'approved' })).map((p) => p.id)).toContain(id);
    expect((await cafe.proposals.get(id)).decision?.decidedAt).toBe(decided.proposal.decision?.decidedAt);
  });

  it('approve runs the rest as proposed; reject takes the other route; a second decision is the backend’s 409', async () => {
    const yes = await propose('price', 'cortado', 3);
    const no = await propose('price', 'mocha', 9);

    const approved = await cafe.proposals.approve(yes);
    expect(approved.run).toMatchObject({ status: 'success', output: { item: 'cortado', price: 3 } });
    expect(approved.proposal.decision).toMatchObject({ decision: 'approved', edited: false });

    const rejected = await cafe.proposals.reject(no, { note: 'Too dear' });
    expect(rejected.run).toMatchObject({ status: 'success', output: { kept: true } });
    expect(rejected.proposal).toMatchObject({ status: 'rejected', decision: { decision: 'rejected', note: 'Too dear' } });

    const again = await refusal(cafe.proposals.approve(no));
    expect(again.status).toBe(409);
    expect(again.message).toContain('already rejected');
  });

  it('wait: false answers once the rest of the workflow has started', async () => {
    const id = await propose('price', 'latte', 3.5);
    const decided = await cafe.proposals.approve(id, { wait: false });
    expect(decided.run).toMatchObject({ started: true });
    expect(typeof decided.run?.executionId).toBe('string');
  });

  it('the rules stay in the backend: an edit the step did not open, a person outside the deciders, a visitor', async () => {
    const id = await propose('price', 'tea', 2);

    const frozen = await refusal(cafe.proposals.edit(id, { item: 'coffee' }));
    expect(frozen.status).toBe(400);
    expect(frozen.message).toContain('"item" may not be changed');
    const unknown = await refusal(cafe.proposals.edit(id, { size: 'large' }));
    expect(unknown.status).toBe(400);

    // Signed in, in no deciding role: sees none, reads none, decides none.
    expect(await passer.proposals.list()).toEqual([]);
    expect((await refusal(passer.proposals.get(id))).status).toBe(403);
    const stranger = await refusal(passer.proposals.approve(id));
    expect(stranger.status).toBe(403);
    expect(stranger.message).toContain('"approver"');
    // In ANOTHER deciding role: the same.
    expect((await refusal(boss.proposals.reject(id))).status).toBe(403);

    // Nobody signed in: 401 in the backend's words, on each call.
    const visitor = createClient({ url: base, session: memorySession() });
    for (const call of [visitor.proposals.list(), visitor.proposals.get(id), visitor.proposals.approve(id)]) {
      const e = await refusal(call);
      expect(e.status).toBe(401);
      expect(e.message).toContain('Sign in');
    }
    expect((await refusal(cafe.proposals.get('no-such-proposal'))).status).toBe(404);

    // After every refusal it still waits, as proposed.
    expect(await cafe.proposals.get(id)).toMatchObject({ status: 'waiting', values: { item: 'tea', price: 2 } });
  });

  it('a session the backend no longer knows is "signed out" (209): the stored session is cleared and nothing is decided', async () => {
    const id = await propose('price', 'scone', 2.5);
    const store = memorySession();
    store.set({ token: 'r:not-a-real-session', user: { id: 'x', username: 'old' } });
    const gone = createClient({ url: base, session: store });

    const e = await refusal(gone.proposals.approve(id));
    expect(e.signedOut).toBe(true);
    expect(e.code).toBe(209);
    expect(store.get()).toBeNull();
    expect((await cafe.proposals.get(id)).status).toBe('waiting');
  });

  it('a script with a key bound to a person, made with "may approve", decides as that person; an unbound key decides nothing', async () => {
    const id = await propose('price', 'bun', 1.5);
    const bound = await admin('POST', '/admin/keys', { name: 'w3-cafe-bot', scopes: ['classes:read'], actsAsUserId: ids.cafe, mayApprove: true });
    const unticked = await admin('POST', '/admin/keys', { name: 'w3-cafe-reader', scopes: ['classes:read'], actsAsUserId: ids.cafe });
    const loose = await admin('POST', '/admin/keys', { name: 'w3-loose-bot', scopes: ['classes:read'] });
    expect(typeof bound.json.secret).toBe('string');

    const nobody = createClient({ url: base, key: loose.json.secret, session: memorySession() });
    const refused = await refusal(nobody.proposals.approve(id));
    expect(refused.status).toBe(403);
    expect(refused.message).toContain('a person does');

    // P144 CHA-005 (Richard, 2026-12-22): a key decides only when "may approve" was ticked as it was made.
    const reader = createClient({ url: base, key: unticked.json.secret, session: memorySession() });
    expect((await reader.proposals.list()).map((p) => p.id)).toContain(id);
    expect(await refusal(reader.proposals.approve(id))).toMatchObject({ status: 403 });

    const script = createClient({ url: base, key: bound.json.secret, session: memorySession() });
    expect((await script.proposals.list()).map((p) => p.id)).toContain(id);
    const decided = await script.proposals.approve(id);
    expect(decided.proposal.decision?.decidedBy).toMatchObject({ kind: 'user', userId: ids.cafe, through: { kind: 'key', name: 'w3-cafe-bot' } });
  });

  it('paging counts what the caller may see: 205 of another role’s proposals do not hide or shorten a decider’s pages', async () => {
    // Decide what the tests above left, so the count below is this test's own.
    for (const p of await cafe.proposals.all()) await cafe.proposals.reject(p.id);
    for (const p of await boss.proposals.all()) await boss.proposals.reject(p.id);

    const mine: string[] = [];
    mine.push(await propose('price', 'old-1', 1), await propose('price', 'old-2', 2));
    for (let i = 0; i < 205; i++) await propose('big-price', `machine-${i}`, 1000 + i);
    mine.push(await propose('price', 'new-3', 3), await propose('price', 'new-4', 4), await propose('price', 'new-5', 5));
    const newestFirst = [...mine].reverse();

    // W3-PROPOSALPAGEBLIND: before the fix the default page (200) was read first and filtered after, so `old-1` and
    // `old-2`, behind 205 of the manager's, were never listed for the person who must decide them.
    expect((await cafe.proposals.list()).map((p) => p.id)).toEqual(newestFirst);

    const first = await cafe.proposals.list({ limit: 2 });
    const second = await cafe.proposals.list({ limit: 2, skip: 2 });
    const third = await cafe.proposals.list({ limit: 2, skip: 4 });
    expect([first, second, third].map((page) => page.map((p) => p.id))).toEqual([newestFirst.slice(0, 2), newestFirst.slice(2, 4), newestFirst.slice(4)]);

    const every: Proposal[] = await cafe.proposals.all({}, 2);
    expect(every.map((p) => p.id)).toEqual(newestFirst);

    // The manager's own inbox pages through all 205, three pages of the client's `all`.
    expect((await boss.proposals.all({}, 100)).length).toBe(205);
    expect((await boss.proposals.list({ limit: 5 })).map((p) => p.values.item)).toEqual(['machine-204', 'machine-203', 'machine-202', 'machine-201', 'machine-200']);

    const bad = await refusal(cafe.request('GET', '/proposals?limit=two'));
    expect(bad.status).toBe(400);
  });
});
