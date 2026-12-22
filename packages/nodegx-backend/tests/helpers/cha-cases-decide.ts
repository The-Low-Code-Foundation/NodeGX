/**
 * P144 CHA-005 — deciding: in the app and by a person, on a page the people who decide can open, with who asked and who
 * decided written down. An assistant can approve nothing, by its connection or by a key nobody ticked for that.
 */
import { connect, key, person, setup, type McpCaller, type Person } from './cha';
import type { Shop } from './cha-refund';
import type { Target } from './ncb';

export function decideCases(where: string, get: () => Target, shop: () => Shop): void {
  describe(`CHA-005 who approves (${where})`, () => {
    const app = setup(get);
    /** In both roles: may ask, and may decide. Their assistant may do only the first. */
    let owner: Person;
    let claude: McpCaller;
    const ask = async (order: string): Promise<string> => {
      const r = await claude.call('request-refund', { order, amount: 7 });
      if (r.isError) throw new Error(r.text);
      return r.structured!.requestId;
    };
    const decideWith = (id: string, headers: Record<string, string>, decision = 'approve') => app.req('POST', `/proposals/${id}/decide`, { decision }, headers);
    const bearer = (c: McpCaller) => ({ authorization: `Bearer ${c.token}` });
    const status = async (id: string) => (await app.must('GET', `/proposals/${id}`)).proposal.status;

    beforeAll(async () => {
      owner = await person(get, 'lee', ['support', 'money']);
      claude = await connect(get, owner);
    });

    it('an assistant cannot approve its own request, by the chat connection or by an ordinary key, even for a person who may', async () => {
      const id = await ask('D-1');
      expect((await decideWith(id, bearer(claude))).status).toBe(401);

      const plain = await key(get, { scopes: ['classes:read', 'classes:write', 'functions:*'], actsAsUserId: owner.objectId });
      const byKey = await decideWith(id, bearer(plain));
      expect(byKey.status).toBe(403);
      expect(byKey.json.error).toBe('The key "laptop" may not approve or reject anything. Sign in as yourself to decide, or make a key with "may approve" ticked.');
      expect((await decideWith(id, bearer(plain), 'reject')).status).toBe(403);
      const nobody = await key(get, { scopes: ['classes:read', 'classes:write', 'functions:*'] });
      expect((await decideWith(id, bearer(nobody))).status).toBe(403);
      // Nothing at `/mcp` decides either.
      for (const c of [claude, plain]) expect((await c.names()).filter((n) => /approve|decide|reject/i.test(n))).toEqual([]);

      expect(await status(id)).toBe('waiting');
      expect(await shop().refunds('D-1')).toEqual([]);
      // (control) The person, in the app.
      expect((await decideWith(id, app.as(owner.sessionToken))).status).toBe(200);
      expect((await shop().refunds('D-1')).length).toBe(1);
    });

    it('a key made with "may approve" decides as its person, and the decision says so', async () => {
      const id = await ask('D-2');
      const bot = await key(get, { scopes: ['classes:read'], actsAsUserId: owner.objectId, mayApprove: true });
      const decided = await decideWith(id, bearer(bot));
      expect(decided.status).toBe(200);
      expect(decided.json.proposal.decision.decidedBy).toEqual({ kind: 'user', userId: owner.objectId, name: owner.username, through: { kind: 'key', name: 'laptop' } });
      // It approves what its person may approve, and no more: someone outside `money` gains nothing by the tick.
      const other = await ask('D-3');
      const weak = await key(get, { scopes: ['classes:read'], actsAsUserId: shop().asker.objectId, mayApprove: true });
      expect((await decideWith(other, bearer(weak))).status).toBe(403);
      expect(await status(other)).toBe('waiting');
    });

    it('"may approve" is given when a key is made and at no other time', async () => {
      const made = (body: Record<string, unknown>) => app.req('POST', '/admin/keys', { name: 'k', scopes: ['classes:read'], ...body }, app.admin());
      expect((await made({ mayApprove: true })).json.error).toContain('needs a person to approve as');
      expect((await made({ actsAsUserId: owner.objectId, mayApprove: 'yes' })).status).toBe(400);

      const listed = async (id: string) => (await app.must('GET', '/admin/keys')).keys.find((k: any) => k.objectId === id).mayApprove;
      const plain = await key(get, { scopes: ['classes:read'], actsAsUserId: owner.objectId });
      const raised = await app.req('PUT', `/admin/keys/${plain.id}`, { mayApprove: true }, app.admin());
      expect(raised.status).toBe(400);
      expect(raised.json.error).toContain('only when it is made');
      expect(await listed(plain.id)).toBe(false);

      // It can be taken away, and it does not follow the key to another person.
      const a = await key(get, { scopes: ['classes:read'], actsAsUserId: owner.objectId, mayApprove: true });
      const b = await key(get, { scopes: ['classes:read'], actsAsUserId: owner.objectId, mayApprove: true });
      expect([await listed(a.id), await listed(b.id)]).toEqual([true, true]);
      await app.must('PUT', `/admin/keys/${a.id}`, { mayApprove: false });
      await app.must('PUT', `/admin/keys/${b.id}`, { actsAsUserId: shop().boss.objectId });
      expect([await listed(a.id), await listed(b.id)]).toEqual([false, false]);
      const id = await ask('D-4');
      for (const k of [a, b]) expect((await decideWith(id, bearer(k))).status).toBe(403);
    });

    it('"Waiting for you" opens to a role a waiting request names, for as long as one waits, and to nobody else', async () => {
      const flo = await person(get, 'flo', ['treasury']);
      const mo = await person(get, 'mo', ['support']);
      const login = (who: Person) => app.req('POST', '/_admin/login', { email: who.username, password: `pw-${who.username}-123` });
      const whoami = (who: Person) => app.req('GET', '/_admin/whoami', undefined, app.as(who.sessionToken));
      expect([(await login(flo)).status, (await whoami(flo)).status]).toEqual([401, 403]);

      await app.workflow({
        id: 'big-spend',
        callable: true,
        entry: 'ask',
        steps: [
          { id: 'ask', kind: 'propose', params: { title: 'Spend a lot', values: { n: 1 }, deciders: ['treasury'] }, routes: { approved: ['out'], rejected: ['out'] } },
          { id: 'out', kind: 'return', params: { value: 'ok' } }
        ]
      });
      const asked = await app.req('POST', '/functions/big-spend', {}, app.as(shop().asker.sessionToken));
      const id = asked.json.waiting.proposalId;

      const inn = await login(flo);
      expect([inn.status, inn.json.access]).toEqual([200, 'staff']);
      const seen = await whoami(flo);
      expect(seen.json.office).toEqual({ pages: [{ id: 'inbox', label: 'Waiting for you' }], collections: {} });
      // The page and no other, and nobody in another role.
      expect((await app.req('GET', '/admin/keys', undefined, app.as(flo.sessionToken))).status).toBeGreaterThanOrEqual(401);
      expect((await login(mo)).status).toBe(401);
      expect((await app.req('GET', '/proposals', undefined, app.as(flo.sessionToken))).json.proposals.map((p: any) => p.id)).toEqual([id]);

      expect((await decideWith(id, app.as(flo.sessionToken))).status).toBe(200);
      expect((await login(flo)).status).toBe(401);
    });

    it('a decision keeps the decider’s name as it was then', async () => {
      const max = await person(get, 'max', ['money']);
      const id = await ask('D-5');
      expect((await decideWith(id, app.as(max.sessionToken), 'reject')).status).toBe(200);
      await app.must('PUT', `/admin/users/${max.objectId}`, { username: `${max.username}-renamed` });
      const by = (await app.must('GET', `/proposals/${id}`)).proposal.decision.decidedBy;
      expect(by).toEqual({ kind: 'user', userId: max.objectId, name: max.username });
    });
  });
}
