---
id: OVN1211-SKILLRUNASBULLET
title: The plain-code skill's "Something only server logic writes: `create` "nobody", and the write happens in a workflow" left out `runAs: "system"`, so the first booking from the page was a 403
status: fixed
severity: medium
kit: create-nodegx
area: kit / `packages/create-nodegx/profiles/core/skills/nodegx-plain-code-beside/SKILL.md` §2
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
commit: 0cf639ebf
regression: packages/create-nodegx/test/create.test.js "OVN1211-SKILLRUNASBULLET"
---

What a person sees: "Permission denied" on the first booking.

Measured: club tool call #31, `Step "save" could not make a Booking record: Permission denied … The step acted as the
person who called the workflow, so the table's rules for them decided.` §3 of the skill does mention `runAs` ("A
workflow that must write what the caller may not"), but the §2 bullet that locks the table points to §3 without it,
and the stranger acted on the bullet.

Fixed (wording, this session): the bullet now says "…happens in a workflow with `"runAs": "system"` (section 3):
without it the workflow writes as the caller, and the table refuses them." The package test holds the sentence. The
next trap on the same path is OVN1211-SYSTEMRUNOWNER.
