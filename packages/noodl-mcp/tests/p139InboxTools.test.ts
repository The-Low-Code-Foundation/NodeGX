/**
 * P139 PIL-005 — the inbox from an MCP client: `list_backend_inbox` and `decide_backend_inbox`,
 * driven against a REAL backend over HTTP.
 *
 * The backend is THIS checkout's source, run as a child process through
 * `nodegx-backend/tests/serve-from-source.js`, not `dist/cli.js`: in a worktree `dist/` is the
 * primary checkout's build, which has no `propose` step and no `/proposals` routes, so a test
 * against it would grade the wrong backend (or skip, and say nothing).
 *
 * What it claims:
 *  1. An agent sees what a run is waiting on: the title, the values, which may be edited, the run.
 *  2. Its decision carries the run on with the edited values, and the decision is the backend's
 *     own record (who, when), read back through the same tool.
 *  3. A second decision is the backend's refusal, passed through, not a second run.
 *  4. Read-only MCP has the list and not the decision.
 */
import { spawn, ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { connect, TestSession, call, reveal } from './helpers';

const BACKEND_DIR = path.join(__dirname, '..', '..', 'nodegx-backend');
const FROM_SOURCE = path.join(BACKEND_DIR, 'tests', 'serve-from-source.js');
const FIXTURE = path.join(__dirname, 'fixtures', 'demo-app');
const BACKEND_ID = 'mcp_inbox_backend';

jest.setTimeout(90000);

interface Started {
  proc: ChildProcess;
  backendsDir: string;
  dataDir: string;
}

async function startBackend(): Promise<Started> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-p139-data-'));
  const proc = spawn(process.execPath, ['-r', FROM_SOURCE, path.join('src', 'cli.ts'), 'serve', '--data-dir', dataDir, '--port', '0'], {
    cwd: BACKEND_DIR,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const port = await new Promise<number>((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error(`backend did not become ready:\n${buf}`)), 60000);
    const read = (chunk: Buffer) => {
      buf += chunk.toString();
      const m = buf.match(/NODEGX_BACKEND_READY (\{.*\})/);
      if (m) {
        clearTimeout(timer);
        resolve(JSON.parse(m[1]).port);
      }
    };
    proc.stdout!.on('data', read);
    proc.stderr!.on('data', (c) => (buf += c.toString()));
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`backend exited early (${code}):\n${buf}`));
    });
  });
  const backendsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-p139-backends-'));
  fs.mkdirSync(path.join(backendsDir, BACKEND_ID));
  fs.writeFileSync(path.join(backendsDir, BACKEND_ID, 'config.json'), JSON.stringify({ id: BACKEND_ID, name: 'Inbox Test Backend', port }));
  fs.copyFileSync(path.join(dataDir, 'secrets.json'), path.join(backendsDir, BACKEND_ID, 'secrets.json'));
  return { proc, backendsDir, dataDir };
}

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
    { id: 'send', kind: 'transform', params: { output: { sentTo: { $path: 'previous.values.to' }, date: { $path: 'previous.values.date' } } } },
    { id: 'note', kind: 'transform', params: { output: { rejected: true } } }
  ]
};

interface InboxItem {
  id: string;
  status: string;
  title: string;
  values: Record<string, unknown>;
  editable?: string[];
  executionId: string;
  decision?: { decision: string; edited: boolean; values?: Record<string, unknown>; decidedBy: { kind: string }; decidedAt: string };
  resumedExecutionId?: string;
}

