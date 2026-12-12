---
id: N2-BST006GOLDEN74
title: The bound briefing's captures say "Its 69 tools", backend-first's server says 74, so BST-006 and SBR-013 are red
status: fixed
commit: 35c4e88b2
phase: P132
severity: low
area: packages/noodl-mcp / tests/instructions.test.ts, tests/sbr013Doctrine.test.ts, tests/fixtures/boundInstructions.{deferred,readOnly}.txt
found: the full noodl-mcp suite in the n2-kit-mcp-bugs worktree (backend-first b5241e958 + this branch), overnight 2026-12-11
evidence: "BST-006 — the bound briefing is unchanged, character for character › deferred mode matches the pre-move capture" and "› readOnly mode …", and "SBR-013 §1 — the briefing states the order › did not grow the briefing to say it": expected "Its 69 tools are not advertised yet", received "Its 74 tools"
regression: packages/noodl-mcp/tests/instructions.test.ts
---

The third time this capture has fallen behind: P112-OWN026-BRIEFINGGOLDEN (65), P132-BST006GOLDEN (67 → 68 → 69,
fixed 3e8f78097 on 2026-12-03), and now 69 → 74.

The count is derived from the backend tool group. The five added since 3e8f78097 all came in on 2026-12-11 into
`backend-first`: `set_backoffice_access` and `get_backoffice_access` (c81d9bd42, P140), `list_backend_inbox` and
`decide_backend_inbox` (66b9a2f7d, P139 PIL-005), `where_do_people_get_stuck` (e4d2e51cb, P137 S1). None of those
commits moved the captures, though the capture file's header asks for that.

Not caused by n2-kit-mcp-bugs: that branch registers no tool (`git diff b5241e958..HEAD -- packages/noodl-mcp/src`
has no added tool registration).

Not done: making the count a placeholder in the capture, so a new backend tool stops reddening a briefing check by
design. Three recurrences say it's worth it, but it weakens "character for character", so it's a call for whoever owns
BST-006.

**Fixed.** 2026-12-11 at 35c4e88b2: both captures say 74, substituting only the number. instructions + sbr013Doctrine 30/30; in the full suite just before, 3 red (2 + 1). Still open as an idea: a placeholder for the count.
