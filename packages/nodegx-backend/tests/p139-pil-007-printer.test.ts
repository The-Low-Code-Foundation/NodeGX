/**
 * P139 PIL-007 — Money Printer's decision flow, rebuilt on the `propose` step, over a real BackendService and HTTP.
 *
 * Money Printer built "a person decides" by hand: a `decisions` collection whose `status` moves
 * `proposed → approved | rejected` only for `role:owner` (a `moves` rule), fields frozen once decided, a cloud function
 * the agent proposes through (it always writes "proposed"), two pages with Approve / Reject, and the agent marking an
 * approved decision "done" when it has carried it out. The fixture (`fixtures/pil-007-printer/`, invented data) is
 * the same flow as ONE callable workflow with a `propose` step:
 *
 *   - the agent proposes with its API key (bound to the agent user, role `agent`) through `POST /functions/…`, and is
 *     answered 202 with the proposal it waits on; nothing has happened yet;
 *   - the agent cannot do the thing itself (the rules refuse it a write), cannot see or decide its own proposal;
 *   - the service is RESTARTED between proposing and deciding;
 *   - the owner edits (only the values the step opened) and approves, and the approved route does the thing, as the
 *     app, with the EDITED values; the owner rejects, and nothing is done; through the route the dashboard's inbox
 *     calls and through the kit's `makeProposals` (the MCP leg is in noodl-mcp, the workerd leg a script);
 *   - a stranger, an anonymous caller, a key bound to nobody, and a second decision are refused;
 *   - the outcome is in the app's own `DecisionLog`, which the agent can read (of `_Proposal` it reads only what became of its own).
 *
 * The probes marked GAP measure what the hand-built pattern had and `propose` lacks; the phase README §8 sizes them.
 */
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { promisify } from 'util';

import type { Proposal } from '../src/proposals/ProposalStore';
import type { DecideResult } from '../src/proposals/ProposalService';
import type { WorkflowRunResult } from '../src/workflow/types';
import { BackendService } from '../src/service';

import { request } from './helpers/http';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const fixture = require('./fixtures/pil-007-printer/fixture.js');

jest.setTimeout(90000);

const ADMIN = { authorization: 'Bearer t0k' };
const KIT = path.resolve(__dirname, '../../../dev-docs/tasks/phase-127-the-backend-in-the-open/kit/lib');

type Row = Record<string, unknown> & { objectId: string };

/** Run `body` in a child node with the kit's `makeProposals` and `backend` in scope (what a made editor imports). */
async function kit(body: string, env: Record<string, string>): Promise<{ ok?: any; error?: { status: number; message: string } }> {
  const script = `
    import { makeProposals } from ${JSON.stringify(path.join(KIT, 'proposals.mjs'))};
    import { backend } from ${JSON.stringify(path.join(KIT, 'backend.mjs'))};
    const url = process.env.URL, session = process.env.SESSION || undefined;
    try {
      const out = await (async () => { ${body} })();
      process.stdout.write(JSON.stringify({ ok: out }));
    } catch (e) {
      process.stdout.write(JSON.stringify({ error: { status: e.status, message: e.message } }));
    }`;
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, ...env } });
  return JSON.parse(stdout);
}

