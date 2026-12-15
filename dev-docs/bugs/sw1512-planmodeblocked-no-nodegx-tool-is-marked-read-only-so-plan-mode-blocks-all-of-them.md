---
id: SW1512-PLANMODEBLOCKED
title: "No NodeGX tool carries `readOnlyHint`, so Claude Code's plan mode refuses even open_project and read_graph and Claude plans from raw files"
status: open
severity: medium
kit: mcp
area: mcp / tool annotations (no `annotations` anywhere in `packages/noodl-mcp/src`)
found: NodeGX YouTube Shorts week (hiveclip session, real `claude -p` builds on a copy of the habit tracker, @nodegx/mcp 0.2.15, @nodegx/studio 0.2.1), filed 2026-12-15
evidence: hiveclip/tutorials/clients/nodegx/build/wk-c/turn1.json (`permission_denials`: `mcp__nodegx__open_project`)
---
What a person sees: in plan mode Claude says "Opening it counts as an action, and plan mode blocks actions", and plans
from the project's raw JSON files, without read_graph, get_component or any other NodeGX reading tool. The guide
teaches plan mode ("read the plan before you say yes"), so the plan people are told to read is built without NodeGX.

Why: measured 2026-12-15, `grep -rn "readOnly\|annotations:" packages/noodl-mcp/src` finds no tool annotation. A
host that lets only read-only tools run in plan mode has nothing to go on.

Fix: annotate the reading tools `readOnlyHint: true` (list_projects, open_project's binding, read_graph, get_*,
list_*, search_project, validate_*, render_report; check drive_page and render_report write nothing to the project),
and the destructive ones `destructiveHint`. Then re-run a plan-mode turn. `call_tool` itself can't be read-only, so
the reading tools a plan needs must be advertised directly once a project is bound.
