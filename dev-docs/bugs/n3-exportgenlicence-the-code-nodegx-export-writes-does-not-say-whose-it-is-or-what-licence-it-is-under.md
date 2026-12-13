---
id: N3-EXPORTGENLICENCE
title: The code `@nodegx/export` writes doesn't say whose it is or what licence covers it, so a commercial user can't tell
status: open
severity: low
area: packages/nodegx-export / src/emit/readme.ts (the generated README), the generated package.json (no `license`)
found: split from NPMAUDIT-LICENCE, overnight 2026-12-11 (n3-kit-packaging), when every kit README was made to state the split
evidence: a todo-list export by the built CLI: its README says "It is yours now" and names no licence; no LICENSE file; package.json has no `license` field
---

Richard's ruling (2026-10-23, NPMAUDIT-LICENCE): the app's own files and its exported source belong to whoever built
it; what it runs on is MIT. The exporter's own README now says so (c4d18eb6c). The code it writes doesn't: its README
says "It is yours now" and names no licence, there is no LICENSE file, `package.json` has no `license` field, and
where the code imports `@nodegx/core` (MIT) nothing says so.

Fix shape: the generated README gets a Licence section (the code is yours; `@nodegx/core` is MIT, its notice in
`node_modules`), and `package.json` gets `"license": "UNLICENSED"` or none, as the builder chooses. Which one is the
builder's call, so the README can say it and leave the field alone. Lane 4 (P18, paused), and the corpus identity
specs pin the generated README, so it moves with them.
