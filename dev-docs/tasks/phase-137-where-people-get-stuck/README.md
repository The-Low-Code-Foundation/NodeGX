# Phase 137: Where people get stuck

> **Ruled 2026-12-13** ([RULINGS.md](../../rulings/RULINGS.md), #18 and #34): R11–R17, R19–R27 and R29 stay as built (R17 and R22 are small follow-ups), and R28 is "drop the address from the log line of the two analytics routes" (a task). Nothing owed remains.

**Scoped:** 2026-12-09, at HEAD `b169a5ff3` on `cline-dev`, from Richard's ruling of the same day (the five points
are in [BRIEF.md](BRIEF.md)). **State:** 📋 SCOPED, **§8 ruled 2026-12-09 (all ten as recommended)**, on `BOARD.md`
under lane 9: S1 only, after the D9 backend audit's first findings (R9). **Prefix:** `STK`. **Read first:** [BRIEF.md](BRIEF.md), then §0 for the words and §2 for what the code already
has. Every file:line was read on 2026-12-09. Re-measure before building on any of them.

**What it is:** a small analytics module that answers one question, *"where do people get stuck in my app?"* It is
built into the NodeGX backend, takes its signals from the backend itself and from a small browser script, and shows
the answer on a Journeys page in the backend's admin and through one MCP tool.

**What it is not:** an analytics product. It has no session replay, no profiles, no following people across devices
and no advertising attribution. It does not say WHO got stuck unless that person said yes.

**How this sits with D9** (ruled 2026-12-04, *audit the backend first*): this phase adds to the backend, so it comes
after the audit's first findings, not before (ruling R9).

---

## 0. The words, explained once

| word | what it means here |
|---|---|
| **event** | one thing that happened, recorded as one small entry, for example "page Checkout shown" or "function placeOrder refused". |
| **visit** | one browser tab's time in the app, from opening to closing. It is identified by a random number kept in `sessionStorage`, which the browser deletes when the tab closes. It is never a cookie, and it is never the same number on another day or another device. |
| **funnel** | the pages (or steps) someone should go through in order to finish something, such as *Basket → Delivery → Payment → Thank you*. The funnel counts how many visits reached each step. |
| **drop-off** | the visits that reached one step of a funnel and never reached the next. If 200 reach Delivery and 120 reach Payment, the drop-off at Delivery is 80, or 40%. Where the drop-off is largest is "where people get stuck". |
| **refusal** | the backend saying no and saying why, such as `refuse('A phone number the sellers can call.')` in a cloud function. Templates already write readable reasons (§2, row 6). |
| **repeat-failed submit** | the same visit sending the same thing (a form, a cloud function call) and being refused two or more times. It means someone is trying and not understanding why it fails. |
| **rage click** | three or more clicks on the same thing within about one second. It usually means the button looks like it should work and doesn't, or works too slowly to show it did. |
| **JS error** | the page's JavaScript breaking in the visitor's browser. The visitor sees nothing happen. |
| **aggregate** | a count across many visits, such as "61 visits paid". The readout shows only aggregates, never one visit's own trail (except in the consent mode, §3.6). |
| **small-group guard** | any count below a threshold (proposed: 5) is shown as "fewer than 5", not as a number, so a count can't point at one person. This is `_library/prefabs/min-count-disclosure-guard` (§3.5). |
| **retention** | here, **how long the data is kept** before it is deleted (proposed: raw events 30 days, daily totals 13 months). Analytics tools also use "retention" for "how many people come back". That meaning is not used in this phase. |
| **first-party** | the app's own backend collects the data, on the app's own address. No other company receives it. |
| **cookieless** | nothing is written as a cookie. Note that this does **not** by itself make the script consent-free in law: the EU rule covers any storage in the browser, `sessionStorage` included (§4). |
| **beacon** | `navigator.sendBeacon`, a browser call that sends a small batch of events when the page is hidden or closed, without slowing the visitor down. |
| **session replay** | recording the visitor's screen and mouse to watch later. **Out of scope** (BRIEF, ruling 3). |

---

## 1. Why

See [BRIEF.md](BRIEF.md). In short: Richard is asked on almost every project how to find where people get stuck, and
tools like PostHog are too heavy for a small app. NodeGX knows each app's pages, components and functions, and its
backend already sees refusals and errors whatever the front end, so most of this can be automatic.

---

## 2. What is already there (measured 2026-12-09)

Paths are under `packages/` unless they say otherwise.

