---
id: YT1212-SKILLWRANGLER
title: "The putting-it-online skill says NodeGX's own sign-in can't deploy, which steers people to wrangler and its Node 22 wall, though the deploy goes through NodeGX's API"
status: open
severity: medium
area: create-nodegx / skill nodegx-putting-it-online (`profiles/core/skills/nodegx-putting-it-online/SKILL.md` :58-59)
found: NodeGX YouTube series ep 2 (hiveclip session, ep2-c1 turn 1), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §15
---

What a person sees: the skill tells Claude that NodeGX's own sign-in isn't enough to deploy, so Claude reaches for
wrangler and hits Node 22.12 (YT1212-NODE22). The deploy's own output then says "5. Up to Cloudflare, through its
API, with your NodeGX sign-in".

Where: `SKILL.md` :58-59 (the same in create-nodegx 0.2.18). `nodegx-backend/cloudflare/deployApi.ts` :150-175 takes
the API route.

Fix (wording): say which steps need wrangler (if any) and which run on NodeGX's sign-in through the API.
