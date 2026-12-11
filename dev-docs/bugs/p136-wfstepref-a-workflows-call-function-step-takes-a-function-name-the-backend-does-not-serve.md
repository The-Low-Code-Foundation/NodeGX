---
id: P136-WFSTEPREF
title: A workflow's call-function step takes a function name the backend does not serve, says nothing, and fails at its first run
status: fixed
commit: c9e3749d6
severity: medium
area: "noodl-mcp `create_backend_workflow` / `update_backend_workflow` (`src/tools/backendTools.ts`): a `call-function` or `for-each` step's `ref` is written as sent; the trigger tools already read a function name against what the backend serves (`backend/functionTarget.ts`, P127-BKO006-TRIGGERNAME)"
found: "P127-BKO006-TRIGGERNAME's own fix note (\"A workflow's call-function step is not checked here\"); named as a row by the overnight orchestrator, 2026-12-11; the file written by overnight n2 on re-measuring"
evidence: "MEASURED 2026-12-11 at backend-first b5241e958 against the built backend: `create_backend_workflow` with one step `{kind:'call-function', ref:'Weekly Digest'}` and no such function answers the stored workflow with no warning; `run_backend_workflow` then fails the step with 'Step target function \"Weekly Digest\" not found on this backend' (`nodegx-backend/src/workflow/StepExecutor.ts:255`). A function is served under its folder (`Cloud Functions/Weekly Digest`), so the short name an agent writes is exactly the one that fails."
kit: mcp
regression: packages/noodl-mcp/tests/p136WorkflowStepRef.test.ts
---

The step and the trigger name a function the same way, and the backend looks both up by the served name. The trigger
tools resolve the short name (and the deploy answer's `/#__cloud__/…` spelling) to the served one, refuse a name two
functions end with, and warn on a name nothing serves. The workflow tools did none of that, so the same mistake the
book club's agent made on a trigger lands silently in a workflow and surfaces only at the first run.

**Fixed.** c9e3749d6: `create_backend_workflow` / `update_backend_workflow` read each `call-function` / `for-each` (and stored `retry`) step's `ref` with the trigger's rule (`checkStepFunctionRefs` in `backend/functionTarget.ts`). A short name becomes the served one (`stepRefsResolved`), a name two functions end with is refused before anything is written, a name nothing serves is kept with a warning appended to the backend's own `warnings`. Proposals carry the same notes. Spec: 4 pure + 1 live (the warning arrives with the write; the run then fails that step as the warning says).
