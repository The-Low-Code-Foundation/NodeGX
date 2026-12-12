---
id: OVN1211-REJECTNOVALUES
title: A rejected proposal hands its route `values: {}`; what was proposed is in `previous.proposed`, and neither the step's docs nor the skills say so, so a rejected route that reads `previous.values.<name>` fails
status: fixed
severity: low
kit: backend
area: backend / `propose` step output (`packages/nodegx-backend/src/proposals/ProposalService.ts` ~199; its docs in `workflow/steps/kinds.ts` ~1497) and the plain-code skill's example
found: overnight 2026-12-12 n5-stranger-fixes (the shop brief re-run on the n5 packs)
evidence: dev-docs/reviews/overnight-2026-12-11/n5-stranger-fixes.md
commit: e5080e36e
regression: packages/nodegx-backend/tests/ovn1211-reject-values.test.ts "OVN1211-REJECTNOVALUES"
---

What a person sees: rejecting a suggestion in *Waiting for you* fails the workflow's next step (the stranger's
"Rejecting a suggestion crashed the follow-up step at first"), so the suggestion's row never says "rejected".

Measured (code): on a decision the run continues with `{ proposalId, decision, values: decision.values ?? {},
proposed, … }`; `decision.values` is set only for approve and edit (`ProposalService.ts` ~147–172), so a rejection's
`values` is `{}`. The step's output docs say "`values` are the decided values (the proposed ones with the person's
edits)", which a reader takes to hold on both routes. The stranger's `mark-rejected` step read
`previous.values.suggestionId` and failed; it worked around by reading the proposal again.

Fix (small): the output docs say "On a rejection `values` is `{}`: read what was proposed from `previous.proposed`",
and the skill's example's `rejected` route uses `previous.proposed.<name>`. Or the engine carries the proposed values on
a rejection too (a behaviour change for any route that tests `values` being empty).

**Fixed in n6-scoped-key-guest (e5080e36e, 2026-12-12), in the engine.** P139's design says the decision records "the
final values" and the next step reads them as `previous.values.<name>` on either route; P139's own AC3 spec pins that a
rejection records no values of its own. So the run a rejection continues now reads the proposed values, unchanged, as
`previous.values` (`values: decision.values ?? proposal.values`), and the recorded `decision.values` stays absent on a
rejection. The step's output docs and the plain-code skill say "on `rejected`, the proposed values, unchanged".
Control: the rejected route's row was written with a null id and a null price. A route that tested `values` being empty
to tell a rejection apart would now see values: none in the repo or the kit does (the route itself says which it was).
