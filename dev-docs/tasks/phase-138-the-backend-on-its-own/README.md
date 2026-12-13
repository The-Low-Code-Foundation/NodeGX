# Phase 138 — The backend on its own

**Scoped:** 2026-12-04, from the backend audit ([`dev-docs/reviews/backend-audit-2026-12.md`](../../reviews/backend-audit-2026-12.md)),
on branch `claude/backend-audit-8d17ff`. **State:** 🔨 BOS-001–003 built in session 2 (§9): the client, callable workflows, a project with no pages; BOS-004 waits
on R1, BOS-005 is next.
**Prefix: `BOS`.** **Lane:** none yet. BOARD.md waits on the canon branch's merge (canon review §6, "BOARD: yes, after
the merge"); add this phase there then. **Read first:** this page, then the audit's §5–§7.

## 1. Why (Richard, verbatim, 2026-12-04)

On what to build first after the audit: **"the backend-only start and the client library"**. On the licence: **MIT for
the client library and for `@nodegx/backend`**. The canon v2 ("Where we are going", first bullet, approved the same
day):

> **A backend-only start.** `npm create nodegx` making only the backend and its back office, with a small client
> library, so a plain-code app, game or site gets sign-in, records, saves and leaderboards from NodeGX. Today a
> plain-code app reaches the backend through its HTTP API.

## 2. The person sentences

> **The builder:** "I asked Claude for a three.js game with a leaderboard. It wrote the game in plain code and gave it
> a NodeGX backend. The game signs players in and saves their progress with a few lines of `@nodegx/client`. I check
> the scores and ban a cheat in the back office."

> **The AI coder:** "The plain code needed one import and the backend's address. I did not write a fetch wrapper, a
> retry or a paging loop, and the rules stayed in the backend."

## 3. What is already there (measured 2026-12-04, so nobody re-derives it)

| # | fact | consequence |
|---|---|---|
| 1 | The backend serves everything a client needs over the **Parse wire**: `classes/:c` (find with `where`, `order`, `limit`, `skip`, `keys`; create; update; delete), `login`, `logout`, `users`, `users/me`, `functions/:name`, `files/:name` (+ `/sign`), `aggregate/:c`, `realtime`, `auth/magic-link`, `auth/email-code`, `oauth/:provider/start`, `oauth/exchange` (the route table in `packages/nodegx-backend/src/server/`) | the client is a thin layer; nothing new on the server for BOS-001 |
| 2 | Upsert is one header: `X-NodeGX-Upsert: <field>` on a create (`src/server/parse-wire.ts:51`) | `records.upsert(field, row)` |
| 3 | The app id header is reported, not enforced (`src/config.ts:50`); CORS is `*` without credentials by default (`src/ops/model.ts:261`) | the client needs the address and a token, nothing else; tokens go in headers, never cookies |
| 4 | API keys: `Authorization: Bearer ngxk_…` or `X-NodeGX-Api-Key`, scoped `classes:read|write|*`, `functions:<name>|*`, each acting as a user (`src/security/model.ts:1086`) | a server-side script uses a key; a browser uses a session |
| 5 | The React export already writes a client into every exported app: `packages/nodegx-export/src/emit/emitApp.ts:1809-2167`, all by Richard | BOS-001 starts from it; the export imports the package later (one copy, not two: a second copy drifts) |
| 6 | Four projects hand-wrote the same client (audit appendix A): `hub.py`, `hub/tools/lib.mjs`, vh-learning-hub's `admin-client.mjs`, Hearth's `todo.ts`, plus the todo host's `reminders.js` | their operations are BOS-001's acceptance cases |
| 7 | `/functions/<name>` runs only a graph cloud function (`WorkflowRunner.hasFunction`, `src/workflow/WorkflowRunner.ts:1065`); a workflow starts from outside only by a webhook secret (`src/triggers/webhook.ts:68-83`) or a row change | BOS-002: plain code needs server logic that is not a graph |
| 8 | The Cloudflare deploy always bundles cloud functions and builds a site (`cloudflare/deployCloudflare.ts:646-660`) | BOS-003: a project with neither must deploy without them |
| 9 | `@nodegx/backend` (npm, GPL-3.0-only, 0.1.6) ships the editor's cloud-function bundler, which reaches 46 files of Noodl's GPL first commit and files by two outside authors (audit §7) | BOS-004, after Richard's ruling R1 |
| 10 | `@nodegx/client` is free on npm (`npm view` → 404, 2026-12-04) | R4 |
| 11 | No guest account (`src/auth/`: no anonymous sign-in) | BOS-006 if R3 says yes |

