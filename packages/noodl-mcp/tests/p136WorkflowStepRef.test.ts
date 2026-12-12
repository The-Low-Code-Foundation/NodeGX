/**
 * P136-WFSTEPREF — a workflow's function step names the function the backend serves.
 *
 * A `call-function` (or `for-each`) step names its function in `ref`, looked up by the served name
 * ("Cloud Functions/Weekly Digest"), exactly like a trigger's target. P127-BKO006-TRIGGERNAME taught the trigger tools
 * to read that name against what is served; the workflow tools wrote `ref` as sent, so a short name was stored without
 * a word and the step failed at the first run ("Step target function … not found on this backend").
 *
 *   Pure — `checkStepFunctionRefs`: the trigger's rule, per step.
 *   Live — through `create_backend_workflow` against the built backend (`dist/cli.js`): the warning arrives with the
 *          write, and the run fails the way the warning said it would.
 */
import { spawn, ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { checkStepFunctionRefs } from '../src/backend/functionTarget';

import { connect, TestSession, call, reveal } from './helpers';

const served = ['Cloud Functions/Weekly Digest', 'Admin/Tidy', 'Jobs/Tidy'];

describe('P136-WFSTEPREF — checkStepFunctionRefs', () => {
  it('a short name, and the deploy answer’s spelling, become the served name, said per step', () => {
    const out = checkStepFunctionRefs(
      [
        { id: 'digest', kind: 'call-function', ref: 'Weekly Digest' },
        { id: 'each', kind: 'for-each', ref: '/#__cloud__/Cloud Functions/Weekly Digest', params: { items: [] } },
        { id: 'keep', kind: 'call-function', ref: 'Cloud Functions/Weekly Digest' }
      ],
      served
    );
    expect(out.steps.map((s) => s.ref)).toEqual(['Cloud Functions/Weekly Digest', 'Cloud Functions/Weekly Digest', 'Cloud Functions/Weekly Digest']);
    expect(out.notes).toHaveLength(2);
    expect(out.notes[0]).toContain('step "digest"');
    expect(out.notes[0]).toContain('"Cloud Functions/Weekly Digest"');
    expect(out.warnings).toEqual([]);
    expect(out.ambiguous).toEqual([]);
  });

  it('a name nothing serves is kept, with a warning that it fails at its first run and what is served', () => {
    const out = checkStepFunctionRefs([{ id: 'send', kind: 'call-function', ref: 'Monthly Digest' }], served);
    expect(out.steps[0].ref).toBe('Monthly Digest');
    expect(out.warnings).toHaveLength(1);
    expect(out.warnings[0]).toContain('step "send"');
    expect(out.warnings[0]).toMatch(/fails when the workflow reaches it/);
    expect(out.warnings[0]).toContain('"Cloud Functions/Weekly Digest"');
  });

  it('a name two functions end with is not guessed', () => {
    const out = checkStepFunctionRefs([{ id: 'tidy', kind: 'call-function', ref: 'Tidy' }], served);
    expect(out.ambiguous).toHaveLength(1);
    expect(out.ambiguous[0]).toContain('"Admin/Tidy"');
    expect(out.ambiguous[0]).toContain('"Jobs/Tidy"');
  });

  it('a step that names no function is left alone, and the input is not changed', () => {
    const steps = [
      { id: 'find', kind: 'find-records', params: { collection: 'Book' } },
      { id: 'run', kind: 'run-workflow', params: { workflow: 'Weekly Digest' } },
      { id: 'digest', kind: 'call-function', ref: 'Weekly Digest' }
    ];
    const before = JSON.stringify(steps);
    const out = checkStepFunctionRefs(steps, served);
    expect(JSON.stringify(steps)).toBe(before);
    expect(out.steps[0]).toBe(steps[0]);
    expect(out.steps[1]).toBe(steps[1]);
    expect(out.notes).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Live: through the tool, against the built backend
// ---------------------------------------------------------------------------------------------------------------

const BACKEND_CLI = path.join(__dirname, '..', '..', 'nodegx-backend', 'dist', 'cli.js');
const FIXTURE = path.join(__dirname, 'fixtures', 'demo-app');
const haveBundle = fs.existsSync(BACKEND_CLI);
const BACKEND_ID = 'mcp_p136_stepref_backend';

jest.setTimeout(40000);

(haveBundle ? describe : describe.skip)('P136-WFSTEPREF — create_backend_workflow reads a step’s function (live backend)', () => {
  let proc: ChildProcess;
  let backendsDir: string;
  let dataDir: string;
  let projectDir: string;
  let session: TestSession;
  const prevBackendsDir = process.env.NODEGX_BACKENDS_DIR;

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-p136-data-'));
    proc = spawn(process.execPath, [BACKEND_CLI, 'serve', '--data-dir', dataDir, '--port', '0'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const port = await new Promise<number>((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error(`backend did not become ready:\n${buf}`)), 20000);
      proc.stdout!.on('data', (chunk) => {
        buf += chunk.toString();
        const m = buf.match(/NODEGX_BACKEND_READY (\{.*\})/);
        if (m) {
          clearTimeout(timer);
          resolve(JSON.parse(m[1]).port);
        }
      });
      proc.on('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`backend exited early (${code}):\n${buf}`));
      });
    });
    backendsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-p136-backends-'));
    fs.mkdirSync(path.join(backendsDir, BACKEND_ID));
    fs.writeFileSync(path.join(backendsDir, BACKEND_ID, 'config.json'), JSON.stringify({ id: BACKEND_ID, name: 'P136 backend', port }));
    fs.copyFileSync(path.join(dataDir, 'secrets.json'), path.join(backendsDir, BACKEND_ID, 'secrets.json'));
    process.env.NODEGX_BACKENDS_DIR = backendsDir;
    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-p136-proj-'));
    fs.cpSync(FIXTURE, projectDir, { recursive: true });
    session = await connect(projectDir, true);
    await reveal(session, 'backend');
  });

  afterAll(async () => {
    if (session) await session.close();
    if (proc) proc.kill('SIGTERM');
    for (const d of [backendsDir, dataDir, projectDir]) if (d) fs.rmSync(d, { recursive: true, force: true });
    if (prevBackendsDir === undefined) delete process.env.NODEGX_BACKENDS_DIR;
    else process.env.NODEGX_BACKENDS_DIR = prevBackendsDir;
  });

  it('a step naming a function nothing serves is written WITH a warning, and the run fails as it says', async () => {
    const res = await call<{ error?: unknown; warnings?: string[] }>(session, 'create_backend_workflow', {
      backendId: BACKEND_ID,
      id: 'digest_flow',
      name: 'Send the digest',
      entry: 'digest',
      steps: [{ id: 'digest', kind: 'call-function', ref: 'Weekly Digest' }]
    });
    expect(res.data.error).toBeUndefined();
    expect(res.data.warnings).toHaveLength(1);
    expect(res.data.warnings![0]).toContain('"Weekly Digest"');
    expect(res.data.warnings![0]).toMatch(/fails when the workflow reaches it/);

    // The consequence the warning names, measured: the run fails that step for that reason.
    const run = await call<Record<string, unknown>>(session, 'run_backend_workflow', { backendId: BACKEND_ID, id: 'digest_flow' });
    expect(JSON.stringify(run.data)).toMatch(/Weekly Digest.{0,40}not found/);
  });
});
