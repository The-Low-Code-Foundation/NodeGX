/**
 * P127 BKO-001 — what the agent writes to its project's backend is kept in the project.
 *
 * Before: `set_collection_permissions`, the trigger tools and the workflow tools wrote the running
 * backend only, so an agent-built app's rules, reminders and workflows were on one machine
 * (P127-BKO001-BACKENDONLY; the rules half measured in OWN-026 test 2). Now each write goes to the
 * backend first and then into `nodegx.security.json` / `nodegx.automations.json`, both or neither.
 *
 * Driven over MCP against a REAL backend (`nodegx-backend/dist/cli.js`), discovered as the tools
 * discover one, with the project bound to it by `metadata.cloudservices.instanceId`.
 */
import { spawn, ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import * as net from 'net';

import { BackendClient, listBackends } from '../src/backend/client';
import { connect, TestSession, call, reveal } from './helpers';

const BACKEND_CLI = path.join(__dirname, '..', '..', 'nodegx-backend', 'dist', 'cli.js');
const FIXTURE = path.join(__dirname, 'fixtures', 'demo-app');
const ID = 'p127_backend';

const describeOrSkip = fs.existsSync(BACKEND_CLI) ? describe : describe.skip;
jest.setTimeout(40000);

async function startBackend(): Promise<{ proc: ChildProcess; port: number; backendsDir: string; dataDir: string }> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p127-data-'));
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
  const backendsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p127-backends-'));
  fs.mkdirSync(path.join(backendsDir, ID));
  fs.writeFileSync(path.join(backendsDir, ID, 'config.json'), JSON.stringify({ id: ID, name: 'P127 Backend', port }));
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

const readJson = (file: string) => JSON.parse(fs.readFileSync(file, 'utf-8'));

describeOrSkip('P127 BKO-001 — the agent’s backend writes reach the project’s files', () => {
  let backend: Awaited<ReturnType<typeof startBackend>>;
  let session: TestSession;
  let projectDir: string;
  let automations: string;
  let rules: string;
  const prevBackendsDir = process.env.NODEGX_BACKENDS_DIR;

  beforeAll(async () => {
    backend = await startBackend();
    process.env.NODEGX_BACKENDS_DIR = backend.backendsDir;
    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p127-proj-'));
    fs.cpSync(FIXTURE, projectDir, { recursive: true });
    bindProject(projectDir, ID, backend.port);
    automations = path.join(projectDir, 'nodegx.automations.json');
    rules = path.join(projectDir, 'nodegx.security.json');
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

  it('a schedule the agent adds is in nodegx.automations.json, with no run state', async () => {
    expect(fs.existsSync(automations)).toBe(false);
    const made = await call<{ trigger: { id: string }; project: { written: boolean; file: string }; warning?: string }>(session, 'create_backend_trigger', {
      type: 'schedule',
      name: 'Every day at 9',
      target: { kind: 'function', name: 'sendReminders' },
      schedule: { cron: '0 9 * * *', missedFirePolicy: 'skip' }
    });
    expect(made.isError).toBe(false);
    expect(made.data.project).toEqual({ file: 'nodegx.automations.json', written: true });
    // P127-BKO006-TRIGGERNAME: nothing called sendReminders is deployed here, so the answer says it will fail
    expect(made.data.warning).toMatch(/No function called "sendReminders" is on this backend yet/);
    const file = readJson(automations);
    expect(file.triggers).toEqual([
      {
        id: made.data.trigger.id,
        type: 'schedule',
        name: 'Every day at 9',
        enabled: true,
        target: { kind: 'function', name: 'sendReminders' },
        schedule: { cron: '0 9 * * *', missedFirePolicy: 'skip' }
      }
    ]);
    expect(JSON.stringify(file)).not.toMatch(/createdAt|updatedAt|status|fireCount/);

    // P127-BKO006-NOFIRE: the agent fires it once, now, without re-timing it; the project's file is not touched
    const before = fs.readFileSync(automations, 'utf-8');
    const fired = await call<{ fired: boolean; result: { ok: boolean; error?: string } }>(session, 'fire_backend_trigger', { id: made.data.trigger.id });
    expect(fired.isError).toBe(false);
    expect(fired.data.fired).toBe(true);
    expect(fired.data.result).toMatchObject({ ok: false, error: expect.stringMatching(/"sendReminders" not found/) });
    expect(fs.readFileSync(automations, 'utf-8')).toBe(before);
  });

  it('turning it off and changing its time follow into the file', async () => {
    const id = readJson(automations).triggers[0].id;
    expect((await call(session, 'set_backend_trigger_enabled', { id, enabled: false })).isError).toBe(false);
    expect(readJson(automations).triggers[0].enabled).toBe(false);
    const moved = await call(session, 'update_backend_trigger', {
      id,
      type: 'schedule',
      enabled: false,
      target: { kind: 'function', name: 'sendReminders' },
      schedule: { cron: '0 10 * * *', missedFirePolicy: 'skip' }
    });
    expect(moved.isError).toBe(false);
    expect(readJson(automations).triggers[0].schedule.cron).toBe('0 10 * * *');
  });

  it('a webhook is kept without its secret, which still comes back once to the agent', async () => {
    const hook = await call<{ trigger: { id: string }; secret: string }>(session, 'create_backend_trigger', {
      type: 'webhook',
      target: { kind: 'function', name: 'orderPaid' },
      webhook: { slug: 'order-paid' }
    });
    expect(hook.data.secret).toMatch(/^whsec_/);
    const text = fs.readFileSync(automations, 'utf-8');
    expect(text).toContain('order-paid');
    expect(text).not.toContain(hook.data.secret);
    expect(text).not.toContain('whsec_');
  });

  it('a workflow is kept, and deleting it removes it from the file', async () => {
    const made = await call<{ workflow: { id: string } }>(session, 'create_backend_workflow', {
      id: 'tidy-up',
      name: 'Tidy up',
      entry: 'a',
      steps: [{ id: 'a', kind: 'call-function', ref: 'archiveDone' }]
    });
    expect(made.isError).toBe(false);
    expect(readJson(automations).workflows.map((w: { id: string }) => w.id)).toEqual(['tidy-up']);
    expect((await call(session, 'delete_backend_workflow', { id: 'tidy-up' })).isError).toBe(false);
    expect(readJson(automations).workflows).toEqual([]);
  });

  it('a rule the agent sets makes the project a nodegx.security.json, switched on; a reset takes it out', async () => {
    expect(fs.existsSync(rules)).toBe(false);
    const lock = await call<{ project: { written: boolean } }>(session, 'set_collection_permissions', {
      collection: 'Books',
      permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'nobody', delete: 'nobody' },
      creatorOwns: true
    });
    expect(lock.isError).toBe(false);
    expect(lock.data.project.written).toBe(true);
    const file = readJson(rules);
    expect(file.devOpen).toBe(false);
    expect(file.collections.Books.permissions.update).toBe('nobody');
    expect(file.collections.Books.creatorOwns).toBe(true);
    expect((await call(session, 'reset_collection_permissions', { collection: 'Books' })).isError).toBe(false);
    expect(readJson(rules).collections.Books).toBeUndefined();
  });

  // P127-S9-FNLIMITFILEONLY: two strangers were told to write a function's rate limit into the rules file by
  // hand; the running backend never loaded it. The tool writes both, and the backend is what is measured.
  it('🔴 a function’s rate limit the agent sets is on the running backend AND in nodegx.security.json; a reset takes it out of both', async () => {
    const client = new BackendClient(listBackends().find((b) => b.id === ID)!);
    const onBackend = async () =>
      ((await client.request('GET', '/admin/permissions')).json as { config: { functions: Record<string, unknown> } }).config.functions['Send Reminder'];
    expect(await onBackend()).toBeUndefined();

    const set = await call<{ project: { written: boolean }; warning?: string }>(session, 'set_function_permissions', {
      function: 'Send Reminder',
      rateLimit: { ratePerMinute: 120, burst: 60 }
    });
    expect(set.isError).toBe(false);
    expect(set.data.project).toEqual({ file: 'nodegx.security.json', written: true });
    // OVN1211-FNPERMWARNWORKFLOW: a rule is not a trigger, so its warning does not say one fails.
    expect(set.data.warning).toMatch(/No function or callable workflow called "Send Reminder" is on this backend yet: the rule is kept/);
    expect(set.data.warning).not.toMatch(/trigger/);
    expect(await onBackend()).toEqual({ rateLimit: { ratePerMinute: 120, burst: 60 } });
    // what the backend's limiter resolves for it, not only what its config holds
    const listed = (await client.request('GET', '/admin/permissions/functions')).json as {
      functions: { name: string; effectiveRateLimit: unknown; rateLimitSource: string }[];
    };
    expect(listed.functions.find((f) => f.name === 'Send Reminder')).toMatchObject({
      effectiveRateLimit: { ratePerMinute: 120, burst: 60 },
      rateLimitSource: 'declared'
    });
    expect(readJson(rules).functions['Send Reminder']).toEqual({ rateLimit: { ratePerMinute: 120, burst: 60 } });

    // a second field merges; null puts one back to the default
    expect((await call(session, 'set_function_permissions', { function: 'Send Reminder', call: 'authenticated' })).isError).toBe(false);
    expect(readJson(rules).functions['Send Reminder']).toEqual({ rateLimit: { ratePerMinute: 120, burst: 60 }, call: 'authenticated' });
    expect((await call(session, 'set_function_permissions', { function: 'Send Reminder', rateLimit: null })).isError).toBe(false);
    expect(await onBackend()).toEqual({ call: 'authenticated' });
    expect(readJson(rules).functions['Send Reminder']).toEqual({ call: 'authenticated' });

    const both = await call(session, 'set_function_permissions', { function: 'Send Reminder', reset: true, call: 'public' });
    expect(both.isError).toBe(true);
    expect((await call(session, 'set_function_permissions', { function: 'Send Reminder', reset: true })).isError).toBe(false);
    expect(await onBackend()).toBeUndefined();
    expect(readJson(rules).functions?.['Send Reminder']).toBeUndefined();
  });

  it('🔴 both or neither: a function’s rule the file cannot take is taken off the backend again', async () => {
    const client = new BackendClient(listBackends().find((b) => b.id === ID)!);
    const before = fs.readFileSync(rules, 'utf-8');
    const blocker = `${rules}.tmp-${process.pid}`;
    fs.mkdirSync(blocker);
    try {
      const refused = await call(session, 'set_function_permissions', { function: 'Weekly Digest', rateLimit: { ratePerMinute: 10, burst: 10 } });
      expect(refused.isError).toBe(true);
      expect(JSON.stringify(refused.data)).toMatch(/put back as it was/);
    } finally {
      fs.rmSync(blocker, { recursive: true, force: true });
    }
    const config = (await client.request('GET', '/admin/permissions')).json as { config: { functions: Record<string, unknown> } };
    expect(config.config.functions['Weekly Digest']).toBeUndefined();
    expect(fs.readFileSync(rules, 'utf-8')).toBe(before);
  });

  it('🔴 both or neither: when the file cannot be written, the backend is put back', async () => {
    const before = fs.readFileSync(automations, 'utf-8');
    const listBefore = await call<{ triggers: { id: string }[] }>(session, 'list_backend_triggers');
    // A directory where the file's temporary copy would go makes the write fail after the backend took it.
    const blocker = `${automations}.tmp-${process.pid}`;
    fs.mkdirSync(blocker);
    try {
      const refused = await call<{ error?: { message: string } }>(session, 'create_backend_trigger', {
        type: 'schedule',
        target: { kind: 'function', name: 'nightly' },
        schedule: { cron: '0 2 * * *', missedFirePolicy: 'skip' }
      });
      expect(refused.isError).toBe(true);
      expect(JSON.stringify(refused.data)).toMatch(/put back as it was/);
    } finally {
      fs.rmSync(blocker, { recursive: true, force: true });
    }
    const listAfter = await call<{ triggers: { id: string }[] }>(session, 'list_backend_triggers');
    expect(listAfter.data.triggers.map((t) => t.id).sort()).toEqual(listBefore.data.triggers.map((t) => t.id).sort());
    expect(fs.readFileSync(automations, 'utf-8')).toBe(before);
  });

  it('a write to a backend that is not this project’s leaves the project alone, and says so', async () => {
    bindProject(projectDir, 'someone_elses', backend.port);
    try {
      const before = fs.readFileSync(automations, 'utf-8');
      const made = await call<{ project: { written: boolean; reason: string } }>(session, 'create_backend_trigger', {
        backendId: ID,
        type: 'schedule',
        target: { kind: 'function', name: 'other' },
        schedule: { cron: '0 4 * * *', missedFirePolicy: 'skip' }
      });
      expect(made.isError).toBe(false);
      expect(made.data.project.written).toBe(false);
      expect(made.data.project.reason).toMatch(/not this project's backend/);
      expect(fs.readFileSync(automations, 'utf-8')).toBe(before);
    } finally {
      bindProject(projectDir, ID, backend.port);
    }
  });

  describe('AC6 — a backend that went its own way is named, with both ways to agree', () => {
    type Drift = { state: string; backend: string | null; differences?: string[]; toKeepTheProjects?: string; toKeepTheBackends?: string; reason?: string };
    const prevRelayPort = process.env.NODEGX_RELAY_PORT;

    beforeAll(async () => {
      await reveal(session, 'project');
      // session_status asks an editor first: point it at a port nobody listens on, never at a real editor.
      const probe = net.createServer();
      await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
      process.env.NODEGX_RELAY_PORT = String((probe.address() as net.AddressInfo).port);
      await new Promise<void>((resolve) => probe.close(() => resolve()));
    });

    afterAll(() => {
      if (prevRelayPort === undefined) delete process.env.NODEGX_RELAY_PORT;
      else process.env.NODEGX_RELAY_PORT = prevRelayPort;
    });

    let dailyId = '';
    const drift = async (tool: 'get_project_info' | 'session_status') =>
      (await call<{ automations?: Drift }>(session, tool, {})).data.automations;

    it('🔴 a trigger made on the backend alone, and one changed there, read as drift in get_project_info and session_status', async () => {
      // The admin page's path: straight to the backend, no tool, so the file is not told.
      const client = new BackendClient(listBackends().find((b) => b.id === ID)!);
      const daily = readJson(automations).triggers.find((t: { type: string }) => t.type === 'schedule');
      await client.request('PUT', `/admin/triggers/${encodeURIComponent(daily.id)}`, {
        ...daily,
        schedule: { ...daily.schedule, cron: '30 7 * * *' }
      });
      dailyId = daily.id;
      const other = (await call<{ triggers: { id: string; target: { name: string } }[] }>(session, 'list_backend_triggers')).data.triggers.find(
        (t) => t.target.name === 'other'
      )!;

      for (const tool of ['get_project_info', 'session_status'] as const) {
        const said = await drift(tool);
        expect(said?.state).toBe('drift');
        expect(said?.backend).toBe(ID);
        expect(said?.differences).toEqual(
          expect.arrayContaining([
            `trigger "${daily.id}" differs between the project and the backend`,
            `trigger "${other.id}" is on the backend, not in the project`
          ])
        );
        expect(said?.toKeepTheProjects).toMatch(/update_/);
        expect(said?.toKeepTheBackends).toMatch(/set_backend_trigger_enabled/);
      }
    });

    it('keeping the backend’s, through the tools the answer names, makes them agree', async () => {
      const { triggers } = (await call<{ triggers: { id: string; enabled: boolean }[] }>(session, 'list_backend_triggers')).data;
      for (const t of triggers) {
        expect((await call(session, 'set_backend_trigger_enabled', { id: t.id, enabled: t.enabled !== false })).isError).toBe(false);
      }
      const said = await drift('get_project_info');
      expect(said?.state).toBe('agree');
      expect(readJson(automations).triggers.find((t: { id: string }) => t.id === dailyId).schedule.cron).toBe('30 7 * * *');
    });

    it('a backend that cannot be read is "unknown", never "agree"', async () => {
      bindProject(projectDir, 'not_on_this_machine', backend.port);
      try {
        const said = await drift('get_project_info');
        expect(said?.state).toBe('unknown');
        expect(said?.reason).toMatch(/not on this machine/);
      } finally {
        bindProject(projectDir, ID, backend.port);
      }
    });
  });

  describe('BKO-005 — a trigger the person changes in Studio is told to the agent by what_changed_since', () => {
    type Said = { automations?: string[]; note: string };
    const changed = async () => (await call<Said>(session, 'what_changed_since', {})).data;
    /** What Studio's POST /api/automations/trigger does (nodegx-studio editor/serve.mjs setTrigger): the backend, then the file's entry by id. */
    async function studio(id: string, change: { enabled?: boolean; cron?: string }) {
      const client = new BackendClient(listBackends().find((b) => b.id === ID)!);
      const path_ = `/admin/triggers/${encodeURIComponent(id)}`;
      if (change.cron) {
        const { json } = await client.request('GET', path_);
        const was = (json as { trigger: { schedule: object } }).trigger;
        await client.request('PUT', path_, { ...was, schedule: { ...was.schedule, cron: change.cron } });
      } else await client.request('POST', `${path_}/enabled`, { enabled: change.enabled });
      const file = readJson(automations);
      const t = file.triggers.find((x: { id: string }) => x.id === id);
      if (change.cron) t.schedule.cron = change.cron;
      else t.enabled = change.enabled;
      fs.writeFileSync(automations, JSON.stringify(file, null, 2) + '\n');
    }
    // the first schedule in the file, as the tests before left it; said as the agent's answer says a trigger
    let daily: { id: string; name?: string; schedule: { cron: string } };
    const who = () => `trigger "${daily.name ?? daily.id}"${daily.name ? ` (${daily.id})` : ''}`;

    beforeAll(async () => {
      daily = readJson(automations).triggers.find((t: { type: string }) => t.type === 'schedule');
      await changed(); // whatever came before is told
    });

    it('the agent’s own writes are not told back to it', async () => {
      expect((await call(session, 'set_backend_trigger_enabled', { id: daily.id, enabled: true })).isError).toBe(false);
      expect((await changed()).automations).toBeUndefined();
    });

    it('turned off in Studio: what_changed_since says so, once, and list_backend_triggers agrees', async () => {
      await studio(daily.id, { enabled: false });
      const said = await changed();
      expect(said.automations).toEqual([`${who()} was turned off`]);
      expect(said.note).toMatch(/list_backend_triggers already agrees/);
      const listed = (await call<{ triggers: { id: string; enabled: boolean }[] }>(session, 'list_backend_triggers')).data.triggers;
      expect(listed.find((t) => t.id === daily.id)?.enabled).toBe(false);
      expect((await changed()).automations).toBeUndefined();
    });

    it('moved to 10:00 in Studio: said in the schedule’s words, and the backend agrees', async () => {
      const from = daily.schedule.cron;
      expect(from).toMatch(/^\d+ \d+ \* \* \*$/);
      await studio(daily.id, { cron: '0 10 * * *' });
      const [m, h] = from.split(' ').map(Number);
      const at = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      expect((await changed()).automations).toEqual([`${who()} was moved from Every day at ${at} (${from}) to Every day at 10:00 (0 10 * * *)`]);
      const listed = (await call<{ triggers: { id: string; schedule?: { cron: string } }[] }>(session, 'list_backend_triggers')).data.triggers;
      expect(listed.find((t) => t.id === daily.id)?.schedule?.cron).toBe('0 10 * * *');
    });

    it('🔴 a change the person made is still told after the agent writes another trigger', async () => {
      await studio(daily.id, { enabled: true });
      const made = await call(session, 'create_backend_trigger', {
        type: 'schedule',
        target: { kind: 'function', name: 'weekly' },
        schedule: { cron: '0 8 * * 1', missedFirePolicy: 'skip' }
      });
      expect(made.isError).toBe(false);
      expect((await changed()).automations).toEqual(expect.arrayContaining([`${who()} was turned on`]));
    });
  });
});

// Its own backend: the group above uses up most of what one backend allows an admin in a burst.
describeOrSkip('P144 CHA-001 — what assistants may change is kept in the project too', () => {
  let backend: Awaited<ReturnType<typeof startBackend>>;
  let session: TestSession;
  let projectDir: string;
  let rules: string;
  const prevBackendsDir = process.env.NODEGX_BACKENDS_DIR;

  beforeAll(async () => {
    backend = await startBackend();
    process.env.NODEGX_BACKENDS_DIR = backend.backendsDir;
    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p144-proj-'));
    fs.cpSync(FIXTURE, projectDir, { recursive: true });
    bindProject(projectDir, ID, backend.port);
    rules = path.join(projectDir, 'nodegx.security.json');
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

  // P144 CHA-001: opening something to assistants is a rule like any other, so it leaves this machine with the project.
  it('opens a collection and a function to chat assistants, on the backend and in the file, and closes them', async () => {
    expect((await call(session, 'set_collection_permissions', { collection: 'Books', assistants: ['create'] })).isError).toBe(false);
    expect(readJson(rules).collections.Books.assistants).toEqual(['create']);
    expect((await call(session, 'set_function_permissions', { function: 'Send Reminder', assistants: true })).isError).toBe(false);
    expect(readJson(rules).functions['Send Reminder']).toEqual({ assistants: true });
    // Another field of the same rule does not close it.
    expect((await call(session, 'set_collection_permissions', { collection: 'Books', creatorOwns: true })).isError).toBe(false);
    expect(readJson(rules).collections.Books.assistants).toEqual(['create']);
    expect((await call(session, 'set_collection_permissions', { collection: 'Books', assistants: false })).isError).toBe(false);
    expect(readJson(rules).collections.Books.assistants).toBe(false);
    expect((await call(session, 'set_collection_permissions', { collection: 'Books', assistants: ['delete'] })).isError).toBe(true);
    expect((await call(session, 'set_function_permissions', { function: 'Send Reminder', reset: true })).isError).toBe(false);
    expect((await call(session, 'reset_collection_permissions', { collection: 'Books' })).isError).toBe(false);
  });
});
