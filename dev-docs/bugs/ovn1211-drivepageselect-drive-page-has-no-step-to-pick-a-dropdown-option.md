---
id: OVN1211-DRIVEPAGESELECT
title: `drive_page` has `tap`, `type`, `key`, `wait_for`, `read` and friends, and no way to choose an option in a dropdown, so a form with a dropdown cannot be driven the way a person fills it
status: open
severity: low
kit: mcp
area: mcp / `drive_page` step verbs (`packages/noodl-mcp/src/tools/renderTools.ts` ~202)
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
---

What a person sees: nothing; the agent's own proof of its Sales form went through a script instead of the
dropdown (shop REPORT: "The test driver can't pick from a dropdown … I selected candles with a small script").

Measured: the verbs in the tool's description; my own drive of the same page picked the option by setting the
`<select>` and dispatching `change`, which works (2026-12-11 23:26).

Fix (small): `{select: "option text", in?: T}`, which sets the value and fires `change` as a person's choice does.
