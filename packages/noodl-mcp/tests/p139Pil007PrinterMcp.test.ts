/**
 * P139 PIL-007 — Money Printer's decision flow on the `propose` step, decided from an MCP client.
 *
 * The fixture is nodegx-backend's `tests/fixtures/pil-007-printer/` (invented data): a callable workflow the agent
 * proposes through with its API key. Here the backend is THIS checkout's source (`serve-from-source.js`, see
 * p139InboxTools.test.ts for why not `dist/`), the agent proposes over HTTP, the backend is STOPPED and started again
 * on the same data folder, and the operator's AI coder lists and decides through `list_backend_inbox` /
 * `decide_backend_inbox`. The approved route does the thing with the edited values; the rejected one does nothing.
 *
 * On workerd: `PIL007_EXTERNAL=<deployment folder>` points it at a Worker under `wrangler dev` that
 * `dev-docs/tasks/phase-139-a-person-in-the-loop/workerd/grade-pil007-on-workerd.mjs` provisioned and proposed to
 * (`--propose`), restarted, and decided its own four on (`--decide`). It then decides the two the script left for it,
 * and every assertion reads only those two (the Worker's state holds the script's too).
 */
import { spawn, ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { connect, TestSession, call, reveal } from './helpers';

const BACKEND_DIR = path.join(__dirname, '..', '..', 'nodegx-backend');
const FROM_SOURCE = path.join(BACKEND_DIR, 'tests', 'serve-from-source.js');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const fixture = require(path.join(BACKEND_DIR, 'tests', 'fixtures', 'pil-007-printer', 'fixture.js'));
const PROJECT = path.join(__dirname, 'fixtures', 'demo-app');
const BACKEND_ID = 'mcp_pil007_backend';
const EXTERNAL = process.env.PIL007_EXTERNAL;

jest.setTimeout(120000);

interface InboxItem {
  id: string;
  status: string;
  title: string;
  values: Record<string, unknown>;
  editable?: string[];
  decision?: { decision: string; edited: boolean; values?: Record<string, unknown>; decidedBy: { kind: string } };
}

async function serve(dataDir: string): Promise<{ proc: ChildProcess; port: number }> {
  const proc = spawn(process.execPath, ['-r', FROM_SOURCE, path.join('src', 'cli.ts'), 'serve', '--data-dir', dataDir, '--port', '0'], {
    cwd: BACKEND_DIR,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const port = await new Promise<number>((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error(`backend did not become ready:\n${buf}`)), 60000);
    proc.stdout!.on('data', (chunk: Buffer) => {
      buf += chunk.toString();
      const m = buf.match(/NODEGX_BACKEND_READY (\{.*\})/);
      if (m) {
        clearTimeout(timer);
        resolve(JSON.parse(m[1]).port);
      }
    });
    proc.stderr!.on('data', (c) => (buf += c.toString()));
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`backend exited early (${code}):\n${buf}`));
    });
  });
  return { proc, port };
}

async function stop(proc: ChildProcess): Promise<void> {
  if (proc.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    proc.once('exit', () => resolve());
    proc.kill('SIGTERM');
  });
}

