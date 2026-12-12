---
id: OVN1212-STALESESSIONJAM
title: After the backend ends a session (a password change ends them all), the page keeps the dead token: the Log In node fails with "Invalid session token" and so does the Log Out node, and neither clears it, so the person is stuck until storage is cleared by code
status: fixed
severity: medium
kit: preview
area: runtime / user nodes `login.ts`, `logout.ts` (`packages/noodl-viewer-react/src/nodes/std-library/user/`), `UserService`
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
commit: f2945d50c
regression: packages/noodl-viewer-react/tests/ovn1212-guests-in-pages.test.ts "STALESESSIONJAM"
---

What a person sees: after keeping their progress (a new password), they can't sign in or out: every press says
the session is invalid. The game stranger worked around it with a Function node that removes the stored session,
then signs in again (REPORT point 4: "This took the most time").

Measured (2026-12-12, from the game round's own drives in the transcript, not reproduced by n9): the page's console
logged `Invalid session token [user/log-in-failed]` six times and `Invalid session token [user/log-out-failed]` four
times, after the guest's password was changed by a cloud function (the backend ends every session of a user whose
password changes).

Fix (not done): a 209 "invalid session token" answer clears the stored session in `UserService` (as `@nodegx/client`'s
request does), so Log In then works and Log Out succeeds locally. A spec: sign in, end the session server-side, press
Log In with good details → signed in.

**Fixed in n10-stranger-top3 (f2945d50c, 2026-12-12).** `ParseAuthAdapter`: a 209 on Log In clears the dead session and
signs in once more without it; a 209 on Log Out clears it and counts as signed out. Reproduced first on the real
wire (both cases red with "Invalid session token"). `RestAuthAdapter` is unchanged.
