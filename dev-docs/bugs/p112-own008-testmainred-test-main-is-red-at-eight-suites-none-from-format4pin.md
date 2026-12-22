---
id: P112-OWN008-TESTMAINRED
title: "`npm run test:main` is red at 8 suites (19 tests of 9,575) on 2026-10-18; none read the FORMAT4PIN change, and each needs its own row when it is taken"
status: fixed
commit: ee67d46d3
severity: medium
area: "editor / `tests-unit` gates (`test:main`, a PR CI gate nothing watches locally)"
found: P112 OWN-008 s4, 2026-10-18 (the sweep the FORMAT4PIN handoff asked for before claiming it)
evidence: "the run's log, read here; `npm run test:main` at HEAD `0378f70f8` plus the shared checkout's open piles: 598 suites, 590 pass, 9,556 tests pass"
---

An inventory, not one defect. FORMAT4PIN's sweep found `test:main` red, and none of the eight suites imports
`@nodegx/project-contract`, the editor suite or the run-on-change pins (grep over the eight files: no match). The
first reading of each follows. Whoever takes one files it as its own row, measured again first: some sit on a
sibling's open edit and may already be gone.

| suite | what it says | first reading |
|---|---|---|
| `def007-project-load-seam.test.ts` (DEF-007 AC4 + HLS-003) | `ProjectModel.fromJSON` is called in `noodl-preview/src/projectExport.ts` and no longer in `loader.ts`. No scanned file holds the literal `'nodes.json'` in `noodl-mcp/src/project/ProjectStore.ts` any more. `noodl-mcp/src/tools/scriptTools.ts` and `noodl-preview/src/readProject.ts` read it unregistered. | Registries gone stale behind committed moves (OWN-001 took the format's file names into `@nodegx/project-contract/format`). Re-point the rows. |
| `exp-013/exportBadge.test.tsx`, `exp-013/codeExportModal.test.tsx` | "Deferred" population is 0. The alpha notice says "All 130 nodes you can place export today", not "N of M (P%)". The "Not exportable" badge draws nothing. | EXP-011 reached 130 / 130 (lane 6). The tests grade a population that no longer exists. That needs a ruling on what the notice and badge say now, not a revert. |
| `hlt-012/portTokenRules.test.ts` | The catalog has 169 numeric ports, not 167. | Likely the upload-file / shrink-photo pile in `noodl-viewer-react` (uncommitted, P121 / OWN-021). Re-count once that pile lands. |
| `hlt-013/libraryDocs.test.ts` | `prefabs/ask-a-local-model` is not listed. | P107-S77-LIBRARYDOCS is marked fixed. It has regressed or its page moved. |
| `hls009RecentProjectsCardinality.test.ts` | The one writer moved from `LocalProjectsModel.ts:114` to `:115`. | A line-number pin. A one-line edit above it moved it. |
| `el-009/kit-renders-on-page-three.test.ts` | Desktop text elements: 1, expected 2 (both arms). | Not read further. A render test. Run it alone first. |
| `vfn-011/drift-gate.spec.ts` | Bench and runtime disagree on whether a signal errors. | Not read further. |

## 2026-12-03 — re-measured before a release: 27 red in 12 suites → 11 red in 4

`npm run test:main` (the PR job's `tests-unit` + `tests-main` gate), niced, `--runInBand`, at `ced52e031` plus the
shared checkout's open piles: **635 suites, 27 failed / 9,900 passed** before; **11 failed / 9,916 passed** after
21a21d11a (tonight's three) and b66289a0c (four older). Each red file was also run in a worktree at `82267fd2f~1` (before the overnight run's commits) to
say whose it was.

| suite | cause | whose | action |
|---|---|---|---|
| `fb-021/portGateReason` | Radio Button Group's `columnGap`/`rowGap` gated on `flexDirection` (aa25c1e79) | tonight | 416 / 405, remainder still 11 |
| `nsp-019/tryNode` (`--check`) | P107-C158 closed by c5f4783fe | tonight | table regenerated |
| `chr-007/widgetDispatch` | RBG's 4 flex ports (aa25c1e79) on top of `addTo` + 2 × `repeatWhileSaving` (cb7e0d6e4, 10-23) | both | snapshot re-recorded, 7 additions, 0 changes |
| `hlt-021/viewerPort` | red once in the full run, green alone, green with its 3 neighbours replayed in order, green in the second full run | ? (intermittent) | none; if it recurs, replay the ~130 suites before it in order (`--testSequencer`) |
| `def007-project-load-seam` (DEF-007 + HLS-003) | readers moved: preview → `projectExport.ts`/`readProject.ts` (0aa8954f1, 9e40fc5ab), MCP store → contract `format/store.ts` (6e88589d0); `scriptTools.ts` new | older | rows re-pointed, scan walks `nodegx-project-contract/format`, `scriptTools.ts` `does-not-interpret` |
| `see-001/honestyView` | adc63eacf registered 33 cloud functions (82 / 67%), the MCP twin moved, this one did not | older | 82 / 67% / 66.9% |
| `hlt-012/portTokenRules` | Upload File `shrinkTo`, `photoQuality` (672b8b58c) | older | 169, 86 unchanged |
| `cwf-005/backoffPreview` | "called once" reworded "the step runs once" (fed5b74d5) | older | matcher follows the words |
| `el-009/kit-renders-on-page-three` (4) | page three draws 1 text, not 2; the kit-less control is not blank; the default sweep finds no blank page | older | **open** — a render defect or a render-report change, not a pin |
| `vfn-011/drift-gate` (1) | bench and runtime disagree whether a signal errors | older | **open** — a real disagreement |
| `exp-013/exportBadge` (5), `exp-013/codeExportModal` (1) | EXP-011 reached 130/130: no deferred population, notice says "All 130" | older | **needs a ruling** on what the badge and notice say now |

`hls009RecentProjectsCardinality` and `hlt-013/libraryDocs` from the first table are green now.

2026-12-11 (n2-kit-mcp-bugs worktree, backend-first b5241e958 + n2): `hlt-021/viewerPort` red again in a full `test:main` ("a call after the bind sees the bind": expected 60123, received 0), green alone twice and green in a 7-file run at the base. Still intermittent; still not replayed in order.

## 2026-12-22 — the last four suites, and two that are red only on CI: ee67d46d3

| suite | cause | action |
|---|---|---|
| `el-009/kit-renders-on-page-three` | the render harness never learned that an unnamed Router is Main | CI1222-RENDERUNNAMED, fixed; the fixture's texts got a margin for the newer edge check |
| `vfn-011/drift-gate` | the bench never got P107-C149 | CI1222-BENCHSIGNAL, fixed |
| `exp-013/exportBadge`, `exp-013/codeExportModal` | 130 of 130 export | no ruling needed: EXP-011 §79 had already given the notice its "All N nodes" wording; the tests follow it |
| `nsp-021/hierarchy` (CI only) | `templates/nightbook` is generated and not in git | that arm runs where the folder exists |
| `fb-005/share-template-form` (CI only) | the platform repository is not on a runner | N2-FB005SIBLING |

Each file is green here on its own; the full `test:main` was not run again on this Mac. `hlt-021/viewerPort` was seen red
now and then and is not explained; if it comes back it needs its own row.
