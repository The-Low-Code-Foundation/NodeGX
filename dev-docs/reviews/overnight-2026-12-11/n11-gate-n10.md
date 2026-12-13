# Overnight 2026-12-11, n11: the gate on n10's eleven fixes

Branch `n11-gate-n10`: n10-stranger-top3 6c31ad2a5 with overnight-1211 b114356e6 merged in (f5943c093, a clean
merge). Run 04:35–06:06 on 2026-12-12: one suite at a time at `nice -n 19 … --runInBand`, with the machine to
myself. The baseline is overnight-1211 as n8 gated it. Where a red needed its baseline measured, I re-ran the same
file in the n8 worktree (`n8-final-gates`, the same tree as overnight-1211 minus the merge commit).

**Verdict: one red was n10's, and it is fixed (8ca2d214f). Nothing else red is n10's or the merge's.** Every other
red is already red at overnight-1211, measured there or recorded by n8. One new row records a day-seed red found on
the way (N11-SEED20799).

**Before any build:** 16 links into the primary were replaced by real copies (7 whole folders, the 8 file links in
`noodl-mcp/dist`, the editor's `src/external/viewer`). `src/external/deploy` and `nodegx-backend/build` were copied in
too. `nodegx-backend/dist` was rebuilt here (`node scripts/build.js`), because n10's guest, provision and sign-up
specs drive that build; it has the guest routes (8 mentions of `auth/guest`).

## Gates

| Gate | Total here | Reds | Each red's cause | Baseline |
|---|---|---|---|---|
| typecheck backend-contract, client, runtime, noodl-mcp, nodegx-backend (+ admin app) | 0 errors each | 0 | | n8: clean where run |
| typecheck viewer-cloud, viewer-react (no script; `tsc --noEmit -p tsconfig.json`) | 0, 0 | 0 | | n8 worktree: 0, 0 |
| typecheck noodl-core-ui (no script; the same) | 45 errors | 45 | **already red at overnight-1211:** the same 45 lines in the n8 worktree (`diff` empty). All are in `noodl-editor` files that core-ui's tsconfig pulls in | 45 |
| **nodegx-backend-contract** | 10 files, 237/237 | 0 | | n10: 237/237 |
| **nodegx-client** (`npm test`) | 18/18 | 0 | | n8: 16/16; +2 is n10's date spec |
| **noodl-runtime** | 220 files; 4,036 tests: 3,892 passed, 6 failed, 138 skipped (1,646 s, of which `conformance` 1,568 s) | 6 in 2 files | `p18-s134-refused-filter-sends-nothing` ×4: **n10's**, fixed in 8ca2d214f (below). `conformance` ×2 (Javascript2, Logic Builder): **already red at overnight-1211 on today's seed.** The same two arms are red in the n8 worktree, red with `NSP_SEED=20799`, and green with 20731 and 20800. Filed as **N11-SEED20799** (d542b40d3) | not in n8's gates |
| **noodl-viewer-cloud** | 18 files, 275/275 | 0 | | |
| **noodl-viewer-react** | 175 files, 2,029/2,029 | 0 | | |
| **noodl-mcp** | 319 files; 5,213 tests: 5,200 passed, 1 failed, 12 skipped (642 s) | 1 | `tpl013Edition`: **already red at overnight-1211** (TPL-013 edition drift; n8's table has it) | n8: 5,209, the same `tpl013Edition` red (plus 7 that n8 fixed or put down to its worktree). +4 is n10's specs |
| MCP token budget | `toolDisclosure` 18/18, `nodeDocBudget` 15/15, `rel011cAdminSurfaces` 29/29, `tvw009Vocabulary` 10/10, `backendTools` 32/32 | 0 | | n8: the same |
| **nodegx-backend** | 376 files; 4,382 tests: 4,121 passed, 3 failed, 258 skipped (2,795 s) | 3 | `deploy-assets`, `community-cfsecrets-deploy-guide`, `ac2-page-editor-drag-drive` (CI1203-AC2DEFECTQUERY): **already red at overnight-1211**, the same three n8 found | n8: 372 files, 4,367 tests, these 3. +15 is n10's specs |
| **noodl-core-ui** | 30 files, 575/575 | 0 | | |
| **create-nodegx** (`node --test`) | 44: 42 passed, 2 failed | 2 | `--vibe` and `--cline` wrapper tests: **already red**, a harness red (the wrappers resolve `create-nodegx` from the primary checkout), as n5, n6, n9 and n10 recorded | the same 2 |
| `node scripts/bugs.js check` | 39 OVN1211/OVN1212/N8/N11 files: 0 problems (the ledger's 189 are other rows, as at n8) | 0 | | n8: 189 |
| `scripts/canon-check.mjs` | 23 quotes word for word, exit 0 | 0 | | n8: 23 |
| **editor `test:ci`** (root `npm run test:ci`) | webpack typecheck of the editor's test bundle, viewer-react's new `_makeRequest` export and `UsersApi` members included: 0 errors (1 warning). Jasmine in Electron: **3,090 specs, 0 failures** (seed 82636; `tests/test-results.json` written 06:05, `gitHead` d542b40d3) | 0 | | n10 did not run it |

### The one red n10 made (fixed)

`noodl-runtime/test/nodes/p18-s134-refused-filter-sends-nothing.test.ts`. Its "refused" filter was
`{ title: …, done: … }`, two keys. n10's OVN1212-RECORDSFILTERONEKEY (9c466e13f) made two keys mean `and`, so its
four 🔴 arms got an answer instead of a refusal (4 of 8 red; the spec file is unchanged since before n10). n10 had
moved FLD-008's two specs to the filter that is still refused, and missed this one. **8ca2d214f** does the same here:
two operators on one field (`{ title: { greaterThan: 'a', lessThan: 'm' } }`), which the translator still refuses by
name. The known-firing arms are unchanged; 8/8.

The merge itself broke nothing: every red above is either that spec or already red at overnight-1211.

## Not run

- No second full run of noodl-runtime (27 minutes, nearly all `conformance`), noodl-mcp or nodegx-backend after the
  fix. The fixed file was re-run alone (8/8), and the conformance arms with three seeds and at the baseline.
- No driving of the editor or a browser page. As n10 says, the runtime's changes reach a preview or an export only
  once the viewer and deploy bundles are rebuilt.
- The backend suite's drive specs rewrote 158 committed screenshots. They are test output, so I put them back
  (`git restore`, this worktree only); nothing of them is committed.

## Commits on n11-gate-n10

- 8ca2d214f test(runtime): P18-S134's refused filter is two operators on one field (n10's red)
- d542b40d3 docs(bugs): N11-SEED20799
- this review
