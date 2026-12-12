---
id: N3-PACKDESCRIPTION
title: Two kit packages show npm an internal task id in their description, and @nodegx/canvas-look ships no licence text
status: open
severity: low
area: packages/nodegx-canvas-look, packages/nodegx-node-spec (package.json description), scripts/own/publishable.js
found: overnight 2026-12-11, n3-kit-packaging, checking every kit tarball
evidence: the packed tarballs' package.json: canvas-look "… Phase 112 (OWN-005) …", node-spec "… Phase 107 (NSP-001); … since phase 112 (OWN-002) …"; canvas-look-0.1.0.tgz holds no LICENSE (published 0.1.0 the same: 6 files)
kit: canvas-look
---

The description is the first line npm and its search show a stranger, and "Phase 112 (OWN-005)" means nothing to one.
`@nodegx/canvas-look` says `"license": "MIT"` and ships no licence text; MIT asks for the notice to travel with the
code, and the rest of the kit has a `LICENSE` beside `package.json` (npm packs it whatever `files` says).
