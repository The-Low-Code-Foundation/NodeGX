/**
 * P140 SBO-006 — "give Marie access to orders only" is ONE tool call, and the backend enforces it.
 *
 * Driven over MCP against a real nodegx-backend over HTTP. The backend is bundled from THIS checkout's
 * source into a temp dir (the build config `scripts/build.js` exports, as ISL-042 does), never read from
 * `dist/`: in a worktree `dist/` is a link to the primary checkout's build, and anywhere else it can be
 * stale — either way it would grade a backend that has no back office.
 *
 * The consequence is graded, not the call: after the one call Marie signs into the back office, reaches
 * the orders, may change the field she was given and not another, and is refused the customers.
 */
import { spawn, ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { connect, TestSession, call, reveal } from './helpers';

const BACKEND_DIR = path.join(__dirname, '..', '..', 'nodegx-backend');
const FIXTURE = path.join(__dirname, 'fixtures', 'demo-app');
const ADMIN_APP = path.join(BACKEND_DIR, 'build', 'admin', 'app.js.txt');

jest.setTimeout(90000);

interface Answer {
  status: number;
  json: any;
}

async function http(base: string, method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer> {
  const res = await fetch(base + p, {
    method,
    headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let json: any = text;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, json };
}

describe('P140 SBO-006 set_backoffice_access (live backend bundled from this source)', () => {
  let proc: ChildProcess;
  let base = '';
  let adminToken = '';
  let session: TestSession;
  const tmp: string[] = [];
  const prevBackendsDir = process.env.NODEGX_BACKENDS_DIR;
  const admin = (method: string, p: string, body?: unknown) => http(base, method, p, body, { authorization: `Bearer ${adminToken}` });

  beforeAll(async () => {
    const mk = (prefix: string) => {
      const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
      tmp.push(d);
      return d;
    };
    // The bundle inlines the admin app; build it only if this checkout has none yet.
    if (!fs.existsSync(ADMIN_APP)) {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      await require(path.join(BACKEND_DIR, 'scripts', 'build-admin-app.js')).buildAdminApp();
    }
    const outDir = mk('p140-mcp-bundle-');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const esbuild = require('esbuild');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { shared } = require(path.join(BACKEND_DIR, 'scripts', 'build.js'));
    await esbuild.build({ ...shared, logLevel: 'error', entryPoints: [path.join(BACKEND_DIR, 'src', 'cli.ts')], outfile: path.join(outDir, 'cli.js') });

    const dataDir = mk('p140-mcp-data-');
    proc = spawn(process.execPath, [path.join(outDir, 'cli.js'), 'serve', '--data-dir', dataDir, '--port', '0'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const port = await new Promise<number>((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error(`backend did not become ready:\n${buf}`)), 30000);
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
    base = `http://127.0.0.1:${port}`;
    adminToken = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf8')).adminToken;

    // The discovery layout the tools read.
    const backendsDir = mk('p140-mcp-backends-');
    const id = 'p140_shop';
    fs.mkdirSync(path.join(backendsDir, id));
    fs.writeFileSync(path.join(backendsDir, id, 'config.json'), JSON.stringify({ id, name: 'Corner Shop', port }));
    fs.copyFileSync(path.join(dataDir, 'secrets.json'), path.join(backendsDir, id, 'secrets.json'));
    process.env.NODEGX_BACKENDS_DIR = backendsDir;

    for (const [table, columns] of [
      ['Order', [{ name: 'number', type: 'String' }, { name: 'total', type: 'Number' }, { name: 'status', type: 'String' }]],
      ['Customer', [{ name: 'name', type: 'String' }]]
    ] as const) {
      expect((await admin('POST', '/admin/schema', { action: 'createTable', table, columns })).status).toBe(200);
    }
    expect((await admin('POST', '/api/Order', { number: 'A-1', total: 12, status: 'new' })).status).toBe(201);
    for (const username of ['marie', 'pat']) {
      const made = await admin('POST', '/admin/users', { username, email: `${username}@shop.test`, password: `pw-${username}-123456` });
      expect(made.status).toBe(201);
    }

    const projectDir = mk('p140-mcp-proj-');
    fs.cpSync(FIXTURE, projectDir, { recursive: true });
    session = await connect(projectDir, true);
    await reveal(session, 'backend');
  });

  afterAll(async () => {
    if (session) await session.close();
    if (proc) proc.kill('SIGTERM');
    for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
    if (prevBackendsDir === undefined) delete process.env.NODEGX_BACKENDS_DIR;
    else process.env.NODEGX_BACKENDS_DIR = prevBackendsDir;
  });

  const signIn = async (who: string) => http(base, 'POST', '/_admin/login', { email: `${who}@shop.test`, password: `pw-${who}-123456` });

  it('before the call Marie has no back office', async () => {
    const login = await signIn('marie');
    expect(login.status).toBe(401);
  });

  it('one call: the role, its access to Order (status changeable), and Marie in it', async () => {
    const r = await call<any>(session, 'set_backoffice_access', {
      role: 'staff',
      collections: { Order: { fields: ['number', 'status'], edit: ['status'] } },
      addMembers: ['marie@shop.test']
    });
    expect(r.isError).toBe(false);
    expect(r.data.roleCreated).toBe(true);
    expect(r.data.grant).toEqual({ collections: { Order: { fields: ['number', 'status'], edit: ['status'] } } });
    expect(r.data.members).toEqual([expect.objectContaining({ who: 'marie@shop.test', added: true })]);
  });

  it('…and the backend enforces it: orders yes, the status yes, the total and the customers no', async () => {
    const login = await signIn('marie');
    expect([login.status, login.json.access]).toEqual([200, 'staff']);
    const marie = (method: string, p: string, body?: unknown) => http(base, method, p, body, { 'x-parse-session-token': login.json.sessionToken });

    const list = await marie('GET', '/admin/office/Order');
    expect(list.status).toBe(200);
    expect(list.json.results).toEqual([expect.objectContaining({ number: 'A-1', status: 'new' })]);
    expect(list.json.results[0]).not.toHaveProperty('total');
    const id = list.json.results[0].objectId;

    expect((await marie('PUT', `/admin/office/Order/${id}`, { status: 'ready' })).status).toBe(200);
    const total = await marie('PUT', `/admin/office/Order/${id}`, { total: 0 });
    expect(total.status).toBe(403);
    expect((await marie('GET', '/admin/office/Customer')).status).toBe(403);
    expect((await marie('GET', '/admin/users')).status).toBe(401);
  });

  it('get_backoffice_access reads it back, with the pages this backend has', async () => {
    const r = await call<any>(session, 'get_backoffice_access', {});
    expect(r.isError).toBe(false);
    expect(r.data.config.roles.staff).toEqual({ collections: { Order: { fields: ['number', 'status'], edit: ['status'] } } });
    expect(Array.isArray(r.data.pages)).toBe(true);
  });

  it('naming only people keeps what the role has (adding Pat does not empty "staff")', async () => {
    const r = await call<any>(session, 'set_backoffice_access', { role: 'staff', addMembers: ['pat'] });
    expect(r.isError).toBe(false);
    expect(r.data.grant).toEqual({ collections: { Order: { fields: ['number', 'status'], edit: ['status'] } } });
    expect((await signIn('pat')).json.access).toBe('staff');
  });

  it('a name that matches nobody is an error the agent sees, and nothing changes', async () => {
    const r = await call<any>(session, 'set_backoffice_access', { role: 'staff', collections: { Customer: {} }, addMembers: ['nobody@shop.test'] });
    expect(r.isError).toBe(true);
    expect(r.data.error.message).toMatch(/Nobody on this backend is "nobody@shop.test".*Nothing was changed/);
    const after = await call<any>(session, 'get_backoffice_access', {});
    expect(after.data.config.roles.staff.collections).not.toHaveProperty('Customer');
  });

  it('remove: true takes the access away, and Marie is shut out again', async () => {
    const r = await call<any>(session, 'set_backoffice_access', { role: 'staff', remove: true });
    expect(r.isError).toBe(false);
    expect(r.data).toEqual({ role: 'staff', removed: true });
    expect((await signIn('marie')).status).toBe(401);
  });
});
