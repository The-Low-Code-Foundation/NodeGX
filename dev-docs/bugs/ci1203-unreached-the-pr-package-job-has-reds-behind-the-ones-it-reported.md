---
id: CI1203-UNREACHED
title: "The PR package job's reported reds hid more: @noodl/runtime (6) and @nodegx/export (16) fail in suites CI never reached, and four packages still never run"
status: open
severity: medium
area: CI / `.github/workflows/pr.yml` job `test-packages` (`lerna run test --no-bail`); `packages/noodl-runtime`, `packages/nodegx-export`
found: overnight CI fix, 2026-12-03 — after every failure listed in cline-dev run 46508508297 went green locally
evidence: `npx lerna run test --no-bail --scope @noodl/nodegx-backend --scope @nodegx/export --scope @nodegx/kit-scaffold --scope @nodegx/mcp --scope @noodl/runtime --scope @noodl/cloud-runtime --scope @noodl/noodl-viewer-react` (niced, one job at a time) at 5d6b5e09d's parent — runtime "Tests: 6 failed, 3883 passed"; export "Tests: 16 failed, 5616 passed" in 7 suites; nodegx-backend, mcp, cloud-runtime, viewer-react "not run" (they depend on runtime)
kit: core
regression: packages/noodl-runtime/test/node-spec/conformance.test.ts
---

What it costs a person: nothing directly. The PR job stays red after tonight's fixes, so a new break in any of these
packages reads the same as the old reds.

Measured, not yet diagnosed:

- `@noodl/runtime` — `test/node-spec/conformance.test.ts`: For Each, Javascript2, RouterNavigate, Text,
  noodl.cloud.deleteuser; `nsp-020-port-context.test.ts`: portContextFor on the saved projects.
- `@nodegx/export` — suites hls006-every-listener, html-the-first-page, html-the-small-kinds, isl-006-mined-ports-agree,
  parameter-coverage (§A; see P134-S10-PARAMFLOOR, open), the-sign-in-with (§C ×9; see P134-S10-SIGNINERROR and
  P18-S109-MOUNTPULSE, open), the-templates-typecheck.
- Four packages unreached until runtime is green; `test:main` and `check:persistence` never ran in that CI run either.

Next: one suite at a time, each red filed under its own id or matched to the open row above, before anyone calls the
PR job green.
