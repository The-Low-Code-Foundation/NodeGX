# Phase 139 — A person in the loop

> **Ruled 2026-12-13** ([RULINGS.md](../../rulings/RULINGS.md), #13–#16, #24, #30): PR1–PR6 and PR8 stay as built; PR7 (the inbox first), PR9 (the inbox opens to any decider role), PR10 (the proposer reads its proposal) and the decider's name are ruled as recommended and wait as tasks; PR11 is as built (plain code decides in its own page, no node yet).

**Scoped:** 2026-12-11, from the backend audit's ranked item 1 ([`dev-docs/reviews/backend-audit-2026-12.md`](../../reviews/backend-audit-2026-12.md)
§5 "A person in the loop", §6 row 1), on branch `s1-propose-inbox` (off `backend-first`). Richard: *"launch all five"*
(2026-12-11). **State:** 🟡 building (session 1; session 2 built PIL-007). **Prefix: `PIL`.** **Lane:** 9 (the backend), beside P138.
**Read first:** this page, then the audit's §5–§6.

## 1. Why

The canon v2 (`docs/CANON.md`, "A person in the loop", and rule 7):

> An app built with NodeGX asks a person before it acts on someone's behalf. Before it sends a message, spends money or
> publishes a page, it writes a proposal. The app acts only after a person approves, edits or rejects the proposal in the
> back office.

Today that sentence is true only by hand (money-printer: a status field, a `moves` rule for `role:owner`, two pages).
The audit measured why the backend cannot do it itself: no step for it (`rg -i approv packages/nodegx-backend/src`
empty), the only waits (`wait`, `wait-until`) hold a concurrency slot and the process (`steps/kinds.ts`, the `wait`
spec), and a run in flight does not survive a restart (`WorkflowEngine.ts`, `recoverInterrupted`).

## 2. The person sentences

> **The owner:** "The app drafted the reminder to Mrs Patel. I opened *Waiting for you* in the back office, fixed the
> date, and pressed Approve. It went out a minute later. The one to the wrong address I rejected, and nothing was sent."

> **The AI coder:** "I put a `propose` step before the `send-email` step. I did not build a status field, a rule, a
> page or a trigger, and the email step only ever runs with what the person approved."

> **A member of staff:** "I'm an approver, not an admin. I see the things waiting for me and I decide them; I can't
> touch the rules."

## 3. The design (what was built, session 1)

**A continuation, not a wait.** A `propose` step writes one row to a system table `_Proposal` and the run **ends**
there, recorded `waiting`. The row carries everything needed to finish the run: a copy of the workflow definition
the run started with, every earlier step's output, which edges were taken, and the run's payload. Nothing waits in
memory and no concurrency slot is held, so a restart, a deploy or a Durable Object eviction loses nothing: the row is
in the same SQLite (Node) or Durable Object SQLite (Worker) as every record.

**The decision resumes the run.** `POST /proposals/:id/decide` with *approve*, *edit* (approve with changed values) or
*reject* marks the row decided (who, when, the note, the final values) and starts a **new run** of the same
definition from the step after `propose`: the steps that ran before are not run again, their outputs are restored, and
the `propose` step's output becomes the decision. Its routes are `approved` and `rejected`; the next step reads the
final values as `previous.values.<name>` (or `upstream.<proposeStepId>.values.<name>`). The new run's record names the
run it finishes (`resumedFrom`) and the proposal.

**Who may decide.** The step names the roles that decide (`deciders`, default `["approver"]`). A signed-in person in
one of them may see and decide the proposal; a full admin may decide any proposal; a read-only admin may see them and
decide none; anyone else is refused (403) and the refusal is in the audit trail. `approver` is a built-in role that
every backend has from its first start, with no other power: it is not an admin.

**One API for every surface.** The routes are the same for the dashboard, an editor made for the person (through
`@nodegx/backend-kit`), the AI coder (MCP) and plain code:

| route | who | what |
|---|---|---|
| `GET /proposals?status=waiting` | a decider, an admin | the proposals the caller may decide (an admin: all) |
| `GET /proposals/:id` | the same | one proposal, with what it proposes and, once decided, who decided and when |
| `POST /proposals/:id/decide` | a decider, a full admin | `{ "decision": "approve" \| "edit" \| "reject", "values"?, "note"? }` |

