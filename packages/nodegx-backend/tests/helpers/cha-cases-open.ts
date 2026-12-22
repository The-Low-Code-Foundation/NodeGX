/**
 * P144 CHA-001 — a signed-in assistant changes nothing until the owner opens it (ruled 2026-12-22). Graded in the tool
 * list AND by calling the tool anyway, because a list is not a gate.
 */
import { connect, key, openConsent, person, setup, type McpCaller, type Person } from './cha';
import type { Target } from './ncb';

const CHANGES = /_(create|update|delete)$/;

export function openCases(where: string, get: () => Target): void {
  describe(`CHA-001 what an assistant may change (${where})`, () => {
    const app = setup(get);
    let owner: Person;
    let claude: McpCaller;

    beforeAll(async () => {
      await app.table('Note', [{ name: 'text', type: 'String' }]);
      await app.table('Invoice', [{ name: 'total', type: 'Number' }]);
      await app.table('Locked', [{ name: 'text', type: 'String' }]);
      await app.collection('Locked', { permissions: { find: 'authenticated', get: 'authenticated', create: 'nobody', update: 'nobody', delete: 'nobody' }, assistants: true });
      // The owner of the app: every right a person can have, the backend manager included.
      owner = await person(get, 'owner', ['owner'], { admin: true });
      claude = await connect(get, owner);
    });

    it('is offered nothing that changes anything on a new app, even when the owner connected it', async () => {
      const names = await claude.names();
      expect(names).toEqual(expect.arrayContaining(['Note_find', 'Note_get', 'Invoice_find', 'Invoice_get']));
      expect(names.filter((n) => CHANGES.test(n))).toEqual([]);
      expect(await claude.instructions()).toContain('You can change nothing here yet');
    });

    it('is refused when it calls a change it was not offered, and nothing is written', async () => {
      const r = await claude.call('Note_create', { text: 'slipped in' });
      expect(r.refused).toContain('No tool named "Note_create"');
      expect(await app.rows('Note')).toEqual([]);
    });

    it('is offered one table when one is opened, and no other; closing it holds on the next request', async () => {
      await app.collection('Note', { assistants: true });
      expect((await claude.names()).filter((n) => CHANGES.test(n))).toEqual(['Note_create', 'Note_update']);
      const made = await claude.call('Note_create', { text: 'from the chat' });
      expect(made.isError).toBe(false);
      expect((await claude.call('Invoice_create', { total: 5 })).isError).toBe(true);
      expect(await app.rows('Invoice')).toEqual([]);

      await app.collection('Note', { assistants: false });
      expect((await claude.names()).filter((n) => CHANGES.test(n))).toEqual([]);
      expect((await claude.call('Note_update', { objectId: made.structured?.objectId, text: 'changed' })).isError).toBe(true);
      expect((await app.rows('Note')).map((r) => r.text)).toEqual(['from the chat']);
    });

    it('may be opened for adding alone', async () => {
      await app.collection('Note', { assistants: ['create'] });
      expect((await claude.names()).filter((n) => CHANGES.test(n))).toEqual(['Note_create']);
      await app.collection('Note', { assistants: null });
      expect((await claude.names()).filter((n) => CHANGES.test(n))).toEqual([]);
    });

    it('never lets an assistant past its own person: an open table nobody may write stays unwritable', async () => {
      // `Locked` was opened to assistants in the set-up, and its own rule lets nobody write.
      expect(await claude.names()).not.toContain('Locked_create');
      expect((await claude.call('Locked_create', { text: 'x' })).isError).toBe(true);
      expect(await app.rows('Locked')).toEqual([]);
    });

    it('leaves a key an owner made as it was', async () => {
      const laptop = await key(get, { scopes: ['classes:*'], actsAsUserId: owner.objectId });
      expect(await laptop.names()).toEqual(expect.arrayContaining(['Note_create', 'Note_update', 'Invoice_create']));
    });

    it('says on the consent page what is open in this app, for this person', async () => {
      const line = (html: string, scope: string) => (html.match(new RegExp(`data-open-now="${scope}">([^<]*)<`)) || [])[1];
      const closed = (await openConsent(get, owner)).html;
      expect(line(closed, 'mcp:write')).toContain('Now: nothing');
      expect(line(closed, 'mcp:read')).toContain('Invoice');
      await app.collection('Note', { assistants: ['create'] });
      const open = (await openConsent(get, owner)).html;
      expect(line(open, 'mcp:write')).toBe('Now: Note (add).');
      await app.collection('Note', { assistants: false });
    });

    it('refuses a setting it does not understand, instead of reading it as open or closed', async () => {
      for (const bad of ['yes', ['delete'], [], ['create', 'approve']]) {
        const r = await app.req('PUT', '/admin/permissions/collections/Note', { assistants: bad }, app.admin());
        expect([JSON.stringify(bad), r.status]).toEqual([JSON.stringify(bad), 400]);
      }
      expect((await app.req('PUT', '/admin/permissions/functions/anything', { assistants: ['create'] }, app.admin())).status).toBe(400);
    });

    it('is not opened or closed by a rules change that does not mention it, and the defaults close it', async () => {
      await app.collection('Note', { assistants: ['create'] });
      await app.collection('Note', { permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' }, creatorOwns: false });
      expect(await claude.names()).toContain('Note_create');
      await app.must('DELETE', '/admin/permissions/collections/Note');
      expect(await claude.names()).not.toContain('Note_create');
    });

    it('answers the dry run for somebody’s assistant as the gate does', async () => {
      const ask = async (op: string) =>
        (await app.must('POST', '/admin/permissions/check', { principal: { kind: 'assistant', userId: owner.objectId }, collection: 'Invoice', op })).allowed;
      expect([await ask('find'), await ask('create')]).toEqual([true, false]);
      await app.collection('Invoice', { assistants: true });
      expect([await ask('create'), await ask('delete')]).toEqual([true, false]);
      await app.collection('Invoice', { assistants: false });
    });

    it('warns when a workflow opened to assistants acts before anybody is asked, whichever comes first', async () => {
      const steps = (first: string) => [
        { id: 'ask', kind: 'propose', params: { title: 'Pay it?', values: { total: 1 } }, routes: { approved: ['pay'] } },
        { id: 'pay', kind: 'create-record', params: { table: 'Invoice', fields: { total: 1 } } },
        { id: 'look', kind: 'find-records', params: { table: 'Invoice' }, next: [first] }
      ];
      // Opened after it is written: the rules write says so. It pays first and asks nobody.
      await app.workflow({ id: 'pays-at-once', callable: true, entry: 'look', steps: steps('pay') });
      const opened = await app.fn('pays-at-once', { assistants: true });
      expect(opened.warnings?.[0]).toContain('"pay" makes a record');
      // Written after it is opened: the save says so.
      const again = await app.must('PUT', '/admin/workflow-defs/pays-at-once', { callable: true, entry: 'look', steps: steps('pay') });
      expect(JSON.stringify(again.warnings)).toContain('acts before any person has approved');
      // The same steps with the question first: nothing to warn about.
      await app.fn('asks-first', { assistants: true });
      const asks = await app.workflow({ id: 'asks-first', callable: true, entry: 'look', steps: steps('ask') });
      expect(JSON.stringify(asks.warnings)).not.toContain('before any person');
      for (const id of ['pays-at-once', 'asks-first']) {
        await app.must('DELETE', `/admin/permissions/functions/${id}`);
        await app.must('DELETE', `/admin/workflow-defs/${id}`);
      }
    });
  });
}
