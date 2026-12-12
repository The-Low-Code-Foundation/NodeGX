---
id: OVN1212-ROUTEDVALIDATEPREFIX
title: A workflow that routes a `validate` step's `onError` to its own friendly answer reads `previous.error.message` as `Step "check" rejected the data: …`; the rules' own messages are not in `previous.error`
status: fixed
severity: medium
kit: backend
area: backend / `WorkflowEngine` (the failed step's outcome, `packages/nodegx-backend/src/workflow/WorkflowEngine.ts` ~758) and `validate` (`steps/validate.ts`, `StepExecutionError.forPerson`)
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
commit: 6852239bb
regression: packages/nodegx-backend/tests/ovn1212-routed-validate-says.test.ts "OVN1212-ROUTEDVALIDATEPREFIX"
---

What a person sees: a refusal on the page that starts with the engine's words, `Step "check" rejected the data: We
only have courts 1, 2 and 3.; Bookings start on the hour.` The club stranger stripped the prefix in its page.

Measured (2026-12-12, the club stranger's backend, built from overnight-1211 5eb87fbc3): `POST /functions/book-court
{court: 9, …}` → 200 `{"result":{"ok":false,"reason":"invalid","message":"Step \"check\" rejected the data: We only have
courts 1, 2 and 3.; Bookings start on the hour."}}`. Its `bad` step is `return { message: previous.error.message }`,
reached by `check`'s `onError`: the taught way to answer a refusal in the app's own words.

OVN1211-VALIDATEPREFIX (n5) fixed the unrouted case only: a run that FAILS answers with the rules' own messages,
because the error carries them as `forPerson`. A routed failure's `previous.error` is built from `message`, `name`,
`statusCode` and `step`, and leaves `forPerson` out, so a workflow that handles its own refusal can't reach the words.

Fix (not done, n9 files only): put the person's words on the routed outcome too, e.g. `previous.error.messages`
(the list) and a `previous.error.said` (joined), and say so in `validate`'s notes and the `onError` docs.

**Fixed in n10-stranger-top3 (6852239bb, 2026-12-12).** A routed `validate` refusal now gives its handler
`previous.error.message` as the first rule's own words, plus `messages` (all of them) and `detail` (the whole account).
A rule without words keeps the account as `message`. Not changed: the `onError` description in `noodl-mcp`'s
backendTools.ts still says only "`previous.error`"; that text is under the MCP token budget gate.