describe('P139 PIL-005 — the inbox from MCP (live backend, this checkout)', () => {
  let backend: Started;
  let session: TestSession;
  let projectDir: string;
  const prevBackendsDir = process.env.NODEGX_BACKENDS_DIR;

  beforeAll(async () => {
    backend = await startBackend();
    process.env.NODEGX_BACKENDS_DIR = backend.backendsDir;
    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-p139-proj-'));
    fs.cpSync(FIXTURE, projectDir, { recursive: true });
    session = await connect(projectDir, true);
    await reveal(session, 'backend');
  });

  afterAll(async () => {
    if (session) await session.close();
    if (backend) {
      backend.proc.kill('SIGTERM');
      fs.rmSync(backend.backendsDir, { recursive: true, force: true });
      fs.rmSync(backend.dataDir, { recursive: true, force: true });
    }
    if (projectDir) fs.rmSync(projectDir, { recursive: true, force: true });
    if (prevBackendsDir === undefined) delete process.env.NODEGX_BACKENDS_DIR;
    else process.env.NODEGX_BACKENDS_DIR = prevBackendsDir;
  });

  let proposalId = '';

  it('an agent sees what a run is waiting on', async () => {
    const created = await call(session, 'create_backend_workflow', { backendId: BACKEND_ID, ...REMIND });
    expect(created.isError).toBe(false);
    const ran = await call<{ run: { status: string; waitingOn?: { proposalId: string; stepId: string } } }>(session, 'run_backend_workflow', {
      backendId: BACKEND_ID,
      id: 'remind',
      payload: { email: 'sam@example.test', date: '2026-12-12' }
    });
    expect(ran.isError).toBe(false);
    const run = ran.data.run;
    expect(run.status).toBe('waiting');
    expect(run.waitingOn?.stepId).toBe('ask');

    const res = await call<{ proposals: InboxItem[] }>(session, 'list_backend_inbox', { backendId: BACKEND_ID });
    expect(res.isError).toBe(false);
    expect(res.data.proposals).toHaveLength(1);
    const p = res.data.proposals[0];
    expect(p).toMatchObject({ status: 'waiting', title: 'Email the reminder', values: { to: 'sam@example.test', date: '2026-12-12' }, editable: ['date'] });
    expect(p.id).toBe(run.waitingOn!.proposalId);
    proposalId = p.id;
  });

  it('an edit outside what the proposal lets change is the backend refusing, and nothing is decided', async () => {
    const res = await call<{ error?: { message: string } }>(session, 'decide_backend_inbox', {
      backendId: BACKEND_ID,
      id: proposalId,
      decision: 'edit',
      values: { to: 'someone-else@example.test' }
    });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.data)).toContain('may not be changed here');
    const one = await call<{ proposal: InboxItem }>(session, 'list_backend_inbox', { backendId: BACKEND_ID, id: proposalId });
    expect(one.data.proposal.status).toBe('waiting');
  });

  it('the decision carries the run on with the edited values, recorded by the backend', async () => {
    const res = await call<{ proposal: InboxItem; run: { status: string; executionId: string } | null }>(session, 'decide_backend_inbox', {
      backendId: BACKEND_ID,
      id: proposalId,
      decision: 'edit',
      values: { date: '2026-12-13' },
      note: 'Sam asked for Sunday'
    });
    expect(res.isError).toBe(false);
    expect(res.data.run?.status).toBe('success');

    // Read back through the list, not the decide answer: the backend's own record.
    const all = await call<{ proposals: InboxItem[] }>(session, 'list_backend_inbox', { backendId: BACKEND_ID, status: 'all' });
    const p = all.data.proposals.find((x) => x.id === proposalId)!;
    expect(p.status).toBe('approved');
    expect(p.decision).toMatchObject({ decision: 'approved', edited: true, values: { to: 'sam@example.test', date: '2026-12-13' }, decidedBy: { kind: 'admin' } });
    expect(Date.parse(p.decision!.decidedAt)).not.toBeNaN();
    expect(p.resumedExecutionId).toBe(res.data.run!.executionId);
    // Nothing is waiting now.
    const waiting = await call<{ proposals: InboxItem[] }>(session, 'list_backend_inbox', { backendId: BACKEND_ID });
    expect(waiting.data.proposals).toEqual([]);
  });

  it('a second decision is the backend refusing, not a second run', async () => {
    const res = await call(session, 'decide_backend_inbox', { backendId: BACKEND_ID, id: proposalId, decision: 'reject' });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.data)).toContain('already approved');
  });

  // OVN1211-RUNWORKFLOWPAYLOAD (n1-kit-stranger, 2026-12-11): the club stranger tested its callable workflow with
  // `payload: { body: { … } }`, the call's shape, and every rule failed. The answer says the payload is body.
  it('a payload wrapped in { body } is run as asked, and the answer says the payload is body', async () => {
    const echo = { id: 'ovn1211-echo', entry: 'r', steps: [{ id: 'r', kind: 'return', params: { value: { court: { $path: 'body.court' } } } }] };
    expect((await call(session, 'create_backend_workflow', { backendId: BACKEND_ID, ...echo })).isError).toBe(false);
    const wrapped = await call<{ note?: string }>(session, 'run_backend_workflow', { backendId: BACKEND_ID, id: 'ovn1211-echo', payload: { body: { court: 1 } } });
    expect(wrapped.data.note).toMatch(/The payload is what the workflow reads as body/);
    const plain = await call<{ note?: string; run: { output?: unknown } }>(session, 'run_backend_workflow', { backendId: BACKEND_ID, id: 'ovn1211-echo', payload: { court: 1 } });
    expect(plain.data.note).toBeUndefined();
    expect(JSON.stringify(plain.data)).toContain('"court":1');
    expect((await call(session, 'delete_backend_workflow', { backendId: BACKEND_ID, id: 'ovn1211-echo' })).isError).toBe(false);
  });

  it('read-only MCP lists the inbox and has no decision tool', async () => {
    const ro = await connect(projectDir, false);
    try {
      await reveal(ro, 'backend');
      const names = (await ro.client.listTools()).tools.map((t) => t.name);
      expect(names).toContain('list_backend_inbox');
      expect(names).not.toContain('decide_backend_inbox');
    } finally {
      await ro.close();
    }
  });
});
