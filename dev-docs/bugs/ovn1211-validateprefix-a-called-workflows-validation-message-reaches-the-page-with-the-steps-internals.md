---
id: OVN1211-VALIDATEPREFIX
title: When a callable workflow's `validate` step refuses, the caller's error is `Step "check" rejected the data: <every rule's message joined by ";">`, with "(the rule could not be evaluated: …)" internals for rules whose input was missing
status: fixed
severity: medium
kit: backend
area: backend / called workflow failure answer (P138 D3: "answers 400 with the failed step's words")
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
commit: 295008c52
regression: packages/nodegx-backend/tests/ovn1211-validate-says.test.ts "OVN1211-VALIDATEPREFIX"
---

What a person sees: on the club page, the agent had to strip a technical prefix before showing the message (club
REPORT item 3). Without that, a member who leaves the date out reads, word for word (my grade, a call with no date):

`Step "check" rejected the data: Choose a date (YYYY-MM-DD).; The date must look like 2026-12-31. (the rule could not
be evaluated: "matches" needs a string left operand, got null); That day is in the past. (the rule could not be
evaluated: "Time between" needs a date … A value that may be missing needs "First that is not empty" (default) around
it.); …`

Fix (small): a called run's 400 carries the failing rules' own messages (the first, or a list in `details`), never
the step prefix or the evaluator's notes; the run record keeps the full text for the agent. `@nodegx/client`'s
`NodegxError.message` is then fit to show, as its README promises.

**Fixed in n5-stranger-fixes (295008c52, 2026-12-11).** A called run refused by a `validate` step answers with the rules' own messages: the first as `error` (what `NodegxError.message` shows), all of them as `messages`; the run record keeps the whole account. A rule with no message of its own keeps the full answer.
