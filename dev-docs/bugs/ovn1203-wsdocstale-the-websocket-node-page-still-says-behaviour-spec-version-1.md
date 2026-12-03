---
id: OVN1203-WSDOCSTALE
title: The WebSocket node's docs page still says "Behaviour spec version 1" and shows the old state, so `docs:nodes:check` is red on a clean checkout
status: fixed
commit: 7bf9accdb
regression: scripts/generate-node-docs.js
severity: low
area: docs-site / node pages (`docs-site/docs/nodes/data/net-noodl-web-socket.md`)
found: 2026-12-03, overnight, fixing NPMAUDIT-COUNTERLOOPS — regenerating the node pages after the catalog examples moved
evidence: `node scripts/generate-node-docs.js --check` on HEAD 1c1f29742 with no local edits under docs-site: "stale: data/net-noodl-web-socket.md"; regenerated, the page moves from spec version 1 to 2 and its spec block gains `"autoConnectTurnedOn": false` (63 lines)
---

7686679eb (P107-C158, Auto Connect) moved the WebSocket node's behaviour spec to version 2 and did not regenerate the
node pages, so the published page still says version 1 and prints the old spec. `npm run docs:nodes:check` reports it
stale on every checkout since.

Fix: `node scripts/generate-node-docs.js`, commit only `docs-site/docs/nodes/data/net-noodl-web-socket.md`. A few
minutes. Left alone by NPMAUDIT-COUNTERLOOPS, whose regeneration touched only the pages its examples appear on.
