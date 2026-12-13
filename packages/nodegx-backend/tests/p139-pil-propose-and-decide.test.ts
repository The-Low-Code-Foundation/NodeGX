/**
 * P139 PIL-001…003 — a workflow asks a person, over a real BackendService and HTTP.
 *
 *   - a `propose` step ends the run `waiting`: the step after it has not run, a proposal says what, why, the values
 *     and who may decide (AC1);
 *   - the service is STOPPED and started again between the proposal and the decision, and the decision still
 *     finishes the run with the right values (AC2: nothing waited in memory);
 *   - approve, edit (only what `editable` lists) and reject each finish the run on the right route (AC3);
 *   - a person not in `deciders`, a read-only admin, an anonymous caller and a second decision are refused, and the
 *     decision and the refusals are in the audit trail with the person's id (AC4);
 *   - a member of the built-in `approver` role, with no admin access, lists and decides (AC5);
 *   - the decision finishes the definition the run started with, not one edited since (PR1);
 *   - a definition whose `propose` step uses `next`, or names an editable value it doesn't have, is refused (write time).
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import type { ExecutionWithSteps } from '../src/execution/ExecutionStore';
import type { WorkflowRunResponse } from '../src/server/admin-workflows';
import type { Proposal } from '../src/proposals/ProposalStore';
import type { DecideResult } from '../src/proposals/ProposalService';
import type { WorkflowRunResult } from '../src/workflow/types';
import { BackendService } from '../src/service';

import { request } from './helpers/http';

jest.setTimeout(60000);

const ADMIN = { authorization: 'Bearer t0k' };

/** Enforcement on, as a deployed backend has it. */
const ENFORCED = {
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' },
    creatorOwns: true
  },
  collections: {},
  functions: {},
  files: { upload: 'authenticated', read: 'authenticated', delete: 'nobody' },
  signup: 'nobody'
};

/** Draft a reminder, ask a person, then "send" it (a transform standing in for send-email) or note the rejection. */
const REMIND = {
  id: 'remind',
  name: 'Send a reminder',
  entry: 'draft',
  steps: [
    { id: 'draft', kind: 'transform', params: { output: { to: { $path: 'body.email' }, date: { $path: 'body.date' } } }, next: ['ask'] },
    {
      id: 'ask',
      kind: 'propose',
      params: {
        title: 'Email the reminder',
        reason: 'The appointment is tomorrow',
        values: { to: { $path: 'upstream.draft.to' }, date: { $path: 'upstream.draft.date' } },
        editable: ['date']
      },
      routes: { approved: ['send'], rejected: ['note'] }
    },
    { id: 'send', kind: 'transform', params: { output: { sentTo: { $path: 'previous.values.to' }, date: { $path: 'previous.values.date' }, edited: { $path: 'previous.edited' } } } },
    { id: 'note', kind: 'transform', params: { output: { rejected: true, by: { $path: 'previous.decidedBy.kind' } } } }
  ]
};

