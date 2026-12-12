---
id: P137-STK-LOCALDEVVIEWER
title: "`deploy.mjs … --local` refuses the checkout's development viewer, saying the source would be readable by anyone, when a local run publishes nothing"
status: needs-ruling
severity: low
area: "backend / Cloudflare deploy (`packages/nodegx-backend/cloudflare/deployCloudflare.ts`, step 2 \"The site\", the development-engine check it shares with `nodegx deploy`)"
found: P137 STK S1 s1, 2026-12-11 (the workerd run of the marketplace)
evidence: "MEASURED: `node packages/nodegx-backend/cloudflare/deploy.mjs <copy of templates/marketplace> --name p137-stk-local --local --port 8811 --out <scratch> --no-alert` exited 1 at step 2 with: 'This deploy would publish a DEVELOPMENT build of the NodeGX viewer, so nothing was written … uploading the folder puts that source on your host, readable by anyone who opens it'. The same command with `--allow-development-engine` ran, and workerd listened on 127.0.0.1 only."
---

A builder who tries their app on their own machine first (`--local`, workerd on `127.0.0.1`) is stopped by a
warning written for a public upload: it says the viewer's source would be "readable by anyone who opens it". On a
local run nobody but the builder can open it, and nothing leaves the machine. In a checkout the development viewer is
what is there, so every first `--local` run from a checkout meets this refusal.

Where: the development-engine check in step 2 does not read `o.local`.

Reproduce: the command in `evidence`, from a checkout whose `noodl.deploy.js` is the development build.

Proposed fix (small): on `--local`, say the line as a note ("this is the development viewer; a live deploy will
refuse it") and go on, keeping the refusal for live deploys. A ruling, because the refusal on `--local` may be meant
as a rehearsal of the live refusal.

Met again by P137 STK S2 (2026-12-11), on both local Workers of its drive (`--name p137-s2-shop`, `p137-s2-react`):
the same refusal at step 2, and the same way past it (`--allow-development-engine`).
