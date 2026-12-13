---
id: NPMAUDIT-COUNTS
title: The packages disagree about how many nodes and tools there are
status: fixed
commit: aaa5f2cb9
severity: low
area: docs / counts
found: NPMAUDIT stranger audit of the published packages, 2026-10-23
evidence: dev-docs/reviews/npm-stranger-audit-2026-10-23.md
regression: packages/nodegx-project-contract/tests/publishable.test.ts
---

Node types: 147 pickable / 180 in `node-catalog.json` / 163 reported by the preview runtime / 125 node specs / 'All 130 nodes' (export README) / '18 so far' and '86 specs' (node-spec README). Tools: 4 (mcp README) / 7 measured bootstrap / 89 (`--help`) / 115 measured. `@nodegx/project-contract` README says 'Two modules live here' over a four-row table and '`private: true` for now' though published. The shipped skill lists `nodegx.routes.json` and `nodegx.styles.json`, which a fresh project does not have. `render_report` cites 'README §2's WordPress-starter tell', a README that is not shipped. Fix: generate every count from the catalog at pack time.

**Fixed.** 2026-12-11 at aaa5f2cb9: re-measured, most counts were already gone (the MCP's --help counts from its manifest; the contract's README was rewritten in db120b946). Left were node-spec's "18 so far" (125 specs today) and the preview's "(14 specs)"; both now say where the number comes from. `publishable.js` refuses a bare count of node types, specs or tools in a kit README or description unless the line dates it as a measurement. Not touched: `renderVerdict.ts`'s "README §2" is a code comment, not output; the your-own-editor skill's table of files describes `nodegx.routes.json` / `nodegx.styles.json`, which a project may have.
