---
id: CI1203-MCPCFEXTERNAL
title: "own023ColdServer says nothing but ws may stay external in a build; build-cloudflare-copy.mjs leaves esbuild external (on purpose, since 3d23e01f1)"
status: fixed
severity: low
area: test — packages/noodl-mcp/tests/own023ColdServer.test.ts:33; packages/noodl-mcp/build-cloudflare-copy.mjs:59
found: overnight mcp attribution, 2026-12-03
evidence: "`nice -n 19 npx jest --runInBand --json` in packages/noodl-mcp at 2592d8cce, 2026-12-03 07:35 (21 failed / 5138 passed in 14 files); the same file red at 82267fd2f~1 in a scratch worktree (not tonight's)"
kit: mcp
commit: bac646c28
regression: packages/noodl-mcp/tests/own023ColdServer.test.ts
---

3d23e01f1 (2026-11-07, P135 ODT-003) packs the deploy as deploy.cjs with `external: ['esbuild']`, and its header says why:
only a checkout's deploy reaches esbuild, never an install's. The cold-server gate lists every `external:` in every
build*.mjs and allows only the harness's ws trio, so it has been red since. Fix: allow that one entry with its reason
(and, if wanted, a check that an installed deploy never requires esbuild), not remove the external.

Fixed 2026-12-03 at bac646c28: test stale. The gate allows `build-cloudflare-copy.mjs: esbuild` with its reason, and a new arm holds the deploy to it: deployCloudflare.ts has one `require('esbuild')`, bundleWorker's default argument, and buildWorker returns 'prebuilt' before it calls bundleWorker. 3/3 alone.
