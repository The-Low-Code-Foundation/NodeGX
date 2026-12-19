/**
 * P143 NCB-006 — `newCollections: "closed"` in security.json: a collection with no rule written for an operation
 * refuses that operation to everyone but the admin, until a rule is written. The cases, run on Node
 * (ncb-006-closed-collections.test.ts) and on Cloudflare's runtime (ncb-workerd.test.ts).
 */
import { client, signUp, type Target } from './ncb';

export function closedCases(label: string, get: () => Target): void {
  describe(`NCB-006 new collections closed until a rule is written (${label})`, () => {
    const c = client(get);
    let eve: { objectId: string; sessionToken: string };

    const make = (table: string) =>
      c.req('POST', '/admin/schema', { action: 'createTable', table, columns: [{ name: 'text', type: 'String' }] }, c.admin());
    const whole = async () => (await c.req('GET', '/admin/permissions', undefined, c.admin())).json.config;

    beforeAll(async () => {
      expect((await c.req('PUT', '/admin/ops', { rateLimit: { enabled: false } }, c.admin())).status).toBe(200);
      eve = await signUp(get, 'eve-ncb006');
    });

    afterAll(async () => {
      const config = await whole();
      await c.req('PUT', '/admin/permissions', { config: { ...config, newCollections: 'open' } }, c.admin());
      await c.req('PUT', '/admin/ops', { rateLimit: { enabled: true } }, c.admin());
    });

    it('open (the default): a collection with no rule takes the default rules', async () => {
      expect((await make('Earlier')).status).toBeLessThan(300);
      expect((await c.req('POST', '/classes/Earlier', { text: 'hello' }, c.as(eve.sessionToken))).status).toBe(201);
    });

    it('the setting is open or closed', async () => {
      const config = await whole();
      expect((await c.req('PUT', '/admin/permissions', { config: { ...config, newCollections: 'shut' } }, c.admin())).status).toBe(400);
      expect((await c.req('PUT', '/admin/permissions', { config: { ...config, newCollections: 'closed' } }, c.admin())).status).toBe(200);
      expect((await whole()).newCollections).toBe('closed');
    });

    it('closed: a new collection refuses every operation to a signed-in person, and says a rule is missing', async () => {
      expect((await make('Brief')).status).toBeLessThan(300);
      const made = await c.req('POST', '/classes/Brief', { text: 'x' }, c.as(eve.sessionToken));
      expect(made.status).toBe(403);
      expect(made.json.error).toMatch(/no rule/i);
      expect((await c.req('GET', '/classes/Brief', undefined, c.as(eve.sessionToken))).status).toBe(403);
      expect((await c.req('GET', '/classes/Brief')).status).not.toBe(200);
    });

    it('closed: the collections made before it, with no rule, are closed too', async () => {
      expect((await c.req('GET', '/classes/Earlier', undefined, c.as(eve.sessionToken))).status).toBe(403);
    });

    it('closed: the admin is not refused', async () => {
      expect((await c.req('POST', '/classes/Brief', { text: 'by the admin' }, c.admin())).status).toBe(201);
    });

    it('a rule written for an operation opens that operation, and only that one', async () => {
      const set = await c.req(
        'PUT',
        '/admin/permissions/collections/Brief',
        { permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated' } },
        c.admin()
      );
      expect(set.status).toBe(200);
      const made = await c.req('POST', '/classes/Brief', { text: 'by eve' }, c.as(eve.sessionToken));
      expect(made.status).toBe(201);
      expect((await c.req('GET', '/classes/Brief', undefined, c.as(eve.sessionToken))).status).toBe(200);
      expect((await c.req('PUT', `/classes/Brief/${made.json.objectId}`, { text: 'changed' }, c.as(eve.sessionToken))).status).toBe(403);
      expect((await c.req('DELETE', `/classes/Brief/${made.json.objectId}`, undefined, c.as(eve.sessionToken))).status).toBe(403);
    });

    it('a save of the rules that leaves the setting out keeps it closed', async () => {
      const config = await whole();
      delete config.newCollections;
      expect((await c.req('PUT', '/admin/permissions', { config }, c.admin())).status).toBe(200);
      expect((await whole()).newCollections).toBe('closed');
      expect((await c.req('GET', '/classes/Earlier', undefined, c.as(eve.sessionToken))).status).toBe(403);
    });
  });
}