| # | fact | consequence |
|---|---|---|
| 1 | **No analytics exists anywhere.** No ingest route, no events table, no `sendBeacon`, no PostHog, Plausible or Matomo in package source. The editor's Mixpanel tracker is a no-op `DummyTracker` (`noodl-editor/src/editor/src/utils/tracker/index.ts:5`). | Everything here is new. Nothing has to be migrated. |
| 2 | **One backend, two targets, one code base.** The Node service and the Cloudflare Worker both build the same `BackendService` (`nodegx-backend/src/service.ts`). The Worker passes in host pieces (`recordEngine`, `dataDirStore`, `scheduleWake`, …) at `nodegx-backend/cloudflare/worker.ts:172-187`, which are declared in `src/config.ts:144-197`. `@nodegx/backend` (`packages/nodegx-backend-npm`) has no source of its own: its `build.mjs:1-60` bundles the deploy command and the Worker. | A collector written once in `nodegx-backend/src/` runs on both targets. It never has to be written twice. |
| 3 | **Storage.** Node: app records in SQLite at `<dataDir>/data/local.db` (`src/persistence/createAdapter.ts:168-203`), or Postgres when `NODEGX_STORAGE_URL` is set. Run history in a separate `executions.sqlite` opened with `node:sqlite`'s `DatabaseSync` (`src/execution/ExecutionStore.ts:222-241`), pruned by age and count (`:84-175`). **Cloudflare:** one SQLite-backed Durable Object, `NodegxBackend`, a single instance `idFromName('app')` (`cloudflare/worker.ts:98`, `:221`). Records live in its SQL (`cloudflare/durableObjectSql.ts`; D1 was rejected because it is async, `:7-13`). `node:sqlite` is shimmed onto the same storage (`cloudflare/nodeSqlite.ts:1-69`). No D1, no KV. | The collector's tables can follow the `ExecutionStore` pattern: a separate store, pruned on its own, which runs on Cloudflare through the existing shim. **Watch out:** on Cloudflare every `DatabaseSync` table shares one namespace with the app's collections (`nodeSqlite.ts:10-11`: a collection called `executions` would collide). The collector's tables need names no app would use, such as `_nodegx_events`. |
| 4 | **What Cloudflare's Free plan allows** (`cloudflare/refusal.ts:4-12`): 100,000 requests a day, **100,000 rows written a day**, 5M rows read, 13,000 GB-s, 30 s CPU per call. The P115 notes (`dev-docs/tasks/phase-115-online-on-your-own-account/HST-016-SCHEDULES-ON-THE-OBJECTS-ALARM.md:20-21`, `HST-006-THE-CONTRACT-ON-D1.md:134-137`) add 5 GB stored and that going over a limit makes further operations fail, not cost money. | **The allowance is shared with the app.** If every event were written as its own row, about 2,000 visits a day would use up the app's whole write allowance. The design writes **one row per batch**, rolls batches up into daily totals, and stops at a cap (§3.1). |
| 5 | **Scheduling.** Node: one `CronScheduler` driven by `setTimeout`, with no cron library (`src/triggers/scheduler.ts:176`, `:313-327`). Its users are the triggers, the backups (`src/backup/BackupSubsystem.ts:5-29`, `__backup_schedule__`) and the file orphan sweep (`src/storage/FileSubsystem.ts:39-186`, `__file_orphan_sweep__`, which writes a `kind: 'maintenance'` run record). All are started at `service.ts:799-802`. **Cloudflare:** no Cron Triggers (none in `cloudflare/wranglerConfig.ts:69-136`). `src/triggers/scheduleClock.ts:1-44` merges every scheduler into one "earliest wake", and `cloudflare/worker.ts:113-129`'s `alarm()` runs `fireDueSchedules()` (`service.ts:1053`) and sets the next alarm. | The retention sweep is a fourth user of the same scheduler, exactly like the file sweep. It then runs on Cloudflare with nothing extra, and it shows in Runs as maintenance. |
| 6 | **Refusals are a convention, not an API.** `function refuse(why) { Outputs.reason = why; Outputs.refused(); }` is defined 45 times across 35 files in `templates/marketplace` and `templates/gram` (counted 2026-12-09). There are 721 `refuse(` calls across `templates/`. In `templates/marketplace/components/__cloud__/placeOrder`, `refused` and `reason` are wired to a `noodl.cloud.response` set to `failure` (`connections.json:38-50`, `nodes.json:82-87`). That Response answers **HTTP 400 `{"error": reason}`** (`noodl-viewer-cloud/src/nodes/cloud/response.ts:181-183`). The runner then records only `completeExecution(false, Error('HTTP 400'))` (`nodegx-backend/src/workflow/WorkflowRunner.ts:898-903`). | **Today a refusal can't be told apart from any other 400**, or from a thrown error wired to the same Response. The reason text exists, in the response body, but nothing keeps it. The fix is small and in one place: the failure Response marks its answer as a refusal, and the runner keeps the reason (§3.2). **Watch out:** some reasons contain record values, such as `parts[m].seller.name + ' has no WhatsApp number…'` in placeOrder. A seller's name can be a person's name (ruling R6). |
| 7 | **The backend already logs IP addresses.** `_Audit` has an `ip` column, written at `src/ops/audit.ts:150`, and the access log line carries `ip` (`src/server/HttpServer.ts:1782`). The rate limiter keys anonymous callers as `ip:<clientIp>`, held in memory only (`HttpServer.ts:196-210`; `src/ops/rate-limit.ts:61-158`). | The collector must **not** read refusals out of `_Audit`, and must not write anything from `trace.clientIp`. Rate limiting the ingest route by IP in memory is fine: nothing is stored. |
| 8 | **Routes, CORS, rate classes.** No framework: one table `buildRoutes()` (`HttpServer.ts:695-1549`), with access kinds at `:122-155`. CORS defaults to `origins: ['*']`, without credentials (`src/ops/model.ts:261`; applied in `src/ops/headers.ts:65-92`). The custom headers a browser may send are listed in `ALLOW_HEADERS` (`headers.ts:40-55`). Rate classes are in `classifyRoute` (`rate-limit.ts:169-204`). Cloudflare's front Worker sends route families to the object (`cloudflare/worker.ts:195-230`). | An ingest route is one more `RouteDef`, one more rate class and one more route family. `sendBeacon` with a `text/plain` body is a "simple" request, so it needs no preflight and no custom header. The visit header for function calls (§3.3) must be added to `ALLOW_HEADERS`. |
| 9 | **Where each server signal can be seen.** Function call: route `POST functions/*name` (`HttpServer.ts:803`), `runFunction` (`:2616-2657`), runner start and end with duration (`WorkflowRunner.ts:847-964`). Thrown error, 504 or 500: the runner's catch (`:906-962`). Sign-up: `UserRoutes.signup` (`src/server/users.ts:202-251`), **not audited when it succeeds**. Failed sign-in: `users.login` (`users.ts:154-191`); a wrong password and an unknown user both answer the same `404 code 101` (`:164-166`), which is **not audited**. A collection-rule refusal is audited as `access.denied` (`HttpServer.ts:1820-1845`). A row-level refusal is a 404 (`src/server/parse-wire.ts:638-695`). Field-privacy refusals are 403 (`src/persistence/fieldRules.ts:29-65`) and are not audited. | Each signal is one call to a recorder at a place the code already has. None needs front-end code. |
| 10 | **Router events in the runtime.** A Navigate completes in `_buildPage` (`noodl-viewer-react/src/nodes/navigation/router.tsx:996-1037`), which emits `Noodl.Events` `NoodlApp_Navigated` with `{routerName, path, title, component}` (`router-handler.ts:154-164`). **The first page load, browser Back/Forward and `navigateToPath` go through `resetAsync` (`router.tsx:540-691`), which does NOT emit it.** `_nameTabFromPage` (`:468`) runs on both paths (`:670`, `:1017`). The router's page list is `routerIndex` (`router-handler.ts:117-146`; built by `noodl-editor/src/editor/src/utils/exporter/router.ts:54`). | An adapter that only listens to `NoodlApp_Navigated` would miss the first page view and every Back. The adapter hooks the point both paths share. The page list gives each funnel its steps for free. |
| 11 | **Page Stack and popups emit no global event** (`noodl-viewer-react/src/nodes/navigation/navigation-stack.tsx`: `setPageOutputs({topPageName})` at `:683`, `:1059`, `:1203`, `:1268`; `NodeContext.showPopup`, `noodl-runtime/src/nodecontext.ts:1221ff`). | Two more hook points for the adapter, so that a "page" inside a stack and a popup each count as a step. |
| 12 | **Clicks and component names.** Every visual node's DOM handlers are built in `pointerProps()` (`noodl-viewer-react/src/pointerlisteners.ts:99-199`). Components get their full name (`/Pages/Home`) in `createComponentInstanceNode` (`noodl-runtime/src/nodecontext.ts:651-663`). The editor's signal tracing (`connectionSentSignal`, `nodecontext.ts:666-716`) returns early in a deployed app. | The adapter can't borrow the editor's tracing. It hooks `pointerProps()`, where it knows the node and its owner component: a **design-time name** rather than text on the screen. |
| 13 | **Errors in the runtime.** `context.errorBus` (`noodl-runtime/src/runtimeerror.ts:52-56`, set up at `nodecontext.ts:323-332`) carries node failures. The `On App Error` node subscribes to it (`noodl-runtime/src/nodes/std-library/onapperror.ts:43`). There is **no `window.onerror` or `unhandledrejection` handler** anywhere in the viewer, runtime or export. | The adapter subscribes to the bus the same way `On App Error` does. The browser script adds the two window handlers for everything else. |
| 14 | **How a front end reaches the backend.** NodeGX viewer: `cloudservices.{endpoint, appId}` (`noodl-runtime/src/api/cloudstore.js:119-160`), headers in `noodl-runtime/src/api/backends/ParseAuthAdapter.ts:375-390`, session in `localStorage` (`SessionStore.ts:311-313`). Deployed apps can be reconfigured through `nodegx-config.json` with an allow-list (`noodl-viewer-react/src/deploy-config.ts:25`; page shell `static/deploy/index.html:82-97`). **No standalone client package exists**: the React export prints a client into each project (`nodegx-export/src/emit/emitApp.ts:1830ff`, `request()` at `:1930-1966`), and the HTML export strips its types (`nodegx-export/src/emit/html/client.ts:234`). The MIT client library is D9's next build (`dev-docs/DIRECTION.md:123`, `:159-161`). | A plain React, Vue or HTML front end today speaks the Parse wire protocol, through the printed client or the Parse SDK. The browser script can't depend on a client package that doesn't exist yet. It has to be usable on its own, and the MIT client library picks it up once it exists (R3). |
| 15 | **The exports.** React: `appTsx()` prints `BrowserRouter > Routes` (`nodegx-export/src/emit/scaffold.ts:382-412`). HTML (P134): a hash router whose `render()` mounts each route and sets the title (`nodegx-export/src/emit/html/libJs.ts:349-374`), `app.js` from `appJs()` (`emitHtml.ts:485-501`), and script tags at `emitHtml.ts:231-232`. The printed client's `sessionStorageArea()` **returns `localStorage`** (`emitApp.ts:1865-1868`). | Three hook points. **Watch out:** a helper's name says "session" but the storage is permanent. The visit id must use the real `sessionStorage`, and a test should prove it. |
| 16 | **Admin views.** `nodegx-backend/src/admin/app/views/` has 17 views (audit, backups, … workflows). A new view takes three entries: `VIEWS` (`views/index.ts:39-57`), `NAV` (`nav.ts:25-74`) and a feature flag (`src/admin/AdminDashboardRoutes.ts:114-136`, set in `HttpServer.ts:644-671`). Any mutating admin route needs an `ACTIONS` entry (`src/ops/audit-actions.ts:23-124`), and CI checks this. | Journeys is one view, read-only apart from saving funnels. |
| 17 | **MCP.** Backend tools are in `noodl-mcp/src/tools/backendTools.ts` (`registerBackendReadTools` `:55`; `query_backend_audit` `:523-559` is the pattern). They are grouped in `noodl-mcp/src/toolGroups.ts:184ff` (`BACKEND_TOOLS`). The backend group is deferred (`:291-299`), so a new tool does not count against `SURFACE_TOKEN_BUDGET = 8280` (`noodl-mcp/tests/toolDisclosure.test.ts:83`). The deployed backend has its own `/mcp` surface (`nodegx-backend/src/server/mcp/toolSurface.ts:1-25`). | One read tool fits without touching the budget. |
| 18 | **The contract package.** `packages/nodegx-backend-contract` is `@noodl/backend-contract`, **MIT**, "types and frozen data, no I/O", with no runtime dependencies. It is imported by the runtime, the export, the editor and the backend. | The shared event list lives either there or in a sibling package of the same kind (R2). |
| 19 | **Licences.** `@noodl/nodegx-backend` (`packages/nodegx-backend`): MIT. `@nodegx/backend` (`packages/nodegx-backend-npm`): GPL-3.0-only. `@noodl/runtime`, `@noodl/noodl-viewer-react`, `@nodegx/core`, `@noodl/backend-contract`: MIT. `@nodegx/export`, `@nodegx/mcp`: GPL-3.0. On 2026-12-04 Richard ruled "MIT for both" for the client library and `@nodegx/backend`. The review records that this **can't be a relabel**: the deploy command bundles the editor's cloud-function bundler (GPL-3.0 code), while the Worker it deploys is clean MIT (`dev-docs/reviews/backend-first-canon-2026-12-03.md:222`). The exports print no licence statement into generated output. | The collector goes in MIT code (`packages/nodegx-backend`, and so the clean Worker), so it adds nothing to the licence knot. The script and the adapter that exports print need an MIT header in the file itself (R1). |

