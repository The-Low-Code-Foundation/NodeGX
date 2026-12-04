# BOS-002 — A workflow a signed-in person can call

**Phase:** [137](README.md) · **Kind:** product (backend, MCP, Studio's one line) · **Depends on:** none · **State:** 📋
scoped.

## 1. What is missing

Plain code needs server logic: "submit my score and keep my best", "book this slot if it is free". On a NodeGX backend
that logic is either a graph cloud function or a workflow. A plain-code caller can reach only the graph:

- `POST /functions/<name>` runs a cloud function: `WorkflowRunner.hasFunction` (`src/workflow/WorkflowRunner.ts:1065`)
  looks for a graph's Request node and nothing else.
- A workflow (P132's no-code steps in `nodegx.automations.json`) starts from outside only by a **webhook** with a
  shared secret, `hmac-sha256`, `hmac-sha512` or `token` (`src/triggers/webhook.ts:68-83`), or by a **row change**.
  Neither runs as the person: a webhook has no session, and a row change runs as the system.

So a backend-only project with plain code needs graph functions, and a graph function needs the editor's bundler to
deploy, which is the GPL code BOS-004 wants out of a backend-only deploy (audit §7).

## 2. Scope

- A workflow definition gains `callable: true` (or a `functions` entry naming it: decided in the first session, in the
  shape `kinds.ts` and `nodegx.automations.json` already use; a Studio-only shape is refused by P132's rule 1).
- `POST /functions/<name>` runs a callable workflow when no graph function has that name (a graph wins, and a name used
  by both is a write-time error, so it is never ambiguous). The body is the run's input (`body.*`), the signed-in
  person is the run's caller, and the answer is the run's `return` step, as `{ result }`.
- The run is the caller's: `nodegx.security.json`'s `functions` rule for that name (who may call, rate limit) applies
  exactly as to a graph function, and its record steps act **as the caller** by default, so a player's
  `create-record` is refused where the player's own create would be. A step may say `as: "system"`, which needs the
  workflow's own rule to say so (the same opt-in a graph function's "run as system" has today; first session reads
  how DEF-009 does it).
- The caller's id, roles and email are values a step can pick (`caller.id`, `caller.roles`), as P132 BWF-003's picker
  shows the trigger's fields.
- The MCP's `create_backend_workflow` and `update_backend_workflow` take the flag; the briefing says "a callable
  workflow is server logic plain code can call; prefer it to a graph function in a backend-only project".
- Studio's Backend tab shows "Callable by the app" on the workflow's first card (P132 BWF-010's place for what starts
  it). One line; the form is generated from the field (P132 rule 2).

## 3. Acceptance criteria

1. A callable workflow (`find-records` the caller's best score, `branch`, `update-record`, `return`) runs through
   `POST /functions/<name>` with a session; the answer is its `return`.
2. Its `functions` rule refuses a signed-out caller and a key not scoped to it, with the same codes a graph function
   gets (`tests/security-enforcement.test.ts`'s cases, rerun against a workflow).
3. A record step acts as the caller: the same workflow called by another player cannot change the first player's row.
4. A name used by a graph and a workflow is refused at write time, in words naming both.
5. `@nodegx/client`'s `functions.call` reaches it unchanged (BOS-001's spec gains one case).
6. Mutants: the dispatch ignoring `callable` (every workflow callable), the rule not applied, the run as system by
   default. Each turns a test red.

## 4. Gates

`nice -n 19 npx jest --runInBand` over `tests/workflow-*.test.ts`, `tests/security-*.test.ts`,
`tests/triggers-*.test.ts` and the new spec in `packages/nodegx-backend`; `noodl-mcp`'s tool-surface and budget specs
(`tests/toolDisclosure.test.ts`: the budget is not raised); Studio's `check:editor` for the one line.
