---
id: CI1203-MCPFLD013
title: "fld013ExportReach (3 tests) pins Parse CSV as 'deferred', a 'stubbed' status, and more than 20 non-translated rows; the export translates them now"
status: fixed
severity: low
area: test — packages/noodl-mcp/tests/fld013ExportReach.test.ts:79, :121, :179 (FLD-013 AC1/AC2/AC3)
found: overnight mcp attribution, 2026-12-03
evidence: "`nice -n 19 npx jest --runInBand --json` in packages/noodl-mcp at 2592d8cce, 2026-12-03 07:35 (21 failed / 5138 passed in 14 files); the same file red at 82267fd2f~1 in a scratch worktree (not tonight's)"
kit: mcp
commit: d3d43dca4
regression: packages/noodl-mcp/tests/fld013ExportReach.test.ts
---

The export's coverage moved on purpose and this gate kept the old picture: Parse CSV has been translated since
fcf68a1c7 (2026-09-26, EXP-011 §75), no picker row is "stubbed" any more, and 17 rows (not >20) are not translated. The
badge test needs a type that still never exports (pick it from the ledger, not a literal), AC2's status set should be
the ledger's own statuses as they are, and AC3's floor the counted figure.

Fixed 2026-12-03 at d3d43dca4: test stale. The badge test picks its never-exporting type from the ledger (every one of the 25 `deferred` types is now deprecated or off the picker; no frontend picker row is deferred). AC2 asserts every status seen is an `ExportStatus` and that the three in use are reached (`stubbed` went with 469140246, Query Records reclassified). AC3's floor is 10 under a count of 17, all backend-only cloud nodes. 11/11 alone.
