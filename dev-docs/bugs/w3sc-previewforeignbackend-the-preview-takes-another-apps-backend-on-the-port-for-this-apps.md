---
id: W3SC-PREVIEWFOREIGNBACKEND
title: `npx @nodegx/preview` said "the app's backend is already running" when another app's backend held its port, so the person's page talked to the wrong app
status: fixed
severity: high
kit: preview
area: preview / the app's own backend (`packages/noodl-preview/src/ownBackend.ts` `look`)
found: w3-stranger-cut, 2026-12-12, starting the recipe-site stranger's app for its grade while another stranger's backend ran
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md (the site brief)
commit: see `git log -- packages/noodl-preview/src/ownBackend.ts` (w3-integration, 2026-12-12)
regression: packages/noodl-preview/tests/own019-own-backend.test.ts "W3SC-PREVIEWFOREIGNBACKEND" (2 tests)
---

What a person sees: they start their app again another day, as its notes say. The preview prints "✓ the app's
backend (backend_a) is already running on http://127.0.0.1:8578 (another process)". Their page loads, but nobody can
sign in and every list is empty: the backend on that port is another app's.

Why: a backend keeps the port it was made on. Once it stops, the port is free, and the next backend made on the
machine can take it (here: a second app's backend, made while the first was stopped; both recorded 8578). `look()`
only asked whether the port answered (`net.connect`), never who answered.

Measured (2026-12-12): the site's `start-blog.command` ran `npx @nodegx/preview recipe-comments` while the script
brief's backend (`backend_mxkl8ov2mllvd`) held 8578. The preview printed "already running" for
`backend_mxkkvmsgkeiwt`; `GET /health` on the port answered `backendId: backend_mxkl8ov2mllvd`.

Fixed: when the port answers, the preview reads `/health`. A NodeGX backend with another id, or a program that is
not a NodeGX backend, is "✗ the app's backend (id) is not running, and its port N is held by another app's backend
("name", id). Stop that one, then run this again." A backend-only start then exits 1. When `/health` says nothing
within 2 s, the port is believed as before.

Not done: `provision_backend` in the MCP server adopts a running backend by its runtime record; whether it can make the
same mistake was not measured. Two backends can still record the same port (the second is made while the first is
stopped); moving a backend to a new port would break plain code that names its address, so that needs a ruling.
