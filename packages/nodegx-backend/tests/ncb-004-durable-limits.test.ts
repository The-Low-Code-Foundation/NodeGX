/**
 * P143 NCB-004 — the limits on mailed codes kept in storage, on Node: a restart (a new process on the same data dir)
 * forgets none of them. The same cases run on Cloudflare's runtime in ncb-workerd.test.ts, across an evicted object.
 */
import { withCaller } from '../cloudflare/front';
import { limitCases } from './helpers/ncb-cases-limits';
import { nodeTarget, type Target } from './helpers/ncb';

let node: Awaited<ReturnType<typeof nodeTarget>>;

beforeAll(async () => {
  node = await nodeTarget('ncb004');
}, 60_000);

afterAll(async () => {
  await node?.stop();
});

limitCases('Node', (): Target => node.target, { restart: () => node.restart(), noProxyInFront: true });

describe("NCB-004 the Worker says who called (Cloudflare's front Worker, graded here)", () => {
  it("drops every header a caller wrote to name someone else, and sets X-Forwarded-For from the edge's CF-Connecting-IP", () => {
    const r = withCaller(
      new Request('https://app.example/auth/email-code', {
        method: 'POST',
        headers: {
          'cf-connecting-ip': '198.51.100.7',
          'x-forwarded-for': '203.0.113.9',
          'x-real-ip': '203.0.113.9',
          forwarded: 'for=203.0.113.9',
          'true-client-ip': '203.0.113.9',
          'content-type': 'application/json'
        },
        body: '{"email":"a@b.test"}'
      })
    );
    expect(r.headers.get('x-forwarded-for')).toBe('198.51.100.7');
    for (const h of ['x-real-ip', 'forwarded', 'true-client-ip']) expect(r.headers.get(h)).toBeNull();
    expect(r.headers.get('content-type')).toBe('application/json');
  });

  it('with no edge header, a forged X-Forwarded-For is dropped and nothing takes its place', () => {
    const r = withCaller(new Request('https://app.example/x', { headers: { 'x-forwarded-for': '203.0.113.9' } }));
    expect(r.headers.get('x-forwarded-for')).toBeNull();
  });

  it('the body still arrives', async () => {
    const r = withCaller(new Request('https://app.example/x', { method: 'POST', body: 'hello' }));
    expect(await r.text()).toBe('hello');
  });
});
