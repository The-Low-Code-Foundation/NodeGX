---
id: GH43-MCPCONSISTENCY
title: A response field sent back as an argument was refused, plan operation ids did not follow the returned order, and a plan's update had to re-send the whole graph
status: fixed
severity: medium
area: mcp / argument names, `create_plan`, `stage_plan_operation`, `update_component` (`packages/noodl-mcp/src/tools/argumentAliases.ts`, `planTools.ts`, `author.ts`)
found: GitHub issue #43 (The-Low-Code-Foundation/NodeGX), external report; spec P84 FLD-014 (2026-09-09); re-measured on cline-dev 2026-12-03
evidence: dev-docs/tasks-archive/phase-84-the-defects-the-field-report-found/FLD-014-THE-MCP-SURFACE-STOPS-COSTING-A-ROUND-TRIP.md; packages/noodl-mcp/tests/fld014RoundTrip.test.ts (12 of 14 red against the unfixed source, 14/14 green after)
kit: mcp
regression: packages/noodl-mcp/tests/fld014RoundTrip.test.ts
commit: 24d1bd335
---

**What the reporter saw.** Writing a client against `noodl-mcp`, four calls failed:

1. `create_plan` answers `planId`, the arguments say `plan_id`; the client read `plan_id` and died after the plan
   existed.
2. An update sent first came back as `op-1` after the creates, so staging by position staged the wrong operation.
   Nothing said the list is reordered.
3. `stage_plan_operation` took only the full graph, so changing one padding value meant re-sending all 101 nodes.
4. `update_node` keeps `parameters` beside `set`, not inside it.

**Re-measured 2026-12-03, nothing of FLD-014 had landed.** Worse than the issue said: the same field is spelled two
ways in one call (`visual_roots` in, `visualRoots` out; `allow_unknown_types` / `allowUnknownTypes`), and since P109-S12
a response field sent back was refused (`did you mean "visual_roots"?`). And the backend tools' arguments are camelCase
while the rest are snake_case, so "every parameter is snake_case" was never true.

**The fix (one commit, `packages/noodl-mcp`).**
- Any top-level argument that differs from a declared one only in case and underscores is taken as that argument, on
  both doors (`tools/call` and `call_tool`): `planId` → `plan_id`, `visualRoots` → `visual_roots`, `role_name` →
  `roleName`. 154 such spellings across 88 tools, 113 of them snake_case spellings of camelCase keys (mostly the
  backend's). Sending both spellings is still refused. Nothing is added to any advertised schema: the resident surface
  was at 0 tokens free (8,280 / 8,280) before and after.
- `update_component`'s `set.visualRoots` is `set.visual_roots`.
- `create_plan` answers `plan_id` beside `planId`; each operation carries `submittedIndex`, and the note says the list
  is sorted by kind and that `op-N` is the Nth operation sent. Ids are not renumbered (a client keying by index keeps
  working).
- `stage_plan_operation` takes `update_component`'s `operations` for an update, through the same function
  (`applyOperationBatch`); a create sent `operations` is refused with the reason (no graph exists to change).
- `update_node` takes `parameters` inside `set` too; a parameter named in both places is refused by name.

Nothing was removed: every old spelling still works, asserted.
