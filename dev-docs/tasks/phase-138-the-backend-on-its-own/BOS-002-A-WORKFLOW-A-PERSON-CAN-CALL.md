# BOS-002 — A workflow a signed-in person can call

**Phase:** [138](README.md) · **Kind:** product (backend, MCP, Studio's one line) · **Depends on:** none · **State:** ✅
AC1–AC6 met (session 2, §5); left: Studio's one line (its own repo) and the picker's `caller.*` fields.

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

## 5. Session 2 (2026-12-11, worktree `s2-backend-alone`, commit `6bc5b2c3a`)

**The shape, decided here** (the scope left it to the first session): `callable: true` on the workflow definition, in
`nodegx.automations.json` as in `kinds.ts`'s `WorkflowDefinition` (the editor's copy of the automations whitelist,
`project-automations.js`, carries it too, or a save from the editor would drop it). **"Run as system" is the
function's rule, not a step's:** `functions.<id>.runAs: "system"` in `nodegx.security.json`, the opt-in a graph
function already has (DEF-009), so one file says both who may call it and that it steps past the table rules. A
workflow saved with `callable: true` and `ignorePrivacyRules: true` is refused, in words naming that rule.

**How it runs:** `POST /functions/<name>` goes to a graph function when one of that name is deployed, else to a
callable workflow of that id (`HttpServer.runFunction` → `runCallableWorkflow`), after the same `checkFunctionCall`
gate and the same rate limit. The run is a `webhook`-typed run whose payload holds `body` and `caller` (`id`, `roles`,
`email`); its record steps send the caller's session (a key's acting session for a key), so the table rules decide as
for the caller's own request; a `call-function` step and a `run-workflow` piece hand the caller on. A success answers
`200 { result }` (the `return` step); a failed run answers **400** `{ error, executionId }`, the failed step's own
words (504 when it timed out). Both of those are choices to confirm (README §9).

**AC4, both ways:** the registry refuses a callable workflow whose id is a deployed function (naming the bundle), and
the runner refuses to deploy a bundle declaring a function named like a callable workflow (`conflict: true`).

**The MCP:** `create_backend_workflow` / `update_backend_workflow` take `callable` (described as server logic plain code
calls with `@nodegx/client`'s `functions.call`, under `functions.<id>`, "prefer it to a graph function"). The surface
stays at 8,280 / 8,280 tokens (`toolDisclosure.test.ts` 18/18). BOS-003's backend-only briefing names it.

**Graded:** `tests/bos-002-callable-workflow.test.ts` 9/9 (AC1 the best-score workflow; AC2 a signed-out caller and a
key not scoped to it get the graph function's codes; AC3 another player can't change the first's row through the
workflow; AC4; AC5 through `@nodegx/client`; a `runAs: "system"` reset; the rate limit; a non-callable workflow is
404). Mutants, each red: callable ignored (AC6 red), the gate skipped for a workflow (AC2 red), the run as system by
default (AC1 and AC3 red). Gates: `workflow-*`, `security-*`, `triggers-*`, `p132-*` 32 suites 517/517; `tsc --noEmit`
clean. **On workerd too:** `worker-arm.mjs` calls `submit-score` on the backend-only fixture (first, kept, raised).

**Left:** Studio's "Callable by the app" line is in the `nodegx-studio` repo (not this checkout), so it waits for a
Studio session. The workflow picker showing `caller.id` / `caller.roles` / `caller.email` (P132 BWF-003's place) is
not done: the values work, the picker does not list them.

