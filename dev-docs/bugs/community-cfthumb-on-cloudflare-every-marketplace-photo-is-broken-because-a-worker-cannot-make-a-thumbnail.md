---
id: COMMUNITY-CFTHUMB
title: "On Cloudflare every marketplace photo shows broken: a Worker can never make a thumbnail, and the marketplace asks for one"
status: fixed
commit: f330aec9f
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
- The packed `@nodegx/backend` 0.1.5 tarball (shasum `70475c88e85cb5c011de968bc20fa7a970eae82f`), installed outside
  the checkout: all six steps on workerd with npm's production viewer. A 3000 × 2000, 2.86 MB JPEG came out as 288 B
  (`sm`), 3.3 KB (`md`) and 128 KB (`lg`). wrangler's offline Images is lower fidelity than Cloudflare's, so the live
  sizes will differ somewhat.
- Not measured: the live Images service, and the fallback against a real 9422. The first live check is the builder's
  redeploy.

**Release:** `@nodegx/backend` 0.1.5 (`d6fa9507e`, pushed to `cline-dev`), published by Richard with
`scripts/own/publish-npm.sh`. `@nodegx/mcp` 0.2.12 (Claude's deploy) still carries the old Worker until its next cut.

