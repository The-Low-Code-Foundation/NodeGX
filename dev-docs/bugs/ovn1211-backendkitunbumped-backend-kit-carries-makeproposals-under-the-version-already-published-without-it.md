---
id: OVN1211-BACKENDKITUNBUMPED
title: `@nodegx/backend-kit` in the repo carries P139's `makeProposals` (`lib/proposals.mjs`) at version 0.1.0, the version already on npm without it; Studio 0.2.1 pins exactly 0.1.0
status: open
severity: medium
area: release / `dev-docs/tasks/phase-127-the-backend-in-the-open/kit/package.json` (`@nodegx/backend-kit`)
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
---

What a person sees: an agent following P139's kit API (`makeProposals`) on an installed 0.1.0 gets "not a
function"; a publish of the current source as 0.1.0 is refused by npm.

Measured 2026-12-11: `npm pack @nodegx/backend-kit@0.1.0` (registry) has 21 files and no `proposals.mjs`; the source
pack has 22 with it, both "0.1.0". `npm view @nodegx/studio@0.2.1 dependencies` pins `@nodegx/backend-kit: 0.1.0`.
Also seen, for the merge, not a bug: this branch's `@nodegx/mcp` is 0.2.14, `@nodegx/preview` 0.2.9, `@nodegx/backend`
0.1.6, `create-nodegx` 0.2.17, while npm already has 0.2.15 / 0.2.10 / 0.1.7 / 0.2.18 from `cline-dev`.

Fix: bump backend-kit (0.2.0: a new export) in the release cut that ships P139, and move Studio's pin with it.