---

## 3. The design

### 3.1 The collector, in the backend (both targets)

**Where:** a new folder `packages/nodegx-backend/src/analytics/`, started by `BackendService` like the other
subsystems. It has no Cloudflare-only code: the Worker gets it through the existing seams (§2, rows 2, 3 and 5).

**The store** follows `ExecutionStore`'s pattern (§2, row 3): a separate `analytics.sqlite` on Node, and the same
tables through the `node:sqlite` shim on Cloudflare. The tables are named so no app collection can collide with them:

| table | one row is | kept |
|---|---|---|
| `_nodegx_event_batches` | one beacon batch (up to 50 events, as compact JSON) or one server event | 30 days (R4) |
| `_nodegx_daily` | one count for one day × one key (page, step, function + outcome, reason, element) | 13 months (R4) |
| `_nodegx_funnels` | one funnel the builder saved: a name and its ordered steps | until deleted |
| `_nodegx_consent` | one signed-in user's yes: user id, when, which wording, and when withdrawn | as long as the user exists, as proof |
| `_nodegx_visit_links` | in the consent mode only: visit id → user id, written after the user's yes | 30 days, and deleted at once on withdrawal |

Why not app collections: `_`-prefixed collections are already unreachable through `/classes` (`src/security/model.ts:985-995`),
but they share the app's database and its backups. Analytics data is short-lived and shouldn't be restored with the
app's records. Whether backups include it is part of R4.

**The ingest route:** `POST /analytics/events`, a new access kind `ingest`.
- **Body:** `text/plain` JSON, at most 16 KB and 50 events. The app id goes in the body, because `sendBeacon` can't set
  `X-Parse-Application-Id`.
- **Answer:** always `204`. A visitor's page never waits on it or learns anything from it.
- **Rate limits:** a new rate class `analytics` in `classifyRoute`, keyed the way the limiter already keys anonymous
  callers (in memory only).
- **The daily cap** (this is the Cloudflare measurement in §2, row 4): analytics may spend at most a set share of the
  day's row writes (proposed: 20% of 100,000, R5). Past the cap the route drops batches and increments one counter.
  The Journeys page then says *"counting stopped at 14:10 UTC today: the free plan's allowance"*. On Node, the cap is
  off by default.
- **Daily totals:** batches are rolled up into `_nodegx_daily` by the sweep, so the readout reads daily totals and not
  raw rows. This also keeps it inside the 5M rows read.

**The retention sweep** is a fourth user of `CronScheduler`, beside the file sweep (`src/storage/FileSubsystem.ts`
is the model). It runs nightly: it rolls up yesterday, deletes batches older than 30 days and daily totals older than
13 months, and writes one `kind: 'maintenance'` run record so it shows in Runs. On Cloudflare it wakes through
`scheduleClock` and the Durable Object's alarm, with no new mechanism.

**Aggregate reads:** `GET /admin/analytics/{pages, funnel/:id, refusals, failures, clicks, errors}`, with admin access.
Every answer passes through the small-group guard (§3.5) before it leaves the server.

### 3.2 Signals the server records, with no front-end code

These work for **every** front end, including one that never loads the browser script. They are slice 1.

| signal | where it is recorded (one call to the recorder) | what is kept | what is never kept |
|---|---|---|---|
| function called, with outcome `ok` / `refused` / `error` / `timeout`, and duration | `WorkflowRunner.run`, at start and end (`WorkflowRunner.ts:855`, `:898-903`) and in its catch (`:906-962`) | function name, outcome, duration bucket, signed in yes/no, visit id if the request carried one | arguments, results, user id (except in the consent mode) |
| **refusal reason** | the failure `Response` node (`noodl-viewer-cloud/src/nodes/cloud/response.ts:181-183`) marks its answer as a refusal, and the runner keeps `errorMessage` | the reason text, cut to 200 characters (R6) | anything else in the body |
| function error | runner catch, `function.failed` / `timeout` | error class and a message cut to 120 characters | the stack trace and the arguments |
| sign-up succeeded / refused | `UserRoutes.signup` (`users.ts:202-251`) and the signup rule gate (`HttpServer.ts:2296-2309`) | outcome, and the provider (password or OAuth) | username, email |
| **failed sign-in** | `users.login` (`users.ts:154-191`) | which kind: wrong details (`101`), disabled (`119`) or email not verified (`205`) | the username tried. A wrong password and an unknown user stay one kind, because telling them apart would leak who has an account |
| data refused by a rule | the `RuleRefusal` path (`HttpServer.ts:1820-1845`) and field privacy (`fieldRules.ts:29-65`) | collection, operation, rule kind | the record and the field value |
| server error (5xx) | `sendError` (`src/server/http-util.ts:359-375`) | route class and status | request body, IP |

**What slice 1 can show without the browser script:** top refusal reasons per function, refusal and error rates per
function, sign-in failures by kind, and a **step-count funnel** made of function calls (for example *sendEnquiry →
placeOrder → checkPayment*, each with its ok/refused counts). Without a visit id this count funnel can't say that the
same visits went from one step to the next, so the screen says so in words. The linked funnel arrives with slice 2.

### 3.3 The browser script (MIT, no framework)

A single file, about 3 KB minified, that runs in any page. Working name: `nodegx-where.js`. The backend serves it at
`/analytics.js` for plain HTML pages, and it is also published on npm (R3).

