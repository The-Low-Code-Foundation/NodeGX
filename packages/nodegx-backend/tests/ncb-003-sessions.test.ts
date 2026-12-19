/**
 * P143 NCB-003 — sessions kept as hashes, and a sign-in carried in an HttpOnly cookie, on Node. The shared cases run on
 * Cloudflare's runtime too (ncb-workerd.test.ts). Here also: a session written before hashing (a plain token in the
 * row) still signs its person in after the backend restarts, and the restart leaves only its hash; and the hashing
 * rules themselves.
 */
import { hashSessionToken, isHashedSessionToken, sessionTokensAtRest } from '../src/auth/sessionHash';
import { liftSessionCookie, sessionCookie } from '../src/auth/sessionCookie';
import { sessionCases } from './helpers/ncb-cases-session';
import { client, nodeTarget, signUp, type Target } from './helpers/ncb';

let node: Awaited<ReturnType<typeof nodeTarget>>;

beforeAll(async () => {
  node = await nodeTarget('ncb003');
}, 60_000);

afterAll(async () => {
  await node?.stop();
});

sessionCases('Node', (): Target => node.target);

describe('NCB-003 a session from before hashing (Node)', () => {
  it('still signs its person in after a restart, and the restart leaves only its hash', async () => {
    const get = () => node.target;
    const c = client(get);
    const dee = await signUp(get, 'dee-ncb003');
    // A row as the backend wrote it before: the token itself, written under the facade straight into the adapter.
    const plain = 'r:' + 'ab'.repeat(24);
    const adapter = (node.service() as unknown as { facade: { adapter: Record<string, (o: Record<string, unknown>) => void> } }).facade.adapter;
    await new Promise<void>((resolve, reject) =>
      adapter.create({
        collection: '_Session',
        data: { sessionToken: plain, userId: dee.objectId, expiresAt: new Date(Date.now() + 86_400_000).toISOString(), renews: true },
        success: () => resolve(),
        error: (e: unknown) => reject(e)
      })
    );
    const before = (await c.req('GET', `/classes/_Session?where=${encodeURIComponent(JSON.stringify({ userId: dee.objectId }))}`, undefined, c.admin())).json
      .results as Array<{ sessionToken: string }>;
    expect(before.map((r) => r.sessionToken)).toContain(plain);

    await node.restart();

    expect((await c.req('GET', '/users/me', undefined, c.as(plain))).status).toBe(200);
    const after = (await c.req('GET', `/classes/_Session?where=${encodeURIComponent(JSON.stringify({ userId: dee.objectId }))}`, undefined, c.admin())).json
      .results as Array<{ sessionToken: string }>;
    expect(after.every((r) => isHashedSessionToken(r.sessionToken))).toBe(true);
    expect(after.map((r) => r.sessionToken)).toContain(hashSessionToken(plain));
  }, 60_000);
});

describe('NCB-003 the hashing rules', () => {
  it('a write stores the hash, and keeps a hash as it is (a restore)', () => {
    const h = hashSessionToken('r:x');
    expect(sessionTokensAtRest({ collection: '_Session', data: { sessionToken: 'r:x' } }).data).toEqual({ sessionToken: h });
    expect(sessionTokensAtRest({ collection: '_Session', data: { sessionToken: h } }).data).toEqual({ sessionToken: h });
  });

  it('a lookup always hashes, even a value shaped like a hash, through every form a where can take', () => {
    const h = hashSessionToken('r:x');
    expect(sessionTokensAtRest({ collection: '_Session', where: { sessionToken: h } }).where).toEqual({ sessionToken: hashSessionToken(h) });
    expect(sessionTokensAtRest({ collection: '_Session', where: { $or: [{ sessionToken: { $in: ['r:x'] } }, { userId: 'u' }] } }).where).toEqual({
      $or: [{ sessionToken: { $in: [h] } }, { userId: 'u' }]
    });
  });

  it('another collection is passed through untouched', () => {
    const o = { collection: 'Note', data: { sessionToken: 'r:x' }, where: { sessionToken: 'r:x' } };
    expect(sessionTokensAtRest(o)).toBe(o);
  });

  it('the cookie: HttpOnly, Secure, SameSite=Strict, the whole host, no domain', () => {
    expect(sessionCookie('r:x', 60)).toBe('__Host-nodegx-session=r%3Ax; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=60');
  });

  it('the entry swaps a marker for the cookie, and only a marker', () => {
    const req = (h: Record<string, string>) => ({ headers: { ...h } }) as unknown as import('http').IncomingMessage;
    const a = req({ 'x-parse-session-token': 'cookie:01', cookie: 'x=1; __Host-nodegx-session=r%3Atok' });
    liftSessionCookie(a);
    expect(a.headers['x-parse-session-token']).toBe('r:tok');
    const b = req({ 'x-parse-session-token': 'cookie:01' });
    liftSessionCookie(b);
    expect(b.headers['x-parse-session-token']).toBeUndefined();
    const d = req({ cookie: '__Host-nodegx-session=r%3Atok' });
    liftSessionCookie(d);
    expect(d.headers['x-parse-session-token']).toBeUndefined();
  });
});