describe('P139 PIL-007 — Money Printer’s decisions, decided from MCP after a restart', () => {
  let dataDir: string;
  let backendsDir: string;
  let projectDir: string;
  let backend: { proc: ChildProcess | null; port: number };
  let session: TestSession;
  let adminToken: string;
  let made: { agentKey: string };
  const prevBackendsDir = process.env.NODEGX_BACKENDS_DIR;

  const http = async (method: string, p: string, body?: unknown, headers?: Record<string, string>) => {
    const res = await fetch(`http://127.0.0.1:${backend.port}${p}`, {
      method,
      headers: { 'content-type': 'application/json', ...(headers ?? { authorization: `Bearer ${adminToken}` }) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  };
  const register = () =>
    fs.writeFileSync(path.join(backendsDir, BACKEND_ID, 'config.json'), JSON.stringify({ id: BACKEND_ID, name: 'PIL-007 printer', port: backend.port }));
  const mine = <T extends { proposal_id?: unknown }>(rows: T[]) => rows.filter((r) => r.proposal_id === waiting.stop || r.proposal_id === waiting.spend);
  const ventures = async () =>
    Object.fromEntries(((await http('GET', '/classes/Venture')).json.results as Array<Record<string, unknown>>).map((v) => [v.slug, v]));

  const waiting: Record<string, string> = {};

  beforeAll(async () => {
    if (EXTERNAL) {
      const record = JSON.parse(fs.readFileSync(path.join(EXTERNAL, 'deployment.json'), 'utf8'));
      const state = JSON.parse(fs.readFileSync(path.join(EXTERNAL, 'pil007-workerd.json'), 'utf8'));
      const url = new URL(record.deploys.at(-1).url);
      expect(url.hostname).toBe('127.0.0.1');
      backend = { proc: null, port: Number(url.port) };
      adminToken = record.adminToken;
      waiting.stop = state.proposals.mcpStop;
      waiting.spend = state.proposals.mcpSpend;
    } else {
      dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-pil007-data-'));
      fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(fixture.SECURITY));
      fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
      backend = await serve(dataDir);
      adminToken = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf-8')).adminToken;
      made = await fixture.provision(http);

      // The agent proposes with its key, as Money Printer's daily review would.
      for (const kind of ['stop', 'spend'] as const) {
        const r = await http('POST', '/functions/propose-decision', fixture.PROPOSALS[kind], { authorization: `Bearer ${made.agentKey}` });
        expect(r.status).toBe(202);
        waiting[kind] = r.json.waiting.proposalId;
      }

      // Stopped and started again on the same data folder: nothing waited in memory.
      await stop(backend.proc!);
      backend = await serve(dataDir);
    }

    backendsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-pil007-backends-'));
    fs.mkdirSync(path.join(backendsDir, BACKEND_ID));
    register();
    fs.writeFileSync(path.join(backendsDir, BACKEND_ID, 'secrets.json'), JSON.stringify({ adminToken }));
    process.env.NODEGX_BACKENDS_DIR = backendsDir;
    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-pil007-proj-'));
    fs.cpSync(PROJECT, projectDir, { recursive: true });
    session = await connect(projectDir, true);
    await reveal(session, 'backend');
  });

  afterAll(async () => {
    if (session) await session.close();
    if (backend?.proc) await stop(backend.proc);
    for (const d of [dataDir, backendsDir, projectDir]) if (d) fs.rmSync(d, { recursive: true, force: true });
    if (prevBackendsDir === undefined) delete process.env.NODEGX_BACKENDS_DIR;
    else process.env.NODEGX_BACKENDS_DIR = prevBackendsDir;
  });

  it('after the restart, the AI coder sees both proposals: what, the values, what may be edited', async () => {
    const res = await call<{ proposals: InboxItem[] }>(session, 'list_backend_inbox', { backendId: BACKEND_ID });
    expect(res.isError).toBe(false);
    const byId = new Map(res.data.proposals.map((p) => [p.id, p]));
    expect(byId.has(waiting.stop) && byId.has(waiting.spend)).toBe(true);
    if (!EXTERNAL) expect(byId.size).toBe(2);
    expect(byId.get(waiting.spend)).toMatchObject({ status: 'waiting', title: 'Buy a print-quality map font', values: { venture: 'map-guide', amount: 18 }, editable: ['proposal', 'amount', 'until'] });
  });

  it('an edit of a frozen value is the backend refusing, passed through; nothing is decided', async () => {
    const res = await call(session, 'decide_backend_inbox', { backendId: BACKEND_ID, id: waiting.spend, decision: 'edit', values: { venture: 'kite-shop' } });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.data)).toContain('may not be changed here');
    const one = await call<{ proposal: InboxItem }>(session, 'list_backend_inbox', { backendId: BACKEND_ID, id: waiting.spend });
    expect(one.data.proposal.status).toBe('waiting');
  });

  it('the AI coder approves the spend with a smaller amount: the Spend row is the edited one', async () => {
    const res = await call<{ run: { status: string; output: unknown } | null }>(session, 'decide_backend_inbox', {
      backendId: BACKEND_ID,
      id: waiting.spend,
      decision: 'edit',
      values: { amount: 12 },
      note: 'Owner said 12 on the phone'
    });
    expect(res.isError).toBe(false);
    expect(res.data.run).toMatchObject({ status: 'success', output: { outcome: 'done', did: 'spent', venture: 'map-guide', amount: 12 } });
    const spend = mine((await http('GET', '/classes/Spend')).json.results as Array<Record<string, unknown>>);
    expect(spend.map((s) => [s.venture, s.amount, s.proposal_id])).toEqual([['map-guide', 12, waiting.spend]]);
  });

  it('the AI coder rejects the stop: the venture is left as it was, and the log says rejected', async () => {
    const before = (await ventures())['kite-shop'].status;
    const res = await call<{ run: { status: string; output: unknown } | null }>(session, 'decide_backend_inbox', { backendId: BACKEND_ID, id: waiting.stop, decision: 'reject', note: 'Not before the holidays' });
    expect(res.isError).toBe(false);
    expect(res.data.run).toMatchObject({ status: 'success', output: { outcome: 'rejected', venture: 'kite-shop' } });
    expect((await ventures())['kite-shop'].status).toBe(before);
    if (!EXTERNAL) expect(before).toBe('live');
    const log = mine((await http('GET', '/classes/DecisionLog')).json.results as Array<Record<string, unknown>>);
    expect(log.map((r) => [r.proposal_id, r.outcome]).sort()).toEqual(
      [
        [waiting.spend, 'done'],
        [waiting.stop, 'rejected']
      ].sort()
    );
    const all = await call<{ proposals: InboxItem[] }>(session, 'list_backend_inbox', { backendId: BACKEND_ID, status: 'all' });
    const ours = all.data.proposals.filter((p) => p.id === waiting.stop || p.id === waiting.spend);
    expect(ours.map((p) => [p.id, p.status, p.decision?.decidedBy.kind]).sort()).toEqual(
      [
        [waiting.spend, 'approved', 'admin'],
        [waiting.stop, 'rejected', 'admin']
      ].sort()
    );
  });
});
