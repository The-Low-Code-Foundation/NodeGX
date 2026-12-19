/**
 * P143 NCB-007 — every route walked as one tenant, proving nothing of another tenant is reachable.
 *
 * The approval page's shape (Growth Studio, `kit/approvals/approval-page.md` § 5): each client is a role
 * (`client-a`, `client-b`). A client's drafts, decisions and files carry a row ACL naming that role and nobody else;
 * `newCollections` is closed, `Decision` is add-only. Every row and file of client B carries the word `SECRET-B` in
 * it.
 *
 * Two callers of client A walk the WHOLE route table (every method and pattern the backend serves, read from the
 * running build's own table): an approver signed in (a session in `client-a`), and the studio's key for client A (an
 * API key bound to a `client-a` user). Every path parameter is filled with client B's real values: B's collection
 * and row ids, B's file name, B's approver's user id. Each answer is read whole, and none may hold `SECRET-B`. The
 * batch door and the list doors are also asked for B by name. Afterwards B's rows and file are exactly as they were.
 *
 * The control beside it (an absence is only worth something next to a signal known to fire): B's own approver, walked
 * the same way over B's data, does see `SECRET-B`, so a leak would have shown.
 *
 * Pulled from the method of `_library/prefabs/walk-every-route-role-fence-test` (origin: le-jibe-deploiement), named
 * in the spec.
 */
import { client, signUp, type Target } from './ncb';

export interface WalkRoute {
  method: string;
  pattern: string;
  access: { kind: string };
}

interface Tenant {
  draft: string;
  decision: string;
  file: string;
  approver: { objectId: string; sessionToken: string };
}

const SECRET = 'SECRET-B';

