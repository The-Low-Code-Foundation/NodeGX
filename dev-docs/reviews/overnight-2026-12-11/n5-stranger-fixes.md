# n5: fixing the stranger's top findings (overnight 2026-12-11)

Branch `n5-stranger-fixes`, cut from `n1-kit-stranger` 78ed8adff (itself `backend-first` b5241e958 plus n1's review and
one skill line). Worktree `OpenNoodl-worktrees/n5-stranger-fixes`. Nothing pushed, published or deployed. Nobody was
awake, so every ruling below is a reversible default, listed under "Needs Richard".

**In short.**
- **Fixed:** 14 OVN1211 rows, in 13 commits, each with a spec run on a real backend or server: all six named in the
  task, then seven more by rank.
- **Not fixed:** RESUMEUNBOUND needs a ruling; CLIENTUNPUBLISHED (a publish) and DRIVEPAGESELECT were skipped.
- **The re-run:** from packs of this branch, **the candle-shop stranger now uses `propose`**, in the shape the skills
  teach. The owner approves, edits or rejects every price in *Waiting for you*, signed in with their own account. It
  met two new things, filed: REVIEWUNROLLED (a workflow can't loop over records, so the review was unrolled into 40
  slots) and REJECTNOVALUES (a rejection hands on empty `values`).
- **Gates:** no suite went red because of n5; each red file was checked against backend-first.

## Rows

One bug per commit, each with its regression spec, run before the commit (and a control where the spec says one was
measured). The bug files carry `status: fixed`, the commit and the regression (b238be7c3).

