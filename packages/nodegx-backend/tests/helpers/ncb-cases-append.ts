/**
 * P143 NCB-002 — an add-only collection (bug GUILD-NEVERBINDSAPP), the cases. A `Decision` collection whose rules let
 * any signed-in person update and delete, marked `appendOnly`: the mark must win over every rule and every caller.
 *
 * The callers walked: a signed-in person; the app's own admin key (what a cloud function's Record nodes and a
 * workflow's record steps send, over loopback HTTP: the bug's measured path); a batch; an increment; a saved workflow
 * run by the admin; an import; a link's cascade from another collection; the schema route; the rules routes. Every
 * refusal leaves an `_Audit` line.
 */
import { client, signUp, type Target } from './ncb';

const ptr = (className: string, objectId: string) => ({ __type: 'Pointer', className, objectId });

export function appendOnlyCases(label: string, get: () => Target): void {
  describe(`NCB-002 an add-only collection (${label})`, () => {
    const c = client(get);
    let eric: { objectId: string; sessionToken: string };
    let decision = '';
    let draft = '';

    beforeAll(async () => {
      expect((await c.req('PUT', '/admin/ops', { rateLimit: { enabled: false } }, c.admin())).status).toBe(200);
      for (const [table, columns] of [
        ['Draft', [{ name: 'text', type: 'String' }]],
        [
          'Decision',
          [
            { name: 'verdict', type: 'String' },
            { name: 'count', type: 'Number' },
            { name: 'note', type: 'String' },
            { name: 'draft', type: 'Pointer', targetClass: 'Draft', whenTargetGoes: 'stays-unlinked' }
          ]
        ]
      ] as const) {
        const made = await c.req('POST', '/admin/schema', { action: 'createTable', table, columns }, c.admin());
        expect(made.status).toBeLessThan(300);
      }
      const all = { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'authenticated' };
      expect((await c.req('PUT', '/admin/permissions/collections/Draft', { permissions: all, creatorOwns: false }, c.admin())).status).toBe(200);
      const marked = await c.req('PUT', '/admin/permissions/collections/Decision', { permissions: all, creatorOwns: false, appendOnly: true }, c.admin());
      expect(marked.status).toBe(200);
      eric = await signUp(get, 'eric-ncb002');
      const d = await c.req('POST', '/classes/Draft', { text: 'Spring offer' }, c.as(eric.sessionToken));
      expect(d.status).toBe(201);
      draft = d.json.objectId;
    });

    afterAll(async () => {
      await c.req('PUT', '/admin/ops', { rateLimit: { enabled: true } }, c.admin());
    });

    it('a person adds a decision: adding is what the collection is for', async () => {
      const r = await c.req('POST', '/classes/Decision', { verdict: 'approve', count: 1, draft: ptr('Draft', draft) }, c.as(eric.sessionToken));
      expect(r.status).toBe(201);
      decision = r.json.objectId;
      expect((await c.req('GET', `/classes/Decision/${decision}`, undefined, c.as(eric.sessionToken))).json.verdict).toBe('approve');
    });

    it('the person whose rules allow update and delete can do neither', async () => {
      const put = await c.req('PUT', `/classes/Decision/${decision}`, { verdict: 'refuse' }, c.as(eric.sessionToken));
      expect(put.status).toBe(409);
      expect(put.json.error).toMatch(/"Decision" is add-only/);
      expect((await c.req('DELETE', `/classes/Decision/${decision}`, undefined, c.as(eric.sessionToken))).status).toBe(409);
    });

    it("the app's own admin key can do neither (the bug: it used to answer 200)", async () => {
      expect((await c.req('PUT', `/classes/Decision/${decision}`, { verdict: 'refuse' }, c.admin())).status).toBe(409);
      expect((await c.req('DELETE', `/classes/Decision/${decision}`, undefined, c.admin())).status).toBe(409);
      expect((await c.req('PUT', `/classes/Decision/${decision}`, { count: { __op: 'Increment', amount: 1 } }, c.admin())).status).toBe(409);
    });

    it('nor can a batch, operation by operation', async () => {
      const r = await c.req(
        'POST',
        '/api/_batch',
        {
          operations: [
            { method: 'save', collection: 'Decision', objectId: decision, data: { verdict: 'refuse' } },
            { method: 'delete', collection: 'Decision', objectId: decision },
            { method: 'create', collection: 'Decision', data: { verdict: 'changes', note: 'added in a batch' } }
          ]
        },
        c.admin()
      );
      expect(r.status).toBe(200);
      const said = JSON.stringify(r.json);
      expect(said).toMatch(/add-only/);
      // The add in the same batch went in.
      const added = await c.req('GET', `/classes/Decision?where=${encodeURIComponent(JSON.stringify({ note: 'added in a batch' }))}`, undefined, c.admin());
      expect(added.json.results).toHaveLength(1);
    });

    it('nor can a workflow run with the app key (the same loopback door a cloud function uses)', async () => {
      const saved = await c.req(
        'POST',
        '/admin/workflow-defs',
        {
          id: 'rewrite-decision',
          entry: 'rewrite',
          steps: [
            { id: 'rewrite', kind: 'update-record', params: { table: 'Decision', record: decision, fields: { verdict: 'refuse' } }, next: ['remove'] },
            { id: 'remove', kind: 'delete-record', params: { table: 'Decision', record: decision } }
          ]
        },
        c.admin()
      );
      expect(saved.status).toBe(201);
      const run = await c.req('POST', '/admin/workflow-defs/rewrite-decision/run', { payload: {} }, c.admin());
      expect(run.json.run.status).not.toBe('success');
      expect(JSON.stringify(run.json.run)).toMatch(/add-only/);
    });

    it('nor can an import overwrite a row; it may add one', async () => {
      const over = await c.req(
        'POST',
        '/admin/import/Decision',
        { format: 'json', content: JSON.stringify([{ objectId: decision, verdict: 'refuse' }]) },
        c.admin()
      );
      expect(JSON.stringify(over.json)).toMatch(/add-only/);
      const add = await c.req('POST', '/admin/import/Decision', { format: 'json', content: JSON.stringify([{ verdict: 'imported' }]) }, c.admin());
      expect(add.status).toBe(200);
      expect(add.json).toMatchObject({ applied: true, created: 1 });
    });

    it("deleting what a decision links to is refused: the link's cascade would change the decision", async () => {
      const r = await c.req('DELETE', `/classes/Draft/${draft}`, undefined, c.admin());
      expect(r.status).toBe(409);
      expect(r.json.error).toMatch(/"Decision" is add-only/);
      expect((await c.req('GET', `/classes/Draft/${draft}`, undefined, c.admin())).status).toBe(200);
    });

    it('the schema actions that would lose rows are refused; adding a column is not', async () => {
      for (const body of [
        { action: 'deleteTable', table: 'Decision' },
        { action: 'dropColumn', table: 'Decision', column: 'note' },
        { action: 'renameColumn', table: 'Decision', oldName: 'note', newName: 'why' },
        { action: 'renameTable', table: 'Decision', newName: 'Verdict' },
        { action: 'changeColumnType', table: 'Decision', column: 'note', type: 'Number' }
      ]) {
        const r = await c.req('POST', '/admin/schema', body, c.admin());
        expect(`${body.action} -> ${r.status}`).toBe(`${body.action} -> 409`);
      }
      expect((await c.req('POST', '/admin/schema', { action: 'addColumn', table: 'Decision', column: { name: 'channel', type: 'String' } }, c.admin())).status).toBeLessThan(300);
    });

    it('the mark cannot be taken off by any rules route; a permissions-only save keeps it', async () => {
      expect((await c.req('PUT', '/admin/permissions/collections/Decision', { appendOnly: false }, c.admin())).status).toBe(409);
      expect((await c.req('PUT', '/admin/permissions/collections/Decision', { appendOnly: null }, c.admin())).status).toBe(409);
      const whole = await c.req('GET', '/admin/permissions', undefined, c.admin());
      const lifted = JSON.parse(JSON.stringify(whole.json.config));
      delete lifted.collections.Decision.appendOnly;
      expect((await c.req('PUT', '/admin/permissions', { config: lifted }, c.admin())).status).toBe(409);
      // Who may add is still the rules' to say, and saying it keeps the mark.
      expect((await c.req('PUT', '/admin/permissions/collections/Decision', { permissions: { find: 'authenticated', create: 'authenticated' } }, c.admin())).status).toBe(200);
      expect((await c.req('DELETE', '/admin/permissions/collections/Decision', undefined, c.admin())).status).toBe(200);
      const after = await c.req('GET', '/admin/permissions', undefined, c.admin());
      expect(after.json.config.collections.Decision.appendOnly).toBe(true);
      expect((await c.req('DELETE', `/classes/Decision/${decision}`, undefined, c.admin())).status).toBe(409);
    });

    it('the decision is as it was made', async () => {
      const r = await c.req('GET', `/classes/Decision/${decision}`, undefined, c.admin());
      expect(r.json).toMatchObject({ verdict: 'approve', count: 1 });
    });

    it('every refused attempt left an audit line, with who tried', async () => {
      const r = await c.req('GET', '/admin/audit?action=data.append-only.refused&limit=100', undefined, c.admin());
      expect(r.status).toBe(200);
      const entries = r.json.entries as Array<{ actorKind: string; outcome: string; target?: { collection?: string }; detail?: { appendOnlyRefused?: Array<{ op: string }> } }>;
      expect(entries.every((e) => e.outcome === 'failure')).toBe(true);
      const kinds = new Set(entries.map((e) => e.actorKind));
      expect(kinds.has('user')).toBe(true);
      expect(kinds.has('admin')).toBe(true);
      const ops = new Set(entries.flatMap((e) => (e.detail?.appendOnlyRefused ?? []).map((a) => a.op)));
      for (const op of ['update', 'delete', 'import-update', 'schema']) expect(ops).toContain(op);
      // Person: update + delete; admin: update, delete, increment; the workflow's step; the cascade; at least.
      expect(entries.length).toBeGreaterThanOrEqual(8);
      // A route with its own action keeps it, with the refusal in its detail, and the add-only line says which.
      const alongside = new Set(entries.map((e) => (e.detail as { alongside?: string } | undefined)?.alongside).filter(Boolean));
      expect(alongside).toContain('schema.mutate');
      expect(alongside).toContain('data.import');
      const schema = await c.req('GET', '/admin/audit?action=schema.mutate&limit=100', undefined, c.admin());
      const refusedSchema = (schema.json.entries as Array<{ outcome: string; detail?: { appendOnlyRefused?: unknown } }>).filter((e) => e.detail?.appendOnlyRefused);
      expect(refusedSchema.length).toBe(5);
      expect(refusedSchema.every((e) => e.outcome === 'failure')).toBe(true);
    });
  });
}
