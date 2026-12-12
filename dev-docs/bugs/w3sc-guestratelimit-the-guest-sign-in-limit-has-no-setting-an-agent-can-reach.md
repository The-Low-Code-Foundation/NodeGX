---
id: W3SC-GUESTRATELIMIT
title: The limit on guest sign-ins has no setting an agent can reach, and a player past it reads "Too many requests"
status: open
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

Open: name the limit in `configure_backend_auth_policy`, or say in the skill what it is and that it refills.
Read from the stranger's transcript; the limit's numbers were not measured in this round.
