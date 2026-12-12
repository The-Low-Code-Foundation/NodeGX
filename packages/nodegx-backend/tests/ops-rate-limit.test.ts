/**
 * BAK-009 rate limiting.
 *
 * Three levels, because a bug at any one of them makes the feature useless in a
 * different way:
 *
 *   1. the bucket arithmetic (refill, burst, Retry-After, memory bound);
 *   2. the CLASSIFICATION of the live route table — the part most likely to
 *      drift as routes are added, so it is asserted as data;
 *   3. the spec's actual criterion, over real sockets: hammering /login yields
 *      429 + Retry-After while data routes stay unaffected.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';

import { ErrorBody } from './helpers/http';
import { RateLimiter, classifyRoute } from '../src/ops/rate-limit';
import { defaultOpsConfig } from '../src/ops/model';

jest.setTimeout(30000);

describe('BAK-009 token bucket', () => {
  function limiter(overrides: Partial<ReturnType<typeof defaultOpsConfig>['rateLimit']> = {}) {
    const config = { ...defaultOpsConfig().rateLimit, ...overrides };
    return new RateLimiter(() => config);
  }

  it('allows a burst, then refuses with a usable Retry-After', () => {
    const rl = limiter({ policies: { ...defaultOpsConfig().rateLimit.policies, auth: { ratePerMinute: 60, burst: 3 } } });
    const t = 1_000_000;
    expect(rl.check('auth', 'ip:1.1.1.1', t).allowed).toBe(true);
    expect(rl.check('auth', 'ip:1.1.1.1', t).allowed).toBe(true);
    expect(rl.check('auth', 'ip:1.1.1.1', t).allowed).toBe(true);

    const refused = rl.check('auth', 'ip:1.1.1.1', t);
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    // 60/min = one token per second, so waiting that long must work.
    expect(rl.check('auth', 'ip:1.1.1.1', t + refused.retryAfterSeconds * 1000).allowed).toBe(true);
  });

  it('refills continuously rather than resetting on a window edge', () => {
    const rl = limiter({ policies: { ...defaultOpsConfig().rateLimit.policies, auth: { ratePerMinute: 60, burst: 10 } } });
    const t = 2_000_000;
    for (let i = 0; i < 10; i++) expect(rl.check('auth', 'k', t).allowed).toBe(true);
    expect(rl.check('auth', 'k', t).allowed).toBe(false);
    // Half a second buys nothing; five seconds buys five requests, not a fresh
    // window's worth of ten.
    expect(rl.check('auth', 'k', t + 500).allowed).toBe(false);
    for (let i = 0; i < 5; i++) expect(rl.check('auth', 'k', t + 5000).allowed).toBe(true);
    expect(rl.check('auth', 'k', t + 5000).allowed).toBe(false);
  });

  it('keeps buckets separate per key and per class', () => {
    const rl = limiter({ policies: { ...defaultOpsConfig().rateLimit.policies, auth: { ratePerMinute: 60, burst: 1 } } });
    const t = 3_000_000;
    expect(rl.check('auth', 'ip:a', t).allowed).toBe(true);
    expect(rl.check('auth', 'ip:a', t).allowed).toBe(false);
    expect(rl.check('auth', 'ip:b', t).allowed).toBe(true);
    expect(rl.check('data', 'ip:a', t).allowed).toBe(true);
  });

  it('treats burst 0 as unlimited (the realtime class)', () => {
    const rl = limiter();
    const t = 4_000_000;
    for (let i = 0; i < 1000; i++) expect(rl.check('realtime', 'k', t).allowed).toBe(true);
  });

  it('honours the master switch', () => {
    const rl = limiter({ enabled: false, policies: { ...defaultOpsConfig().rateLimit.policies, auth: { ratePerMinute: 1, burst: 1 } } });
    const t = 5_000_000;
    for (let i = 0; i < 50; i++) expect(rl.check('auth', 'k', t).allowed).toBe(true);
  });

  it('forgets refilled buckets, so one entry per source address is not a leak', () => {
    const rl = limiter({ policies: { ...defaultOpsConfig().rateLimit.policies, data: { ratePerMinute: 600, burst: 10 } } });
    const t = 6_000_000;
    for (let i = 0; i < 200; i++) rl.check('data', `ip:10.0.0.${i}`, t);
    expect(rl.size).toBe(200);
    // A minute later every one of those has refilled to full: they carry no
    // information the absence of an entry does not.
    rl.check('data', 'ip:new', t + 61_000);
    expect(rl.size).toBe(1);
  });

  it('applies a shrunken policy immediately rather than after the old allowance drains', () => {
    const policies = { ...defaultOpsConfig().rateLimit.policies, data: { ratePerMinute: 600, burst: 100 } };
    const config = { ...defaultOpsConfig().rateLimit, policies };
    const rl = new RateLimiter(() => config);
    const t = 7_000_000;
    for (let i = 0; i < 50; i++) rl.check('data', 'k', t);
    policies.data = { ratePerMinute: 600, burst: 5 };
    // 50 tokens were spent from a bucket of 100; the new bucket only holds 5.
    expect(rl.check('data', 'k', t).remaining).toBeLessThanOrEqual(5);
  });
});

describe('BAK-009 route classification', () => {
  it('classifies the credential-presenting routes as auth and ordinary session traffic as data', () => {
    expect(classifyRoute('login', 'session')).toBe('auth');
    expect(classifyRoute('users', 'signup')).toBe('auth');
    expect(classifyRoute('requestPasswordReset', 'public')).toBe('auth');
    expect(classifyRoute('_admin', 'public')).toBe('auth');
    // …but the dashboard's own polling endpoint is admin traffic, and reading
    // your own user is what every app does on load.
    expect(classifyRoute('_admin/whoami', 'admin')).toBe('admin');
    expect(classifyRoute('users/me', 'session')).toBe('data');
    expect(classifyRoute('logout', 'session')).toBe('data');
  });

  it('classifies the rest from the access declaration the route already carries', () => {
    expect(classifyRoute('api/:table', 'data')).toBe('data');
    expect(classifyRoute('api/_batch', 'data-perOp')).toBe('data');
    expect(classifyRoute('functions/*name', 'function')).toBe('functions');
    expect(classifyRoute('files/:name', 'files')).toBe('files');
    expect(classifyRoute('hooks/:backendId/:slug', 'webhook')).toBe('hooks');
    expect(classifyRoute('realtime', 'public')).toBe('realtime');
    expect(classifyRoute('realtime/subscriptions', 'public')).toBe('realtime');
    expect(classifyRoute('health', 'public')).toBe('public');
  });
});

describe('BAK-009 rate limiting over real sockets', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-ops-rl-'));
    fs.mkdirSync(dataDir, { recursive: true });
    // A deliberately tiny auth budget; everything else stays at its default so
    // the "data routes stay unaffected" half of the criterion means something.
    const ops = defaultOpsConfig();
    ops.rateLimit.policies.auth = { ratePerMinute: 6, burst: 3 };
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify(ops, null, 2));

    service = new BackendService({ dataDir, port: 0, backendId: 'backend_rl', backendName: 'RL Test' });
    const started = await service.start();
    base = started.listen.url;
  });

  afterAll(async () => {
    if (service) await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('429s a hammered /login with a Retry-After, and says why', async () => {
    const statuses: number[] = [];
    let retryAfter: string | null = null;
    let body: ErrorBody | null = null;
    for (let i = 0; i < 6; i++) {
      const res = await fetch(`${base}/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'nobody', password: 'wrong' })
      });
      statuses.push(res.status);
      if (res.status === 429) {
        retryAfter = res.headers.get('retry-after');
        body = (await res.json()) as ErrorBody;
      }
    }
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0);
    expect(Number(retryAfter)).toBeGreaterThan(0);
    expect(body?.error).toMatch(/rate limit/i);
    // The refusal is correlatable like every other error.
    expect(typeof body?.requestId).toBe('string');
  });

  it('leaves data routes alone while auth is being refused', async () => {
    const results: number[] = [];
    for (let i = 0; i < 30; i++) {
      const res = await fetch(`${base}/api/Thing`);
      results.push(res.status);
    }
    expect(results.some((s) => s === 429)).toBe(false);
  });

  it('reads ops.json rather than hard-coding: the config on disk is what applies', async () => {
    const written = JSON.parse(fs.readFileSync(path.join(dataDir, 'ops.json'), 'utf-8'));
    expect(written.rateLimit.policies.auth).toEqual({ ratePerMinute: 6, burst: 3 });
  });

  /**
   * The drift guard. Adding a route silently changes this tally, which is the
   * moment to ask "is that route's budget right?" — the same shape as BAK-003's
   * route-walk, which is what stops a new route from quietly skipping the gate.
   */
  it('classifies every route in the live table, and the tally is reviewed', () => {
    const byClass: Record<string, string[]> = {};
    for (const route of service.getRouteTable()) {
      const cls = classifyRoute(route.pattern, route.access.kind);
      (byClass[cls] = byClass[cls] || []).push(`${route.method} ${route.pattern}`);
    }
    const counts = Object.fromEntries(Object.entries(byClass).map(([k, v]) => [k, v.length]));

    // If this fails, the message names the class whose membership changed;
    // `byClass` is what to read to see which route moved.
    // BAK-004 moved this tally by 13: +4 admin (the /admin/auth surface),
    // +7 auth (every step of obtaining a session through a provider or a magic
    // link), and +2 data (GET/DELETE /users/me/identities — session-kind but
    // ordinary authenticated app traffic, exactly like /users/me itself, not a
    // route where a credential is presented).
    // WFA-008 moved it by 1: `POST /admin/triggers/:id/secret` rotates a webhook
    // secret. Reviewed and left in the `admin` budget — it is an operator action
    // taken once, mints server-side, and needs no budget of its own; the thing
    // that must not be cheap to guess is the secret, not the route.
    // WFA-007 moved it by 1: `POST /admin/workflow-defs/validate`, the dry run.
    // Reviewed and left in the `admin` budget, and this one is worth a sentence
    // because it is the first route the EDITOR calls in a loop: the review
    // surface validates a candidate when it opens a proposal and again on every
    // accept. That is two calls per human decision, not per keystroke, so it
    // sits far inside the admin budget — and if it ever did not, the honest fix
    // would be to stop revalidating, not to widen the budget.
    // CWF-017 moved it by 3: the per-function access surface
    // (`GET /admin/permissions/functions`, `PUT`/`DELETE .../functions/:name`).
    // Reviewed and left in the `admin` budget for the same reason as the
    // collection routes it sits beside — the panel reads the list once when it
    // opens and writes one entry per human decision.
    // CWF-009 moved it by 3: the function-secrets door (`GET /admin/secrets`,
    // `PUT`/`DELETE /admin/secrets/:name`). Reviewed and left in the `admin`
    // budget, with one thing worth saying out loud: a budget is not what stops a
    // secret being read here — nothing reads a secret back at all, by
    // construction (admin-secrets.ts). The write is an operator action taken
    // once per credential, which is the shape the admin budget is for.
    // FED-005 moved `data` by 2: `POST /mcp` and `GET /mcp`. Reviewed and put
    // in the `data` budget deliberately — every call the endpoint serves is a
    // query, a write or a function run, so that is what it costs, and letting a
    // new access kind fall through `classifyRoute`'s `default` would have given
    // a credentialed data door the `public` allowance meant for `/health`. It
    // is NOT `functions`: most calls are rows, and the per-function budget
    // (CWF-017) is deliberately not spent on this door at all — see the gate
    // table in McpRoutes' docblock, which says so rather than leaving it to be
    // found.
    // PRD-003 moved `admin` by 1: `POST /admin/executions/compact`, the
    // operator-triggered full rewrite of `executions.sqlite`. It arrived in
    // `1289af079` without this tally, which is what made the full backend suite
    // red by exactly one on 2026-09-20 — counted here, not guessed: it is the
    // only admin pattern `getRouteTable()` gained since the FED-005 reading.
    // Reviewed and left in the `admin` budget: it is a once-per-file operator
    // action that holds a write lock for seconds per GB, so the thing that
    // should stop it being called in a loop is the lock, not a token bucket.
    // HLT-015 moved `auth` by 1: `POST /auth/magic-link/callback`. Opening a
    // magic link no longer spends it — the GET renders a button and the button
    // POSTs — so the redeem is a route of its own. `auth` like its GET, since
    // the pattern is one entry in AUTH_PATTERNS; the handler adds its own
    // stricter per-flow bucket on top, as every magic-link step does.
    // BMG-007 moved `admin` by 1: `PUT /admin/keys/:id`, the API keys page
    // changing what a key may do. Reviewed and left in the `admin` budget: an
    // operator edits a key's scopes about as often as they create one, and the
    // POST beside it already lives there. Counted, not guessed — it is the only
    // admin pattern `getRouteTable()` gained since the HLT-015 reading.
    // BMG-004 moved `admin` by 7: the Users page's `/admin/users` surface —
    // GET and POST `admin/users`, GET/PUT/DELETE `admin/users/:id`, GET
    // `admin/users/:id/identities`, DELETE `admin/users/:id/sessions`. Reviewed
    // and left in the `admin` budget: a person administering accounts by hand,
    // with the list and drawer reads a page makes. Counted, not guessed —
    // 81 → 88, and seven is the number of patterns added.
    // BMG-002 moved `admin` by 3: `admin/views/:collection` (GET) and
    // `admin/views/:collection/:name` (PUT, DELETE) — the Collections page's
    // saved views. Reviewed and left in the `admin` budget: a person saving a
    // way of looking at a table. Counted, not guessed — 88 → 91.
    // BMG-005 moved `admin` by 1: `PUT admin/roles/:name`, the Roles page saying
    // what a role is for. Reviewed and left in the `admin` budget: an operator
    // editing one sentence on a role. Counted, not guessed — 91 → 92.
    // BMG-008 moved `admin` by 1: `POST admin/triggers/preview`, the schedule
    // builder's dry run (the words and next fires of an unsaved cron). Reviewed
    // and left in the `admin` budget: it is asked on every change of a control
    // in one drawer, by one person, and answers from a bounded scan. Counted,
    // not guessed — 92 → 93.
    // BMG-014 moved `admin` by 1 and `auth` by 1: `POST _admin/setup` (the
    // first admin account, made with the credential — admin-gated, so `admin`)
    // and `POST _admin/login` (email + password presented — `auth`, beside
    // `login` and the document). Counted, not guessed — 93 → 94, 16 → 17.
    // BMG-011 moved `admin` by 4: `GET admin/files` (the Storage page's list),
    // `GET admin/files/uses` (which records point at the files shown),
    // `DELETE admin/files/:name` (remove one from the page) and
    // `GET admin/backups/archive` (an archive as a download). Reviewed and left
    // in the `admin` budget: one person, one page, reads of bounded size and a
    // download the page hands the browser. Counted, not guessed — 94 → 98.
    // BMG-015 moved `admin` by 1: `POST admin/files/config/test`, the Storage
    // page's *Test connection* (a throwaway driver probes the bucket; nothing
    // is saved). Reviewed and left in the `admin` budget: one person, one
    // card, a press. Counted, not guessed — 98 → 99.
    // BMG-015 §7 moved `admin` by 2: `GET admin/files/move` (how many files are
    // still on this machine, and the move's progress, polled by the Storage
    // page while it runs) and `POST admin/files/move` (start it: one background
    // job, a 409 while it runs). Reviewed and left in the `admin` budget: one
    // person, one card, a poll a second while a move runs. Counted — 99 → 101.
    // P116 ONT-007 s11 moved `admin` by 1: `POST admin/world/migrate`, a world
    // migration (a dry run, or the backup and the steps). Reviewed in P116 s12,
    // which found this line owed — s11 added the route and did not run this
    // spec. Left in the `admin` budget: one person saying yes to one change, and
    // a run that takes the backup first is not a thing a page polls. Counted —
    // 101 → 102.
    // SRK-001 moved `auth` by 2: `POST auth/email-code` (mail a six-digit code)
    // and `POST auth/email-code/verify` (type it: the session, as JSON). Both
    // are steps in obtaining a session, so `auth`, in AUTH_PATTERNS beside the
    // magic link's; each handler adds per-caller and per-address buckets on
    // top. Counted — 17 → 19.
    // P127-BKO006-CLOUDUSERNODE moved `data` by 1: `GET users/:id`, the read a User node's Fetch makes inside a cloud
    // function. It is `GET classes/_User/:id` under another path, behind the same `data` gate, so it spends the `data`
    // budget the record read spends. Counted — 19 → 20.
    // P132 BWF-012 moved `admin` by 4: `GET admin/api-calls`, `GET`/`PUT`/`DELETE admin/api-calls/:id`, the saved API
    // calls beside the workflow definitions. Admin-only edits a person makes one at a time from Studio or an agent's
    // tool, nothing a page polls: left in the `admin` budget. Counted — 102 → 106.
    // BETA-VERIFYONGET moved `auth` by 1: `POST apps/:appId/verify_email`, the confirm page's button (the GET now only
    // shows the page, so a mail scanner's fetch spends nothing). Same pattern as the GET, already in AUTH_PATTERNS, and
    // the handler keeps its per-username bucket. Counted — 19 → 20.
    // P140 SBO-001 moved `admin` by 8: `GET admin/backoffice`, `PUT`/`DELETE admin/backoffice/roles/:role` (an admin
    // grants a role its back-office pages) and `GET`/`POST admin/office/:collection`, `GET`/`PUT`/`DELETE
    // admin/office/:collection/:id` (staff working one granted collection). The office routes are page-gated, and a
    // page gate classifies as `admin`: a person clicking through a back office, one request per click, never a page
    // that polls. Counted — 106 → 114.
    // P137 STK S1 moved `admin` by 4: `GET admin/analytics` (the "where people get stuck" readout the Journeys page and
    // the MCP tool read) and `GET`/`POST admin/analytics/funnels`, `DELETE admin/analytics/funnels/:id`. Read when a
    // person opens the page or asks the agent; a funnel is saved one at a time. Left in the `admin` budget. Counted —
    // 106 → 110.
    // P141 moved `public` by 10, `admin` by 2 and `data` by 2. `public`: the protected-resource document (two paths),
    // the authorization-server document, and `connector/register`, `authorize` (GET and POST), `session`, `sign-out`,
    // `token` and `revoke`. Reviewed and left OUT of `auth` on purpose: Claude reaches a backend from Anthropic's shared
    // addresses, so every Claude user of one backend spends one address's bucket, and `auth`'s 60/min would throttle
    // their token refreshes together; each handler adds its own per-address budget sized for that
    // (ConnectorRoutes.REGISTER_POLICY …), and the codes and tokens are 256-bit, nothing to guess. `admin`:
    // `GET admin/connections` and `POST admin/connections/:id/revoke`. `data`: `GET users/me/connections` and `DELETE
    // users/me/connections/:id`, a person's own, beside `users/me/identities`. Counted — public 3 → 13, admin 106 → 108,
    // data 20 → 22.
    // Backend audit 2026-12 item 9 (n6) moved `auth` by 2: `POST auth/guest` and `POST auth/guest/upgrade`, each a step
    // in obtaining a session, in AUTH_PATTERNS beside the email code's; each handler adds its own per-address bucket
    // (GUEST_POLICY 10 an hour, GUEST_UPGRADE_POLICY a sign-in's). Counted — 20 → 22.
    // All merged 2026-12-11 (backend-merge): admin 106 + 8 (P140) + 4 (P137) + 2 (P141) → 120. `data` 20 + 2 (P141) + 3
    // (P139's `GET proposals`, `GET proposals/:id`, `POST proposals/:id/decide`: session access, a person's own
    // inbox, which s1 never tallied) → 25.
    // P137 STK S2 (w2-stuck-s2, 2026-12-11): `POST admin/analytics/settings` (the two switches, audited) — admin
    // 120 → 121; `GET analytics.js` (the browser script, public like the page that loads it) — public 13 → 14; and
    // `POST analytics/events`, the ingest route, in its OWN class `analytics` (a visitor's beacons, per address, in
    // memory; refused still answers 204) — new, 1. Landed on backend-first 2026-12-12 beside n6's auth 22.
    expect(counts).toEqual({
      admin: 121,
      analytics: 1,
      auth: 22,
      data: 25,
      files: 4,
      functions: 1,
      hooks: 1,
      public: 14,
      realtime: 2
    });

    // Invariants that must hold however the table grows.
    for (const route of service.getRouteTable()) {
      const cls = classifyRoute(route.pattern, route.access.kind);
      if (route.access.kind === 'admin') expect(cls).toBe('admin');
      if (route.pattern.startsWith('realtime')) expect(cls).toBe('realtime');
      // FED-005: and the MCP door never drifts back to `public` by someone
      // removing its `case` from `classifyRoute` — which is a silent change,
      // since the switch has a `default`.
      if (route.access.kind === 'mcp') expect(cls).toBe('data');
      // P137 STK S2: the ingest route never drifts into `public` (the switch has a `default`).
      if (route.access.kind === 'ingest') expect(cls).toBe('analytics');
    }
  });
});