describe('P139 PIL-007: Money Printer’s decision flow on the propose step', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  let made: { people: Record<string, { id: string; username: string; password: string }>; agentKey: string };
  const as: Record<string, Record<string, string>> = {};

  const req = <T = any>(method: string, p: string, body?: unknown, headers: Record<string, string> = ADMIN) =>
    request<T>(base, method, p, { body, headers });
  const agent = () => ({ authorization: `Bearer ${made.agentKey}` });

  const start = async (): Promise<void> => {
    service = new BackendService({ dataDir, port: 0, backendId: 'pil007', backendName: 'PIL-007 printer', authToken: 't0k' });
    const started = await service.start();
    base = started.listen.url;
    expect(started.security.enforced).toBe(true);
  };
  const signIn = async (): Promise<void> => {
    for (const who of ['owner', 'stranger']) {
      const p = made.people[who];
      const login = await req<{ sessionToken: string }>('POST', '/login', { username: p.username, password: p.password }, {});
      expect(login.status).toBe(200);
      as[who] = { 'x-parse-session-token': login.json.sessionToken };
    }
  };
  /** The agent proposes, as Money Printer's daily review does through `propose_decision`. */
  const propose = async (kind: 'stop' | 'extend' | 'spend'): Promise<string> => {
    const res = await req<{ result: null; waiting: { proposalId: string; executionId: string } }>(
      'POST',
      '/functions/propose-decision',
      fixture.PROPOSALS[kind],
      agent()
    );
    expect([res.status, res.json?.result]).toEqual([202, null]);
    return res.json.waiting.proposalId;
  };
  const venture = async (slug: string): Promise<Row> =>
    (await req<{ results: Row[] }>('GET', `/classes/Venture?where=${encodeURIComponent(JSON.stringify({ slug }))}`)).json.results[0];
  const log = async (): Promise<Row[]> => (await req<{ results: Row[] }>('GET', '/classes/DecisionLog')).json.results;
  const spends = async (): Promise<Row[]> => (await req<{ results: Row[] }>('GET', '/classes/Spend')).json.results;

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-pil007-'));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(fixture.SECURITY));
    await start();
    made = await fixture.provision(req);
    await signIn();
  });

  afterAll(async () => {
    if (service) await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const ids: Record<string, string> = {};

  it('the agent proposes with its key: 202, the proposal it waits on, and nothing done yet', async () => {
    ids.stop = await propose('stop');
    const got = await req<{ proposal: Proposal }>('GET', `/proposals/${ids.stop}`, undefined, as.owner);
    expect(got.status).toBe(200);
    expect(got.json.proposal).toMatchObject({
      status: 'waiting',
      title: 'Stop the kite shop',
      reason: 'No sale in 28 days and the kill rule says 21.',
      values: { venture: 'kite-shop', kind: 'stop', proposal: 'Stop the kite shop' },
      deciders: ['owner'],
      editable: ['proposal', 'amount', 'until'],
      workflowId: 'propose-decision'
    });
    // A value the agent did not send is not in the proposal (so it cannot be "edited in" later).
    expect(Object.keys(got.json.proposal.values).sort()).toEqual(['evidence', 'kind', 'proposal', 'venture']);
    expect((await venture('kite-shop')).status).toBe('live');
    expect(await log()).toEqual([]);
  });

  it('the agent cannot do the thing itself, nor see or decide its own proposal (Money Printer: no self-approval)', async () => {
    const kite = await venture('kite-shop');
    const write = await req('PUT', `/classes/Venture/${kite.objectId}`, { status: 'stopped' }, agent());
    expect([write.status, write.json.error]).toEqual([403, 'Permission denied for this operation on "Venture".']);
    expect((await req('POST', '/classes/Spend', { venture: 'kite-shop', amount: 1, what: 'x' }, agent())).status).toBeGreaterThanOrEqual(400);
    expect((await req('POST', `/proposals/${ids.stop}/decide`, { decision: 'approve' }, agent())).status).toBe(403);
    // P144 CHA-003 closed GAP G6 (ruling 15): whoever asked reads the state, without the values and reason written for
    // the deciders. Until then this was a 403.
    const own = await req<{ proposal: Proposal }>('GET', `/proposals/${ids.stop}`, undefined, agent());
    expect([own.status, own.json.proposal.status, own.json.proposal.values, own.json.proposal.reason]).toEqual([200, 'waiting', {}, undefined]);
    // It reads the app's own DecisionLog too, which the workflow writes (see the decisions below).
    expect((await req('GET', '/classes/DecisionLog', undefined, agent())).status).toBe(200);
    expect((await venture('kite-shop')).status).toBe('live');
  });

  it('a bad proposal is refused in words and proposes nothing (Money Printer: propose_decision’s checks)', async () => {
    const before = (await req<{ proposals: Proposal[] }>('GET', '/proposals?status=all')).json.proposals.length;
    const unknown = await req<{ error: string }>('POST', '/functions/propose-decision', { ...fixture.PROPOSALS.stop, venture: 'no-such' }, agent());
    expect(unknown.status).toBe(400);
    expect(unknown.json.error).toContain('no venture with that slug');
    const badKind = await req<{ error: string }>('POST', '/functions/propose-decision', { ...fixture.PROPOSALS.stop, kind: 'launch' }, agent());
    expect(badKind.status).toBe(400);
    expect(badKind.json.error).toContain('"kind" is stop, extend or spend');
    expect((await req<{ proposals: Proposal[] }>('GET', '/proposals?status=all')).json.proposals.length).toBe(before);
  });

  it('a RESTART between proposing and deciding loses nothing: the owner’s inbox still lists all three', async () => {
    ids.extend = await propose('extend');
    ids.spend = await propose('spend');

    await service.stop();
    await start();
    await signIn();

    const listed = await req<{ proposals: Proposal[] }>('GET', '/proposals', undefined, as.owner);
    expect(listed.status).toBe(200);
    expect(listed.json.proposals.map((p) => p.id).sort()).toEqual([ids.stop, ids.extend, ids.spend].sort());
    // And still nothing done.
    expect((await venture('map-guide')).shelf_date).toBe('2027-02-28');
    expect(await spends()).toEqual([]);
  });

  it('the owner edits the date (not the venture: frozen, as Money Printer froze it) and the run extends with the EDIT', async () => {
    const frozen = await req<{ error: string }>('POST', `/proposals/${ids.extend}/decide`, { decision: 'edit', values: { venture: 'kite-shop' } }, as.owner);
    expect(frozen.status).toBe(400);
    expect(frozen.json.error).toContain('"venture" may not be changed');

    const decided = await req<DecideResult>(
      'POST',
      `/proposals/${ids.extend}/decide`,
      { decision: 'edit', values: { until: '2027-03-14' }, note: 'Two weeks, not four' },
      as.owner
    );
    expect(decided.status).toBe(200);
    const run = decided.json.run as WorkflowRunResult;
    expect([run.status, run.output]).toEqual(['success', { outcome: 'done', did: 'extended', venture: 'map-guide', until: '2027-03-14' }]);
    expect(decided.json.proposal.decision).toMatchObject({ decision: 'approved', edited: true, decidedBy: { kind: 'user', userId: made.people.owner.id } });
    expect((await venture('map-guide')).shelf_date).toBe('2027-03-14');
    const row = (await log()).find((r) => r.proposal_id === ids.extend)!;
    expect(row).toMatchObject({ venture: 'map-guide', kind: 'extend', outcome: 'done', edited: true, note: 'Two weeks, not four', decided_by: made.people.owner.id });
  });

  it('through the kit (an editor made for the owner): the owner trims the amount and approves; the spend is the trimmed one', async () => {
    const out = await kit(
      `const inbox = makeProposals({ be: backend(url, null), session });
       const waiting = await inbox.waiting();
       const decided = await inbox.edit(${JSON.stringify(ids.spend)}, { amount: 15 }, 'Found it cheaper');
       return { ids: waiting.map((p) => p.id), run: decided.run };`,
      { URL: base, SESSION: as.owner['x-parse-session-token'] }
    );
    expect(out.error).toBeUndefined();
    expect(out.ok.ids).toContain(ids.spend);
    expect(out.ok.run.output).toEqual({ outcome: 'done', did: 'spent', venture: 'map-guide', amount: 15 });
    expect((await spends()).map((s) => [s.venture, s.amount, s.proposal_id])).toEqual([['map-guide', 15, ids.spend]]);
  });

  it('the owner rejects; nothing is done and the log says rejected, with the note', async () => {
    const decided = await req<DecideResult>('POST', `/proposals/${ids.stop}/decide`, { decision: 'reject', note: 'Give it the holidays' }, as.owner);
    expect(decided.status).toBe(200);
    const run = decided.json.run as WorkflowRunResult;
    expect([run.status, run.output]).toEqual(['success', { outcome: 'rejected', venture: 'kite-shop' }]);
    expect((await venture('kite-shop')).status).toBe('live');
    const row = (await log()).find((r) => r.proposal_id === ids.stop)!;
    expect(row).toMatchObject({ venture: 'kite-shop', kind: 'stop', outcome: 'rejected', note: 'Give it the holidays' });
    // The agent learns the outcome from the log (the review's "done" in Money Printer).
    const seen = await req<{ results: Row[] }>('GET', '/classes/DecisionLog', undefined, agent());
    expect(seen.json.results.map((r) => [r.proposal_id, r.outcome]).sort()).toEqual(
      [
        [ids.extend, 'done'],
        [ids.spend, 'done'],
        [ids.stop, 'rejected']
      ].sort()
    );
  });

  it('a stranger, nobody, a key bound to no one and a second decision are refused; the decisions are audited', async () => {
    const id = await propose('stop');
    expect((await req<{ proposals: Proposal[] }>('GET', '/proposals', undefined, as.stranger)).json.proposals).toEqual([]);
    expect((await req('GET', `/proposals/${id}`, undefined, as.stranger)).status).toBe(403);
    expect((await req('POST', `/proposals/${id}/decide`, { decision: 'approve' }, as.stranger)).status).toBe(403);
    expect((await req('POST', `/proposals/${id}/decide`, { decision: 'approve' }, {})).status).toBe(401);

    const unbound = await req<{ secret: string }>('POST', '/admin/keys', { name: 'pil007-unbound', scopes: ['classes:*'] });
    expect(unbound.status).toBe(201);
    const byKey = await req<{ error: string }>('POST', `/proposals/${id}/decide`, { decision: 'approve' }, { authorization: `Bearer ${unbound.json.secret}` });
    expect(byKey.status).toBe(403);

    expect((await req<{ proposal: Proposal }>('GET', `/proposals/${id}`)).json.proposal.status).toBe('waiting');
    expect((await venture('kite-shop')).status).toBe('live');

    const again = await req('POST', `/proposals/${ids.extend}/decide`, { decision: 'approve' }, as.owner);
    expect(again.status).toBe(409);

    const entries = (await req<{ entries: Array<{ actor: string; outcome: string; status: number; target?: { id?: string } }> }>(
      'GET',
      '/admin/audit?action=proposal.decide&limit=200'
    )).json.entries;
    expect(entries.some((e) => e.actor === made.people.stranger.id && e.outcome === 'failure' && e.status === 403)).toBe(true);
    expect(entries.filter((e) => e.actor === made.people.owner.id && e.outcome === 'success').length).toBeGreaterThanOrEqual(2);
    ids.last = id;
  });

  it('a key bound to the owner decides as the owner: the door a chat bot (Money Printer’s Telegram) would use', async () => {
    const key = await req<{ secret: string }>('POST', '/admin/keys', { name: 'pil007-owner-bot', scopes: ['classes:read'], actsAsUserId: made.people.owner.id, mayApprove: true });
    expect(key.status).toBe(201);
    // P144 CHA-005 (Richard, 2026-12-22): the same key without the tick reads the owner's inbox and decides nothing.
    const plain = await req<{ secret: string }>('POST', '/admin/keys', { name: 'pil007-owner-plain', scopes: ['classes:read'], actsAsUserId: made.people.owner.id });
    expect((await req('POST', `/proposals/${ids.last}/decide`, { decision: 'approve' }, { authorization: `Bearer ${plain.json.secret}` })).status).toBe(403);
    const bot = { authorization: `Bearer ${key.json.secret}` };
    const listed = await req<{ proposals: Proposal[] }>('GET', '/proposals', undefined, bot);
    expect(listed.status).toBe(200);
    expect(listed.json.proposals.map((p) => p.id)).toEqual([ids.last]);
    const decided = await req<DecideResult>('POST', `/proposals/${ids.last}/decide`, { decision: 'approve' }, bot);
    expect(decided.status).toBe(200);
    expect(decided.json.proposal.decision?.decidedBy).toEqual({
      kind: 'user',
      userId: made.people.owner.id,
      name: made.people.owner.username,
      through: { kind: 'key', name: 'pil007-owner-bot' }
    });
    expect((decided.json.run as WorkflowRunResult).output).toEqual({ outcome: 'done', did: 'stopped', venture: 'kite-shop' });
    expect((await venture('kite-shop')).status).toBe('stopped');
  });

  it('a person in "owner" (not "approver") gets the inbox page while something waits for "owner" (P144 CHA-005 closed GAP G4)', async () => {
    const office = (p: { username: string; password: string }) =>
      req<{ access?: string; sessionToken?: string; error?: string }>('POST', '/_admin/login', { email: `${p.username}@example.test`, password: p.password }, {});
    const owner = made.people.owner;
    // Nothing waits: "owner" opens no page (until ruling 13 was built, this was the answer at any time).
    const refused = await office(owner);
    expect(refused.status).toBe(401);
    expect(refused.json.error).toContain('no access to the backend manager');
    await propose('stop');
    const admitted = await office(owner);
    expect([admitted.status, admitted.json.access]).toEqual([200, 'staff']);
    const who = await req<{ office: { pages: Array<{ id: string }> } }>('GET', '/_admin/whoami', undefined, { 'x-parse-session-token': admitted.json.sessionToken! });
    expect(who.json.office.pages.map((p) => p.id)).toEqual(['inbox']);
  });
});
