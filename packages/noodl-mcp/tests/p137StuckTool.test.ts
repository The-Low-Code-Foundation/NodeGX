/**
 * P137 STK S1 — `where_do_people_get_stuck`, the MCP door onto the backend's
 * own "where people get stuck" summary.
 *
 * What this file grades is the TOOL's contract: it asks the backend's admin
 * route `/admin/analytics` with the admin credential, passes `days` and
 * `funnel` through, and hands back the backend's guarded summary with the
 * sentence first, adding nothing and removing nothing. The counting, the
 * small-group guard and the funnel are graded against the real service over
 * HTTP in `packages/nodegx-backend/tests/p137-stk-s1-marketplace.test.ts`; the
 * live-backend suite here (`backendTools.test.ts`) spawns the built
 * `dist/cli.js`, which in a worktree is the primary checkout's build and has no
 * analytics route, so the backend is a stand-in that answers with the shape
 * `readSummary` serves and records what it was asked.
 */
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';

import { call, connect, copyFixture, reveal, TestSession } from './helpers';

const TOKEN = 'p137-admin-token';

/** What the backend's readSummary serves, trimmed to the parts the tool touches. */
const SUMMARY = {
  since: '2026-11-12',
  days: 30,
  minVisits: 5,
  functions: [{ fn: 'placeOrder', outcome: 'refused', count: 15 }],
  refusals: [
    { fn: 'placeOrder', reason: 'A phone number the sellers can call.', count: 8 },
    { fn: 'placeOrder', reason: null, count: null, fewerThan: 5, other: true, groups: 1 }
  ],
  funnels: [{ id: 'checkout', name: 'Checkout', steps: ['placeOrder', 'followOrder'] }],
  funnel: { id: 'checkout', name: 'Checkout', mostStopAt: 0 },
  sentence:
    'Most calls that go wrong in "Checkout" go wrong at placeOrder (15 of 30 refused or failed); the top refusal there is “A phone number the sellers can call.” (8 calls).',
  caveats: []
};

describe('P137 where_do_people_get_stuck', () => {
  let server: http.Server;
  let seen: { url: string; auth: string | undefined }[];
  let backendsDir: string;
  let session: TestSession;
  const prevBackendsDir = process.env.NODEGX_BACKENDS_DIR;

  beforeAll(async () => {
    seen = [];
    server = http.createServer((req, res) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
        return;
      }
      seen.push({ url: req.url || '', auth: req.headers.authorization });
      if (req.headers.authorization !== `Bearer ${TOKEN}`) {
        res.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"unauthorized"}');
        return;
      }
      if ((req.url || '').startsWith('/admin/analytics')) {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(SUMMARY));
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not found"}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as { port: number }).port;

    backendsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p137-backends-'));
    fs.mkdirSync(path.join(backendsDir, 'shop'));
    fs.writeFileSync(path.join(backendsDir, 'shop', 'config.json'), JSON.stringify({ id: 'shop', name: 'Shop', port }));
    fs.writeFileSync(path.join(backendsDir, 'shop', 'secrets.json'), JSON.stringify({ adminToken: TOKEN }));
    process.env.NODEGX_BACKENDS_DIR = backendsDir;

    session = await connect(copyFixture(), false);
    await reveal(session, 'backend');
  });

  afterAll(async () => {
    if (session) {
      await session.close();
      fs.rmSync(session.projectDir, { recursive: true, force: true });
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(backendsDir, { recursive: true, force: true });
    if (prevBackendsDir === undefined) delete process.env.NODEGX_BACKENDS_DIR;
    else process.env.NODEGX_BACKENDS_DIR = prevBackendsDir;
  });

  it('asks the admin route with the admin credential and returns the sentence first', async () => {
    const { isError, data } = await call<Record<string, unknown>>(session, 'where_do_people_get_stuck', {});
    expect(isError).toBe(false);
    expect(seen.at(-1)).toEqual({ url: '/admin/analytics', auth: `Bearer ${TOKEN}` });
    expect(Object.keys(data)[0]).toBe('sentence');
    expect(data.sentence).toBe(SUMMARY.sentence);
    // Nothing added, nothing taken away: the hidden row stays hidden.
    expect({ ...data }).toEqual({ ...SUMMARY });
    expect((data.refusals as { count: number | null }[])[1]).toMatchObject({ count: null, fewerThan: 5 });
  });

  it('passes days and the funnel through', async () => {
    const { isError } = await call(session, 'where_do_people_get_stuck', { days: 7, funnel: 'checkout' });
    expect(isError).toBe(false);
    expect(seen.at(-1)!.url).toBe('/admin/analytics?days=7&funnel=checkout');
  });

  it('is listed on a read-only session', async () => {
    // connect(..., false) above is a read-only session; the call succeeding there is the proof.
    const listed = await session.client.listTools();
    expect(listed.tools.map((t) => t.name)).toContain('where_do_people_get_stuck');
  });
});