## 4. Tasks

| task | what | state |
|---|---|---|
| PIL-001 | **The `propose` step**: catalog entry (params `title`, `reason`, `values`, `deciders`, `editable`; routes `approved`, `rejected`), the `_Proposal` table, the engine's suspend (the run ends `waiting` with its snapshot in the row) | built s1 |
| PIL-002 | **The decision**: approve / edit / reject, the run resumed from the snapshot with the final values, refused for anyone the step's `deciders` don't name, recorded in the audit trail; decided twice is a 409 | built s1 |
| PIL-003 | **The `approver` role**: built in, may decide without being an admin | built s1 |
| PIL-004 | **The inbox**: a *Waiting for you* page in the dashboard (last in the nav for now, ruling PR7), listing proposals with Approve / Edit… / Reject…; the nav entry is the back-office page `inbox` (s3's contract) and the server declares who sees it (`INBOX_PAGE`, roles `approver`), so s3's role-scoped dashboard admits an approver with one `registerOfficePage(INBOX_PAGE)` | built s1 (an admin sees it; an approver's way into `/_admin` arrives with s3) |
| PIL-005 | **The kit and MCP**: `makeProposals({ be, session })` in `@nodegx/backend-kit` (`list`, `waiting`, `get`, `approve`, `edit`, `reject`), as a person with their session or as the operator; MCP tools `list_backend_inbox` (read) and `decide_backend_inbox` (write, absent in read-only MCP) | built s1 |
| PIL-006 | **Graded on Node and workerd**: tests that start the real service over HTTP, and the same flow on the Worker under `wrangler dev --local`, including a restart between the proposal and the decision | built s1: Node by jest; workerd by `workerd/grade-on-workerd.mjs`, run by hand (readings in `workerd/READINGS.md`), not in CI |
| PIL-007 | **Money Printer's decision flow as a fixture** (nice to have): the hand-built status/`moves`/two-pages pattern rebuilt as one workflow with a `propose` step, in this repo only | built s2 (§8): graded on Node and workerd; 10 gaps sized, 2 rulings owed |
| PIL-008 | **Later, not this phase:** an expiry on a proposal (*decide by*), an email to the deciders when one arrives, a `propose` step inside a reusable piece, Studio drawing the step | follow-ups |

## 5. Acceptance criteria

1. A workflow with `propose` between two steps ends `waiting` after the first; the second has not run; a `_Proposal`
   row says what, why, the values and who may decide. *(PIL-001)*
2. The service is stopped and started again between the proposal and the decision, and the decision still finishes
   the run with the right values. *(PIL-001, the durability claim)*
3. Approve runs the rest with the proposed values; Edit runs it with the edited values (and refuses a field
   `editable` doesn't list); Reject takes the `rejected` route and the step after `approved` never runs. *(PIL-002)*
4. A signed-in person not in `deciders` gets 403, a read-only admin gets 403, an anonymous caller 401; deciding a
   decided proposal is 409. The decision and each refusal are in the audit trail with the person's id. *(PIL-002)*
5. A user in `approver` and no admin access lists and decides a proposal over HTTP. *(PIL-003)*
6. The dashboard shows the waiting proposals and decides one (graded on the page's API calls). *(PIL-004)*
7. The kit and MCP list and decide. *(PIL-005)*
8. AC1–AC5 hold on workerd (`--local`). *(PIL-006)*

## 6. Rulings Richard owes (each built as recommended, reversible)

| # | question | recommendation (built) | why |
|---|---|---|---|
| PR1 | A decision finishes the run with **the definition it started with** (a copy is in the proposal), not today's | the copy | a person approved what that version proposed; a step renamed since would otherwise strand or misroute the run. Changing a workflow never changes what waiting proposals do |
| PR2 | May a **full admin** decide any proposal, even one whose `deciders` don't name them? | yes; a read-only admin may not | the operator must be able to unblock a queue; read-only is "look, don't touch" everywhere else |
| PR3 | The built-in role is called **`approver`** | yes | the audit's word, and the canon's verb |
| PR4 | **Edit** may change only the values the step lists in `editable` (all of them when it lists none) | yes | the AI coder decides which fields a person may change (a price, a date) and which not (the recipient's id) |
| PR5 | A `propose` step inside a **reusable piece** (`run-workflow`) | refused at run time, with a sentence saying to put it in the calling workflow | the parent is waiting on the piece's result in memory; suspending a piece needs the parent suspended too (a later task) |
| PR6 | **Test runs** (Studio's *Test up to this step*) that reach a `propose` step write a real proposal marked `test` | yes | a test run is otherwise real (BWF-002); the inbox shows the mark |
| PR7 | Where the inbox sits: **first in the nav, and the page the dashboard opens on when something is waiting**? | yes, but built **last** for now | it is the one page that asks something of the person; built last only because the first view is the landing page for everyone and moving it changes every other drive's first screen, which is a ruling, not a side effect |
| PR8 | The MCP tools are called **`list_backend_inbox` / `decide_backend_inbox`**, not `…_proposals` | yes | in noodl-mcp "proposal" already means WFA-007's `create_backend_workflow propose: true`, a workflow EDIT staged for the canvas; two meanings of one word in one tool list would mislead an agent. The backend's own routes keep `/proposals` (no collision there) |

## 7. Where it stands

Written by each session; the newest first.

### Session 3, 2026-12-12: the inbox from plain code (`@nodegx/client`), OVN1212-PROPOSEPAGELESS

Branch `w3-client-proposals` (off `backend-first` at `6acf1e0d8`), not merged, not pushed. Report:
[`dev-docs/reviews/w3-client-proposals-2026-12-12.md`](../../reviews/w3-client-proposals-2026-12-12.md).

- `@nodegx/client` has `proposals`: `list({ status, limit, skip })`, `all()`, `get(id)`, `approve(id)`,
  `edit(id, values)`, `reject(id)`. §3's table has a fourth surface now: a page of the person's own, with their session.
- `GET /proposals` takes `skip`, and `limit` and `skip` count what the caller may see (W3-PROPOSALPAGEBLIND, fixed:
  more than 200 of another role's proposals hid a decider's own).
- Graded on a locked Node backend (7 tests, 16 mutants), on workerd `--local` (13/13) and from a page on another
  origin (10/10): `phase-138-the-backend-on-its-own/proposals-arm.mjs`, `browser-proposals-arm.html`,
  `proposals-mutants.mjs`.
- **Not built:** a runtime node, so a NodeGX *page* still sends its person to *Waiting for you*. A ruling (PR11:
  should a pages app decide on its own page) and then a task.

### Session 2, 2026-12-11: PIL-007, Money Printer's decision flow on `propose`, graded on Node and workerd

Branch `w2-pil007-printer` (worktree `OpenNoodl-worktrees/w2-pil007-printer`, cut from `backend-first` at
`b5241e958`, after the five-stream merge), not merged, not pushed. No source changed: a fixture, three graders, this
page, one bug file. Money Printer was read as evidence and not edited; nothing from it is in this repo but the shape of
its flow (the fixture's ventures, people, amounts and dates are invented).

| commit | what |
|---|---|
| `0d3ae5f77` | the fixture `nodegx-backend/tests/fixtures/pil-007-printer/` and `tests/p139-pil-007-printer.test.ts` |
| `7a0dabfa4` | `noodl-mcp/tests/p139Pil007PrinterMcp.test.ts`: decided from MCP after a backend restart |
| `01a161854` | `workerd/grade-pil007-on-workerd.mjs`; the MCP suite's `PIL007_EXTERNAL` mode; bug P138-BOS-SPECSTYPECHECK |
| (this one) | this section, §8, the workerd readings |

**What grades it** (package-local, `nice -n 19`, `--runInBand`, Node 22):

- `nodegx-backend` `p139-pil-007-printer`: **10 tests pass**. It covers the agent proposing with its key (202), the agent refused
  a write, a decision and a read, a bad proposal refused in words, a **restart** with three proposals waiting, the
  owner's edit through the route (a frozen value refused), the kit's edit, a rejection, a stranger, an anonymous caller,
  an unbound key and a second decision refused, a key bound to the owner deciding, and gap G4 with its control. **Mutant:** without
  `runAs: "system"` in the fixture's rules, 4 of the 10 go red (the approved run acts as the agent and the rules refuse
  it), so the suite grades "only an approved run can do the thing".
- `noodl-mcp` `p139Pil007PrinterMcp`: **4 tests pass** on Node (the agent proposes, the backend is stopped and started again,
  then `list_backend_inbox` / `decide_backend_inbox` run: a frozen edit is refused, an edit is approved, a stop is rejected).
- **workerd** (`deploy.mjs --local`, a backend-only scratch project carrying the fixture's `nodegx.security.json`,
  `durable-object-sqlite`, enforcement on): `--propose` **13/13**, `wrangler dev` stopped and started on the same
  `--persist-to` (`/health` `uptimeMs: 43`), `--decide` **19/19**, then the MCP suite with `PIL007_EXTERNAL` against
  the same Worker **4/4**. Readings: `workerd/READINGS.md` (PIL-007 section). As in session 1, this is a script run by hand,
  not CI.
- Not run here: the neighbours (no source changed). The spec type-check `tsc -p tsconfig.tests.json` has none of
  PIL-007's errors. It is red on `backend-first` with 6 errors in P138's `bos-001` / `bos-002` specs, filed as
  `dev-docs/bugs/p138-bos-specstypecheck-…` (owner: none).

**Done:** PIL-007. **Owed by Richard:** PR9 and PR10 (§8.5). **Next:** the gaps in §8.3, in rank order. G1 and G3 are PIL-008's.

### Session 1, 2026-12-11: all of it built and graded on Node and workerd; PIL-007 not started

Branch `s1-propose-inbox` (worktree `OpenNoodl-worktrees/s1-propose-inbox`, cut from `backend-first` at `7ac53c6a2`),
not merged, not pushed. Commits, oldest first:

| commit | what |
|---|---|
| `96e43d87b` | PIL-001..003: the `propose` step kind, the engine's suspend and resume (`workflow/continuation.ts`), `_Proposal` and `ProposalStore`/`ProposalService`, the three `/proposals` routes, the audit action `proposal.decide`, the built-in `approver` role, the docs section in `WORKFLOW-NODES.md`, bug P139-PIL-DEVOPENSYSTEM |
| `970f74996` | PIL-004: *Waiting for you* (`views/inbox.tsx`, `inbox.ts`), Edit and Reject dialogs, "waiting for a person" in the runs list |
| `30d1c1b9b` | PIL-005: the kit's `makeProposals`; `backend.mjs` sends `Authorization` only when it has a token |
| `66b9a2f7d` | PIL-005: MCP `list_backend_inbox` / `decide_backend_inbox` (ruling PR8 for the names), and `nodegx-backend/tests/serve-from-source.js`, which runs this checkout's backend from source for another package's tests |
| `ef2c86f26` | PIL-004: the nav entry takes s3's page contract (`page: 'inbox'`); who sees it is `INBOX_PAGE` in `src/proposals/inboxPage.ts` |
| (this one) | this README, the workerd script and its readings |

**What grades it** (all run on the final tree, package-local, `nice -n 19`):

- `nodegx-backend`: `p139-pil-propose-and-decide` 8, `p139-pil-kit` 3, `admin-app/inbox-view` 8, with the neighbours
  (catalog, ops-audit, door refusal, security enforcement, workflow-http, pieces, param mapping, values, every
  `admin-app` suite, admin-dashboard): **30 suites, 380 tests, all pass**. `tsc` clean for the service and the app.
- `noodl-mcp`: `p139InboxTools` 5 (against this checkout's backend, run from source), `toolDisclosure` 18. The resident
  surface reads 8,280 of 8,280 tokens: it was there before this phase; the backend group is deferred and went from
  69 to 71 tools, the same number of characters in the briefing.
- `nodegx-project-contract`: `verbs` 31 (`propose` is a verb step kind).
- **workerd**: `workerd/grade-on-workerd.mjs`, 9 readings before a restart of `wrangler dev` and 12 after it, all as
  expected (`workerd/READINGS.md`). It covers AC1–AC5 on the Worker, and the approver deciding with their own session.
  It is a script run by hand, not a jest suite: nothing in CI starts workerd, so a regression there shows only when
  someone runs it again.

**Acceptance criteria:** AC1–AC8 hold. AC6 is graded on the page's API calls (jest + Preact), not in Chrome: no
browser drive was made, to keep within one heavy job on a shared Mac.

**Not done, and where it goes:**

1. **An approver's way into the dashboard.** The inbox is in `/_admin`, which admits admins only on this branch. With
   s3-staff-backoffice merged, `registerOfficePage(INBOX_PAGE)` admits them (one line). At that merge, check that
   the staff credential s3's `/_admin/login` issues is accepted on a `session` route (`/proposals`), not only on
   s3's `page` routes. Until then an approver decides through the kit (`makeProposals` with their session) or an app
   page built on it. Notes for s3 and s5 are in the session's shared notes folder.
2. **PIL-007**, the Money Printer fixture: not started.
3. **PIL-008**, later: a *decide by* expiry, an email to the deciders when a proposal arrives, `propose` inside a
   piece (PR5 refuses it today), Studio drawing the step (the editor's own `StepKind` list does not have it yet).
4. **Bug P139-PIL-DEVOPENSYSTEM** (low, unowned): under dev-open, `/classes/_Proposal` (and `_Role`, `_ApiKey`)
   answer anyone. A deployed backend refuses to start with dev-open on, so it is local only.
5. **Rulings PR1–PR8** (§6): each built as recommended and reversible. PR7 (inbox first, and the landing page when
   something waits) is the one with a visible effect if Richard says yes.

## 8. PIL-007: Money Printer's decisions, by hand and on `propose`

Read from `~/vscode_projects/the-money-printer` on 2026-12-11 (`hub/nodegx.security.json`, `hub/functions/propose_*.js`,
`hub/components/Components/DecisionCard`, `portfolio/post.py` and `review.py`, `telegram/decisions.py` and its README).
Nothing there was changed. The fixture that rebuilds it is `packages/nodegx-backend/tests/fixtures/pil-007-printer/` (its data is invented).

### 8.1 The flow today (hand-built)

1. **Propose.** The daily review (Claude, run by a script) calls `portfolio/post.py propose-decision`. That first
   applies a gate of its own (at most one proposal a week per venture, and no second `kill`/`pivot`/`extend` while one
   waits), then calls the hub's cloud function `propose_decision` with the agent's API key. The key is bound to an
   agent user in `role:agent`. The function refuses stray fields and any `status` other than `proposed`, checks `kind`
   and the venture, and creates a `decisions` row `{venture, kind, proposal, why, evidence, note, status: "proposed", proposed_at}`.
   `propose_experiment` does the same for `experiments`.
2. **Who may decide.** The security file's `decisions.onlyWhile.update.moves` lets `status` go
   `proposed → approved | rejected` for `role:owner` only, and `approved → done` for owner or agent. `rejected` and
   `done` are final. `frozen` fixes venture, kind, proposal, why, evidence and proposed_at once the row is no longer `proposed`.
   The agent may create no decision directly (`create: role:owner`), only through the function.
3. **Decide.** The owner signs in to the hub and presses Approve or Reject on a `DecisionCard`, placed on two pages
   (*Today*: what waits, with a note field; *Decisions*: everything, with the evidence). The card writes
   `status` and `decided_by` (and the note) to the row.
4. **Act.** Nothing happens on approval. On a later run the review sees `approved` rows, carries them out, and marks
   them `done`. The action itself is not gated: the agent's role may update `ventures` directly (only the ingest key
   is frozen), so "approve first" was a convention the agent kept, not a rule the backend kept.
5. **Telegram.** It does **not** reach hub decisions: its README says the daily summary shows "Decisions waiting" and
   approving them "is still done in the hub dashboard". Telegram has its own decisions, kept in files
   (`state/decisions/D*.json`, kinds spend, account, publish, contact, outreach, build, mail, letter), with Approve /
   Reject / Ask buttons, only the owner's tap counting, `expired`, `superseded`, a 10-second Undo on mail, and an
   approval bound to a hash of what he was shown (refused if it changed).

### 8.2 The same flow on `propose` (the fixture)

One callable workflow, `propose-decision`: `validate` (the function's checks) → `find-records` the venture (stop with a
sentence when there is none) → **`propose`** (title, reason, the values, `editable: proposal, amount, until`,
`deciders: ["owner"]`) → on `approved`: log it, then `switch` on the kind to stop the venture, move its shelf date or
record a spend, each with the **final** values. On `rejected`: log it. The rules give `functions.propose-decision`
`call: role:agent | role:owner` and `runAs: "system"`. They give the agent **no** write on `Venture`, `Spend` or
`DecisionLog`, so the action can only happen in a run a person approved.

| hand-built | on `propose` |
|---|---|
| `decisions` collection, `status` field | `_Proposal` (the system table) and the run that waits in it |
| `moves`: only owner approves or rejects | `deciders: ["owner"]`; others get 403; a full admin may decide too (PR2) |
| `frozen` fields once decided | the values are frozen when proposed; `editable` names what the person may change; "decided twice" is a 409 |
| `propose_decision` cloud function | the same checks as `validate` and `find-records` steps; the agent's key calls the workflow and gets a **202** |
| two pages with `DecisionCard` | the dashboard's *Waiting for you*, the kit's `makeProposals` for a page of the app's own, and MCP |
| `approved → done`, carried out later by the agent | the approved route does it in the same run; there is no "approved, not done" state to forget |
| the agent can change a venture itself | it cannot: the rules refuse it, and the run acts as the app only after a decision (graded with a mutant) |
| the history is the `decisions` rows | the `_Proposal` rows (deciders only) **plus** a `DecisionLog` the workflow writes, for the app's pages and the agent |

### 8.3 What the hand-built pattern had that `propose` lacks (ranked)

Size: **S** is a day or less, **M** a few days, **L** a phase task or more. Each gap was measured with `propose` where a test can show it, and
read from the code otherwise.

| # | gap | evidence | size | the way round it today |
|---|---|---|---|---|
| **G4** | **Closed 2026-12-22 by [P144](../phase-144-approvals-from-a-chat-app/README.md) CHA-005.** **The dashboard inbox opens to `approver` only, whatever the proposals' `deciders` say.** A person whose role is `owner` (the Money Printer's whole model) decides by route, kit and key, but `/_admin/login` refuses them (401) | measured: test and workerd, with a control (the same person added to `approver` gets in and sees the inbox) | S | put the owner in `approver` too, or name `approver` in `deciders` (ruling PR9) |
| **G1** | **Nobody is told a proposal is waiting.** Money Printer pushes a card to Telegram and lists what waits in the daily summary. A run ends at `propose`, so no later step can send the proposal's id | read: the run ends at the step (`propose.ts` `suspend`). PIL-008 lists email | M | the caller has the id from the 202 and can send it itself. The kit can poll `waiting()` |
| **G6** | **Closed 2026-12-22 by [P144](../phase-144-approvals-from-a-chat-app/README.md) CHA-003, for whoever asked. A key bound to nobody still reads nothing.** **The proposer cannot read its own proposal's outcome.** The agent's key gets 403 on `GET /proposals/:id` (it is not a decider). Money Printer's agent reads `decisions` | measured: test and workerd | S | the workflow writes its own log (`DecisionLog`) on both routes, which the agent may read |
| **G5** | **No "one waiting per subject", and no superseding.** Money Printer's gate refuses a second proposal of a kind for a venture while one waits, and Telegram marks an older card `superseded`. A workflow cannot list `_Proposal` (no step reads it), so it cannot refuse a duplicate | read | S–M | keep a "waiting" row in an app collection and check it before `propose` (racy without a unique index) |
| **G3** | **No expiry.** Telegram decisions become `expired` (and settle when the thing was done elsewhere). A proposal waits forever | read. PIL-008's *decide by* | S–M | an admin rejects it from MCP or the dashboard |
| **G2** | **No "Ask".** Telegram's third button opens a conversation (`asking → answered`), and the worker resumes with the answer. `propose` knows approve, edit and reject only | read | M | reject with a note, and the agent proposes again |
| **G7** | **The inbox cannot be filtered by subject.** Money Printer's *Venture* page shows that venture's decisions. `/proposals` filters by status only, and `_Proposal` is closed to the data routes | read (`ProposalService.list`) | S | the app's `DecisionLog`, queried like any collection |
| **G9** | **No batch decision.** One POST per proposal, and the dashboard has no multi-select. (Money Printer's *hub* decides one at a time too. Its outreach batches drafts into one decision, which `propose` already handles as a list value) | read | S | a loop over `decide` in the kit or MCP |
| **G8** | **No Undo after Approve.** Telegram's mail gives 10 seconds to undo. The approved route runs at once | read | M–L | none. Put a second `propose` before anything irreversible |
| **G10** | **Approving from a chat.** The *decide* half exists: a key bound to the owner decides as the owner (measured, test and workerd). What is missing is G1 plus a decide link a chat bot can carry | measured (the half that exists) | S, after G1 | a bot holding an owner-bound key, kept outside the app |

What `propose` has that the hand-built pattern lacked: the action is gated, not only the record (the agent cannot act
alone). There is no "approved but not done" state. Restarts are survived (the run's continuation is in the row). The
decision finishes the definition it started with (PR1). Every decision and refusal is in the audit trail with the person's id. There is
one inbox for the dashboard, the kit and MCP. And the binding Money Printer made with a hash, *approve what you were
shown*, holds by construction: the values are frozen in the proposal when it is written.

### 8.4 A migration note for Money Printer's own session (not done here)

1. In `hub/`, write one callable workflow per proposing function (`propose-decision`, `propose-experiment`) shaped
   like the fixture's `propose-decision.workflow.json`: the function's checks as `validate`, the venture as
   `find-records`, then `propose` with `deciders: ["owner"]` and `editable` set to what Richard may change (for
   example `proposal`; never `venture` or `evidence`). The approved route does what the review does today on
   `approved` (pause or stop a venture, move a date) and writes a log row. The rejected route writes a log row only.
2. In `nodegx.security.json`, give the new functions `call: ["role:agent", "role:owner"]` and `runAs: "system"`, and
   take `update` on `ventures` (and any table an approved route writes) away from `role:agent`. Until then, the agent can still act without a decision.
3. Put Richard in `approver` as well as `owner` (gap G4), or the dashboard inbox stays shut to him. (Not needed since P144, while something waits for `owner`.)
4. Point `portfolio/post.py` at `POST /functions/propose-decision` and expect a 202 (`waiting.proposalId`). Keep its weekly gate (gap G5).
   Have the review read outcomes from the log collection, not from `decisions.status` (gap G6).
5. Replace `DecisionCard`'s writes with the kit's `makeProposals` (approve / edit / reject), or send Richard to the
   dashboard's *Waiting for you*. Retire the `decisions.onlyWhile` rules once no page writes `status`.
6. Telegram is unchanged by this: hub decisions were never approved there. Pushing them there is gap G1.
7. Migrate the history once: existing `decisions` rows stay readable as the log. Only new proposals go through `propose`.

### 8.5 Rulings Richard owes (PIL-007)

| # | question | recommendation | why |
|---|---|---|---|
| PR9 | Who sees the dashboard's *Waiting for you*: `approver` only (today), or **anyone in a role some waiting proposal's `deciders` names**? | the second | an app that names its own deciders (`owner`, `editor`) otherwise has deciders who cannot open the inbox; G4 is S |
| PR10 | May **the caller that started a run read** (not decide) the proposal it waits on? | yes | the agent that proposes has to learn the outcome; today it needs a log collection of the app's own (G6, S) |
| PR11 | May a decision be made **in the person's own app**, not only in the back office? And should a NodeGX *page* get a node for it? | plain code: yes, built (`@nodegx/client` `proposals`, session 3); a page's node: not built | the routes always took a person's session and the backend still decides who may; a node is its own task (ports, node-spec, the MCP's catalogue, the export's copy) |
