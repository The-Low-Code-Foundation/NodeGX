# Housekeeping and bug-fix run, 2026-12-02 → 12-03

Richard asked for a long unattended run: merge the PRs, clean up the issues, attack the bug list. On 12-03 at 15:20
he added: carry on with the medium bugs (and the worthwhile ones found along the way), then check in about a release
to main. One orchestrator session ran one fix agent at a time (one heavy job on the machine), audited each agent's
commits (own files only, never a peer's), and logged each result. Everything is on `cline-dev`, **not pushed**.

## Needs Richard

1. ✅ **Done 12-04:** `cline-dev` pushed, and merged into `main` through PR #62 (73c0415e4). Every required check
   passed. The package job's CI gap, two packages never built before their importers' suites, is fixed after the
   merge (333b77344) and goes to main with the next merge. The never-committed nightbook template the tests read is
   CI1204-NIGHTBOOKUNTRACKED.
2. **The 0.4.7 cut** (§ Release below): the version bump and CHANGELOG, then your tag and publish.
3. **A ruling for exp-013** (6 editor `test:main` reds): every node now exports (130/130). Should the export still
   carry its alpha badge and notice? The tests pin the old wording until you decide.
4. **PR #56** waits on "Approve and run workflows". It is a fork PR, and I was not allowed to approve its CI. Merge it
   after that.
5. ✅ **Issue replies posted 12-04** on #25, #27, #28, #30, #34, #39 and #43. Each is left open until 0.4.7 is
   published (RELEASE-PROCESS step 9), and each says so.
6. **Three calls made on your behalf, all reversible:**
   - P115-S9-MODELPROMPT: a cloud function's run record no longer stores a model's prompt or answer. The ISL-010
     promise won over Studio's value display. To show model text again, flip `MODEL_TEXT_ON_RECORD` in
     `packages/nodegx-backend/src/workflow/stepValues.ts`.
   - P112-OWN030-PILLSENTENCE: content-sized Text stays `white-space: pre` (RKT-001). The fix is a width cap on the
     pill, plus teaching. Making such Text wrap would change every project, so that is yours to decide.
   - P112-OWN023-DEPLOYLOOPBACK: following your 10-26 ruling (full stack by default, warn when a backend can't
     travel), a deploy that uses a third-party backend on this computer, such as a local Supabase, warns. It does not
     refuse. Your "cleverer" production-address idea is filed as P112-OWN023-LIVEADDRESS.
7. Not ours, left alone:
   - A 5-day-old `wrangler dev` on port 8787.
   - A peer's uncommitted `tpl013Edition.ts`/`.test.ts`, `templates/nightbook`, the untracked `modules/nightbook-kit`
     (its docs page waits for whoever commits it: `npm run docs:library`), `CENSUS.md`, and the staged
     `dev-docs/parked/README.md`.
   - Early in the run, the CI agent replaced a peer's uncommitted P111 `census.json`, `honesty-ledger.json` and
     `CENSUS.md` with script output. The peer's copies are in the orchestrator's scratchpad (`peer-p111/`).

## Release: what a 0.4.7 cut would carry

Proposed version: **0.4.7**. `v0.4.6` is tagged and in `main` (9e1ca80f3), so 0.4.7 is next. The steps follow
OWN-024's recipe:
- the Lint job's gates on the cut;
- CHANGELOG `## 0.4.7` and the release body (content-authoring skill);
- the PR `release/0.4.7` → `main`, with its required checks;
- then your merge, tag and publish.

**Ship the editor and noodl-mcp together.** A project's `.mcp.json` now names its folder as `.`. An older MCP
resolves that against its working folder, which Claude Code sets to the project, so it degrades safely, but the pair
is what was tested.

## PRs and issues

- PR #59 merged to main (8e3263ea3). PR #17 closed as superseded. PR #56: see above.
- Issues #29 and #41 closed with replies (already fixed in a release). #13 left open by design.
- Fixed on `cline-dev`, replies held:
  - #25 (GH25-SETDEFAULTS)
  - #27 (GH27-INSTANCEVALUE): the input's name was not the cause; a unitless size on an instance is now refused.
  - #28 (GH28-RECENTMERGE)
  - #30 (GH30-LINUXNOTIFY): stub-tested only, never run on a real Linux build.
  - #34 (GH34-RADIOGROUPFLEX)
  - #39: Line Chart and Gauge added; Bar Chart and Sparkline now speak to a screen reader. Charts kit 1.2.0.
  - #43 (GH43-MCPCONSISTENCY)

## Bugs fixed (ledger rows set `fixed` with commit + regression)

| Bug | What a person sees now |
|---|---|
| CI1203-UNREACHED | typecheck, HLT-010, runtime conformance and export suites green locally |
| P134-S10-SIGNINERROR | exported sign-in clears a stale error to blank |
| P134-S10-PARAMFLOOR | parameter ledger counts the ports added |
| P136-EDITORADOPT (+ follow-up) | opening a project whose backend an agent started adopts it: no EADDRINUSE, data calls reach it, Delete/Stop refuse and name the owner |
| P115-HST004-BUNDLEDROPS | a cloud function's HTTP Request keeps its wired body/headers/query/path/auth |
| P107-C158 | WebSocket Auto Connect connects an existing connection (editor and export) |
| P115-S9-MODELPROMPT | model prompt/answer stay off the run record (see "calls made") |
| P115-S9-APICALLSAUDIT | saving or deleting a saved API call is on the audit trail |
| P115-HST014-GITIGNOREDPUBLISHED, P112-OWN036-DEPLOYPREVIEWS | a deploy leaves hidden files out, except `/.well-known/`, and names each one (honouring `.gitignore` is still open, yours) |
| P116-S13-REL002B | a members' area with no backend says "not connected yet" again |
| BETA-VERIFYONGET | the verify-email link opens a "Confirm my email" button; a mail scanner no longer uses the link up |
| P112-OWN023-DEPLOYLOOPBACK | a deploy using a backend on this computer warns and asks for a production one |
| P112-OWN036-BASEURLSLASH | `--base-url /my-app` (no trailing slash) deploys correctly |
| P112-OWN026-MCPJSONABSPATH | a moved, renamed or cloned project's agent gets the server for the folder it is in |
| TAROT-AGENTSPATHS | a project's committed AGENTS.md carries no username or install path |
| EXT-QUOTES-RENDERSCRIPTS | `render_report` draws projects whose code contains `</script>` (was blank) |
| EXT-QUOTES-BLANKCAUSE | a blank render that logged errors names them as the likely cause |
| P112-OWN030-PILLSENTENCE | a sentence in a pill wraps on a phone |
| P18-S119-TOKENCLAIM | Site Builder Setup claims the site once, not per keystroke |
| P109-S36-STALEMCPDIST | a dev door older than its source says so; dist rebuilt |
| NPMAUDIT-EXPORTDEADCOUNTER, -EXPORTQUERYFIELD | exported counter counts; query-fed cards get titles; README counts refusals |
| NPMAUDIT-COUNTERLOOPS | the MCP's counter and 10 other examples state the box their latch needs |
| P121-TWO001-EXPORTREADERS | an exported Upload File keeps a members-only photo private |
| GH39-CHARTSA11Y | Bar Chart and Sparkline are named images for a screen reader |
| CI1203-EXPRSTYLE | an Expression wired into a colour exports an app that typechecks |
| CI1203-DBUTYPELABEL | Digital Bricks University saves its Property Types as values |
| OVN1203-CIRCLESIZEOBJECT, -CIRCLESIZESILENT | a Circle sent "40px" or a unit object keeps its size and says "send 40" |
| OVN1203-KITDOCSPAGE | Charts, Game, Garden, Garden 3D and Example kits have docs pages and a "Read docs" button |
| OVN1203-WSDOCSTALE, OVN1203-MCP004STALE | WebSocket docs page regenerated; mcp-004 reads the new `.` command |
| CI1203-MCPDBUDEF038, -MCPFLD013, -MCPOWN020PIN, -MCPCFEXTERNAL, -MCPD28GONE, -MCPCMP001RATE | the noodl-mcp suite's reds from the start of the run, read against the product as it is |
| P116-S13-AC2STALL | the page-editor drag drive's mutant arms are bounded (a busy machine, not a product hang) |

Already fixed earlier, now marked so: P134-S10-STUDIOSOCKET (d3345fc44) and P107-S77-LIBRARYDOCS (2af363b07).

Regressions this run caused, all repaired:
- the badge maxWidth drifted three shipped templates (fixed a341773d4);
- the WebSocket change left an export hash and its docs page stale;
- three editor unit tests (21a21d11a);
- the mcp-004 command fence (3fa5f0ac8).

## State of the gates at the end (local, 12-03 ~21:10)

- **Every typecheck CI runs**: green (`typecheck`, `:editor`, `:editor-tests`, `:backend-tests`, `:nodegx-core`,
  `:mcp`, `:contract`). Two that CI does not run are red, and neither is from this run:
  - `:preview`: 2 errors in a 10-26 test.
  - `:core-ui`: 45 path-alias errors.
- **nodegx-export**: 5702 passed, 0 failed.
- **noodl-viewer-react**: 2021/2021.
- **noodl-runtime**: 3896 passed.
- **nodegx-backend**: 3934 passed, 1 failed (CI1203-AC2DEFECTQUERY, filed). DEP-002 can trip the admin rate limit in
  a full run (CI1203-DEP002ADMIN429, 13/13 alone).
- **noodl-mcp**: 5211 passed, 4 failed. All 4 are a peer's untracked `templates/nightbook`, red only in this checkout.
- **noodl-editor `test:main`**: 12 red, every one known:
  - el-009 ×4;
  - vfn-011 ×1;
  - exp-013 ×6 (your ruling);
  - hlt-013 ×1, which in this checkout only names the peer's untracked nightbook-kit.

  The first three are listed in P112-OWN008-TESTMAINRED, along with hlt-021, which is flaky and was green in this
  run.
- The nightly linux-x64 leg is REL044-UBUNTU2604THUMB (filed, not fixed).
- MCP dist rebuilt at 21:04 from the final source.

## Filed, not fixed

CI1203-AC2DEFECTQUERY, CI1203-DEP002ADMIN429, CI1203-JS2UNSAVEDSIGNAL, NPMAUDIT-EXPORTEXAMPLEREFUSALS,
OVN1203-DBUCHECKDEMO, P112-OWN023-LIVEADDRESS, REL044-UBUNTU2604THUMB.
