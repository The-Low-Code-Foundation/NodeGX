/**
 * P144 CHA-006 — what Claude and ChatGPT ask of a tool (their documentation as read on 2026-12-22; `BACKEND-MCP.md`
 * lists it): a title, every hint said as true or false, a name of 64 characters at most, a list that says what is in it,
 * and answers in the shape that was declared.
 */
import { connect, key, setup, type McpCaller, type Tool } from './cha';
import type { Shop } from './cha-refund';
import type { Target } from './ncb';

/** Every `{ type: 'array' }` in a schema that does not say what is in it. */
function bareLists(schema: unknown, at = ''): string[] {
  if (!schema || typeof schema !== 'object') return [];
  const s = schema as Record<string, unknown>;
  const own = s.type === 'array' && (!s.items || typeof s.items !== 'object') ? [at] : [];
  return [...own, ...Object.entries(s).flatMap(([k, v]) => bareLists(v, `${at}/${k}`))];
}

export function ruleCases(where: string, get: () => Target, shop: () => Shop): void {
  describe(`CHA-006 the chat apps' rules (${where})`, () => {
    const app = setup(get);
    const LONG = 'Correspondence_with_suppliers_about_returned_goods_in_';
    let claude: McpCaller;
    let tools: Tool[];
    const tool = (name: string) => {
      const t = tools.find((x) => x.name === name);
      if (!t) throw new Error(`no ${name} in ${tools.map((x) => x.name).join(', ')}`);
      return t;
    };

    beforeAll(async () => {
      await app.table('Parcel', [
        { name: 'label', type: 'String' },
        { name: 'stamps', type: 'Array' }
      ]);
      const open = { permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' }, assistants: true };
      await app.collection('Parcel', open);
      for (const year of ['2026', '2027']) {
        await app.table(LONG + year, [{ name: 'note', type: 'String' }]);
        await app.collection(LONG + year, open);
      }
      await app.workflow({
        id: 'pack',
        name: 'Pack a parcel',
        callable: true,
        inputs: [{ name: 'items', type: 'array' }],
        entry: 'out',
        steps: [{ id: 'out', kind: 'return', params: { value: { $path: 'body.items' } } }]
      });
      await app.fn('pack', { assistants: true });
      claude = await connect(get, shop().asker);
      tools = await claude.tools();
    });
    afterAll(async () => {
      await app.req('DELETE', '/admin/workflow-defs/pack', undefined, app.admin());
    });

    it('says of every tool whether it only reads, may destroy, or reaches outside the app, and gives it a title', () => {
      const hints = (name: string) => {
        const { readOnlyHint, destructiveHint, openWorldHint } = tool(name).annotations as Record<string, unknown>;
        return [readOnlyHint, destructiveHint, openWorldHint];
      };
      expect(hints('Parcel_find')).toEqual([true, false, false]);
      expect(hints('Parcel_get')).toEqual([true, false, false]);
      expect(hints('check_request')).toEqual([true, false, false]);
      expect(hints('Parcel_create')).toEqual([false, false, false]);
      expect(hints('Parcel_update')).toEqual([false, true, false]);
      // Asks a person before it does anything: calling it writes a request down, and no more.
      expect(hints('request-refund')).toEqual([false, false, false]);
      // Asks nobody: it may do anything, so it says so.
      expect(hints('pack')).toEqual([false, true, true]);
      for (const t of tools) {
        expect({ name: t.name, kinds: ['readOnlyHint', 'destructiveHint', 'openWorldHint'].map((h) => typeof t.annotations?.[h]) }).toEqual({ name: t.name, kinds: ['boolean', 'boolean', 'boolean'] });
        expect({ name: t.name, title: typeof t.title === 'string' && t.title.length > 0 && t.annotations?.title === t.title }).toEqual({ name: t.name, title: true });
      }
      expect([tool('request-refund').title, tool('pack').title, tool('Parcel_find').title]).toEqual(['Refund an order', 'Pack a parcel', 'Find in Parcel']);
    });

    it('no list leaves out what is in it, whoever is asking', async () => {
      expect(tool('Parcel_create').inputSchema.properties!.stamps).toEqual({ type: 'array', items: {} });
      expect(tool('pack').inputSchema.properties!.items).toEqual({ type: 'array', items: {} });
      const all = await key(get, { scopes: ['classes:read', 'classes:write', 'functions:*'] });
      for (const t of [...tools, ...(await all.tools())]) expect({ name: t.name, bare: bareLists(t) }).toEqual({ name: t.name, bare: [] });
    });

    it('a long table name is cut to 64 characters, stays itself, and still reaches its own table', async () => {
      for (const t of tools) {
        expect(t.name).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
      }
      const adds = tools.filter((t) => t.name.startsWith('Correspondence') && t.name.endsWith('_create'));
      expect(new Set(adds.map((t) => t.name)).size).toBe(2);
      expect((await claude.names()).filter((n) => n.startsWith('Correspondence'))).toEqual(tools.map((t) => t.name).filter((n) => n.startsWith('Correspondence')).sort());
      const of2027 = adds.find((t) => t.description.includes(LONG + '2027'))!;
      expect((await claude.call(of2027.name, { note: 'one box short' })).isError).toBe(false);
      expect([(await app.rows(LONG + '2026')).length, (await app.rows(LONG + '2027')).map((r) => r.note)]).toEqual([0, ['one box short']]);
      // (control) A name that fits is left alone.
      expect(tool('Parcel_find').name).toBe('Parcel_find');
    });

    it('each answer has what its tool declared', async () => {
      const added = await claude.call('Parcel_create', { label: 'blue', stamps: ['a', 2] });
      const id = added.structured!.objectId;
      const answers: [string, Record<string, unknown>][] = [
        ['Parcel_create', { label: 'green' }],
        ['Parcel_find', {}],
        ['Parcel_get', { objectId: id }],
        ['Parcel_update', { objectId: id, label: 'red' }],
        ['request-refund', { order: 'R-6', amount: 3 }],
        ['pack', { items: [1, 'two'] }],
        ['check_request', {}]
      ];
      for (const [name, args] of answers) {
        const declared = tool(name).outputSchema;
        const r = await claude.call(name, args);
        expect({ name, isError: r.isError, type: declared?.type }).toEqual({ name, isError: false, type: 'object' });
        for (const k of declared!.required ?? []) expect({ name, has: k in r.structured! }).toEqual({ name, has: true });
        const status = declared!.properties?.status;
        if (status) expect(status.enum).toContain(r.structured!.status);
      }
      expect((await app.rows('Parcel')).find((r) => r.objectId === id)).toMatchObject({ label: 'red', stamps: ['a', 2] });
    });
  });
}
