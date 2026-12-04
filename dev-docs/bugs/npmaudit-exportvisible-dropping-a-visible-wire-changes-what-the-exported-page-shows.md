---
id: NPMAUDIT-EXPORTVISIBLE
title: Dropping a visible wire changes what the exported page shows
status: open
severity: medium
area: export / visible
found: NPMAUDIT stranger audit of the published packages, 2026-10-23
evidence: dev-docs/reviews/npm-stranger-audit-2026-10-23.md
---

In the same export, the dropped `visible` wire makes 'You have clicked at least once.' show from the start: behaviour changed, while `EXPORT-REPORT.md` says 'Nothing here was translated wrongly — it was left out'. Fix: a refused `visible` binding should export hidden (or the report should say the default differs).

**2026-12-03, overnight (NPMAUDIT-EXPORTDEADCOUNTER's fix): the example's case is gone, the general one is not.** In
`var-click-counter` the hint's `visible` is fed by the Boolean that Set latches, and that Boolean now translates
(`useState<boolean>(false)`, `setHasClicked(true)` on the press, the hint `hiddenKeepSpace` until then), so the exported
page hides the hint until the first press, as the runtime does
(`packages/nodegx-export/tests/the-mcp-examples-export.test.ts` A2, A5). A `visible` wire the export still refuses now
carries a `TODO(export)` marker on the element (pass 6 files every unconsumed wire into `droppedWires`), but the element
still renders shown, and the report's "nothing was translated wrongly" sentence is unchanged. Still open for that: a
refused `visible` binding should export hidden, or the report should say the default differs.