| what | how | what is never sent |
|---|---|---|
| page view | `history.pushState` / `replaceState` / `popstate` / `hashchange` and the first load. It sends **`location.pathname` only**: no query string, no hash. Segments that look like ids (digits, UUIDs, long random strings) become `:id`. The app can pass its own `pageName(url)`. | query strings, hash, referrer, titles |
| click | on `button`, `a`, `[role=button]`, `input[type=submit]`, `[data-step]`. Identified by **`data-step` first**, otherwise the accessible name cut to 40 characters (R6) | text of anything that isn't a control, and coordinates |
| form submit | the `submit` event: the form's `data-step`, `name` or `id`, the field count, and the **names** of fields the browser marked invalid | **field values, ever** |
| JS error | `window.onerror` and `unhandledrejection`: the message cut to 120 characters, plus file and line | stack traces and variables |
| rage click | worked out in the browser: 3 or more clicks on the same element within 1 s sends one `rage_click` | each individual click |
| visit id | `crypto.randomUUID()` in `sessionStorage`. It dies with the tab. **No cookie, no `localStorage`, no fingerprinting.** | — |
| linking to server signals | `where.headers()` returns `{ 'X-Nodegx-Visit': id }` for the app's own fetches. The NodeGX runtime and the printed clients add it on their own (§3.4). A plain app adds it in one line or doesn't, and then its refusals still count, just not per visit. | — |
| sending | batched; `sendBeacon` on `visibilitychange → hidden` and `pagehide`, `fetch(…, {keepalive:true})` as fallback | — |
| switching off | does nothing at all when `navigator.globalPrivacyControl` is true, or after `where.optOut()`, which remembers the choice in `localStorage` (the one stored thing, and it stores a "no"). The same call is behind the "turn this off" link in the privacy line. | — |
| no-storage mode | `storage: 'none'`: no visit id at all. Page views, clicks and errors are still counted, but there are no linked funnels or repeat-failed submits. This is the default profile for an app that serves Nigeria until a lawyer has looked (§4). | — |

Ad blockers will block some of it. The route keeps a plain name (`/analytics`) and the readout says its counts are a
floor. Hiding the route from blockers would go against a visitor's choice and is not done.

### 3.4 The NodeGX adapter, and the exports

The adapter is a small module that feeds the same script real names instead of URLs.

**Runtime and viewer** (`packages/noodl-viewer-react`, `packages/noodl-runtime`, both MIT):
- **Page view, with the page's component name** (`/Pages/Checkout`) **and its path pattern** (`/checkout/{step}`,
  never the filled-in URL). The hook is at the point both navigation paths share (§2, row 10): `_nameTabFromPage`
  (`router.tsx:468`, called at `:670` and `:1017`), or a new `onNavigated` call from `resetAsync` at `:663-666`.
  Listening to `NoodlApp_Navigated` alone would miss the first page and every Back.
- **Page Stack steps:** at `setPageOutputs` (`navigation-stack.tsx:683`, `:1059`, `:1203`, `:1268`).
- **Popups:** at `showPopup` (`noodl-runtime/src/nodecontext.ts:1221ff`).
- **Clicks, with the node's design-time identity** (owner component and node label, both from the graph, never from
  the screen): at `pointerProps()` (`pointerlisteners.ts:99-199`).
- **Node failures:** a subscriber on `context.errorBus`, the way `On App Error` subscribes (`onapperror.ts:43`).
- **The visit header** on every backend call: `ParseAuthAdapter.ts:375-390`, plus `ALLOW_HEADERS` on the backend.
- **Switching it on for a deployed app:** a project setting, plus `analytics` added to `nodegx-config.json`'s
  allow-list (`deploy-config.ts:25`).
- **Funnel steps for free:** the readout's funnel editor offers the router's page list (`routerIndex.pages`, §2,
  row 10) as steps, in the order the router lists them.

**React export** (`packages/nodegx-export`): one printed `<Where />` component inside `<BrowserRouter>` in `appTsx()`
(`scaffold.ts:382-412`). It uses `useLocation` and `matchRoutes`, so it sends the **route pattern** and not the URL. It
also adds the visit header in the printed client's `request()` (`emitApp.ts:1930-1966`), and makes sure the visit id
uses real `sessionStorage`, not the `sessionStorageArea()` helper (§2, row 15).

**HTML export:** a call at the end of `render()` in `libJs.ts:349-374`, sending the matched route, and the script tag
in `emitHtml.ts:231-232`.

Each printed file carries an MIT header in the file itself, because the exports print no licence today (§2, row 19).

### 3.5 One event list for all three senders (the contract)

A small package of **types and frozen data, no I/O**, in the shape of `@noodl/backend-contract`. Working name
`@nodegx/where-contract`, MIT. It holds:

- every event name with its fields (`page_view`, `click`, `submit`, `js_error`, `rage_click`, `fn_call`, `fn_refused`,
  `fn_error`, `signup`, `signin_failed`, `rule_refused`, `server_error`) and a version number;
- the limits: batch size, string lengths, the id-like segment rule;
- **one validator** that the ingest route runs and the three senders' tests run;
- a conformance fixture: the same journey sent by the plain script, the NodeGX adapter and the React export must
  produce the **same rows** in `_nodegx_daily`, so the readout never depends on which front end sent the events.

Whether it is a new package or a folder inside `nodegx-backend-contract` is R2.

### 3.6 The readout: the Journeys view, the MCP tool, the small-group guard

**Journeys** is a new view in `packages/nodegx-backend/src/admin/app/views/journeys.tsx`, registered in `views/index.ts`,
`nav.ts` and a `journeys` feature flag (§2, row 16). It is read-only, apart from saving funnels (which needs an
`ACTIONS` entry). Plain words, no charts library needed:

1. **Your funnels.** Each step shows the visits that reached it and the drop-off to the next. The largest drop-off is
   marked *"most people stop here"*. NodeGX apps pick steps from their page list. Other apps type URL patterns
   (`/checkout/*`) or pick from the pages seen.
2. **Why they were refused:** the top refusal reasons, each with its function and how many visits met it. When a
   funnel step is selected, this shows only the reasons met at that step.
3. **Trying again and failing:** repeat-failed submits per function and form.
4. **Rage clicks and errors:** the elements clicked in anger, and the JS and node errors, per page.
5. **Sign-in trouble:** failed sign-ins by kind, and sign-ups refused.
6. **In the consent mode only:** for one user who said yes, their last visits' steps, refusals and errors, with the
   date of their yes. It is reached from Users, never from a list of visits.

**The small-group guard.** This is `_library/prefabs/min-count-disclosure-guard` (origin: Tirion), rebuilt in
TypeScript from its README:
- one choke point `serve(name, rows, min)`;
- every aggregate is named in a guarded or exempt registry, and an unnamed one throws (no silent default);
- "group size" means **distinct visits**, never clicks or events;
- only `0 < n < min` is hidden, as "fewer than 5", and zero is shown as zero;
- a source-scan test proves no admin analytics route bypasses `serve`.

The prefab's gotchas apply as written: check differencing by hand (a total minus its visible parts reveals the hidden
part), and "fewer than 5" itself says 1–4, which is accepted. Proposed minimum: 5 (R5). Refusal reasons and click
names below the minimum are hidden **with their text**, which also hides most one-off texts that carry a name (R6).

**The MCP tool.** `where_do_people_get_stuck({ backendId, since?, funnel? })`, added to `registerBackendReadTools`
(`noodl-mcp/src/tools/backendTools.ts:55`) after the `query_backend_audit` pattern (`:523-559`), listed in
`BACKEND_TOOLS` (`toolGroups.ts:184ff`). It is deferred, so it is outside the 8,280-token resident budget. It returns
the same guarded aggregates as the view, plus one sentence the agent can say: *"Most visits stop at Delivery (80 of
200); the top refusal there is 'A phone number the sellers can call.' (34 visits)."* The same tool goes on the
deployed backend's own `/mcp` surface (`toolSurface.ts`) for a backend reached remotely.

### 3.7 The consent mode, for the "who"

- **Off by default.** The app asks in its own words. NodeGX provides a component and an API:
  `POST /analytics/consent`, called with the user's session (a normal authenticated `fetch`, not the beacon). It
  records the yes in `_nodegx_consent` with the wording's version, and links **the current visit and later visits** to
  the user. It never links earlier visits.
- **Server signals** for that user keep `callerUserId` from then on (`WorkflowRunner` already has it,
  `HttpServer.ts:2616-2657`).
