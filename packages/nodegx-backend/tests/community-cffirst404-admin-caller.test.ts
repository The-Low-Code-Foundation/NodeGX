/**
 * COMMUNITY-CFFIRST404 — a first Cloudflare deploy stopped at step 6 on Cloudflare's own HTML 404 page.
 *
 * Measured 2026-11-30 (`npx @nodegx/backend@0.1.5 deploy cloudflare`, a new Worker): the roles went in, then the
 * cloud-functions PUT got Cloudflare's HTML 404 ("The cloud functions were not pushed: 404 <!DOCTYPE html>…"). The
 * same PUT from a redeploy minutes later went through. The Worker answers every route in JSON, a missing one included,
 * so the admin caller waits out an HTML 404 and hands on a JSON one at once.
 */
import { adminCaller } from '../cloudflare/deployCloudflare';

const html404 = () => new Response('<!DOCTYPE html><html class="no-js" lang="en-US">', { status: 404, headers: { 'content-type': 'text/html' } });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fakeFetch(answers: Array<() => Response>) {
  const calls: string[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push(`${init?.method} ${String(url)}`);
    return (answers.shift() ?? html404)();
  }) as typeof fetch;
  return { f, calls };
}

describe('COMMUNITY-CFFIRST404: the deploy waits out Cloudflare’s own 404 on a new Worker', () => {
  it('asks again after an HTML 404, and answers what the Worker said once it is there', async () => {
    const { f, calls } = fakeFetch([html404, html404, () => json(200, { success: true })]);
    const waits: number[] = [];
    const call = adminCaller('https://shop.example.workers.dev', 't', { fetch: f, wait: async (ms) => void waits.push(ms) });
    const r = await call('PUT', '/admin/workflows/Shop-1', { a: 1 });
    expect({ status: r.status, json: r.json }).toEqual({ status: 200, json: { success: true } });
    expect(calls).toEqual(Array(3).fill('PUT https://shop.example.workers.dev/admin/workflows/Shop-1'));
    expect(waits).toEqual([5000, 5000]);
  });

  it('hands on the Worker’s own JSON 404 at once (a route that is not there is an answer)', async () => {
    const { f, calls } = fakeFetch([() => json(404, { error: 'Not found: GET /admin/nothing' })]);
    const r = await adminCaller('https://x', 't', { fetch: f, wait: async () => undefined })('GET', '/admin/nothing');
    expect(r.status).toBe(404);
    expect(calls).toHaveLength(1);
  });

  it('gives up after its tries and hands on the HTML 404, so the deploy still says what happened', async () => {
    const { f, calls } = fakeFetch([]);
    const r = await adminCaller('https://x', 't', { fetch: f, wait: async () => undefined, tries: 4 })('PUT', '/admin/workflows/a', {});
    expect(r.status).toBe(404);
    expect(r.text).toContain('<!DOCTYPE html>');
    expect(calls).toHaveLength(4);
  });
});
