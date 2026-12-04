---
id: CI1204-NIGHTBOOKUNTRACKED
title: "Committed tests read `templates/nightbook`, which has never been committed, so they fail on every clean checkout (CI's package job, a fresh clone)"
status: open
severity: medium
area: nodegx-export tests (`html-a-drag.test.ts` E3, `html-the-kits.test.ts` B1); noodl-mcp template tests (tpl011, def038)
found: PR #62 CI, 2026-12-04 — `Test (runtime, backend, viewer, mcp, preview)`
evidence: "PR #62 run 47195486627: `ENOENT … templates/nightbook/nodegx.project.json` in html-a-drag E3 and html-the-kits B1; `git ls-files templates/nightbook` is empty and `git log -- templates/nightbook` has no commit, while 4f553f1bb (2026-11-04) and ae7a3e99d (2026-11-05) added the rows that read it"
---

The nightbook template exists only as an untracked folder in the primary checkout (another session's work in progress),
yet four committed test rows read it. On a developer machine with the folder they pass or fail against whatever
state the folder is in; on CI and on any clone they fail with ENOENT. That makes four reds that no code change can
fix, sitting in the package job beside real ones.

Fix: whichever comes first. Either commit `templates/nightbook` (the owning session's call: it is unfinished), or have
those rows read the template only when `git ls-files` lists it, and name the skip in the test output so it is not a
silent pass.

2026-12-04 (6d666fcde): the two export rows (html-a-drag E3, html-the-kits B1) now run only when `git ls-files` lists the template and are otherwise skipped with this id in their name. The noodl-mcp rows (tpl011, def038) are untouched; CI does not run that suite. Close when the template is committed and the export rows run again.
