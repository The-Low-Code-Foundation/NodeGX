# The overnight kit run, 2026-12-11 → 12-12

Richard asked for a night's work aimed at the npm kit ("the kit in the npm package is the most important part"). One
orchestrator session ran two worker sessions at a time, each in its own worktree, and reviewed and merged their
branches. Everything is on branch **`overnight-1211`**, which is `backend-first` plus tonight's work. **Nothing is
pushed, published, deployed, or merged into `cline-dev` or `backend-first`.**

## Read this first

1. **The new kit works for strangers.** A fresh Opus agent built three apps no template covers from tonight's packed
   kit, starting from `npm create nodegx`:
   - **A tennis club's bookings** (a backend with one plain HTML page): 12 of 12 checks pass. Of 10 presses at once
     for the same court, one booking wins.
   - **A candle shop whose owner approves price changes:** it now uses the `propose` step and a `for-each` over
     records. 45 candles gave 45 proposals. The first round, before tonight's fixes, built its own approval screens.
   - **A word game with guest saves:** this one only partly works (below).
2. **The primary checkout's MCP server was overwritten at 01:45 and rebuilt at 01:52.** A pack in a worktree wrote
   through `make-worktree.sh`'s file links into `packages/noodl-mcp/dist/` in the primary. I rebuilt it there from
   its own source with `node build.mjs`, at a moment when no process was running it. Its build from 12-03 is gone;
   the new build is from `cline-dev`'s source. This was the fourth time this trap fired. It is now fixed for good on
   this branch: every build turns a link into a real file before it writes (N3-WTMCPDISTWRITE).
3. **Every test failure has a known cause, and none is tonight's** (`n8-final-gates.md`, `n11-gate-n10.md`). The
   merge caused one failure and n10 caused one; both are fixed. The rest were already failing on `backend-first`:
   `tpl013Edition`, and in the backend `deploy-assets`, `community-cfsecrets` and ac2. So were the core-ui
   typecheck's 45 errors and today's conformance seed (N11-SEED20799).

## What was done

| branch | what | result |
|---|---|---|
| n1-kit-stranger | packed the kit; two strangers (club, shop) | both work; 18 OVN1211 bugs filed |
| n2-kit-mcp-bugs | open mcp, core and node-spec kit bugs | 9 fixed, 4 already fixed, 3 found |
| n3-kit-packaging | project-contract, preview, npm-audit packaging | 8 fixed; every package states its licence; publishable.js enforces it |
| n4-mcp-reaches-deployed | the MCP reaches an online app; read and write one row | GUILD-MCPLOCALONLY fixed (read-only unless you allow writes); `get_backend_record` / `set_backend_record` |
| n5-stranger-fixes | n1's top findings | 14 fixed; the shop re-run uses `propose` |
| n6-scoped-key-guest | backend audit items 9 and 10; for-each over records | keys for one collection; guest accounts you can keep; a username-clash hole closed |
| n7-made-editor-kit | the pieces a made-to-order editor stands on | 5 fixed; a 39-line plain HTML editor on `@nodegx/preview` passes in Chrome |
| n8-final-gates | full gates on the merge | green except failures that were already there |
| n9-final-stranger | three strangers on the merged kit | club and shop pass; game partial; 15 OVN1212 bugs |
| n10-stranger-top3 | n9's findings that need no ruling | 11 fixed (below) |
| n11-gate-n10 | full gates on n10 | the one failure n10 caused is fixed; the editor's `test:ci` passes 3,090 of 3,090 |

**n10's eleven fixes:**
- Records filters with two fields (this fixes the game's leaderboard).
- A validate step's refusal now uses the rule's own words.
- Unique columns can be declared when the backend is made.
- `Noodl.Users.signInAsGuest()` / `keepGuest()` for apps built from NodeGX pages: a new runtime API, so it is in
  your decisions.
- Log In and Log Out work again after the session has ended.
- `functions.call` returns dates as dates.
- `Noodl.Users.logIn(email, password)` takes them in that order.
- A `remainder` formula.
- `set_backend_enforcement` sets the signup rule.
- A warning when a callable workflow writes a table nobody may write.
- Time zones in `format-date` and `start-of`.

Still open from the stranger rounds: the game agent never found the guest sign-in (fixed now, not re-run). The game
also ignored the editor it was given, because its server restarted unbound (RESUMEUNBOUND). And a callable workflow
can't be picked in the editor's Cloud Function node (OVN1212-WORKFLOWFROMPAGEUNTAUGHT, which needs editor work).

Each branch has its own report in this folder, with its commits, its tests and its numbers.

## Your decisions, most important first

Each one has a reversible default in place, and the branch report says how to undo it.

1. **Publish `@nodegx/client`** (and `@nodegx/backend-kit` 0.2.0). The skills tell agents to install the client,
   and `npm view` returns 404 for it. The new `npm run precut:packages` check fails until it is published.
2. **Should the MCP server bind itself when its folder holds exactly one project?** (RESUMEUNBOUND). This was high two
   nights running. A stranger whose server restarted read "tools gone" and stopped. Default: unchanged.
3. **May the MCP hold an online app's admin credential?** (n4). Built narrowly: it only reads until you name the app
   in `NODEGX_ONLINE_WRITES`, and it never changes rules online.
4. **A record a system-run workflow creates belongs to the person who called it** (n5). This extends your ruling of
   2026-10-25 for cloud functions.
5. **`call_tool` refuses tools that deploy, restore, delete, revoke or rotate** once they are listed (n5).
6. **Guests** (n6): the limit is 10 an hour per address, so a classroom behind one router hits it. Guests have no
   switch of their own, nobody cleans up old ones, and keeping one takes an email and password only.
7. **A filter with two fields means both must hold** (n10). FLD-008 used to refuse it.
8. **The smaller ones:** a rejected proposal hands on the proposed values; `for-each` runs a workflow per item; the
   preview gives each app its own port; the made-editor edits' meanings; the schema URL (NPMAUDIT-SCHEMAURL); the
   node-spec bundle size (NODESPECBARE vs P107-SIZE); a contrast check in `validate_project`; the tool count in
   the briefing captures; whether a person may decide a proposal from the app's own page.

## What was not run

- No live deploy, no publish, no sign-in anywhere. Strangers ran on local backends and `wrangler dev`.
- node-spec's `stranger.test` (about an hour), and the editor's `test:main` on the merge. Its `test:ci` did run, and
  passed. create-nodegx's own suite has 2 known failures in a worktree (the `--vibe`/`--cline` wrappers resolve the
  primary checkout).
