/**
 * P144 CHA-004 — an approved run finishes, as the person who asked, as they are at that moment.
 */
import { connect, joinRole, leaveRole, person, setup } from './cha';
import { REQUEST_REFUND, type Shop } from './cha-refund';
import type { Target } from './ncb';

/** `restart`: the process goes and a new one starts on the same data. */
export function finishCases(where: string, get: () => Target, shop: () => Shop, restart: () => Promise<void>): void {
  describe(`CHA-004 the approved run (${where})`, () => {
    const app = setup(get);
    const decide = (id: string, body: Record<string, unknown>) => app.req('POST', `/proposals/${id}/decide`, body, app.as(shop().boss.sessionToken));
    /** A new person in `support`, and their assistant's request for a refund. */
    const askAs = async (name: string, order: string, tool = 'request-refund') => {
      const who = await person(get, name, ['support']);
      const claude = await connect(get, who);
      const r = await claude.call(tool, { order, amount: 40 });
      if (r.isError) throw new Error(r.text);
      return { who, claude, requestId: r.structured!.requestId as string };
    };
    /** Pays a minute after it is approved: long enough for the run to stop, be stored, and carry on. */
    const PAY_LATER = {
      ...REQUEST_REFUND,
      id: 'refund-later',
      steps: [
        { ...REQUEST_REFUND.steps[0], routes: { approved: ['hold'], rejected: ['keep'] } },
        { id: 'hold', kind: 'wait', params: { duration: 1, unit: 'minutes' }, next: ['pay'] },
        { ...REQUEST_REFUND.steps[1], params: { table: 'Refund', fields: { order: { $path: 'upstream.ask.values.order' }, amount: { $path: 'upstream.ask.values.amount' } } } },
        ...REQUEST_REFUND.steps.slice(2)
      ]
    };
    let later: Awaited<ReturnType<typeof askAs>>;
    let laterGone: Awaited<ReturnType<typeof askAs>>;

    beforeAll(async () => {
      await app.workflow(PAY_LATER);
      await app.fn('refund-later', { assistants: true });
      // Two that wait a minute, started now and read by the last cases, so the file waits once.
      later = await askAs('eve', 'L-1', 'refund-later');
      laterGone = await askAs('fay', 'L-2', 'refund-later');
      for (const one of [later, laterGone]) expect((await decide(one.requestId, { decision: 'approve' })).json.run.status).toBe('waiting');
      // One asker's account is closed while the run waits. Here and not in the case that reads it: on a slow machine the
      // minute is over by then. The run is seen to be waiting still, or that case would grade nothing.
      await app.must('PUT', `/admin/users/${laterGone.who.objectId}`, { disabled: true });
      expect((await app.must('GET', `/proposals/${laterGone.requestId}`)).proposal.outcome?.status).toBe('waiting-until');
      const r = await later.claude.call('check_request', { requestId: later.requestId });
      expect(r.structured?.outcome?.status).toBe('waiting-until');
      expect(await shop().refunds('L-1')).toEqual([]);
    });

    it('the app restarts, the owner approves with a corrected amount, and exactly one refund is made, with that amount', async () => {
      const claude = await connect(get, shop().asker);
      const { requestId } = (await claude.call('request-refund', { order: 'F-1', amount: 40 })).structured!;
      await restart();
      expect(await shop().refunds('F-1')).toEqual([]);

      const decided = await decide(requestId, { decision: 'edit', values: { amount: 25 }, note: 'Postage is not refunded' });
      expect([decided.status, decided.json.run?.status, decided.json.run?.output]).toEqual([200, 'success', { refunded: 25 }]);
      // A second decision changes nothing.
      expect((await decide(requestId, { decision: 'approve' })).status).toBe(409);
      expect((await shop().refunds('F-1')).map((r) => r.amount)).toEqual([25]);

      const told = await (await connect(get, shop().asker)).call('check_request', { requestId });
      expect(told.structured).toMatchObject({ state: 'approved', changed: true, outcome: { status: 'done', result: { refunded: 25 } } });
    });

    it('the asker lost the role their table needs: the run stops there and the request says why', async () => {
      const { who, claude, requestId } = await askAs('gil', 'F-2');
      await leaveRole(get, who.objectId, 'support');
      const decided = await decide(requestId, { decision: 'approve' });
      expect(decided.status).toBe(200);
      expect(decided.json.run.status).toBe('error');
      expect(await shop().refunds('F-2')).toEqual([]);
      const told = await claude.call('check_request', { requestId });
      expect(told.structured?.outcome).toMatchObject({ status: 'failed' });
      expect(told.text).toContain('Approved, but it was not finished: Step "pay" could not make a Refund record');
      expect(told.text).toContain('acted as the person who called the workflow');
      expect((await app.must('GET', `/proposals/${requestId}`)).proposal.outcome?.said).toContain('Permission denied');
    });

    it('the asker may no longer call the workflow: nothing starts, and the request says why', async () => {
      const { who, claude, requestId } = await askAs('hal', 'F-3');
      await app.fn('request-refund', { call: 'role:support' });
      try {
        await leaveRole(get, who.objectId, 'support');
        const decided = await decide(requestId, { decision: 'approve' });
        expect([decided.status, decided.json.run]).toEqual([200, null]);
        const why = `"${who.username}" asked for this and is no longer allowed to call "request-refund", so it was not carried out.`;
        expect(decided.json.proposal.resumeError).toBe(why);
        // Out of the role, the assistant is offered neither the workflow nor `check_request`; back in it, it reads why.
        await joinRole(get, who.objectId, 'support');
        expect((await claude.call('check_request', { requestId })).text).toContain('is no longer allowed to call "request-refund"');
      } finally {
        await app.fn('request-refund', { call: 'authenticated' });
      }
      expect(await shop().refunds('F-3')).toEqual([]);
    });

    it('the asker’s account was closed, or removed: nothing starts, and the request says why', async () => {
      const closed = await askAs('ida', 'F-4');
      await app.must('PUT', `/admin/users/${closed.who.objectId}`, { disabled: true });
      const removed = await askAs('jon', 'F-5');
      await app.must('DELETE', `/admin/users/${removed.who.objectId}`);
      const a = await decide(closed.requestId, { decision: 'approve' });
      expect([a.status, a.json.run, a.json.proposal.resumeError]).toEqual([
        200,
        null,
        `"${closed.who.username}" asked for this, and that account has since been closed, so it was not carried out.`
      ]);
      // With `wait: false` the answer says why as well.
      const b = await decide(removed.requestId, { decision: 'approve', wait: false });
      expect(b.json.proposal.resumeError).toBe(`"${removed.who.username}" asked for this, and that account no longer exists, so it was not carried out.`);
      expect([...(await shop().refunds('F-4')), ...(await shop().refunds('F-5'))]).toEqual([]);
    });

    it('an admin’s assistant asked: approved, it still acts as that person and not as the app', async () => {
      const chief = await person(get, 'chief', [], { admin: true });
      const asked = await (await connect(get, chief)).call('request-refund', { order: 'F-6', amount: 5 });
      const decided = await decide(asked.structured!.requestId, { decision: 'approve' });
      expect(decided.json.run.status).toBe('error');
      expect(await shop().refunds('F-6')).toEqual([]);
    });

    it('an admin asked themselves, and has lost that access since: it does not finish as the app', async () => {
      const boss = await person(get, 'kim', [], { admin: true });
      const ask = async (order: string) =>
        (await app.req('POST', '/functions/request-refund', { order, amount: 5 }, app.as(boss.sessionToken))).json.waiting.proposalId as string;
      const [kept, lost] = [await ask('F-7'), await ask('F-8')];
      expect((await decide(kept, { decision: 'approve' })).json.run.status).toBe('success'); // (control) still an admin
      expect((await shop().refunds('F-7')).length).toBe(1);
      await app.must('PUT', `/admin/users/${boss.objectId}`, { adminAccess: null });
      const decided = await decide(lost, { decision: 'approve' });
      expect(decided.json.run).toBeNull();
      expect(decided.json.proposal.resumeError).toContain('neither they nor the workflow has it any more');
      expect(await shop().refunds('F-8')).toEqual([]);
    });

    it('a run that pauses again carries on with a new sign-in, and stops if the asker lost the right meanwhile', async () => {
      const outcome = async (id: string) => (await app.must('GET', `/proposals/${id}`)).proposal.outcome;
      for (let i = 0; i < 100 && ((await outcome(later.requestId))?.status === 'waiting-until' || (await outcome(laterGone.requestId))?.status === 'waiting-until'); i++) {
        await new Promise((r) => setTimeout(r, 1000));
      }
      expect(await outcome(later.requestId)).toMatchObject({ status: 'done', result: { refunded: 40 } });
      expect((await shop().refunds('L-1')).map((r) => r.amount)).toEqual([40]);
      expect((await outcome(laterGone.requestId))?.said).toContain('that account has since been closed');
      expect(await shop().refunds('L-2')).toEqual([]);
    });
  });
}