/**
 * The same tool against a LIVE backend that has had `drive-checkouts.mjs` run on it (phase 137 `s1/`): a Node
 * backend, or the Worker on workerd (`deploy.mjs templates/marketplace --local`). Opt-in, because it needs that
 * backend running: `P137_STK_LIVE_PORT=8811 P137_STK_LIVE_TOKEN_FILE=<file holding the admin token> npx jest
 * tests/p137StuckTool.test.ts`. Skipped otherwise.
 */
const livePort = Number(process.env.P137_STK_LIVE_PORT || 0);
const liveTokenFile = process.env.P137_STK_LIVE_TOKEN_FILE || '';
(livePort && liveTokenFile ? describe : describe.skip)('P137 where_do_people_get_stuck on a live backend', () => {
  let backendsDir: string;
  let session: TestSession;
  const prevBackendsDir = process.env.NODEGX_BACKENDS_DIR;

  beforeAll(async () => {
    backendsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p137-live-'));
    fs.mkdirSync(path.join(backendsDir, 'live'));
    fs.writeFileSync(path.join(backendsDir, 'live', 'config.json'), JSON.stringify({ id: 'live', name: 'Live', port: livePort }));
    const adminToken = fs.readFileSync(liveTokenFile, 'utf8').trim();
    fs.writeFileSync(path.join(backendsDir, 'live', 'secrets.json'), JSON.stringify({ adminToken }));
    process.env.NODEGX_BACKENDS_DIR = backendsDir;
    session = await connect(copyFixture(), false);
    await reveal(session, 'backend');
  });

  afterAll(async () => {
    if (session) {
      await session.close();
      fs.rmSync(session.projectDir, { recursive: true, force: true });
    }
    fs.rmSync(backendsDir, { recursive: true, force: true });
    if (prevBackendsDir === undefined) delete process.env.NODEGX_BACKENDS_DIR;
    else process.env.NODEGX_BACKENDS_DIR = prevBackendsDir;
  });

  it('answers with the scripted run\'s counts, the small group hidden', async () => {
    type Row = Record<string, unknown>;
    const { isError, data } = await call<{ sentence: string; functions: Row[]; refusals: Row[]; signIn: Row[]; funnel: { mostStopAt: number } }>(
      session,
      'where_do_people_get_stuck',
      {}
    );
    expect(isError).toBe(false);
    expect(data.sentence).toBe(
      'Most calls that go wrong in "Checkout" go wrong at placeOrder (15 of 30 refused or failed); the top refusal there is “A phone number the sellers can call.” (8 calls).'
    );
    expect(data.functions.find((r) => r.fn === 'placeOrder' && r.outcome === 'refused')).toMatchObject({ count: 15 });
    expect(data.refusals.filter((r) => r.fn === 'placeOrder').map((r) => r.count)).toEqual([8, 5, null]);
    expect(JSON.stringify(data)).not.toContain('Say who the order is for.');
    expect(data.signIn).toEqual([{ why: 'wrong_details', count: 7 }]);
    expect(data.funnel.mostStopAt).toBe(0);
  });
});