- No second stranger after n10's fixes, so the guest fix for pages-built apps has only its own spec, not a stranger.
- One stranger per brief, so each result is a single reading.

## To land it

`overnight-1211` (118 commits on `backend-first`, which is unchanged since 12-11 17:44) fast-forwards `backend-first`.
The other orchestrator's wave-2 branches (`w2-*`) are **not** in `backend-first` yet. A trial merge of each onto
`overnight-1211` at 06:10: `w2-durable-runs`, `w2-leak-wellknown` and `w2-pil007-printer` merge cleanly. Two have one
conflict each: `w2-client-realtime` in `nodegx-backend/src/realtime/RealtimeHub.ts` (n6's one-collection key field
mask touches the same code), and `w2-stuck-s2` in `nodegx-backend/tests/ops-rate-limit.test.ts` (n6's guest routes in
the rate-limit groups). The worktrees are under
`~/vscode_projects/OpenNoodl-worktrees/` (n1–n11, overnight-1211). Each needs a fresh build (`make-worktree.sh` links
`dist/` to the primary's build from 12-03; N8-STALEINPAGEBUNDLE).

## Landed, 2026-12-12 morning (Richard: "Yes, land both")

`backend-first` is at `0975254b1`: `overnight-1211` fast-forwarded, then the five `w2-*` branches merged (durable-runs,
leak-wellknown, pil007-printer cleanly; client-realtime and stuck-s2 by hand), then one fix commit. Nothing is pushed,
and `cline-dev` is untouched.

**The two conflicts.**
- `RealtimeHub.ts`: wave 2 moved the delivery gates into a new `deliver()`, and tonight's work had added the collection
  to `canReadRecord(principal, record, collection)`. I kept wave 2's structure and passed the collection in `deliver()`.
- `ops-rate-limit.test.ts`: both sides' counts combined, giving admin 121, analytics 1, auth 22.

**The gates on the result** (a `make-worktree.sh` worktree off `backend-first`, the backend built inside it):
- Typechecks: backend, client, mcp and where-contract are all 0. That needs `node_modules/@nodegx/where-contract`, which
  the primary doesn't have yet (LAND1212-WHERECONTRACTLINK: one `npm install` when this reaches cline-dev).
- Backend suite: 4469 tests, 7 red on the first run.
  - 3 were already red (ac2, deploy-assets, community-cfsecrets). deploy-assets' missing list now also names wave 2's
    `analytics`, `analytics.js`, `.well-known`, `connector` and `proposals`.
  - 1 flake: dep-002 passes alone.
  - 2 came with wave 2 and are fixed in `0975254b1`:
    - LAND1212-FIRSTWAKENULL (hst016): P142's `runs` scheduler told the host clock "nothing" first, so an evicted object
      deleted its alarm and set it again.
    - LAND1212-INGESTWALK (security-enforcement): the route walk had no case for STK S2's `ingest` access.
  - 1 open, and it needs your ruling: **LAND1212-RUNSWRITEAPPDB (BRG-006 AC7).** Since durable runs, every workflow run
    writes a `_RunCheckpoint` row into the app's own database, so the SQLite file changes on the way back. It's red on
    `w2-durable-runs` alone. Either the runs belong in the app's database (then the test should hash before its probe),
    or they go beside `executions.sqlite` (then it's a P142 storage change).
    **Ruled the same day: "Beside executions.sqlite"** (Richard, shown both readings; it replaces an earlier "In the
    app's database", which `35a066fea` recorded with a test change). Fixed by the storage move on branch
    `p142-checkpoint-store`: the checkpoints are a `run_checkpoints` table in the run history's database, AC7 hashes
    after its probe again, unchanged from before `35a066fea`, and is green.
- Other suites: client 18/18, where-contract 62/62, viewer-cloud 275/275, viewer-react dep-002 13/13, and mcp's
  backendTools plus p139Pil007PrinterMcp 36/36. The full mcp and editor suites were not re-run on the landing.

**A slip of mine, repaired.** To attribute the failures I built `w2-durable-runs` in a throwaway worktree. That branch
predates n4's guard (`own-build-output.js`), so its build wrote through the `dist/` link into the primary's
`packages/nodegx-backend/dist` and `build/admin` at 10:38. I rebuilt both from the primary's own source at 10:38 (no
P142 code in it), and no process was running from them. The guard protects only branches that contain it, so any
worktree made from a branch older than `overnight-1211` can still do this, until `backend-first` reaches `cline-dev`.
