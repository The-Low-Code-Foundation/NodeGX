---
id: COMMUNITY-CFTHUMB
title: "On Cloudflare every marketplace photo shows broken: a Worker can never make a thumbnail, and the marketplace asks for one"
status: fixed
commit: f330aec9f, 12e60ae5c
regression: packages/nodegx-backend/tests/community-cfthumb-images-binding.test.ts
severity: blocker
area: "`packages/nodegx-backend/src/server/files.ts` `serveThumbnail` (BAK-006's 501), `src/storage/transform.ts`, `cloudflare/deployCloudflare.ts:347` (`sharp` external); `templates/marketplace` (`thumb(f, 'sm'|'md'|'lg')` in 21 components)"
found: Community report via Richard, 2026-11-30. The builder who was sent the marketplace template deployed it to Cloudflare. Everything works except images: an upload succeeds, but the link it gives is broken when opened.
measured: "2026-11-30 on the builder's live Worker (`/shop`, `*.workers.dev`): both photos on the page are `<img>` with `naturalWidth 0`, both `…/files/<name>?thumb=sm|md`. Each `?thumb=md` answers 501 application/json, reason `No such module \"bundle/sharp\"`; the same link without `?thumb=` answers 200 image/jpeg (8,386 bytes) and 200 image/png (557,322 bytes). So the R2 bucket holds the files and serves them; only the transform fails."
evidence: "The marketplace shows every photo through `thumb(f, size)`, which appends `?thumb=sm|md|lg` to the File's url (21 components define it). `FileRoutes.serveThumbnail` needs `sharp`; without it the backend answers 501 `{error:'Image transforms are unavailable on this backend.'}` by design (BAK-006). The Cloudflare build marks `sharp` external (`deployCloudflare.ts:347`), and `sharp` is a native addon, which workerd cannot load anyway. So on a Worker every `?thumb=` is a 501 and every `<img>` draws broken. The bare `/files/<name>` (no `?thumb=`) should answer 200 from the R2 bucket."
---

