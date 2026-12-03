# Housekeeping and bug-fix run, 2026-12-02 → 12-03

Richard asked for a long unattended run: merge the PRs, clean up the issues, attack the bug list. One orchestrator
session ran one fix agent at a time (one heavy job on the machine), audited each agent's commits (own files only,
never a peer's), and logged each result. Everything is on `cline-dev`, **not pushed**.

## Needs Richard

1. **Push `cline-dev`** — 67 commits (status at 14:00 on 12-03; the run continues), all from this run.
2. **PR #56** waits on "Approve and run workflows" (a fork PR; I was not allowed to approve its CI), then merge.
3. **Issue replies are held until the push**: #25, #27, #28, #30, #34, #43 are fixed on `cline-dev` only, so saying
   "fixed, ships in the next release after 0.4.6" before the push would be premature. The drafted replies are ready.
4. **Two calls made on your behalf, both reversible:**
   - P115-S9-MODELPROMPT: a cloud function's run record no longer stores a model's prompt or answer (the ISL-010
     promise won over Studio's value display). Flip `MODEL_TEXT_ON_RECORD` in
     `packages/nodegx-backend/src/workflow/stepValues.ts` to show model text again.
   - P112-OWN030-PILLSENTENCE: content-sized Text stays `white-space: pre` (RKT-001); the fix is a width cap on the
     pill plus teaching. Making such Text wrap would change every project — yours to decide.
5. The v0.4.6 draft release is still unpublished.
6. Not ours, left alone: a 5-day-old `wrangler dev` on port 8787; a peer's uncommitted `tpl013Edition.ts`/`.test.ts`,
   `templates/nightbook`, `CENSUS.md` and staged `dev-docs/parked/README.md`. Early in the run the CI agent replaced a
   peer's uncommitted P111 `census.json`/`honesty-ledger.json`/`CENSUS.md` with script output; the peer copies are in
   the orchestrator's scratchpad (`peer-p111/`).

## PRs and issues

- PR #59 merged to main (8e3263ea3). PR #17 closed as superseded. PR #56: see above.
- Issues #29, #41 closed with replies (already fixed in a release). #13 left open by design.
- Fixed on `cline-dev`, replies held: #25 (GH25-SETDEFAULTS), #27 (GH27-INSTANCEVALUE — the input's name was not the
  cause; a unitless size on an instance is now refused), #28 (GH28-RECENTMERGE), #30 (GH30-LINUXNOTIFY — stub-tested
  only, never run on a real Linux build), #34 (GH34-RADIOGROUPFLEX), #43 (GH43-MCPCONSISTENCY).

## Bugs fixed (ledger rows set `fixed` with commit + regression)

| Bug | What a person sees now |
|---|---|
| CI reds (CI1203-UNREACHED) | typecheck, HLT-010, runtime conformance (day-seed mutants), export suites green locally |
| P134-S10-SIGNINERROR | exported sign-in clears a stale error to blank |
| P134-S10-PARAMFLOOR | parameter ledger counts the ports added |
| P136-EDITORADOPT | opening a project whose backend an agent started adopts it, no EADDRINUSE, record kept |
| P115-HST004-BUNDLEDROPS | a cloud function's HTTP Request keeps its wired body/headers/query/path/auth |
| P107-C158 | WebSocket Auto Connect connects an existing connection (editor and export) |
| P115-S9-MODELPROMPT | model prompt/answer stay off the run record (see "calls made") |
| EXT-QUOTES-RENDERSCRIPTS | `render_report` draws projects whose code contains `</script>` (was blank) |
| P112-OWN030-PILLSENTENCE | a sentence in a pill wraps on a phone |
| P18-S119-TOKENCLAIM | Site Builder Setup claims the site once, not per keystroke |
| P109-S36-STALEMCPDIST | a dev door older than its source says so; dist rebuilt |
| NPMAUDIT-EXPORTDEADCOUNTER, -EXPORTQUERYFIELD | exported counter counts; query-fed cards get titles; README counts refusals |
| NPMAUDIT-COUNTERLOOPS | the MCP's counter and 10 other examples state the box their latch needs |
| P121-TWO001-EXPORTREADERS | an exported Upload File keeps a members-only photo private |
| OVN1203-WSDOCSTALE | WebSocket docs page regenerated |

Regressions this run caused and then repaired: the badge maxWidth drifted three shipped templates (fixed a341773d4);
the WebSocket change left an export hash and its docs page stale (both repaired).

## Filed, not fixed

CI1203-DBUTYPELABEL, CI1203-JS2UNSAVEDSIGNAL, CI1203-EXPRSTYLE, CI1203-MCPDBUDEF038, CI1203-MCPFLD013,
CI1203-MCPCMP001RATE, CI1203-MCPOWN020PIN, CI1203-MCPCFEXTERNAL, CI1203-MCPD28GONE, EXT-QUOTES-BLANKCAUSE,
NPMAUDIT-EXPORTEXAMPLEREFUSALS, OVN1203-CIRCLESIZEOBJECT. Still red and known: nodegx-backend 6 (APICALLSAUDIT,
REL002B, AC2STALL ×2, Ollama model not installed ×2); noodl-mcp 17 in 10 files, every one ledgered; the nightly
linux-x64 leg is REL044-UBUNTU2604THUMB.

## Not done yet (queue continues)

Issue #39 (Line + Arc chart nodes), P136 follow-up (data calls on an adopted backend), OVN1203-CIRCLESIZEOBJECT, then
medium bugs top down; finally a repo typecheck and one more MCP dist rebuild.
