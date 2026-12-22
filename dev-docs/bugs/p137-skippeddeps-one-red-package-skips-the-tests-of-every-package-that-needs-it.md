---
id: P137-SKIPPEDDEPS
title: "In CI one red package skips the tests of every package that depends on it, so the backend's tests ran in neither of the last two full runs and nothing said so"
status: fixed
severity: high
commit: see `git log --grep P137-SKIPPEDDEPS` (cline-dev, 2026-12-22)
area: CI / `package.json` `test:packages`, `.github/workflows/pr.yml`
found: 2026-12-22, comparing suite totals between runs 47353832599 (4 December) and 51035315939 (22 December)
evidence: "lines each package printed. 4 December: nodegx-backend, noodl-viewer-react and cloud-runtime 0. 22 December: those three, runtime and nodegx-export 0"
regression: "none in the repository. Shown once on a two-package Lerna repo, `b` needing `a` and `a` red: without `--no-sort` b does not run, with it b runs, exit 1 both times"
---

`test:packages` has `--no-bail`, and the workflow said every package runs because of it (P18-S102-NOEXPORTCI). It is half
the answer. Without an `nx.json`, Lerna also gives each package's `test` a dependency on its dependencies' `test`, and
a task whose dependency failed is skipped. Its summary lists only the red ones, so a skipped suite reads like a green one.

- 4 December: one red test in the runtime skipped nodegx-backend, noodl-viewer-react and cloud-runtime.
- 22 December: one red test in project-contract skipped those three, the runtime and nodegx-export.

**Fixed** with `--no-sort`, which drops that dependency (`prepNxOptions` in Lerna 7.4.2). The job builds what the suites
need in its earlier steps, so the order was not needed.

**The red that did it on 22 December:** `published-package.test.ts` runs the README's example and expects the line
`true []`. The runner sets `FORCE_COLOR`, so Node printed `true` in colour and the line did not match. The example is
right. The spec now runs its programs with colour off.

To check a run by hand: each package in `test:packages` must have its own `Tests:` line in the log.