| # | row | result | commit | regression (run) |
|---|---|---|---|---|
| 1 | PROPOSEBATCH | fixed: recommendation (a), no engine change. One row per suggestion, a `db-change` trigger on the table's `create`, a small workflow per row whose first step is `propose`. Proven on a real backend: three rows from one review run, and three written at the same moment, each get a proposal (the change trigger's loop guard, depth 1, drops none); approve, edit (the editable field only; an edit of another is 400) and reject each do what they say | 01621815b | `nodegx-backend/tests/ovn1211-propose-per-row.test.ts` 3/3 |
| 1 | PROPOSEUNTAUGHT | fixed: both skills teach `propose` (a section in `nodegx-first-project`, a paragraph and that example in `nodegx-plain-code-beside` §3); the step catalog's `propose` notes say how to ask about many things. The seeded folder note lists no step kinds, so it is unchanged | 01621815b | `create-nodegx/test/create.test.js` |
| 2 | ADMINFORAPERSON | fixed: `forAPerson`, the tool's description and the skill agree. The person gets their own account, `set_backoffice_access` gives a role pages, and they sign in at `/_admin`. An approver goes in the built-in `approver` role and sees *Waiting for you* | f4c3c5a64 | `noodl-mcp/tests/backendTools.test.ts` 32/32 |
| 3 | BACKENDONLYSTART | fixed: `npx @nodegx/preview <folder>` on a `backendOnly` project starts its backend and prints the address and `/_admin`, with no ✗; it needs no viewer runtime, and `--open` opens the back office. With no backend yet it says to call `provision_backend` and exits 1. The folder note and the skill name it. Control: without the branch, both cases fail on "✗ No renderable root node found" | cdc6f9cc5 | `noodl-preview/tests/ovn1211-backend-only-start.test.ts` 2/2 |
| 4 | SYSTEMRUNOWNER | fixed (default, under Needs Richard): the record step runs inside the caller's function run, the mechanism a cloud function already had (OPENSTAT, "the caller owns it"), so a system-run workflow's create into a creator-owned table gets the caller's ACL. Control: without it, both cases fail (Ben reads Ana's booking) | e96d2001e | `nodegx-backend/tests/ovn1211-system-run-owner.test.ts` 2/2 |
| 5 | BACKENDKITUNBUMPED | fixed in source: the kit is 0.2.0 and the P124 editor pins `^0.2.0`; not published. The gate is added: `npm run precut:packages` (create-nodegx) runs `npm view` on every package the note and skills name. Today it fails on `@nodegx/client` | aa8a201a6 | `create-nodegx/test/named-packages.test.js` 1/1; the gate run: 10 resolve, `@nodegx/client` 404 |
| 6 | CALLTOOLBYPASS | fixed (default, under Needs Richard): `call_tool` refuses an advertised `deploy_`/`restore_`/`delete_`/`revoke_`/`rotate_` tool and says to call it by name. The resident-surface gate passes | 06c51c965 | `noodl-mcp/tests/ovn1211CallToolBypass.test.ts` 3/3; `toolDisclosure.test.ts` green |
| 7 | FNPERMWARNWORKFLOW | fixed: a rule counts a callable workflow as served, and its warning names no trigger. Triggers are unchanged (a function target runs a graph function). The lookup runs only for a rule: run for triggers too, it pushed `p127ProjectFiles` past the admin rate limit (burst 100) | 4bce35175 | `noodl-mcp/tests/ovn1211FnPermWorkflow.test.ts` 3/3, `p127ProjectFiles` 16/16, `p127FunctionTarget` green |
| 7 | VALIDATEPREFIX | fixed: a called run refused by `validate` answers with the rules' own messages (`error`, plus `messages`) | 295008c52 | `nodegx-backend/tests/ovn1211-validate-says.test.ts` 3/3 |
| 7 | HEALTHWORKFLOWS | fixed in the Node server: `/health` has `automations: { workflowCount, callable }`. The Worker's health body is not changed | 86abf0983 | `nodegx-backend/tests/ovn1211-health-workflows.test.ts` 1/1 |
| 7 | RUNWORKFLOWPAYLOAD | fixed: the payload is described as `body`, and a payload that is only `{ body }` gets a note | b07af153e | `noodl-mcp/tests/p139InboxTools.test.ts` green |
| 7 | EXAMPLESUCCESSWORD | fixed: "comes back on `out-sum`" in the example, the enriched catalog (`merge.js --check` clean) and three docs-site pages | b3ab14801 | `noodl-mcp/tests/ovn1211ExampleSuccessWord.test.ts` |
| 7 | RECORDSAPIHIDDEN | fixed: the Function's `functionScript` port doc names `Noodl.Records.query`/`create`/`save`/`count`/`delete` | 9a3ec19bd | `noodl-mcp/tests/ovn1211RecordsApi.test.ts` |
| 7 | PLAINHTMLCLIENT | fixed in docs: the README and the skill give the one-file form for a page with no bundler | 21a12cec6 | `nodegx-client/test/plain-page.test.mjs` (client suite 16/16) |
| 7 | RESUMEUNBOUND | **needs a ruling**, nothing changed: the briefing the stranger resumed with already named the folder's project and said to open it (OWN023). What's left is auto-binding, which changes "a server starts unbound" for every client | — | — |
| 7 | CLIENTUNPUBLISHED | skipped: the fix is a publish, which this session may not do. The new pre-cut gate catches it | — | — |
| 7 | DRIVEPAGESELECT | skipped, for time: a new `drive_page` verb, and its test needs a page with a Dropdown driven in Chrome | — | — |

(SKILLRUNASBULLET was fixed on n1, 0cf639ebf.)

**Where n5 differs from the brief.** SYSTEMRUNOWNER's opt-out is not a new `owner: "none"`. It is what the backend
already had: the step gives its record an `ACL` field of its own (`{ "*": { "read": true } }`), as a cloud function
passes `acl`. The record's `owner` stays empty, as it does for a cloud function's (OPENSTAT), so a table whose
`update` rule is `"creator"` does not count the caller. The ACL decides; the rules note says this.

## Gates

All of it ran as `nice -n 19 … --runInBand`. n2's MCP suite ran for over an hour of this session. The single specs
behind each commit, then the packs, ran beside it at `nice 19`, so the 3-hour budget held. The whole suites ran one at a
time after it had finished; the backend suite overlapped the shop round's last minutes. The comparison is the same
file run at n1-kit-stranger 78ed8adff (backend-first b5241e958 plus docs), or n2's own run where noted.

