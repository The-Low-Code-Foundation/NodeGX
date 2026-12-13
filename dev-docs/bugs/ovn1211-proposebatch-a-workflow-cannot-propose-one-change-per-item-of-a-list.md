---
id: OVN1211-PROPOSEBATCH
title: A weekly review that suggests several changes has no shape with `propose`: the step stops the whole run once, `for-each` runs only cloud functions, and `run-workflow` refuses a `propose` inside it
status: fixed
severity: high
kit: backend
area: backend / workflow steps (`packages/nodegx-backend/src/workflow/steps/kinds.ts`: `propose`, `for-each`, `run-workflow`)
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
commit: 01621815b
regression: packages/nodegx-backend/tests/ovn1211-propose-per-row.test.ts "OVN1211"
---

What a person sees: nothing directly; the agent decides the person-in-the-loop step does not fit and builds its
own (OVN1211-PROPOSEUNTAUGHT). The stranger's words: "NodeGX has a built-in approval step with its own inbox. It can't
run once per item in a list."

Measured in the source: `propose` ends the run `waiting` (one continuation per run); `for-each` "invokes a cloud
function once per item" (`kinds.ts` 'for-each', "Iterating an arbitrary SUB-DAG is deferred"); `propose`'s own note:
"Not inside a reusable piece (`run-workflow`)". So "look at every product, propose a new price for each that needs
one" is not one workflow. The shapes that work today (write one row per suggestion, and a row-change trigger runs a
workflow per row whose first step is `propose`; or the weekly run calls a callable workflow per item over HTTP) are
not written anywhere an agent reads.

Reproduce: try to author it: a `find-records` → `for-each` whose per-item unit proposes. There is no per-item unit
that may contain `propose`.

Fix, two sizes: (a) teach the row-per-item + trigger shape in the step's `whenToUse` and the skill (verify first that
a row-change trigger may target a workflow with a `propose` step and that the resumed run keeps the row); (b) a
`for-each` mode whose per-item unit is a workflow, each item suspending on its own proposal. (a) is a session; (b) is a
ruling for Richard (P139 PIL-008 lists follow-ups and not this one).

**Fixed in n5-stranger-fixes (01621815b, 2026-12-11).** Ruling taken overnight (recommendation a, no engine change; reversible): the shape that already works is taught. The review writes one row per suggestion; a row-change trigger on that table's `create` starts a small workflow per row whose first step is `propose`; its `approved` route makes the change. The step catalog's `propose` notes say it (MANY THINGS TO ASK ABOUT), and both skills show it. The spec proves it on a real backend, including the part a reader cannot see: three rows written in one review run, and three written at the same moment by separate calls, each get their own proposal (the change trigger's loop guard drops none).
