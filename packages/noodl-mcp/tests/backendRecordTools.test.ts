/**
 * Backend audit item 12 (dev-docs/reviews/backend-audit-2026-12.md §6): the agent reads and writes single rows, to
 * seed an app and check what it wrote, with the person's data treated as theirs. `get_backend_record` and
 * `set_backend_record`, on the built backend with its rules on, each answer checked against the backend itself.
 * Online, the same writes are refused until allowed (`guildMcpLocalOnly.test.ts`).
 */
import { spawn, type ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { call, connect, reveal, type TestSession } from './helpers';

const BACKEND_CLI = path.join(__dirname, '..', '..', 'nodegx-backend', 'dist', 'cli.js');
const FIXTURE = path.join(__dirname, 'fixtures', 'demo-app');
const haveBundle = fs.existsSync(BACKEND_CLI);

jest.setTimeout(60000);

type Payload = Record<string, any>;

(haveBundle ? describe : describe.skip)('get_backend_record / set_backend_record (audit item 12)', () => {
  let proc: ChildProcess;
  let dataDir = '';
  let backendsDir = '';
  let projectDir = '';
  let base = '';
  let token = '';
  let session: TestSession;
  const prev = process.env.NODEGX_BACKENDS_DIR;

  const admin = async (method: string, route: string, body?: unknown): Promise<Payload> =>
    (await (
      await fetch(base + route, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body)
      })
    ).json()) as Payload;

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-record-data-'));
    fs.writeFileSync(
      path.join(dataDir, 'security.json'),
      JSON.stringify({
        version: 1,
        devOpen: false,
        defaults: { permissions: { find: 'nobody', get: 'nobody', create: 'nobody', update: 'nobody', delete: 'nobody' }, creatorOwns: false },
        collections: {},
        functions: {},
        files: { upload: 'nobody', read: 'nobody', delete: 'nobody' },
        signup: 'public'
      })
    );
    proc = spawn(process.execPath, [BACKEND_CLI, 'serve', '--data-dir', dataDir, '--port', '0'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const port = await new Promise<number>((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error(`backend did not become ready:\n${buf}`)), 30000);
      proc.stdout!.on('data', (c) => {
        buf += c.toString();
        const m = buf.match(/NODEGX_BACKEND_READY (\{.*\})/);
        if (m) {
          clearTimeout(timer);
          resolve(JSON.parse(m[1]).port);
        }
      });
      proc.on('exit', (code) => reject(new Error(`backend exited early (${code}):\n${buf}`)));
    });
    base = `http://127.0.0.1:${port}`;
    token = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf8')).adminToken;
    backendsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-record-backends-'));
    fs.mkdirSync(path.join(backendsDir, 'rows'));
    fs.writeFileSync(path.join(backendsDir, 'rows', 'config.json'), JSON.stringify({ id: 'rows', name: 'Rows', port }));
    fs.copyFileSync(path.join(dataDir, 'secrets.json'), path.join(backendsDir, 'rows', 'secrets.json'));
    process.env.NODEGX_BACKENDS_DIR = backendsDir;
    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-record-proj-'));
    fs.cpSync(FIXTURE, projectDir, { recursive: true });
    session = await connect(projectDir, true);
    await reveal(session, 'backend');
  });

  afterAll(async () => {
    if (session) await session.close();
    if (proc && proc.exitCode === null) proc.kill('SIGTERM');
    for (const d of [dataDir, backendsDir, projectDir]) if (d) fs.rmSync(d, { recursive: true, force: true });
    if (prev === undefined) delete process.env.NODEGX_BACKENDS_DIR;
    else process.env.NODEGX_BACKENDS_DIR = prev;
  });

  let teaId = '';

  it('creates one row and answers it as the backend holds it (rules that let nobody in do not apply to the admin)', async () => {
    const { isError, data } = await call<Payload>(session, 'set_backend_record', { collection: 'Order', set: { item: 'tea', qty: 2 } });
    expect(isError).toBe(false);
    teaId = data.created.objectId;
    expect(data.created).toMatchObject({ item: 'tea', qty: 2 });
    expect(await admin('GET', `/classes/Order/${teaId}`)).toMatchObject({ objectId: teaId, item: 'tea', qty: 2 });
  });

  it('reads one row by id, and says so when there is none', async () => {
    const one = await call<Payload>(session, 'get_backend_record', { collection: 'Order', objectId: teaId });
    expect(one.data).toMatchObject({ found: true, record: { objectId: teaId, item: 'tea' } });
    const none = await call<Payload>(session, 'get_backend_record', { collection: 'Order', objectId: 'nope' });
    expect(none.data).toEqual({ collection: 'Order', objectId: 'nope', found: false });
  });

  it('a `where` answers the first match and how many match, never the rows', async () => {
    await admin('POST', '/classes/Order', { item: 'cake', qty: 1 });
    await admin('POST', '/classes/Order', { item: 'cake', qty: 5 });
    const { data } = await call<Payload>(session, 'get_backend_record', { collection: 'Order', where: { item: 'cake' } });
    expect(data.matching).toBe(2);
    expect(data.first.item).toBe('cake');
    expect(Object.keys(data).sort()).toEqual(['collection', 'first', 'matching']);
  });

  it('changes one row and answers what each field was and is, and which changed', async () => {
    const { isError, data } = await call<Payload>(session, 'set_backend_record', { collection: 'Order', objectId: teaId, set: { qty: 3, item: 'tea' } });
    expect(isError).toBe(false);
    expect(data).toEqual({ collection: 'Order', objectId: teaId, was: { qty: 2, item: 'tea' }, now: { qty: 3, item: 'tea' }, changed: ['qty'] });
    expect((await admin('GET', `/classes/Order/${teaId}`)).qty).toBe(3);
  });

  it('refuses accounts and the backend\'s own tables, the fields the backend sets, an empty change and a missing row', async () => {
    await fetch(base + '/users', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'ada', password: 'pw-ada-1234567' }) });
    const read = await call<Payload>(session, 'get_backend_record', { collection: '_User', where: { username: 'ada' } });
    expect(read.data.error.code).toBe('invalid-argument');
    expect(JSON.stringify(read.data)).not.toContain('ada');
    const write = await call<Payload>(session, 'set_backend_record', { collection: '_Role', set: { name: 'owner' } });
    expect(write.data.error.code).toBe('invalid-argument');

    const reserved = await call<Payload>(session, 'set_backend_record', { collection: 'Order', objectId: teaId, set: { createdAt: '2000-01-01' } });
    expect(reserved.data.error.message).toMatch(/createdAt is the backend's to set/);
    const empty = await call<Payload>(session, 'set_backend_record', { collection: 'Order', objectId: teaId, set: {} });
    expect(empty.data.error.code).toBe('invalid-argument');
    const missing = await call<Payload>(session, 'set_backend_record', { collection: 'Order', objectId: 'nope', set: { qty: 1 } });
    expect(missing.data.error.code).toBe('not-found');
    expect((await admin('GET', '/classes/Order?count=1&limit=0')).count).toBe(3);
  });

  it('a read-only server offers the read and not the write', async () => {
    const ro = await connect(projectDir, false);
    try {
      await reveal(ro, 'backend');
      const names = (await ro.client.listTools()).tools.map((t) => t.name);
      expect(names).toContain('get_backend_record');
      expect(names).not.toContain('set_backend_record');
    } finally {
      await ro.close();
    }
  });
});
