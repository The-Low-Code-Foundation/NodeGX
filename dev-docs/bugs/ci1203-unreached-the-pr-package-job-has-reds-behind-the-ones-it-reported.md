---
id: CI1203-UNREACHED
title: "The PR package job's reported reds hid more: @noodl/runtime (6) and @nodegx/export (16) fail in suites CI never reached, and four packages still never run"
status: fixed
commit: 5098f29b9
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

## 2026-12-03 overnight, per failure (seed 20790 unless said)

`@noodl/runtime` — 6 failed / 3883 passed → full suite `nice -n 19 npx jest --runInBand`: 1 failed / 3888 passed
(Text Input, a new day-seed survivor), then fixed in 5098f29b9 (Text Input alone: CONFORMS).

- For Each, RouterNavigate, Text, noodl.cloud.deleteuser (and DbModel2, Drag, DeleteDbModelProperties,
  noodl.cloud.createuser, which rotate the same way): mutants that survive on some UTC day seeds — test class, the
  P107-S95-SEED20738 family. One hand scenario each, shrunk from a killing sequence; Text's three `person.grab`
  swap-branches survived every seed 20788-20792 and needed a wait after the grab. **7cc69ef70**.
- Text Input (`person.key` leaving branch swapped with nothing), red on 20790 only: same class. **5098f29b9**.
- Javascript2, red on 20789 only: not a survivor but a real interpreter/runtime divergence nobody can reach from a
  saved project (code replaced at run time fires a signal output the placing never saved). Filed
  **CI1203-JS2UNSAVEDSIGNAL** (low); conforms on 20790. It will redden the run again on a day whose seed draws that
  shape.
- nsp-020 portContextFor: real — the Digital Bricks University templates save `type-x: "String"` (a label), and the
  runtime announced port type "String". Runtime reads a non-value Type as Any: **1a4a1d882**; the templates' values
  filed as **CI1203-DBUTYPELABEL** (low).

`@nodegx/export` — 16 failed / 5616 passed → full suite: 1 failed / 5632 passed (hls001, the corpus golden my own
sign-in fix moved), then fixed in 134604619 (hls001: 4 passed). Every suite below passes alone after its commit.

- the-sign-in-with §C ×9: test pinned to a fact changed on purpose — the runtime clears Error to "" since ac33256ac
  (ruled 2026-10-27); the export lib now does too. **1d977ee4d** (P134-S10-SIGNINERROR fixed), golden **134604619**.
- parameter-coverage §A: ledger never took cb7e0d6e4's three reaching ports. **e61c1a855** (P134-S10-PARAMFLOOR fixed).
- isl-006: test pinned to a fact changed on purpose (e61dbbf6a, Outputs.x.send() is a signal to both). **100264338**.
- hls006-every-listener: `noodl-mcp/src/studio/studioProxy.ts` (b649f2efd) never enrolled; it binds 127.0.0.1.
  **d3345fc44**.
- the-templates-typecheck: two causes. Marketplace TS2345 — real export defect (a signal-only Function's materialized
  row typed `Record<string, never>`), fixed **bdae640c1**. Digital Bricks University ×2 had no ledger row and 3 real
  type errors each (an Expression into a colour: null/0) — filed **CI1203-EXPRSTYLE** (medium), rows entered at 3
  **d7c23ea95**.
- html-the-first-page, html-the-small-kinds: pass alone and in the full run; not reproduced (environment or fixed
  before tonight; no commit found that names them).

The four packages after runtime, each run alone (niced, in band):
- `@noodl/cloud-runtime` (packages/noodl-viewer-cloud): 274 passed.
- `@noodl/noodl-viewer-react`: 2003 passed.
- `@noodl/nodegx-backend`: 9 failed / 3914 passed in 5 suites, each an open row already: ops-audit
  (P115-S9-APICALLSAUDIT), isl-010-local-model AC5 (P115-S9-MODELPROMPT, high), rel002b-fail-closed
  (P116-S13-REL002B), ac2-page-editor-drag-drive (P116-S13-AC2STALL's file; tonight it ran 878 s and failed two
  asserts — a hashed class beside `ndl-controls-button`, and the defect control not refused — not the hang), and
  isl010-ask-the-owl-drive (the local model on :11434 answered with an error: environment).
- `@nodegx/mcp`: 17 failed / 5117 passed in 10 suites, not diagnosed: bst-006 briefing ×2, sbr013Doctrine,
  cmp001InterfaceDoctrine, def018-def020-layout-drive (D28), def038SettledTemplates (digital-bricks-university ×2,
  and nightbook, which is an untracked folder in this checkout: environment), fld013ExportReach ×3, tpl011Template ×3
  (Nightbook, the same untracked folder), own020CallToolStrip, own023ColdServer, sbr009ThemeEditorDrive. Next: one
  suite at a time under its own id.

Marked fixed for runtime and export, the two packages this row measured. The PR job is not green: the backend and mcp
reds above remain, and the day-seed class can redden the conformance run on another day.

## 2026-12-03 07:35 — `@nodegx/mcp`, attributed

Full run at 2592d8cce (`nice -n 19 npx jest --runInBand --json`): 21 failed / 5138 passed in 14 files. Each red file
re-run at 82267fd2f~1 in a scratch worktree (drives excepted: no viewer bundle there).

| file | cause | owner |
|---|---|---|
| tpl003Template, tpl007Template, tpl013Edition (2 of its files), own031GuidedPage | tonight's ef86313a2 (badge maxWidth 100%) — the artefacts drifted | ours: fixed a341773d4 |
| tpl013Edition (the rest) | a peer's open tpl013Edition.ts / .test.ts (english-only) | peer session |
| tpl011Template ×3, def038 nightbook | the untracked `templates/nightbook` + `tpl011*` files | peer session |
| instructions ×2, sbr013Doctrine | briefing captures say 67 backend tools, 69 served | P132-BST006GOLDEN |
| sbr009ThemeEditorDrive | a box reads "home" before a chip is clicked | P112-OWN026-SBR009HOME |
| def038 digital-bricks-university ×2 | 282 unsettled runOnChange keys each (since 41c6e5963) | CI1203-MCPDBUDEF038 |
| fld013ExportReach ×3 | pins an export picture from before Parse CSV etc. translated | CI1203-MCPFLD013 |
| cmp001InterfaceDoctrine | corpus publish rate 35, constant 38 | CI1203-MCPCMP001RATE |
| own020CallToolStrip | pins the refusal wording 328f1dd1d replaced | CI1203-MCPOWN020PIN |
| own023ColdServer | build-cloudflare-copy's deliberate esbuild external (3d23e01f1) | CI1203-MCPCFEXTERNAL |
| def018-def020-layout-drive D28 | the overlap it pins measures 0 | CI1203-MCPD28GONE |

After a341773d4 the four ours pass (332/332 in those files).

## 2026-12-03 16:30 — `@nodegx/mcp` after the eight rows

The table's eight rows each closed in their own file (six stale pins moved with the commit that moved them; D28's
drive rebuilt its shape after 73d7696ec; DEF-038 now asks the format version, as the editor does since ISL-018). Full
run, niced, in band: **4 failed / 5194 passed in 2 of 301 files**, every red the untracked `templates/nightbook`
(tpl011Template ×3, def038 nightbook): a peer's, environment for this checkout.
