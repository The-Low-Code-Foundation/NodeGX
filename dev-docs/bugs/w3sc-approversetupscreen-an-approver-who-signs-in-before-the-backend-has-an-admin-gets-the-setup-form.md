---
id: W3SC-APPROVERSETUPSCREEN
title: An approver (or any member of staff) who signs in to `/_admin` before the backend has an admin account is shown "Create your admin account" in place of *Waiting for you*
status: fixed
severity: high
kit: backend
area: backend / back office sign-in (`packages/nodegx-backend/src/admin/app/App.tsx` `App`)
found: w3-stranger-cut, 2026-12-12, the recipe-site stranger (BOS-005 brief 1); reproduced on a second fresh backend
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md (the site brief; `assets/approver-first-run.png` before, `approver-first-run-fixed.png` after)
commit: see `git log -- packages/nodegx-backend/src/admin/app/App.tsx` (w3-integration, 2026-12-12)
regression: packages/nodegx-backend/tests/admin-app/w3sc-approver-before-admin.test.tsx (red without the fix)
---

What a person sees: their AI coder built the app, put them in the `approver` role as the skill says, and told them to
open `/_admin` and sign in with their email and password. The page says "Create your admin account: this backend has
no admin yet", and speaks of "the admin credential you signed in with". Filling it in answers "Your sign-in was
rejected". *Waiting for you* cannot be reached.

Why: a backend made by `provision_backend` has no admin account until someone signs in with the credential and makes
one, and an AI coder never does. `App` showed the setup step to every signed-in caller while `whoami.adminAccount` was
false, a person's session included. Only the credential can make the account.

Measured: the stranger's owner account (roles `approver` and a back-office role) got the form on its backend, and
worked around it by reading the admin credential from the backend's `secrets.json` and calling the admin API. On a
second backend (the review-window template's, `reviewer` in `approver`): the same form before; after the fix the
header reads "staff · reviewer@example.com" and *Waiting for you* lists its two proposals.

Fixed: the setup step is shown only when the credential signed in (`whoami.person` is null). A person gets the shell
with the pages their roles give them; the operator's notices were already hidden from staff.

Not done: the backend still has no admin account in that state, so nobody can open Users or Roles without the
credential. Whether `provision_backend` (or the skill) should make the person's account the admin is a ruling.
