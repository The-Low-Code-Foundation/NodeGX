# Phase 139 — A person in the loop

**Scoped:** 2026-12-11, from the backend audit's ranked item 1 ([`dev-docs/reviews/backend-audit-2026-12.md`](../../reviews/backend-audit-2026-12.md)
§5 "A person in the loop", §6 row 1), on branch `s1-propose-inbox` (off `backend-first`). Richard: *"launch all five"*
(2026-12-11). **State:** 🟡 building (session 1). **Prefix: `PIL`.** **Lane:** 9 (the backend), beside P138.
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
| PIL-004 | **The inbox**: a *Waiting for you* page in the dashboard (first in the nav), listing proposals with Approve / Edit / Reject; the page declares the roles that see it (`approver`) so P-s3's role-scoped dashboard can admit an approver | built s1 (admin sees it; an approver's way into `/_admin` is s3's) |
| PIL-005 | **The kit and MCP**: `listProposals` / `getProposal` / `decideProposal` in `@nodegx/backend-kit`; MCP tools to list and decide | see §7 |
| PIL-006 | **Graded on Node and workerd**: tests that start the real service over HTTP, and the same flow on the Worker under `wrangler dev --local`, including a restart between the proposal and the decision | see §7 |
| PIL-007 | **Money Printer's decision flow as a fixture** (nice to have): the hand-built status/`moves`/two-pages pattern rebuilt as one workflow with a `propose` step, in this repo only | not started |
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

## 7. Where it stands

Written by each session; the newest first.
