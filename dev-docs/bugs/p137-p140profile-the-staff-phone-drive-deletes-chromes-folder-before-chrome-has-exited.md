---
id: P137-P140PROFILE
title: "p140-staff-backoffice-phone can fail in its cleanup: it deletes Chrome's profile folder while Chrome is still writing it"
status: fixed
severity: low
commit: see `git log --grep P137-P140PROFILE` (cline-dev, 2026-12-22)
area: test / `packages/nodegx-backend/tests/p140-staff-backoffice-phone.test.ts`
found: 2026-12-22, CI run 51088066698
evidence: "`ENOTEMPTY: directory not empty, rmdir '/tmp/nodegx-p140-chrome-…/Default'` from `afterAll`; no case was red"
regression: packages/nodegx-backend/tests/p140-staff-backoffice-phone.test.ts
---

`afterAll` killed Chrome and deleted the profile at once. It now waits for Chrome to exit (5 seconds at most) and lets
the delete retry.

**Back on 2026-12-23** (CI run 51434687364, attempt 2: the same `ENOTEMPTY`, no case red). Chrome's helper processes can write for a
moment after Chrome itself has exited, and `maxRetries` retries removing the folder, not the files that arrived since. Measured
with a writer that goes on for 600 ms: one call with `maxRetries: 5` failed 12 times of 12, a fresh call each time deleted the
folder 12 of 12. It now starts afresh up to 20 times, 250 ms apart, and leaves the temp folder behind if it still will not go.
