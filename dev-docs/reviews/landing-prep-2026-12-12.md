# Landing `backend-first` on `cline-dev`: the prep, 2026-12-12

Branch **`w3-landing-prep`** (worktree `~/vscode_projects/OpenNoodl-worktrees/w3-landing-prep`): `backend-first`
6acf1e0d8, with `origin/cline-dev` 7428ace9b (the 0.4.7 release cut, 7 commits) merged in, and five fixes.
`cline-dev` fast-forwards to it: 216 commits, 15 of them on top of `backend-first`. Nothing is pushed, published, deployed or merged into `cline-dev` or
`backend-first`. The primary checkout was not edited or built in.

## Read this first

1. **A spec has been deploying to your Cloudflare account.** Since 2026-12-11, every run of
   `community-cfsecrets-deploy-guide.test.ts` ran a real `wrangler deploy`: a Worker named `cfsecrets-app` and a
   bucket `cfsecrets-app-files`. wrangler's logs show 7 uploads between 12-10 and 12-12. One of them was mine, at
   13:53 today, when I ran the file alone to see why it was red. It is fixed (b0cfa22b4) and the full backend suite
   then ran with no upload. **You need to delete the Worker and the bucket in Cloudflare's dashboard.** Nobody holds
   its admin credential. Row LANDPREP-CFSECRETSUPLOADS.
2. **The branch is green except three reds, all there before the merge**: `ac2` (backend), Logic Builder on today's
   conformance seed, and the `tsfixme` ratchet. The merge itself broke nothing.
3. **The primary checkout has uncommitted edits to six files the landing also changes.** The fast-forward will
   refuse until they are dealt with (below). Two of them are a peer's work that this branch now carries.

## The merge

One conflict, `packages/nodegx-node-spec/package.json`: I took the release's version (0.2.3) and backend-first's
description. `CHANGELOG.md`, `package-lock.json`, the four golden files and the kit type copies merged by
themselves. After it: `check-lockfile-workspaces` passes (30 workspaces), `catalog:check` and `spec-golden:check` pass.

`p142-checkpoint-store` needed no merge: it is the same commit as `backend-first` (6acf1e0d8), and its worktree is clean.

## The gates

Run 13:52–15:35, one suite at a time at `nice -n 19 … --runInBand`, on Node 22.22.0. Before any build, the 18 links
into the primary's build output were replaced by copies. Then built here: runtime types, core, canvas-look,
node-spec, export, backend (with the admin app), client, mcp, preview. The primary's build files kept their
timestamps. The editor's viewer and deploy bundles were not rebuilt (they are the primary's copies).

| Gate | Result | Reds | Cause |
|---|---|---|---|
| typecheck backend (service + admin app), client, mcp, where-contract, backend-contract, viewer-cloud, runtime, viewer-react, node-spec | 0 errors each | 0 | |
| typecheck backend specs (`typecheck:backend-tests`) | 8 errors | 8 | already red on backend-first (P138-BOS-SPECSTYPECHECK); the merge touched no backend file |
| typecheck noodl-preview | 2 errors | 2 | already red on backend-first: `dep-002-full-stack-deploy.test.ts` reads `fullStack.automations` (n8 recorded it) |
| **nodegx-backend** | 384 files; 4,474 tests: 4,201 passed, 1 failed, 272 skipped (2,756 s) | 1 | `ac2-page-editor-drag-drive`: already red (CI1203-AC2DEFECTQUERY, open since 12-03) |
| **noodl-mcp** | 320 files; 5,217 tests: 5,204 passed, 1 failed, 12 skipped (901 s) | 1, fixed after | `tpl013Edition`: fixed in 357e83fef, then 162/162 alone |
| **editor `test:ci`** | 3,090 specs, 0 failures (seed 98328, HEAD c11d7b3a9) | 0 | |
| nodegx-client | 18/18 | 0 | |
| where-contract | 62/62 | 0 | |
| viewer-cloud | 275/275 | 0 | |
| backend-contract | 10 files, 237/237 | 0 | |
| node-spec, without `stranger.test` | 42 files, 2,078/2,078 | 0 | |
| export, the three spec files the merge changed | 36 passed, 2 skipped (the nightbook rows, skipped by name) | 0 | |
| runtime `conformance.test.ts` (seed 20799) | 257 tests: 131 passed, 1 failed, 125 skipped | 1 | Logic Builder: already red on this seed (N11-SEED20799). Javascript2, red this morning, now passes: the release's 22b9749be fixed it |
| `canon-check` | exit 0 | 0 | |
| ratchets: lint, colours, vocabulary, type size, CSS icons | pass | 0 | |
| ratchet: `tsfixme` | 67 over the baseline (64 in specs, 3 in src) | 1 | already red on backend-first; the merge adds none. New row LANDPREP-TSFIXMEOVER |
| `bugs.js check` | 189 problems, as before; none in the rows touched here | 0 | |

The backend total is 4,474 against the morning's 4,469: +5 is P142's checkpoint specs and the new guard arm.

## What was fixed

