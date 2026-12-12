---
id: N8-STALEINPAGEBUNDLE
title: The in-page preview's specs grade the built bundle, and when it is older than the source they fail as if the feature were missing ("preview.loadNodeLibrary is not a function")
status: open
severity: low
kit: preview
area: "`packages/noodl-preview/tests/inPageChrome.ts` (`inPageMissing` checks the bundle exists, not that it is current); the specs that load `dist/browser/noodl-preview-in-page.js` (p112-own008-libraryfirst, p112-own008-previewpage, p117-s1-unwiredout, n7-made-editor); likewise `ovn1211-backend-only-start` and `p112-own036-previewsharedorigin`, which run the CLI from `dist/noodl-preview.cjs`"
found: overnight n8 (2026-12-12), the final gates on n8-final-gates (the merged overnight branch)
evidence: "In n8-final-gates, whose `noodl-preview/dist` is the primary's build of 2026-12-03 (copied in by make-worktree.sh's link): 13 of 152 noodl-preview tests failed (6 files) — `preview.loadNodeLibrary is not a function`, `preview.read is not a function`, `applyEdit is not a function`, the chosen page showing the start page, the backend-only start missing its sentence, and the CLI refusing a taken 8575 instead of moving to the next port (the pre-P112-OWN036 CLI). After `node build.mjs` in that worktree: the whole suite 152/152."
---

The specs are right to grade the bundle a person loads, not the TypeScript: the bundle is what ships. But a worktree
gets its `dist` from the primary checkout, built whenever someone last built it there, so after any change to
`src/inPage/` or the CLI the specs report the feature as missing rather than the build as old, and a gate reader
attributes the red to the code (it reads exactly like a merge that dropped a branch's change).

Fix: `inPageMissing()` (and the CLI specs' equivalent) compares the bundle's mtime with the newest file under `src/`
and skips, or fails, with "the in-page bundle is older than src/ — run `npm run build` in noodl-preview" — the same
sentence shape it already uses for a missing bundle.
