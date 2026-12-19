---
id: GUILD-NEVERBINDSAPP
title: "`nobody` and `onlyWhile: {delete: \"never\"}` don't hold against the app's own workflows, functions or admin key, and those writes leave no audit row: no collection can be made append-only"
status: fixed
commit: 34e38111b
kit: backend
regression: packages/nodegx-backend/tests/ncb-002-append-only.test.ts "the app's own admin key can do neither (the bug: it used to answer 200)"
ruling: Richard, 2026-12-19 (growth-studio docs/rulings/2026-12-19-round-1-checks.answers.md, relayed in the NCB task): "If NodeGX gives security benefits, we go there and do whatever upgrades are necessary to make it fully work with no compromises"; fix it with the `appendOnly` collection flag, no compromise
phase: P143 NCB-002
severity: medium
area: backend / security (`src/security/state.ts` aclKeysFor :611, aclFor :563–600; `src/workflow/steps/records.ts` :83–85, :234–244; `src/ops/audit-actions.ts` :262–270)
found: the guild course's questions (week 4 journal, Q7), OpenNoodl session 2026-12-08
evidence: dev-docs/reviews/guild-course-answers-2026-12.md §7; guild-course-answers-2026-12-assets/probe-output.txt ("Q7 …" lines and probe2.mjs's)
---

An owner is told "nobody can change the journal". The journal's collection has `create/update/delete: nobody` and
`onlyWhile: {delete: "never"}`, whose docblock calls it *"a sealed envelope is never deleted"* (`model.ts:358`).
Signed in, the owner is refused all three (measured). But a workflow left at its default rewrote one line and
deleted another, and a delete sent with the app's key answered 200 (measured 2026-12-08).

Why: a workflow's record steps and every cloud function's Record nodes send the app's key; the backend reads it as an
admin (`state.ts:450`), and an admin gets no row rules, so `onlyWhile` never rides on its writes (`state.ts:611`,
`aclFor`). The way round in the brief, `ignorePrivacyRules: false` on every other workflow, doesn't work: such a
workflow sends no credential and acts as a visitor, refused on every `role:` table (measured: "The step acted as a
visitor because this workflow's \"Ignore privacy rules\" is off"). And data writes made with the admin key are not
audited (only admin routes are, `audit-actions.ts:262–270`; read, not measured), so `query_backend_audit` shows none.

Proposed fix (needs a ruling, since the admin bypass is deliberate): a rule that binds the office itself. Either
`delete: "never"` and `frozen` fields hold for every caller including the app's key, or a collection flag
`appendOnly` refusing update and delete to everyone (a restore from backup stays the only way to remove a line); and
admin-key data writes on such a collection are audited. Small to medium plus a release. It is what makes a sentence
like "not you, not Claude" true.

## Fixed (P143 NCB-002, 2026-12-19)

The ruling took the second proposal: a collection flag, `appendOnly: true` in `security.json`'s `collections.<name>`.
It binds the office itself, because it is held in the facade every write goes through (`AdapterFacade`), not in the
row rules an admin skips:

- update, delete, increment, link and unlink on a row of it are refused, `409 … is add-only`, for every caller: a
  person, the app's own key (so every workflow record step and every cloud function's Record node), a batch, a
  workflow at its default;
- an import may add rows to it and never overwrite one; the schema actions that would lose rows (delete the table,
  drop, rename or retype a column, rename the table, make it a series) are refused, and so is a world migration that
  touches it; adding a column is not;
- a cascade from another collection that would empty a link on one of its rows, take one with it or unpair one is
  refused before anything goes;
- the mark is one way: no rules route takes it off (a whole-config save without it is refused, a permissions-only
  save keeps it). Only restoring a backup does;
- every refused attempt writes `data.append-only.refused` to `_Audit` (outcome `failure`, the caller as actor; beside
  a route's own entry, named in `alongside`, when the route has one). A refusal from inside the process (a workflow
  run in process) is audited as `system`.

`delete: "never"` in `onlyWhile` still does not bind the app's key; that is what `appendOnly` is for. Adds made with
the app key are not audited separately: on an add-only collection the row itself is the record of the add.
Proved on Node and on Cloudflare's runtime (`tests/ncb-002-append-only.test.ts`, `tests/ncb-workerd.test.ts`).
