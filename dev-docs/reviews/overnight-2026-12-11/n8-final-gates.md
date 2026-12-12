# Overnight 2026-12-11, n8: the gates on the merged branch

Branch `n8-final-gates`, cut from `overnight-1211` 5eb87fbc3: backend-first (b5241e958) plus n1, n5, n2, n4, n3, n7 and
n6, merged by the orchestrator. Run 03:17–04:35 on 2026-12-12, one suite at a time at `nice -n 19 … --runInBand`,
waiting while another session's jest or tsc ran (the n9 stranger round ran beside it).

**Verdict: nothing on the merged branch is red because of tonight's work.** The merge itself broke one spec (fixed,
e97314af9). Every other red is either already red at backend-first, with a row that says so, or this worktree's
build output. One new row (N8-STALEINPAGEBUNDLE) records why that last kind looks like a code red.

**Before any build:** the worktree came with 16 links into the primary (7 whole folders, the 8 file links in
`noodl-mcp/dist`, the editor's `src/external/viewer`). Each was replaced with a real copy, and `src/external/deploy`
was copied in, before anything ran. n4's guard (`own-build-output.js`) is on this branch, but it acts only when a
build runs. After the noodl-preview build here, the primary's in-page bundle still has its 2026-12-03 18:54 mtime.

## The conflicts resolved by hand

| File | What I checked | Verdict |
|---|---|---|
| `noodl-mcp/src/tools/backendTools.ts`, `resolveFunctionTarget` | Against n5's version and n2's `servedFunctions`: n5's `purpose: 'rule'` branch (a callable workflow counts for a rule) is intact, and reads the list from `servedFunctions` rather than its own copy of the request. `resolveFunctionName` takes `purpose` on this branch | right; typecheck clean, `backendTools` 32/32, `p127FunctionTarget` and `ovn1211FnPermWorkflow` green in the suite |
| `scripts/devtools/make-worktree.sh` | The link list has n2's `nodegx-backend/build` and n7's `noodl-editor/src/external/deploy`; `bash -n` is clean | right, but see the merge's own red below |
| the bug files | No conflict marker anywhere in the tree. N3-WTMCPDISTWRITE, N4-WTNODEPLOYRUNTIME and GUILD-MCPLOCALONLY each keep `status: fixed` with the fixing commit | right |

## Gates

| Gate | Total here | Reds | Each red's cause | The branch reports |
|---|---|---|---|---|
| typecheck noodl-mcp | 0 errors | 0 | | n2, n4, n7: clean |
| typecheck nodegx-backend (service + admin app) | 0 errors | 0 | | |
| typecheck noodl-preview | 2 errors | 2 | **already red at backend-first:** `tests/dep-002-full-stack-deploy.test.ts` reads `report.fullStack.automations`, which the type in `src/deploy.ts` doesn't have. Neither file changed tonight | n7: the same 2 |
| typecheck project-contract (src + tests) | 0 errors | 0 | | |
| typecheck nodegx-client | 0 errors | 0 | | |
| **noodl-mcp suite** | 317 files; 5,209 tests: 5,189 passed, 8 failed, 12 skipped (674 s) | 8 in 3 files | `n3-wtmcpdistwrite` ×1: **the merge**, fixed in e97314af9 (below). `p139InboxTools` ×6: **this worktree** (no `nodegx-backend/build` when it ran; N2-WTADMINBUILD, fixed in make-worktree.sh but not in this worktree); 6/6 when re-run. `tpl013Edition` ×1: **already red at backend-first** (TPL-013 edition drift; n2, n5 and n6 all record it there) | n4: 313 files, 5,198 tests, 2 failed. n5/n6: 308 files, 5 failed. `instructions` ×2 and `sbr013Doctrine`, red at backend-first, are green now (n2's N2-BST006GOLDEN74) |
| **nodegx-backend suite** | 372 files; 4,367 tests: 4,106 passed, 3 failed, 258 skipped (2,792 s) | 3 in 3 files | all **already red at backend-first**: `deploy-assets` (nginx map lacks `proposals`, `connector`, `.well-known`), `community-cfsecrets-deploy-guide` (n5: red at backend-first), `ac2-page-editor-drag-drive`'s defect arm (row CI1203-AC2DEFECTQUERY, open since 2026-12-03) | n6: 372 files, 4,095 passed, 14 failed. Its `hlt-024` ×2 and `ops-rate-limit` were fixed on n6; `isl045` ×6 (viewer runtime) and `p135-odt003` ×2 pass here |
| **noodl-preview suite** | 29 files, 152 tests: first run 139 passed, 13 failed; after `node build.mjs` here, **152/152** | 13 in 6 files, then 0 | **this worktree:** its `dist` was the primary's build of 2026-12-03, older than n3's port change, n5's backend-only start and n7's in-page API. The specs grade the built bundle and CLI, and said "`loadNodeLibrary` is not a function" rather than "the build is old": filed as **N8-STALEINPAGEBUNDLE** | n7: 150/150; +2 is n5's `ovn1211-backend-only-start` |
| **project-contract suite** | 26 files, 501/501 | 0 | | n7: 501/501 |
| **nodegx-client** (`npm test`: build + `node --test`) | 16/16 | 0 | | n6: 16/16 |
| **node-spec suite**, without `stranger.test` | 42 files, 2,078/2,078 (585 s) | 0 | n2's red (NSP-006's hash gate on `trace.schema.json`) is green now | n2: 43 files, 2,142 tests, 1 failed, with `stranger.test` |
| MCP token budget | `toolDisclosure` 18/18, `nodeDocBudget` 15/15, `rel011cAdminSurfaces` 29/29, `tvw009Vocabulary` 10/10, `backendTools` 32/32 | 0 | | n2/n4: resident surface 8,280 of 8,280 |
| `node scripts/bugs.js check` on the OVN1211, N2, N3, N4 rows | 29 files, 0 problems; N8-STALEINPAGEBUNDLE also clean | 0 | The ledger's 189 problems are all on other rows (n7's branch: 196) | |
| `scripts/canon-check.mjs` | 23 quotes, every one word for word from `docs/CANON.md` (exit 0) | 0 | | n2: 23 |

