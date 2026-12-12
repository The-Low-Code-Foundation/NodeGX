---
id: W3SC-NOLOCALMAILBOX
title: An app that signs in with an email link cannot be tried on this computer: the backend has no test mailbox, so the agent wrote its own SMTP catcher
status: open
severity: medium
kit: backend, mcp
area: backend / email (`packages/nodegx-backend/src/email`)
found: w3-stranger-cut, 2026-12-12, the recipe-site stranger (BOS-005 brief 1)
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md
commit: none
regression: none (not fixed)
---

What a person sees: "sign in with an email link", and no email, until their AI coder has written a small mail
server (`tools/blog-and-mailbox.mjs`, 119 lines) and pointed the backend at it.

Why: with no email set up, a magic-link request is accepted and the link goes nowhere a person can read. The skill
teaches `requestMagicLink` as the sign-in for the site shape.

Needs a ruling: where a local backend should put an email nobody can receive (a `Sent` list in `/_admin`, a file
beside the data, the terminal). On a Worker the same request answers "accepted" with no email set up; the round did
not check whether anything is delivered or logged there.