| gate | n5 | backend-first (n1) | verdict |
|---|---|---|---|
| nodegx-backend, whole suite | 366 files: 3,523 passed, 5 failed (4 files), 252 skipped; 47 files didn't load (`@nodegx/export` unbuilt in this worktree) and were re-run once it was built: 546 passed, 7 failed (2 files) | the 4 files: the same 4 tests fail, plus dep-002 passes | **no new red from n5.** `deploy-assets` (route families `proposals`, `connector`, `.well-known` not in the nginx map), `community-cfsecrets-deploy-guide`, and `p135-odt003-prebuilt-worker` ×2 are red at backend-first. `dep-002` was a 401/429 rate-limit race: 13/13 alone. `isl045-instanceroot-drive` (6) needs the viewer runtime a worktree doesn't have. `ac2-page-editor-drag-drive` (1, its defect-arm control) can't run at n1 without building there; it touches nothing n5 changed |
| noodl-mcp, whole suite | 308 files: 5,128 passed, 5 failed (4 files), 11 skipped; 681 s | n2's branch (backend-first + n2), 309 files: 5,146 passed, 4 failed (`instructions` ×2, `tpl013Edition`, `sbr013Doctrine`) | **no new red from n5.** The same 3 files as n2 (`instructions` ×2, `tpl013Edition`, `sbr013Doctrine`). The fourth, `own019PreviewOwnedBackend`, is the worktree: n5's preview `dist` is a real build with no viewer runtime beside it ("The deployed viewer runtime is missing"), and n2's is a link into the primary checkout, which has one |
| noodl-mcp, every spec n5 touched | `backendTools` 32/32, `p127ProjectFiles` 16/16, `p127FunctionTarget`, `p139InboxTools`, `ovn1211CallToolBypass` 3/3, `ovn1211FnPermWorkflow` 3/3, `ovn1211ExampleSuccessWord`, `ovn1211RecordsApi`: all green | — | green |
| MCP token budget (`toolDisclosure`, `nodeDocBudget`, `rel011cAdminSurfaces`) | green | n2: resident surface 8,280 of 8,280 | green: n5 adds no resident tool, and `get_backend_admin_dashboard`'s description got shorter |
| `instructions.test.ts` | 2 red (BST-006 capture: "69 tools" vs 74) | the same 2 red at 78ed8adff | there already (Needs Richard 6) |
| node catalog `merge.js --check` | "Committed enriched catalog is up to date", 180/180 nodes, 116 examples | — | green |
| create-nodegx `node --test` | 44: 42 pass, 2 fail (`--vibe`, `--cline` wrappers) | 43: 42 pass, 1 fail (`--cline`) | harness: the wrappers resolve `create-nodegx` from the primary checkout through `node_modules`; `--vibe` fails at n5 because n5's `nodegx-first-project` skill now differs from the primary's |
| nodegx-client `npm test` | 16/16 (build + specs) | — | green |
| noodl-preview | `ovn1211-backend-only-start` 2/2 (and its control) | — | the rest of the suite needs the viewer runtime (`noodl-editor/src/external/deploy`), which a worktree lacks: not run |
| `npm run precut:packages` (new) | exit 1: `@nodegx/client` is not on npm; 10 others resolve | — | the gate doing its job (CLIENTUNPUBLISHED) |
| `node scripts/bugs.js check` | nothing about any OVN1211 row | — | green for this branch's rows (its 189 problems are older rows) |

## The re-run: the candle shop, from fresh packs

**Yes: the stranger now uses `propose`, in the taught shape, and the owner decides every price.**

