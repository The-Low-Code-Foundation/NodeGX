/**
 * P144 CHA-003 — finding out what was decided: a request remembers who asked and through what, the asker reads what
 * came of it (and only the asker, ruling 15), and the same ask sent twice is one request.
 */
import { connect, key, person, setup, type McpCaller } from './cha';
import type { Shop } from './cha-refund';
import type { Target } from './ncb';

/** Asks, then answers what was approved: a result with no table in it. */
const DAY_OFF = {
  id: 'day-off',
  callable: true,
  inputs: [{ name: 'day', required: true }],
  entry: 'ask',
  steps: [
    {
      id: 'ask',
      kind: 'propose',
      params: { title: 'A day off', reason: 'Only for the people who decide', values: { day: { $path: 'body.day' } }, deciders: ['money'] },
      routes: { approved: ['ok'], rejected: ['no'] }
    },
    { id: 'ok', kind: 'return', params: { value: { off: { $path: 'upstream.ask.values.day' } } } },
    { id: 'no', kind: 'return', params: { value: { off: null } } }
  ]
};

export function requestCases(where: string, get: () => Target, shop: () => Shop): void {
  describe(`CHA-003 what was decided (${where})`, () => {
    const app = setup(get);
    let claude: McpCaller;
    const ask = async (caller: McpCaller, day: string): Promise<Record<string, any>> => {
      const r = await caller.call('day-off', { day });
      if (r.isError) throw new Error(r.text);
      return r.structured!;
    };
    const decide = (id: string, body: Record<string, unknown>) => app.req('POST', `/proposals/${id}/decide`, body, app.as(shop().boss.sessionToken));

    beforeAll(async () => {
      await app.workflow(DAY_OFF);
      await app.fn('day-off', { assistants: true });
      claude = await connect(get, shop().asker, 'Claude');
    });
    afterAll(async () => {
      await app.req('DELETE', '/admin/workflow-defs/day-off', undefined, app.admin());
    });

    it('a request says who asked and through which app, to the people who decide', async () => {
      const { requestId } = await ask(claude, 'monday');
      const seen = await app.req('GET', `/proposals/${requestId}`, undefined, app.as(shop().boss.sessionToken));
      expect(seen.status).toBe(200);
      expect(seen.json.proposal.askedBy).toEqual({ userId: shop().asker.objectId, name: shop().asker.username, through: { kind: 'assistant', name: 'Claude' } });
      // From the app itself there is no "through".
      const own = await app.req('POST', '/functions/day-off', { day: 'own' }, app.as(shop().asker.sessionToken));
      expect((await app.must('GET', `/proposals/${own.json.waiting.proposalId}`)).proposal.askedBy).toEqual({ userId: shop().asker.objectId, name: shop().asker.username });
    });

    it('the assistant reads its request while it waits, and what was decided, changed and came of it', async () => {
      expect(await claude.names()).toContain('check_request');
      const { requestId } = await ask(claude, 'tuesday');
      const before = await claude.call('check_request', { requestId });
      expect(before.structured).toMatchObject({ requestId, state: 'waiting', title: 'A day off', decidedBy: ['money'] });
      expect(before.text).toContain('It has not been carried out.');
      expect(before.text).not.toContain('Only for the people who decide');
      expect(JSON.stringify(before.structured)).not.toContain('Only for the people who decide');

      expect((await decide(requestId, { decision: 'edit', values: { day: 'wednesday' }, note: 'Tuesday is busy' })).status).toBe(200);
      const after = await claude.call('check_request', { requestId });
      expect(after.structured).toMatchObject({
        state: 'approved',
        changed: true,
        note: 'Tuesday is busy',
        outcome: { status: 'done', result: { off: 'wednesday' } }
      });
      expect(after.text).toContain('carried out');
      expect(after.text).toContain('Tuesday is busy');
    });

    it('a rejection: nothing happens, and the assistant can read the note', async () => {
      const asked = await claude.call('request-refund', { order: 'R-1', amount: 12 });
      const requestId = asked.structured!.requestId;
      expect((await decide(requestId, { decision: 'reject', note: 'Past thirty days' })).status).toBe(200);
      expect(await shop().refunds('R-1')).toEqual([]);
      const r = await claude.call('check_request', { requestId });
      expect(r.structured).toMatchObject({ state: 'rejected', note: 'Past thirty days' });
      expect(r.text).toBe('Refund an order. Rejected, so it has not been carried out. They wrote: "Past thirty days"\nResult: {"refunded":0}');
    });

    it('the same request twice is one request while the first waits, even sent together', async () => {
      const [a, b] = await Promise.all([ask(claude, 'friday'), ask(claude, 'friday')]);
      expect(b.requestId).toBe(a.requestId);
      expect([a.alreadyAsked, b.alreadyAsked].filter(Boolean)).toEqual([true]);
      expect((await ask(claude, 'friday')).requestId).toBe(a.requestId);
      const waiting = async () => (await app.must('GET', '/proposals')).proposals.filter((p: any) => p.values.day === 'friday');
      expect((await waiting()).length).toBe(1);
      // Another day is another request, and so is the same day asked by someone else.
      expect((await ask(claude, 'saturday')).requestId).not.toBe(a.requestId);
      const cyd = await connect(get, await person(get, 'cyd', ['support']));
      expect((await ask(cyd, 'friday')).requestId).not.toBe(a.requestId);
      // Decided, the first no longer stands in the way of a new one.
      expect((await decide(a.requestId, { decision: 'reject' })).status).toBe(200);
      const again = await ask(claude, 'friday');
      expect(again.requestId).not.toBe(a.requestId);
      expect(again.alreadyAsked).toBeUndefined();
    });

    it('another person’s assistant cannot see it, not even one in the role that decides', async () => {
      const { requestId } = await ask(claude, 'sunday');
      const dee = await connect(get, await person(get, 'dee', ['support']));
      const boss = await connect(get, shop().boss);
      for (const other of [dee, boss]) {
        const r = await other.call('check_request', { requestId });
        expect(r.isError).toBe(true);
        expect(r.text).toBe(`There is no request "${requestId}" that this person asked for.`);
        expect((await other.call('check_request')).structured).toEqual({ requests: [] });
      }
      // One that was never made reads the same.
      expect((await dee.call('check_request', { requestId: 'nope' })).text).toBe('There is no request "nope" that this person asked for.');
      // (control) Its asker, through another app of theirs, can.
      const mine = await (await connect(get, shop().asker, 'ChatGPT')).call('check_request');
      expect(mine.structured?.requests.map((q: any) => q.requestId)).toContain(requestId);
    });

    it('the asker may read it over HTTP without what was written for the deciders, and never decide it', async () => {
      const { requestId } = await ask(claude, 'holiday');
      const me = app.as(shop().asker.sessionToken);
      const mine = await app.req('GET', `/proposals/${requestId}`, undefined, me);
      expect(mine.status).toBe(200);
      expect(mine.json.proposal).toMatchObject({ id: requestId, status: 'waiting', asked: true, values: {} });
      expect(JSON.stringify(mine.json)).not.toContain('Only for the people who decide');
      expect(JSON.stringify(mine.json)).not.toContain('holiday');
      expect((await app.req('POST', `/proposals/${requestId}/decide`, { decision: 'approve' }, me)).status).toBe(403);
      expect((await app.req('GET', '/proposals', undefined, me)).json.proposals).toEqual([]);
    });

    it('is offered to somebody who may run things here, and to nobody else', async () => {
      const bound = shop().asker.objectId;
      expect(await (await key(get, { scopes: ['functions:day-off'], actsAsUserId: bound })).names()).toEqual(['check_request', 'day-off']);
      expect(await (await key(get, { scopes: ['classes:read'], actsAsUserId: bound })).names()).not.toContain('check_request');
      expect(await (await key(get, { scopes: ['functions:*'] })).names()).not.toContain('check_request');
    });
  });
}