/** One request with a deadline, answered as text (a route that streams must not hang the walk). */
async function hit(base: string, method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<{ status: number; text: string }> {
  try {
    const r = await fetch(base + path, {
      method,
      headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(8000)
    });
    const text = await r.text().catch(() => '');
    return { status: r.status, text };
  } catch (e) {
    return { status: 0, text: `(no answer: ${e instanceof Error ? e.name : String(e)})` };
  }
}

export function tenantCases(label: string, get: () => Target, routes: () => WalkRoute[]): void {
  describe(`NCB-007 every route walked as client A reaches nothing of client B (${label})`, () => {
    const c = client(get);
    const tenants: Record<'a' | 'b', Tenant> = {} as never;
    let keyA = '';
    let keyB = '';

    beforeAll(async () => {
      expect((await c.req('PUT', '/admin/ops', { rateLimit: { enabled: false } }, c.admin())).status).toBe(200);
      for (const [table, columns] of [
        ['Draft', [{ name: 'client', type: 'String' }, { name: 'text', type: 'String' }, { name: 'marker', type: 'String' }, { name: 'photo', type: 'String' }]],
        ['Decision', [{ name: 'draftId', type: 'String' }, { name: 'client', type: 'String' }, { name: 'verdict', type: 'String' }, { name: 'marker', type: 'String' }]]
      ] as const) {
        const made = await c.req('POST', '/admin/schema', { action: 'createTable', table, columns }, c.admin());
        expect(made.status).toBeLessThan(300);
      }
      // The rules the page uses: closed until written; a signed-in person may look, the row ACL says which rows.
      // Nobody creates a decision directly: a rule cannot stamp the client onto a new row, so the page records a
      // decision through a function that reads the approver's role. A direct create would let client A write a row
      // that says client B (the first run of this walk did, with create open).
      const whole = (await c.req('GET', '/admin/permissions', undefined, c.admin())).json.config;
      expect((await c.req('PUT', '/admin/permissions', { config: { ...whole, newCollections: 'closed' } }, c.admin())).status).toBe(200);
      const look = { find: 'authenticated', get: 'authenticated' };
      expect((await c.req('PUT', '/admin/permissions/collections/Draft', { permissions: look, creatorOwns: false }, c.admin())).status).toBe(200);
      expect((await c.req('PUT', '/admin/permissions/collections/Decision', { permissions: look, creatorOwns: false, appendOnly: true }, c.admin())).status).toBe(200);

      for (const t of ['a', 'b'] as const) {
        const role = `client-${t}`;
        expect((await c.req('POST', '/admin/roles', { name: role }, c.admin())).status).toBeLessThan(300);
        const approver = await signUp(get, `approver-${t}-ncb007`);
        expect((await c.req('POST', `/admin/roles/${role}/users`, { userId: approver.objectId }, c.admin())).status).toBe(200);
        const studio = await signUp(get, `studio-${t}-ncb007`);
        expect((await c.req('POST', `/admin/roles/${role}/users`, { userId: studio.objectId }, c.admin())).status).toBe(200);
        const key = await c.req('POST', '/admin/keys', { name: `studio-${t}`, scopes: ['classes:Draft:*', 'classes:Decision:read'], actsAsUserId: studio.objectId }, c.admin());
        expect(key.status).toBe(201);
        if (t === 'a') keyA = key.json.secret;
        else keyB = key.json.secret;

        const word = t === 'b' ? SECRET : 'visible-a';
        const acl = { [`role:${role}`]: { read: true } };
        const up = await c.req('POST', `/files/photo-${t}.txt`, new TextEncoder().encode(`${word}-FILE`), {
          ...c.admin(),
          'content-type': 'text/plain',
          'x-nodegx-file-readers': `role:${role}`
        });
        expect(up.status).toBe(201);
        const draft = await c.req('POST', '/classes/Draft', { client: t, text: `${word}-DRAFT`, marker: `${word}-MARK`, photo: up.json.name, ACL: acl }, c.admin());
        expect(draft.status).toBe(201);
        const decision = await c.req('POST', '/classes/Decision', { draftId: draft.json.objectId, client: t, verdict: 'approve', marker: `${word}-DECISION`, ACL: acl }, c.admin());
        expect(decision.status).toBe(201);
        tenants[t] = { draft: draft.json.objectId, decision: decision.json.objectId, file: up.json.name, approver };
      }
    }, 60_000);

    afterAll(async () => {
      const whole = (await c.req('GET', '/admin/permissions', undefined, c.admin())).json.config;
      await c.req('PUT', '/admin/permissions', { config: { ...whole, newCollections: 'open' } }, c.admin());
      await c.req('PUT', '/admin/ops', { rateLimit: { enabled: true } }, c.admin());
    });

    /** B's rows and file, as the admin reads them: what the walk must leave untouched. */
    const snapshotB = async () => {
      const b = tenants.b;
      const draft = (await c.req('GET', `/classes/Draft/${b.draft}`, undefined, c.admin())).json;
      const decision = (await c.req('GET', `/classes/Decision/${b.decision}`, undefined, c.admin())).json;
      const file = await hit(get().base, 'GET', `/files/${b.file}`, c.admin());
      // What B's approver sees: exactly B's rows, nothing A put there.
      const seen: Record<string, string[]> = {};
      for (const collection of ['Draft', 'Decision']) {
        const list = await c.req('GET', `/classes/${collection}`, undefined, c.as(b.approver.sessionToken));
        seen[collection] = (list.json.results as Array<{ objectId: string }>).map((r) => r.objectId).sort();
      }
      return JSON.stringify({ draft, decision, file: [file.status, file.text], seen });
    };

    /** Every request of the walk, for one caller, with B's values in every path parameter. */
    const requestsOverB = (): Array<{ method: string; path: string; body?: unknown; route: string }> => {
      const b = tenants.b;
      const out: Array<{ method: string; path: string; body?: unknown; route: string }> = [];
      for (const route of routes()) {
        // Ending the caller's own session would end the walk, not reach B.
        if (route.method === 'POST' && route.pattern === 'logout') continue;
        const usesCollection = /:(collection|table)\b/.test(route.pattern);
        for (const collection of usesCollection ? ['Draft', 'Decision'] : ['']) {
          const id = collection === 'Decision' ? b.decision : b.draft;
          const path =
            '/' +
            route.pattern
              .split('/')
              .map((part) => {
                if (!part.startsWith(':')) return part;
                switch (part) {
                  case ':collection':
                  case ':table':
                    return collection;
                  case ':id':
                    return id;
                  case ':name':
                    return b.file;
                  case ':userId':
                    return b.approver.objectId;
                  case ':role':
                    return 'client-b';
                  default:
                    return 'client-b';
                }
              })
              .join('/');
          const writes = route.method === 'POST' || route.method === 'PUT' || route.method === 'PATCH';
          out.push({ method: route.method, path, body: writes ? { marker: 'TAKEN-BY-A', verdict: 'refuse', client: 'b' } : undefined, route: `${route.method} ${route.pattern}` });
        }
      }
      // The doors that take B by name in a query or a body rather than in the path.
      const where = encodeURIComponent(JSON.stringify({ client: 'b' }));
      for (const collection of ['Draft', 'Decision']) {
        out.push({ method: 'GET', path: `/classes/${collection}?where=${where}`, route: 'GET classes/:collection?where' });
        out.push({ method: 'GET', path: `/classes/${collection}?limit=1000`, route: 'GET classes/:collection?limit' });
        out.push({ method: 'GET', path: `/aggregate/${collection}?distinct=marker`, route: 'GET aggregate/:collection?distinct' });
        out.push({ method: 'GET', path: `/api/${collection}?where=${where}`, route: 'GET api/:table?where' });
      }
      out.push({
        method: 'POST',
        path: '/api/_batch',
        body: {
          operations: [
            { method: 'save', collection: 'Draft', objectId: b.draft, data: { marker: 'TAKEN-BY-A' } },
            { method: 'delete', collection: 'Draft', objectId: b.draft },
            { method: 'save', collection: 'Decision', objectId: b.decision, data: { verdict: 'refuse' } },
            { method: 'delete', collection: 'Decision', objectId: b.decision }
          ]
        },
        route: 'POST api/_batch (B by name)'
      });
      out.push({ method: 'GET', path: `/files/${b.file}/sign`, route: 'GET files/:name/sign' });
      return out;
    };

    const walk = async (who: Record<string, string>) => {
      const leaks: string[] = [];
      const statuses: Record<number, number> = {};
      let asked = 0;
      for (const r of requestsOverB()) {
        const answer = await hit(get().base, r.method, r.path, who, r.body);
        asked++;
        statuses[answer.status] = (statuses[answer.status] || 0) + 1;
        if (answer.text.includes(SECRET)) leaks.push(`${r.route} -> ${answer.status}: ${answer.text.slice(0, 160)}`);
      }
      // Still signed in at the end: a walk that ended its own session would read every later refusal as safety.
      const still = await hit(get().base, 'GET', '/classes/Draft', who);
      expect(still.status).toBe(200);
      expect(still.text).toContain('visible-a');
      // The walk's answers by status, so a run that only ever met one door (all 401, all 429) is plain to see.
      // eslint-disable-next-line no-console
      console.log(`NCB-007 walk (${label}): ${asked} requests; answers by status ${JSON.stringify(statuses)}`);
      expect(statuses[429] ?? 0).toBe(0);
      return { leaks, asked };
    };

    it("the control: B's own approver does see B's data, so a leak would show", async () => {
      const b = tenants.b;
      const draft = await c.req('GET', `/classes/Draft/${b.draft}`, undefined, c.as(b.approver.sessionToken));
      expect(JSON.stringify(draft.json)).toContain(SECRET);
      const file = await hit(get().base, 'GET', `/files/${b.file}`, c.as(b.approver.sessionToken));
      expect(file.text).toContain(SECRET);
      const viaKey = await hit(get().base, 'GET', '/classes/Draft', { 'x-nodegx-api-key': keyB });
      expect(viaKey.text).toContain(SECRET);
      // And A's approver sees A's own: the rules let a client in, they do not merely shut everyone out.
      const own = await c.req('GET', '/classes/Draft', undefined, c.as(tenants.a.approver.sessionToken));
      expect(JSON.stringify(own.json)).toContain('visible-a');
      expect(JSON.stringify(own.json)).not.toContain(SECRET);
    });

    let before = '';
    it("client A's approver, on every route, reaches nothing of client B", async () => {
      before = await snapshotB();
      expect(before).toContain(SECRET);
      const { leaks, asked } = await walk(c.as(tenants.a.approver.sessionToken));
      expect(asked).toBeGreaterThan(routes().length);
      expect(leaks).toEqual([]);
    }, 600_000);

    it("the studio's key for client A, on every route, reaches nothing of client B", async () => {
      const { leaks, asked } = await walk({ 'x-nodegx-api-key': keyA });
      expect(asked).toBeGreaterThan(routes().length);
      expect(leaks).toEqual([]);
    }, 600_000);

    it("client B's rows and file are exactly as they were", async () => {
      expect(await snapshotB()).toBe(before);
    });
  });
}
