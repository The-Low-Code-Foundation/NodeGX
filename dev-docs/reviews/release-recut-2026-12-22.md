# The npm release, rebuilt with the security work and the chat guard (22 December 2026)

Richard's answer `n-nodegx` on 22 December: "Ship everything that's ready to be shipped". This is the release of
13 December, rebuilt so that one publish carries the security work of 19 December (phase 143, NCB-001 to NCB-009)
and the approvals from a chat app that were merged on 22 December (phase 144, CHA-001 to CHA-006).
**Published on 23 December 2026: all eight packages are live on npm, each with the checksum listed here.** The rest of this
report is as it stood on 22 December, before that. The scripts, and every result quoted here, are in
[`release-recut-2026-12-22/`](release-recut-2026-12-22/).

## In short

- **Eight tarballs wait in one folder, and one command publishes them.** The command is in the next section.
- **It was built twice on 22 December, and only the second build may be published.** The first build was made in
  the morning from `cline-dev` as it stood then. At 15:52 phase 144 was merged into `cline-dev`. Its first step is the
  guard Richard ruled on that day: "A signed-in assistant may change nothing until the owner opens each table,
  function or workflow." The first build's backend has the chat sign-in without that guard. Measured on it: the
  assistant of the app's owner was offered four tools that change two brand-new tables, and the row it wrote was
  kept. On the second build the same script reads: nothing offered, the write refused, no row. The first build's
  tarballs are in a folder named `superseded-first-build-DO-NOT-PUBLISH`.
- **The branch to release from is `cline-dev`.** The release of 13 December (`w4-integration`), the security work
  (`claude/approval-page-upgrades-b3bea1`) and phase 144 (`claude/chat-approvals-d851ab`) are all merged into it.
  None is in `main`.
- **The publish of 13 December went through six packages and stopped.** npm has had `@nodegx/node-spec` 0.2.4,
  `@nodegx/project-contract` 0.2.3, `@nodegx/canvas-look` 0.1.1, `@nodegx/client` 0.1.0, `@nodegx/backend-kit` 0.2.0
  and `@nodegx/preview` 0.2.11 since that evening. It never got `@nodegx/export`, `@nodegx/mcp`, `@nodegx/backend` or
  the three `create-nodegx` packages. Why it stopped is not known. This Mac is signed out of npm today.
- **Two packages that are already on npm get a new version**, because a published version cannot be replaced.
  `@nodegx/preview` is 0.2.12: the 0.2.11 on npm carries the backend from before the security work.
  `@nodegx/client` is 0.1.1: phase 144 changed its types and its README, and no behaviour.
- **A new project starts from the tarballs.** From an empty home folder, through a local registry that serves the
  eight tarballs and passes everything else to npm: `npm create nodegx` makes the folder, the tool server starts from
  it as 0.2.16, and it creates a project. 72 rows pass and none fail, plus 8 of 8 for a node-graph app.
- **Both pieces of work are inside the tarballs**, in all four places the backend is carried: 41 of 41 rows for the
  security work and 36 of 36 for the chat approvals. Each check has a control that reads 1 row on older tarballs.
- **What did not pass is listed with its cause.** On the second build the backend's suite has 3 failing tests out
  of 4,376 that ran: one known since 3 December, and two from a timing test that passes when run alone. The chat
  approvals' test file fails on a quiet Mac for a reason in the test, and passes group by group. Three tests of the
  runtime's specification check fail on the day's random seed, with no disagreement in the runtime itself. Each has a
  row in the bug ledger. The quick gates read 21 of 24, and each of the three has its cause named.
- **In the evening the test faults filed here were fixed and merged into this branch**, on Richard's go. No file
  that ships changed, so the tarballs were not rebuilt. The preview's type check and the lint ratchet now pass here.
- **One thing from phase 144 is still owed, and only Richard can do it:** the live test with claude.ai and ChatGPT.
  Nobody has yet seen either app show these tools. The guard itself is tested without them.
- **The test backend `cfsecrets-app` is still online** on Richard's Cloudflare account, with its file bucket.
  Nothing was deleted.

## What Richard runs

Each line is one command. Nothing here was run by this session.

```bash
npm login
```

Signs this Mac in to npm. `npm whoami` answered 401 today, so it is signed out. Puts nothing on npm.

```bash
cd ~/vscode_projects/OpenNoodl/.claude/worktrees/release-and-package-audit-e60bf0
```

