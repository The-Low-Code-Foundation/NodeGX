---
id: CI1203-MCPD28GONE
title: "def018-def020-layout-drive's D28 arm measures no overlap: a contentSize button inside an autoFit Columns no longer draws across its neighbour"
status: fixed
severity: low
area: test — packages/noodl-mcp/tests/def018-def020-layout-drive.test.ts:208 (P78 D28 / DEF-018)
found: overnight mcp attribution, 2026-12-03
evidence: "full noodl-mcp run at 2592d8cce, 2026-12-03 07:35: D28 'Expected: > 0, Received: 0' overlaps; its CONTROL arms pass. Also red in the CI1203-UNREACHED run before tonight's mcp-touching commits. Not run at an older commit (a scratch worktree has no viewer bundle)"
kit: mcp
commit: 87b1e04e5
regression: packages/noodl-mcp/tests/def018-def020-layout-drive.test.ts
---

The drive pins the defect (overlap > 0) and the defect is gone at HEAD, so the arm is red. Read which change made
Columns stop overlapping (a Columns or contentSize change in the runtime since 2026-08-30) before choosing: if D28 was
fixed, flip the arm to assert no overlap and close D28 with that commit; if the probe no longer builds the shape, fix the
probe.

Fixed 2026-12-03 at 87b1e04e5: D28 is NOT fixed; the probe stopped building its shape. 73d7696ec (2026-10-09, P107-C134) made Auto Fit draw no more columns than children, so at 1280 px five buttons got five 243 px columns, wider than any label (measured: buttons 169-201 px, no overlap). The drive now puts both arms in a 700 px band (five 127 px columns): a label wraps to its column, but 'Announcements' cannot, and the first button draws 14.9 px across its neighbour; the inColumn control does not overlap. 5/5 alone. The runtime defect (a contentSize child wider than its column is not clipped) stays as DEF-018 had it.
