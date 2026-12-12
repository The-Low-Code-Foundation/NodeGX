---
id: OVN1211-CLIENTUNPUBLISHED
title: The plain-code skill and the folder note send every backend-only build to `@nodegx/client`, and `npm install @nodegx/client` is a 404 on the registry today
status: open
severity: high
kit: client
area: release / `@nodegx/client` 0.1.0 (`packages/nodegx-client`), create-nodegx skills
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
---

What a person sees: if create-nodegx ships the P138 skill before the client is published, the agent's first
install fails, and it writes the fetch wrapper the skill forbids.

Measured 2026-12-11 22:05Z: `npm view @nodegx/client version` → E404. This round served the worktree's pack from a
local registry (`harness/kit-registry.mjs`), so the strangers met the client as it will be once published; it worked
(club: `npm install @nodegx/client`, tool call #19).

Fix: publish `@nodegx/client` in the same release cut as the create-nodegx that carries `nodegx-plain-code-beside`,
and make the cut's gate check that every package a seeded skill names resolves on the registry (`npm view <name>`).