Goes to the checkout the tarballs were built from. Puts nothing on npm.

```bash
PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH" scripts/own/publish-npm.sh ~/vscode_projects/OpenNoodl-worktrees/cut-packs-2026-12-22/to-publish
```

Publishes the eight tarballs, in this order, and asks for a one-time code for each. It skips any version npm
already has, and it waits until npm serves each one, with the checksum tested here, before the next.

| order | what it puts on npm | checksum (sha1) |
|---|---|---|
| 1 | `@nodegx/client` 0.1.1: your own code talks to a NodeGX backend; its types now describe who asked for a request and who decided it | `298afe821b447c8d2900990f27b6afe9888cd091` |
| 2 | `@nodegx/preview` 0.2.12: runs an app and its backend on your computer; carries the security work and the chat guard | `287e39edd4ba35623d653f5a14430f6e60304811` |
| 3 | `@nodegx/export` 0.2.8: a node-graph app out as React code | `db4b27499fb379c2d5acb281ca4bbb33035da4a6` |
| 4 | `@nodegx/mcp` 0.2.16: the tool server; carries the security work and the chat guard twice (the backend it runs here, and the Worker it deploys) | `0668ae34188bdfb3f5c3795bafdcf4fc2f405553` |
| 5 | `@nodegx/backend` 0.1.8: the Cloudflare deploy and the backend; carries the security work and the chat guard; the first version under MIT | `32ce7ec47cb4ee9af94d518021f119699bb9ee7d` |
| 6 | `create-nodegx` 0.2.19: the starter; sets a folder up with `@nodegx/mcp` 0.2.16 | `06a693f71534dc4aceb2e34943e3087feac378c7` |
| 7 | `create-nodegx-vibe` 0.2.19: the starter for Mistral Vibe | `23163ba8605608c0e37cc38eceef1a525e346395` |
| 8 | `create-nodegx-cline` 0.2.19: the starter for Cline | `9586b300aec8e4e95a9c31671cac697b59b8104d` |

**If the command stops before publishing anything** and says that learnings are unconsidered: another session has
saved a new lesson since the triage here (see "The kit-learnings gate" below). This line publishes anyway and
records why:

```bash
KIT_HARVEST_SKIP="triaged on 22 Dec, see dev-docs/reviews/release-recut-2026-12-22.md" PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH" scripts/own/publish-npm.sh ~/vscode_projects/OpenNoodl-worktrees/cut-packs-2026-12-22/to-publish
```

**If npm answers "previously staged version"** (most likely for `@nodegx/export`, where the publish stopped on
13 December):

```bash
npx npm@11.15.0 stage list
```

**The same eight publishes by hand**, if the script is not wanted. Run them in this order, and wait for each to show
on npmjs.com before the next, because each later one names an earlier one by its exact version:

```bash
cd ~/vscode_projects/OpenNoodl-worktrees/cut-packs-2026-12-22/to-publish
```

```bash
npm publish nodegx-client-0.1.1.tgz --access public
```

```bash
npm publish nodegx-preview-0.2.12.tgz --access public
```

```bash
npm publish nodegx-export-0.2.8.tgz --access public
```

```bash
npm publish nodegx-mcp-0.2.16.tgz --access public
```

```bash
npm publish nodegx-backend-0.1.8.tgz --access public
```

```bash
npm publish create-nodegx-0.2.19.tgz --access public
```

```bash
npm publish create-nodegx-vibe-0.2.19.tgz --access public
```

```bash
npm publish create-nodegx-cline-0.2.19.tgz --access public
```

**After the publish, two things are still to do, and neither was done here.** The release commits are on the branch
`claude/release-and-package-audit-e60bf0` and are not pushed. The branch holds `cline-dev` as of 18:27 on 22 December,
the release commits and five test fixes (see "After the test fixes were merged"), so merging it into `cline-dev` adds
only the last two. The
publish script's own note expects tarballs packed at a pushed commit; these were packed at one that is not pushed
yet, because this session was told to push nothing. And the
changelog page on nodegx.io is built from the main checkout, so it shows the new entry only after that merge and a
deploy of the site.

## What was built

- **From:** `cline-dev` at `ddfd1aaf8` (22 December, 15:52), merged into this session's branch as `4966ffe66`. Three
  release commits sit on top of it: `95f612cd2` (`@nodegx/preview` 0.2.11 to 0.2.12, and the changelog entry),
  `7f0e342e9` (`@nodegx/client` 0.1.0 to 0.1.1) and `34b6fe56f` (the changelog lines for phase 144). Each version
  change is one line in the package's `package.json` and the same line in `package-lock.json`. The tarballs were
  packed at `7f0e342e9`. `34b6fe56f` changes only `CHANGELOG.md`, and no tarball contains that file.
