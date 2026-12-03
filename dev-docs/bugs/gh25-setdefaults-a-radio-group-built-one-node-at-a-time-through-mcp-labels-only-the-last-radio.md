---
id: GH25-SETDEFAULTS
title: A radio group an agent builds one node at a time through MCP labels only the last radio
status: fixed
severity: medium
area: mcp / update_component `set` door, stage_plan_operation update (`packages/noodl-mcp/src/tools/author.ts` `withCreationDefaults`)
found: GitHub issue #25 (The-Low-Code-Foundation/NodeGX), external report; registered as P84 N3 (and N4) in dev-docs/tasks-archive/phase-84-the-defects-the-field-report-found/DEFECTS-THE-FIELD-REPORT-FOUND.md; re-measured on cline-dev 2026-12-03
evidence: packages/noodl-mcp/tests/gh25SetKeepsCreationDefaults.test.ts (3 of 4 red before the fix, the operations-door control green)
commit: 9526642d9
kit: mcp
regression: packages/noodl-mcp/tests/gh25SetKeepsCreationDefaults.test.ts "three radios added one `set` at a time are all still labelled"
---

**What a person saw.** An agent built a Radio Button Group through the MCP server, adding one radio per
`update_component` call. The app and the React export showed a clickable label on the last radio only; the first
two were bare `<input>`s.

**Why.** It was never the exporter (its label branch is per node; `emit/component.ts`). `useLabel: true` is a DEF-025
creation default the server adds when a checkbox or radio is first placed (`newNodeSeed.ts`). The `set` door carries
the whole graph on every call and rightly skips creation defaults for ids the component already holds, but it then
replaces the stored node with the client's copy. The client's radio 1 never had the `useLabel` the server added, so
every re-send stripped it from every node except the newest. The plan door's staged update did the same. Every
creation default in the product was exposed, not just labels.

**Measured 2026-12-03.** `tests/gh25SetKeepsCreationDefaults.test.ts` before the fix: radio 1 `useLabel` undefined
after three incremental `set` calls; same through the plan door.

**The rule (fix).** On a re-send, an existing node keeps a server-held creation-default parameter only when the
client's copy omits that key entirely AND the stored value still equals the creation default (and the node's type is
unchanged). A client that sends the key with any value wins, so `useLabel: false` stays false. A stored value that is
not the default (a person unticked it) is never carried. The `set` door has no null-means-unset convention; a
deliberate removal goes through `update_node`'s `unset_parameters` (still works, tested) or by sending the value
wanted. The register (N3) named the defect but no rule; this one is the one the issue's maintainer analysis implied.

**N4 closed with it.** `packages/nodegx-export/tests/visual-controls.test.ts` now asserts both radios in the fixture
group get their own `<label>` wrapper.
