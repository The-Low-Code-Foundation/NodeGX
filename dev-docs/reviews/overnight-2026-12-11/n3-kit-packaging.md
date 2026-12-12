# Overnight 2026-12-11 — n3: the kit's packaging and project-contract bugs

Branch `n3-kit-packaging`, cut from `backend-first` b5241e958 (worktree `OpenNoodl-worktrees/n3-kit-packaging`). One
bug per commit; each row re-measured at the base first; each fix's spec run red with the fix reverse-applied in this
worktree and green after. Nothing pushed, merged, published or deployed.

**Before any build:** the six `packages/*/dist` symlinks into the primary checkout (backend, canvas-look, core, export,
node-spec, preview) were replaced with real copies (checked: the primary's node-spec and preview bundles keep their
old mtimes). I missed the links *inside* `noodl-mcp/dist`, which is what the next section is about. The viewer runtime the preview serves
(`noodl-editor/src/external/deploy`, gitignored) was copied in from the primary, not linked. `make-worktree.sh` on
`backend-first` still lacks n2's backend `build/` link (6efc8cce9 is on n2); nothing here needed it.

## 🔴 First: I overwrote the primary checkout's MCP server (01:45:35)

`npm pack` of `@nodegx/mcp` here rebuilt `packages/noodl-mcp/dist/{noodl-mcp.cjs, cloud-bundle.cjs, node-catalog.json,
package.json}` **in the primary checkout**. `make-worktree.sh` gives a worktree a real `noodl-mcp/dist/` folder whose
files are links to the primary's. I had checked the `dist` folders for links and not the files inside, so the build
wrote through them. The primary's previous build (2026-12-03 21:04) is gone; those four files are now this branch's
build (backend-first b5241e958 + n3). `~/.claude.json`'s user-level `nodegx` MCP entry runs that `noodl-mcp.cjs`, so
**every Claude Code session started since 01:45 talks to n3's server.** Sessions already running loaded the old one.
No tracked file changed, and nothing else in the primary did (checked by mtime over `packages/`). The 13 worktrees that
link those files read the new build too; the only suite running at the time (n5's) has its own copies.

Repair, not done (the primary is not mine to write): at a quiet moment, `node build.mjs` in the primary's
`packages/noodl-mcp`, which rebuilds the four from the primary's own source. Filed as **N3-WTMCPDISTWRITE**: the
memory had this trap three times (10-22, 10-24, 11-11) and the ledger never had it. The fix shape is in the row.

The same links made the first MCP tarball ship **without its server**: `npm pack` leaves links out, so 133 files and no
`dist/noodl-mcp.cjs`. `check-pack-paths.mjs` passed it. With the links turned into files, the re-pack has 137 files.

## Rows

| # | Row | Outcome | Commit | Regression |
|---|---|---|---|---|
| 1 | P124-S3-PUBLISHABLECONTRACT | **fixed** | 412b45cd9 | `nodegx-project-contract/tests/publishable.test.ts` (red 1/2 at base; its control green both ways) |
| 1 | P112-OWN007-ESMSUBPATH | **fixed** | 2f4df5a6e | `nodegx-project-contract/tests/published-package.test.ts` (red 9/22 at base) |
| 1 | P112-OWN007-NOFIXTURES | **fixed** | 40909f6b2 (+ db120b946, see below) | same file (red 3/26 at base) |
| 1 | P112-S16-CONTRACTREADME | **fixed** | db120b946 | same file: the README's example runs (red 3/29 without) |
| 1 | NPMAUDIT-SCHEMAURL | **open**, mitigated: the published README says the `$schema` values are ids and maps them to the packaged files (0311d56ce) | — | — |
| 2 | P112-OWN036-PREVIEWSHAREDORIGIN | **fixed** (each app its own port) | 4739205b5 | `noodl-preview/tests/p112-own036-previewsharedorigin.test.ts` (red 2/6 at base, on the built command) |
| 2 | P112-OWN036-PREVIEWINREPO | **open**: re-measured, still red; the fix is an install, not code | — | — |
| 2 | P112-OWN008-LIBRARYFIRST | skipped: small in code, but its only grade is the headless-Chrome in-page check (`scripts/in-page-check.mjs`), which the memory says hangs under this session's sandbox; not tried tonight, for time | — | — |
| 2 | P112-OWN008-PREVIEWPAGE | skipped: larger (a start page or a single component in `update`), behind the same Chrome check | — | — |
| 3 | NPMAUDIT-COUNTS | **fixed** (what was left of it, and a gate) | aaa5f2cb9 | `publishable.test.ts` (red on the kit at base) |
| 3 | NPMAUDIT-LICENCE | **fixed** for the packages; the generated source split off to N3-EXPORTGENLICENCE | c4d18eb6c | `publishable.test.ts` (red on the kit at base) |
| 3 | NPMAUDIT-EXPORTJARGON | skipped: re-measured, hundreds of ids from 59 emitter files, lane 4 (paused) | — | — |
| new | N3-EXPORTGENLICENCE (split from NPMAUDIT-LICENCE) | filed, open (lane 4) | — | — |
| new | N3-PACKDESCRIPTION (found packing: task ids in two npm descriptions; canvas-look ships no licence text) | **fixed** | c92078720 | `publishable.test.ts` (red 2/11 at base) |
| new | N3-WTMCPDISTWRITE (above) | filed, open, high | — | — |

Ledger: 705ac1b1a and 71f063675 mark the fixed rows; the open ones carry tonight's re-measure.

### What each fix does, in a line

- **P124-S3-PUBLISHABLECONTRACT** — `scripts/own/publishable.js` treats a workspace package whose KIT entry is its
  `dist/publish` folder as published. Re-measured first: `@nodegx/backend-map` no longer depends on the contract, so the
  bug's own repro passed; a stand-in package that does was refused.
- **P112-OWN007-ESMSUBPATH** — an `exports` map in the published manifest only: `./x` → `x.js`, the `.js` spelling,
  `token-codecs` → its index, `schemas/*`, `package.json`. Every path `require()` reached still resolves (graded both
  ways), and the brief's named imports from an `.mjs` adapter work.
- **P112-OWN007-NOFIXTURES** — `examples/editor-suite/{small, small.edits.json, reference-adapter.js}` ship, and the
  command's usage line prints the run that uses them; the published command PASSes on them.
- **P112-S16-CONTRACTREADME** — `README.publish.md` is what npm shows: open, list, read, write with `ifRevision`,
  validate, the import table, what the semantic check needs, the suite. The spec runs its first code block on a copy of
  the shipped project. ⚠️ 40909f6b2 had dropped the README copy from `build-publish.mjs` by mistake (that commit's
  package shipped no README); db120b946 restored it. Merge both or neither.
- **P112-OWN036-PREVIEWSHAREDORIGIN** — the default port comes from the project id (the folder when there is none),
  47300–47799: clear of the viewer 8574, serve 8575, backend 8577 and the provisioned backends' 8578–9077, and Node's
  inspector. The same app keeps its port (so its saved state is there tomorrow), a taken port moves to the next, and
  `--port` wins. The README and the two kit skills that named 8575 say so.
- **NPMAUDIT-LICENCE** — node-spec, canvas-look, the contract's published README, export and `@nodegx/backend` state
  the ruled split; `publishable.js` refuses a kit README whose Licence section doesn't name the runtime's MIT.
- **NPMAUDIT-COUNTS** — most of the audit's counts were already gone. Left were node-spec's "18 so far" (125 specs) and
  the preview's "(14 specs)". `publishable.js` refuses a bare count of node types, specs or tools in a README or
  description unless the line dates it as a measurement.

## The packs

Every kit package packed from this worktree (`npm pack`, prepack builds included), into the scratchpad. Checked by
reading each tarball: machine paths in every text file (`/Users/…`, `vscode_projects`, worktree names, temp folders),
task ids in the description, the `license` field and a licence file, and size against the last pack in
`release-0.4.4-packs/` or, where there is none, the version on npm (`npm view`, read only).

| Tarball | Packed | Unpacked | Files | Licence | Before |
|---|---|---|---|---|---|
| `@nodegx/mcp` 0.2.14 | 13.97 MB | 51.1 MB | 137 | GPL-3.0-only + LICENSE | 0.2.11 pack 13.83 / 50.5 MB / 137; npm 0.2.15 50.7 MB / 137 |
| `@nodegx/preview` 0.2.9 | 6.37 MB | 29.3 MB | 31 | GPL-3.0-only + LICENSE | npm 0.2.10 29.1 MB / 31 |
| `@nodegx/export` 0.2.6 | 7.50 MB | 31.8 MB | 53 | GPL-3.0 + LICENSE | npm 0.2.7 31.8 MB / 53 |
| `@nodegx/node-spec` 0.2.2 | 6.50 MB | 42.4 MB | 588 | MIT + LICENSE | npm 0.2.3 42.4 MB / 588 |
| `@nodegx/backend` 0.1.6 | 2.44 MB | 11.8 MB | 10 | GPL-3.0-only + LICENSE | 0.1.1 pack 2.38 / 11.6 MB / 10; npm 0.1.7 11.6 MB |
| `@nodegx/project-contract` 0.2.2 | 0.26 MB | 0.9 MB | 124 | GPL-3.0-only + LICENSE | npm 0.2.2 0.9 MB / 114 (+10: the example project, the adapter, the README) |
| `create-nodegx` 0.2.17 | 0.08 MB | 0.2 MB | 19 | GPL-3.0-only + LICENSE | 0.2.14 pack 0.2 MB / 18; npm 0.2.18 / 18 |
| `@nodegx/canvas-look` 0.1.0 | 0.01 MB | 0.04 MB | 7 | MIT + LICENSE (new) | npm 0.1.0 / 6, no LICENSE |

- **Machine paths:** none from a build. The one hit, `findStudio()`'s `~/vscode_projects/nodegx-studio` candidate in
  `noodl-mcp.cjs`, is a deliberate development fallback (P128-S3, shipped in 0.2.11 too).
- **Task ids in descriptions:** canvas-look ("Phase 112 (OWN-005)") and node-spec ("Phase 107 (NSP-001) … (OWN-002)"):
  fixed, N3-PACKDESCRIPTION, and `publishable.js` now refuses one. After it, none.
- **Licence:** every tarball has its field and a LICENSE file now. `@nodegx/export` says `GPL-3.0` where the others say
  `GPL-3.0-only` (left alone: changing a licence identifier is Richard's call).
- **Sizes:** in line with the last packs and npm, except the first MCP pack (the dropped server, above). The 42 MB
  node-spec is NPMAUDIT-SIZE, left for its ruling as briefed.
- This branch's versions are behind npm's (`backend-first` was cut before the last version bumps). Packing is only a
  check here; nothing was published.
- `scripts/own/publishable.js` over the eight kit folders: `8 package(s), 0 problem(s)`, now checking the README
  licence line, drifting counts, description task ids and the LICENSE file as well.

## Gates

Run one at a time at `nice -n 19 … --runInBand`, with nothing else heavy on the box (n5's MCP suite had finished).
Read from the JSON each wrote, checked fresh by mtime.

| Gate | Result |
|---|---|
| `nodegx-project-contract` jest | **493/493**, 25/25 suites (484 before tonight's last two commits; +9 is `publishable.test.ts` going 2 → 11) |
| `noodl-preview` jest (drives the built CLI) | **136/136**, 23/23 suites, with the new `p112-own036-previewsharedorigin` 6/6 |
| `create-nodegx` `node --test` | **41/43**. The 2 are OWN-019 and OWN-020's wrapper tests: in a worktree, `create-nodegx-vibe`/`-cline` resolve `create-nodegx` through `node_modules` to the **primary's** copy, so they compare the primary's skills with this branch's. One differs by the 8575 paragraph 4739205b5 changed, the other by a skill the primary doesn't have yet. That is BETA-S2-CLINEWRAPPERWORKTREE (open), not a regression. |
| `scripts/own/publishable.js` (8 kit folders) | `8 package(s), 0 problem(s)` |
| `node scripts/bugs.js check` | 196 problems in the ledger, **none in the 12 rows n3 touched** (intersected by file name) |
| project-contract `tsc --noEmit` | exit 0 (src); the tests' tsconfig, no errors |
| noodl-preview `tsc --noEmit` | 2 errors, both in `tests/dep-002-full-stack-deploy.test.ts` (191, 228: `automations`), a file n3 didn't touch. Not checked at base. |

Not run: the editor's `test:ci` (nothing in the editor changed) and the in-page Chrome check (LIBRARYFIRST was skipped).

## Needs Richard

- **The primary's MCP server (above).** Rebuild `packages/noodl-mcp/dist` in the primary at a quiet moment, or keep
  n3's build until this branch merges. Until then new Claude Code sessions run n3's server.

- **NPMAUDIT-SCHEMAURL.** Every project file's `$schema` is `https://opennoodl.dev/schemas/<file>-v2.json`, and nothing
  answers there (000; `nodegx.io/schemas/…` is a 404). Two ways to make it resolve: (a) serve the nine schemas at
  `opennoodl.dev/schemas/` if that domain is yours to point, with no file changing; or (b) move the ids to
  `https://nodegx.io/schemas/…` and serve them there, a format change across about 7,000 committed files (templates,
  examples, fixtures, docs) and every project people already have, so a migration. Done meanwhile: the published README
  says the values are ids and maps them to the packaged files for a code editor.
- **The preview's new default port.** Anyone who bookmarked `127.0.0.1:8575` for an app now finds it at that app's
  own port (printed, and opened by `--open`). The bug's other candidate (keep 8575 and say which app used it last)
  keeps the bookmark but not the separation. Kept: the per-app port.

## Follow-ups (not done here)

- N3-WTMCPDISTWRITE: the build scripts `unlink` an output that is a link before writing it, and the pack check refuses
  a tarball without its `bin`/`main`. Small, but it touches `noodl-mcp`'s build, so a session of its own.

- P112-OWN036-PREVIEWINREPO: re-run `npm install` at the primary checkout's root at a quiet moment, so `node_modules/.bin`
  links the `preview` bin.
- NPMAUDIT-EXPORTJARGON and N3-EXPORTGENLICENCE when lane 4 resumes: one emit-time rule (no task id in an emitted
  comment or printed line) with a gate over the corpus, and a Licence section in the generated README.
- P112-OWN008-LIBRARYFIRST / -PREVIEWPAGE: a session whose shell can run headless Chrome (`scripts/in-page-check.mjs`).
