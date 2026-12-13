---
id: W3SC-SHELFNAMEDNOTSHIPPED
title: The design guidance made "Call `list_library`" step 3 of every build, on a server from npm that has no such tool
status: fixed
severity: low
kit: mcp
area: mcp / `get_project_info` guidance (`packages/noodl-mcp/src/tools/read.ts`, `src/libraryShelf.ts`)
found: w3-stranger-cut, 2026-12-12, the visit-dashboard stranger (BOS-005 brief 3)
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md (the script brief)
commit: see `git log -- packages/noodl-mcp/tests/w3scShelfGuidance.test.ts` (w3-integration, 2026-12-12)
regression: packages/noodl-mcp/tests/w3scShelfGuidance.test.ts; packages/noodl-mcp/tests/own018NoLibrary.test.ts
---

What a person sees: nothing. Their AI coder followed the briefing, called `list_library({ query: "chart" })` and was
answered "This server has no tool named list_library", then built the chart from nodes.

Why: P112-OWN018-NOLIBRARY stopped registering the four shelf tools on a server with no library on disk (every
server from npm). The design doctrine, which is the editor's own text, still named them: the shelf as step 3,
`export_to_library` as step 4, and two paragraphs on why.

Fixed: a server with no library hands out the doctrine without those steps (`withoutShelfSteps`); in a checkout the
text is unchanged. Graded on the text and through `get_project_info` on a server with an empty library folder.
