# BOS-001 — The client: `@nodegx/client`

**Phase:** [138](README.md) · **Kind:** product · **Depends on:** R2, R4 (the first slice was built on the
recommendations) · **State:** 🔨 nearly done (session 3, §8): a package with its lockfile entry and every call in §2, `realtime` included,
graded in Node, in a browser and against the Worker on workerd; AC1–AC7 met but AC1's key arm in a browser; not published (Richard's).

## 1. What is missing

A plain-code app, game, site or script reaches a NodeGX backend through its HTTP API, and every project that did so
wrote its own wrapper (README §3 row 6; the audit's appendix A). Each rebuilt the same things: which header carries
which token, the query tunnel (`_method: 'GET'`), `objectId` → `id`, paging with `limit` and `skip`, a 429 retry, error
209 meaning "signed out", the upsert header (one of them did the upsert by hand, as a GET then a PUT or a POST), and a
`User-Agent` for Cloudflare. The React export writes a good client into every exported app
(`packages/nodegx-export/src/emit/emitApp.ts:1809-2167`), and nobody outside an export can import it.

## 2. Scope

One package, `packages/nodegx-client`, published as `@nodegx/client`, licence MIT, no dependencies, ES module plus a
CommonJS build, types included. It runs in a browser, in Node 18+ and in a Cloudflare Worker (`fetch` only).

| part | calls | wire |
|---|---|---|
| `createClient({ url, key?, session?, storageKey?, retries?, headers?, fetch? })` | | |
| `auth` | `user`, `signUp`, `logIn`, `logOut`, `me`, `requestMagicLink`, `onChange`; then `requestEmailCode` / `verifyEmailCode`, `signInWith(provider)` (OAuth start, then `oauth/exchange` on return), `updateMe` | `/users`, `/login`, `/logout`, `/users/me`, `/auth/magic-link`, `/auth/email-code*`, `/oauth/*` |
| `records(name)` | `find`, `first`, `get`, `create`, `update`, `remove`, `upsert(field, row)`, `all(query, pageSize)`; then `count(where)`, relations | `/classes/:c[/:id]`, `X-NodeGX-Upsert`, `X-NodeGX-If` (a guarded update) |
| `functions.call(name, params)` | | `/functions/:name`, and BOS-002's callable workflows on the same route |
| `files` | `upload(name, blob, { private? })`, `url(name)` (a signed link) | `/files/:name`, `/files/:name/sign` |
| `realtime` | `subscribe(collection, { where, load }, onEvent)`, `record(collection, id, onEvent)`, `close()` (§8; on Cloudflare too, measured on workerd) | `/realtime`, `/realtime/subscriptions` |
| `proposals` | `list({ status, limit, skip })`, `all()`, `get(id)`, `approve(id)`, `edit(id, values)`, `reject(id)` (2026-12-12, OVN1212-PROPOSEPAGELESS; `dev-docs/reviews/w3-client-proposals-2026-12-12.md`) | `/proposals`, `/proposals/:id`, `/proposals/:id/decide` |
| errors | one class, `NodegxError`: `status`, `code`, `signedOut`, `overPlanLimit` | 209 clears the session; Cloudflare's 1102 / 1027 said in words |

**Never in it:** the admin credential (no option takes one), any rule or permission check, an admin route. An
operator's script that needs `/admin/*` keeps calling it directly; a later `@nodegx/client/admin` is its own ruling.

## 3. Acceptance criteria

1. **Each runtime:** the same spec passes in Node, in a browser page (headless Chrome, a cross-origin page against a
   backend on another port) and in a Worker on workerd (`deploy cloudflare --local`), against a real backend.
2. **The hand-written clients' operations, one call each**, graded on a real locked backend: `hub.py`'s `rows`,
   `function`, `upsert`, `create`, `update`; `lib.mjs`'s session and key calls; Hearth's `query`, `create`, `update`
   and its "signed out" on 209; `reminders.js`'s upsert. A table in this file maps each to its call.
3. **The rules stay in the backend:** a signed-out visitor, another player and a key scoped to one function are each
   refused what the policy refuses, with a `NodegxError` in the backend's words.
4. **Preflight:** every header the client can send passes a cross-origin preflight on the backend (the fourth-time
   defect: EXP-011 §45, P121-TWO001, FED-002 each found a header missing from the allow-list).
5. **One copy:** a spec sends the same call through `@nodegx/client` and through the export's generated client and
   asserts the same request (method, path, headers, body), until the export imports the package (README §6).
6. **The tarball is MIT and alone:** `npm pack` holds `dist/`, `README.md`, `LICENSE` (MIT) and `package.json` with no
   dependency; the licence-reach script (BOS-004) finds no GPL-labelled input in the build.
7. **The skill:** a section in `nodegx-your-own-backend-editor`'s sibling, a new skill `nodegx-plain-code-beside`, says
   when to use the client (plain code beside a NodeGX backend), with the three BOS-005 shapes as examples.

## 4. Gates

- `cd packages/nodegx-backend && nice -n 19 npx jest --runInBand tests/bos-001-client.test.ts` (Node, against the
  service), then the package's own spec once it is a package.
- The browser arm drives Chrome: run it outside the shell sandbox (memory: the sandbox hangs Chrome).
- The Worker arm: `node packages/nodegx-backend/cloudflare/deploy.mjs <fixture> --local`, then the spec against it.
- `node packages/noodl-mcp/check-pack-paths.mjs` on the packed tarball.
- `node scripts/bugs.js check` for any bug filed.

## 5. Making it a package (not done in session 1, and why)

A new folder under `packages/` with a `package.json` is a new npm workspace (`package.json` `workspaces:
["packages/*", …]`). The lockfile then needs its entry, and `npm install` in a worktree writes into the primary
checkout's modules through the worktree's symlinks (`scripts/devtools/make-worktree.sh`, trap 3). So session 1 left
`packages/nodegx-client/` without a `package.json` and graded the source from `nodegx-backend`'s jest. The next
session, in the primary checkout: add `package.json` (`@nodegx/client`, MIT, `type: module`, `exports`, a build with
the repo's esbuild), run `npm install` once to write the lockfile entry, add the package to `test:packages`, and move
the spec beside it (it still boots `BackendService`, as a dev-dependency by path).

## 6. Session 1: the first slice

Built 2026-12-04 from the export's generated client, with the hand-written clients' operations as the cases:

| file | what |
|---|---|
| `packages/nodegx-client/src/index.ts` | `createClient`, `auth` (`user`, `signUp`, `logIn`, `logOut`, `me`, `requestMagicLink`, `onChange`), `records` (`find`, `first`, `get`, `create`, `update`, `remove`, `upsert`, `all`), `functions.call`, `request` (the escape hatch), `NodegxError`, `memorySession`, `localSession` |
| `packages/nodegx-client/README.md`, `LICENSE` | the four-line start, and MIT |
| `packages/nodegx-backend/tests/bos-001-client.test.ts` | the grade: a locked backend (enforcement on), a `Score` leaderboard with a unique `player` index, a function and a key scoped to it; 9 tests against it and 4 on a stub (429, retries, Cloudflare's plan limit, an address that cannot be reached) |

Not in the slice: files, realtime, email code, OAuth, `count`, the browser and Worker arms (AC1), the export
comparison (AC5), the package (§5), the skill (AC7). The run is recorded in the audit's §9: 13/13 in 2.2 s; red on
two client mutants (no session header: 7 red; 429 not retried: 1 red). What the run taught the spec: a public board is
`update: "creator"` with `creatorOwns: false` (the defaults' `creatorOwns: true` hides other players' rows), and the
policy file needs its `files` block or the backend refuses to start. Both belong in the skill (AC7).

## 7. Session 2 (2026-12-11, worktree `s2-backend-alone`)

**The package.** `packages/nodegx-client/package.json`: `@nodegx/client` 0.1.0, MIT, `type: module`, ESM
`dist/index.js` + CJS `dist/index.cjs` + `dist/index.d.ts` (`build.mjs`: the repo's esbuild, then `tsc` for the types),
no dependencies, `files: [dist, README.md, LICENSE]`; `prepack` builds and runs `noodl-mcp/check-pack-paths.mjs`. Its
own `npm test` (`node --test`): `wire.test.mjs` (11: every request pinned), `pack.test.mjs` (3: the tarball holds
exactly five files, MIT, no dependency, the build's only input is `src/index.ts`), `one-copy.test.mjs` (AC5: 15 calls
through the client and through the export's golden generated client send the same request; the one allowed difference
is `Content-Type` on a bodiless request). Root `test:packages` runs it.

**The lockfile without `npm install`.** Two entries added to `package-lock.json` by hand, in npm's own shape for a
workspace with no dependencies (`node_modules/@nodegx/client` `{resolved, link}` and `packages/nodegx-client` `{name,
version, license, engines}`), after checking that a Python JSON round trip of the file is byte-identical, so the edit
is +12 lines and nothing else. `node scripts/check-lockfile-workspaces.js` passes (29 workspaces). The worktree's
`node_modules/@nodegx/client` is a symlink to the package (gitignored). A real `npm install` on the merged branch
should leave the two entries as they are; if it rewrites them, take its version.

**The calls added:** `auth.requestEmailCode` / `verifyEmailCode`, `signInWith(provider)` (the backend's
`/oauth/<p>/start` address; in a browser it goes there), `completeSignIn()` (reads `nodegx_auth` /
`nodegx_auth_error` on the page a magic link or a provider returns to, exchanges the code, strips it from the
address), `updateMe`; `records.update(id, fields, { ifMatch })` (`X-NodeGX-If`, a 409 when the row moved), `count`,
`relate` / `unrelate`; `files.upload` (raw body, `private`, `readers`), `files.url` (a signed address), `files.remove`;
`appId` (sends `X-Parse-Application-Id`). **Not done: `realtime`** (the backend has `/realtime`, Cloudflare does not:
README §6); it is the one row of §2 left.

**AC1, three runtimes, all against a locked backend:**

| arm | how | result |
|---|---|---|
| Node | `nodegx-backend/tests/bos-001-client.test.ts` against `BackendService` | 19/19 |
| Worker | `worker-arm.mjs` against `fixtures/tide-table` on workerd (`deploy cloudflare --local`) | 12/12 |
| browser | `browser-arm.html` from `127.0.0.1:8818` against the workerd backend on `:8817`, in the desktop app's browser | 12/12 |

The browser run is also AC4: every header the client sends went through a real preflight (`X-NodeGX-If`,
`X-NodeGX-Upsert`, `X-NodeGX-File-Private`, `X-NodeGX-File-Readers`, `X-Parse-Application-Id`, the session header).
**Not run in a browser: a key** (`Authorization: Bearer`), which needs a key minted for the page. What the run taught,
now in the README and the skill: two clients for one backend in one page share the stored session (give the second
`memorySession()`); `upload` returns the stored name, with a prefix the backend adds, and that is the name `url` and
`remove` take; `readers` takes roles (`role:<name>`), never a person's id.

**AC2** (the hand-written clients, one call each), graded in the Node spec's table test:

| client | operation | the call |
|---|---|---|
| money-printer `hub.py` | `rows` | `records(c).find({ where, order, limit })` with a key (`classes:*`) |
| | `function` | `functions.call(name, params)` with a key (`functions:<name>`, `actsAsUserId`) |
| | `upsert` | `records(c).upsert(field, row)` |
| | `create`, `update` | `records(c).create(row)`, `records(c).update(id, fields)` |
| | its `User-Agent` | `createClient({ headers })` |
| money-printer `lib.mjs` | session and key calls | `auth.logIn` + the call; `createClient({ key })` |
| Hearth `todo.ts` | `query`, `create`, `update` | `find`, `create`, `update` |
| | "signed out" on 209 | `NodegxError.signedOut`, the stored session cleared |
| `reminders.js` | upsert on `Device.endpoint` | `records('Device').upsert('endpoint', row)` |
| vh-learning-hub `admin-client.mjs` | count, every page | `count(where)`, `all(query, pageSize)` |

**AC3, AC5, AC6** in the specs above. **AC7:** `create-nodegx/profiles/core/skills/nodegx-plain-code-beside/SKILL.md`,
named in the agent note; `create-nodegx`'s `node --test` 43/43 (two lists gained the skill). The licence-reach half of
AC6 is BOS-004's script; the pack test's "one input" is the measurement it would make here.

**Gates:** `npm test` in `packages/nodegx-client` 15/15; `nodegx-backend` `bos-001-client.test.ts` 19/19 (its
`jest.setTimeout` raised to 120 s: under a load average near 100 the 30 s `beforeAll` timed out); mutants: a login
without `_method` turned `one-copy` red.


## 8. Session 3: live updates (2026-12-11, worktree `w2-client-realtime`)

### 8.1 Measured before building

| # | fact | where |
|---|---|---|
| 1 | The backend's realtime is **Server-Sent Events**, not a WebSocket: `GET /realtime` (`Accept: text/event-stream`) opens a stream whose first frame is `connected {clientId}`; `POST /realtime/subscriptions {clientId, subscriptions:[{collection, filter?}]}` **replaces** that stream's set and answers `{accepted, rejected}`; frames are `change {action, collection, record}` and `resync {reason}`; a `: heartbeat` comment every 25 s | `src/realtime/RealtimeHub.ts`, `HttpServer.realtimeStream` / `realtimeSubscribe` |
| 2 | The rules: a subscription is gated on the collection's `find` rule, each frame on the row's read ACL (`canReadRecord`), a path or `creator` rule by the subscriber's own narrowed query (`confirm`), hidden details stripped, a filter naming one refused | `RealtimeHub.setSubscriptions` / `onChange` |
| 3 | The stream takes the token from a **header** (a header always wins over `?token=`), so a `fetch` reader sends the session as every other call does, and the token never sits in a URL | `HttpServer.resolveSSEPrincipal` |
| 4 | **The Worker streams it.** The Durable Object runs the same `BackendService` through `httpServerHandler`; on workerd `--local` (`fixtures/tide-table`, port 8841) a `fetch` reader got `connected` 6 ms after the request and a `change` frame 72 ms after a create. P115's "realtime on Cloudflare: not measured" is now measured on workerd; a live Worker is still unmeasured | probe in this session's scratchpad |
| 5 | The preflight already allows `X-Parse-Session-Token` and `Last-Event-ID` on `/realtime` | `OPTIONS /realtime` on workerd |
| 6 | A change frame's `record` is **as stored**: a Pointer is a bare id (`owner: "3eeb…"`), a Date column an ISO string, `ACL: null` rides along. A query answers the **wire** shape: `{__type:'Pointer',…}`, `{__type:'Date', iso}`. Plain code that keeps rows from `find` and from frames in one list would hold two shapes of one record | probe: the same row from the frame, `get`, and the raw wire |
| 7 | **No `leave`, no `enter`.** The hub sends a frame only when the record *after* the write matches the filter, so a row that stops matching is never said; an update to a row that starts matching arrives as `update` | `RealtimeHub.onChange` (`matchesFilter(sub.filter, event.record)`) |
| 8 | A frame does not say which subscription it is for, and a connection gets at most one frame per change. The export therefore gives every **filtered** subscription its own stream and shares one only among unfiltered ones (D46) | `realtimeLib.ts`, `SseConnectionPool` |
| 9 | The export's `subscribeRecord` (`emitApp.ts:1721`) is **not** a network subscription: it is the generated client's in-memory copy of a record, told about the app's own writes. The export's network realtime is `src/lib/realtime.ts` (`realtimeLib.ts`), the Subscribe To Changes hook, on `EventSource` with `?token=` | `emitApp.ts`, `realtimeLib.ts` |
| 10 | Realtime cannot be switched off on a Node backend (the hub is always built). "Off" in practice is a backend with no `/realtime` (404), an answer that is not a stream (a proxy that drops `Accept`, or the route's JSON description), or a stream that never says hello (a platform that buffers it). The connection cap is a 503 with `Retry-After` | `service.ts`, `HttpServer.realtimeStream` |

### 8.2 Design

**Transport: SSE read with `fetch`.** Not a WebSocket (the backend has none) and not `EventSource` (Node and Workers have none,
and it cannot send a header). `fetch` with a body reader exists in every runtime the client already supports: browsers,
Node 18+, Workers. So **Node 20 needs nothing**; nor does Node 18. The session goes in `X-Parse-Session-Token`, a key in
`Authorization`, exactly as for every other call.

**The call.**

```ts
const live = ngx.realtime.subscribe('Score', { where: { level: 3 } }, (e) => {
  // e.type: 'create' | 'update' | 'delete' | 'enter' | 'leave' | 'resync' | 'error'; e.record for the first five
});
const rows = await live.ready;   // the rows that match now; rejects with a NodegxError when refused or realtime is off
live.rows;                       // kept current by the events
live.close();
ngx.realtime.record('Score', id, onEvent);  // one record: a subscription with where { objectId: id }
```

- **The rows and `enter`.** By default (`load: true`) a subscription subscribes first, then reads the matching rows
  (`records(c).all({ where })`), holding frames that arrive meanwhile and applying them after. It then holds the set: an
  `update` for a row it does not hold is `enter`; a `create` for a row it already holds is not said twice. With
  `load: false` (a script that only reacts to what happens next) nothing is read and nothing is held: `enter` cannot be
  known, so such updates stay `update`.
- **`leave` (backend, opt-in).** A subscription may ask `leave: true`. The hub then also sends `action: 'leave'` for an
  update whose row no longer matches the filter **and that the subscriber may still read** (the row ACL, a narrowed
  subscriber's own query): nothing a query would hide. A row the subscriber can no longer read sends nothing, as
  before (that would tell them a row they cannot see just changed): it drops out at the next resync. The client
  passes `leave` on only for a row it holds (with `load`).
- **The shape (backend, opt-in).** A subscription may ask `wire: true`; the hub then sends the record in the shape a
  query answers (Pointer and Date envelopes, booleans, a `_User`'s protected fields out), through one sync method on
  the facade that `toWire` shares, so the two cannot drift. The client's `fromWire` then makes an event's record equal
  to the same row from `find`. Both flags are echoed in `accepted` only when the backend honours them; an older
  backend ignores them (the client then still works, with stored shapes and no `leave`). Without the flags every
  frame is byte-identical to today's, so the export's client is untouched.
- **Streams.** One stream holds at most one filter per collection (a frame names its collection, so routing is then
  unambiguous); a second filter on the same collection opens a second stream. This is the export's D46 generalised:
  unfiltered subscriptions on many collections still share one stream. Every change of membership re-POSTs that
  stream's whole set, one POST in flight at a time; the last subscription to close aborts the stream.
- **Reconnect.** A stream that ends or errors (not closed by us) reopens after 1 s, 2 s, 4 s … 30 s (the export's
  measured backoff), re-POSTs its set and resyncs every subscription on it: with `load`, the client re-reads and says
  the difference (`enter`, `leave`, `update`), so the caller's view is whole again without doing anything; without
  `load` it emits `resync` and the caller re-queries. A `resync` frame from the backend (overflow, shutdown) is
  handled the same way. A 404 for the stream's `clientId` reconnects.
- **The session.** A stream's principal is fixed when it opens. When the client signs in, out, or the backend ends the
  session (209), every stream reopens with the new token and resyncs, so rows the new person may not read `leave` and
  rows they may read `enter`. A subscription the new person may not hold at all ends with an `error` event.
- **Errors.** `ready` rejects with a `NodegxError` (and the subscription closes) when: the backend has no realtime (404,
  an answer that is not `text/event-stream`, no `connected` within 15 s), the subscription is refused (the backend's
  reason, status 403), the person is signed out (209), or the first attempt cannot reach the backend. After `ready`,
  drops are retried silently; a refusal on re-subscribing is an `error` event and the subscription closes. A 503 (the
  connection cap) is retried as the backend's `Retry-After` says.
- **Not in it:** `Last-Event-ID` (the hub has no replay; the client resyncs itself), a status callback ("reconnecting")
  and an ordered `rows` (plain code sorts). The Worker's realtime runs while the object is awake; a stream keeps it
  awake, which is duration on the Cloudflare bill: said in the README.

### 8.3 Grades planned

Node (`nodegx-backend/tests/bos-001-realtime.test.ts`, a locked backend), workerd (`realtime-arm.mjs` against
`fixtures/tide-table` on `--local`) and a browser page on another origin (`browser-realtime-arm.html`):
every event type; a row the person may not read never arrives (another player's private row, a hidden detail); a
reconnect after the server drops the socket re-subscribes and resyncs; a session change reopens; refusal and "realtime
off" are clean errors; the same writes give the same events (action, id, values after shape) as a subscription made
the way the export's `realtime.ts` makes it. Mutants that turn each red.

### 8.4 Built and graded (branch `w2-client-realtime`)

**The client** (`src/index.ts`): `realtime.subscribe` / `record` / `close`, `LiveEvent`, `LiveOptions`, `Subscription`,
as designed in §8.2. `request` now shares `headersFor` and `failure` with the stream; a call that cannot reach the
backend says why (`fetch failed (ECONNRESET)`: Node hides the reason in `cause`).

**The backend** (small, opt-in, no frame changes for a client that does not ask): `RealtimeHub` keeps `leave` and
`wire` on a subscription, echoes them in `accepted` only when honoured, and sends `action: 'leave'` for an update the
subscriber may still read whose row no longer matches (through the same gates as an update: `deliver`);
`AdapterFacade.wireShape` gives a frame's record the query's shape through `wireValue`, which `toWire` now uses too;
`HttpServer.realtimeSubscribe` passes the two flags; `service.ts` hands the hub `serialize`. Merge points:
`RealtimeHub.ts` (`onChange` split into `onChange` + `deliver`), `AdapterFacade.ts`, one block in `realtimeSubscribe`,
three lines in `service.ts`.

| arm | how | result |
|---|---|---|
| Node | `nodegx-backend/tests/bos-001-realtime.test.ts`, a locked backend: every event, the shape `find` answers, one record, the rules (another person's private row, a hidden detail, a `leave` never said of a row the subscriber cannot read, a visitor refused), a dropped stream made whole, a re-read that meets a reset socket, a change of session, `load: false`, no realtime (404, not a stream), the export's way | 10/10 |
| Worker | `realtime-arm.mjs` against `fixtures/tide-table` on workerd `--local` (port 8841), **a real workerd restart** in the drop check | 6/6 |
| browser | `browser-realtime-arm.html` from `127.0.0.1:8863` against workerd on `:8841`, in the desktop app's browser; workerd restarted while the page held a subscription | 9/9 |
| mutants | `realtime-mutants.mjs`: 8 client, 3 hub, 1 facade | 12/12 killed |
| beside | the client's `npm test` 15/15; `bos-001-client.test.ts` 19/19; `create-nodegx` 43/43; the 38 backend suites that touch realtime, the facade or `include`: 456/457, the one red being P138-NGINXFAMILIES (not this stream's) | |

**Size** (`dist/index.js`, the ES module): 12,370 → 21,494 bytes, gzip 3,823 → 6,294 (+2,471). Minified: 7,168 →
11,871, gzip 3,130 → 5,000 (+1,870). No dependency added.

**What the runs taught:**

- **Realtime works on the Worker today.** SSE through the Durable Object's `httpServerHandler` delivers live, and a
  workerd restart is survived. A live Cloudflare deploy is still unmeasured: how long its edge keeps an open stream
  is not known here.
- **The same events as the export's client**, frame for frame (action, id, values once the shapes are read), when the
  export's subscription is a visitor's. A signed-in person's is refused 401: the export's `realtime.ts` sends the
  session as a Bearer, which the runtime stopped doing in P121 (filed: **P138-EXPORTLIVEANON**).
- **After a server restart** Node's first request on a pooled socket can fail `ECONNRESET`. The subscription now treats
  a re-read that cannot reach the backend as a drop and tries again; an ordinary call still throws (a write may have
  landed), so a script that runs across a restart retries its own reads.
- **`_User` cannot be subscribed to** ("a system collection … only with the admin credential"): no account detail
  can leave through a frame. Measured, not assumed.
- **Not covered:** a row the subscriber loses the right to read (its ACL changes) sends nothing and stays in `rows`
  until the next resync; saying so would tell them a row they cannot see changed. The hello timeout (15 s) is not
  graded (it would cost 15 s a run). A key (`Authorization: Bearer ngxk_…`) on the stream is graded only in Node's
  earlier arms, not here.
