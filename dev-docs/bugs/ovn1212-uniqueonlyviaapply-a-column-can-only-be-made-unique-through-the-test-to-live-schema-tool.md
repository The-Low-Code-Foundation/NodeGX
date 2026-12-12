---
id: OVN1212-UNIQUEONLYVIAAPPLY
title: A column can't be declared unique when the backend is made (`provision_backend`, `create_project`); the only way is `apply_backend_schema`, described as copying a backend's setup from test to live, and no skill says a unique index is how "never twice" is kept
status: open
severity: medium
kit: mcp
area: mcp / `provision_backend` collection columns (`packages/noodl-mcp/src/tools/provisionTools.ts`), `apply_backend_schema`; skills `nodegx-first-project`, `nodegx-plain-code-beside` (no mention of unique)
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
---

What a person sees: nothing, when the agent finds it. The club stranger did (its REPORT, point 3): "There's no simple
way to say this column must be unique when making the project or its backend… I used a tool meant for copying a
backend's setup from a test backend to a live one (`apply_backend_schema`) to add the unique index." n1's club
stranger reached the same index the same way. An agent that doesn't find it checks "is it free?" then writes, and
two presses at the same moment both win.

Measured (2026-12-12, overnight-1211 5eb87fbc3): `provisionTools.ts` has no `unique`/`indexes` field; `grep -i unique`
over the seven core skills finds nothing. The club's race held (10 presses → 1 booking, 9 "already booked") only
because of the index it added through `diff_backend_schema` + `apply_backend_schema`.

Fix (not done): a column `unique: true` (or `indexes`) in `provision_backend`'s collections, and one line in both
skills: "never twice (a court at an hour, one vote each) is a unique index, not a check before the write".
