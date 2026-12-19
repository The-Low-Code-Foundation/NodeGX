/**
 * P143 NCB-005 — private files: an app setting (`files.json` `privateByDefault`) that makes every upload private, and
 * a private file that nobody signed in made (a function's, a key's, the admin's) readable by no person. The cases, run
 * on Node (ncb-005-private-files.test.ts) and on Cloudflare's runtime (ncb-workerd.test.ts).
 */
import { client, signUp, type Target } from './ncb';

export function fileCases(label: string, get: () => Target): void {
  describe(`NCB-005 private files (${label})`, () => {
    const c = client(get);
    let owner: { objectId: string; sessionToken: string };
    let other: { objectId: string; sessionToken: string };

    const upload = async (who: Record<string, string>, extra: Record<string, string> = {}, name = 'brief.txt') => {
      const r = await c.req('POST', `/files/${name}`, new TextEncoder().encode(`a draft for ${label}`), { 'content-type': 'text/plain', ...who, ...extra });
      expect(r.status).toBe(201);
      return r.json.name as string;
    };
    const read = (name: string, who: Record<string, string> = {}) => c.req('GET', `/files/${name}`, undefined, who);

    beforeAll(async () => {
      expect((await c.req('PUT', '/admin/ops', { rateLimit: { enabled: false } }, c.admin())).status).toBe(200);
      owner = await signUp(get, 'owner-ncb005');
      other = await signUp(get, 'other-ncb005');
    });

    afterAll(async () => {
      await c.req('PUT', '/admin/files/config', { privateByDefault: false }, c.admin());
      await c.req('PUT', '/admin/ops', { rateLimit: { enabled: true } }, c.admin());
    });

    it('off (the default): an upload with no header is readable by any signed-in person, as before', async () => {
      expect((await c.req('GET', '/admin/files/config', undefined, c.admin())).json.config.privateByDefault).toBe(false);
      const name = await upload(c.as(owner.sessionToken));
      expect((await read(name, c.as(other.sessionToken))).status).toBe(200);
    });

    it('a private file the admin (or a function, or a key) made is readable by no person', async () => {
      // Before: a private file with nobody signed in behind it had no ACL, and no ACL read as "anyone".
      const name = await upload(c.admin(), { 'x-nodegx-file-private': 'true' });
      expect((await read(name, c.as(other.sessionToken))).status).toBe(403);
      expect((await read(name, c.admin())).status).toBe(200);
    });

    it('the setting is a yes or a no', async () => {
      expect((await c.req('PUT', '/admin/files/config', { privateByDefault: 'yes' }, c.admin())).status).toBe(400);
      const on = await c.req('PUT', '/admin/files/config', { privateByDefault: true }, c.admin());
      expect(on.status).toBe(200);
      expect(on.json.config.privateByDefault).toBe(true);
    });

    let name = '';
    it('on: an upload with no header is private, readable by its uploader only', async () => {
      name = await upload(c.as(owner.sessionToken));
      expect((await read(name, c.as(owner.sessionToken))).status).toBe(200);
      expect((await read(name, c.as(other.sessionToken))).status).toBe(403);
      expect((await read(name)).status).not.toBe(200);
    });

    it('on: a person cannot opt out with X-NodeGX-File-Private: false', async () => {
      const n = await upload(c.as(owner.sessionToken), { 'x-nodegx-file-private': 'false' });
      expect((await read(n, c.as(other.sessionToken))).status).toBe(403);
    });

    it('on: the uploader hands it on with a short signed address, which works without a sign-in', async () => {
      const signed = await c.req('GET', `/files/${name}/sign`, undefined, c.as(owner.sessionToken));
      expect(signed.status).toBe(200);
      const url = new URL(signed.json.url);
      expect((await c.req('GET', url.pathname + url.search)).status).toBe(200);
      expect((await c.req('GET', `/files/${name}/sign`, undefined, c.as(other.sessionToken))).status).toBe(403);
    });

    it('on: shared with a role, it is still closed to everyone outside the role', async () => {
      const n = await upload(c.admin(), { 'x-nodegx-file-readers': 'role:client-acme' });
      expect((await read(n, c.as(other.sessionToken))).status).toBe(403);
    });

    it('on: the admin alone may still publish a file (a logo) by saying so', async () => {
      const n = await upload(c.admin(), { 'x-nodegx-file-private': 'false' }, 'logo.txt');
      expect((await read(n, c.as(other.sessionToken))).status).toBe(200);
    });
  });
}
