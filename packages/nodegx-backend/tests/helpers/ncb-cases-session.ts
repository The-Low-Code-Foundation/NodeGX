/**
 * P143 NCB-003 — sessions kept as hashes, and the option to carry a sign-in in an `HttpOnly` cookie. The cases, run
 * on Node (ncb-003-sessions.test.ts) and on Cloudflare's runtime (ncb-workerd.test.ts).
 */
import { client, signUp, type Reply, type Target } from './ncb';

const COOKIE = '__Host-nodegx-session';

/** The `Set-Cookie` values of a reply. */
function setCookies(r: Reply): string[] {
  const h = r.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof h.getSetCookie === 'function') return h.getSetCookie();
  const one = h.get('set-cookie');
  return one ? [one] : [];
}

/** The session cookie a reply set, as `{ value, attributes }`, or null. */
function sessionCookieOf(r: Reply): { value: string; attrs: string[] } | null {
  for (const line of setCookies(r)) {
    const [pair, ...attrs] = line.split(';').map((p) => p.trim());
    const eq = pair.indexOf('=');
    if (pair.slice(0, eq) === COOKIE) return { value: decodeURIComponent(pair.slice(eq + 1)), attrs };
  }
  return null;
}

export function sessionCases(label: string, get: () => Target): void {
  describe(`NCB-003 sessions kept as hashes (${label})`, () => {
    const c = client(get);
    let ana: { objectId: string; sessionToken: string };

    beforeAll(async () => {
      expect((await c.req('PUT', '/admin/ops', { rateLimit: { enabled: false } }, c.admin())).status).toBe(200);
      ana = await signUp(get, 'ana-ncb003');
    });

    afterAll(async () => {
      await c.req('PUT', '/admin/ops', { rateLimit: { enabled: true } }, c.admin());
    });

    const rowsOf = async (userId: string) =>
      (await c.req('GET', `/classes/_Session?where=${encodeURIComponent(JSON.stringify({ userId }))}`, undefined, c.admin())).json.results as Array<
        Record<string, unknown>
      >;

    it('the table holds the hash of a sign-in, never the token', async () => {
      const rows = await rowsOf(ana.objectId);
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        expect(String(row.sessionToken)).toMatch(/^h:[0-9a-f]{64}$/);
        expect(JSON.stringify(row)).not.toContain(ana.sessionToken);
      }
    });

    it('the token still signs the person in', async () => {
      const me = await c.req('GET', '/users/me', undefined, c.as(ana.sessionToken));
      expect(me.status).toBe(200);
      expect(me.json.objectId).toBe(ana.objectId);
    });

    it('a hash read out of the table is not a sign-in', async () => {
      const [row] = await rowsOf(ana.objectId);
      const stolen = String(row.sessionToken);
      expect((await c.req('GET', '/users/me', undefined, c.as(stolen))).status).not.toBe(200);
    });

    it('changing the password keeps the session that changed it and ends every other', async () => {
      const other = await c.req('POST', '/login', { username: 'ana-ncb003', password: 'pw-ana-ncb003-123' });
      expect(other.status).toBe(200);
      const changed = await c.req('PUT', `/users/${ana.objectId}`, { password: 'a-new-pw-456' }, c.as(ana.sessionToken));
      expect(changed.status).toBe(200);
      expect((await c.req('GET', '/users/me', undefined, c.as(ana.sessionToken))).status).toBe(200);
      expect((await c.req('GET', '/users/me', undefined, c.as(other.json.sessionToken))).status).not.toBe(200);
    });

    it('signing out ends the session', async () => {
      const s = await c.req('POST', '/login', { username: 'ana-ncb003', password: 'a-new-pw-456' });
      expect((await c.req('POST', '/logout', {}, c.as(s.json.sessionToken))).status).toBe(200);
      expect((await c.req('GET', '/users/me', undefined, c.as(s.json.sessionToken))).status).not.toBe(200);
    });
  });

  describe(`NCB-003 a sign-in carried in an HttpOnly cookie (${label})`, () => {
    const c = client(get);

    beforeAll(async () => {
      expect((await c.req('PUT', '/admin/ops', { rateLimit: { enabled: false } }, c.admin())).status).toBe(200);
      await signUp(get, 'bea-ncb003');
      const set = await c.req('PUT', '/admin/auth', { sessions: { carry: 'cookie' } }, c.admin());
      expect(set.status).toBe(200);
    });

    afterAll(async () => {
      await c.req('PUT', '/admin/auth', { sessions: { carry: 'header' } }, c.admin());
      await c.req('PUT', '/admin/ops', { rateLimit: { enabled: true } }, c.admin());
    });

    it('only header or cookie is a setting', async () => {
      expect((await c.req('PUT', '/admin/auth', { sessions: { carry: 'url' } }, c.admin())).status).toBe(400);
      expect((await c.req('GET', '/admin/auth', undefined, c.admin())).json.config.sessions.carry).toBe('cookie');
    });

    let marker = '';
    let cookie = '';

    it('a sign-in answers with a marker; the token is in an HttpOnly, Secure, SameSite=Strict cookie', async () => {
      const r = await c.req('POST', '/login', { username: 'bea-ncb003', password: 'pw-bea-ncb003-123' });
      expect(r.status).toBe(200);
      marker = r.json.sessionToken;
      expect(marker).toMatch(/^cookie:[0-9a-f]+$/);
      const set = sessionCookieOf(r);
      expect(set).not.toBeNull();
      cookie = set!.value;
      expect(cookie).toMatch(/^r:/);
      const attrs = set!.attrs.map((a) => a.toLowerCase());
      expect(attrs).toEqual(expect.arrayContaining(['httponly', 'secure', 'samesite=strict', 'path=/']));
      expect(attrs.some((a) => a.startsWith('domain='))).toBe(false);
      // Nothing the page's script can read holds the token.
      expect(JSON.stringify(r.json)).not.toContain(cookie);
    });

    it("the marker and the cookie together sign the person in; /users/me echoes the marker, not the token", async () => {
      const me = await c.req('GET', '/users/me', undefined, { 'x-parse-session-token': marker, cookie: `${COOKIE}=${encodeURIComponent(cookie)}` });
      expect(me.status).toBe(200);
      expect(me.json.username).toBe('bea-ncb003');
      expect(me.json.sessionToken).toBe(marker);
      expect(JSON.stringify(me.json)).not.toContain(cookie);
    });

    it('the marker alone is nothing; the cookie alone (a form from another site) is nothing', async () => {
      expect((await c.req('GET', '/users/me', undefined, { 'x-parse-session-token': marker })).status).not.toBe(200);
      expect((await c.req('GET', '/users/me', undefined, { cookie: `${COOKIE}=${encodeURIComponent(cookie)}` })).status).not.toBe(200);
    });

    it('a sign-up hands over the same way', async () => {
      const r = await c.req('POST', '/users', { username: 'cy-ncb003', password: 'pw-cy-ncb003-123', email: 'cy-ncb003@example.test' });
      expect(r.status).toBe(201);
      expect(r.json.sessionToken).toMatch(/^cookie:/);
      expect(sessionCookieOf(r)?.value).toMatch(/^r:/);
    });

    it('signing out ends the session and forgets the cookie', async () => {
      const headers = { 'x-parse-session-token': marker, cookie: `${COOKIE}=${encodeURIComponent(cookie)}` };
      const out = await c.req('POST', '/logout', {}, headers);
      expect(out.status).toBe(200);
      const cleared = sessionCookieOf(out);
      expect(cleared?.value).toBe('');
      expect(cleared?.attrs.map((a) => a.toLowerCase())).toContain('max-age=0');
      expect((await c.req('GET', '/users/me', undefined, headers)).status).not.toBe(200);
    });

    it('back on the header, a sign-in answers with its token again', async () => {
      expect((await c.req('PUT', '/admin/auth', { sessions: { carry: 'header' } }, c.admin())).status).toBe(200);
      const r = await c.req('POST', '/login', { username: 'bea-ncb003', password: 'pw-bea-ncb003-123' });
      expect(r.json.sessionToken).toMatch(/^r:/);
      expect(sessionCookieOf(r)).toBeNull();
      expect((await c.req('PUT', '/admin/auth', { sessions: { carry: 'cookie' } }, c.admin())).status).toBe(200);
    });
  });
}
