/**
 * P143 NCB-008 and NCB-009 — the approval page's two remaining § 5 rules, run on Node and on workerd.
 *
 * NCB-008: "At most 3 codes per address per 15 minutes." `auth.json` `emailCode.sendsPerAddress` (default 5, the
 * number other apps already had), counted from the codes the address was actually sent, so it is exact over any
 * 15-minute window. The general rate limiter is switched off for these cases, so what is graded is the new count alone.
 *
 * NCB-009: "A session ends 14 days after sign-in at most." `auth.json` `sessions.maxDays`, measured from the session
 * row's making, however often it is used; the idle days still end it sooner. The cases use a life of a few seconds
 * (the setting takes a fraction of a day) and use the session all the way through it.
 */
import { client, signUp, sleep, useBrevo, type Target } from './ncb';

export function spec5Cases(label: string, get: () => Target): void {
  describe(`NCB-008 at most N codes to one address in any 15 minutes (${label})`, () => {
    const c = client(get);
    const mailsTo = (address: string) => get().brevo.mails.filter((m) => m.body.to.some((t) => t.email === address)).length;

    beforeAll(async () => {
      await useBrevo(get);
      expect((await c.req('PUT', '/admin/ops', { rateLimit: { enabled: false } }, c.admin())).status).toBe(200);
      expect((await c.req('PUT', '/admin/auth', { emailCode: { enabled: true, allowSignup: true } }, c.admin())).status).toBe(200);
    });

    afterAll(async () => {
      await c.req('PUT', '/admin/ops', { rateLimit: { enabled: true } }, c.admin());
    });

    /** Ask for a code `times` times, then wait for what was going to be mailed to arrive. */
    const askFor = async (address: string, times: number) => {
      for (let i = 0; i < times; i++) expect((await c.req('POST', '/auth/email-code', { email: address })).status).toBe(200);
      await sleep(1500);
    };

    it('unset, the old number holds: five codes reach an address, the sixth is not sent', async () => {
      const config = (await c.req('GET', '/admin/auth', undefined, c.admin())).json.config;
      expect(config.emailCode.sendsPerAddress).toBeUndefined();
      await askFor('five-ncb008@client.test', 6);
      expect(mailsTo('five-ncb008@client.test')).toBe(5);
    });

    it('the setting is a whole number from 1 to 20', async () => {
      for (const bad of [0, 2.5, 21, '3']) {
        expect((await c.req('PUT', '/admin/auth', { emailCode: { sendsPerAddress: bad } }, c.admin())).status).toBe(400);
      }
      expect((await c.req('PUT', '/admin/auth', { emailCode: { sendsPerAddress: 3 } }, c.admin())).status).toBe(200);
      expect((await c.req('GET', '/admin/auth', undefined, c.admin())).json.config.emailCode.sendsPerAddress).toBe(3);
    });

    it('set to 3: three codes reach an address, the fourth is not sent, and the answer gives nothing away', async () => {
      const address = 'three-ncb008@client.test';
      await askFor(address, 3);
      expect(mailsTo(address)).toBe(3);
      const fourth = await c.req('POST', '/auth/email-code', { email: address });
      const unknown = await c.req('POST', '/auth/email-code', { email: 'nobody-ncb008@client.test' });
      // The same answer as for any other address: the refusal is in the log, not in the reply.
      expect(fourth.status).toBe(unknown.status);
      expect(JSON.stringify(fourth.json)).toBe(JSON.stringify(unknown.json));
      await sleep(1500);
      expect(mailsTo(address)).toBe(3);
    });

    it('another address has its own three', async () => {
      await askFor('other-ncb008@client.test', 3);
      expect(mailsTo('other-ncb008@client.test')).toBe(3);
    });
  });

  describe(`NCB-009 a sign-in ends a set time after it was made, however often it is used (${label})`, () => {
    const c = client(get);
    const me = (token: string) => c.req('GET', '/users/me', undefined, c.as(token));
    /** How the backend answers a session that has ended (Parse's 209, as the idle days already do). */
    const ended = async (token: string) => {
      const r = await me(token);
      return [r.status, r.json && r.json.code];
    };
    const setMax = (maxDays: number | null) => c.req('PUT', '/admin/auth', { sessions: { maxDays } }, c.admin());
    // A whole life of 4 seconds, in days.
    const FOUR_SECONDS = 4 / 86_400;

    afterAll(async () => {
      await setMax(null);
    });

    it('the setting is a number of days above 0', async () => {
      for (const bad of [0, -1, 'fourteen', 4000]) expect((await setMax(bad as number)).status).toBe(400);
      expect((await setMax(14)).status).toBe(200);
      const sessions = (await c.req('GET', '/admin/auth', undefined, c.admin())).json.config.sessions;
      expect(sessions.maxDays).toBe(14);
      // The idle days stay as they were: the two limits are kept side by side.
      expect(sessions.idleDays).toBe(30);
    });

    it('a session used every half second still ends when its life is up', async () => {
      expect((await setMax(FOUR_SECONDS)).status).toBe(200);
      const who = await signUp(get, `life-ncb009-${label.toLowerCase()}`);
      const started = Date.now();
      let lastOk = 0;
      while (Date.now() - started < 7000) {
        const r = await me(who.sessionToken);
        if (r.status === 200) lastOk = Date.now() - started;
        else {
          expect([r.status, r.json && r.json.code]).toEqual([400, 209]);
          break;
        }
        await sleep(500);
      }
      // It worked while young, and stopped at about four seconds, in use the whole time.
      expect(lastOk).toBeGreaterThan(1500);
      expect(lastOk).toBeLessThan(4500);
      expect(await ended(who.sessionToken)).toEqual([400, 209]);
    }, 20_000);

    it('a session made before the setting is held to it too', async () => {
      expect((await setMax(null)).status).toBe(200);
      const who = await signUp(get, `before-ncb009-${label.toLowerCase()}`);
      await sleep(4500);
      expect((await me(who.sessionToken)).status).toBe(200);
      expect((await setMax(FOUR_SECONDS)).status).toBe(200);
      expect(await ended(who.sessionToken)).toEqual([400, 209]);
    }, 20_000);

    it('without the setting a session lives on while it is used', async () => {
      expect((await setMax(null)).status).toBe(200);
      const who = await signUp(get, `free-ncb009-${label.toLowerCase()}`);
      for (let i = 0; i < 10; i++) {
        expect((await me(who.sessionToken)).status).toBe(200);
        await sleep(500);
      }
    }, 20_000);
  });
}

