---
id: W3SC-PREVIEWNOHOST
title: `npx @nodegx/preview <backend-only project>` listens on this computer only and ignores `--host`, so a page meant for a phone cannot reach the backend without a proxy the agent writes
status: open
severity: medium
kit: preview
area: preview / backend-only start (`packages/noodl-preview/src/ownBackend.ts`, `src/cli.ts`)
found: w3-stranger-cut, 2026-12-12, the refunds stranger (the approval brief: "on her phone")
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md
commit: none
regression: none (not fixed)
---

What a person sees: the treasurer's page works on the computer and not on her phone, unless their AI coder wrote a
page server that passes `/api` on to the backend (`serve-pages.mjs`, 61 lines: this stranger did).

Why: the backend binds 127.0.0.1 and the backend-only start has no `--host`. It also serves no page of the
person's own, which the skill says ("served however they like beside it").

Needs a ruling: `--host` on a backend-only start puts a backend with sign-up open on the local network. The stranger
said so in its own words to the person ("only use it on a network you trust").
