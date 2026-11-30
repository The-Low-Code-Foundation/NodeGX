---
id: COMMUNITY-CFFIRST404
title: "A first Cloudflare deploy can stop at step 6: the new Worker's address still answers Cloudflare's own 404 page"
status: fixed
commit: 4ac1e805f
severity: medium
area: "`packages/nodegx-backend/cloudflare/deployCloudflare.ts` `adminCaller` (every step-6 call to the new backend's admin API)"
found: 2026-11-30, `npx @nodegx/backend@0.1.5 deploy cloudflare . --name nodegx-cfthumb-test` (a first deploy, through the API route) on Richard's account
regression: packages/nodegx-backend/tests/community-cffirst404-admin-caller.test.ts
measured: "First deploy: steps 1–5 went through, step 6 made the roles (so some calls reached the Worker), then stopped with `The cloud functions were not pushed: 404 <!DOCTYPE html> <!--[if lt IE 7]> <html class=\"no-js ie6 oldie\" …` (Cloudflare's own error page; the Worker answers every route in JSON, a missing one included: `GET /admin/workflows/<name>` → 404 application/json). Minutes later, a redeploy of the same project to the same Worker pushed all 21 cloud functions."
---

A builder puts an app on Cloudflare for the first time. Everything goes up, then the deploy stops on the last step
with a page of HTML in the terminal, and the app's cloud functions are missing. It looks like a broken deploy. Running
the same command again works.

**Why.** A new `workers.dev` address takes a short while to reach every part of Cloudflare's edge. Step 6 starts
calling the new backend straight away. A call that lands where the Worker isn't known yet gets Cloudflare's HTML 404.

**Fix.** The admin caller tells Cloudflare's page from the backend's answer: the backend always answers JSON. On a
404 that is not JSON, it waits 5 s and asks again, up to 12 times (about a minute), then hands on what it got, so a
deploy that really cannot reach its Worker still says so. A JSON 404 is handed on at once. Asking again is safe for any method: Cloudflare's
page means the call never reached the Worker, so nothing was done.

**Measured.** The specs grade the three cases against a fake fetch. The live race itself was not reproduced on
purpose (it needs a brand-new Worker each time). The redeploy that went through is the evidence that the Worker,
once Cloudflare knows it, accepts the same PUT.

**Live after the release.** `npx @nodegx/backend@latest deploy cloudflare .` (0.1.6 from npm) made a brand-new Worker
(`the-marketplace`, on Richard's account) and went through step 6 whole: roles made, all 21 cloud functions deployed.
Whether the retry was needed that time is not known: the caller waits without printing, and a new address does not
always lag. One clean first deploy, not a measured race.

**Release (npm 0.2.17, published by Richard 2026-11-30, live: the registry's full documents carry every shasum below and `latest` points at each):** `@nodegx/backend` 0.1.6 (tarball
shasum `f2a2594628fa46c4411de3bf87358d8a290e0718`), `@nodegx/mcp` 0.2.14 (`f77496bf0a6f9b3170513974c271be4775198ffd`),
`create-nodegx` 0.2.17 (`5b4cb8e020a888a16fb4915c4efa3f69f2889894`), `-vibe` (`cefc2a043a825d7464a0462d121ee2349d9b088c`),
`-cline` (`25ed4d79e9da5329115225e29c077e2a877f3726`). Both packed builds hold the quality, the cache tag and the
retry. The packed backend 0.1.6, installed outside the checkout, deployed the test Worker live; a second photo
(1024×640 JPEG, 216,556 B) then gave sm 3,530 B, md 20,084 B, lg 141,958 B, all `VP8` (lossy), ETags `webp-q80-…`.
