---
id: OVN1211-SYSTEMRUNOWNER
title: A callable workflow with `runAs: "system"` creates its record with no owner (ACL null), so under the locked defaults the person who booked cannot see their own booking; the only way is a hand-written `owner: caller.id`, which the rules note says no field may stand in for
status: fixed
severity: high
kit: backend
area: backend / workflow `create-record` under `functions.<id>.runAs: "system"` (`packages/nodegx-backend/src/workflow/StepExecutor.ts` ~107); `ENFORCED_RULES_NOTE` (`packages/noodl-mcp/src/backend/enforcedRulesNote.ts`)
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
commit: e96d2001e
regression: packages/nodegx-backend/tests/ovn1211-system-run-owner.test.ts "OVN1211-SYSTEMRUNOWNER"
---

What a person sees: "Booked!" and then an empty "My bookings".

The kit leads straight into it: the plain-code skill locks a table that only server logic writes (`create "nobody"`)
and sends the write to a workflow; a called workflow writes as the caller, so it needs `runAs: "system"`; and a system
write has no owner. Measured in the club run (tool calls #31–#41): with `runAs: "system"` the booking saves with
`ACL: null` and no `owner` (export_backend_collection, #36), and the member's `records('Booking').find()` returns `[]`;
after the agent added `owner: {"$path": "caller.id"}` to the step's fields, the member sees it (#41). The rules note
the agent read says "A record a function creates while a signed-in user's call runs is that user's, as if their page
had made it": true for a caller-run workflow, false for a system-run one, and unsaid.

Reproduce: the club fixture in the review folder (`club/nodegx.security.json`, `club/nodegx.automations.json`), remove
the `owner` field from `book-court`'s `save` step, call it as a signed-in member through `@nodegx/client`, then `find`
as that member.

Fix (needs a ruling on the shape, R-size small): on a called run with a signed-in caller, a system-run
`create-record` stamps the caller as owner unless the step says otherwise (`owner: "caller" | "none"`, default
caller); the rules note and the skill say it in one sentence each. Test: the case above, and the system write still
passing a table the caller may not write.

**Fixed in n5-stranger-fixes (e96d2001e, 2026-12-11).** Default taken (reversible, in the n5 review's "Needs Richard"): a system-run workflow's record step carries the signed-in caller, the mechanism a cloud function already had (P112-OWN026-OPENSTAT, Richard 2026-10-25: the caller owns it). A record it creates in a creator-owned table gets the caller's ACL, so they see and change it and nobody else does; the table's lock still refuses a direct write. A step shares one with an `ACL` field of its own (the existing opt-out, used instead of a new `owner: "none"`). The rules note and the skill say it.
