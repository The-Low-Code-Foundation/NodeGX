---
id: NPMAUDIT-EXPORTDEADCOUNTER
title: The canonical click counter exports as a dead page with no todo
status: fixed
commit: f5fbf6300
fixed: 2026-12-03, overnight: a Number or Boolean whose Set is wired and whose Value box is unticked exports as the latch; every refusal that remains leaves a TODO(export) marker; the README counts what was left out
severity: high
area: export / Number, Boolean, String Format
found: NPMAUDIT stranger audit of the published packages, 2026-10-23
evidence: dev-docs/reviews/npm-stranger-audit-2026-10-23.md
regression: packages/nodegx-export/tests/the-mcp-examples-export.test.ts "§A NPMAUDIT-EXPORTDEADCOUNTER" A1–A7 and "§B a refusal that remains leaves a TODO(export)" B1–B5
---

`nodegx export` (`@nodegx/export@0.2.5`) of the MCP's own `var-click-counter` example produces `ClickCounter.tsx` with every bit of logic dropped (Number/Boolean Set refused, String Format dropped as 'not a literal') and no `TODO(export)` marker in the file; the button does nothing. The generated README says 'All 130 nodes you can place export today' beside 13–23 refusals on six small examples; nodegx.io says every picker node exports. Fix: a TODO marker wherever a refusal lands, and the claim generated from the refusal count.

**Fixed 2026-12-03 (f5fbf6300).** Re-measured on the current source first. The example has an Expression where the
audit saw a String Format, and the export refused the Number, the Boolean and the Expression, dropped six wires,
left no marker, and printed "All 130 nodes you can place export today". Now:
- **The counter.** A value Variable whose Set is wired and whose Value is unticked is a state row that the press
  writes with what Value last held, cast as `variablebase.setValueTo` casts it. The Expression collapses into the
  press. The exported React app reads 0, 1, 2, 3 press by press, the same as the runtime arm. The hint is hidden
  until the first press.
- **Markers.** Every wire the export leaves out puts a `TODO(export)` marker on the element at each end.
- **The README.** It says "This export left N things out — `EXPORT-REPORT.md` lists each one", counted from the
  report (`leftOutCountOf`), or "left nothing out".
- **Still refused.** With Value ticked, the node is refused by name, because Set is additive there.
- **Not fixed here.** The example itself loops in the runtime when its box reads ticked: NPMAUDIT-COUNTERLOOPS. The
  nodegx.io sentence "every picker node exports" is the site's, and is not changed here.
