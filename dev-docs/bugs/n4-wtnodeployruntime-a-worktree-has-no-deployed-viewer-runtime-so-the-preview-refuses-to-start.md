---
id: N4-WTNODEPLOYRUNTIME
title: A worktree made by make-worktree.sh has no deployed viewer runtime, so the preview refuses every project and own019 times out
status: fixed
commit: c18de352d
severity: low
area: scripts/devtools/make-worktree.sh (links `packages/noodl-editor/src/external/viewer`, not `.../deploy`)
found: overnight 2026-12-12, n4-mcp-reaches-deployed, the full noodl-mcp suite
evidence: tests/own019PreviewOwnedBackend.test.ts timed out with no output; the preview's stderr says "The deployed viewer runtime is missing from …/src/external/deploy"; with the primary's `deploy` copied in, the same test passes
regression: packages/noodl-preview/tests/n4-wtnodeployruntime.test.ts
---

`make-worktree.sh` gives a worktree the editor's `src/external/viewer` (P109 s12, for `render_report`), but not its
sibling `src/external/deploy`, which `noodl-preview` needs to serve anything. In a fresh worktree,
`own019PreviewOwnedBackend` waits 60 s for a line the preview never prints: it has already exited on stderr. The test
reads that as "preview did not start its backend", which points at the backend, not at the missing runtime.

Two small fixes, either one: link (or, since N3-WTMCPDISTWRITE, it may as well be copied) `src/external/deploy` in
`make-worktree.sh`; and have the test fail on the preview's exit with its stderr, not on a 60 s timeout.

## Fixed 2026-12-12 (overnight n7, c18de352d)

`make-worktree.sh` links `noodl-editor/src/external/deploy` beside `viewer`, and own019 fails as soon as the preview exits, with its stderr. Regression: `packages/noodl-preview/tests/n4-wtnodeployruntime.test.ts` (the script's list holds the folder the preview reads).