- **What changed since the tarballs of 13 December** (packed at `00df45d0f`), in what ships: `nodegx-backend`
  (66 files), one file of `noodl-mcp` (`src/tools/backendTools.ts`), one file of `noodl-viewer-cloud`, the types and
  README of `nodegx-client`, and the two version lines. Nothing under `create-nodegx`, the export, the runtime, the
  viewer or the specifications. The preview's own code is unchanged: its tarball differs because it carries the
  backend.
- **With:** Node 22.22.0, a clean `npm ci` of the committed lock file in this worktree (exit 0, 2,921 packages).
  Nothing was linked or copied from another checkout.
- **`@nodegx/backend`'s `dist/tools.json`** names `@nodegx/mcp@0.2.16` and `@nodegx/preview@0.2.12`. It is written by
  the build from the two packages' own version lines.

All twelve packages were packed, to compare each with npm and with the first build:

| package | this build's checksum | against npm | against the first build of 22 December |
|---|---|---|---|
| `@nodegx/node-spec` 0.2.4 | `0d0a77c9…` | the same file npm has | the same |
| `@nodegx/project-contract` 0.2.3 | `a103b26b…` | the same file npm has | the same |
| `@nodegx/canvas-look` 0.1.1 | `a7615531…` | the same file npm has | the same |
| `@nodegx/backend-kit` 0.2.0 | `36ac9d81…` | the same file npm has | the same |
| `create-nodegx` 0.2.19 | `06a693f7…` | npm has 0.2.18 | the same, and the same as 13 December |
| `create-nodegx-vibe` 0.2.19 | `23163ba8…` | npm has 0.2.18 | the same, and the same as 13 December |
| `create-nodegx-cline` 0.2.19 | `9586b300…` | npm has 0.2.18 | the same, and the same as 13 December |
| `@nodegx/export` 0.2.8 | `db4b2749…` | npm has 0.2.7 | the same |
| `@nodegx/client` 0.1.1 | `298afe82…` | npm has 0.1.0 | a new version: the types and README of phase 144 |
| `@nodegx/mcp` 0.2.16 | `0668ae34…` | npm has 0.2.15 | differs: carries the chat guard |
| `@nodegx/backend` 0.1.8 | `32ce7ec4…` | npm has 0.1.7 | differs: carries the chat guard |
| `@nodegx/preview` 0.2.12 | `287e39ed…` | npm has 0.2.11 | differs: carries the chat guard |

Four packages came out byte for byte as the files npm already serves, and four more as the first build's, three of
those as the tarballs graded on 13 December. That is the evidence that this clean build is the same build as the
one that was graded then, apart from the work added since.

**`@nodegx/export` 0.2.8** differs from 13 December's tarball in one file of 53, `dist/index.cjs.map`. The program
itself, `dist/index.cjs`, is byte for byte the same. The map differs in 7 of 61,776 lines, each at a bundled
library's wrapper line: the column number there depends on the length of the folder the build ran in. So nothing a
person runs has changed. If a 0.2.8 was left staged on npm on 13 December, it has the old checksum, and npm will say
so (the "previously staged" line above).

The folders, outside the repository, under `~/vscode_projects/OpenNoodl-worktrees/cut-packs-2026-12-22/`:

- `to-publish/`: the eight tarballs npm does not have.
- `all-twelve/`: all twelve, with each one's pack log.
- `superseded-first-build-DO-NOT-PUBLISH/`: the first build, kept as evidence and marked for deletion on
  29 December. A note in it says why it must not be published.

### The main checkout's uncommitted files

The main checkout (`~/vscode_projects/OpenNoodl`, on `cline-dev`) shows about 7,000 uncommitted paths, so the
question was whether part of the release of 13 December or of the security work exists only there. It was read on
22 December at about 19:00 with a command that writes nothing in it. **None of it is release or security work, and
nothing was copied from it.**

- There is not one uncommitted path under the backend, the deploy package, the preview, the cloud runtime, the
  client, the export, the runtime, the viewer or the three starters. No path names phase 143 or phase 144.
