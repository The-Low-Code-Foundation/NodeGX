---
id: COMMUNITY-CFTHUMBLOSSLESS
title: "On Cloudflare a thumbnail is lossless WebP, bigger than the photo it shrinks, and kept that way for good"
status: fixed
commit: 4ac1e805f
severity: high
area: "`packages/nodegx-backend/cloudflare/imagesTransformer.ts` (`.output()` without `quality`); `src/storage/transform.ts` `HostImageTransformer.cacheTag`; `src/storage/FileSubsystem.ts` `thumbKey`; `src/server/files.ts` `serveThumbnail` (cache key and ETag)"
found: 2026-11-30, the first live run of COMMUNITY-CFTHUMB's fix (`@nodegx/backend` 0.1.5) on Richard's Cloudflare account, the Worker `nodegx-cfthumb-test`
regression: packages/nodegx-backend/tests/community-cfthumb-images-binding.test.ts "asks the binding for the preset box as lossy WebP (quality sent)…" and "never serves a thumbnail kept under the old untagged key…"
measured: "A 1920×1080 JPEG of 340,003 bytes, uploaded to the live Worker. 0.1.5: sm 64×64 7,334 B, md 256×256 72,770 B, lg 1024×576 491,964 B, every one `VP8X` + `VP8L` (lossless) + `XMP`. With `quality: 80` sent, from the checkout on the same Worker: sm 2,340 B, md 10,526 B, lg 35,788 B, every one `VP8` (lossy). Dimensions right in both."
---

COMMUNITY-CFTHUMB's fix makes thumbnails with Cloudflare's Images binding. Offline, `wrangler dev` answered small
lossy WebP, so the local runs looked right. On a real Worker, the binding asked for `image/webp` with no `quality`
answers **lossless** WebP. Cloudflare's docs say WebP defaults to quality 85; the live binding does not. The page of
thumbnails then weighs more than the photos: the 1024 px one was 492 KB for a 340 KB photo. That is the opposite of
why the fix was made (a page of thumbnails on a slow, pay-per-GB connection).

Worse, 0.1.5 keeps every thumbnail in the app's bucket for good, under a key that names only the size. A builder who
deployed 0.1.5 would keep the lossless ones even after upgrading.

**Fix.**
- The adapter always sends `quality: 80` (`THUMB_QUALITY`).
- A host resizer names its encoding (`cacheTag`, here `webp-q80`). The route puts it in front of the cache key and
  the ETag, so a thumbnail made the old way is never read again, and a browser's cached copy is not revalidated as
  the same.
- The old untagged entries stay in the bucket until their file is deleted (`clear` lists by the file's hash, so
  they go with it).

**Measured live** (the table above): the same three sizes are 2.3 KB, 10.5 KB and 35.8 KB, from 7.3 KB, 72.8 KB and
492 KB. Each was served with its `webp-q80-…` ETag. A second `lg` came back in 223 ms against 481 ms for the first,
which suggests a bucket hit. Not measured: the bucket listing itself on the live Worker, which the specs grade on the
fake bucket.

No builder had 0.1.5 thumbnails yet. The one who reported COMMUNITY-CFTHUMB had not redeployed.

**Release (npm 0.2.17, published by Richard 2026-11-30, live: the registry's full documents carry every shasum below and `latest` points at each):** `@nodegx/backend` 0.1.6 (tarball
shasum `f2a2594628fa46c4411de3bf87358d8a290e0718`), `@nodegx/mcp` 0.2.14 (`f77496bf0a6f9b3170513974c271be4775198ffd`),
`create-nodegx` 0.2.17 (`5b4cb8e020a888a16fb4915c4efa3f69f2889894`), `-vibe` (`cefc2a043a825d7464a0462d121ee2349d9b088c`),
`-cline` (`25ed4d79e9da5329115225e29c077e2a877f3726`). Both packed builds hold the quality, the cache tag and the
retry. The packed backend 0.1.6, installed outside the checkout, deployed the test Worker live; a second photo
(1024×640 JPEG, 216,556 B) then gave sm 3,530 B, md 20,084 B, lg 141,958 B, all `VP8` (lossy), ETags `webp-q80-…`.
