---
id: CI1222-RENDERUNNAMED
title: render_report draws the start page for every page of a project whose Router has no name
status: fixed
commit: ee67d46d3
severity: medium
area: mcp / render_report (`scripts/devtools/render-from-disk.js`, the page index it builds)
found: CI run 51123031668, 2026-12-22 (the first run whose package tests reached `npm run test:main`)
evidence: "tests-unit/el-009/kit-renders-on-page-three.test.ts: `--page deep` measured 1 text, \"The start page draws its own text.\"; the same fixture with the Router named Main measured page three's 2 texts; naming the page `middle`, format 5 and path URLs changed nothing"
kit: mcp
regression: packages/noodl-editor/tests-unit/el-009/kit-renders-on-page-three.test.ts
---

An agent that checks its work with `render_report` on a project whose Router was left unnamed was shown the start page under
every page's name, and a blank page passed as fine. The app itself was right: P109-S18-UNNAMEDROUTER (ruled 2026-10-08, "The
deployed app treats an unnamed Router as Main") changed the exporter's index and the runtime at 86d00461a. This harness builds
its own copy of that index and was not changed with them, so the runtime looked for `Main` and found nothing.

Fixed: the harness names an unnamed Router `Main` too.
