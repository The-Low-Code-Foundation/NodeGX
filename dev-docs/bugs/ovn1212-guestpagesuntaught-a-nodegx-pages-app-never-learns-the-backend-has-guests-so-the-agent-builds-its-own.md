---
id: OVN1212-GUESTPAGESUNTAUGHT
title: A NodeGX app with pages can't find the backend's guests: `/auth/guest` and `/auth/guest/upgrade` are taught only in `nodegx-plain-code-beside` and `@nodegx/client`; no node, no `Noodl.Users` call, no MCP description and no other skill names them, so the agent builds a guest of its own
status: fixed
severity: high
kit: create-nodegx
area: create-nodegx / skills `nodegx-making-a-game`, `nodegx-first-project`; runtime `Noodl.Users` (`packages/noodl-viewer-react/src/api/users.ts`: logIn, signUp, become, on, off) and the user nodes; mcp backend guidance
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
commit: ce4f43d17
regression: packages/noodl-viewer-react/tests/ovn1212-guests-in-pages.test.ts "OVN1212-GUESTPAGESUNTAUGHT"
---

What a person sees: a game that works, built on a guest the agent made up. The game stranger (REPORT point 2): "No
guest sign-in is built in. NodeGX has sign-up, log-in, magic link and Google/GitHub sign-in, but no 'play now, account
later' option. I built it myself. A guest is an ordinary account with a random name and password, kept in the
browser's storage." Keeping the account is a cloud function using Update User to set the email and password, and
because a password change ends every session (point 4, OVN1212-STALESESSIONJAM), that cost it most of its 24 minutes.
Its guests are not rate-limited (audit item 9's 10 an hour per address doesn't apply to `/users`), and they hold a
password in the browser's storage.

Measured (2026-12-12, the game round from packs of overnight-1211 5eb87fbc3, with audit item 9 merged): the
transcript has 247 mentions of "guest" and none of `auth/guest`, `signInAsGuest` or `keepGuest`. It called
`list_examples({query:"guest"})` (nothing) and read `nodegx-making-a-game` and `nodegx-first-project`, and neither
mentions guests. `grep -i guest` over the lab's skills: only `nodegx-plain-code-beside` lines 93–96. The runtime's
users API offers `logIn`, `signUp`, `become`, `on`, `off`.

Fix (not done): the smallest is a pages recipe in `nodegx-making-a-game`, a Function node that POSTs `/auth/guest`
and calls `Noodl.Users.become(sessionToken)`, and `/auth/guest/upgrade` the same way. It must be driven in a page
before it is taught. Better: `Noodl.Users.signInAsGuest()` / `keepGuest()` beside `logIn`, and a mention in the
backend group's guidance.

**Fixed in n10-stranger-top3 (ce4f43d17, 2026-12-12), the better fix the row names.** `Noodl.Users.signInAsGuest()` and
`Noodl.Users.keepGuest({ email, password })` sit beside `logIn`. The spec drives them on the real wire against the
built backend. `nodegx-first-project` teaches them (*Play first, sign up later*), `nodegx-making-a-game` names them,
and the code editor offers them. Not done: no User node for it (a Function calls it), and no drive in a real page; a
stranger round should try it. Not covered: the backend group's MCP guidance (the token-budget gate).