A builder deploys the marketplace template to Cloudflare. Sign-in, records and pages all work. A seller adds a product
with a photo, and the upload succeeds. But wherever the marketplace shows the photo (the seller's form and list, the
shop's cards, the product page, the basket, the seller logos), the image is broken.

**Why.** This is P112-OWN021-NOSHARP and P112-OWN024-DEPLOYNOSHARP again, on a third deploy route. Those two were
fixed by shipping `sharp` beside the backend. That fix cannot apply here: a Worker cannot run a native module. So the
fix has to be a product decision, not a packaging one.

**Not the cause** (checked while tracing):
- File permissions: a public upload has no ACL, so `assertReadable` passes. The marketplace does not send
  `X-NodeGX-File-Private` or `X-NodeGX-File-Readers`.
- The path: `/files` is a backend route family (`routing.ts` asks the backend for its families), so the Worker routes
  it to the Durable Object.
- The bucket: the deploy defaults to `<name>-files` and refuses loudly if R2 cannot be made. One exception: with
  `--no-bucket`, uploads live in the isolate's memory and 404 after an eviction. Ask the builder whether the deploy said
  `files in the bucket …` or `NO bucket`.

**Confirmed on the builder's live app** (see `measured` above): every `?thumb=` is a 501, and every original is a 200
from the bucket. The bucket is not the cause.

**Ruling (Richard, 2026-11-30): real thumbnails on the Worker with the Images binding, straight away.** Serving the
original was turned down: a page full of thumbnails over a slow, pay-per-GB connection (the builder is in Nigeria) is
the cost that matters, not whether the photo shows.

**Fixed (2026-11-30), not released.**
- `src/storage/transform.ts`: `HostImageTransformer`, a resizer the host hands in, plus `TransformRefusedError` (not a
  picture: 400) and `TransformServiceError` (the service said no: 502 with its sentence). A host that hands in none
  keeps BAK-006's posture exactly (sharp, or the 501).
- `cloudflare/imagesTransformer.ts`: the adapter over `env.IMAGES`: the preset's box, `cover`, or `scale-down` for
  `contain` (never enlarged, no padding); always **WebP** (smaller than the JPEG/PNG sharp keeps); `anim: false`; an
  SVG answered as it is (the binding does not resize SVG).
- `src/storage/thumbCache.ts`: thumbnails kept in the app's **bucket** (`thumbs/<hash>/<spec>`, typed) when the host
  handed one in, else on disk as before. On a Worker the disk is the isolate's memory, and the Images allowance counts
  a source + parameters once **per calendar month**, so without this every month re-spends the 5,000 free thumbnails.
  The keys never match `isFileKey`, so the orphan sweep never lists them. A deleted file clears them.
- `files.ts` `serveThumbnail` reads/writes through the cache and renders through `FileSubsystem.renderThumbnail`
  (the host's resizer first). `BackendServiceOptions.imageTransformer`; `worker.ts` passes
  `cloudflareImagesTransformer(env.IMAGES)`; `wranglerConfig` always writes `[images] binding = "IMAGES"`.
- `BucketBinding`: `put` takes `httpMetadata`, `get` returns it, `list` takes `prefix` (all R2's own options).

**Fallback (Richard, 2026-11-30):** when Cloudflare refuses (the Free plan's 5,000 a month spent, Images not switched
on), `?thumb=` answers the original with `X-NodeGX-Thumb: original` and the reason, no ETag, `max-age=86400`, and
nothing kept as the thumbnail, so the thumbnail comes back within a day of the allowance renewing. Billing: one credit per
photo per size the first time anyone asks for it; every later viewer gets the copy in the bucket.

**Measured:**
- `tests/community-cfthumb-images-binding.test.ts` 10/10. The file and Cloudflare suites: 10 suites, 131 passed,
  10 skipped (as before). `tsc` clean.
- The marketplace on workerd (`deploy.mjs --local`, wrangler 4.169, `env.IMAGES` local): a 1200 × 800 JPEG gives
  `sm` 64×64, `md` 256×256 and `lg` 1024×683 WebP, all three kept in R2 under `thumbs/<hash>/`, and a second read
  served from there.
- The packed `@nodegx/backend` 0.1.5 tarball (first pack, before 12e60ae5c), installed outside
  the checkout: all six steps on workerd with npm's production viewer. A 3000 × 2000, 2.86 MB JPEG came out as 288 B
  (`sm`), 3.3 KB (`md`) and 128 KB (`lg`). wrangler's offline Images is lower fidelity than Cloudflare's, so the live
  sizes will differ somewhat.
- Not measured: the live Images service, and the fallback against a real 9422. The first live check is the builder's
  redeploy.

**The API route (12e60ae5c).** `deployApi.ts` (ODT-002: a NodeGX sign-in, no wrangler, Claude Desktop's road) builds the
Worker's bindings itself and left IMAGES out, so a Worker deployed that way would have kept the 501. It now sends
`{ type: 'images', name: 'IMAGES' }`, the entry wrangler 4.169 sends for `[images]`. Graded by
`p135-odt002-deploy-api`; not run against the live API.

**Release (npm 0.2.16, published by Richard with `scripts/own/publish-npm.sh`):**
- `@nodegx/backend` 0.1.5, `d6fa9507e` + `12e60ae5c`, tarball shasum `e60d2ea32bf9c05b5d1ac7c42f7e0b43ea3ed9ab`.
- `@nodegx/mcp` 0.2.13 and `create-nodegx`, `-vibe`, `-cline` 0.2.16 pinning it, `a1918b338`. The mcp tarball (shasum
  `cdcc12d85fb0b4c059b6ff782e176ab800b18710`), installed outside the checkout, ran the marketplace through all six steps
  on workerd from its own `dist/cloudflare/deploy.cjs`, prebuilt Worker and bundler, with npm's `@nodegx/preview` engine:
  the same 288 B / 3.3 KB / 128 KB WebP thumbnails.
- Both carry COMMUNITY-CFBUNDLE64K's fix. Folders made with create-nodegx 0.2.15 or earlier keep mcp 0.2.12.
- Live on npm 2026-11-30, all five `latest`. The registry's shasum for each matches the tarball tested here (read from
  the registry's own document, not `npm view`): backend `e60d2ea3…`, mcp `cdcc12d8…`, create-nodegx `d5969559…`, vibe
  `18da338b…`, cline `22054f34…`. The builder redeploys with `npx @nodegx/backend@latest deploy cloudflare`.
