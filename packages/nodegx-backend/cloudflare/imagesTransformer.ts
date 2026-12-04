/**
 * COMMUNITY-CFTHUMB — thumbnails on a Cloudflare Worker, by the Images binding.
 *
 * A Worker cannot load sharp (a native module), so every `?thumb=` answered BAK-006's 501 and every marketplace photo
 * drew broken. The Worker's own resizer is the Images binding (`[images] binding = "IMAGES"`, written by
 * `wranglerConfig`): `env.IMAGES.input(stream).transform({...}).output({format})`. The Free plan includes it: each
 * unique source + parameters counts once per calendar month, 5,000 free, and past that a new transform is refused
 * (error 9422) with no charge. `BucketThumbCache` keeps every render in the app's bucket, so one is made once.
 *
 * What it makes, against sharp's thumbnails:
 *   - WebP, whatever the source (sharp keeps the source's format). A page of thumbnails is what a person on a metered
 *     connection pays for, and WebP is the smallest the binding writes that every current browser shows.
 *   - `contain` is `scale-down` (fits inside the box, never enlarged, no padding); `cover` is `cover`.
 *   - An animated GIF or WebP gives its first frame (`anim: false`): a thumbnail does not play.
 *   - An SVG is answered as it is: the binding does not resize SVG, and a vector is already any size.
 *
 * Pure: the binding is a parameter, so jest grades this with a fake (`tests/community-cfthumb-images-binding.test.ts`).
 * `wrangler dev` offline resizes width/height/format only, so `fit` is only seen on a deployed Worker.
 *
 * @module nodegx-backend/cloudflare/imagesTransformer
 */
import {
  TransformRefusedError,
  TransformServiceError,
  type HostImageTransformer,
  type RenderedThumb,
  type ThumbSpec
} from '../src/storage/transform';

/** What `.output()` resolves to (the part read here). */
export interface ImagesOutput {
  response(): Response;
}

/** One transform chain, as the binding hands it back. */
export interface ImagesChain {
  transform(options: Record<string, unknown>): ImagesChain;
  output(options: { format: string; quality?: number; anim?: boolean }): Promise<ImagesOutput>;
}

/** The part of Cloudflare's `ImagesBinding` this uses. */
export interface ImagesBinding {
  input(stream: ReadableStream<Uint8Array>): ImagesChain;
}

/** Sources the binding reads (its docs: PNG, JPEG, GIF, WebP, HEIC, TIFF; AVIF on Enterprise only). */
const RESIZABLE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/heic', 'image/heif', 'image/tiff']);

export const THUMB_FORMAT = 'image/webp';

/**
 * COMMUNITY-CFTHUMBLOSSLESS: the quality is always sent. Cloudflare's docs give WebP quality 85 by default, but the live
 * binding, asked for WebP with no quality, answered LOSSLESS WebP (`VP8L`): a 1024 px thumbnail of a 340 KB JPEG came
 * to 492 KB. `wrangler dev` offline answered lossy, so only a deployed Worker shows it.
 */
export const THUMB_QUALITY = 80;
const CACHE_TAG = `webp-q${THUMB_QUALITY}`;

export function cloudflareImagesTransformer(images: ImagesBinding): HostImageTransformer {
  return {
    name: 'Cloudflare Images',
    cacheTag: CACHE_TAG,
    async render(source: Buffer, sourceContentType: string, spec: ThumbSpec): Promise<RenderedThumb> {
      if (sourceContentType === 'image/svg+xml') return { buffer: source, contentType: sourceContentType };
      if (!RESIZABLE.has(sourceContentType)) {
        throw new TransformRefusedError(`a ${sourceContentType} file has no thumbnail; only photos and pictures do.`);
      }
      let res: Response;
      try {
        // A Node Buffer is typed over ArrayBufferLike (it may sit on a SharedArrayBuffer), which BlobPart refuses;
        // the Uint8Array copy is backed by a plain ArrayBuffer.
        const stream = new Blob([new Uint8Array(source)]).stream() as ReadableStream<Uint8Array>;
        const out = await images
          .input(stream)
          .transform({ width: spec.width, height: spec.height, fit: spec.fit === 'cover' ? 'cover' : 'scale-down' })
          .output({ format: THUMB_FORMAT, quality: THUMB_QUALITY, anim: false });
        res = out.response();
      } catch (e) {
        throw new TransformServiceError(`Cloudflare Images refused: ${e instanceof Error ? e.message : String(e)}`);
      }
      if (!res.ok) {
        throw new TransformServiceError(`Cloudflare Images answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
      }
      return { buffer: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get('content-type') || THUMB_FORMAT };
    }
  };
}
