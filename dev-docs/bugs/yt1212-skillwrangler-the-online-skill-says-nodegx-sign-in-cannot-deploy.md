---
id: YT1212-SKILLWRANGLER
title: "The putting-it-online skill says NodeGX's own sign-in can't deploy, which steers people to wrangler and its Node 22 wall, though the deploy goes through NodeGX's API"
status: fixed
severity: medium
kit: create-nodegx
area: create-nodegx / skill nodegx-putting-it-online (`profiles/core/skills/nodegx-putting-it-online/SKILL.md` :58-59)
found: NodeGX YouTube series ep 2 (hiveclip session, ep2-c1 turn 1), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §15
commit: see `git log --grep YT1212-SKILLWRANGLER` (w4-yt1212, 2026-12-12)
regression: packages/create-nodegx/test/create.test.js "Beta S3: the folder gets the Cloudflare deploy as a skill, the notes name it, and the practice round no longer says data cannot go there"
---

What a person sees: the skill tells Claude that NodeGX's own sign-in isn't enough to deploy, so Claude reaches for
wrangler and hits Node 22.12 (YT1212-NODE22). The deploy's own output then says "5. Up to Cloudflare, through its
API, with your NodeGX sign-in".

Where: `SKILL.md` :58-59 (the same in create-nodegx 0.2.18). `nodegx-backend/cloudflare/deployApi.ts` :150-175 takes
the API route.

Fix (wording): say which steps need wrangler (if any) and which run on NodeGX's sign-in through the API.

**Fixed 2026-12-12 (w4-yt1212).** Re-measured first: the skill's reason was wrong but its direction is right for most people. The deploy does go up through Cloudflare's API whenever this computer holds NodeGX's own sign-in with Workers Admin (`chooseRoute`, `deployApi.ts` :157). But NodeGX's public Cloudflare client is still empty (`signIn.ts` :56, waiting on ODT-005), so `cloudflare_sign_in` cannot make a NEW sign-in in a released version: it answers "not switched on in this version of NodeGX yet". The episode's computer already held one, made with a private client. The bullet now says the deploy takes either sign-in: call `cloudflare_sign_in` with `action: "status"`; signed in means skip step 2 (the API, no wrangler); not signed in, or not switched on, means step 2. That stays true when ODT-005 lands.
