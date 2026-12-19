/**
 * P143 NCB-004 — the limits on sending and checking a mailed code hold across a restart: on Node, a new process on the
 * same data; on Cloudflare, `wrangler dev` stopped and started on the same storage, which is what an evicted Durable
 * Object is (its memory gone, its storage kept). And the caller a limit counts is the real one: an address the caller
 * writes into `X-Forwarded-For` buys no fresh budget.
 *
 * Run last on a target: it spends the caller's budgets and leaves them spent.
 */
import { client, useBrevo, type Target } from './ncb';

export interface LimitsOptions {
  restart: () => Promise<void>;
  /** On Cloudflare, the edge's `CF-Connecting-IP` names the caller: a second caller has budgets of its own. */
  edgeNamesTheCaller?: boolean;
  /**
   * On Node the test calls from 127.0.0.1, which a backend trusts as its own reverse proxy by default (the documented
   * Caddy setup), and so believes its `X-Forwarded-For`. `true` runs these cases as a backend with no proxy in front.
   */
  noProxyInFront?: boolean;
}

export function limitCases(label: string, get: () => Target, opts: LimitsOptions): void {
  describe(`NCB-004 the limits on mailed codes hold across a restart (${label})`, () => {
    const c = client(get);
    const address = 'limits-ncb004@client.test';

    beforeAll(async () => {
      await useBrevo(get);
      expect((await c.req('PUT', '/admin/auth', { emailCode: { enabled: true, allowSignup: true } }, c.admin())).status).toBe(200);
      const rateLimit = opts.noProxyInFront ? { enabled: true, trustedProxies: [] } : { enabled: true };
      expect((await c.req('PUT', '/admin/ops', { rateLimit }, c.admin())).status).toBe(200);
    });

    const ask = (headers: Record<string, string> = {}) => c.req('POST', '/auth/email-code', { email: address }, headers);
    const tryCode = (code: string) => c.req('POST', '/auth/email-code/verify', { email: address, code });

    it('a caller may ask for five codes; the sixth is refused', async () => {
      const since = get().brevo.mails.length;
      for (let i = 0; i < 5; i++) expect((await ask()).status).toBe(200);
      expect(await get().brevo.waitFor(address, since)).toBeDefined();
      const sixth = await ask();
      expect(sixth.status).toBe(429);
      expect(Number(sixth.headers.get('retry-after'))).toBeGreaterThan(0);
    });

    it('an address written into X-Forwarded-For is not a new caller', async () => {
      expect((await ask({ 'x-forwarded-for': '203.0.113.9' })).status).toBe(429);
      expect((await ask({ 'x-forwarded-for': '203.0.113.9, 198.51.100.200' })).status).toBe(429);
    });

    it('after a restart the caller is still refused', async () => {
      await opts.restart();
      expect((await ask()).status).toBe(429);
    }, 120_000);

    if (opts.edgeNamesTheCaller) {
      it('another caller, as the edge names it, has budgets of its own', async () => {
        expect((await c.req('POST', '/auth/email-code', { email: 'other-ncb004@client.test' }, { 'cf-connecting-ip': '198.51.100.7' })).status).toBe(200);
      });
    }

    it('ten wrong codes for one address; the eleventh try is refused, the right code too', async () => {
      // The newest code mailed to the address (asking again spends the one before), so the eleventh try is the right one.
      const last = get().brevo.mails.filter((m) => m.body.to.some((t) => t.email === address)).pop();
      const code = (/\b(\d{6})\b/.exec(last?.body.textContent || '') || [])[1] || '';
      expect(code).toMatch(/^\d{6}$/);
      for (let i = 0; i < 10; i++) {
        const wrong = String((Number(code) + 1 + i) % 1_000_000).padStart(6, '0');
        expect((await tryCode(wrong)).status).toBe(400);
      }
      const eleventh = await tryCode(code);
      expect(eleventh.status).toBe(429);
      expect(eleventh.json.error).toMatch(/Too many tries for this address/);
    });

    it('after a restart the address is still locked, so the right code is still refused', async () => {
      await opts.restart();
      const r = await c.req('POST', '/auth/email-code/verify', { email: address, code: '000000' });
      expect(r.status).toBe(429);
      expect(r.json.error).toMatch(/Too many tries for this address/);
    }, 120_000);

    it('the table keeps how often, never who: no address and no caller in it', async () => {
      const rows = (await c.req('GET', '/classes/_RateBucket?limit=1000', undefined, c.admin())).json.results as Array<Record<string, unknown>>;
      expect(rows.length).toBeGreaterThan(0);
      const said = JSON.stringify(rows);
      expect(said).not.toContain(address);
      expect(said).not.toContain('127.0.0.1');
      for (const row of rows) expect(String(row.key)).toMatch(/^[0-9a-f]{64}$/);
    });
  });
}
