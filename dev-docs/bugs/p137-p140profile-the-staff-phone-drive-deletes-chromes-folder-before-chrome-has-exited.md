---
id: P137-P140PROFILE
title: "p140-staff-backoffice-phone can fail in its cleanup: it deletes Chrome's profile folder while Chrome is still writing it"
status: fixed
severity: low
commit: see `git log --grep P137-P140PROFILE` (cline-dev, 2026-12-22)
area: test / `packages/nodegx-backend/tests/p140-staff-backoffice-phone.test.ts`
found: 2026-12-22, CI run 51088066698
evidence: "`ENOTEMPTY: directory not empty, rmdir '/tmp/nodegx-p140-chrome-…/Default'` from `afterAll`; no case was red"
regression: "the file itself, in CI"
---

`afterAll` killed Chrome and deleted the profile at once. It now waits for Chrome to exit (5 seconds at most) and lets
the delete retry.
