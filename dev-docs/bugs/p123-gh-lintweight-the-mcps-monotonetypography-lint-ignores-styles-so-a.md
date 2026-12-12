---
id: P123-GH-LINTWEIGHT
title: The MCP's monotone-typography lint ignores styles, so a page whose weights come from styles is called unstyled
status: fixed
commit: 1e6392682
severity: low
kit: mcp
regression: packages/noodl-mcp/tests/p123LintWeight.test.ts
area: noodl-mcp / validation monotone-typography
found: STU-091 Greenhouse, a whole app built through Studio's UI over CDP, 2026-10-30
evidence: nodegx-studio docs/SCOPE.md § STU-091 (the build, the measurements); project ~/vscode_projects/NodeGX test projects/Greenhouse
---

Writing to Greenhouse's Plant page, the MCP reported "None of this page's 13 text nodes sets fontWeight, so every
word on it renders at the same weight". Every text wears a Style (Display, Title, Eyebrow 600…) that sets its weight.
Fix: read the node's variant's parameters before saying it sets nothing.

**Fixed.** 1e6392682 (overnight n2, 2026-12-11): the check reads a text's named `variant`, its type's element style (a nameless variant) and its `textStyle` through `styleWeightsOf` of the project's `nodegx.styles.json`; with no style information a styled node counts as weighted. Spec red 5/5 at b5241e958, green after; each absence sits beside a control whose style sets no weight. The editor's unit file gained the same case (7/7).
