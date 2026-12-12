---
id: OVN1212-LOGINPOSITIONAL
title: `Noodl.Users.logIn(email, password)` (two arguments, the common shape) is refused as "Invalid username/password" instead of saying `logIn` takes `{ username, password }`
status: open
severity: low
kit: preview
area: runtime / `Noodl.Users.logIn(options)` (`packages/noodl-viewer-react/src/api/users.ts`:44)
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
---

What a person sees: nothing; the agent loses time. The game stranger (REPORT point 4): "the browser call
`Noodl.Users.logIn(email, password)` fails as 'Invalid username/password' unless it's written as `logIn({ username,
password })`."

Measured (2026-12-12): `logIn(options: LogInOptions)` reads `options.username` and `options.password`, so a string
first argument sends neither. Fix (not done): refuse a non-object first argument in words ("logIn takes
{ username, password }").
