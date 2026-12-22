/**
 * P144 CHA-002 — callable workflows at `/mcp`: listed by the rule a function is listed by, called through the function
 * `POST /functions/<id>` uses, and answered so that nobody can take "asked for" as "done".
 */
import { connect, key, openConsent, person, setup, type McpCaller } from './cha';
import type { Shop } from './cha-refund';
import type { Target } from './ncb';

export function workflowCases(where: string, get: () => Target, shop: () => Shop): void {
  describe(`CHA-002 workflows as tools (${where})`, () => {
    const app = setup(get);
    let claude: McpCaller;

    beforeAll(async () => {
      claude = await connect(get, shop().asker);
      await app.workflow({
        id: 'add-up',
        name: 'Add two numbers',
        callable: true,
        inputs: [{ name: 'on', type: 'date' }, { name: 'label', type: 'string', default: 'sum' }],
        entry: 'out',
        steps: [{ id: 'out', kind: 'return', params: { value: { label: { $path: 'body.label' }, on: { $path: 'body.on' }, who: { $path: 'caller.id' } } } }]
      });
      await app.workflow({ id: 'nightly', entry: 'out', steps: [{ id: 'out', kind: 'return', params: { value: 1 } }] });
      await app.fn('nightly', { assistants: true });
    });

    afterAll(async () => {
      for (const id of ['add-up', 'nightly', 'later']) await app.req('DELETE', `/admin/workflow-defs/${id}`, undefined, app.admin());
    });

    it('lists a workflow once it is callable AND open, with what it takes and that a person approves it', async () => {
      const tools = await claude.tools();
      expect(tools.map((t) => t.name)).toContain('request-refund');
      expect(tools.map((t) => t.name)).not.toContain('add-up'); // callable, not open
      expect(tools.map((t) => t.name)).not.toContain('nightly'); // open, not callable
      const tool = tools.find((t) => t.name === 'request-refund')!;
      expect(tool.description).toBe(
        'Refund an order to the customer. This writes a request down for a person to approve in the app. Calling it does not carry it out. ' +
          'Takes: order (required), amount (required), why.'
      );
      expect(tool.inputSchema.properties).toEqual({ order: { type: 'string' }, amount: { type: 'number' }, why: { type: 'string' } });
      expect(tool.inputSchema.required).toEqual(['order', 'amount']);
      expect(await claude.instructions()).toContain('request-refund');
      expect((await openConsent(get, shop().asker)).html).toContain('data-open-now="mcp:functions">Now: request-refund.');
    });

    it('is refused a workflow that is not open, by name, and nothing runs', async () => {
      expect((await claude.call('add-up')).refused).toContain('No tool named "add-up"');
      expect((await claude.call('nightly')).refused).toContain('No tool named "nightly"');
    });

    it('answers a finished run with its result, as the person', async () => {
      await app.fn('add-up', { assistants: true });
      const r = await claude.call('add-up', { on: '2027-01-05' });
      expect(r.isError).toBe(false);
      expect(r.structured).toEqual({ status: 'done', result: { label: 'sum', on: '2027-01-05T00:00:00.000Z', who: shop().asker.objectId } });
      // The same workflow, the same answer, at the other door.
      const http = await app.req('POST', '/functions/add-up', { on: '2027-01-05' }, app.as(shop().asker.sessionToken));
      expect([http.status, http.json]).toEqual([200, { result: r.structured?.result }]);
    });

    it('refuses wrong inputs before the first step, naming them, at both doors', async () => {
      const r = await claude.call('request-refund', { order: 'A-0', amount: 'lots' });
      expect(r.isError).toBe(true);
      expect(r.text).toBe('Invalid request body: "amount" expects number, received string');
      const http = await app.req('POST', '/functions/request-refund', { amount: 5 }, app.as(shop().asker.sessionToken));
      expect(http.status).toBe(400);
      expect(http.json).toMatchObject({ code: 'function/bad-request', fields: [{ name: 'order', code: 'missing' }] });
      expect((await app.must('GET', '/proposals?status=all')).proposals.filter((p) => p.values.order === 'A-0')).toEqual([]);
    });

    it('asks for a refund: it has not happened, and the answer says so, who decides and where', async () => {
      const r = await claude.call('request-refund', { order: 'A-1', amount: '40' });
      expect(r.isError).toBe(false);
      expect(r.text).toContain('It has NOT been carried out');
      expect(r.text).toContain('Nothing has been changed yet.');
      expect(r.text).toContain('"money"');
      expect(r.structured).toMatchObject({ status: 'waiting-for-approval', carriedOut: false, title: 'Refund an order', decidedBy: ['money'] });
      expect(r.structured?.link).toBe(`${get().base}/_admin#/inbox/${r.structured?.requestId}`);
      expect(await shop().refunds('A-1')).toEqual([]);
      const waiting = (await app.must('GET', `/proposals/${r.structured?.requestId}`)).proposal;
      expect(waiting).toMatchObject({ status: 'waiting', values: { order: 'A-1', amount: 40 }, reason: 'No reason given' });
      // Over HTTP the same call is the 202 it always was.
      const http = await app.req('POST', '/functions/request-refund', { order: 'A-2', amount: 3 }, app.as(shop().asker.sessionToken));
      expect([http.status, http.json.result, typeof http.json.waiting.proposalId]).toEqual([202, null, 'string']);
      expect(await shop().refunds('A-2')).toEqual([]);
    });

    it('a run waiting for a time says until when, and does not say anyone must approve', async () => {
      const def = { id: 'later', callable: true, entry: 'pause', steps: [{ id: 'pause', kind: 'wait', params: { duration: 2, unit: 'hours' }, next: ['out'] }, { id: 'out', kind: 'return', params: { value: 'late' } }] };
      await app.workflow(def);
      await app.fn('later', { assistants: true });
      const r = await claude.call('later');
      expect(r.isError).toBe(false);
      expect(r.structured?.status).toBe('waiting-until');
      expect(Date.parse(String(r.structured?.until))).toBeGreaterThan(Date.now() + 60 * 60_000);
      expect(r.text).toContain('Nobody has to approve');
      const http = await app.req('POST', '/functions/later', {}, app.as(shop().asker.sessionToken));
      expect(http.status).toBe(202);
      expect(http.json.result).toBeNull();
      expect(Object.keys(http.json.waiting).sort()).toEqual(['executionId', 'until']);
    });

    it('an admin’s assistant runs a workflow as that person, not as the app', async () => {
      // `Refund` takes rows from `support` only. The admin is not in it, so the step is refused as anyone's would be.
      const chief = await connect(get, await person(get, 'chief', [], { admin: true }));
      await app.workflow({ id: 'pay-now', callable: true, entry: 'pay', steps: [{ id: 'pay', kind: 'create-record', params: { table: 'Refund', fields: { order: 'A-3', amount: 1 } } }] });
      await app.fn('pay-now', { assistants: true });
      const r = await chief.call('pay-now');
      expect(r.isError).toBe(true);
      expect(await shop().refunds('A-3')).toEqual([]);
      // (control) Somebody in `support` can, through the same workflow: the refusal was the person's.
      expect((await claude.call('pay-now')).isError).toBe(false);
      expect((await shop().refunds('A-3')).length).toBe(1);
      await app.must('DELETE', '/admin/workflow-defs/pay-now');
    });

    it('lists it for an owner’s key too, by the key’s own scopes, with no opening needed', async () => {
      const scoped = await key(get, { scopes: ['functions:add-up'], actsAsUserId: shop().asker.objectId });
      expect(await scoped.names()).toEqual(['add-up', 'check_request']);
      expect((await scoped.call('add-up', {})).structured?.status).toBe('done');
    });

    it('refuses a declaration it cannot check, at save', async () => {
      const bad = await app.req('POST', '/admin/workflow-defs', { id: 'odd', callable: true, inputs: [{ name: 'n', type: 'money' }, { name: 'n' }], entry: 'out', steps: [{ id: 'out', kind: 'return', params: { value: 1 } }] }, app.admin());
      expect(bad.status).toBe(400);
      expect(bad.json.error).toContain('"money" is not a type');
      expect(bad.json.error).toContain('declared twice');
    });
  });
}
