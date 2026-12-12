# The backend audit, December 2026

**Asked by:** Richard, ruling D9 "yes, but" (2026-12-04, `dev-docs/DIRECTION.md` §0b): *"I'm not sure we've dug as deep
into the richness of what's offered in NodeGX backend as the frontend. The Noodl editor was always very very frontend
focussed, and their backend was an afterthought. So let's audit what we've got and work out what we can do to give the
backend we offer the TLC it deserves"*.
**Measured:** 2026-12-04, on branch `claude/backend-audit-8d17ff` from `d2da5918c` (which holds the canon v2 branch
`claude/backend-first-canon-1338b6`). Nothing here is from memory: each claim names a file, a command or a test run.
**What it leads to:** the ranked list in §6, the plan for the backend-only start and the MIT client in
[phase 138](../tasks/phase-138-the-backend-on-its-own/README.md), and the licence split in §7 (a proposal for Richard's
ruling; no `license` field was changed).

## 1. In one paragraph

The backend is not an afterthought. `packages/nodegx-backend` is 70,500 lines of source in 19 folders, more than the
React viewer's 50,100 and most of the size of the runtime's 82,400, with 105,000 lines of tests in 347 files beside it
(230 of them start the whole service and talk to it over HTTP). It has records with rules down to the field, accounts with magic links, email codes and OIDC, roles, scoped API
keys, files on disk or S3/R2 with signed links and thumbnails, full-text search, realtime, backups and restore, an
audit trail, 22 workflow step kinds with no-code formulas, schedules, webhooks and row-change triggers, its own MCP
endpoint, a 17-page admin dashboard, and the same service running unchanged on one Cloudflare Worker. Three real
projects run on it. What it lacks is not depth but **three seams the canon v2 now leans on**: a workflow cannot wait
for a person, a workflow cannot be called by a signed-in person, and plain code has no client, so each project has
written its own (four times so far). The dashboard is an operator's console (all or read-only), not a back office for
staff. And `@nodegx/backend` on npm cannot be relabelled MIT, because the deploy bundles the editor's GPL model; the
split in §7 keeps the editor out of a backend-only project entirely.

## 2. How this was measured