### The one red the merge made (fixed)

`noodl-mcp/tests/n3-wtmcpdistwrite.test.ts`, "…and that list is every folder make-worktree.sh links in". n4's spec
maps each linked folder to the script that writes it and checks that script owns its output first. It knew only
`src/external/viewer`. n7 linked `src/external/deploy` beside it. Each branch was green alone, and together the spec
found a folder with no writer. The writer exists: the viewer's webpack writes `src/external/deploy`
(`webpack.deploy.common.js`), and `ownBuildOutput(src/external)` already turns every link directly inside it into a
copy. So the guard was whole, and only the spec's map was short. **e97314af9** maps everything under
`src/external/` to the viewer's webpack; 21/21.

## Not run

- **node-spec's `stranger.test`**: n2 measured it at 3,576 s, over the 30-minute limit. The other 42 files ran.
- I did not re-run the noodl-mcp and nodegx-backend suites whole after the fixes: 11 and 47 minutes. I re-ran each red
  file there alone instead (`n3-wtmcpdistwrite` 21/21, `p139InboxTools` 6/6). The noodl-preview suite was re-run whole.
- The backend suite's drive specs rewrote 161 committed screenshots (`dev-docs/tasks/phase-121-…/shots`,
  `phase-140-…/shots`). They are test output, so I put them back (`git restore`, this worktree only). Nothing of
  them is committed.
- Nothing outside the six packages named: no `noodl-editor` `test:main`, no create-nodegx `node --test`, no workerd
  run.
- ac2's defect arm was not re-run at backend-first: the backend-first worktree has no build output. Its row
  (CI1203-AC2DEFECTQUERY, 2026-12-03, on cline-dev before backend-first) and n5's and n6's reports place it there.
  Tonight's only change near it is n6's collection-scoped keys, which reach API-key callers only, not a signed-in page.

## Commits on n8-final-gates

- e97314af9 test(mcp): n4's dist-guard spec knows the viewer's webpack writes src/external/deploy too (merge of n4 and n7)
- c00f25295 docs(bugs): N8-STALEINPAGEBUNDLE
- this review

## Follow-ups

- N8-STALEINPAGEBUNDLE: `inPageMissing()` (and the CLI specs) should say when `dist` is older than `src/`.
- Whoever gates a worktree next: build `noodl-preview` (and have `nodegx-backend/build`) before its suites, or expect
  the 13 + 6 reds above.
- The three backend reds and `tpl013Edition` stay red at backend-first. They are on their own rows and aren't
  tonight's to fix.
