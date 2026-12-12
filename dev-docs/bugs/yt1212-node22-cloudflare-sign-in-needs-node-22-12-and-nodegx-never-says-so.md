---
id: YT1212-NODE22
title: "Cloudflare sign-in and whoami fail on Node 20 with only wrangler's message; NodeGX says Node 20 is enough"
status: open
severity: high
area: backend / Cloudflare CLI (`packages/nodegx-backend-npm/bin/nodegx-online.js` :95-102, `package.json` :25-26) and docs-site
found: NodeGX YouTube series ep 2 (hiveclip session, ep2-c1 turn 1); ep 3 was built around it; filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §3
---

What a person sees: `npx @nodegx/backend whoami cloudflare` (and `sign-in cloudflare`) stops with wrangler's
"Wrangler requires at least Node.js v22.12.0. You are using v20.11.1." Nothing from NodeGX explains it. In the episode,
Claude found nvm's Node 22 by itself, and every later conversation had to find it again. That's why episode 3 ended
with a `CLAUDE.md` rule and a hook.

Where:
- `nodegx-online.js` :95-102 runs wrangler with no version check.
- `@nodegx/backend` (`package.json` :25-26, and the released 0.1.7) declares `"node": ">=20"`.
- The kit's `CLAUDE.md` (`create-nodegx.js` :120-122) and the putting-it-online skill don't mention it.
- `docs-site/docs/deploy/cloudflare.md` :13 says "You need Node.js 20 or newer", which is wrong for these commands.

Not measured: whether `deploy` alone fails on Node 20. In the episode it went through NodeGX's API, not wrangler.

Fix (small): check `process.versions.node` before starting wrangler and say plainly what's needed and how to run it
(for example `npx -p node@22 …` or nvm). Correct the docs page, and the engines field if it applies.
