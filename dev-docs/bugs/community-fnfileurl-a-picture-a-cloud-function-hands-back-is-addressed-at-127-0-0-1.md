---
id: COMMUNITY-FNFILEURL
title: "A picture a cloud function hands back to the browser is addressed at `http://127.0.0.1:<port>`, so it draws on the laptop that built the app and is broken on every host"
status: fixed
severity: blocker
kit: core
area: "`packages/nodegx-backend/src/server/HttpServer.ts` (the dispatcher's `withFileOrigin(requestOrigin(req))`), `src/workflow/FunctionRuns.ts`, `src/storage/fileAddress.ts`; the loopback endpoint in `src/service.ts` (`_noodl_cloudservices.endpoint`)"
found: Community report via Richard, 2026-12-20. A builder added an advert slider to the marketplace, deployed it to Cloudflare with `@nodegx/backend` 0.1.7, and the adverts' pictures did not show. Product photos on the same page did.
measured: "2026-12-22, `npx @nodegx/backend@0.1.7 deploy cloudflare <the builder's project> --local --port 8792` (workerd): a picture uploaded at `http://127.0.0.1:8792`, an `Advert` row holding it, then `POST /functions/shownAdverts` answers `picture.url: http://127.0.0.1:8081/files/<name>`, and opening that url is ECONNREFUSED. The same three steps from this checkout with the fix (`cloudflare/deploy.mjs … --local --port 8791`): `picture.url: http://127.0.0.1:8791/files/<name>`, and `?thumb=lg` on it answers 200 image/webp."
regression: packages/nodegx-backend/tests/community-fnfileurl-function-file-address.test.ts "called on the hosted address, the function hands back the picture at the hosted address"
commit: see `git log --grep COMMUNITY-FNFILEURL` (cline-dev, 2026-12-22)
---

A builder keeps a collection for the admin only (adverts, some shown and some hidden), and reads it for everyone
through a public cloud function that hands back just the shown ones with their pictures. In the editor's preview the
pictures show. Deployed, every one is a broken image. Pictures the page reads straight from a collection are fine.

**Why.** P112-OWN023-FILEURLHOST made the backend fill a File's url in when it is read, from the address the request
came in on. A cloud function reads records by calling this same backend over `http://127.0.0.1:<port>`
(`_noodl_cloudservices`), so the request that reads the record is the loopback one, and the File is addressed at
`127.0.0.1:<port>`. The function then hands that to the browser. On the laptop that built the app, the browser
reaches the backend at exactly that address, so nobody sees it. On a VM or a Worker nothing the browser can reach
answers there. Before FILEURLHOST the stored url was read back as it was, so this is that fix's own regression for
anything read inside a function.

**Not the cause** (checked while tracing):
- Thumbnails (COMMUNITY-CFTHUMB): the advert asks for `?thumb=lg` exactly as a product photo asks for `?thumb=md`,
  and with the right address it answers 200 image/webp on workerd.
- File permissions: the picture is read by url; nothing was refused. The url named a machine that is not there.
- The builder's app: its function hands back the url the backend gave it.

**Fix.** A function run remembers the address the call that started it came in on (`FunctionRun.fileOrigin`, read
from `currentFileOrigin()` when the run starts). The dispatcher answers a request that carries a live run's id
(`X-NodeGX-Run`, the header HLT-023 already sends on every loopback request) at that address instead of at the
loopback one. The run id is 128 random bits and lives only as long as the run; naming one changes nothing but the
address a File is answered at.

**Measured.**
- The new spec, red before the fix: called with `Host: shop.example.com` and `X-Forwarded-Proto: https`, the function
  answered `http://127.0.0.1:<port>/files/<name>`. Green after. Beside it, two arms that passed before and after:
  the same function called at the laptop's own address answers that address, and a File that lives on another host
  is left alone. A made-up run id on an outside request changes nothing.
- With `p112-own023-file-url-host` and `hlt023-function-run-budget`: 3 suites, 20 passed (Node 22.22, `--runInBand`).
- workerd, before and after: the `measured` line above.

**Not measured, not done.**
- A live Worker. The first live check is the builder's redeploy on the release that carries this.
- A function started by a trigger or a schedule has no caller's address. Its loopback reads are still addressed at
  `127.0.0.1:<port>`, as before. `fileAddress.ts` says a File should keep what was stored outside a request; that is
  not what a run with no caller gets, and it is not graded. A picture link such a function puts in an email would be
  wrong on a host.
- Nothing is released: 0.1.7 on npm has the defect.

**Found on the way.** `node_modules/@nodegx/where-contract` was not linked in the primary checkout, so
`cloudflare/deploy.mjs` from the checkout stopped in esbuild (`Could not resolve "@nodegx/where-contract"`). The link
was added by hand (what `npm install` makes). A fresh `npm install` at the root would have made it.
