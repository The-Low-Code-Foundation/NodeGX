---
id: OVN1211-BACKENDONLYSTART
title: A project made with `backendOnly` has no "open it again" command: the folder note says `npx @nodegx/preview <folder> --open`, and on a project with no pages the preview prints "✗ No renderable root node found" and serves an error page (it does start the backend)
status: fixed
severity: high
kit: preview
area: preview (`@nodegx/preview` on `metadata.backendOnly`); create-nodegx `AGENT_NOTE` ("To see an app"); the plain-code skill
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
commit: cdc6f9cc5
regression: packages/noodl-preview/tests/ovn1211-backend-only-start.test.ts "OVN1211-BACKENDONLYSTART"
---

What a person sees: the next day, nothing runs. The backend lives inside the agent's MCP server process, so it
stops when the session ends (club REPORT item 8), and the one command the kit names for "see my app" says the app is
broken.

Measured (my run of the club stranger's `start.sh`, 2026-12-11 23:22):
```
noodl-preview — …/court-bookings (v2), 163 node types
  ✓ started the app's backend (backend_mxjjg4e9d8omz) on http://127.0.0.1:8578
  ✗ No renderable root node found. The project has no "rootNodeId" and no component with a node that can be an export root (a Group, Page Router, …).
  → http://127.0.0.1:8590
```
The stranger had to write its own `start.sh` that runs the preview only as a backend launcher, beside `npx serve` for
its page. That is one human step the kit should have made unnecessary, and a terminal step for a non-coder.

Fix (small): the preview reads `metadata.backendOnly`: no render, no ✗, prints the backend's address, `/_admin` and
"your own page talks to it at this address"; `--open` opens `/_admin` (or nothing). The note and the plain-code skill
name it as the start command for a backend-only project. Optional: serve a folder of the person's own files beside it
(`--site <dir>`), so the club's two commands are one.

**Fixed in n5-stranger-fixes (cdc6f9cc5, 2026-12-11).** `npx @nodegx/preview <folder>` on a project with `metadata.backendOnly` starts the backend, prints its address and `/_admin`, renders nothing and prints no ✗; `--open` opens the back office. With no backend bound yet it says to call provision_backend and exits 1. The folder note and the plain-code skill name it as the start command. Not done: serving the person's own page beside it (`--site`).
