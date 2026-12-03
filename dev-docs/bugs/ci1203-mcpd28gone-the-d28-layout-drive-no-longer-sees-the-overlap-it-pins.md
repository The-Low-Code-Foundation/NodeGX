---
id: CI1203-MCPD28GONE
title: "def018-def020-layout-drive's D28 arm measures no overlap: a contentSize button inside an autoFit Columns no longer draws across its neighbour"
status: open
severity: low
area: test — packages/noodl-mcp/tests/def018-def020-layout-drive.test.ts:208 (P78 D28 / DEF-018)
found: overnight mcp attribution, 2026-12-03
evidence: "full noodl-mcp run at 2592d8cce, 2026-12-03 07:35: D28 'Expected: > 0, Received: 0' overlaps; its CONTROL arms pass. Also red in the CI1203-UNREACHED run before tonight's mcp-touching commits. Not run at an older commit (a scratch worktree has no viewer bundle)"
kit: mcp
---

The drive pins the defect (overlap > 0) and the defect is gone at HEAD, so the arm is red. Read which change made
Columns stop overlapping (a Columns or contentSize change in the runtime since 2026-08-30) before choosing: if D28 was
fixed, flip the arm to assert no overlap and close D28 with that commit; if the probe no longer builds the shape, fix the
probe.