- With every untracked file counted there are 45,358 paths. 45,064 of them are under `dev-docs/`: mostly untracked
  files under two task folders (35,948 under phase 124's, 7,756 under phase 112's), and 159 screenshots that a
  backend test run rewrites.
- One template that was never committed, from 26 to 28 September: `templates/nightbook` (219 files),
  `library/modules/nightbook-kit` (47), 15 test files in `packages/noodl-mcp/tests/tpl011*`, a script and a workflow
  file. No tarball contains a file of it.
- Two files of `packages/nodegx-node-spec` (the DbModel2 scenarios and their recorded results), changed at 17:38 on
  22 December: another session's work in progress on the tests.
- `scripts/devtools/drive-ply-rocket.js`, changed on 11 December. No tarball contains it.
- One old stash, about phase 21. Its content was not read.

The same conclusion comes from the build itself: seven tarballs made here from committed files alone are byte for
byte the ones made on 13 December or served by npm (the table above). The record is
`grades/main-checkout-uncommitted.txt`.

## The checks, and what each showed

Everything in this table ran on this Mac on the second build, at `34b6fe56f`, unless the row says otherwise. The
results are in `grades/`, and the first build's are in `grades/first-build/`.

| check | result | where |
|---|---|---|
| The fixes of 12 December are in the tarballs (`tar-check.mjs`) | 29 of 29 | `tar-check-all-twelve.txt` |
| The rulings of 13 December are in the tarballs (`tar-check-1213.mjs`) | 14 of 14 | `tar-check-1213-all-twelve.txt` |
| The security work is in all four places the backend is carried (`tar-check-1222.mjs`) | 41 of 41, on all twelve and on the eight | `tar-check-1222-*.txt` |
| Its control: the same check on the 13 December tarballs | 1 of 41, as it should be | `tar-check-1222-control-1213-packs.txt` |
| The chat approvals are in all four places (`tar-check-p144.mjs`, new) | 36 of 36, on all twelve and on the eight | `tar-check-p144-*.txt` |
| Its control: the same check on the first build | 1 of 36: only the row for the chat sign-in itself | `tar-check-p144-control-first-build.txt` |
| Fresh install: `npm create nodegx`, the server from the folder's `.mcp.json`, a project created | 5 of 5; the server starts cold in 7 seconds | `cutgrade.txt` |
| The starter's notes and skills in the folder it made | 10 of 10 | the same |
| The packed tool server drives a page | 8 of 8 | the same |
| A page built by the packed `@nodegx/preview` 0.2.12 | 5 of 5 | the same |
| A backend-only project, then `npx @nodegx/preview@0.2.12` starts its backend | 7 of 7, `/health` and `/_admin` answer | the same |
| `npx @nodegx/backend@0.1.8 deploy cloudflare --local`, then the packed client against it | 12 of 12 and 13 of 13; the client a `^0.1.0` range installs is 0.1.1 | the same |
| **The chat guard on the packed backend** (`cha-arm.mjs`, new): an assistant signs in the way claude.ai does, as the app's owner | 8 of 8: nothing that changes a new table is offered, a write is refused and no row is made; once the owner opens one table, add and change are offered for it and never delete; closing it holds on the next request | the same |
| Its control: the same script on the first build's backend | the guard is absent there: 4 changing tools offered, a write accepted, 1 row made | `cha-arm-control-first-build.txt` |
| The packed `@nodegx/backend` on Node 20 says it needs 22.12 before wrangler starts | 3 of 3 | `cutgrade.txt` |
| `npx @nodegx/export@0.2.8 nodegx --version` | 0.2.8 | the same |
| A node-graph app deployed locally: the deploy fetches `@nodegx/mcp@0.2.16` and `@nodegx/preview@0.2.12` as separate programs, and the page and the function answer | 8 of 8 | `s4-graph-function.txt` |
| The tarballs' checksums after both grades | unchanged | the end of both files |
| The security work's own tests on Node (eight `ncb-*` files, with the licence-split and file-address tests) | 10 files, 91 of 91 | `suites.txt` |
| The same security cases on Cloudflare's local runtime (`ncb-workerd.test.ts`, opt-in) | 66 of 66 | the same |
| The chat approvals' own tests on Node (`p144-chat-approvals`, `p144-run-sign-in`) | 49 of 49, in two runs: 38 with the files whole, and the other 11 when their groups run alone | the same, and "What did not pass" |
| The same chat-approval cases on Cloudflare's local runtime (`p144-workerd.test.ts`, opt-in) | 44 of 44, in two runs: 37 with the file whole, and the other 7 when their group runs alone | the same, and "What did not pass" |
| The backend's whole suite, with its browser-driven files | 404 files, 2 failed, 14 skipped; 4,373 tests passed, 3 failed, 383 skipped | the same, and "What did not pass" |
| The tool server's suite (`noodl-mcp`) | 326 files, none failed, 2 skipped; 5,237 tests passed, none failed, 12 skipped | the same |
| The preview's suite | 32 files, 165 of 165 | the same |
| The cloud runtime suite | 18 files, 275 of 275 | the same |
| The client's tests | 23 of 23 | the same |
| The starter's tests (`create-nodegx`) | 45 of 45 | the same |
| The deploy package's tests (`nodegx-backend-npm`) | 11 of 11 | the same |
| The export's date test that was red since 12 December (`date-column.test.ts`) | 12 of 12, since `4fc2974cc` on `cline-dev` corrected the line it quotes | the same |
| The runtime's script-contract test that was red on the first build | 28 of 28, since `fad6a2e5f` on `cline-dev` named its one known row | the same |
| The export suite, **on the first build** (the export's source and tarball are unchanged since) | 187 files; 5,698 passed, 3 failed, 31 skipped | `first-build/`, and "What did not pass" |
| The runtime suite, **on the first build** (the runtime's source is unchanged since) | 220 files; 3,766 passed, 132 failed in 2 files, 138 skipped | the same |
| The viewer suite, **on the first build** (the viewer's source is unchanged since) | 177 files, 2,040 of 2,040 | the same |
| The starter's skills stamp (`stamp.js --check`) | exit 0, "skills: as 0.2.19 shipped" | — |
| Every package the starter names is on npm (`named-packages.js`) | exit 0, 11 of 11 | — |
| The quick gates: thirteen type checks, then the ratchets and checks (`gates-quick2.sh`) | 21 of 24 exit 0; the other three are in "What did not pass" | `gates-quick.txt` |

The first build's fresh-install grade had one void run, kept as `first-build/cutgrade-run1-void-start-timeout.txt`.
The tool server took 62 seconds to start cold, because the Mac was at a load of 50 to 500 until mid-afternoon, and
the check's client gave up at 60. The check now waits up to five minutes and records the time.

Three rows of the content checks were wrong when first written, and were corrected before the results above. One
still looked for preview 0.2.11. One looked for `CF-Connecting-IP` in capitals where the built Worker has it in small
letters. One looked for a sentence that is only in a comment of the source, which no bundle contains. Each control
was run again after its correction.

## What did not pass, and why

### On the second build

**Known before today.**

- Backend, `ac2-page-editor-drag-drive.test.ts`: one test, open since 3 December as CI1203-AC2DEFECTQUERY. It is a
  check that an old defect can still be reproduced, and it reads the same today as then. Another session changed
  the test on `cline-dev` at 18:27 (`deaa10596`), after the commit this build is based on.
- The preview's type check (`npm run typecheck:preview`) reports two errors. Both are in one test file, and have
  been since 26 October. GitHub's Typecheck job does not run this check, and the preview's suite passes, because
  the test run does not check types (REL1222-PREVIEWTESTTYPES, filed today). The other twelve type checks pass.
- The bug ledger's own header check counts 210 problems, all in rows older than this session.

**A fault in a test's own set-up.** Each is filed in `dev-docs/bugs/`.

- The chat approvals' two test files, run whole on this Mac while it was quiet: 11 tests failed on Node and 7 on
  Cloudflare's local runtime. Every one stopped in its set-up with the backend's own answer `429 Rate limit exceeded
  for admin requests (300/min, burst 100)`. The file ran in 6 seconds, and its set-up sends admin requests faster
  than the limit allows. Run group by group, all 18 pass and no log holds a 429. In the whole backend suite an hour
  later, with the Mac busy again, the Node file passed 46 of 46 in 88 seconds. Phase 144 measured the same 46 and
  44 earlier in the day, on a slow Mac (REL1222-CHATESTADMINLIMIT). The limit is working as designed; the test does
  not allow for it.
- Backend, `def009-public-write-default.test.ts`: two tests, in the whole suite at a load of 100. It sends 40 calls
  and expects the thirty-first to be refused. The limit gives one call back every second, and the first thirty took
  longer than that. Alone, at the same load, it passed 18 of 18 twice (REL1222-DEF009BURSTFLAKE).
- The lint ratchet cannot run in this worktree: it sits inside the main checkout, and ESLint reads both
  `.eslintrc.js` files and stops (REL1222-LINTNESTEDWORKTREE). GitHub's Lint job passed on `ddfd1aaf8`, and the
  release commits change no file that is linted.

**A random draw of the day, in a test of the tests.**

- Runtime, `conformance.test.ts`, on 22 December's seed (20809): three tests fail here and on GitHub. In all three
  the runtime agrees with its specification on every scenario and on all 200 random sequences, with 0 divergences.
  What fails is the check of the test's own strength: eleven copies of a specification that are broken on purpose
  are not told apart by that day's sequences (DbModel2 nine, the WebSocket node one, Logic Builder one). With the
  seed of 13 December the same three pass, on the same source. Another session found the same eleven that
  afternoon and killed them with hand-written scenarios (P137-DAYSEED, P137-DAYSEEDWS and N11-SEED20799, fixed by
  `383bbe277` on `cline-dev`, after the commit this build is based on). The row filed here, REL1222-SEED20809, is
  marked as their duplicate.

### On the first build only

These were red in the morning's runs, while the Mac was at a load of 25 to 500 on 8 cores. Each is green on the
second build or has its cause named.

- Backend, `brg-005-conformance-postgres.test.ts` (21 tests) and `ont-005-mutants.test.ts` (2 tests): both ran out
  of a time limit on the local Postgres. On the second build they pass, in 45 and 137 seconds.
- Backend, `p115-hst015-durable-object-reds.test.ts` (2 tests): it calls `python3`, and the first one on this Mac's
  path is Apple's 3.9, which lacks the function it uses. With Homebrew's Python first, as in the second build's
  runs, it passes (REL1222-PY39FIRSTONPATH).
- Backend, `dep-002-serve-app.test.ts` (1 test): it compares two backends route by route, and once their request
  budgets run low the two can answer one request differently. Alone it passed, failed and passed. It passed in the
  second build's suite. The ledger has had this since 3 December as CI1203-DEP002ADMIN429, and another session
  fixed the test on `cline-dev` on 22 December; the row filed here, REL1222-SERVEAPPLIMITFLAKE, is marked as its
  duplicate.
- Runtime, `conformance.test.ts`: its set-up plays 200 random sequences against every node specification and has
  thirty minutes. It ran out, so the 126 tests that wait on it failed with it, and five more ran out of their own
  limits. None was a failed check. GitHub ran the same file to the end in 24 minutes, and only the three tests
  above failed there.
- Runtime, `script-contract.test.ts` (1 test), and export, `date-column.test.ts` (1 test): both were faults in the
  test, corrected on `cline-dev` the same day. Both pass on the second build.
- Export, `html-state-and-scripts.test.ts` (one test, a five-second limit) and `html-the-small-kinds.test.ts` (one
  test that reads a page before an animation frame). Both passed when run alone afterwards: 26 of 26 and 11 of 11.

### After the test fixes were merged

In the evening a session of its own fixed the five test and tooling faults filed here, on the branch
`claude/xenodochial-diffie-3d80d9`. On Richard's go ("Merge it here") that branch was merged into the release branch
as `29ac72eaf`. Its commits touch tests, `.eslintrc.js`, `.github/workflows/pr.yml` and the bug rows, and no file
that ships. **The eight tarballs were not rebuilt and are unchanged.**

Run again here after the merge, one at a time (`grades/after-merge.txt`):

| check | before | after the merge |
|---|---|---|
| `npm run typecheck:preview` | exit 2, two errors | exit 0 |
| `npm run lint:ci` in this worktree | could not run | runs: 894 errors against a baseline of 3,916, exit 0 |
| The chat approvals' tests on Node, whole | 38 of 49 on a quiet Mac | 49 of 49, three times, no 429 |
| The same on Cloudflare's local runtime, whole | 37 of 44 on a quiet Mac | 44 of 44, twice, no 429 |
| `def009-public-write-default.test.ts` | 16 of 18 in the suite | 18 of 18 |
| The depth test with Apple's Python first on the path | 5 of 7 | 7 of 7 |
| The preview's deploy test whose types were wrong | passed, types unchecked | 9 of 9 |

One caution about the two chat-approval rows. The fault showed on a quiet Mac, and the Mac was at a load of 17 to 79
for these runs, where the unfixed files pass too. So these runs show that the merged files work, and not, by
themselves, that the fix does. What shows the fix is the fixing session's own control, written in the bug row: with
the limit's refill cut to a twentieth, the unfixed file failed 11 of 46 and the fixed one passed 46 of 46. That
control was not repeated here.

One new row came with the branch and is open: REL1222-LINTBASELINESLACK. The lint ratchet's baseline says 3,916 and
the real count is 894, so about 3,000 new errors could land before the Lint job went red.

### GitHub's checks

- **On the commit this build is based on** (`ddfd1aaf8`, run 51088066698): twelve of thirteen jobs passed, among
  them Typecheck, Lint, both builds and the editor's tests. The package-test job ran all 21 packages, and 19 were
  green: the export (5,701 tests passed), the viewer (2,040), the tool server (5,235), the specifications (2,124)
  and the preview among them. The runtime failed the three seed tests above and nothing else. The backend failed
  9 files, 34 tests. This was the first run in which the backend's browser-driven files could start on GitHub at
  all. Five of the nine could not open the Date Picker's calendar: the runner has no mouse, and the picker then
  keeps the browser's own date control, as it should on a phone. Two more were faults in a test's set-up or
  clean-up. The last two are `ac2-page-editor-drag-drive` and `dep-002-serve-app`, both above. On this Mac, seven of
  the nine passed in the second build's suite. Another session read each cause the same day and filed it
  (P137-NOPOINTER, P137-TWOFETCHES, P137-P140PROFILE). The record is `grades/github-run-51088066698.txt`.

- **On the commit the first build was made from** (`7ff752605`, run 51035315939): twelve of thirteen jobs passed.
  The package-test job failed on two tests that were faults in the test. Another session fixed both on `cline-dev`
  the same day (`fad6a2e5f`), made one red package stop the others from being skipped (`c621421fd`), and made the
  backend's tests start in a fresh checkout (`4fc2974cc`). All three are in this build's base.
- **On `c621421fd`** (run 51053485801) the package tests ran for all 21 packages. Eighteen were green, among them
  the tool server (5,234 tests passed). Three were red: the export on the date test that is fixed since; the runtime
  on the three seed tests above; and the backend, where 47 browser-driven files could not start and one more failed
  three tests because the runner had not built two files first, which `4fc2974cc` fixes. The record is
  `grades/github-run-51053485801.txt`.

### What reached `cline-dev` after this build

Between 17:08 and 18:27 on 22 December another session pushed four commits to `cline-dev` (`383bbe277`,
`ea246df2b`, `b21cc46f8`, `deaa10596`). They are tests and bug rows: the scenarios that kill the day's eleven
survivors, and fixes for the test faults GitHub showed. **None is in the tarballs, and the release was not built a
third time for them**: nothing in them changes what a person who installs the packages can do today, the branch
keeps moving, and every new build needs its checks again. Two of them touch a file that a package carries, so the
next release differs here:

- One line in the page-drawing harness (`scripts/devtools/render-report.js`), which `@nodegx/mcp` carries in
  `dist/render-harness/`. It tells Chrome that the machine has a mouse. With it, a page report made on a server with
  no mouse draws the page as a desktop visitor sees it. `@nodegx/mcp` 0.2.16 as packed here behaves as 0.2.15 does
  today.
- The node specifications' scenarios, their recorded results, and the list of equivalent mutants. The scenario
  files are inside the tarball of `@nodegx/node-spec`, whose 0.2.4 is on npm. So from `383bbe277` on, a build of the
  source is no longer the published 0.2.4. **The next release therefore needs `@nodegx/node-spec` 0.2.5.** Without
  it the publish script skips the package as "already published" while its content has changed. That is the trap
  the preview was in today: its 0.2.11 on npm lacks the security work, and only a new version could carry it.

In the evening these four commits came into the release branch with the test fixes (merge `29ac72eaf`). The
tarballs are still the ones packed at `7f0e342e9`.

At 20:23 `cline-dev` gained two more commits, which are not on the release branch. One of them (`ee67d46d3`) fixes
a fault in a file `@nodegx/mcp` carries (`dist/render-harness/render-from-disk.js`): for a project whose Router has
no name, a page report drew the start page for every page. `@nodegx/mcp` 0.2.16 as packed has the old line, as
0.2.15 does. A newcomer does not meet it: the three projects the fresh-install checks made all have a Router named
`Main`, and so do all 18 Routers in the committed templates. It goes out with the next release.

Merging the release branch into `cline-dev` as it stood at 20:23 has no conflict (`git merge-tree`, exit 0).

### The kit-learnings gate

The publish command runs `scripts/kit-learnings/harvest.mjs --gate` first, and stops if any lesson saved in the last
14 days has not been considered for the starter's skills.

This session went through the list seven times on 22 December and marked 69 items in the ledger
(`~/.nodegx/learnings/considered.json`, which is outside the repository): 65 as true only of the project they came
from, 3 as private, and 1 as something a skill already says. None was written into a skill. Most were other
projects' notes about their own state, or faults in this repository's tests. After the last pass, at 21:26, the gate
read "kit learnings: none unconsidered in the last 14 days" and exited 0.

It will stop again as soon as any session saves a new lesson or changes a listed one, which happened six times
during the day. **Expect it to have stopped again by the time the publish command runs**, and use that line. The line with `KIT_HARVEST_SKIP` in "What Richard runs" is for that case.

### One known defect ships

`SW1512-CALLTOOLBYPASS`, high, open in `dev-docs/bugs/`: a Claude Code rule that forbids one NodeGX tool by name can
be got round through `call_tool`. It is in `@nodegx/mcp` 0.2.16 as it is in the 0.2.15 on npm today. Five more rows
from the same week are open at medium or low (`SW1512-READNOEXPECT`, `-PLANMODEBLOCKED`, `-DARKTOKENS`,
`-RESUMEREBIND`, `-ICONPNG`).

Phase 144 names its own limits in its README, section 4. The one a person is most likely to meet: the approval
covers workflows, and a row an assistant adds to a table the owner opened can carry anything its person may write.

## What was not checked

- **The live test of the chat approvals with claude.ai and ChatGPT.** Richard has to sign in himself. Every check
  here plays the assistant with a script.
- The editor's own test run (`test:ci`) was not run here. The editor is not in any of the eight packages. GitHub's
  editor job passed on `ddfd1aaf8`.
- The export, runtime and viewer suites were not run again here on the second build. Their source is the same as
  on the first build, the export's tarball is byte for byte the same, and GitHub ran all three on the commit this
  build is based on: the export and the viewer green, the runtime red only on the three seed tests.
- The specification package's suite was not run here. GitHub ran it green on `ddfd1aaf8` (2,124 passed), and its
  tarball is byte for byte the one already on npm.
- The 37 broken versions that phase 144 used to prove its own tests were not run again.
- The new changelog lines for the security work were not run through the copy checker. Those for the chat approvals
  were (`written`, offline), and what it flagged was corrected.
- Nothing was run on Windows. On Linux only GitHub's jobs ran: the fresh install was not tried there.
- Whether a 0.2.8 of `@nodegx/export` is staged on npm from 13 December: this Mac is signed out of npm, so it could
  not be read.

## The stray Cloudflare Worker and bucket

Read only. Nothing was deleted or changed.

- **The Worker `cfsecrets-app` still exists.** Its `/health` address answered 200 on 22 December, as
  `"service":"nodegx-backend","backendId":"cfsecrets-app"`, with its rules enforced.
- **The bucket `cfsecrets-app-files` still exists** (made on 12 December), by `wrangler r2 bucket list`.
- A second bucket, `nodegx-cfthumb-test-files` (30 November), looks like another test leftover. `hst-campus-files`
  and `the-marketplace-files` belong to real apps.

Whether to delete them is a question on the ruling sheet.

## Follow-ups, not done here

- Merge this branch into `cline-dev`, push, and deploy the site so the changelog page shows the entry.
- The live test of the chat approvals, by Richard.
- The five rows filed today that were open are fixed and merged here (see "After the test fixes were merged").
  REL1222-LINTBASELINESLACK is open: run `npm run lint:baseline` and commit the lower number. Two more rows filed
  today turned out to be duplicates of rows another session fixed on `cline-dev` the same afternoon.
- The page-report fix for a Router with no name (`ee67d46d3` on `cline-dev`) is not in `@nodegx/mcp` 0.2.16.
- `@nodegx/node-spec` needs 0.2.5 at the next release (see "What reached `cline-dev` after this build").
- `OVN1211-CLIENTUNPUBLISHED` in `dev-docs/bugs/` is still marked open and high. `@nodegx/client` 0.1.0 has been on
  npm since 13 December, so the row is out of date.
- Studio 0.2.1 carries its own copy of `@nodegx/mcp` 0.2.11 and gets none of this until it is cut again.