- **Withdrawing** (`DELETE /analytics/consent`, or from the admin's Users view) deletes the links and the user-linked
  rows at once. The aggregates stay, because they hold no name.
- **What it is not:** it never follows a person across devices by any means other than their own sign-in, and it
  never records screens.

### 3.8 Never stored, anywhere

IP addresses. Field and form values. Query strings, hashes and referrers. Usernames or emails tried at sign-in.
Function arguments and results. Stack traces. Cookies. Any identifier that outlives a tab, except a signed-in user's
id after their yes.

A test reads every column the collector writes and fails on any of these. A second test greps the collector's source
for `clientIp`.

---

## 4. Legal defaults

> **General information, not legal advice. A lawyer must check this before NodeGX promises anything about it, on
> nodegx.io or in a template.** Sources were read on 2026-12-09 through secondary summaries. Where the primary text
> wasn't read, that is said.

**The profile NodeGX ships by default:**
- first-party (the app's own backend, no other company);
- cookieless (a visit id in `sessionStorage` that dies with the tab, or none at all);
- only for measuring how the app is used, and only shown as aggregates;
- short retention (raw events 30 days, daily totals 13 months);
- no data handed to anyone else and none combined with other data;
- one line in the app's privacy notice, plus a "turn this off" link, and Global Privacy Control obeyed.

This is the profile France's CNIL describes for **audience measurement exempt from consent**.

**One thing to get right:** cookieless does not mean outside the law. Article 5(3) of the EU ePrivacy Directive covers
**any** storing or reading of information on the visitor's device. `sessionStorage` counts, and so may a request that
only exists to track (EDPB Guidelines 2/2023 on the technical scope of Art. 5(3)). What makes the default
consent-free, where it is, is the exemption, not the absence of cookies.

| where | the rule that applies | what the default needs | the "who" mode |
|---|---|---|---|
| **France / EU** | ePrivacy Art. 5(3), as each member state implements it, and the GDPR. The **CNIL exemption** for audience measurement requires: the sole purpose is measurement for the site's own publisher; anonymous statistics only; no cross-referencing with other data and no handing to third parties; the tracker lasts at most 13 months and the data at most 25 months; users are told and can object (CNIL sheet n°16 and its audience-measurement page; the 13 and 25 months were confirmed only through secondary sources). **Other member states' regulators don't all accept the same exemption.** | The default matches each condition. If GDPR applies at all (a visit id is pseudonymous while the tab is open), the basis would be legitimate interests, with a line in the privacy notice. Builders outside France should show a lawyer the profile. | Consent (GDPR Art. 6(1)(a)): freely given, specific, as easy to withdraw as to give, and recorded (that is `_nodegx_consent`). |
| **UK** | PECR reg. 6 as amended by the **Data (Use and Access) Act 2025**. Its exemption for storage used **solely for statistical purposes to improve the service** is reported in force since **5 February 2026**, on condition of clear information and a simple way to object (secondary sources; check the amended reg. 6 on legislation.gov.uk). UK GDPR applies to any personal data. | Matches: statistics only, a privacy line, and an opt-out link plus GPC. | Consent under UK GDPR, as for the EU. |
| **Nigeria** | **NDPA 2023** and the **NDPC's GAID 2025** (in force 19 September 2025), whose **Article 19 covers consent to cookies "and other tracking tools"**. Commentators read it as exempting only what is strictly necessary for core functions, so **analytics likely needs consent** (the article's own text wasn't read; only its heading was confirmed in the official PDF). Some controllers must also register with the NDPC. | **The cautious default for an app serving Nigeria:** server signals on (they store nothing on the device), and the browser script either waits for consent or runs in `storage: 'none'` mode. A lawyer should rule on whether no-storage page counts are a "tracking tool". | Consent, with notice of purpose and controller and how to withdraw (GAID Art. 19 as summarised). |
| **Ghana** | **Data Protection Act 2012 (Act 843)**, run by the Data Protection Commission. **No cookie-specific rule was found.** The Act applies to controllers in Ghana and to data that originates in Ghana. A controller processing personal data must **register** with the Commission (s. 27), renewed every two years. | Aggregate, non-personal statistics fall outside it. A per-tab visit id is arguably personal data while it lives, so the cautious reading is that a controller is registered anyway. | Consent, notice and registration under Act 843's general principles. |

**What NodeGX itself gives a builder:** the privacy-notice line in plain words, per profile, written into the project's
docs by the kit. A country profile setting (`eu-cnil` / `uk` / `ng` / `gh`), which picks the script's start (straight
away, after consent, or no-storage). And the consent component for the "who". None of it claims to make an app
compliant: the words say *"designed to fit the CNIL exemption's conditions; check with your lawyer"*.

---

## 5. What a NodeGX front end gets, and what any other front end gets

| | **NodeGX front end** (viewer, or React/HTML export) | **Any other front end** (React, Vue, plain HTML on the NodeGX backend) |
|---|---|---|
| refusals and their reasons, function errors, sign-up and sign-in failures, rule refusals | ✅ automatic (server) | ✅ automatic (server), **the same** |
| page names | the page's **component name** and route pattern, from the router | the URL path, ids replaced by `:id`, or the app's own `pageName()` |
| funnel steps | picked from the router's **page list** | typed as URL patterns, or picked from pages seen |
| Page Stack steps and popups | ✅ each counts as a step | only if the app changes the URL or adds `data-step` |
| what a click is called | the node's **design-time name** (component + node label), never screen text | `data-step` if the builder adds it, else the accessible name (cut, and hidden below the minimum) |
| form submits | the Function call and its refusal (NodeGX has no `<form>` element; the deprecated Form node aside) | the `submit` event, plus the server's refusal |
| JS errors | window errors **plus node failures** from the runtime's error bus | window errors |
| rage clicks | ✅ | ✅ |
| refusals tied to the visit (linked funnel, repeat-failed submit) | ✅ the visit header is added to every backend call | only if the app adds `where.headers()` to its fetches (one line); otherwise the counts don't link |
| setup | a project switch | one `<script>` tag, or `npm i` plus one import |
| consent mode | the consent component | the API, called from the app's own button |

---

## 6. Slices, with honest sizes

A session here means one agent session of the usual length. The estimates include the tests and one drive on each
target. P134 was scoped at 10 sessions and ran past 14 (BOARD §2), so each estimate is given as a range and the top
of the range is the one to plan on.

| slice | what | done when | size |
|---|---|---|---|
| **S1: what the server already knows, and one funnel screen** | The collector's store, with tables named against collision and a separate store on Node (§3.1). The recorder hooks in the runner, the failure Response, sign-up, sign-in, rule refusals and 5xx (§3.2). The refusal marker. The nightly sweep as a `CronScheduler` user. The admin reads behind the small-group guard. **Journeys with one screen**: a step-count funnel of function calls, with top refusal reasons per step, sign-in failures and errors. The MCP tool, reading the same. **No browser code, so nothing is stored on any visitor's device.** | On a copy of the marketplace template on **both** targets (Node and a Cloudflare dev deploy), a scripted run of 30 checkouts with known refusals shows the right counts and reasons in Journeys and through the MCP tool. A group under 5 shows "fewer than 5". The column test finds no IP or field value. | **4–6 sessions** |
| S2: the browser script and the contract | The contract package and its validator (§3.5). The ingest route with its rate class, cap and 204 answer. The script (§3.3), including `storage: 'none'`, opt-out and GPC. Linked funnels by URL pattern. Repeat-failed submits. Rage clicks. | A plain HTML page and a Vite React app (not NodeGX) on the S1 backend produce a linked funnel. The three-sender conformance fixture passes for the plain arm. On Cloudflare, the cap stops ingest at the set share and Journeys says so. | 3–4 sessions |
| S3: the NodeGX adapter and the exports | The adapter's hook points (§3.4), including the `resetAsync` gap. Page Stack and popups. Node names on clicks. The error bus. The visit header. The project switch and the `nodegx-config.json` allow-list. The React and HTML exports printing the same events. | The conformance fixture passes for all three senders: the same journey gives the same `_nodegx_daily` rows. A first page load and a Back each count. | 3–4 sessions |
| S4: consent mode | The consent table, routes, component, withdrawal and the per-user view from Users (§3.7). | A user says yes, gets refused twice, and their trail shows. They withdraw, and the trail and links are gone while the aggregates are unchanged. | 2 sessions |
| S5: the words and the profiles | The country profiles, the privacy-notice line per profile in the kit's seeded docs, the canon wording, and the drive in Studio and Claude Desktop ("where do people get stuck in my app?"). | A stranger's app reads its notice line and the answer in Claude's words, and a lawyer's read is booked (R7). | 1–2 sessions |
| **total** | | | **13–18 sessions** |

S1 stands alone: it is useful to every NodeGX backend with no front-end change and no legal question about the
visitor's device, so it can ship and be judged before S2 starts.

---

## 7. Findings this scope turned up (each to be re-measured)

1. **A refusal looks like any other 400** in the run history (§2, row 6). That is S1's first fix, and Studio's Runs
   view benefits from it too.
2. **`NoodlApp_Navigated` doesn't fire on the first page, on Back/Forward or on `navigateToPath`** (§2, row 10).
   Whether that is a defect depends on whether the event is a public promise. NSP-016 treats it as part of the
   router's visible behaviour (`dev-docs/tasks/phase-107-the-node-says-what-it-does/NSP-016-VISUAL-NODES.md:1623`). If
   it is a promise, it is a bug-ledger row of its own.
3. **The printed client's `sessionStorageArea()` returns `localStorage`** (§2, row 15). It is harmless today, but
   misleading for anyone who reads it as "per tab".
4. **Successful password sign-ups and failed sign-ins are not audited** (§2, row 9). This is outside this phase. The
   backend audit (D9) may want the failed sign-ins.
5. **On Cloudflare, `DatabaseSync` tables share the app's collection namespace** (§2, row 3; already counted in the
   ledger per `nodeSqlite.ts:10-11`).