describe('P139: a workflow that asks a person', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  const req = <T = any>(method: string, p: string, body?: unknown, headers: Record<string, string> = ADMIN) =>
    request<T>(base, method, p, { body, headers });
  const ids: Record<string, string> = {};
  const as: Record<string, Record<string, string>> = {};

  const start = async (): Promise<void> => {
    service = new BackendService({ dataDir, port: 0, backendId: 'p139', backendName: 'P139', authToken: 't0k' });
    base = (await service.start()).listen.url;
  };
  const signIn = async (): Promise<void> => {
    for (const who of ['appr', 'stranger', 'viewer']) {
      const login = await req<{ sessionToken: string }>('POST', '/login', { username: who, password: 'pw-' + who }, {});
      expect(login.status).toBe(200);
      as[who] = { 'x-parse-session-token': login.json.sessionToken };
    }
  };
  const propose = async (email: string, date: string): Promise<{ run: WorkflowRunResult; proposal: Proposal }> => {
    const res = await req<WorkflowRunResponse>('POST', '/admin/workflow-defs/remind/run', { email, date });
    expect(res.status).toBe(200);
    const run = res.json.run;
    expect(run.status).toBe('waiting');
    const got = await req<{ proposal: Proposal }>('GET', `/proposals/${run.waitingOn!.proposalId}`);
    expect(got.status).toBe(200);
    return { run, proposal: got.json.proposal };
  };
  const stepsOf = async (executionId: string) => {
    const rec = await req<ExecutionWithSteps>('GET', `/executions/${executionId}`);
    return new Map(rec.json.steps.map((s) => [s.nodeId, s.status]));
  };

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p139-'));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(ENFORCED));
    await start();
    for (const who of ['appr', 'stranger', 'viewer']) {
      const made = await req<{ objectId: string }>('POST', '/admin/users', { username: who, password: 'pw-' + who });
      expect(made.status).toBe(201);
      ids[who] = made.json.objectId;
    }
    expect((await req('POST', '/admin/roles/approver/users', { userId: ids.appr })).status).toBe(200);
    expect((await req('PUT', `/admin/users/${ids.viewer}`, { adminAccess: 'readonly' })).status).toBe(200);
    await signIn();
    expect((await req('POST', '/admin/workflow-defs', REMIND)).status).toBe(201);
  });

  afterAll(async () => {
    if (service) await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('PIL-003: every backend has the approver role from its first start, and it is not an admin', async () => {
    const roles = (await req<{ roles: Array<{ name: string; description?: string }> }>('GET', '/admin/roles')).json.roles;
    const approver = roles.find((r) => r.name === 'approver');
    expect(approver?.description).toContain('without being an admin');
    // A member of it is no admin. Since the merge with P140 the dashboard admits them as staff with the inbox page
    // and nothing else (an operator page stays shut).
    const who = await req<{ access: string; office: { pages: Array<{ id: string }> } }>('GET', '/_admin/whoami', undefined, as.appr);
    expect(who.status).toBe(200);
    expect(who.json.office.pages.map((p) => p.id)).toEqual(['inbox']);
    expect((await req('GET', '/admin/roles', undefined, as.appr)).status).toBeGreaterThanOrEqual(401);
  });

  it('AC1: the run ends waiting at the propose step; the step after it has not run; the proposal says what, why, values and who', async () => {
    const { run, proposal } = await propose('patel@example.com', '2026-12-12');
    expect(run.waitingOn!.stepId).toBe('ask');
    expect(run.stepsRun).toBe(2);
    const steps = await stepsOf(run.executionId);
    expect(steps.get('draft')).toBe('success');
    expect(steps.get('ask')).toBe('success');
    expect(steps.get('send')).toBe('skipped');
    expect(proposal).toMatchObject({
      status: 'waiting',
      title: 'Email the reminder',
      reason: 'The appointment is tomorrow',
      values: { to: 'patel@example.com', date: '2026-12-12' },
      deciders: ['approver'],
      editable: ['date'],
      workflowId: 'remind',
      stepId: 'ask',
      executionId: run.executionId
    });
    // The continuation is the backend's own: it is never served.
    expect(JSON.stringify(proposal)).not.toContain('snapshot');
    // And the table is a system one: the data routes are closed to everyone but the admin credential, deciders
    // included. With enforcement on: under dev-open every `_` table is open (P139-PIL-DEVOPENSYSTEM, filed).
    expect((await req('GET', '/classes/_Proposal', undefined, as.appr)).status).toBeGreaterThanOrEqual(400);
    expect((await req('GET', '/api/_Proposal', undefined, as.appr)).status).toBeGreaterThanOrEqual(400);
    expect((await req('GET', '/classes/_Proposal', undefined, {})).status).toBeGreaterThanOrEqual(400);
  });

  it('AC2 + AC3 + AC5: after a RESTART, an approver (not an admin) edits the date and the run finishes with it', async () => {
    const { proposal } = await propose('khan@example.com', '2026-12-13');

    await service.stop();
    await start();
    await signIn();

    const listed = await req<{ proposals: Proposal[] }>('GET', '/proposals', undefined, as.appr);
    expect(listed.status).toBe(200);
    expect(listed.json.proposals.map((p) => p.id)).toContain(proposal.id);

    const notEditable = await req<{ error: string }>('POST', `/proposals/${proposal.id}/decide`, { decision: 'edit', values: { to: 'evil@example.com' } }, as.appr);
    expect(notEditable.status).toBe(400);
    expect(notEditable.json.error).toContain('"to" may not be changed');

    const decided = await req<DecideResult>('POST', `/proposals/${proposal.id}/decide`, { decision: 'edit', values: { date: '2026-12-14' }, note: 'Moved a day' }, as.appr);
    expect(decided.status).toBe(200);
    const run = decided.json.run as WorkflowRunResult;
    expect(run.status).toBe('success');
    expect(run.output).toEqual({ sentTo: 'khan@example.com', date: '2026-12-14', edited: true });
    expect(run.resumedFrom).toEqual({ executionId: proposal.executionId, proposalId: proposal.id });
    expect(decided.json.proposal.status).toBe('approved');
    expect(decided.json.proposal.decision).toMatchObject({ decision: 'approved', edited: true, values: { to: 'khan@example.com', date: '2026-12-14' }, note: 'Moved a day', decidedBy: { kind: 'user', userId: ids.appr } });

    // The finishing run's record: the decision, then the step on its route; the rejected route skipped.
    const steps = await stepsOf(run.executionId);
    expect(steps.get('ask')).toBe('success');
    expect(steps.get('send')).toBe('success');
    expect(steps.get('note')).toBe('skipped');
    expect(steps.has('draft')).toBe(false);

    const again = await req<{ error: string }>('POST', `/proposals/${proposal.id}/decide`, { decision: 'approve' }, as.appr);
    expect(again.status).toBe(409);
    expect(again.json.error).toContain('already approved');

    const after = (await req<{ proposal: Proposal }>('GET', `/proposals/${proposal.id}`)).json.proposal;
    expect(after.resumedExecutionId).toBe(run.executionId);
  });

  it('AC3: approve as proposed runs the approved route with the proposed values', async () => {
    const { proposal } = await propose('ito@example.com', '2026-12-15');
    const decided = await req<DecideResult>('POST', `/proposals/${proposal.id}/decide`, { decision: 'approve' }, as.appr);
    expect(decided.status).toBe(200);
    expect((decided.json.run as WorkflowRunResult).output).toEqual({ sentTo: 'ito@example.com', date: '2026-12-15', edited: false });
  });

  it('AC3 + PR2: an admin rejects; the rejected route runs and the approved one never does', async () => {
    const { proposal } = await propose('wrong@example.com', '2026-12-16');
    const decided = await req<DecideResult>('POST', `/proposals/${proposal.id}/decide`, { decision: 'reject' });
    expect(decided.status).toBe(200);
    const run = decided.json.run as WorkflowRunResult;
    expect(run.output).toEqual({ rejected: true, by: 'admin' });
    const steps = await stepsOf(run.executionId);
    expect(steps.get('send')).toBe('skipped');
    expect(steps.get('note')).toBe('success');
    expect(decided.json.proposal.decision?.values).toBeUndefined();
  });

  it('AC4: a stranger, a read-only admin and nobody are refused; the decision and refusals are in the audit trail', async () => {
    const { proposal } = await propose('lee@example.com', '2026-12-17');

    expect((await req<{ proposals: Proposal[] }>('GET', '/proposals', undefined, as.stranger)).json.proposals).toEqual([]);
    const strangerGet = await req<{ error: string }>('GET', `/proposals/${proposal.id}`, undefined, as.stranger);
    expect(strangerGet.status).toBe(403);
    expect(strangerGet.json.error).toContain('"approver"');
    expect((await req('POST', `/proposals/${proposal.id}/decide`, { decision: 'approve' }, as.stranger)).status).toBe(403);

    // A read-only admin sees every proposal and decides none.
    const seen = await req<{ proposals: Proposal[] }>('GET', '/proposals', undefined, as.viewer);
    expect(seen.json.proposals.map((p) => p.id)).toContain(proposal.id);
    expect((await req('POST', `/proposals/${proposal.id}/decide`, { decision: 'approve' }, as.viewer)).status).toBe(403);

    expect((await req('GET', '/proposals', undefined, {})).status).toBe(401);
    expect((await req('POST', `/proposals/${proposal.id}/decide`, { decision: 'approve' }, {})).status).toBe(401);

    // Still waiting after all of that.
    expect((await req<{ proposal: Proposal }>('GET', `/proposals/${proposal.id}`)).json.proposal.status).toBe('waiting');

    const entries = (await req<{ entries: Array<{ actor: string; outcome: string; status: number; target?: { id?: string } }> }>('GET', '/admin/audit?action=proposal.decide&limit=200')).json.entries;
    const mine = entries.filter((e) => e.target?.id === proposal.id);
    expect(mine.some((e) => e.actor === ids.stranger && e.outcome === 'failure' && e.status === 403)).toBe(true);
    const approvals = entries.filter((e) => e.actor === ids.appr && e.outcome === 'success');
    expect(approvals.length).toBeGreaterThanOrEqual(2);
  });

  it('PR1: the decision finishes the definition the run started with, not one edited since', async () => {
    const { proposal } = await propose('old@example.com', '2026-12-18');
    const changed = JSON.parse(JSON.stringify(REMIND));
    changed.steps[2].params.output = { changedSince: true };
    expect((await req('PUT', '/admin/workflow-defs/remind', changed)).status).toBe(200);
    const decided = await req<DecideResult>('POST', `/proposals/${proposal.id}/decide`, { decision: 'approve' }, as.appr);
    expect((decided.json.run as WorkflowRunResult).output).toEqual({ sentTo: 'old@example.com', date: '2026-12-18', edited: false });
    expect((await req('PUT', '/admin/workflow-defs/remind', REMIND)).status).toBe(200);
  });

  it('write time: a propose step with `next`, an unknown route, or an editable value it lacks is refused in words', async () => {
    const bad = (patch: Record<string, unknown>) => ({
      id: 'bad',
      entry: 'ask',
      steps: [{ id: 'ask', kind: 'propose', params: { title: 'Do it', values: { a: 1 } }, ...patch }, { id: 'then', kind: 'transform', params: { output: {} } }]
    });
    const withNext = await req<{ error: string }>('POST', '/admin/workflow-defs', bad({ next: ['then'] }));
    expect(withNext.status).toBe(400);
    expect(withNext.json.error).toContain('"approved" or "rejected" route');
    const badRoute = await req<{ error: string }>('POST', '/admin/workflow-defs', bad({ routes: { yes: ['then'] } }));
    expect(badRoute.status).toBe(400);
    const badEditable = await req<{ error: string }>('POST', '/admin/workflow-defs', bad({ params: { title: 'Do it', values: { a: 1 }, editable: ['b'] } }));
    expect(badEditable.status).toBe(400);
    expect(badEditable.json.error).toContain('"b"');
    const noTitle = await req<{ error: string }>('POST', '/admin/workflow-defs', bad({ params: { values: { a: 1 } } }));
    expect(noTitle.status).toBe(400);
  });
});
