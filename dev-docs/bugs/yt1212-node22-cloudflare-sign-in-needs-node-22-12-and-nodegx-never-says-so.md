---
id: YT1212-NODE22
title: "Cloudflare sign-in and whoami fail on Node 20 with only wrangler's message; NodeGX says Node 20 is enough"
status: fixed
severity: high
kit: backend
area: backend / Cloudflare CLI (`packages/nodegx-backend-npm/bin/nodegx-online.js` :95-102, `package.json` :25-26) and docs-site
found: NodeGX YouTube series ep 2 (hiveclip session, ep2-c1 turn 1); ep 3 was built around it; filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §3
commit: see `git log --grep YT1212-NODE22` (w4-yt1212, 2026-12-12)
regression: packages/nodegx-backend-npm/test/bin.test.js "YT1212-NODE22: on Node 20, sign-in and whoami say Node.js 22.12 is needed and how to get it, and never start wrangler"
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

**Fixed 2026-12-12 (w4-yt1212).** `sign-in cloudflare` and `whoami cloudflare` check the Node.js version before anything is loaded (`bin/wrangler-node.js`): below 22.12, with no wrangler of the person's own (`NODEGX_WRANGLER`, or one installed in the folder), they stop with NodeGX's sentence naming both versions and nvm / nodejs.org, exit 1, and wrangler is never fetched. The deploy's own wrangler steps (`wrangler deploy`, the bucket, `--local`) refuse the same way (`wranglerNodeRefusal` in `wranglerSpawn.ts`, unit-tested in `packages/nodegx-backend/tests/yt1212-node22-wrangler-node-floor.test.ts`; those call sites were not driven on a real Node 20). The docs page, the package README, the bin's help, the kit's notes and the putting-it-online skill now say 22.12. `engines.node` stays `>=20`: `deploy` through Cloudflare's API and `domain` start no wrangler, and whether they run on Node 20 is still unmeasured. `domain email` still prints wrangler's own line on an old Node (`domainCommand.ts` :171).
