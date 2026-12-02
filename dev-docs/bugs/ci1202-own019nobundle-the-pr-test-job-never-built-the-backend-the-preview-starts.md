---
id: CI1202-OWN019NOBUNDLE
title: "The PR workflow's package job never built the backend bundle, so the preview's own-backend regression (P112-OWN019-BACKENDSESSION) failed there on every run while passing on any machine that had built it once"
status: fixed
commit: 80b483e34
severity: low
area: CI / `.github/workflows/pr.yml` job `test-packages`; `packages/noodl-preview/tests/own019-own-backend.test.ts`
found: overnight CI run, 2026-12-02 — cline-dev run 46508508297, job "Test (runtime, backend, viewer, mcp, preview)"
evidence: that job's log — both own019 cases print "the app names a backend (backend_own019test) but this preview has no backend service to start it with"; `resolveServiceEntry()` (packages/noodl-preview/src/ownBackend.ts :65) finds no `packages/nodegx-backend/dist/cli.js`, which is gitignored and built only by the later `check:persistence` step
kit: preview
regression: packages/noodl-preview/tests/own019-own-backend.test.ts
---

What it costs a person: nothing at run time. The regression that guards "the preview starts the app's own backend"
could not go green in CI, so a real break there would have read the same as this gap.

Fix: a "Build the backend service" step (`npm --prefix packages/nodegx-backend run build`) before `test:packages`, and
the spec's `beforeAll` now names the missing bundle and the command instead of failing on a log line.
