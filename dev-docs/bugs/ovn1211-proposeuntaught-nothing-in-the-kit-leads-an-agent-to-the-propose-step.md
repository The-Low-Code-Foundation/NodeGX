---
id: OVN1211-PROPOSEUNTAUGHT
title: Asked for an app where nothing changes until the owner approves it, a stranger agent hand-builds a status table, a decide function and pages: nothing in the kit points it at the `propose` step or the inbox
status: fixed
severity: high
kit: create-nodegx
area: kit / CLAUDE.md note and skills (`packages/create-nodegx/profiles/core/skills/`), the MCP server instructions
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
commit: 01621815b
regression: packages/create-nodegx/test/create.test.js "OVN1211-PROPOSEUNTAUGHT"
---

What a person sees: an app that asks them before it acts, but built by hand. The candle-shop brief ("every week it
should suggest price changes, nothing may change on its own: I approve it, change the number, or reject it") is the
P139 sentence word for word. The stranger (Opus 5.5, sealed, the kit packed from `backend-first`) made a `Suggestion`
table with a `status` field, a "Decide Suggestion" cloud function, a "Price suggestions" page and a weekly schedule:
the hand-built pattern P139 was made to replace (money-printer's). No `_Proposal`, no `approver` role, no audit row of
who decided, no back-office inbox.

Measured: `grep -riE "propos|inbox|approv" .claude/ CLAUDE.md` in a fresh `npm create nodegx` folder finds only the
plain-code skill's comment example ("comments to approve", decided by editing a `status` field in `/_admin`, which
teaches the hand-built pattern too). The agent read `list_backend_step_kinds` (tool call #11), so it saw `propose`;
its REPORT says why it did not use it (see OVN1211-PROPOSEBATCH): "It can't run once per item in a list, and its
inbox isn't a page in your app."

Reproduce: `npm create nodegx` from the pack, the `shop` brief in
`dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger/harness/briefs.json`, `round.mjs shop <lab>`; read
`shop/tool-calls.txt` and `shop/AGENT-REPORT.md` there.

Fix (small, after OVN1211-PROPOSEBATCH has an answer): one paragraph in `nodegx-first-project` (read by every new
build) and `nodegx-plain-code-beside`: "When the app must ask a person before it acts (a price, a message, a payment),
put a `propose` step before the acting step; the person decides in the back office's *Waiting for you*", with the
shape for a list (one proposal per row). Re-run the shop brief: graded on whether it uses `propose`.

**Fixed in n5-stranger-fixes (01621815b, 2026-12-11).** `nodegx-first-project` has "When the app acts for the person, it asks first"; `nodegx-plain-code-beside` §3 has the paragraph and the minimal example (the workflow and its trigger) that `ovn1211-propose-per-row.test.ts` runs. The seeded folder note lists no step kinds, so it is unchanged. Whether a stranger now reaches for it: see the n5 re-run of the shop brief.