| Commit | What |
|---|---|
| afda8533e | **P138-NGINXFAMILIES.** `deploy/nginx.conf` forwards `/.well-known`, `/analytics`, `/analytics.js`, `/connector` and `/proposals`. A dot is written `\.` in the conf, and the spec reads it back. `SELF-HOSTING.md` lists the five as reserved names. `deploy-assets` 22/22 |
| b0cfa22b4 | **LANDPREP-CFSECRETSUPLOADS** (`community-cfsecrets`). BOS-003 made a project with no cloud function skip step 1, so the arm that expected the bundler's refusal went all the way to `wrangler deploy`. The spec's project now has a cloud function, every deploy call carries `--dry-run`, and an arm fails if one doesn't. 13/13 |
| 357e83fef | **N4-TPL013DRIFT** (`tpl013Edition`). The shipped Star Class copy was right: it is the English-only edition you ruled on 2026-10-15. The generator edit that wrote it was never committed. It sat as an open edit in the primary. I committed that edit as it stands there, byte for byte. The template itself is unchanged |
| c9da82cc0, c11d7b3a9, 6d643a19c | the bug rows |

## What was not fixed

- **`ac2`.** Its row says each fix changes what the spec claims. That is a ruling, and each run takes 8 minutes.
- **Logic Builder on seed 20799.** It needs a hand scenario that kills one `drop-set` mutant. Not quick.
- **`tsfixme`.** Either 67 real types or `npm run tsfixme:baseline`. The gate exists so that someone decides.
- **The backend specs' typecheck and the preview typecheck.** Both already have rows.
- The core-ui typecheck's 45 errors: not run, left as told.

## What was not run

- The whole noodl-runtime suite (only `conformance`), viewer-react, noodl-preview, project-contract, core-ui,
  create-nodegx, the export suite beyond the three merged files, node-spec's `stranger.test`, the editor's `test:main`.
  The merge changed none of their sources except the export's three spec files and `conformance.test.ts`.
- No second full backend or mcp run after the fixes. Each fixed file was re-run alone, and the backend suite ran
  after the nginx and cfsecrets fixes.
- No drive of the editor or a page. No deploy, publish or sign-in.

## To land it

Every command below is for the primary checkout, `~/vscode_projects/OpenNoodl`, on `cline-dev`. I ran none of them.

**1. Clear the six files.** These have uncommitted edits in the primary, and the landing changes them too:

| File | State in the primary | What a three-way merge would do |
|---|---|---|
| `packages/noodl-mcp/tests/tpl013Edition.ts`, `tpl013Edition.test.ts` | modified | identical to what lands; put them back |
| `dev-docs/BOARD.md` | modified | merges cleanly |
| `dev-docs/bugs/p115-hst004-rulefive-…md` | modified | 1 conflict |
| `package-lock.json` | modified (an install on 12-11 rewrote it) | 3 conflicts; take the incoming one |
| `dev-docs/bugs/guild-mcplocalonly-…md` | untracked, an older copy (`needs-ruling`) | the incoming one is the fixed row; move the old one away |

Check the two TPL-013 files still match, then put them back:

```bash
git diff --stat w3-landing-prep -- packages/noodl-mcp/tests/tpl013Edition.ts packages/noodl-mcp/tests/tpl013Edition.test.ts
```

```bash
git checkout -- packages/noodl-mcp/tests/tpl013Edition.ts packages/noodl-mcp/tests/tpl013Edition.test.ts package-lock.json
```

```bash
mv dev-docs/bugs/guild-mcplocalonly-the-mcp-backend-tools-cannot-reach-a-deployed-backend.md /tmp/guild-mcplocalonly.old.md
```

`BOARD.md` and the `p115-hst004` row belong to whichever session edited them: commit them on `cline-dev` first, or
save them as a patch and apply it after (`git diff -- dev-docs/BOARD.md dev-docs/bugs/p115-hst004-rulefive-a-new-projects-claude-md-opens-a-list-at-5.md > /tmp/primary-open.patch`, then `git checkout --` the two).

**2. Fast-forward.**

```bash
git merge --ff-only w3-landing-prep
```

If you committed `BOARD.md` in step 1, a fast-forward is no longer possible: use `git merge w3-landing-prep` instead.

**3. Install once** (LAND1212-WHERECONTRACTLINK). The primary has no `node_modules` link for `@nodegx/where-contract`,
`@nodegx/client` or `@nodegx/backend`:

```bash
npm install
```

**4. Rebuild what runs from the primary.** Its build output is still `cline-dev`'s:

```bash
PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH" npm run build:sidecars
```

Quit Claude Desktop's NodeGX server first, or restart it after: it runs `packages/noodl-mcp/dist`.

**5. Bring `backend-first` along**, so the next worktree starts from the landed tree:

```bash
git -C ~/vscode_projects/OpenNoodl-worktrees/backend-first merge --ff-only w3-landing-prep
```

**6. Push**, when you want it on GitHub: `git push origin cline-dev`.

## By hand, yours only

- Delete the Worker `cfsecrets-app` and the bucket `cfsecrets-app-files` on Cloudflare.
- Rule: should `deploy` refuse to upload under a test runner unless a spec asks for it? Nothing stops the next spec.
- The sibling branches (`w3-client-proposals`, `w3-review-window`) are not in this branch. They merge after.
- `HEAVY.lock` in `OpenNoodl-worktrees/` is an empty folder from 10-31. I didn't use or remove it.
