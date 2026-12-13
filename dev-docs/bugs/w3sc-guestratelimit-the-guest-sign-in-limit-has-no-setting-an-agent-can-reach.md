---
id: W3SC-GUESTRATELIMIT
title: The limit on guest sign-ins has no setting an agent can reach, and a player past it reads "Too many requests"
status: needs-ruling
severity: medium
kit: backend, mcp
area: backend / auth policy (guest sign-up rate limit); mcp / `configure_backend_auth_policy`
found: w3-stranger-cut, 2026-12-12, the word-game stranger (guest saves)
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md
commit: none
regression: packages/create-nodegx/test/create.test.js (W3SC-GUESTRATELIMIT: the skills say the limit; the limit itself is unchanged)
---

What a person sees: after ten fresh guests from one address in an hour (a test run, a classroom behind one router),
the game answers "Too many requests". The stranger wrote a friendlier sentence into the game for that case.

The limit is 10 new guests an hour from one address (`GUEST_POLICY` in
`packages/nodegx-backend/src/server/oauth-routes.ts`, burst 10), deliberate since the 2026-12 audit's item 9. On
this computer every address is 127.0.0.1 and every fresh browser is a new guest (by the stranger's reading, each `drive_page` run
was one). This stranger met the limit four times ("Too many requests. Try again in 333s."), waited about twenty of
its forty-five minutes, and was cut off before it wrote its report. Its game works (17/17 and 11/11 in the grade).

Done without a ruling: both skills that teach guests now say the limit and to keep one browser's session when
testing (`nodegx-first-project`, `nodegx-plain-code-beside`).

Needs a ruling: whether a backend on a loopback address applies the limit, or `configure_backend_auth_policy` names
it. The limit is a guard against a flood of accounts, so loosening it is not a fix to make in passing.
