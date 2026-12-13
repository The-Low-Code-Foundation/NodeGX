---
id: P139-PIL-DEVOPENSYSTEM
title: With dev-open on (every new local backend), `/classes/_Role`, `/classes/_ApiKey`, `/classes/_Proposal` and the other `_` collections answer 200 with their rows to anyone, though `effectiveRule` says a system collection is "nobody" regardless of config
status: open
severity: low
area: nodegx-backend (`src/security/model.ts` `isSystemCollection` / `effectiveRule`; the dev-open short-circuit in `src/server/HttpServer.ts` `checkAccess`)
found: P139 s1, 2026-12-11, grading that a `_Proposal` row (which holds a run's continuation) cannot be read through the data routes
evidence: MEASURED. `tests/p139-pil-propose-and-decide.test.ts` probe on a fresh backend (no security.json, so the defaults with `devOpen: true`): `GET /classes/_Proposal` with no credential → 200 and the row (title, proposed values, the snapshot); `GET /api/_Proposal` with a non-admin session → 200; `GET /classes/_Role` with a non-admin session → 200 and the roles; `GET /classes/_ApiKey` with no credential → 200 (empty: no keys in that backend). With `devOpen: false` the same reads are refused (the P139 test grades that).
owner: none
---

What a person sees: nothing, on a deployed backend: a deploy refuses to start with dev-open on (`SECURITY DEFAULTS APPLIED`
notice). On a local backend, anyone who can reach the port reads the backend's own tables, including API key hashes and
a waiting proposal's saved run (its payload and earlier steps' outputs).

Why: `effectiveRule` returns `nobody` for a `_` collection "regardless of config", but dev-open relaxes the data routes
before that rule is consulted, so the system-collection posture never applies while dev-open is on.

Fix (not done here; P139 did not touch the dispatcher): keep `isSystemCollection` ahead of dev-open in `checkAccess`, so
dev-open relaxes the app's own collections only. Check that no local tool reads a `_` collection through `/classes`
under dev-open first (the editor's Data Browser hides them; the admin credential is unaffected either way).
