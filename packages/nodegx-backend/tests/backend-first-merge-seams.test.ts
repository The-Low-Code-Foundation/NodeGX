/**
 * The seams the backend-first merge (2026-12-11) made, where two streams built apart now meet:
 *
 *   1. P139 × P140 — the inbox is a back-office page: an `approver` signs in to the dashboard and whoami lists
 *      "Waiting for you" and nothing else.
 *   2. P138 × P139 — a workflow a signed-in person calls (BOS-002) that asks a person (`propose`) answers 202 with the
 *      proposal it waits on, and the decision finishes the run AS THAT CALLER: never as the app. Without the caller in
 *      the snapshot the resumed record step fell back to the workflow's `ignorePrivacyRules` (true by default) and
 *      wrote past the rules.
 *   3. The snapshot keeps who called, never their session token: no file in the data folder holds it.
 *   4. `runAs: "system"` still finishes as the app after a decision (the caller's `asApp` is carried too).
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';

jest.setTimeout(120000);

const POLICY = {
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' },
    creatorOwns: true
  },
  collections: {
    // Nobody but the app writes prizes: a person's own session is refused, so a row here proves the app wrote it.
    Prize: { permissions: { find: 'public', get: 'public', create: 'nobody', update: 'nobody', delete: 'nobody' }, creatorOwns: false }
  },
  functions: {
    'claim-prize': { call: 'authenticated' },
    'grant-prize': { call: 'authenticated', runAs: 'system' }
  },
  files: { upload: 'authenticated', read: 'public', delete: 'nobody' },
  signup: 'public'
};

/** Ask a person, then write a Prize row for the caller. */
const askThenWrite = (id: string) => ({
  id,
  callable: true,
  entry: 'ask',
  steps: [
    {
      id: 'ask',
      kind: 'propose',
      params: { title: 'Give a prize', reason: 'A player asked', values: { points: { $path: 'body.points' } } },
      routes: { approved: ['write'], rejected: ['no'] }
    },
    {
      id: 'write',
      kind: 'create-record',
      params: { table: 'Prize', fields: { player: { $path: 'caller.id' }, points: { $path: 'previous.values.points' } } },
      next: ['done']
    },
    { id: 'done', kind: 'return', params: { value: 'written' } },
    { id: 'no', kind: 'return', params: { value: 'refused' } }
  ]
});

describe('backend-first merge seams', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  let adminToken: string;

  const call = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + p, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as any };
  };
  const admin = (method: string, p: string, body?: unknown) => call(method, p, body, { authorization: `Bearer ${adminToken}` });
  const prizes = async () => (await admin('GET', '/classes/Prize')).json.results as Array<Record<string, unknown>>;

  let player: { id: string; token: string };
  let approver: { token: string };

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-bf-merge-'));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(POLICY));
    service = new BackendService({ dataDir, port: 0, backendId: 'bfmerge', backendName: 'Backend-first merge' });
    const started = await service.start();
    base = started.listen.url;
    expect(started.security.enforced).toBe(true);
    adminToken = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf-8')).adminToken;

    const made = await admin('POST', '/admin/schema', {
      action: 'createTable',
      table: 'Prize',
      columns: [
        { name: 'player', type: 'String' },
        { name: 'points', type: 'Number' }
      ]
    });
    expect(made.status).toBe(200);
    for (const def of [askThenWrite('claim-prize'), askThenWrite('grant-prize')]) {
      const saved = await admin('POST', '/admin/workflow-defs', def);
      if (saved.status !== 201) throw new Error(`${def.id} refused: ${JSON.stringify(saved.json)}`);
    }

    const signup = await call('POST', '/users', { username: 'ada', password: 'pw-ada-123456', email: 'ada@example.test' });
    expect(signup.status).toBe(201);
    player = { id: signup.json.objectId, token: signup.json.sessionToken };

    const appr = await admin('POST', '/admin/users', { username: 'ali', email: 'ali@example.test', password: 'pw-ali-123456', roles: ['approver'] });
    expect([appr.status, appr.json && appr.json.error]).toEqual([201, undefined]);
    const login = await call('POST', '/login', { username: 'ali', password: 'pw-ali-123456' });
    expect(login.status).toBe(200);
    approver = { token: login.json.sessionToken };
  });

  afterAll(async () => {
    if (service) await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('1: an approver signs in to the back office and sees the inbox, and only the inbox', async () => {
    const login = await call('POST', '/_admin/login', { email: 'ali@example.test', password: 'pw-ali-123456' });
    expect([login.status, login.json.access]).toEqual([200, 'staff']);
    const who = await call('GET', '/_admin/whoami', undefined, { 'x-parse-session-token': login.json.sessionToken });
    expect(who.status).toBe(200);
    expect(who.json.office).toEqual({ pages: [{ id: 'inbox', label: 'Waiting for you' }], collections: {} });
    // ...and an operator page stays shut to them.
    expect((await call('GET', '/admin/workflow-defs', undefined, { 'x-parse-session-token': login.json.sessionToken })).status).toBeGreaterThanOrEqual(401);
  });

  it('2 + 3: a called workflow that asks a person answers 202; the decision finishes it as the caller, never as the app', async () => {
    const asked = await call('POST', '/functions/claim-prize', { points: 50 }, { 'x-parse-session-token': player.token });
    expect(asked.status).toBe(202);
    expect(asked.json.result).toBeNull();
    const proposalId = asked.json.waiting.proposalId as string;
    expect(typeof proposalId).toBe('string');

    // 3: the proposal row keeps who called, never their session token (the sessions table holds it, as it should).
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(dataDir, 'data', 'local.db'), { readOnly: true });
    try {
      const rows = db.prepare('SELECT * FROM "_Proposal"').all() as Array<Record<string, unknown>>;
      expect(rows.length).toBe(1);
      const text = JSON.stringify(rows);
      expect(text).toContain(player.id);
      expect(text).not.toContain(player.token);
    } finally {
      db.close();
    }

    const decided = await call('POST', `/proposals/${proposalId}/decide`, { decision: 'approve' }, { 'x-parse-session-token': approver.token });
    expect(decided.status).toBe(200);
    // As the caller, `create: nobody` refuses the write: the run does not finish as written...
    expect(decided.json.run.status).not.toBe('success');
    // ...and no row was written past the rules (the defect: the resumed run wrote it as the app).
    expect(await prizes()).toEqual([]);
  });

  it('4: a function whose rule says runAs "system" still finishes as the app after the decision', async () => {
    const asked = await call('POST', '/functions/grant-prize', { points: 7 }, { 'x-parse-session-token': player.token });
    expect(asked.status).toBe(202);
    const decided = await call('POST', `/proposals/${asked.json.waiting.proposalId}/decide`, { decision: 'approve' }, { 'x-parse-session-token': approver.token });
    expect(decided.status).toBe(200);
    expect(decided.json.run.status).toBe('success');
    expect(decided.json.run.output).toBe('written');
    const rows = await prizes();
    expect(rows.map((r) => [r.player, r.points])).toEqual([[player.id, 7]]);
  });
});
