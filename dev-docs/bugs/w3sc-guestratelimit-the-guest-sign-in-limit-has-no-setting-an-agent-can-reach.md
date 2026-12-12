---
id: W3SC-GUESTRATELIMIT
title: The limit on guest sign-ins has no setting an agent can reach, and a player past it reads "Too many requests"
status: needs-ruling
severity: low
kit: backend, mcp
area: backend / auth policy (guest sign-up rate limit); mcp / `configure_backend_auth_policy`
found: w3-stranger-cut, 2026-12-12, the word-game stranger (guest saves)
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md
commit: none
regression: none (not fixed)
---

What a person sees: after a handful of fresh guests from one computer (a test run, a classroom), the game answers
"Too many requests". The stranger waited five and a half minutes for the limit to refill before its own check, and
wrote a friendlier sentence into the game.

Read in the source while the stranger was still waiting: the limit is 10 new guests an hour from one address (`GUEST_POLICY` in
`packages/nodegx-backend/src/server/oauth-routes.ts`, burst 10), deliberate since the 2026-12 audit's item 9. On
this computer every address is 127.0.0.1 and every fresh browser profile is a new guest, so an agent that tests its
own game three or four times is refused ("Too many requests. Try again in 333s."). This stranger waited twice, about
eleven minutes of a forty-five minute session.

Needs a ruling: whether a backend on a loopback address applies the limit, or `configure_backend_auth_policy` names
it. Until then the skill could say what the limit is and that a returning guest (the same stored session) costs
nothing.
