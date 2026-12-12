# Overnight 2026-12-11 — n7: the kit for editors made on demand

Branch `n7-made-editor-kit`, cut from `n3-kit-packaging` a7af7a4e5 (worktree
`OpenNoodl-worktrees/n7-made-editor-kit`). One row per commit, each with its regression spec, run red with the change
reversed and green after. Nothing pushed, merged, published or deployed.

D9 makes "an editor made on demand for this app" the main human surface. A made editor stands on two npm pieces:
`@nodegx/preview`'s in-page bundle (the app beside the editor, its live values, its node types) and
`@nodegx/project-contract`'s editor suite (the edits and their reference meaning). These rows are what stopped an agent
building one.

**Before any build:** this branch doesn't have n4's guard (`own-build-output.js`), so every link into the primary was
turned into a real copy first: the seven whole folders, the eight file links in `noodl-mcp/dist`, and the editor's
`src/external/viewer`. `src/external/deploy` was copied in too. `find packages -path '*/node_modules' -prune -o -type l
-print` lists nothing. The primary's in-page bundle keeps its 18:54 mtime after this worktree built its own.

## Rows

| # | Row | Outcome | Commit | Regression |
|---|---|---|---|---|
| 1 | P112-OWN008-LIBRARYFIRST | **fixed** | 9948b921b | `noodl-preview/tests/p112-own008-libraryfirst.test.ts` (Chrome) |
| 2 | P112-OWN008-PREVIEWPAGE | **fixed** | 90548e12c | `noodl-preview/tests/p112-own008-previewpage.test.ts` (Chrome) |
| 3 | P117-S1-UNWIREDOUT | **fixed**, the row's option (b) (Needs Richard) | 7e1dac4f9 | `noodl-preview/tests/p117-s1-unwiredout.test.ts` (Chrome) |
| 4 | P112-OWN008-EDITGAPS | **fixed** | ef4e2d2db | `nodegx-project-contract/tests/p112-own008-editgaps.test.ts` (7 of 8 red without) |
| 5 | N4-WTNODEPLOYRUNTIME | **fixed** | c18de352d | `noodl-preview/tests/n4-wtnodeployruntime.test.ts` |
| — | The made editor (the proof) | **built** | 5e8476484 | `noodl-preview/tests/n7-made-editor.test.ts` (Chrome) |

Rows 1–3 red together: the in-page bundle built from this branch's source with the three changes reversed failed 9 of
the 12 tests in the four in-page files (the three that pass are the arms that always worked). Row 5's list had no
`external/deploy` at a7af7a4e5.

### 1. The node library with no app on screen

`preview.loadNodeLibrary(files?)` boots the same hidden page `update` uses, with those files' kits (none by default),
in the same queue as the updates, so the two never race for `nodeLibrary`. A node picker can be filled before the
person's app has run. Graded: `undefined` before, Text and Switch among 50+ types after, no frame left behind, and the
app then renders with the library already read.

### 2. Show a chosen page or component

`preview.update(files, { component })` makes that page or component the export's `rootComponent`, which is the only
thing the runtime reads to choose what to start. A page opens without its Router, so an app with sign-in shows the page,
not the sign-in card, and a component is drawn on its own. It can be named as its folder (`__page__/About`,
`Todo/Header`) or as the export names it (`/#__page__/About`). An unknown name answers `status: 'error'` with the names
the project has, and the last good render stays.

### 3. The value of an output nobody is wired to

`preview.read(nodeId, port)` reads the running node's output as it is now; `read(nodeId)` reads every output. The
trace is unchanged. That is the row's option (b). Option (a), the trace also reporting unwired outputs, changes
`OutputProperty.sendValue` for every trace consumer (the editor's Provenance, `nodegx-observe`'s backward walk, which
reads events as wires) and would reach the in-page preview only after the deploy runtime is rebuilt. Graded on a Switch
that is on from the start with nothing wired: absent from the trace, `true` from `read`.

### 4. The editor suite grades a structure editor

Four edits, with their reference meaning in `applyEdit`:
- `detach`: out of its parent, kept drawn as a visual root;
- `unset`: a `label`, or a `position` (both halves);
- `add_port` / `remove_port`: on a Component Inputs or Outputs node only. The plug defaults to what that node offers
  inside the component; removing a port removes its wires.

`add_node` takes `root: true` to join `visualRoots` (refused with a parent), and `add_child` takes a former root out of
`visualRoots`, so a node is never drawn twice, or not at all.

