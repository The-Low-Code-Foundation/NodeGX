---
id: OVN1212-CLIENTFNDATES
title: `@nodegx/client`'s `functions.call` returns a workflow's or function's answer raw, so a date is `{__type:'Date', iso}`, while `records().find()` turns the same field into a `Date`
status: fixed
severity: medium
kit: client
area: client / `functions.call` (`packages/nodegx-client/src/index.ts`): `return answer?.result`, no `fromWireValue`
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
commit: 4e302a374
regression: packages/nodegx-client/test/ovn1212-fn-dates.test.mjs "OVN1212-CLIENTFNDATES"
---

What a person sees: an empty "My bookings", or a Cancel that fails, until the agent writes a helper. The club
stranger's REPORT (point 5): "The same date comes back in three different shapes… This caused two bugs I found and
fixed: cancelling failed, and 'My bookings' stayed empty." Its page now carries `isoOf()` accepting a `Date`, a
`{__type:'Date', iso}` and a string.

Measured (2026-12-12): the stranger's copy of the client (from the 0.1.0 pack of overnight-1211) has
`functions.call(name, params) { const answer = await request(...); return answer?.result; }`; `records()` passes each
row through `fromWire` → `fromWireValue`, which makes a `Date` of `{__type:'Date', iso}`. `book-court`'s answer
carries `startsAt: {"__type":"Date","iso":"2026-12-16T10:00:00.000Z"}`.

Fix (not done): decode `answer.result` with the same `fromWireValue`, deeply (an answer is any JSON), and say it in
the README; a spec through a real backend, as `bos-001-client` does.

**Fixed in n10-stranger-top3 (4e302a374, 2026-12-12).** `functions.call` decodes its answer deeply with `fromWireValue`: a Date envelope anywhere in it is a `Date`. The README says so. The spec is at the wire level, with no real backend.
