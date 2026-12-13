/**
 * GUILD-MCPLOCALONLY — the cases an app that is online must pass, whatever runs it. Shared by the spec on a Node
 * backend (always runs) and the one on workerd, `wrangler dev`, the `--local` deploy's own runtime (opt-in).
 *
 * The app is found the way the tools find it in use: a `deployment.json` (mode 600) under `NODEGX_CLOUDFLARE_HOME`,
 * written in the shape `npx @nodegx/backend deploy cloudflare --local` writes (`url: null`, the address in its last
 * deploy). No local backend is configured (`NODEGX_BACKENDS_DIR` empty), so a call reaching it reached it by name.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { connect, reveal, type TestSession } from './helpers';

export interface OnlineApp {
  /** where it answers */
  base: string;
  /** its admin credential: what the record holds, and what must never come back out */
  adminToken: string;
}

export function writeDeployment(home: string, name: string, base: string, adminToken: string): string {
  const dir = path.join(home, name);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'deployment.json');
  const record = { name, bucket: null, url: null, adminToken, project: '/nowhere', deploys: [{ at: new Date().toISOString(), url: base, local: true }] };
  fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n', { mode: 0o600 });
  return file;
}

type Payload = Record<string, any>;

export function defineOnlineTargetCases(label: string, app: () => OnlineApp, fixture: string): void {
  const NAME = 'shop';
  const ID = `cloudflare:${NAME}`;
  let session: TestSession;
  let projectDir = '';
  let home = '';
  let noBackends = '';
  const seen: string[] = [];
  const saved: Record<string, string | undefined> = {};

  /** A tool call, every answer kept so the last case can look through all of them for the credential. */
  async function tool(name: string, args: Record<string, unknown> = {}): Promise<{ isError: boolean; data: Payload }> {
    const res = (await session.client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
    const text = res.content?.[0]?.text ?? '';
    seen.push(text);
    let data: Payload;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    return { isError: !!res.isError, data };
  }

  /** The backend as its admin sees it, beside the tools: how each case checks what really changed. */
  async function admin(method: string, route: string, body?: unknown): Promise<Payload> {
    const r = await fetch(app().base + route, {
      method,
      headers: { authorization: `Bearer ${app().adminToken}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return (await r.json()) as Payload;
  }
  const membersOf = async (role: string): Promise<string[]> =>
    ((await admin('GET', '/admin/roles')).roles || (await admin('GET', '/admin/roles')).results || []).find((r: Payload) => r.name === role)?.users ?? [];

  let userId = '';

  describe(`GUILD-MCPLOCALONLY on ${label}: the backend tools and an app that is online`, () => {
    beforeAll(async () => {
      for (const k of ['NODEGX_CLOUDFLARE_HOME', 'NODEGX_BACKENDS_DIR', 'NODEGX_ONLINE_WRITES']) saved[k] = process.env[k];
      home = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-deployed-'));
      noBackends = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-no-local-'));
      writeDeployment(home, NAME, app().base, app().adminToken);
      process.env.NODEGX_CLOUDFLARE_HOME = home;
      process.env.NODEGX_BACKENDS_DIR = noBackends;
      delete process.env.NODEGX_ONLINE_WRITES;

      // What a person's app online holds: a role, an account, an order (seeded by its admin, as the dashboard would).
      await admin('POST', '/admin/roles', { name: 'staff' });
      const signup = await fetch(app().base + '/users', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'marie', password: 'pw-marie-123456' })
      });
      userId = ((await signup.json()) as Payload).objectId;
      await admin('POST', '/classes/Order', { item: 'tea', qty: 2 });

      projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-online-proj-'));
      fs.cpSync(fixture, projectDir, { recursive: true });
      session = await connect(projectDir, true);
      await reveal(session, 'backend');
    });

    afterAll(async () => {
      if (session) await session.close();
      for (const d of [home, noBackends, projectDir]) if (d) fs.rmSync(d, { recursive: true, force: true });
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    });

    afterEach(() => {
      delete process.env.NODEGX_ONLINE_WRITES;
    });

    it('list_backends names the app with its address, read-only, and holds no credential', async () => {
      expect(userId).toBeTruthy();
      const { isError, data } = await tool('list_backends');
      expect(isError).toBe(false);
      const row = data.backends.find((b: Payload) => b.id === ID);
      expect(row).toEqual({ id: ID, name: NAME, url: app().base, online: { changes: 'read-only' }, reachable: true, hasAdminCredential: true });
    });

    it('a call that names no backend never lands on it', async () => {
      const { isError, data } = await tool('list_backend_roles');
      expect(isError).toBe(true);
      expect(data.error.code).toBe('no-backend');
    });

    it('reads reach it: its roles, its rules, an access check (a read sent as POST), one record', async () => {
      const roles = await tool('list_backend_roles', { backendId: ID });
      expect(roles.isError).toBe(false);
      expect(JSON.stringify(roles.data)).toContain('staff');

      const rules = await tool('get_backend_permissions', { backendId: ID });
      expect(rules.isError).toBe(false);

      const check = await tool('check_backend_access', { backendId: ID, principal: { kind: 'anonymous' }, collection: 'Order', op: 'find' });
      expect(check.isError).toBe(false);
      expect(typeof check.data.allowed === 'boolean' || 'decision' in check.data || 'allow' in check.data).toBe(true);

      const order = await tool('get_backend_record', { backendId: ID, collection: 'Order', where: { item: 'tea' } });
      expect(order.isError).toBe(false);
      expect(order.data.matching).toBe(1);
      expect(order.data.first.qty).toBe(2);
    });

    it('a change is refused before it is sent, says how to allow it, and nothing changed', async () => {
      const assign = await tool('assign_role_user', { backendId: ID, role: 'staff', userId });
      expect(assign.isError).toBe(true);
      expect(assign.data.error.code).toBe('read-only');
      expect(assign.data.error.message).toContain(`NODEGX_ONLINE_WRITES=${NAME}`);
      expect(await membersOf('staff')).not.toContain(userId);

      const write = await tool('set_backend_record', { backendId: ID, collection: 'Order', set: { item: 'cake', qty: 1 } });
      expect(write.data.error?.code).toBe('read-only');
      const imported = await tool('import_backend_collection', { backendId: ID, collection: 'Order', format: 'json', content: '[{"item":"jam"}]' });
      expect(imported.data.error?.code).toBe('read-only');
      expect((await admin('GET', '/classes/Order?count=1&limit=0')).count).toBe(1);
    });

    it('with the app allowed (NODEGX_ONLINE_WRITES), the record, the import and the role member reach it', async () => {
      process.env.NODEGX_ONLINE_WRITES = `other-app, ${NAME}`;
      const listed = await tool('list_backends');
      expect(listed.data.backends.find((b: Payload) => b.id === ID).online).toEqual({ changes: 'allowed' });

      const assign = await tool('assign_role_user', { backendId: ID, role: 'staff', userId });
      expect(assign.isError).toBe(false);
      expect(await membersOf('staff')).toContain(userId);

      const made = await tool('set_backend_record', { backendId: ID, collection: 'Order', set: { item: 'cake', qty: 1 } });
      expect(made.isError).toBe(false);
      const id = made.data.created.objectId;
      const changed = await tool('set_backend_record', { backendId: ID, collection: 'Order', objectId: id, set: { qty: 3 } });
      expect(changed.data).toMatchObject({ was: { qty: 1 }, now: { qty: 3 }, changed: ['qty'] });

      const imported = await tool('import_backend_collection', { backendId: ID, collection: 'Order', format: 'json', content: '[{"item":"jam"},{"item":"honey"}]' });
      expect(imported.isError).toBe(false);
      expect((await admin('GET', '/classes/Order?count=1&limit=0')).count).toBe(4);
    });

    // Ruling n-delete (2026-12-13): the delete tool is local only, whatever NODEGX_ONLINE_WRITES says.
    it('delete_backend_records is refused online even with the app allowed, and nothing goes', async () => {
      process.env.NODEGX_ONLINE_WRITES = NAME;
      const rows = (await admin('GET', '/classes/Order?limit=1')).results as Payload[];
      const del = await tool('delete_backend_records', { backendId: ID, collection: 'Order', objectIds: [rows[0].objectId] });
      expect(del.isError).toBe(true);
      expect(del.data.error.code).toBe('read-only');
      expect(del.data.error.message).toMatch(/only on a backend running on this computer/);
      expect((await admin('GET', '/classes/Order?count=1&limit=0')).count).toBe(4);
    });

    it('what a deploy carries (its rules) is not changed online, allowed or not', async () => {
      process.env.NODEGX_ONLINE_WRITES = NAME;
      const before = JSON.stringify(await admin('GET', '/admin/permissions'));
      const set = await tool('set_collection_permissions', { backendId: ID, collection: 'Order', permissions: { find: 'public' } });
      expect(set.isError).toBe(true);
      expect(set.data.error.code).toBe('read-only');
      expect(set.data.error.message).toMatch(/deploy again/);
      expect(JSON.stringify(await admin('GET', '/admin/permissions'))).toBe(before);
    });

    it('a credential the app does not take: 401, named by the file it came from, and never shown', async () => {
      writeDeployment(home, 'stale', app().base, 'not-the-credential-' + 'x'.repeat(20));
      const { isError, data } = await tool('list_backend_roles', { backendId: 'cloudflare:stale' });
      expect(isError).toBe(true);
      expect(data.error.message).toMatch(/rejected the admin credential \(401\)/);
      expect(data.error.message).toContain(path.join(home, 'stale', 'deployment.json'));
      expect(data.error.message).not.toContain('not-the-credential-');
    });

    it('an app this computer never deployed is not guessed at', async () => {
      const { data } = await tool('get_backend_permissions', { backendId: 'cloudflare:nope' });
      expect(data.error.code).toBe('no-backend');
      expect(data.error.message).toContain(ID);
    });

    it('no answer and no error, in any case above, carried the credential', () => {
      expect(seen.length).toBeGreaterThan(15);
      for (const text of seen) expect(text).not.toContain(app().adminToken);
    });
  });
}
