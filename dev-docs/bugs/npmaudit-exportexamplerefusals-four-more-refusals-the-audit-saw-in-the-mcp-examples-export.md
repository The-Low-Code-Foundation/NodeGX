---
id: NPMAUDIT-EXPORTEXAMPLEREFUSALS
title: Four more refusals the npm audit saw when exporting the MCP's examples (Array Map, a persisted Global Store, a Receive Event refetch with an empty body, Static Data → Filter → Map into For Each)
status: open
severity: medium
area: export / Array Map, Global Store, Receive Event, Static Data + Array Filter + Array Map into For Each
found: NPMAUDIT stranger audit of the published packages, 2026-10-23 — split out on 2026-12-03 from NPMAUDIT-EXPORTQUERYFIELD's "Also:" line when that row's own defect (the card's `title`) was fixed
evidence: dev-docs/reviews/npm-stranger-audit-2026-10-23.md; NOT re-measured on 2026-12-03 — read each as the audit's claim about `@nodegx/export@0.2.5` until it is
---

NPMAUDIT-EXPORTQUERYFIELD carried four more observations from exporting the MCP's examples. They are not the card's
missing `title`, which is fixed, so they are kept here rather than closed with it:

1. Array Map has "no rule yet".
2. A Global Store with persist is refused.
3. A Receive Event → refetch handler exports with an empty body. This one changes behaviour silently, so do it first.
4. A Static Data → Filter → Map chain into a For Each is deferred to "EXP-003".

First step: re-measure each on the current source, exporting the examples with
`packages/nodegx-export/tests/helpers/mcp-example-desk.ts` (`writeExampleDesk(id)`), and write down which example
carries which shape. Then split any that still reproduce into their own rows.
