---
id: P138-NGINXFAMILIES
title: On `backend-first` the self-host `nginx.conf` forwards no `/.well-known`, `/connector` or `/proposals`, three route families the merged second-wave streams added, so `deploy-assets.test.ts` is red
status: fixed
commit: afda8533e
regression: packages/nodegx-backend/tests/deploy-assets.test.ts
severity: medium
area: backend / self-host deploy (`packages/nodegx-backend/deploy/nginx.conf`)
found: P138 BOS-001 session 3 (`w2-client-realtime`, off `backend-first` b5241e958), 2026-12-11, running the backend suites that touch realtime and the facade
evidence: `tests/deploy-assets.test.ts` "forwards every top-level route family the service actually serves": `missing: [".well-known", "connector", "proposals"]` (1 failed, 456 passed across 38 suites). The families come from the MCP sign-in stream (s4: `.well-known`, `connector`) and the proposals inbox (s1: `proposals`); neither touched `nginx.conf`.
---

What a person sees: an app self-hosted behind the shipped nginx answers 404 for MCP sign-in (`/.well-known/…`,
`/connector/…`) and for the approvals inbox (`/proposals`), while the same backend run directly or on Cloudflare
answers them.

Fix (not done here, not this stream's file): add the three families to `nginx.conf`'s forwarded locations, or mark a
family not exposed in the conf as `/metrics` is, then the test is green again.

**Fixed in afda8533e (2026-12-12, landing prep).** By then the missing list had five names: wave 2 (P137 STK S2) added
`analytics` and `analytics.js`. All five are in the alternation, and in SELF-HOSTING.md's reserved names. `.well-known`
and `analytics.js` are written `\.` in the conf, and the spec reads that back as a dot. 22/22.
