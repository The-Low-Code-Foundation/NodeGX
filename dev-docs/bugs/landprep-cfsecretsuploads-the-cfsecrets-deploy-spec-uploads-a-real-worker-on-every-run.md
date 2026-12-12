---
id: LANDPREP-CFSECRETSUPLOADS
title: "Since BOS-003 the cfsecrets deploy spec runs `wrangler deploy` for real: every run of the backend suite puts a Worker named `cfsecrets-app` on this computer's Cloudflare account"
status: fixed
commit: b0cfa22b4
regression: packages/nodegx-backend/tests/community-cfsecrets-deploy-guide.test.ts
severity: high
kit: backend
area: "`packages/nodegx-backend/tests/community-cfsecrets-deploy-guide.test.ts` (\"at step 1: the step line links its section, and so does the refusal\"); `cloudflare/deployCloudflare.ts` `projectParts` (P138 BOS-003, 9dab7aba8)"
found: 2026-12-12, landing prep (w3-landing-prep), reading why `community-cfsecrets` was red on backend-first
evidence: "The arm returned 0 where it expects 1, after 28 s. wrangler's own log of that run (`~/Library/Preferences/.wrangler/logs/wrangler-2026-12-12_12-53-13_483.log`): `Uploaded cfsecrets-app (16.57 sec)`, `Deployed cfsecrets-app triggers`, an R2 bucket `cfsecrets-app-files`, a workers.dev address. 16 wrangler logs name `cfsecrets-app`; 7 of them, dated 2026-12-10 to 12-12, end in `Uploaded`"
---

What happened: the spec made a project with no cloud function and an absent bundler, called `deploy([project])` with
no `--dry-run`, and expected step 1 to refuse ("cloud-function bundler is not here"). BOS-003 (9dab7aba8, 2026-12-11)
made the deploy skip step 1 and step 2 for a project with no cloud function and no page. So the deploy went on to
step 5. The spec points `NODEGX_CLOUDFLARE_HOME` at a temp folder, so there was no NodeGX sign-in, and the deploy took
its other route: `wrangler deploy`, on wrangler's own sign-in, which the temp folder doesn't hide.

Each run made a new admin credential (the temp folder is new each time) and replaced the Worker. The red was read
as "already red at backend-first" by n5, n8, n11 and the morning landing; nobody read the 28 seconds.

**Fixed in b0cfa22b4.** The spec's project has one cloud function, so step 1 runs and refuses as before. Every
`deploy(...)` call in the file carries `--dry-run`, and an arm fails if one doesn't. 13/13, and wrangler wrote no log.

**Left for Richard:**
- The Worker `cfsecrets-app` and the bucket `cfsecrets-app-files` are still on the account. Nobody holds its last
  admin credential (the temp folder is gone). Delete both in Cloudflare's dashboard.
- Not done, a ruling: should `deploy` itself refuse to upload under a test runner (`JEST_WORKER_ID` set) unless a
  spec says it means to? Today nothing stops the next spec from doing this.
