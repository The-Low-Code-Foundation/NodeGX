---
id: COMMUNITY-CFBUNDLE64K
title: "On a Mac the Cloudflare deploy stops at step 1 for an app whose cloud functions are over 64 KB: the bundler exits before its answer is written"
status: fixed
commit: 6c6960c1e
severity: blocker
area: "`packages/noodl-mcp/src/cloud/bundleEntry.js` (built into `dist/cloud-bundle.cjs`, shipped in `@nodegx/mcp` and `@nodegx/backend`); read by `nodegx-backend/cloudflare/deployCloudflare.ts` `cloudFunctions` and noodl-mcp's `deploy_cloud_functions`"
found: 2026-11-30, while running the marketplace locally on workerd for COMMUNITY-CFTHUMB (`deploy.mjs <copy of templates/marketplace> --local`) on macOS
regression: packages/noodl-mcp/tests/isl042ChildStdout.test.ts "COMMUNITY-CFBUNDLE64K: the cloud bundler answers the whole JSON when it is longer than a pipe holds"
evidence: "Step 1 (Cloud functions) died with `SyntaxError: Unterminated string in JSON at position 65510` in `cloudFunctions` (`JSON.parse(run.stdout)`). The bundler ended `main().then(() => process.exit(0))` after `process.stdout.write(json)`. On macOS a write to a pipe completes asynchronously, so the exit cut the answer at the pipe's 64 KB. The marketplace's answer is 157,853 characters."
---

A builder on a Mac deploys the marketplace to Cloudflare (`npx @nodegx/backend deploy cloudflare`, or Claude's
deploy). Step 1 fails with a JSON syntax error and nothing goes up. An app whose cloud functions come to less than
64 KB deploys fine, which is why the HST fixtures never showed it. On Linux and Windows a write to a pipe is
synchronous, so the builder who got the marketplace up (COMMUNITY-CFTHUMB) never hit it.

**Fix.** `main()` returns the JSON, and the process exits in the write's callback, once it has drained.
The kit extractor (`src/kitExtract/entry.js`) writes the same way but lets the process end on its own, so it was
never cut.

**Measured.** Red → green on macOS: the new spec, against the old exit, fails (the answer does not parse); with the fix
it passes, and its known-firing arm shows the answer is over 64 KB. The marketplace then deployed locally on workerd
through all six steps.

Released in npm 0.2.16: `@nodegx/backend` 0.1.5 (`d6fa9507e`) and `@nodegx/mcp` 0.2.13 (`a1918b338`). Each packed
tarball deployed the marketplace locally from an install outside the checkout. Both are live on npm (2026-11-30),
`latest`, with registry shasums matching the tested tarballs (backend `e60d2ea3…`, mcp `cdcc12d8…`).
