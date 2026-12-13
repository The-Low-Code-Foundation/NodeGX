/**
 * P140 — the staff back office, graded over HTTP and nothing else, so the same cases run against a `BackendService`
 * in this process (Node) and against the Worker on workerd (`wrangler dev`). A test file cannot import another, so
 * the cases live here and each runtime's spec registers them (`describeStaffBackoffice`).
 *
 * The story: a shop's backend has Orders and Customers. Marie works the counter. "Give Marie access to the orders
 * only": one `PUT /admin/backoffice/roles/staff` (what the MCP tool `set_backoffice_access` sends) with her email.
 * She then signs into the back office, sees the orders with the fields she was given, changes a status and a note,
 * and is refused the total, a delete, a new order, the customers, and every operator page. Pat has an account and no
 * role: the back office does not open for him.
 */

export interface Target {
  base: string;
  adminToken: string;
  /** Node only: the read-only credential, to grade that the tier still holds on the new routes. */
  readonlyToken?: string;
}

export interface Answer<T = any> {
  status: number;
  json: T;
}

export async function call<T = any>(base: string, method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer<T>> {
  const res = await fetch(base + p, {
    method,
    headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

export const ORDER_FIELDS = ['number', 'customer', 'status', 'note'];

/** The orders' own rules (security.json `onlyWhile`): forward only, deleted only while new. */
export const ORDER_INVARIANTS = {
  update: {
    moves: {
      status: {
        new: { to: ['packed', 'shipped'] },
        packed: { to: ['shipped'] },
        shipped: { to: [], says: 'A shipped order never goes back.' }
      }
    }
  },
  delete: { where: { status: 'new' }, says: 'An order is deleted only while it is new.' }
};

/** Register the cases against a target the spec starts in `beforeAll` and stops in `afterAll`. */
export function describeStaffBackoffice(label: string, target: () => Target, opts: { node?: boolean } = {}): void {
  describe(`P140 staff back office (${label})`, () => {
    const t = () => target();
    const admin = (method: string, p: string, body?: unknown) => call(t().base, method, p, body, { authorization: `Bearer ${t().adminToken}` });
    const as = (session: string) => (method: string, p: string, body?: unknown) => call(t().base, method, p, body, { 'x-parse-session-token': session });
    let marie: ReturnType<typeof as>;
    let marieId = '';
    let orderId = '';
    let customerId = '';

    beforeAll(async () => {
      for (const [table, columns] of [
        ['Order', [{ name: 'number', type: 'String' }, { name: 'customer', type: 'String' }, { name: 'total', type: 'Number' }, { name: 'status', type: 'String' }, { name: 'note', type: 'String' }, { name: 'paid', type: 'Boolean' }]],
        ['Customer', [{ name: 'name', type: 'String' }, { name: 'email', type: 'String' }]]
      ] as const) {
        const made = await admin('POST', '/admin/schema', { action: 'createTable', table, columns });
        expect([made.status, made.json]).toEqual([200, expect.anything()]);
      }
      const order = await admin('POST', '/api/Order', { number: 'A-1001', customer: 'Ana', total: 42.5, status: 'new', note: '', paid: false });
      expect(order.status).toBe(201);
      orderId = order.json.objectId;
      const second = await admin('POST', '/api/Order', { number: 'A-1002', customer: 'Ben', total: 9, status: 'new', note: 'gift wrap', paid: true });
      expect(second.status).toBe(201);
      const customer = await admin('POST', '/api/Customer', { name: 'Ana', email: 'ana@example.test' });
      expect(customer.status).toBe(201);
      customerId = customer.json.objectId;
      for (const [username, email] of [
        ['marie', 'marie@example.test'],
        ['pat', 'pat@example.test']
      ]) {
        const made = await admin('POST', '/admin/users', { username, email, password: `pw-${username}-123456` });
        expect([made.status, made.json && made.json.error]).toEqual([201, undefined]);
      }
    });

    it('a name that matches nobody refuses the whole grant, and changes nothing', async () => {
      const r = await admin('PUT', '/admin/backoffice/roles/staff', { collections: { Order: {} }, addMembers: ['nobody@example.test'] });
      expect(r.status).toBe(404);
      expect(r.json.error).toMatch(/Nobody on this backend is "nobody@example.test"/);
      const config = await admin('GET', '/admin/backoffice');
      expect(config.json.config.roles.staff).toBeUndefined();
    });

    it('a grant that names a field it does not show, or the backend own collection, is refused in words', async () => {
      const hidden = await admin('PUT', '/admin/backoffice/roles/staff', { collections: { Order: { fields: ['number'], edit: ['status'] } } });
      expect(hidden.status).toBe(400);
      expect(hidden.json.error).toMatch(/"status" not in fields/);
      const users = await admin('PUT', '/admin/backoffice/roles/staff', { collections: { _User: {} } });
      expect(users.status).toBe(400);
      expect(users.json.error).toMatch(/backend's own collections/);
      const page = await admin('PUT', '/admin/backoffice/roles/staff', { pages: ['no-such-page'] });
      expect(page.status).toBe(400);
      expect(page.json.error).toMatch(/"no-such-page" is not a back-office page/);
    });

    it('"give Marie access to the orders only" is one call: the role is made, the grant written, Marie added', async () => {
      const r = await admin('PUT', '/admin/backoffice/roles/staff', {
        collections: { Order: { fields: ORDER_FIELDS, edit: ['status', 'note'] } },
        addMembers: ['marie@example.test']
      });
      expect(r.status).toBe(200);
      expect(r.json.roleCreated).toBe(true);
      expect(r.json.grant).toEqual({ collections: { Order: { fields: ORDER_FIELDS, edit: ['status', 'note'] } } });
      expect(r.json.members).toEqual([expect.objectContaining({ who: 'marie@example.test', added: true })]);
      const roles = await admin('GET', '/admin/roles');
      const staff = (roles.json.roles || roles.json).find((x: { name: string }) => x.name === 'staff');
      expect(staff).toBeTruthy();
    });

    it('Marie signs into the back office as staff; whoami says what she sees and nothing more', async () => {
      const login = await call(t().base, 'POST', '/_admin/login', { email: 'marie@example.test', password: 'pw-marie-123456' });
      expect(login.status).toBe(200);
      expect(login.json.access).toBe('staff');
      marie = as(login.json.sessionToken);
      const who = await marie('GET', '/_admin/whoami');
      expect(who.status).toBe(200);
      expect(who.json.person).toEqual(expect.objectContaining({ email: 'marie@example.test', access: 'staff' }));
      marieId = who.json.person.id;
      expect(who.json.readonly).toBe(false);
      expect(who.json.office).toEqual({ pages: [], collections: { Order: { fields: ORDER_FIELDS, edit: ['status', 'note'], create: false, delete: false } } });
    });

    it('Pat, an account with no role, is refused the back office with the one sentence; his session reaches no page', async () => {
      const login = await call(t().base, 'POST', '/_admin/login', { email: 'pat@example.test', password: 'pw-pat-123456' });
      expect(login.status).toBe(401);
      expect(login.json.error).toMatch(/no access to the backend manager/);
      const session = await call(t().base, 'POST', '/login', { username: 'pat', password: 'pw-pat-123456' });
      expect(session.status).toBe(200);
      const pat = as(session.json.sessionToken);
      expect((await pat('GET', '/_admin/whoami')).status).toBe(403);
      expect((await pat('GET', '/admin/office/Order')).status).toBe(403);
    });

    it('Marie lists the orders: every order, only her fields (no total, no paid)', async () => {
      const r = await marie('GET', '/admin/office/Order');
      expect(r.status).toBe(200);
      expect(r.json.count).toBe(2);
      for (const row of r.json.results) {
        expect(Object.keys(row).sort()).toEqual(['createdAt', 'customer', 'note', 'number', 'objectId', 'status', 'updatedAt']);
      }
      expect(r.json.fields.map((f: { name: string; editable: boolean }) => [f.name, f.editable])).toEqual([
        ['number', false],
        ['customer', false],
        ['status', true],
        ['note', true]
      ]);
      expect(r.json.may).toEqual({ create: false, delete: false, edit: true });
      const one = await marie('GET', `/admin/office/Order/${orderId}`);
      expect(one.status).toBe(200);
      expect(one.json.record.total).toBeUndefined();
      expect(one.json.record.number).toBe('A-1001');
    });

    it('Marie changes a status and a note; the change is on the record', async () => {
      const r = await marie('PUT', `/admin/office/Order/${orderId}`, { status: 'shipped', note: 'left with the neighbour' });
      expect(r.status).toBe(200);
      expect(r.json.record.status).toBe('shipped');
      const seen = await admin('GET', `/api/Order/${orderId}`);
      expect([seen.json.status, seen.json.note, seen.json.total]).toEqual(['shipped', 'left with the neighbour', 42.5]);
    });

    // Ruling n-staff (Richard, 2026-12-13, "Yes, invariant rules still apply"): the grant lets Marie touch the orders,
    // and the orders' own rules still hold for her. Only an admin overrides them.
    it('the order\'s own rules still bind Marie: forward only, and a shipped order is not deleted', async () => {
      const back = await marie('PUT', `/admin/office/Order/${orderId}`, { status: 'new' });
      expect(back.status).toBe(409);
      expect(back.json.error).toContain('A shipped order never goes back.');
      expect((await admin('GET', `/api/Order/${orderId}`)).json.status).toBe('shipped');
      // A change the rule does not hold is still hers to make.
      expect((await marie('PUT', `/admin/office/Order/${orderId}`, { note: 'left with the neighbour' })).status).toBe(200);

      const del = await admin('PUT', '/admin/backoffice/roles/clearer', { collections: { Order: { fields: ['number', 'status'], delete: true } }, addMembers: ['marie'] });
      expect(del.status).toBe(200);
      const gone = await marie('DELETE', `/admin/office/Order/${orderId}`);
      expect(gone.status).toBe(409);
      expect(gone.json.error).toContain('An order is deleted only while it is new.');
      expect((await admin('GET', `/api/Order/${orderId}`)).status).toBe(200);
      expect((await admin('DELETE', '/admin/backoffice/roles/clearer')).json.removed).toBe(true);

      // A grant reaches every order, even one whose row is private to someone else: the rule holds there too.
      const priv = await admin('POST', '/api/Order', { number: 'A-1009', customer: 'Cy', status: 'packed', ACL: { someoneElse: { read: true, write: true } } });
      expect(priv.status).toBe(201);
      expect((await marie('PUT', `/admin/office/Order/${priv.json.objectId}`, { status: 'shipped' })).status).toBe(200);
      const privBack = await marie('PUT', `/admin/office/Order/${priv.json.objectId}`, { status: 'packed' });
      expect([privBack.status, privBack.json.error]).toEqual([409, expect.stringContaining('A shipped order never goes back.')]);
      expect((await admin('DELETE', `/api/Order/${priv.json.objectId}`)).status).toBe(200);

      // The admin may override: back to new, then forward again.
      expect((await admin('PUT', `/admin/office/Order/${orderId}`, { status: 'new' })).status).toBe(200);
      expect((await admin('PUT', `/admin/office/Order/${orderId}`, { status: 'shipped' })).status).toBe(200);
    });

    it('Marie is refused the total, with the fields she may change named, and nothing is saved', async () => {
      const r = await marie('PUT', `/admin/office/Order/${orderId}`, { status: 'refunded', total: 0 });
      expect(r.status).toBe(403);
      expect(r.json.error).toMatch(/You may not change "total" on Order here; you may change "status", "note"\. Nothing was saved\./);
      const seen = await admin('GET', `/api/Order/${orderId}`);
      expect([seen.json.status, seen.json.total]).toEqual(['shipped', 42.5]);
    });

    it('Marie may not add, delete, or reach a hidden field through a filter, a sort or another collection', async () => {
      expect((await marie('POST', '/admin/office/Order', { status: 'new' })).status).toBe(403);
      expect((await marie('DELETE', `/admin/office/Order/${orderId}`)).status).toBe(403);
      const byTotal = await marie('GET', `/admin/office/Order?where=${encodeURIComponent(JSON.stringify({ total: { $gt: 10 } }))}`);
      expect(byTotal.status).toBe(403);
      expect(byTotal.json.error).toMatch(/"total": it is not one of the fields you see/);
      const sortTotal = await marie('GET', `/admin/office/Order?sort=${encodeURIComponent(JSON.stringify(['-total']))}`);
      expect(sortTotal.status).toBe(403);
      const reach = await marie('GET', `/admin/office/Order?where=${encodeURIComponent(JSON.stringify({ customer: { $inQuery: { className: 'Customer', where: {} } } }))}`);
      expect(reach.status).toBe(400);
      const byStatus = await marie('GET', `/admin/office/Order?where=${encodeURIComponent(JSON.stringify({ status: 'shipped' }))}`);
      expect([byStatus.status, byStatus.json.count]).toEqual([200, 1]);
    });

    it('Marie is refused the customers and every operator page, enforced by the server', async () => {
      const customers = await marie('GET', '/admin/office/Customer');
      expect(customers.status).toBe(403);
      expect(customers.json.error).toMatch(/does not have the Customer page/);
      expect((await marie('GET', `/admin/office/Customer/${customerId}`)).status).toBe(403);
      for (const p of ['/admin/schema', '/admin/permissions', '/admin/backoffice', '/admin/users', '/admin/roles', '/admin/keys', '/admin/audit']) {
        expect([p, (await marie('GET', p)).status]).toEqual([p, 401]);
      }
      expect((await marie('PUT', '/admin/backoffice/roles/staff', { collections: { Customer: {} } })).status).toBe(401);
    });

    it('nobody signed in reaches no back-office page', async () => {
      expect((await call(t().base, 'GET', '/admin/office/Order')).status).toBe(401);
      expect((await call(t().base, 'GET', '/_admin/whoami')).status).toBe(401);
    });

    it('the admin keeps everything: every field, every collection, any edit; whoami.office is null', async () => {
      const who = await admin('GET', '/_admin/whoami');
      expect([who.status, who.json.office]).toEqual([200, null]);
      const r = await admin('GET', '/admin/office/Order');
      expect(r.status).toBe(200);
      expect(r.json.fields.map((f: { name: string }) => f.name)).toEqual(expect.arrayContaining(['total', 'paid']));
      expect(r.json.may).toEqual({ create: true, delete: true, edit: true });
      expect((await admin('PUT', `/admin/office/Order/${orderId}`, { total: 40 })).status).toBe(200);
      expect((await admin('GET', '/admin/office/Customer')).status).toBe(200);
    });

    it('the write is in the activity trail, by Marie, with the fields she changed and not their values', async () => {
      const audit = await admin('GET', '/admin/audit?action=backoffice.record.update&limit=20');
      expect(audit.status).toBe(200);
      const entries = audit.json.entries as Array<Record<string, any>>;
      const hers = entries.filter((e) => e.actor === marieId && e.outcome === 'success');
      expect(hers.map((e) => [e.actorKind, e.detail && e.detail.keys])).toContainEqual(['user', ['status', 'note']]);
      // The keys, never the values: the note she wrote is not in the trail.
      expect(JSON.stringify(entries)).not.toContain('left with the neighbour');
      // The refused write is there too, as a failure (the total she was not given).
      expect(entries.some((e) => e.actor === marieId && e.outcome === 'failure')).toBe(true);
    });

    it('a second role adds up: given create, Marie may add an order with only her fields', async () => {
      const r = await admin('PUT', '/admin/backoffice/roles/counter', { collections: { Order: { fields: ['number', 'status'], edit: ['number', 'status'], create: true } }, addMembers: ['marie'] });
      expect(r.status).toBe(200);
      const made = await marie('POST', '/admin/office/Order', { number: 'A-1003', status: 'new' });
      expect(made.status).toBe(201);
      const refused = await marie('POST', '/admin/office/Order', { number: 'A-1004', total: 1 });
      expect(refused.status).toBe(403);
      expect((await marie('GET', '/admin/office/Order')).json.count).toBe(3);
    });

    it('taking the grants away shuts the back office on her next request', async () => {
      expect((await admin('DELETE', '/admin/backoffice/roles/counter')).json.removed).toBe(true);
      expect((await admin('DELETE', '/admin/backoffice/roles/staff')).json.removed).toBe(true);
      expect((await marie('GET', '/admin/office/Order')).status).toBe(403);
      expect((await marie('GET', '/_admin/whoami')).status).toBe(403);
    });

    if (opts.node) {
      it('the read-only credential reads a back-office page and is refused its writes (the BAK-005 tier holds)', async () => {
        const ro = (method: string, p: string, body?: unknown) => call(t().base, method, p, body, { authorization: `Bearer ${t().readonlyToken}` });
        expect((await ro('GET', '/admin/office/Order')).status).toBe(200);
        const w = await ro('PUT', `/admin/office/Order/${orderId}`, { status: 'x' });
        expect(w.status).toBe(403);
        expect(w.json.error).toMatch(/READ-ONLY admin credential/);
      });
    }
  });
}