They are graded on a new script, `small.structure.edits.json`, shipped beside `small.edits.json`. That one is
unchanged, so the Electron editor's adapter (a test I can't run tonight) keeps its grade. The MCP adapter speaks all
four (`parent: null`, `set_visual_roots`, `ports`, a `set` with `undefined`) and saves what the reference saves on the
new script and the four old ones. A deliberately forgetful editor (detaches, doesn't draw) is failed by name.

### 5. A worktree has the runtime the preview serves

`make-worktree.sh` links `noodl-editor/src/external/deploy` beside `viewer`, and `own019PreviewOwnedBackend` fails as
soon as the preview exits, with the preview's own words, instead of a silent 60 s timeout. On n4's branch, the viewer's
webpack turns these links into copies before it writes; this branch doesn't have that guard yet, so merging n4 matters
here.

### The proof: an editor made the way a stranger would make it

`packages/noodl-preview/examples/made-editor.html`, **39 lines** of plain HTML with one script tag, the in-page bundle.
It lists the app's pages from its registry, shows the first, shows the one a person clicks, and changes a text through
the editor suite's own `set_parameter` edit (`applyEdit`, then `store.writeComponent`, then `update`). The spec drives
it in headless Chrome through its own list, select, input and button, and grades what the app on screen says: Home's
"Hello World!", then About's "About this app" (not the start page), then "Written by a made editor" in its place. No
console errors.

For that, the in-page bundle now exports `applyEdit`, `EDIT_KINDS` and `EditRefusal`, and `@nodegx/preview` ships
`examples/`. The `nodegx-your-own-editor` skill (in every new project) now describes `loadNodeLibrary`, `{ component }`,
`read` and the twelve edits, and no longer says the preview can only show the start page.

One trap the proof found in my own spec, worth knowing for any made editor's tests: `a ?? "".includes(x)` is
`a ?? ("".includes(x))`, always truthy once `a` is a string.

## Gates

- **noodl-preview, whole suite** (`nice -n 19 npx jest --runInBand`): **28 of 28 suites, 150 of 150 tests**. Its five
  headless-Chrome specs are in it; no Chrome of this session was left running after any run (checked by its profile
  folder's name in `ps`).
- **project-contract, whole suite:** **26 of 26 suites, 501 of 501 tests**, the published-package check on the new
  script included.
- **noodl-mcp:** `editorSuite` 5/5 (the MCP saves what the reference saves on `small`, `small.structure`, `todo-list`,
  `planning`, `reading-list`) and `own019PreviewOwnedBackend` 1/1. Not the whole MCP suite: this branch changes only
  those two test files there.
- **`in-page-check todo-list`** (the template parity check): PASS, export parity 80/80, the change shown without a
  reload. It changed a text on `Pages/Sign in`, because without `{ component }` the todo template's start is its sign-in
  page: row 2 as the template shows it.
- **Red first:** rows 1–3 and the proof: 9 of 12 red on a bundle built with the three in-page changes reversed. Row 4:
  7 of 8. Row 5: the list had no `external/deploy` at the base.
- **Typecheck:** project-contract (`tsconfig.tests.json`) and noodl-mcp clean. noodl-preview has two errors, both in
  `tests/dep-002-full-stack-deploy.test.ts` (`automations`), which this branch doesn't touch: already there at the base.
- `node scripts/bugs.js check`: nothing on the five rows marked here (the ledger's 196 problems are other rows').
- **Shared box:** a sibling's backend suite ran from 02:19 to past 03:03 with its own Chrome. I waited 30 minutes, then
  ran mine one at a time at `nice -n 19` beside it, with 54% memory free and a load of about 3.

## Needs Richard

- **P117-S1-UNWIREDOUT, (b) not (a).** The row preferred (a), one mechanism: the trace itself reporting outputs with
  no wire. I built (b), `read(nodeId, port)`, because (a) changes what every trace consumer sees and needs the deploy
  runtime rebuilt before the in-page preview shows it. If Orbit's cards want (a), it's a runtime change of its own.
- **The four new edits' meaning.** `detach` keeps the node drawn (it joins `visualRoots`) rather than leaving it
  undrawn, as the editor does when a node is dragged out of a tree. `unset position` removes both `x` and `y`.
  `remove_port` removes the port's wires. Each is the narrow, reversible reading.
- **`@nodegx/preview` ships `examples/`**, and its in-page bundle exports the editor suite's `applyEdit`. Both are
  additive; neither is published until a release.

## Follow-ups (not done here)

- The Electron editor's adapter (`noodl-editor/tests/editor-suite/electronAdapter.test.ts`) isn't graded on
  `small.structure.edits.json` yet: it needs the four edits in the editor's own model (`detachNode`, label and position
  unset, Component Inputs ports).
- The MCP has no single operation for "detach and keep drawn": an agent sends `parent: null` and then the whole
  `visualRoots` list. A `set: { root: true }` would make it one step.
- `scripts/in-page-check.mjs` launches Chrome without `--use-mock-keychain` (the new specs' harness has it).
- Merge order: this branch's rows 1–3 and the proof depend on nothing else, but row 5's link is only safe beside n4's
  dist guard (N3-WTMCPDISTWRITE). n4's copy of the N4-WTNODEPLOYRUNTIME row is "open", this one is "fixed": take this
  one.

