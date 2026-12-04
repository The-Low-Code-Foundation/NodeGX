---
id: OVN1203-DBUCHECKDEMO
title: "The Digital Bricks University template's own demo check stops at once in this repo: AGENTS.md, which the demo build copies, was never committed"
status: open
severity: low
area: templates / digital-bricks-university (tools/build-demo.mjs `COPIED`, tools/check-demo.mjs)
found: overnight CI1203-DBUTYPELABEL fix, 2026-12-03
evidence: "`node tools/check-demo.mjs --no-backend` in templates/digital-bricks-university at c17fd8de2 exits 1: ENOENT, lstat '.../templates/digital-bricks-university/AGENTS.md' (build-demo.mjs:135, `cpSync` over `COPIED`)"
---

What a person sees: a developer who changes the Digital Bricks University template and runs its own gate,
`node tools/check-demo.mjs`, gets a stack trace before any check runs, so the gate that keeps the demo a byte copy of
the template cannot be run here.

Where: `tools/build-demo.mjs` lists `AGENTS.md` in `COPIED` (the files the demo carries over unchanged). The port in
41c6e5963 brought the tools but not `AGENTS.md`: it is not in git (`git log --all` has no such path) and not ignored. The
source repository (digital-bricks/digital-bricks-university) presumably has one.

Measured instead, for the CI1203-DBUTYPELABEL change: `diff -rq` of the two templates' `components/` differs only in
`_registry.json`, which the build changes on purpose.

Fix (small): either commit the template's `AGENTS.md` (from the source repository), or make `build()` copy only the
`COPIED` entries that exist and have `check-demo.mjs` report a missing one by name. This belongs to the template's lane.
