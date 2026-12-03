---
id: BETA-VERIFYONGET
title: "Opening the verify-email link verifies the address: work and school mail scanners open every link on arrival, so the token is used up before the person clicks, and their own click says the link is invalid"
status: fixed
commit: 2647aa487
severity: medium
area: "packages/nodegx-backend/src/server/email-routes.ts `verifyEmail` (GET /apps/:appId/verify_email)"
found: Beta sprint, 2026-11-07, the kit-learnings review (a lesson from another project, checked against NodeGX's own mails)
kit: backend
regression: packages/nodegx-backend/tests/email-flows.test.ts "a mail scanner opening the verify link changes nothing; the press on the page verifies"
evidence: "READ 2026-11-07: `verifyEmail` (email-routes.ts:324–348) runs on the GET itself: `this.tokens.consume(token, 'verify', …)` then `rawSave('_User', userId, { emailVerified: true })` and a 200 'Successfully verified'. A second GET with the same token answers 400 'This verification link is invalid, expired, or already used.' Not driven against a real mail scanner."
---

A one-time link that does its work when it is opened is used up by whatever opens it first. Corporate and school mail
(Microsoft Defender Safe Links, Mimecast, Proofpoint and the like) fetch every link in an arriving message to scan it.
So for a person on such an inbox:

1. The scanner's GET verifies the address on their behalf (the account says verified; nobody pressed anything).
2. The person clicks the link a minute later and is told it is *invalid, expired, or already used*, which reads as
   "verification failed" — they ask for another mail, and the same thing happens again.

NodeGX's password-reset and magic-link mails already avoid this (the link opens a page or form; a press does the
work). Verify-email is the one that acts on open.

**Proposed.** GET renders a page with one button ("Confirm my email"); the button POSTs `username` + `token` and only
the POST consumes the token and sets `emailVerified`. Keep the GET answering 200 for a valid unused token without
consuming it, so a scanner's fetch changes nothing. A regression: GET twice then POST once → verified; GET alone →
not verified, token still usable.

**The lesson for the kit** (parked by the learnings review, for the skill on sign-in and email): *a link in an email
should do nothing until the person presses a button on the page it opens.*

## Fixed, 2026-12-03 (overnight housekeeping run)

**Re-measured first.** Still open: `verifyEmail` consumed the token on the GET. A new case in
`packages/nodegx-backend/tests/email-flows.test.ts` (signup, GET the mailed link twice as a scanner then the person
would, login still refused, press, login allowed, a second press and a re-open both say the link is used) failed on the
unfixed code: the first GET answered "Successfully verified your email".

**The fix, as proposed.** `GET /apps/:appId/verify_email` now checks the token without spending it
(`EmailTokenStore.peekRow`, the call the magic link's GET uses) and answers a page with one button, "Confirm my
email", a plain form that POSTs `username` + `token` back to the same path. The new
`POST /apps/:appId/verify_email` (form or JSON) is the only thing that spends the token and sets `emailVerified`. A
bad, expired or used token still answers the same 400 "Invalid Verification Link" page on either method. The page
carries `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, like the magic link's.

**What kept working.** The Verify Email node (noodl-runtime `ParseAuthAdapter.verifyEmail`, also inside every exported
viewer/deploy bundle) calls this same GET and reads "Successfully verified your email" from the answer. A GET that
carries the `X-Parse-Application-Id` header, which every runtime request sends and which a mail scanner or a followed
link cannot send, still verifies in one step. So the runtime and the already-shipped bundles were not changed; a case
pins that call. No template or `templates/*` file references the route.

**The other one-time links.** Password reset (GET serves a form; the POST resets) and the magic link (HLT-015: GET
shows a button, POST signs in) already did this. The six-digit email code is typed, not clicked. Nothing else to file.

The rate-limit route census (`tests/ops-rate-limit.test.ts`) moved `auth` 19 to 20 for the new POST, with a note.

Tests: `email-flows.test.ts` 2 failed / 23 passed before the fix, 25/25 after; the auth + email files (18 suites) 246/246
with the census updated; the whole `nodegx-backend` suite 3934 passed, 1 failed (`ac2-page-editor-drag-drive`, the
already-filed CI1203-AC2DEFECTQUERY, nothing to do with mail); `tsc --noEmit` clean.
