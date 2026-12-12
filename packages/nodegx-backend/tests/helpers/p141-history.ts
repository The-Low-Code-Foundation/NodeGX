/**
 * P141-HISTORYTOOLS — who may read the execution history, graded over HTTP and nothing else, so the same cases run
 * against a `BackendService` in this process (Node, `p141-historytools.test.ts`) and against the Worker on workerd
 * (`p141-history-wellknown-workerd.test.ts`). A test file cannot import another, so the cases live here.
 *
 * The story: an app has a newsletter `subscribe` function anyone may call, and a `Task` collection. Someone subscribes
 * with their email. The owner then makes an API key with `classes:read` for a script that reads tasks. On a Worker the
 * history's tables (`workflow_executions`, `execution_steps`, `operational_records`) sat in the records' database, so
 * that key was offered `workflow_executions_find` on `/mcp` and read the subscriber's email (measured 2026-12-11).
 *
 * The ruling these cases grade: the history is the owner's. Only the admin credential reads it (`/executions`, as on
 * Node); no key scope, session or back-office role reaches it, and no collection may take one of its names.
 *
 * 🔴 Every absence is asserted beside a signal that fires: the subscriber's email IS in the history (read with the
 * admin credential), and the same key DOES read `Task` through the same doors.
 */
import { call, type Target } from './p140-staff';

export const HISTORY_NAMES = ['workflow_executions', 'execution_steps', 'operational_records'];
export const SUBSCRIBER = 'subscriber-7f3a@example.test';

/** The security file both runtimes start with: `subscribe` is public, everything else needs a sign-in. */
export const HISTORY_POLICY = {
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' },
    creatorOwns: false
  },
  collections: {},
  functions: { subscribe: { call: 'public' } },
  files: { upload: 'authenticated', read: 'public', delete: 'nobody' },
  signup: 'public'
};

interface JsonRpcReply {
  result?: { tools?: Array<{ name: string }>; content?: Array<{ text?: string }>; isError?: boolean };
  error?: { code: number; message: string };
}

