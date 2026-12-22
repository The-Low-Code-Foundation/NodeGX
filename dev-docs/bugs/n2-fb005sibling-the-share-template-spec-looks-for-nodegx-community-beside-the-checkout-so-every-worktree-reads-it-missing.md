---
id: N2-FB005SIBLING
title: FB-005 T5 looks for nodegx-community beside the checkout, so in every worktree it reads "missing" and 5 cases go red
status: fixed
commit: ee67d46d3
phase: P80
severity: low
area: packages/noodl-editor / tests-unit/fb-005/share-template-form.test.ts (`MIGRATION`, five levels up from the spec)
found: the editor's `test:main` in the n2-kit-mcp-bugs worktree, overnight 2026-12-11; red the same with the branch's editor diff reverse-applied
evidence: "the platform migration is on this machine — if not, §1 measured NOTHING": expected ".../OpenNoodl-worktrees/nodegx-community/src/db/sql/0021_fb005_template_submissions.sql", received "the nodegx-community checkout is missing"; the four shape cases then read "" (5 red)
---

The spec finds the platform repository as a sibling of the checkout it runs in. In the primary checkout that is
`vscode_projects/nodegx-community`, which exists. In a worktree under `OpenNoodl-worktrees/` it is
`OpenNoodl-worktrees/nodegx-community`, which does not exist. So every worktree's `test:main` carries these 5 reds,
which look like a defect and are not one. The spec reports the absence loudly on purpose; the defect is where it looks.

Reversible fix: resolve the sibling from the main working tree (`git rev-parse --git-common-dir`, then its parent's
parent) or an env var (`NODEGX_COMMUNITY_DIR`), falling back to today's path. Or `make-worktree.sh` could link
`OpenNoodl-worktrees/nodegx-community` to the real one once (outside the repo, so only on this machine). Not done
here: neither is a kit bug.

Fixed 2026-12-22 at ee67d46d3: the spec looks beside the main checkout (`git rev-parse --git-common-dir`), or where `NODEGX_COMMUNITY_DIR` says.
On CI, which never has that repository, the five comparisons are skipped with a warning; elsewhere a missing checkout is still red.
