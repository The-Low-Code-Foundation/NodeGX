# Overnight 2026-12-11 — n2: the kit's `@nodegx/mcp` and core bugs

Branch `n2-kit-mcp-bugs`, cut from `backend-first` b5241e958 (worktree
`OpenNoodl-worktrees/n2-kit-mcp-bugs`). One bug per commit; each row re-measured at the base first; each fix's spec run
red at the base (the fix's source diff reverse-applied in this worktree) and green after. Nothing pushed, merged,
published or deployed.

## Rows

| # | Row | Outcome | Commit | Regression |
|---|---|---|---|---|
| 1 | P128-S2-OPTSETTSC | already fixed (3ba6bf3cf, release 0.4.4) | 5688016be (marked) | the package typecheck over `tests/p128OptionSet.test.ts` |
| 1 | P115-S10-MCPTSCRUNTIME | already fixed (3ba6bf3cf: root tsconfig maps `@cloud-runtime`) | 5688016be (marked) | the package typecheck over `tests/p128PreviewCut.test.ts` |
| 1 | P112-S13-WORLDTYPECAST | already fixed (693d4dd36, the cast through `unknown`) | 5688016be (marked) | — |
| 2 | P136-WFSTEPREF (no file existed: written) | **fixed** | c9e3749d6 | `noodl-mcp/tests/p136WorkflowStepRef.test.ts` (4 pure + 1 live backend) |
| 3 | P123-GH-MCPBACKENDID | **fixed** | eafecc030 | `noodl-mcp/tests/p123BackendFromProject.test.ts` (red 3/3 at base) |
| 4 | P125-GOOSE-LONGLIST | already fixed (48f81d89f, P112 OWN-031 s1, `git log -S LIST_PROJECTS_CAP`) | 16767d711 (marked) | `noodl-mcp/tests/p125GooseNoEval.test.ts` 6/6 |
| 5 | P123-GH-LINTWEIGHT | **fixed** | 1e6392682 | `noodl-mcp/tests/p123LintWeight.test.ts` (red 5/5 at base); the editor's unit file +1 case |
| 6 | P112-OWN030-PRIMARYCONTRAST | **fixed** (at the two token tools; not in validate_project) | e2037f3c7 | `noodl-mcp/tests/p112PrimaryContrast.test.ts` (tool cases red 2/2 at base) |
| 7 | P115-HST004-RULEFIVE | **fixed** (the bug's first option; canon untouched) | 3d1da541e | `noodl-mcp/tests/p128CanonPin.test.ts` seeded-file cases (red 2/2 at base) |
| 7 | P112-OWN023-CATALOGDIG | **fixed** (option 1: `--types`; the page says so) | 33ef5dab5 | `noodl-mcp/tests/p112CatalogDig.test.ts` |
| 8 | P112-S4-SCHEMADUP (node-spec) | **fixed** | 834d65600 + b21e8458c (NSP-006 hash) | `nodegx-node-spec/tests/schema-no-duplicate-keys.test.ts` (red on trace.schema.json at base) |
| 8 | P18-EXP022-S5-THROWDIVERGES (node-spec) | **fixed** | 3b45b21d0 | `nodegx-node-spec/tests/p18-exp022-throw-is-not-the-declared-difference.test.ts` (red 3/3 at base) |
| 8 | P112-OWN026-BUTTONFILLSROW (node-spec kit, editor validation) | **fixed** (new live warning `control-fills-its-row`) | 6abaa5069 | `noodl-editor/tests-unit/p112-own026-buttonfillsrow/controlFillsItsRow.test.ts` |
| 8 | P112-OWN008-NODESPECBARE | skipped: conflicts with P107-SIZE (bundling the XML parser grows an entry already over budget), and a build in a worktree writes through the symlinked `dist/` into the primary | — | — |
| 8 | P112-OWN012-FONTDEFAULT | skipped: a spec default the runtime registration lacks is the spec/runtime parity question NSP-020 grades; P107's lane | — | — |
| new | N2-WTADMINBUILD (found here) | **fixed** | 6efc8cce9 | `make-worktree.sh` now links `nodegx-backend/build` |
| new | N2-BST006GOLDEN74 (found here: backend-first's five new backend tools, captures still at 69) | **fixed** | 35c4e88b2 | `noodl-mcp/tests/instructions.test.ts`, `sbr013Doctrine.test.ts` (3 red in the suite, then 30/30) |
| new | N2-FB005SIBLING (found here: an editor spec looks for `nodegx-community` beside the checkout) | filed, open (not a kit bug; the fix is a path rule, written in the file) | — | — |

### What each fix does, in a line

- **P136-WFSTEPREF** — `create_backend_workflow` / `update_backend_workflow` read each `call-function` / `for-each`
  step's `ref` by the trigger's rule: a short name becomes the served one (`stepRefsResolved`), a name two functions end
  with is refused before anything is written, a name nothing serves is kept with a warning appended to the backend's own
  `warnings` (the backend answer already carries a `warnings: []`). The live spec measures the consequence: the run
  then fails that step with "not found on this backend".
- **P123-GH-MCPBACKENDID** — `requireBackend(backendId, boundId)`: no id means the bound project's
  `metadata.cloudservices.instanceId` when that backend is running; otherwise the old rule, and the "which?" says when
  the project's own is down or not configured. The backend read tools now get the binding; `deploy_cloud_functions` too.
- **P123-GH-LINTWEIGHT** — a node's `variant` reaches the precondition checks; the MCP hands `monotone-typography` the
  project's styles that set a weight (named variants, a type's nameless element style, text styles). With no style
  information a styled node counts as weighted.
- **P112-OWN030-PRIMARYCONTRAST** — after a token write, `set_project_tokens` and `set_style_preset` answer `warnings`
  for `--primary-foreground` on `--primary` and `--primary` on `--background` under 4.5:1, naming the next darker step
  of the hue that passes (green-600 3.30 → `var(--green-700)` 5.02). The description's example is now `var(--blue-700)`.
  Every shipped preset measured: all pass.
- **P115-HST004-RULEFIVE** — the seeded CLAUDE.md / AGENTS.md find the fixed-list rule by its words and quote it
  without its number; still a verbatim run of `docs/CANON.md` v2 (canon-check: 23 quotes, word for word).
- **P112-OWN023-CATALOGDIG** — `npx -y @nodegx/mcp@<v> --types [<type> …]`, no project and no server: every type in a
  row, or each type's summary as `get_node_type` answers it. The `--graph` page's header names it with its own version.
- **P112-S4-SCHEMADUP** — the two duplicate `params` lines deleted from `trace.schema.json`.
- **P18-EXP022-S5-THROWDIVERGES** — a graph play that threw is `failed`, never "differs as declared".
- **P112-OWN026-BUTTONFILLSROW** — `control-fills-its-row`: a Button with no width of its own, the only child growing
  in a row that has a sibling. `justify-content-distributes-nothing` leaves a single grower alone on purpose.

## Gates

All in this worktree, `nice -n 19 … --runInBand`, one at a time (waiting out a peer's suite once).

| Gate | Result |
|---|---|
| noodl-mcp `tsc --noEmit -p .` | 0 errors at the base and after every commit |
| noodl-mcp full suite (at 6abaa5069, before the capture fix) | **5161 tests: 5146 passed, 4 failed, 11 skipped; 309 files: 305 passed, 3 failed, 1 skipped** (1014 s). The 4 reds: 3 are N2-BST006GOLDEN74 (fixed after, 35c4e88b2: instructions + sbr013Doctrine 30/30); 1 is `tpl013Edition` drift, not this branch (below) |
| its total against the base | this branch adds 5 files and 27 tests (p112PrimaryContrast 8, p112CatalogDig 6, p136WorkflowStepRef 5, p123LintWeight 5, p123BackendFromProject 3), so the base's population is 304 files / 5134 tests by subtraction; p128CanonPin's changes add no case. The primary checkout was **not** run as the comparison: it is on `cline-dev`, without backend-first's merges of 12-10/11, and carries other sessions' open edits, so its total measures a different tree (it also has 304 test files, a coincidence of two different sets) |
| node-spec full suite | **2142 tests: 2123 passed, 1 failed, 18 skipped; 43 files** (4169 s, of which stranger.test 3576 s). The red was NSP-006's hash gate on `trace.schema.json`, which P112-S4-SCHEMADUP changed: the same run re-graded every stranger round green (45 passed), the hash was refreshed with the helper (b21e8458c, one line), and the gate is green |
| nodegx-export, the three `node-spec-graph*` specs (they import node-spec's `graph.ts`) | 3 files, 27 tests: 23 passed, 4 skipped |
| noodl-editor `test:main` (jest, all of `tests-unit` + `tests-main`) | **9938 tests: 9919 passed, 18 failed, 1 skipped; 636 files, 7 failed** (245 s). None is this branch's: with its editor `src` diff reverse-applied, the 7 files give 17 red in 6, the same 17 by name. The 18th, `hlt-021/viewerPort`, is the intermittent P112-OWN008-TESTMAINRED already lists (green alone twice; recurrence noted there). Of the 6: `el-009`, `vfn-011`, `exp-013` ×2 are P112-OWN008-TESTMAINRED's open rows; `nsp-021/hierarchy` is CI1204-NIGHTBOOKUNTRACKED (the template was never committed); `fb-005/share-template-form` (5) is new, N2-FB005SIBLING: the spec looks for `nodegx-community` beside the checkout, which in a worktree is not there |
| `node scripts/bugs.js check` | no problem in any file this branch wrote or marked (the ledger has 196 elsewhere) |
| `scripts/canon-check.mjs` | 23 quotes, all word for word |
| tool-surface budget (`toolDisclosure`) | 18/18; resident surface 8,280 of 8,280 at the base and after (the two descriptions grown here belong to deferred tools) |

**`tpl013Edition` (drift), not this branch.** The generator writes Star Class with the language row (`hdLang`) and
`Outputs.lang = p.lang`; the checked-in `templates/star-class` has neither. The English-only edit that produced the
checked-in template is a peer's *uncommitted* `tests/tpl013Edition.ts` in the primary checkout (`englishOnly`, Richard's
2026-10-15 "the French option needs to be removed"; touched 2026-12-11 15:52). Already in the ledger:
`ci1203-unreached`, its row "tpl013Edition (the rest) | a peer's open tpl013Edition.ts / .test.ts (english-only)". No
new file; it goes green when that edit is committed.

## Needs Richard

- **P112-OWN008-NODESPECBARE vs P107-SIZE.** The browser entry imports `fast-xml-parser` by bare name (a page with no
  bundler cannot load it), and the same entry is already over its size budget (268.7 KB gz against 240). Bundling the
  parser fixes the first and worsens the second. Which wins, or a separate self-contained entry (`/standalone`)?
- **P112-OWN030-PRIMARYCONTRAST, the rest of it.** The warning is at the two token tools. A project whose tokens were
  set another way (by hand, by Studio, by an older server) is still not told: a contrast finding in `validate_project`
  would cover it, as a new diagnostic code. Wanted?
- **The kit note's `--types` line.** `create-nodegx` pins `@nodegx/mcp@0.2.14`; the note names `--graph` but not
  `--types`, because naming it before a release carries the flag sends a stranger to a flag that version lacks. Add the
  line in the release that bumps the pin.
- **P123-GH-MCPBACKENDID's choice when the project's backend is down.** Kept the old rule (the sole running backend
  answers, even if it is another project's). The reversible default; refusing instead ("this project's backend is not
  running") is safer for writes and one line.

- **The briefing captures' tool count, a third time.** BST-006 / SBR-013 compare the served briefing to a capture
  character for character, and the capture names the backend tool count, so every new backend tool turns them red
  (65; 67 → 69; now 69 → 74, from five tools merged into backend-first on 12-11). Kept as is: only the number
  substituted. The alternative is a `<BACKEND_TOOL_COUNT>` placeholder in the capture: no more reds by design, at the
  price of no longer catching a briefing that miscounts.

## Follow-ups (not done here)

- P112-OWN023-CATALOGDIG's own verification is a stranger round (re-run B3b's brief: no `node_modules/@nodegx/mcp` path
  in the transcript), not run here.
- Studio's layout tips (nodegx-studio) could carry `control-fills-its-row` as they carry its two siblings.
- The resident tool surface is at 8,280 of 8,280 at `backend-first` b5241e958 (unchanged by this branch: the token
  tools are deferred). The next resident addition has no room.