export function describeHistoryAccess(label: string, target: () => Target): void {
  describe(`P141-HISTORYTOOLS: the execution history is the owner's (${label})`, () => {
    const t = () => target();
    const admin = (method: string, p: string, body?: unknown) => call(t().base, method, p, body, { authorization: `Bearer ${t().adminToken}` });
    const keyed = (key: string) => (method: string, p: string, body?: unknown) => call(t().base, method, p, body, { 'x-nodegx-api-key': key });
    let reader: ReturnType<typeof keyed>;
    let writer: ReturnType<typeof keyed>;
    let readerKey = '';
    let session = '';

    async function rpc(key: string, method: string, params: unknown): Promise<{ status: number; body: JsonRpcReply; text: string }> {
      const res = await fetch(`${t().base}/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'x-nodegx-api-key': key },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
      });
      const text = await res.text();
      let body: JsonRpcReply = {};
      try {
        body = JSON.parse(text);
      } catch {
        /* not JSON */
      }
      return { status: res.status, body, text };
    }

    beforeAll(async () => {
      const made = await admin('POST', '/admin/schema', { action: 'createTable', table: 'Task', columns: [{ name: 'title', type: 'String' }] });
      expect([made.status, made.json && made.json.error]).toEqual([200, undefined]);
      const row = await admin('POST', '/classes/Task', { title: 'water the plants' });
      expect(row.status).toBe(201);

      const wf = await admin('POST', '/admin/workflow-defs', {
        id: 'subscribe',
        name: 'Subscribe to the newsletter',
        callable: true,
        entry: 'done',
        steps: [{ id: 'done', kind: 'return', params: { value: 'subscribed' } }]
      });
      expect([wf.status, wf.json && wf.json.error]).toEqual([201, undefined]);
      const subscribed = await call(t().base, 'POST', '/functions/subscribe', { email: SUBSCRIBER });
      expect([subscribed.status, subscribed.json]).toEqual([200, { result: 'subscribed' }]);

      const r = await admin('POST', '/admin/keys', { name: 'task-reader', scopes: ['classes:read'] });
      const w = await admin('POST', '/admin/keys', { name: 'task-writer', scopes: ['classes:*'] });
      expect([r.status, w.status]).toEqual([201, 201]);
      readerKey = String(r.json.secret);
      reader = keyed(readerKey);
      writer = keyed(String(w.json.secret));

      const up = await call(t().base, 'POST', '/users', { username: 'pat', password: 'pw-pat-123456', email: 'pat@example.test' });
      expect(up.status).toBe(201);
      session = String(up.json.sessionToken);
    });

    it('the history holds the subscriber\'s email: the admin credential reads it (the signal the absences below need)', async () => {
      const list = await admin('GET', '/executions');
      expect(list.status).toBe(200);
      const runs = (list.json.executions || list.json.results || list.json) as Array<{ id: string; workflowId?: string; workflow_id?: string }>;
      const run = runs.find((e) => (e.workflowId || e.workflow_id) === 'subscribe');
      expect(run).toBeDefined();
      const one = await admin('GET', `/executions/${run!.id}`);
      expect(one.status).toBe(200);
      expect(JSON.stringify(one.json)).toContain(SUBSCRIBER);
    });

    it('/mcp: a classes:read key is offered Task_find and no tool over the history', async () => {
      const { status, body } = await rpc(readerKey, 'tools/list', {});
      expect(status).toBe(200);
      const names = (body.result?.tools || []).map((tool) => tool.name);
      expect(names).toContain('Task_find');
      expect(names.filter((n) => HISTORY_NAMES.some((h) => n.startsWith(h + '_')))).toEqual([]);
    });

    it('/mcp: calling a history tool by name is "no such tool", and nothing of the history comes back', async () => {
      const task = await rpc(readerKey, 'tools/call', { name: 'Task_find', arguments: {} });
      expect(task.text).toContain('water the plants');
      for (const h of HISTORY_NAMES) {
        const answer = await rpc(readerKey, 'tools/call', { name: `${h}_find`, arguments: {} });
        // The email first, so a red run shows what leaked rather than only that a tool answered.
        expect([h, answer.text]).toEqual([h, expect.not.stringContaining(SUBSCRIBER)]);
        expect([h, answer.body.error?.message || '']).toEqual([h, expect.stringContaining(`No tool named "${h}_find"`)]);
      }
    });

    it('/classes and /api: the same key reads Task and is refused every history table (403, nothing in the body)', async () => {
      const task = await reader('GET', '/classes/Task');
      expect([task.status, JSON.stringify(task.json)]).toEqual([200, expect.stringContaining('water the plants')]);
      for (const h of HISTORY_NAMES) {
        for (const p of [`/classes/${h}`, `/api/${h}`]) {
          const answer = await reader('GET', p);
          expect([p, JSON.stringify(answer.json)]).toEqual([p, expect.not.stringContaining(SUBSCRIBER)]);
          expect([p, answer.status]).toEqual([p, 403]);
        }
      }
    });

    it('a classes:* key cannot write into the history (or make a collection by its name)', async () => {
      for (const h of HISTORY_NAMES) {
        const answer = await writer('POST', `/classes/${h}`, { id: 'forged', status: 'completed' });
        expect([h, answer.status]).toEqual([h, 403]);
      }
    });

    it('a signed-in person is refused with a 403, not a 500 (the Worker answered `no such column: ACL`)', async () => {
      for (const h of HISTORY_NAMES) {
        const answer = await call(t().base, 'GET', `/classes/${h}`, undefined, { 'x-parse-session-token': session });
        expect([h, answer.status]).toEqual([h, 403]);
      }
    });

    it('the Data Browser\'s list (P115-HST014-HISTORYTABLES) shows Task and none of the history\'s tables', async () => {
      for (const p of ['/admin/schema', '/api/_schema']) {
        const schema = await admin('GET', p);
        expect(schema.status).toBe(200);
        const names = (schema.json.tables as Array<{ name: string }>).map((x) => x.name);
        expect([p, names]).toEqual([p, expect.arrayContaining(['Task'])]);
        expect([p, names.filter((n) => HISTORY_NAMES.includes(n))]).toEqual([p, []]);
      }
    });

    it('no collection may take a history table\'s name: made, renamed into, or given to a back-office role', async () => {
      for (const h of HISTORY_NAMES) {
        const made = await admin('POST', '/admin/schema', { action: 'createTable', table: h, columns: [{ name: 'x', type: 'String' }] });
        expect([h, made.status]).toEqual([h, 400]);
      }
      const renamed = await admin('POST', '/admin/schema', { action: 'renameTable', table: 'Task', newName: 'workflow_executions' });
      expect(renamed.status).toBe(400);
      // The same grant on Task is accepted (the signal), so the refusal is about the name and nothing else.
      const task = await admin('PUT', '/admin/backoffice/roles/staff', { collections: { Task: { fields: ['title'] } } });
      expect([task.status, task.json && task.json.error]).toEqual([200, undefined]);
      const role = await admin('PUT', '/admin/backoffice/roles/staff', { collections: { workflow_executions: { fields: ['status'] } } });
      expect([role.status, JSON.stringify(role.json)]).toEqual([400, expect.stringContaining("the backend's own collections (workflow_executions)")]);
    });
  });
}
