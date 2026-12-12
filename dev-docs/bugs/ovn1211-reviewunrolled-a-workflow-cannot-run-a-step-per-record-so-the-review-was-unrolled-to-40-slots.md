---
id: OVN1211-REVIEWUNROLLED
title: A workflow has no way to run a step per record (`for-each` runs cloud functions only, and a row written by a run a row change started starts nothing), so the re-run's weekly review was unrolled into 40 fixed `run-workflow` slots and reviews only the first 40 products
status: fixed
severity: medium
kit: backend
area: backend / workflow steps (`for-each`, `run-workflow`, the db-change loop guard `DEFAULT_MAX_CHANGE_DEPTH = 1`)
found: overnight 2026-12-12 n5-stranger-fixes (the shop brief re-run on the n5 packs)
evidence: dev-docs/reviews/overnight-2026-12-11/n5-stranger-fixes.md
commit: b8456d91f
regression: packages/nodegx-backend/tests/ovn1211-for-each-workflow.test.ts "OVN1211-REVIEWUNROLLED"
---

What a person sees: a review that silently skips their 41st candle ("Limit: only the first 40 candles (A to Z) are
reviewed").

Measured (the re-run's transcript, tool calls #32–#49 and #63–#64): the stranger tested a workflow that restarts
itself through a table change (the second write starts nothing: the change trigger's depth guard), then had a script
write `weekly-review` as `find-records` plus 40 `branch` + `run-workflow review-product` pairs. Its per-row half is the
shape OVN1211-PROPOSEBATCH taught (a row per suggestion, a trigger, a workflow that proposes), and it works; only the
loop over products has no shape. In this round `deploy_cloud_functions` was denied by the harness (inherited from n1),
which closed the `for-each` route over a cloud function; with it allowed, a cloud function can write the suggestion rows
in a loop (`Noodl.Records.create`, which the Function's port doc names since OVN1211-RECORDSAPIHIDDEN), though no skill
says to loop that way. Not re-run with the deploy allowed.

Ruling: whether `for-each` should run a workflow per item (an engine change), or the cloud-function loop stays the way
and the skill says so in one line.

**Fixed in n6-scoped-key-guest (b8456d91f, 2026-12-12): small and safe, so built, not left for a ruling.** `for-each`
takes `params.workflow` in place of `ref`: each item runs that piece as its own recorded run (`body.item`,
`body.index`), through `run-workflow`'s own path (`runPiece`: the depth guard, cancellation, the caller, the recorded
child run), so nothing new runs that a `run-workflow` step could not already run. A ring through it is refused at save
(`pieceOf` names it); naming neither or both is refused in words; a piece still cannot `propose` (the existing
refusal), which is why the per-row proposal stays the row-change trigger the skill teaches. The spec reviews 45 products
(more than the stranger's 40 slots) into 45 suggestions and proposes each; control: the definition was refused. The
canvas does not ring a for-each that names a workflow (not exercised in the editor's Electron suite: no unit spec
reaches `resolveRef`). Not changed: the db-change depth guard.