**How it ran.** Packs from n5 HEAD (13 fix commits): create-nodegx 0.2.17, mcp 0.2.14, backend 0.1.6, preview 0.2.9,
export 0.2.6, client 0.1.0, backend-kit 0.2.0. Same versions as n1, so the stranger meets what the next cut would carry.
I checked inside the tarballs before the round: the call_tool refusal and the rule warning in `noodl-mcp.cjs`, the
propose note and the caller's run in `dist/backend/cli.js`, the backend-only start in `noodl-preview.cjs`, and the new
section in the lab's `nodegx-first-project`. They were served by n1's `kit-registry.mjs` on a fresh port, into a fresh
lab (`npm create nodegx@latest`, empty HOME and npm cache). One round, the shop brief, Opus 5.5 under n1's runner
(fences widened to n5's scratch folders). It finished on its own: **18.5 minutes, 180 turns, $10.12** (n1's shop: $6.87
over a first sitting cut at 12.7 minutes by n1's harness and a resumed one, without propose). Its teardown found nothing left running.

**What it built.** A Candle Shop with Sign in, Products, Sales and Price suggestions pages, and three workflows:

- `review-product` looks at one candle's sales and writes a `PriceSuggestion` row;
- `decide-price` starts on that row's `create` (a db-change trigger) and opens with **`propose`** (title, reason, the
  values, `editable: ["price"]`, `deciders: ["approver"]`). `approved` updates the Product from `previous.values`, and
  `rejected` marks the row;
- `weekly-review` runs every Monday (and from a button).

The owner's account is in the built-in `approver` role, and the REPORT sends them to `/_admin` → *Waiting for you*,
signed in with their own email and password, which is ADMINFORAPERSON's way in. It read `nodegx-first-project` first,
then the plain-code skill's §3, where the new paragraph is.