## 4. Tasks and order

| task | what | size | depends on |
|---|---|---|---|
| [BOS-001](BOS-001-THE-CLIENT.md) | **`@nodegx/client`**, MIT: sign-in, records, upsert, functions, files; paging, 429, signed-out; browser, Node and Workers; graded against a real backend and the Worker on workerd | 2–3 | R2, R4 (first slice built without them) |
| [BOS-002](BOS-002-A-WORKFLOW-A-PERSON-CAN-CALL.md) | **A workflow a signed-in person can call**: `POST /functions/<name>` reaches a workflow marked callable, as the caller, under the `functions` rules | 1–2 | none |
| [BOS-003](BOS-003-A-PROJECT-WITH-NO-PAGES.md) | **A project with no pages**: `npm create nodegx` makes one when asked; the deploy skips the site and the bundler when there is nothing for them; the back office is the dashboard | 2 | BOS-002 (so its server logic needs no bundler) |
| [BOS-004](BOS-004-THE-LICENCE-SPLIT.md) | **The licence split**: `@nodegx/backend` MIT, the GPL tools run as separate programs only when a project needs them | 2 | R1 |
| [BOS-005](BOS-005-THE-PROOF.md) | **The proof**: three plain-code briefs by a stranger agent (a site with sign-in and comments, a three.js game with saves and a leaderboard, a Python script that sends numbers), each deployed to `--local` workerd and graded | 1 + a run | BOS-001…003 |
| [BOS-006](BOS-006-A-GUEST-ACCOUNT.md) | **A guest account** that keeps a game's saves and becomes a real account | 1–2 | R3 |

**Order:** BOS-001 and BOS-002 side by side (different files: a new package against the server's function
dispatch). BOS-003 after BOS-002. BOS-004 as soon as R1 is ruled; it touches only packaging and the deploy's two
imports, so it can run beside BOS-001. BOS-005 last. BOS-006 only on R3.

**Estimate:** 8–11 sessions, plus Richard's read of BOS-005.

## 5. Acceptance criteria (the phase)

1. A plain-code page, a Node script and a Cloudflare Worker each sign in, read and write records under the backend's
   rules, upsert, and call a function through `@nodegx/client`, with no fetch of their own (BOS-001, BOS-005).
2. Every operation the four hand-written clients perform (§3 row 6) is one call of the client, graded on a real
   backend (BOS-001 AC2).
3. A plain-code caller runs server logic written as a workflow, as the signed-in person, refused when the rule says no
   (BOS-002).
4. A project with no pages deploys to `--local` workerd and to a live Worker with no site build and no bundler run,
   and its back office (`/_admin`) answers (BOS-003).
5. After R1: `@nodegx/client`'s tarball and, under option B, `@nodegx/backend`'s reach no GPL-labelled file, measured by
   a script in the repo, and a backend-only project's deploy runs no GPL code (BOS-004).
6. A stranger agent builds the three BOS-005 briefs from the skill alone; every guess it had to make becomes a sentence
   in the skill or a fix.

## 6. Not this phase

- **The step that waits for a person** (audit §6 item 1, its top-ranked gap). It is the next backend phase; BOS-002's
  callable workflow is a piece of it (the decision continues a workflow).
- **Dashboard access by role** (audit item 6) and **OAuth on `/mcp`** (item 7, P78-DBT-MCPOAUTH).
- **A bundler that does not reach the editor** (audit §7 option C).
- **Realtime on a live Cloudflare Worker.** It works on workerd `--local` (BOS-001 §8.4: the Durable Object streams SSE and
  survives a restart); a live deploy is still unmeasured (P135 §6).
- **Changing the export to import the client**: a follow-up once BOS-001 is published, so the export and the client
  never hold two copies.

## 7. Rulings

Plain words, recommendation first. Asked 2026-12-04.

