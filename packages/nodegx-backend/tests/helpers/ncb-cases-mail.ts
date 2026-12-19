/**
 * P143 NCB-001 — mail over an HTTP API (Brevo's), the cases. Run on Node by `ncb-001-mail-over-http.test.ts` and on
 * workerd by `ncb-workerd.test.ts`: the second is the one that matters, because SMTP is what a Worker cannot do.
 */
import { client, useBrevo, type Target } from './ncb';

export function mailCases(label: string, get: () => Target): void {
  describe(`NCB-001 mail over Brevo's HTTP API (${label})`, () => {
    const c = client(get);

    beforeAll(async () => {
      // The limits are NCB-004's to prove; here one caller asks for many codes.
      expect((await c.req('PUT', '/admin/ops', { rateLimit: { enabled: false } }, c.admin())).status).toBe(200);
      expect((await c.req('PUT', '/admin/auth', { emailCode: { enabled: true, allowSignup: true } }, c.admin())).status).toBe(200);
    });

    afterAll(async () => {
      await c.req('PUT', '/admin/ops', { rateLimit: { enabled: true } }, c.admin());
    });

    it('with no API key, a Brevo backend is not configured, and says what to set', async () => {
      const r = await c.req('PUT', '/admin/email/config', { config: { enabled: true, transport: 'brevo', fromAddress: 'a@studio.test' } }, c.admin());
      expect(r.status).toBe(200);
      const got = await c.req('GET', '/admin/email/config', undefined, c.admin());
      // A backend that already has a key from an earlier case is configured; one without says why not.
      if (!got.json.hasApiKey) {
        expect(got.json.configured).toBe(false);
        expect(got.json.notConfiguredReason).toMatch(/API key/);
      }
    });

    it('the key is write-only: stored, reported as present, never echoed', async () => {
      await useBrevo(get, 'xkeysib-never-echoed');
      const got = await c.req('GET', '/admin/email/config', undefined, c.admin());
      expect(got.status).toBe(200);
      expect(got.json).toMatchObject({ hasApiKey: true, configured: true, config: { transport: 'brevo' } });
      expect(JSON.stringify(got.json)).not.toContain('xkeysib-never-echoed');
    });

    it('a plaintext endpoint on another host is refused, so the key never travels in the clear', async () => {
      const r = await c.req('PUT', '/admin/email/config', { config: { api: { endpoint: 'http://mail.example.com/v3/smtp/email' } } }, c.admin());
      expect(r.status).toBe(400);
      expect(JSON.stringify(r.json)).toMatch(/https/);
      expect((await c.req('PUT', '/admin/email/config', { config: { transport: 'carrier-pigeon' } }, c.admin())).status).toBe(400);
    });

    it('the test send posts to Brevo: the key in the api-key header, the sender, the recipient, the text', async () => {
      await useBrevo(get, 'xkeysib-test-send');
      const since = get().brevo.mails.length;
      const r = await c.req('POST', '/admin/email/test', { to: 'eric@client.test' }, c.admin());
      expect(r.status).toBe(200);
      const mail = await get().brevo.waitFor('eric@client.test', since);
      expect(mail).toBeDefined();
      expect(mail!.apiKey).toBe('xkeysib-test-send');
      expect(mail!.body.sender).toEqual({ email: 'approvals@studio.test', name: 'Studio' });
      expect(mail!.body.to).toEqual([{ email: 'eric@client.test' }]);
      expect(mail!.body.subject).toMatch(/test email/);
      expect(mail!.body.textContent).toMatch(/mail API is configured correctly/);
    });

    it("a refusal from Brevo reaches the admin in Brevo's words, without the key", async () => {
      await useBrevo(get, 'xkeysib-wrong-key');
      get().brevo.failNext({ status: 401, body: { code: 'unauthorized', message: 'Key not found' } });
      const r = await c.req('POST', '/admin/email/test', { to: 'eric@client.test' }, c.admin());
      expect(r.status).toBe(502);
      const said = JSON.stringify(r.json);
      expect(said).toMatch(/Brevo's API \(401\): Key not found/);
      expect(said).not.toContain('xkeysib-wrong-key');
    });

    it('the e-mailed sign-in code goes through Brevo, and the code in it signs the person in', async () => {
      await useBrevo(get);
      const since = get().brevo.mails.length;
      expect((await c.req('POST', '/auth/email-code', { email: 'Approver@Client.test' })).status).toBe(200);
      const mail = await get().brevo.waitFor('approver@client.test', since);
      expect(mail).toBeDefined();
      const code = (/\b(\d{6})\b/.exec(mail!.body.textContent) as RegExpExecArray)[1];
      expect(mail!.body.htmlContent).toContain(code);
      const signedIn = await c.req('POST', '/auth/email-code/verify', { email: 'approver@client.test', code });
      expect(signedIn.status).toBe(200);
      expect(signedIn.json.email).toBe('approver@client.test');
      expect((await c.req('GET', '/users/me', undefined, c.as(signedIn.json.sessionToken))).status).toBe(200);
    });

    it('a magic link goes through Brevo too', async () => {
      expect((await c.req('PUT', '/admin/auth', { magicLink: { enabled: true } }, c.admin())).status).toBe(200);
      const since = get().brevo.mails.length;
      expect((await c.req('POST', '/auth/magic-link', { email: 'link@client.test' })).status).toBe(200);
      const mail = await get().brevo.waitFor('link@client.test', since);
      expect(mail?.body.textContent).toMatch(/\/auth\/magic-link\/callback\?token=/);
    });

    it('a password reset goes through Brevo too', async () => {
      const u = await c.req('POST', '/users', { username: 'resetme', password: 'pw-resetme-123', email: 'resetme@client.test' });
      expect(u.status).toBe(201);
      const since = get().brevo.mails.length;
      expect((await c.req('POST', '/requestPasswordReset', { email: 'resetme@client.test' })).status).toBe(200);
      const mail = await get().brevo.waitFor('resetme@client.test', since);
      expect(mail?.body.textContent).toMatch(/reset/i);
    });
  });
}