| what | how | where the result is |
|---|---|---|
| size of each part | `wc -l` over `packages/nodegx-backend/src/*` and `cloudflare/` (`.ts`, `.tsx`, `.js`) | §1, §3 |
| tests | `nice -n 19 npx jest --runInBand` in `packages/nodegx-backend`, in two halves (the 296 files that drive no Chrome, then the 51 that do: Chrome cannot start inside this session's shell sandbox) | §9 |
| which tests reach which part | `rg -l "src/<part>/" tests` | §3 |
| the HTTP surface | the route table's `pattern:` entries under `src/server` (157 routes) | §3 |
| what a person can change | the dashboard's pages (`src/admin/app/nav.ts`), and the write calls in each page (`src/admin/app/views/*.tsx`) | §4 |
| the agent's tools | `packages/noodl-mcp/src/toolGroups.ts` (the `backend` group: 69 tools) | §4 |
| real use | a read-only sweep of `~/vscode_projects` (about 100 projects): which ones bind a NodeGX backend, and how their plain code calls it | §3, appendix |
| licence reach | esbuild metafiles of the three things `@nodegx/backend` ships, each input file classified by package, by its `license` field, by whether it is in Noodl's first commit (`b9c60b07d`, 2024-01-26) and by its git authors | §7 |
| open defects | `node scripts/bugs.js --area backend` | §3 |

## 3. What exists, and how mature each part is

"Tests" counts test files that import that part's source directly; most behaviour is also graded through the 230 files
that boot `BackendService` and speak HTTP. "Real use" is from the sweep (appendix A).

| part | what it does | source | tests | real use | maturity |
|---|---|---|---|---|---|
| **Service and HTTP** | one process: Parse-wire records (`classes/`), a REST wire (`api/:table`), functions, users, files, realtime, admin; 157 routes, each declaring its access | `src/service.ts` (1,265), `src/server/` (12,742) | 230 boot it | all three projects | **mature** |
| **Storage of records** | SQLite (`node:sqlite`) by default, Postgres operational store, Durable Object SQLite on Cloudflare; refuses to start rather than lose data | `src/persistence/` (2,389), adapters in `noodl-runtime` | 39 | all three | **mature** |
| **Rules** | per-collection find/get/create/update/delete, `creatorOwns`, field read rules, `frozen` fields, status `moves` by role, function rules with rate limits, enforcement on by default for new backends | `src/security/` (2,711) | 38 | money-printer uses `moves` for its approvals | **mature** |
| **Accounts and sign-in** | password, magic link, email code, OAuth (GitHub, any OIDC), account linking, sessions with idle expiry; no guest (anonymous) account | `src/auth/` (2,194), `src/server/oauth-routes.ts` (1,014) | 10 | vh-learning-hub (magic link) | **mature**; guest missing |
| **Roles and API keys** | roles with members; keys scoped `classes:read`, `classes:write`, `classes:*`, `functions:<name>`, `functions:*` (`src/security/model.ts:1086`), each acting as a user | `src/roles/`, `src/users/`, `src/security/` | 3 + 1 | money-printer mints one key per website, `functions:collect` only | **in use**; no per-collection key scope |
| **Files** | local, S3 or the Worker's R2 binding; signed links, thumbnails (sharp, or Cloudflare Images), orphan sweep, move to a bucket | `src/storage/` (2,580) | 15 | vh-learning-hub (private uploads) | **mature** |
| **Email** | SMTP via nodemailer, templates, test send, Cloudflare's email binding for alerts | `src/email/` (808), `src/server/email-routes.ts` | 11 | vh-learning-hub (through a relay) | **in use** |
| **Search** | per-collection full-text index, rebuild | `src/search/` (346) | 2 | none found | **built, unproven** |
| **Realtime** | change bus, subscriptions with filters | `src/realtime/` (1,082) | 8 | none found outside templates | **built**; on Cloudflare still open (P135 README §6) |
| **Backups** | snapshots, archive, restore, schema migration, a policy | `src/backup/` (2,671) | 19 | none found | **built, unproven in real use** |
| **Operations** | audit trail, rate limits, CORS (`*`, no credentials by default: `src/ops/model.ts:261`), request ids, metrics, log scrubbing | `src/ops/` (2,299) | 37 | all, implicitly | **mature** |
| **Cloud functions** | node graphs under `components/__cloud__/`, run in-process by the cloud runtime | `src/workflow/WorkflowRunner.ts` (1,204), `noodl-viewer-cloud` | 31 (with workflows) | vh-learning-hub has about 50; money-printer 3 | **mature**; deploying them needs the editor's model (§6) |
| **Workflows** | step graphs in `nodegx.automations.json`: 22 kinds (records, branch, switch, for-each, merge, transform, validate, filter, sort, deduplicate, split, http-request, send-email, call-function, run-workflow, stop, return, wait, wait-until), no-code formulas, saved API calls, reusable pieces | `src/workflow/` (11,571), `steps/kinds.ts` (1,941) | 31 | **none**: no real project has a workflow definition | **built and drawn (P132), unused in real projects** |
| **Triggers** | `schedule`, `webhook` (hmac or token), `db-change` (`src/triggers/registry.ts:31`); overlap policy; missed-fire policy; on Cloudflare, the Durable Object's alarm | `src/triggers/` (2,622) | 19 | vh-learning-hub: 3 schedules calling functions | **in use** |
| **The backend's own MCP** | `POST /mcp`, Streamable HTTP, an API key; tools for the app's own collections and functions (`docs/runtime/BACKEND-MCP.md`) | `src/server/mcp/` | 1 + FED-005's suites | none found | **built**; web and phone clients can't connect (P78-DBT-MCPOAUTH, HIGH: key only, no OAuth) |
| **Admin dashboard** | 17 pages served at `/_admin` (§4) | `src/admin/` (18,078) | 34 | all three (the projects' operators) | **mature** for an operator |
| **Cloudflare** | the whole service in one SQLite-backed Durable Object, R2 for files, alarms for schedules, deploy through the API or wrangler, domain purchase | `cloudflare/` (4,457) | 12 | money-printer's hub (`hub.digitalbricks.io`) | **in use** |
| **VM** | `deploy_to_vm` over SSH, systemd and Caddy | `deploy/folder/start.js`, MCP `deployToVm.ts` | (MCP's) | vh-learning-hub, the todo host | **in use** |
| **Contract** | the backend-neutral data, auth and filter types, 27 capability keys, a conformance suite | `packages/nodegx-backend-contract` (17,546 incl. tests) | its own | every node | **mature** |

**Open defects in the backend area:** 19 (`node scripts/bugs.js --area backend`): one HIGH (P78-DBT-MCPOAUTH above), two
MEDIUM (REL044-UBUNTU2604THUMB, a packaging thumbnail fault; P112-OWN026-UNDEFINEDTABLE, a read of an unknown class
makes a table), sixteen LOW, among them the dashboard's missing narrow layout (P121-TWO004-ADMINNARROW).

**Real use in one line** (appendix A has the evidence): the canon's first two examples hold. The statistics hub
(`the-money-printer/hub`) keeps its records, rules and dashboard in NodeGX on a Worker, and scripts on each website
send it numbers with a key scoped to one function. The learning platform (`vh-learning-hub/app`) runs its whole
back office on a NodeGX backend on a VM. The third, "some tools keep only their review page in NodeGX", is true of
NodeGX **pages** (HiveClip's review window is a NodeGX app talking to its own engine, `hiveclip/ui/docs/ARCHITECTURE.md`),
not of a NodeGX backend. No real project uses a backend workflow, search, backups or realtime.

## 4. What a person can see and change today, and where

| where | who | sees | changes |
|---|---|---|---|
| **The dashboard** at `<backend>/_admin` | an account with the `admin` role, or a read-only admin (`src/admin/readonly.ts`: GET only) | Data (Collections, Schema), People (Users, Roles, Sign-in), Access (Permissions, API keys), Automation (Triggers, Workflows, Runs), Storage (Files), Settings (Email, Backups, Secrets, Search, Server), Activity (`src/admin/app/nav.ts:27-72`) | rows (typed editors, filters, saved views, CSV), the schema, users, roles, sign-in providers, rules, keys, triggers, files, email, backups, secrets, search, server settings. **Workflows: run only**; "author them in the editor's canvas" (`views/workflows.tsx:2`) |
| **NodeGX Studio** (other repo) | the builder | the Data tab, the backend map, workflows and triggers drawn (P127 BKO-005), privacy | rows, types, fields, rules, workflows step by step (P132 BWF-001…013), triggers, schedules by dropping a clock (BKO-007) |
| **The NodeGX editor** | the builder | Data Browser, Permissions panel, Workflows panel, Execution History | the same, plus cloud function graphs (P132 BWF-008: its Workflows panel reads and writes the file; item 3 still open) |
| **An editor made for you** | anyone the builder chooses | what the editor shows | through `@nodegx/backend-kit` (GPL, on npm, 0.1.0) and the skill `nodegx-your-own-backend-editor` (`create-nodegx/profiles/core/skills/`) |
| **The AI coder** | the agent | 69 backend tools (`toolGroups.ts:186-260`): rules, roles, keys, triggers, workflows, email, files, search, backups, schema, sign-in, audit | all of those; **no tool reads or writes one row** (only `export_backend_collection` / `import_backend_collection`) |
| **Plain code** | a script, a site, a game | whatever its key or session may | the HTTP API, with no client (appendix A: four hand-written ones) |

So a person can see and change nearly everything, **as an operator**. What is missing is the person the canon now
writes for: a member of staff who approves, edits or rejects what the app proposes. Today that is either a full admin
in `/_admin` or a page the builder made by hand. "Back office" appears in the canon and its quoting places, and in no
code, template or starter (`rg -il "back office" packages` finds only `README.md`s, `instructions.ts` and `canon.ts`).

## 5. Gaps against the canon v2

### "Where NodeGX fits"

> *"The plain code talks to the NodeGX backend with a key that can do only what it needs."*

- **True, by hand.** Keys scope to one function (`functions:<name>`) and are used that way (money-printer
  `tools/venture-key.mjs:39`). But a key that writes records can write every collection its user may
  (`classes:write`, no collection name: `src/security/model.ts:1090-1095`); only the user's roles narrow it.
- **No client.** Each plain-code caller rebuilt the same wrapper: `hub.py` (129 lines: `request`, `rows`, `function`,
  `upsert`, `create`, `update`, its own 429 retry and paging, and a `User-Agent` because Cloudflare refuses Python's
  default with error 1010), `hub/tools/lib.mjs`, `vh-learning-hub/app/tools/lib/admin-client.mjs` ("copied in shape
  from digital-bricks-training", so already copied once), Hearth's `src/main/todo.ts` (`call`, `query`, `create`,
  `update`, code 209 read as "signed out"), and the todo host's `reminders.js` (an upsert done by hand as GET, then PUT
  or POST, though the backend has `X-NodeGX-Upsert`: `src/server/parse-wire.ts:51`).
- **One already exists, unpublished.** The React export writes a client into every exported app:
  `packages/nodegx-export/src/emit/emitApp.ts:1809-2167` (`noodlRequest`, `query`, `fetchOne`, `create`, `remove`,
  relations, `logInRequest`, `signUpRequest`, `requestMagicLinkRequest`, `uploadFileRequest`, `signFileUrlRequest`,
  `callFunction`, `subscribeRecord`). Richard wrote it (git authors), so it can be the MIT client's starting point.
- **The server half of plain code has to be a graph.** A plain page can call `/functions/<name>`, which runs a graph
  cloud function only (`WorkflowRunner.hasFunction`, `:1065`, looks for a Request node). A workflow, the no-code server
  logic P132 built, can be started from outside only by a webhook with a shared secret (`src/triggers/webhook.ts:68-83`)
  or by a row change: never as the signed-in person, under the function rules. So "submit my score and keep my best"
  needs a graph function, which needs the editor's bundler to deploy (§7).

### "A person in the loop"

> *"Before it sends a message, spends money or publishes a page, it writes a proposal. The app acts only after a person
> approves, edits or rejects the proposal in the back office."*

- **No step for it.** `rg -i approv packages/nodegx-backend/src` finds nothing. The only waits are `wait` and
  `wait-until`, capped at 24 hours, which hold a concurrency slot and the process for their whole length
  (`steps/kinds.ts:1386-1440`).
- **A run cannot outlive the process.** Runs are in memory; a run still going at a restart is marked interrupted, not
  resumed (`src/workflow/WorkflowEngine.ts:15-20`, `:343-356`: "Checkpoint/resume is v2"). On Cloudflare the service
  lives in a Durable Object that is evicted when idle (`cloudflare/worker.ts` header, HST-016); whether a run in flight
  survives that was not measured here.
- **Built by hand today, and it works.** money-printer's rules allow `decisions.status` to move `proposed →
  approved|rejected` only for `role:owner` (`hub/nodegx.security.json:96+`); the agent proposes through functions,
  Richard approves on two pages he had built. That is the canon's pattern, made from a status field, a `moves` rule and
  a page. A `db-change` trigger on the status could then act; no project does that yet.
- **No inbox.** The dashboard has no page for "things waiting for a person", and no role that may approve without being
  an admin (`src/admin/readonly.ts`: admin or read-only, nothing between).

### "Where we are going"

| direction | what exists | what's missing |
|---|---|---|
| **A backend-only start** | `create-nodegx` sets up a folder for an agent (GPL, `packages/create-nodegx`); the backend, dashboard and Worker are complete | a project with no pages: the Cloudflare deploy always bundles cloud functions and builds a site (`cloudflare/deployCloudflare.ts:646-660`); a client (above); a starter |
| **A step that waits for a person** | the status-field pattern (above) | the step, a durable run or a continuation, the inbox |
| **One NodeGX part inside a plain page** | measured once (phase 134) | not a backend matter, except that the part's records need the same client |
| **An editor in the chat** | the backend's own `/mcp` with a key; the backend kit | OAuth on `/mcp` (P78-DBT-MCPOAUTH): Claude on the web and on a phone can't connect |
| **Templates from real projects** | `contrib/` and its checks (canon branch) | no harvest yet; the review window is first (ruling of 2026-12-04) |

## 6. What would give the backend the TLC it deserves, ranked

Sizes are in sessions, as the phase files count them. Ranked by how much of the canon each one makes true, then by
cost. Richard's ruling puts 2 and 3 first in order of building; the ranking says why 1 matters most.

| # | what | size | evidence | canon line it makes true |
|---|---|---|---|---|
| 1 | **A step that waits for a person, and the inbox.** A `propose` step that writes a proposal row and ends the run; *Approve*, *Edit* and *Reject* in an inbox page of the dashboard (and in the kit, so a made editor can show it); the decision starts the rest of the workflow with the edited values. Done as a continuation, so nothing waits in memory, and a role (`approver`) that may decide without being an admin | 4–5 | no step (`rg approv` empty); runs die at a restart (`WorkflowEngine.ts:343-356`); waits hold a slot (`kinds.ts:1386+`); money-printer built it by hand | "A person in the loop", rule 7, direction 2 |
| 2 | **The MIT client, `@nodegx/client`.** Sign-in, records, upsert, functions, files; paging, 429, signed-out; browser, Node and Workers; graded against a real backend and the Worker | 2–3 | four hand-rolled clients (appendix A); one already written by the export (`emitApp.ts:1809-2167`); `@nodegx/client` is free on npm (`npm view` 404, 2026-12-04) | "Where NodeGX fits", direction 1 |
| 3 | **The backend-only start.** `npm create nodegx` making a backend project with no pages; the deploy skipping the site and the bundler when there are none | 2 | `deployCloudflare.ts:646-660` always runs both | direction 1 |
| 4 | **A workflow a signed-in person can call.** `POST /functions/<name>` reaches a workflow marked callable, running as the caller under `functions` rules and rate limits | 1–2 | `hasFunction` finds graphs only (`WorkflowRunner.ts:1065`); webhooks take a secret, not a person (`webhook.ts:68-83`) | "Where NodeGX fits"; also keeps a backend-only project free of the GPL bundler (§7) |
| 5 | **The licence split** (§7) | 2 | §7's measurements | Richard's MIT ruling |
| 6 | **A back office for staff, not only an operator.** Dashboard access by role, page by page (a role that may see Orders and the inbox, and nothing else); the narrow layout for a phone | 2–3 | `src/admin/readonly.ts` (admin or read-only); P121-TWO004-ADMINNARROW | "It comes with a back office. That's where you check orders, answer requests and change prices." |
| 7 | **OAuth on the backend's `/mcp`**, so Claude on the web and a phone connects with a sign-in, not a pasted key | 2–3 | P78-DBT-MCPOAUTH (HIGH) | direction 4 (an editor in the chat) |
| 8 | **Durable workflow runs** (checkpoint and resume), then a `wait` longer than 24 hours | 3–5 | `WorkflowEngine.ts:15-20` ("v2"); the Worker evicts an idle object | lets item 1 grow into long-running processes; not needed for item 1 itself |
| 9 | **A guest account** that keeps a game's saves and becomes a real account later | 1–2 | no anonymous or guest sign-in in `src/auth/` | direction 1 ("sign-in, records, saves and leaderboards") |
| 10 | **A key scoped to one collection** (`classes:Score:write`) | 1 | `validateScopes` (`security/model.ts:1086-1098`) | "a key that can do only what it needs" |
| 11 | **Prove the unproven parts in a real project**: workflows, search, backups, realtime (each built and graded, none used outside templates) | ½ each, inside the template harvest | appendix A | "in use" claims stay honest |
| 12 | **The agent reads and writes single rows** (for seeding and checking), with the person's data treated as theirs | 1 | none of the 69 tools does (`toolGroups.ts:186-260`) | quality of the build loop |

**Built since (not merged):** items 9 and 10 on branch `n6-scoped-key-guest` (overnight 2026-12-12): the guest
account 41493e764, the key for one collection 9048c2db9; graded on Node and on workerd. See
`dev-docs/reviews/overnight-2026-12-11/n6-scoped-key-guest.md`.

Already owned, so not on this list: P132's last open items (Richard's BWF-009 sitting, BWF-008 item 3,
P132-LISTLINETWOFIELDS) and P135's tools (ODT-004 to ODT-006).

## 7. The `@nodegx/backend` licence split

### What `@nodegx/backend` ships, measured

`packages/nodegx-backend-npm` (`license: GPL-3.0-only`) packs three built files and depends on two GPL packages at run
time (`package.json`: `@nodegx/export` GPL-3.0, `@nodegx/preview` GPL-3.0-only). An esbuild metafile of each, every
input classified (script: [`measure-reach.mjs`](../tasks/phase-138-the-backend-on-its-own/measure-reach.mjs), rerunnable from any checkout):

| file | inputs | GPL-labelled packages it reaches | from Noodl's first commit (GPL-3.0, root `LICENSE`) | authors other than Richard |
|---|---|---|---|---|
| `dist/worker/worker.mjs` (the Worker: `cloudflare/worker.ts` and the whole backend) | 563 | **`nodegx-project-contract` (GPL-3.0): 4 files**, `renamed-ports.ts`, `typecasts.ts`, `function-ports.ts`, `logic-builder-io.ts` | 13, all in `noodl-runtime` and `noodl-viewer-cloud`, which Noodl licensed MIT (their own `LICENSE`, "Future Platforms AB") | Eric Tuvesson in `noodl-runtime/src/api/{cloudstore,records}.js` (MIT package) |
| `dist/cloudflare-deploy.cjs` (the deploy command) | 38 | **`noodl-editor`: 1 file** (`utils/exporter/cloudDeployCore.ts`), **`noodl-preview`: 1 file** (`src/viewerBuild.ts`) | 1 (`noodl-runtime`, MIT) | none |
| `dist/cloud-bundle.cjs` (the cloud-function bundler, `noodl-mcp/src/cloud/bundleEntry.js`) | 754 | `noodl-editor` 78 files, `nodegx-project-contract` 34, `noodl-mcp` 2, kit packages 3 | **46**: 27 editor files (`projectmodel.ts`, `componentmodel.ts`, `NodeGraphModel`, `nodelibrary`, `applypatches.js`, `exporter/util.ts` …) and 19 of `noodl-platform` / `noodl-platform-node`, which have no licence of their own, so the root GPL-3.0 | **dishant-kumar-thakur** (`io/ProjectImporter.ts`, `ProjectExporter.ts`, `ProjectFormatDetector.ts`); **Tara West** (`projectmodel.ts`, `projectmodel.modules.ts`) |

Three corrections to what the canon review file said (`backend-first-canon-2026-12-03.md` §6): the Worker is **not** built only from MIT packages (four
Richard-authored `nodegx-project-contract` files are GPL-labelled); the deploy itself reaches two GPL-labelled files
(both Richard's, both added after the fork); and the bundler reaches two more outside authors' files than
`ProjectImporter` alone. The bundler is spawned as its own process (`deployCloudflare.ts:212-217`), and so are the site
build (`:234-238`) and its engine (`:250-254`).

What the bundler really needs from the editor is `exportComponent` (`utils/exporter/util.ts:64`, Noodl's first commit):
it walks a `ComponentModel`, resolves each node's ports through `NodeLibrary`, drops wires the graph's health check
calls broken, and needs the patches `applypatches.js` makes first (DEF-007; `bundleEntry.js:96-110` says why a path
that skips them ships a different graph from the editor's).

### The options

| | what | cost | what stays GPL | risk |
|---|---|---|---|---|
| **A. New MIT packages, `@nodegx/backend` stays GPL** | publish `@nodegx/client` and the Worker as new MIT packages; the deploy command keeps the name and the GPL | 1 session (relabel or move the 4 contract files) | the command people run | contradicts the ruling's name: "MIT for `@nodegx/backend`" |
| **B. `@nodegx/backend` MIT, the GPL tools as separate programs** *(recommended)* | the Worker, the service, the deploy and the client MIT; the tarball drops `cloud-bundle.cjs`; `@nodegx/export` and `@nodegx/preview` become optional; the deploy fetches the bundler (`@nodegx/mcp` already ships the same file) and the site build only when the project has graph cloud functions or pages, and runs them as separate programs, as it already does | 2 sessions: move `cloudDeployCore.ts` and `viewerBuild.ts` into `nodegx-backend` (Richard-authored), relabel or move the four contract files, make the two dependencies optional, the deploy's "this project needs the NodeGX tools for its pages / its functions" path, `check-pack-paths` and a licence gate on the tarball | `@nodegx/mcp`, `@nodegx/export`, `@nodegx/preview`, the editor: unchanged | whether an MIT program that runs a GPL program as a separate process is "mere aggregation" is a legal reading; the FSF's FAQ treats exec and pipes as separate programs, but it is Richard's call, and a lawyer's if he wants one |
| **C. A bundler that no longer reaches the editor model** | rewrite `exportComponent` over the v2 files, ports from `@nodegx/node-spec` (MIT, already 177 of the bundler's inputs) | 6–10 sessions, and a differential gate that builds every template and fixture both ways and requires identical bundles | nothing in the deploy | a second bundler is SB-017's exact shape (two builders disagree, and the one a person gets is the one nobody measured); DEF-007 and HLS-003 measured that cost on the frontend export |

**Recommendation: B, now, and C never unless a lawyer says B is not enough.** B meets the ruling on the name. With
item 4 of §6 (a workflow a signed-in person can call), a backend-only project's server logic is workflows, which are
JSON the Worker runs directly: such a project's deploy then runs **no GPL code at all**. A project with pages or graph
functions gets the GPL tools exactly as today, as separate programs. A also ships the client MIT, so it is the fallback
if Richard wants the name to stay GPL.

**Not done:** no `license` field, `LICENSE` file or README licence line was changed (the task forbids it until Richard
rules on the split). The ruling needed is in [phase 138 §7](../tasks/phase-138-the-backend-on-its-own/README.md#7-rulings).

## 8. What this audit did not measure

- Whether a workflow run in flight survives a Durable Object eviction on Cloudflare (the engine says nothing resumes a
  run; the eviction itself was not driven).
- The 51 backend test files that drive headless Chrome, beyond the run recorded in §9 (they cannot run inside this
  session's sandboxed shell).
- `packages/noodl-mcp`'s backend-tool suites (41 test files mention a backend tool) and Studio's gates: not rerun here;
  P127 and P132 record their last green runs.
- Legal advice on option B.

## 9. Test runs

All on this branch's worktree, 2026-12-04, `packages/nodegx-backend`, `nice -n 19 npx jest --runInBand --ci --json`,
the 347 test files split in two because a Chrome-driving spec hangs under the session's sandbox:

| run | files | tests | time | result |
|---|---|---|---|---|
| the 296 files that drive no Chrome | 284 passed, 12 skipped (env-gated: mutant and live-key suites) | 3,337 passed, 0 failed, 226 skipped | 398 s | JSON `success: true`; the process exited 1 only on *"Jest did not exit one second after the test run"* (an open handle, not a failure) |
| 50 of the 51 Chrome-driving files | 50 passed | 570 passed, 0 failed, 12 skipped | 1,781 s | `success: true`, exit 0 |
| `ac2-page-editor-drag-drive.test.ts` | not run | | | an editor page-drag drive, not the backend; ~30 min alone, stopped to keep the box to one heavy job |
| `tests/bos-001-client.test.ts` (BOS-001's first slice, `@nodegx/client` against a locked `BackendService`) | 1 | 13 passed | 2.2 s | exit 0 |

The BOS-001 spec was checked against two mutants of the client, each restored byte-identical afterwards: the session
header never sent (7 of 13 red) and a 429 not retried (1 of 13 red). Two of its first assertions were wrong and
corrected to the backend's real behaviour, not forced: a collection inherits `creatorOwns: true` from the defaults,
which hides every other player's row, so a public board is `update: "creator"` with `creatorOwns: false`
(`src/security/model.ts`, `CREATOR_ATOM`); and a Response node with no parameter ports wired answers `{ result: {} }`.
A policy file without `files` refuses to start (`files must be an object`, `src/security/model.ts:954`): the strict
validator, working as documented.

## Appendix A. Real use, from the sweep of `~/vscode_projects` (2026-12-04)

| project | what | how it reaches the backend | features | deployed |
|---|---|---|---|---|
| `the-money-printer/hub` (+ `kit/`, `portfolio/`) | metrics hub for the money-printer's websites | NodeGX pages (4 `DbCollection2`, 3 `CloudFunction2`, sign-in); Worker JS `kit/worker/relay.js:119-129` (`POST <hub>/functions/collect`, `Bearer` key); `portfolio/connectors/hub.py` (class `Hub`); `hub/tools/lib.mjs:40-66` (`call`, `ensureUser`, `ensureRole`, `mintKey`); `kit/deploy/deploy.sh:55-61` (curl) | 9 collections, 3 roles, field rules, `frozen`, status `moves` (`nodegx.security.json:96+`), `collect` rate-limited 60/min, `signup: nobody`, one key per website scoped `functions:collect` | Cloudflare Worker, `hub.digitalbricks.io` |
| `vh-learning-hub/app` | a 1:1 coaching platform's whole back office | NodeGX pages (53 `CloudFunction2`, 4 uploads, magic link); `tools/lib/admin-client.mjs:9-93` (`adminClient`: `call`, `data`, `as`, `all`, `sessionFor`); `tools/check-production.mjs:93`; `tools/setup-signin.mjs:78` | about 50 functions gated by role, collections `nobody` by default, private files, magic link without sign-up, email through a relay, 3 schedules in `nodegx.automations.json` (`mailMessages`, `morningRound`, `sendCheckins`); no workflow definitions | VM (systemd, Caddy; admin through an SSH tunnel: `app/hosting/README.md:3-13`) |
| `hearth` | a desktop home app whose Todo and Projects rooms use the todo backend | `src/main/todo.ts:33-124` (`call`, `query`, `create`, `update`; `_method:'GET'` reads; 209 = signed out; session in `safeStorage`); `src/main/projects.ts:49-58` | records, sessions | the todo template on a VM |
| `nodegx-template-crm/ship-*/todo-host/pwa/reminders.js` | push reminders for the todo host | `api()` with the session from `localStorage` (`:36-48`); a hand-made upsert (`:78-88`) | records | the same |

Not real use: agent test builds (`fp-lab`), `NodeGX test projects/Greenhouse*` (the P132 fixture, the only place
workflow definitions live), Studio's and nodegx-web's templates, `_library/prefabs/coaching-plan-one-gate-backend`,
and about 15 old `Noodl projects/*` bound to Noodl's own cloud services or Parse. `ai-in-your-building/lab` loads the
workflow engine in-process (`lab/chunky/box.mjs:23`), not over HTTP. HiveClip's planned accounts server on a NodeGX
backend (HC-007) is not built.