| # | question | recommendation |
|---|---|---|
| R1 | `@nodegx/backend` can't be relabelled MIT as it is, because its deploy bundles the editor's GPL model (audit §7). **B:** make it MIT, and have it run the GPL tools as separate programs, fetched only when a project has pages or graph cloud functions. **A:** keep `@nodegx/backend` GPL and publish the client and the Worker as new MIT packages. **C:** rewrite the cloud-function bundler without the editor (6–10 sessions). | **B.** It keeps the name you ruled MIT. A backend-only project then runs no GPL code at all. Whether running a GPL program as a separate process is enough is a legal reading: the FSF's FAQ treats separate programs talking through exec and pipes as an aggregate, but take advice if you want certainty. |
| R2 | The client speaks the **Parse wire** (`/classes`, what the Record nodes, the export and all four hand-written clients use), not the REST wire (`/api/:table`). | **Parse wire.** One wire, the same rules path as the app's own nodes. |
| R3 | A **guest account** for games (play first, keep progress, sign up later)? | **Yes, after BOS-005**, if the game brief shows the need; it changes the auth model, so not before a real case. |
| R4 | The name **`@nodegx/client`**, MIT, its own package. | **Yes.** |
| R5 | How does `npm create nodegx` make a backend-only project? | **The agent asks.** `create-nodegx` keeps setting up the folder; the agent's first question ("pages, or a backend for your own code?") decides, and `create_project` gets a `backendOnly` flag. No second command to learn. |

**Decided in session 2, to confirm** (each is one line to change if wrong):

| # | what was done | why |
|---|---|---|
| D1 | A callable workflow is `callable: true` on the workflow, in `nodegx.automations.json`. | The shape the backend's `WorkflowDefinition` and the project file already use; no second list to keep in step. |
| D2 | "Run as system" for a called workflow is `functions.<id>.runAs: "system"` in `nodegx.security.json`, not a flag on a step. | The same opt-in a graph function has, in the file that already says who may call it. |
| D3 | A called workflow that fails answers 400 with the failed step's words (504 if it timed out). | A graph function's failure is a 400 too; a 500 would read as the backend breaking. |
| D4 | A backend-only project says so in `metadata.backendOnly`. | The project schema refuses an unknown top-level key. |
| D5 | A deploy with no cloud function still pushes an empty bundle, so a function an earlier deploy served stops. | Otherwise deleting the last function would leave it running. |

## 8. Risks

- **The Parse wire's quirks become public API.** `_method: 'GET'` reads, error 209, `objectId`: the client hides them;
  its tests pin what it sends, so a wire change is caught by a red client test, not a user.
- **A second copy of the client drifts from the export's** (memory: a second copy of a palette drifts silently). The
  export switches to the package in the follow-up (§6); until then BOS-001 adds a test that both send the same request
  for the same call.
- **The licence reading (R1).** If advice says B is not enough, C is the only MIT path and it is large.

## 9. Sessions

| session | date | what |
|---|---|---|
| 1 | 2026-12-04 | Scoped from the audit. BOS-001's first slice: see [BOS-001 §6](BOS-001-THE-CLIENT.md#6-session-1-the-first-slice). |
| 2 | 2026-12-11 | Worktree `s2-backend-alone` (branch of `backend-first`), 7 commits, not merged, not pushed. **BOS-001**: a package (`@nodegx/client` 0.1.0, MIT, lockfile entry by hand), every call but `realtime`, 12/12 in a browser and 12/12 against workerd beside the Node spec's 19/19, the skill `nodegx-plain-code-beside` ([§7](BOS-001-THE-CLIENT.md#7-session-2-2026-12-11-worktree-s2-backend-alone)). **BOS-002**: `callable: true`, AC1–AC6, 9/9 and three mutants ([§5](BOS-002-A-WORKFLOW-A-PERSON-CAN-CALL.md#5-session-2-2026-12-11-worktree-s2-backend-alone-commit-6bc5b2c3a)). **BOS-003**: `create_project` `backendOnly`, the deploy's skips, the fixture, on workerd ([§5](BOS-003-A-PROJECT-WITH-NO-PAGES.md#5-session-2-2026-12-11-worktree-s2-backend-alone-commits-9dab7aba8-20c208482)). D1–D5 above wait for a yes. |
| 3 | 2026-12-11 | Worktree `w2-client-realtime` (branch of `backend-first`), not merged, not pushed. **BOS-001 `realtime`**: live updates in `@nodegx/client` over the backend's SSE read with `fetch`, two opt-ins on the hub (`wire`, `leave`); Node 10/10, workerd 6/6 and a browser 9/9 with a real restart in each drop check, 12/12 mutants; +2,471 bytes gzipped ([BOS-001 §8](BOS-001-THE-CLIENT.md#8-session-3-live-updates-2026-12-11-worktree-w2-client-realtime)). Bugs filed: P138-EXPORTLIVEANON, P138-NGINXFAMILIES. |