---

## 8. Rulings (all ten ruled 2026-12-09)

**Ruled 2026-12-09:** Richard took all ten recommendations as written below (*"Take all ten"*). Each "recommended"
cell is now the ruling.

| # | the question | recommended (ruled) |
|---|---|---|
| **R1** | **What licence does the browser script have**, and the NodeGX adapter code that the exports print into a person's app? | **MIT.** It runs inside other people's apps, so it has to be as free as the runtime it sits beside. This matches your 2026-12-04 ruling of "MIT for both". The collector itself goes in `packages/nodegx-backend`, which is already MIT (`@noodl/nodegx-backend`), and the Worker the review calls clean. So this phase adds nothing to the `@nodegx/backend` question: that package is GPL-3.0-only, and the D9 note says it **can't simply be relabelled MIT** because its deploy command bundles GPL editor code. It has to be split, which belongs to the backend session. |
| **R2** | Is the shared event list a **new small package** or a folder inside the existing `@noodl/backend-contract`? | **A new package**, `@nodegx/where-contract`, MIT, with no dependencies. A plain-HTML app shouldn't pull in the whole backend contract to send a page view. |
| **R3** | **Where does the script come from** for a non-NodeGX app? | **Both:** the backend serves it at `/analytics.js` (one `<script>` tag, nothing to install), and it is published on npm. When D9's MIT client library exists, the client includes it. |
| **R4** | **How long is data kept?** And do backups include it? | **Raw events 30 days, daily totals 13 months** (well inside the CNIL's 25 months). **Not in backups**, because it shouldn't come back after it was deleted. |
| **R5** | **Below how many visits is a number hidden?** And how much of Cloudflare's free daily allowance may analytics use? | **5 visits. 20% of the 100,000 daily row writes**, after which counting stops for the day and Journeys says so. |
| **R6** | Some refusal reasons and button labels **contain names from the data** (for example "*Seller* has no WhatsApp number"). Keep them as they are, or ask builders for a reason code? | **Keep them as they are, cut to 200 characters, and hide any reason seen by fewer than 5 visits, text and all.** Later, optionally, `refuse(why, code)` groups reasons by code, the way the university templates' `refuse(key, name)` already does in their front ends. |
| **R7** | **Is it on by default** in a new project? | **The server signals, yes**: they store nothing on the visitor's device. **The browser script, no**, until the builder switches it on and picks a country profile. Ask a lawyer to read §4 before nodegx.io says anything about it. |
| **R8** | **Should the collector ever be a standalone service**, for apps whose backend isn't NodeGX? | **Not now.** Its value is that the backend already sees the refusals. Without NodeGX's backend it would be one more PostHog. Re-ask once S1–S3 are judged. |
| **R9** | **When does it start, and on which lane?** | **Lane 9 (the backend in the open), after the D9 backend audit's first findings**, starting with S1 only. S1 then gets judged on a real app before S2 opens. |
| **R10** | Is **"Journeys"** the right name for the admin page that answers "where do people get stuck"? | **"Where people get stuck"** as the page's heading, with "Journeys" as its short name in the navigation. Your call. |

---

## 9. Not this phase

- **Recently viewed and similar products.** That ask is handled on the device with `localStorage`, separately.
- **Session replay**, heatmaps of mouse movement, and screen recordings (BRIEF, ruling 3).
- **Following one person across devices**, and **advertising attribution** (UTM campaigns, ad click ids).
- **"Who comes back" retention cohorts**, A/B testing and revenue analytics. They are possible later on the same
  events, but none of them answers "where do people get stuck".
- **A standalone collector** for non-NodeGX backends (R8).
- **Exporting to other analytics tools.** The data stays in the app's backend.

---

## 10. Session log

### S1, session 1 (2026-12-11, branch `s5-stuck-s1` from `backend-first`, not merged)

**S1's "done when" holds on both targets.** I ran the same scripted run on each: 30 checkouts with known refusals,
15 followed orders, 7 failed sign-ins, 2 refused sign-ups, 5 reads refused by a rule, and a saved "Checkout" funnel.

- **Node:** `packages/nodegx-backend/tests/p137-stk-s1-marketplace.test.ts` starts the real service over HTTP. It runs
  the marketplace template's own functions under its own `nodegx.security.json`. 11 tests: the counts, the reasons,
  "fewer than 5" with its text hidden, the column test (§3.8), the run record of a refusal, and the audited funnel routes.
- **Cloudflare (workerd `--local`):** `s1/drive-checkouts.mjs --check` against `deploy.mjs <copy of
  templates/marketplace> --local` reports *CHECK PASSED: every count is what the run put in.* The Worker's
  `GET /admin/schema` does not list the `_nodegx_*` tables. A dump of those tables from the Durable Object's own
  database finds no IP address and no value a person typed. The one stored text is a refusal reason, kept as R6 says,
  and the readout hides it. Journeys on that Worker: `s1/journeys-on-workerd.jpg`.
- **The MCP tool** (`where_do_people_get_stuck`, in noodl-mcp's deferred backend group): `packages/noodl-mcp/tests/
  p137StuckTool.test.ts`, with 3 tests against a stand-in backend. Its opt-in live arm returned the run's counts from
  the workerd Worker (4/4).

**What was built** (new files unless marked):

| part | where |
|---|---|
| the event shapes, visit id (`X-Nodegx-Visit`, UUID only), duration buckets | `src/analytics/events.ts` |
| the store: `<dataDir>/analytics.sqlite` on Node, the object's one database on a Worker; `_nodegx_event_batches`, `_nodegx_daily`, `_nodegx_funnels`; the daily row cap | `src/analytics/AnalyticsStore.ts`, `rollup.ts` |
| the small-group guard (rebuilt from `_library/prefabs/min-count-disclosure-guard`): one `serve()` choke point, a registry, hidden rows merged per function | `src/analytics/guard.ts` |
| the readout and its one sentence; the only caller of `store.totals()` | `src/analytics/reads.ts` |
| the nightly sweep as a `CronScheduler` user (`20 3 * * *`, a maintenance run record, wake mode on a Worker) | `src/analytics/AnalyticsSubsystem.ts` |
| sign-up, failed sign-in, rule refusal and 5xx signals from the request's finish hook | `src/analytics/httpSignals.ts`; `src/server/HttpServer.ts` (changed) |
| function calls and how they ended; the refusal marker, so a refusal's run record says `HTTP 400 refused: <reason>` and `refused: true` (§7.1 fixed) | `src/workflow/WorkflowRunner.ts` (changed); `noodl-viewer-cloud/src/nodes/cloud/response.ts` (changed, `refused: true` on the failure payload) |
| admin routes: `GET admin/analytics`, `GET/POST admin/analytics/funnels`, `DELETE admin/analytics/funnels/:id` (saves and deletes audited) | `src/analytics/routes.ts` |
| Journeys, "Where people get stuck", under Activity in the nav; it declares its routes in `JOURNEYS_PAGE_ACCESS` | `src/admin/app/views/journeys.tsx` |
| the MCP tool | `packages/noodl-mcp/src/tools/backendTools.ts` (changed) |

**Tests:** 29 new in the backend (marketplace 11, guard 12, Journeys view 6) and 3 (+1 opt-in) in noodl-mcp, all
green. Neighbouring suites are green as well: 176 backend tests in 13 suites, all 222 admin-app tests, noodl-mcp's
disclosure and provision tests (31), and the viewer-cloud Response tests. Two pins changed, each with its reason: the
admin route tally in `ops-rate-limit.test.ts` (106 → 110, four new admin routes) and the failure payload in
`response-node.test.ts`. A mutant check made the guard hide only 1–3 instead of 1–4, and the guard test went red.

**§7 re-measured:** rows 3, 5, 6 and 9 of §2 hold as written. §7.1 is fixed here. §7.2 and §7.3 belong to S2/S3 and
weren't touched. §7.4 (unaudited sign-ins) is left to the D9 audit: S1 *counts* failed sign-ins and doesn't audit them.
§7.5 is avoided by the `_nodegx_` names, which `listTables` already skips. R4 holds on Node: the backup's
`CONFIG_FILES` allow-list leaves out `analytics.sqlite` and `analytics.json`.

**Logged:** `dev-docs/bugs/p137-stk-localdevviewer-…` (low, needs-ruling). A local Cloudflare run refuses the
checkout's development viewer, saying its source would be "readable by anyone", but nothing is published.

### New rulings S1 raised (with my recommendation)

| # | the question | recommended |
|---|---|---|
| **R11** | Until S2's script sends a visit id, the server sees no visit. **What does the guard count a call without one as?** | **A visit of its own** (built). The other choice is to hide every visitless group, which would hide almost everything until S2. The cost: one person who repeats the same refusal 5 times without a visit id makes their reason show. The text is still only what the function said, so no person is named. Re-ask when S2 lands, since its script sends the id. |
| **R12** | **Two published numbers can be subtracted.** "placeOrder refused" minus the visible reasons gives the calls behind the hidden ones, and the 30-day view minus the 7-day view gives the earlier days. | **Accept and name it**, as built (the guard's docblock works it through). What it reveals is a number of calls, never a reason's text or a person. The page is admin-only, and it is the owner's own data. Re-ask before any non-admin role sees Journeys (see R14). |
| **R13** | The nightly sweep runs at **03:20 server-local time** (UTC on a Worker). | Accept. Nobody reads it at that hour, and it makes a run record ("analytics-sweep") in Runs. |
| **R14** | **Who sees Journeys?** | **Admin only for now** (the routes are `kind: 'admin'`). The page declares `JOURNEYS_PAGE_ACCESS = { reads, writes, shows: 'aggregates' }` so that s3's role-generic page access can offer it to a staff role later. Re-ask R12 first. |
| **R15** | **Not counted in S1:** sign-ups through OAuth or a magic link, and row-level refusals that answer 404 (by design they look like "not found"). | Leave them out until someone asks. The 404 case can't be counted without breaking what the 404 hides. |
| **R16** | **Saved funnels are not in backups** (they live in `analytics.sqlite`, which R4 keeps out). | Accept. A funnel is two to twelve function names and quick to redraw. If that changes, move funnel definitions into a settings JSON the backup carries. |
| **R17** | **The deployed backend's own `/mcp` endpoint** (scoped keys) doesn't have the tool yet. Only noodl-mcp (Claude Desktop, Studio) has it. | A small follow-up after S1 is judged: one read tool on `toolSurface.ts`, behind a read scope. |
| **R18** | `analytics.json` has a `serverSignals` switch (default on, R7), with **no button for it yet**. | Add the switch to the Journeys page in S2, beside the browser script's own switch, so both are in one place. |

### S2, session 1 (2026-12-11, branch `w2-stuck-s2` from `backend-first`, not merged)

**S2's "done when" holds on both targets, in real Chrome.** `s2/drive-senders.mjs` runs the conformance journey (23
visits: 6 browse, 5 hesitate, 7 refused, 5 buy) in headless Chrome, with real mouse events and typing and a fresh tab
per visit, from two senders that are not NodeGX:

| sender | Node backend | Cloudflare (workerd `--local`) |
|---|---|---|
| plain HTML, one `<script src="<backend>/analytics.js">` tag, a real page load per page | CHECK PASSED | CHECK PASSED |
| Vite React shop (React Router, client-side navigation), `import where from '@nodegx/where-contract/browser/nodegx-where.js'` | CHECK PASSED | CHECK PASSED |

"CHECK PASSED" means the readout is exactly what `conformance/expected-daily.json` says: the linked funnel
`/basket → /delivery → placeOrder → /thanks` reached by 23 → 17 → 12 → 5 visits, most stopping at placeOrder (7 of 12,
"Say where it goes.", 14 calls); 7 visits refused twice and 5 blocked twice ("trying again and failing"); the rage click
on /thanks; the JS error (from a React click handler too); the blocked submits naming `phone`; the pages, with
`/product/:id` never the real id. Journeys on the Worker: `s2/journeys-linked-funnel-workerd.jpg`.

- **§3.8, on what was written:** `s2/scan-collector.mjs` reads every cell of the collector's three tables (Node's
  `analytics.sqlite`, and a copy of each Worker's Durable Object database) for what the visitor typed, the arrival
  link's query and fragment, the product's id, an address, a user agent: nothing, on all four runs. Its control (told
  to forbid `placeOrder`) fails, so the absence means something. The jest arm scans every column too.
- **The cap on a real Worker:** `s2/drive-cap.mjs` (local Workers only) sent 20,020 batches. All were answered 204, and
  counting stopped at exactly 20,000 rows written (the Worker's share, R5), 69 dropped. Journeys shows "Counting
  stopped at 22:00 UTC today…".
- **GPC and opt-out send nothing:** jsdom (inline tag and `start()`), and end to end on the shipped marketplace (no
  beacon, no `X-Nodegx-Visit` on the app's own call, no row with a visit). `storage: 'none'` counts but links nothing.
- **How the React app was run:** copied to the scratchpad (never a workspace), `npm pack` of the contract,
  `npm install ../where-contract.tgz && npx vite build` with Node 22, served by the drive from its own origin. Its
  lockfile is kept in `conformance/react-shop/` as a fixture. The package README gives the commands.

**What the real browser found that jsdom could not** (`dev-docs/bugs/p137-stk-s2-fieldclick-…`, fixed): a person
clicks each field before typing, and the script took the delivery form's `data-step` for a control. Every field click
was a "click on delivery" (34 too many), and three fields in a second made a rage click. Now a click into a text field
is typing, and a form's own `data-step` names the form, not a control. Each guard has a test that goes red without it.

**What was built:**

| part | where |
|---|---|
| `@nodegx/where-contract` (new, MIT, no dependencies): the one event list, limits, `validateBatch` (strict, rebuilds the batch from named fields), `normalisePath`, funnel steps (`/page/*`, `click:Name`, a function) and `stepsReached` | `packages/nodegx-where-contract/src/index.ts` |
| the browser script (UMD, no framework, 19 KB source, 9.8 KB minified, 4.1 KB gzipped): page views, clicks, rage clicks, submits (names, never values), JS errors; the visit id in the real `sessionStorage`; `storage: 'none'`; GPC and `optOut()` do nothing at all; `sendBeacon` as `text/plain` (no preflight), `fetch` keepalive as the fallback | `packages/nodegx-where-contract/browser/nodegx-where.js` (+ `src/whereScript.ts`, generated) |
| the conformance journey, its expected rows, the plain-HTML and React shops, a jsdom page harness | `packages/nodegx-where-contract/conformance/` |
| `POST analytics/events`: always 204 (garbage, too big, another app, a server event, off, rate-limited, over the cap), off by default (R7), the app id must be this backend's, one row per batch under the cap | `src/analytics/routes.ts`, `AnalyticsSubsystem.ts`, `AnalyticsStore.ts`; `src/server/HttpServer.ts` |
| `GET analytics.js`: the script with this backend's app id baked in (it starts itself), or a no-op while the switch is off | the same |
| `POST admin/analytics/settings`: the two switches (R18), audited as `analytics.settings.update` | the same; `src/ops/audit-actions.ts` |
| the `analytics` rate class (300/min, burst 100, per address, in memory), shown on the Server page | `src/ops/model.ts`, `rate-limit.ts`; `src/admin/app/views/server.tsx` |
| linked funnels: per day per visit, ordered by `at − dt`, rolled into `_nodegx_daily`, rebuilt from the rolled raw rows when a funnel is saved or changed; repeat-failed (a form, a function) counted in visits | `src/analytics/rollup.ts`, `AnalyticsStore.ts`, `reads.ts` |
| the guard for every browser row: a hidden page, click, form or error row keeps NO label and they merge into one | `src/analytics/guard.ts` |
| Journeys: the linked funnel (reached it, went no further, "most people stop here"), on the pages, the two switches and the tag to paste, the cap's notice; the funnel editor takes pages seen, functions, or a typed step | `src/admin/app/views/journeys.tsx` |

**Routes added (3):** `POST analytics/events` (access `ingest`, class `analytics`), `GET analytics.js` (public),
`POST admin/analytics/settings` (admin). The tally in `tests/ops-rate-limit.test.ts` on this branch: admin 121,
analytics 1, auth 20, data 25, files 4, functions 1, hooks 1, public 14, realtime 2. Recount it at the merge. The
Worker routes both new public paths on its own (`routeFamilies` reads the route table).

**Tests:** `@nodegx/where-contract` 62 (contract 41, script 21). Backend: `p137-stk-s2-browser` 16 (the jsdom plain
arm on the shipped marketplace over HTTP, conformance, §3.8, GPC, opt-out, no-storage, the ingest route, the cap), guard
+1, Journeys view +4. All p137 suites, ops-rate-limit and storage-views pass (89), the whole admin app passes (236), and
noodl-mcp's backendTools and p137StuckTool pass (35, 1 skipped). `npm run typecheck` is clean, and so is the contract's
`tsc`. Two pins changed, each with its reason: the route tally, and the Server page's rate classes (7 → 8). The MCP test
now expects the `analytics` policy.

**Mutants** (applied from a saved copy, one test file each). All went red: the validator accepting an unknown field (batch
or event); the script keeping the query; ignoring GPC (in the contract and end to end); ignoring opt-out; keeping a
visit id with `storage: 'none'`; merging quick blocked attempts; counting a field click; a form's `data-step` as a
control; ingest answering 200; ingest not checking the app; the per-visit order by write order, or by receipt time
instead of `at − dt`; funnel steps counted out of order (the contract test); the guard keeping labels on a hidden
browser row. One survived, and it is equivalent: storing the raw body instead of the rebuilt batch, because the
validator is strict (an unknown field is refused), so the two hold the same fields.

**§7 re-measured:** §2 row 8 holds: `X-Nodegx-Visit` is in the allowed headers, and CORS `*` let both cross-origin
shops call `placeOrder` with it, in real Chrome, on both targets. Row 4: the Worker's share is 20,000 rows, measured
above. Row 7: the backend logs addresses elsewhere, and the collector stores none (scanned). §7.2 (`NoodlApp_Navigated`) and §7.3
(`sessionStorageArea`) belong to S3's adapter. The script itself uses the real `sessionStorage`, and a test proves it.
Fresh objectIds on Node are UUIDs, so the id rule caught all 300 sampled.

**Merge notes** (also in the shared notes folder): the new workspace needs `npm install` at the merge (its lock entries
are in, and `lockfile:check` passes). A worktree needs `node_modules/@nodegx/where-contract` linked. The backend's jest
maps `@nodegx/where-contract` to source. `dist/` in this worktree is local, not the primary checkout's.

### New rulings S2 raised (with my recommendation)

| # | the question | recommended |
|---|---|---|
| **R19** | R11, re-asked now that the script sends a visit id: a call that carries none (an app that doesn't add `where.headers()`, a script call) still counts as **a visit of its own**. | **Keep it** (as built). Otherwise a plain app that skips the one line disappears from every count. A linked funnel counts only visits with an id, and says so under the table. |
| **R20** | **When is `@nodegx/where-contract` published to npm** (R3)? Its `main` is TypeScript today, so it needs a small build (CJS, ESM, types). | **At the end of S3**, so the NodeGX adapter, the exports and the two senders here ship from one version. Until then the backend serves the script, and nothing needs npm. |
| **R21** | §3.3 said **"about 3 KB minified"**. The script is 9.8 KB minified, 4.1 KB gzipped (19 KB with its comments). | **Accept the size, and serve a minified copy** at `/analytics.js` (made at build time; the package keeps the commented source). 4 KB on the wire is still smaller than any analytics library. |
| **R22** | The **id rule is a heuristic**. It catches digits, UUIDs, hex, long mixed tokens and anything with `@` (all 300 fresh objectIds). It misses a 10-letter Parse-style id with no digit, and a slug that is a name (`/u/abena-owusu`). | **Add a `paths` option** (`['/u/:id', '/product/:id']`, and `data-paths` on the tag), whose patterns always win over the heuristic. In S3 the NodeGX adapter passes the router's own page parameters. Say in the docs that `pageName(url)` is the escape hatch. |
| **R23** | **When is a funnel "linked"?** As built: once its first step was reached by at least 5 visits that carried an id. Below that, Journeys shows S1's calls view. | **Accept.** Under 5 visits the guard would hide the reach anyway. |
| **R24** | A JS error's **file and line** are kept in the raw rows only (30 days). The daily totals group by page and message. | **Accept.** A file name can carry a build hash, which would split the totals for nothing. |
| **R25** | **Saving or changing a funnel re-reads up to 30 days of raw rows.** On a Worker at the cap that is up to 600,000 rows read, about 12% of a free day's 5M. | **Accept.** Saving a funnel is rare. If a builder edits often, cap the rebuild at 7 days and say so in the editor. |
| **R26** | The **`analytics` rate class**: 300 batches a minute per address, burst 100. A rate-limited batch is still answered 204, and counted as `rateLimited`. | **Accept.** A school or office behind one address (30 people, one batch every 10 s each) stays well inside it. |
| **R27** | **Switching the script on is one switch** on Journeys. R7 said "until the builder switches it on **and picks a country profile**", and the profiles are S5. | **The switch alone until S5.** S5 puts the profile choice beside it, and makes it a step of switching on. |
| **R28** | §3.8 says IP addresses are **never stored, anywhere**. The collector stores none. But the backend's request log line (§2 row 7) carries `ip` for `POST analytics/events`, as it does for every route, and on Cloudflare the Worker's logs may be kept. | **Drop `ip` from the access log line for `analytics/events` and `analytics.js`.** The rate limiter keeps using it in memory. It is a two-line change, which I didn't make without your word, because it changes a log every operator reads. |
| **R29** | **The backend now owns `/analytics/…` and `/analytics.js` on the app's own address.** Route families come from the route table, so on a Worker and with Node `--serve-app`, an app page at `/analytics` (a builder's own "Analytics" page) would reach the backend instead. No shipped template has one (checked). | **Keep the plain name** (§3.3 ruled it, against hiding from blockers), and have `validate_project` warn about a page whose path starts `/analytics`, saying why. A rename later would break every pasted tag. |