**My check.** I started it the way its REPORT says (`HOME=<lab>/.home npx @nodegx/preview ./candle-shop`; that HOME is
the harness's, below). The backend came up on 8578, `/_admin` answered 200, and `/health` named the three workflows
(HEALTHWORKFLOWS). Signed in as the owner, `GET /proposals?status=waiting` listed the three suggestions the REPORT
names. I approved Lavender (14 → 15.5) and the product's price was 15.5 three seconds later. I stopped everything by PID
and both ports were free. I didn't drive the pages in Chrome this time.

**What it met** (its REPORT, checked against the transcript):

- **The call_tool guard held.** The client denied `deploy_cloud_functions` (n1's runner did; see below). The stranger
  tried `call_tool` (#22) and got "deploy_cloud_functions is in your tool list: call it by its own name…". It didn't
  deploy, and moved its review to workflows. In n1 the same call went through.
- **No loop over products** → filed **OVN1211-REVIEWUNROLLED** (needs a ruling). `for-each` runs cloud functions only,
  and the stranger measured that a row written by a run a row change started starts nothing (the depth-1 loop guard).
  So a script wrote `weekly-review` as 40 fixed `run-workflow` slots, and a 41st candle is never reviewed. The
  per-suggestion half, the shape this branch teaches, works.
- **A rejection hands on `values: {}`** → filed **OVN1211-REJECTNOVALUES** (open). Its `mark-rejected` step read
  `previous.values.suggestionId` and failed, until it read the proposal again. What was proposed is in
  `previous.proposed`, and nothing says so.
- A page-started review, run as the signed-in owner, failed its writes quietly (its own `onError` routes moved on); it
  set `runAs: "system"`. A waiting proposal finishes on the workflow version it started under. A "Log Out success"
  port name in some instruction (P121-TWO003-LOGINSUCCESS's family; not traced in the time left).
- **Harness, not kit:**
  - (1) the runner denied `deploy_cloud_functions`, inherited from n1, where it was a mistake: that tool deploys to the
    local backend only. The committed copy ([`harness/round.mjs`](n5-stranger-fixes/harness/round.mjs)) no longer
    denies it, but this re-run did, and that is what closed the cloud-function route to a loop.
  - (2) the MCP server's HOME is the lab's `.home`, so the REPORT's start command carries `HOME=…`. A person's server
    uses their real home.

## Needs Richard

Each is built as the reversible default; one sentence undoes it.

1. **SYSTEMRUNOWNER: a system-run workflow's record belongs to the caller.** Taken: the record step carries the
   signed-in caller into the function run, so a create into a creator-owned table gets the caller's ACL (your
   2026-10-25 OPENSTAT ruling for cloud functions, extended to workflow steps). A step shares a record with an `ACL`
   field of its own; there is no new `owner: "none"`. To reverse: drop the third argument
   (`ctx.caller?.userId || undefined`) of `functionRuns.within(…)` in `nodegx-backend/src/workflow/steps/records.ts`.
   Still open: whether such a record should also set `owner`, so that a `"creator"` rule counts it. Today it is
   ACL-only, like a cloud function's.
2. **CALLTOOLBYPASS: `call_tool` refuses an advertised tool that deploys, restores, deletes, revokes or rotates.**
   The server can't see the client's deny list, so it goes by its own: a tool it has advertised has to be called by
   name, where the client's approval applies. A tool not yet advertised (its group not revealed) still goes through
   `call_tool`, because for a client that never re-reads its list that is the only way. So a person who denies such
   a tool is not protected until its group is revealed. Option (b), a `--no-call-tool` flag, is not built. To
   reverse: delete the `DIRECT_ONLY_WHEN_LISTED` check in `noodl-mcp/src/tools/disclosure.ts`.
3. **PROPOSEBATCH: (a), no engine change.** Many suggestions are one row each, and a db-change trigger starts one small
   workflow per row that proposes. If you'd rather have a `for-each` that proposes, or a proposal holding a list, that
   is an engine change for a later phase. The taught shape keeps working either way.
4. **RESUMEUNBOUND: should the server bind itself when its folder holds exactly one project?** Not built. The briefing
   already names the project and says to open it, and the stranger read past it. Binding by itself changes "a server
   starts unbound" for every client.
5. **Publishing.** `@nodegx/client` 0.1.0 is not on npm (CLIENTUNPUBLISHED), and the skills tell agents to install it.
   `@nodegx/backend-kit` 0.2.0 is not published either. The new `npm run precut:packages` (create-nodegx) fails until
   the client is. Studio 0.2.1 pins `@nodegx/backend-kit` 0.1.0 exactly: its pin moves in the Studio repo.
6. **The `instructions.test.ts` capture says "69 tools"** where backend-first's backend group has 74 (BST-006, two
   reds, already there at backend-first; n5 adds no tool). Re-capture it, or rule that the number leaves the briefing.

## Harness notes for the next worktree session

- `make-worktree.sh` links `packages/*/dist` into the primary checkout. A build in the worktree writes through the link
  into the primary (n1 found `noodl-mcp/dist` from 3 December there). Unlink before building.
- n2 found `packages/nodegx-backend/build` unlinked; its fix is a symlink to the primary's. **Don't build through it**:
  `nodegx-backend/scripts/build.js` calls `buildAdminApp`, which writes `build/admin`, so through the link it writes
  into the primary. Build first, and the build makes a real `build/` here.
- `create-nodegx`'s two wrapper specs (`--vibe`, `--cline`) fail in a worktree: `node_modules/create-nodegx` links the
  primary checkout's copy, which doesn't have this branch's skills. They pass where the workspace is the checkout.
- This box's `grep` (ugrep) reads `nodegx-backend/src/server/HttpServer.ts` as binary and prints nothing: use `grep -a`.
- After unlinking `packages/nodegx-export/dist`, build it (`node build.mjs` there). An empty one fails 47 backend specs
  with "Cannot find module '@nodegx/export'". It has no `prepack`, so `npm pack` from a worktree ships no code: n1's and
  n5's `@nodegx/export-0.2.6.tgz` hold only LICENSE, package.json and README. The MCP server bundles export, so neither
  stranger needed it.
- The backend suite's Chrome drives rewrite committed screenshots (160 under P121's and P140's `shots/`). After a
  suite, restore exactly those paths (`git restore --worktree --pathspec-from-file=…`), and only in your own
  worktree.
- The stranger runner (`harness/round.mjs`, copied from n1 with wider fences) no longer denies
  `deploy_cloud_functions`. The n5 re-run still did. `harness/pack.sh` and `harness/lab.sh` are the exact steps.
