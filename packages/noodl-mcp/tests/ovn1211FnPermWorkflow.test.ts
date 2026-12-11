/**
 * OVN1211-FNPERMWARNWORKFLOW (n1-kit-stranger, 2026-12-11): the club stranger's working `book-court` workflow, callable
 * and run as the system, got "No function called book-court is on this backend yet … this trigger fails every time it
 * fires" from set_function_permissions: a callable workflow answers `POST /functions/<id>` too, and a rule is not a
 * trigger. Its own backend (P127ProjectFiles' backend is near its admin rate limit). Control: at backend-first the
 * first case's warning is the trigger sentence (the old spec asserted exactly it).
 */
import { spawn, ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import * as net from 'net';

import { connect, TestSession, call, reveal } from './helpers';

const BACKEND_CLI = path.join(__dirname, '..', '..', 'nodegx-backend', 'dist', 'cli.js');
const FIXTURE = path.join(__dirname, 'fixtures', 'demo-app');
const ID = 'ovn1211_fnperm';

const describeOrSkip = fs.existsSync(BACKEND_CLI) ? describe : describe.skip;
jest.setTimeout(40000);

async function startBackend(): Promise<{ proc: ChildProcess; port: number; backendsDir: string; dataDir: string }> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovn1211-fnperm-data-'));
  const proc = spawn(process.execPath, [BACKEND_CLI, 'serve', '--data-dir', dataDir, '--port', '0', '--enforce-rules'], {
    stdio: ['ignore', 'pipe', 'pipe']
  });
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
  const backendsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovn1211-fnperm-backends-'));
  fs.mkdirSync(path.join(backendsDir, ID));
  fs.writeFileSync(path.join(backendsDir, ID, 'config.json'), JSON.stringify({ id: ID, name: 'Court bookings', port }));
  fs.copyFileSync(path.join(dataDir, 'secrets.json'), path.join(backendsDir, ID, 'secrets.json'));
  return { proc, port, backendsDir, dataDir };
}

function bindProject(projectDir: string, instanceId: string, port: number): void {
  const file = path.join(projectDir, 'nodegx.project.json');
  const project = JSON.parse(fs.readFileSync(file, 'utf-8'));
  project.metadata = {
    ...(project.metadata || {}),
    cloudservices: { instanceId, endpoint: `http://127.0.0.1:${port}`, appId: instanceId, type: 'nodegx' }
  };
  fs.writeFileSync(file, JSON.stringify(project, null, 2));
}


describeOrSkip('OVN1211-FNPERMWARNWORKFLOW — a rule for a callable workflow', () => {
  let backend: Awaited<ReturnType<typeof startBackend>>;
  let session: TestSession;
  let projectDir: string;
  const prevBackendsDir = process.env.NODEGX_BACKENDS_DIR;

  beforeAll(async () => {
    backend = await startBackend();
    process.env.NODEGX_BACKENDS_DIR = backend.backendsDir;
    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovn1211-fnperm-proj-'));
    fs.cpSync(FIXTURE, projectDir, { recursive: true });
    bindProject(projectDir, ID, backend.port);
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
    fs.rmSync(projectDir, { recursive: true, force: true });
    if (prevBackendsDir === undefined) delete process.env.NODEGX_BACKENDS_DIR;
    else process.env.NODEGX_BACKENDS_DIR = prevBackendsDir;
  });

  it('carries no warning', async () => {
    const made = await call(session, 'create_backend_workflow', {
      id: 'book-court',
      entry: 'done',
      callable: true,
      steps: [{ id: 'done', kind: 'return', params: { value: 'ok' } }]
    });
    expect(made.isError).toBe(false);
    const set = await call<{ warning?: string }>(session, 'set_function_permissions', { function: 'book-court', call: 'authenticated', runAs: 'system' });
    expect(set.isError).toBe(false);
    expect(set.data.warning).toBeUndefined();
  });

  it('a rule for a name nothing answers yet is kept, and its warning names no trigger', async () => {
    const set = await call<{ warning?: string }>(session, 'set_function_permissions', { function: 'cancel-court', call: 'authenticated' });
    expect(set.isError).toBe(false);
    expect(set.data.warning).toMatch(/No function or callable workflow called "cancel-court" is on this backend yet: the rule is kept/);
    expect(set.data.warning).not.toMatch(/trigger/);
  });

  it('a workflow that is not callable does not count', async () => {
    expect((await call(session, 'create_backend_workflow', { id: 'nightly', entry: 'done', steps: [{ id: 'done', kind: 'return', params: { value: 'ok' } }] })).isError).toBe(false);
    const set = await call<{ warning?: string }>(session, 'set_function_permissions', { function: 'nightly', call: 'authenticated' });
    expect(set.data.warning).toMatch(/No function or callable workflow called "nightly"/);
  });
});
