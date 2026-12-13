/**
 * P140 SBO-001/002 — the staff back office on Node: a real `BackendService`, locked, spoken to over HTTP only.
 * The cases are `helpers/p140-staff.ts`, shared with the workerd spec (`p140-staff-backoffice-workerd.test.ts`).
 *
 * Beside them, what only this process can grade: a page registered by another module (the inbox's way in, SBO-002)
 * reaches its role with no setting, and the gate is not relaxed by dev-open.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { registerOfficePage, unregisterOfficePageForTests } from '../src/admin/office/pages';
import { BackendService } from '../src/service';
import { ORDER_INVARIANTS, call, describeStaffBackoffice, type Target } from './helpers/p140-staff';

jest.setTimeout(60000);

const POLICY = {
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' },
    creatorOwns: true
  },
  // The app's own rules keep Orders from every signed-in person: the back office is not the app.
  collections: {
    Order: {
      permissions: { find: 'role:admin', get: 'role:admin', create: 'role:admin', update: 'role:admin', delete: 'nobody' },
      // What must stay true about an order (ruling n-staff: these bind staff too): it goes forward, never back, and is
      // deleted only while it is new.
      onlyWhile: ORDER_INVARIANTS
    }
  },
  functions: {},
  files: { upload: 'authenticated', read: 'public', delete: 'nobody' },
  signup: 'public'
};

async function start(name: string, policy: object): Promise<{ service: BackendService; dataDir: string; target: Target }> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), `nodegx-p140-${name}-`));
  fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(policy));
  fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
  const readonlyToken = 'p140-readonly-' + Math.random().toString(36).slice(2);
  const service = new BackendService({ dataDir, port: 0, backendId: `p140${name}`, backendName: 'P140', readonlyToken });
  const started = await service.start();
  const adminToken = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf-8')).adminToken;
  return { service, dataDir, target: { base: started.listen.url, adminToken, readonlyToken } };
}

let locked: Awaited<ReturnType<typeof start>>;

beforeAll(async () => {
  locked = await start('node', POLICY);
});

afterAll(async () => {
  await locked.service.stop();
  fs.rmSync(locked.dataDir, { recursive: true, force: true });
});

describeStaffBackoffice('Node', () => locked.target, { node: true });

describe('P140 SBO-002: a page another module registers', () => {
  const admin = (method: string, p: string, body?: unknown) =>
    call(locked.target.base, method, p, body, { authorization: `Bearer ${locked.target.adminToken}` });

  beforeAll(() => {
    registerOfficePage({ id: 'p140-inbox', label: 'Inbox', roles: ['approver'] });
  });
  afterAll(() => unregisterOfficePageForTests('p140-inbox'));

  it('reaches its own role with no setting: an approver signs in and whoami lists the page', async () => {
    // Since the merge with P139 every backend has `approver` from its first start, and the real inbox is registered.
    expect((await admin('GET', '/admin/roles')).json.roles.map((r: { name: string }) => r.name)).toContain('approver');
    const made = await admin('POST', '/admin/users', { username: 'ali', email: 'ali@example.test', password: 'pw-ali-123456', roles: ['approver'] });
    expect([made.status, made.json && made.json.error]).toEqual([201, undefined]);
    const login = await call(locked.target.base, 'POST', '/_admin/login', { email: 'ali@example.test', password: 'pw-ali-123456' });
    expect([login.status, login.json.access]).toEqual([200, 'staff']);
    const who = await call(locked.target.base, 'GET', '/_admin/whoami', undefined, { 'x-parse-session-token': login.json.sessionToken });
    expect(who.json.office).toEqual({
      pages: [
        { id: 'inbox', label: 'Waiting for you' },
        { id: 'p140-inbox', label: 'Inbox' }
      ],
      collections: {}
    });
    // Its page is not a collection: the approver still reaches no record.
    expect((await call(locked.target.base, 'GET', '/admin/office/Order', undefined, { 'x-parse-session-token': login.json.sessionToken })).status).toBe(403);
  });

  it('a grant may name it for another role, and lists it among the pages a grant can name', async () => {
    const r = await admin('PUT', '/admin/backoffice/roles/clerk', { pages: ['p140-inbox'] });
    expect(r.status).toBe(200);
    const config = await admin('GET', '/admin/backoffice');
    expect(config.json.pages).toContainEqual({ id: 'p140-inbox', label: 'Inbox', roles: ['approver'] });
    expect(config.json.config.roles.clerk).toEqual({ pages: ['p140-inbox'] });
  });
});

describe('P140: dev-open does not relax the page gate (FH-024, as for admin)', () => {
  let open: Awaited<ReturnType<typeof start>>;
  beforeAll(async () => {
    open = await start('open', { ...POLICY, devOpen: true });
  });
  afterAll(async () => {
    await open.service.stop();
    fs.rmSync(open.dataDir, { recursive: true, force: true });
  });

  it('nobody signed in is refused a back-office page and whoami on a dev-open backend', async () => {
    expect((await call(open.target.base, 'GET', '/admin/office/Order')).status).toBe(401);
    expect((await call(open.target.base, 'GET', '/_admin/whoami')).status).toBe(401);
    expect((await call(open.target.base, 'PUT', '/admin/backoffice/roles/x', { pages: [] })).status).toBe(401);
  });
});

describe('P140: a backoffice.json that is not valid shuts the back office, loudly', () => {
  it('staff are refused with the file named; the admin is unaffected', async () => {
    const file = path.join(locked.dataDir, 'backoffice.json');
    const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    fs.writeFileSync(file, JSON.stringify({ version: 1, roles: { staff: { collections: { Order: { edit: ['status'], typo: true } } } } }));
    try {
      const r = await call(locked.target.base, 'GET', '/admin/backoffice', undefined, { authorization: `Bearer ${locked.target.adminToken}` });
      expect(r.status).toBe(500);
      expect(r.json.error).toMatch(/backoffice\.json is invalid.*unknown key "typo"/);
      const who = await call(locked.target.base, 'GET', '/_admin/whoami', undefined, { authorization: `Bearer ${locked.target.adminToken}` });
      expect(who.status).toBe(200);
    } finally {
      if (before === null) fs.rmSync(file, { force: true });
      else fs.writeFileSync(file, before);
    }
  });
});
