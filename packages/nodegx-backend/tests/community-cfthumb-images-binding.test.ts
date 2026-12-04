/**
 * COMMUNITY-CFTHUMB — on a Cloudflare Worker `?thumb=` is made by the Images binding, and kept in the app's bucket.
 *
 * Measured on a builder's live marketplace (2026-11-30): every `…/files/<name>?thumb=sm|md` answered 501 `No such
 * module "bundle/sharp"`, so every photo drew broken, while the same link without `?thumb=` answered 200. A Worker can
 * never load sharp. These specs grade the fix in three layers:
 *
 *   1. the adapter (`cloudflare/imagesTransformer.ts`) against a fake binding: what it asks the binding for (the
 *      spec's box, `cover`/`scale-down`, WebP, no animation), what it answers, and the two ways it says no;
 *   2. the whole service over a fake bucket with a host resizer: the thumbnail answers 200 from the resizer (even
 *      with sharp installed beside these tests: the host's resizer is the one used), is kept in the bucket under
 *      `thumbs/`, is NOT made again on the next request, is never listed by the orphan sweep, and goes when its file is
 *      deleted; a resizer that refuses (the allowance spent) answers the original, said so, and the next request
 *      after it renews is the thumbnail again;
 *   3. the Worker's `wrangler.toml` declares the binding.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { cloudflareImagesTransformer, type ImagesBinding } from '../cloudflare/imagesTransformer';
import { wranglerConfig } from '../cloudflare/wranglerConfig';
import { BackendService } from '../src/service';
import type { FileUploadResult } from '../src/server/files';
import {
  TransformRefusedError,
  TransformServiceError,
  type HostImageTransformer,
  type RenderedThumb,
  type ThumbSpec
} from '../src/storage/transform';

import { fakeBucket, FakeBucket } from './helpers/fake-bucket';
import { request } from './helpers/http';

jest.setTimeout(30000);

/** A 1 × 1 PNG: enough for the sniffer to say image/png. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const WEBP_BYTES = Buffer.from('RIFF\u0000\u0000\u0000\u0000WEBPVP8 fake-thumbnail', 'latin1');

// ---------------------------------------------------------------------------------------------------------------------
// 1. The adapter
// ---------------------------------------------------------------------------------------------------------------------

interface BindingCall {
  inputBytes: number;
  transform: Record<string, unknown>[];
  output: Record<string, unknown> | null;
}

function fakeImages(answer: () => Response | Promise<Response>, opts: { throwOnOutput?: Error } = {}) {
  const calls: BindingCall[] = [];
  const binding: ImagesBinding = {
    input(stream) {
      const call: BindingCall = { inputBytes: 0, transform: [], output: null };
      calls.push(call);
      const read = new Response(stream).arrayBuffer().then((b) => (call.inputBytes = b.byteLength));
      const chain = {
        transform(o: Record<string, unknown>) {
          call.transform.push(o);
          return chain;
        },
        async output(o: Record<string, unknown>) {
          call.output = o;
          await read;
          if (opts.throwOnOutput) throw opts.throwOnOutput;
          const res = await answer();
          return { response: () => res };
        }
      };
      return chain;
    }
  };
  return { binding, calls };
}

const webpAnswer = () => new Response(WEBP_BYTES, { headers: { 'content-type': 'image/webp' } });

describe('COMMUNITY-CFTHUMB: the Images binding adapter', () => {
  it('asks the binding for the preset box as lossy WebP (quality sent), cover as cover and contain as scale-down, no animation', async () => {
    const { binding, calls } = fakeImages(webpAnswer);
    const t = cloudflareImagesTransformer(binding);
    const md = await t.render(PNG, 'image/png', { width: 256, height: 256, fit: 'cover' });
    await t.render(PNG, 'image/jpeg', { width: 1024, height: 1024, fit: 'contain' });

    expect(md).toEqual({ buffer: WEBP_BYTES, contentType: 'image/webp' });
    expect(calls).toHaveLength(2);
    expect(calls[0].inputBytes).toBe(PNG.length);
    expect(calls[0].transform).toEqual([{ width: 256, height: 256, fit: 'cover' }]);
    expect(calls[1].transform).toEqual([{ width: 1024, height: 1024, fit: 'scale-down' }]);
    // COMMUNITY-CFTHUMBLOSSLESS: with no quality the live binding answered lossless WebP, bigger than the photo.
    expect(calls[0].output).toEqual({ format: 'image/webp', quality: 80, anim: false });
    expect(t.cacheTag).toBe('webp-q80');
  });

  it('answers an SVG as it is, and never calls the binding for it', async () => {
    const { binding, calls } = fakeImages(webpAnswer);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
    const out = await cloudflareImagesTransformer(binding).render(svg, 'image/svg+xml', { width: 64, height: 64, fit: 'cover' });
    expect(out).toEqual({ buffer: svg, contentType: 'image/svg+xml' });
    expect(calls).toHaveLength(0);
  });

  it('refuses a file that is not a picture (the route says 400), without calling the binding', async () => {
    const { binding, calls } = fakeImages(webpAnswer);
    await expect(
      cloudflareImagesTransformer(binding).render(Buffer.from('%PDF-1.4'), 'application/pdf', { width: 64, height: 64, fit: 'cover' })
    ).rejects.toBeInstanceOf(TransformRefusedError);
    expect(calls).toHaveLength(0);
  });

  it('turns a binding that throws, or answers an error, into a service error carrying its sentence', async () => {
    const spec: ThumbSpec = { width: 64, height: 64, fit: 'cover' };
    const thrown = fakeImages(webpAnswer, { throwOnOutput: new Error('9422: monthly transformations exceeded') });
    const e1 = await cloudflareImagesTransformer(thrown.binding).render(PNG, 'image/png', spec).catch((e) => e);
    expect(e1).toBeInstanceOf(TransformServiceError);
    expect(e1.message).toContain('9422');

    const refused = fakeImages(() => new Response('ERROR 9422', { status: 403 }));
    const e2 = await cloudflareImagesTransformer(refused.binding).render(PNG, 'image/png', spec).catch((e) => e);
    expect(e2).toBeInstanceOf(TransformServiceError);
    expect(e2.message).toContain('403');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// 2. The whole service, as a Worker runs it (a bucket and a host resizer)
// ---------------------------------------------------------------------------------------------------------------------

/** A host resizer that counts its renders and answers fixed WebP bytes, or throws what it is told to. */
function countingResizer(): HostImageTransformer & { renders: ThumbSpec[]; fail: Error | null } {
  const r = {
    name: 'test resizer',
    cacheTag: 'webp-q80',
    renders: [] as ThumbSpec[],
    fail: null as Error | null,
    async render(_source: Buffer, _type: string, spec: ThumbSpec): Promise<RenderedThumb> {
      r.renders.push(spec);
      if (r.fail) throw r.fail;
      return { buffer: WEBP_BYTES, contentType: 'image/webp' };
    }
  };
  return r;
}

describe('COMMUNITY-CFTHUMB: ?thumb= on a backend with a host resizer and a bucket', () => {
  let bucket: FakeBucket;
  let resizer: ReturnType<typeof countingResizer>;
  let service: BackendService;
  let base: string;
  let photo: FileUploadResult;

  const get = (pathname: string, headers: Record<string, string> = {}) => fetch(base + pathname, { headers });
  const thumbKeys = () => [...bucket.objects.keys()].filter((k) => k.startsWith('thumbs/'));

  beforeAll(async () => {
    bucket = fakeBucket(2);
    resizer = countingResizer();
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-cfthumb-'));
    service = new BackendService({
      dataDir,
      port: 0,
      backendId: 'cfthumb',
      backendName: 'CFTHUMB',
      filesBucket: bucket,
      imageTransformer: resizer
    });
    base = (await service.start()).listen.url;
    const up = await request<FileUploadResult>(base, 'POST', '/files/shoes.png', { body: PNG, raw: true });
    if (up.status !== 201) throw new Error(`upload: ${up.status} ${up.text}`);
    photo = up.json;
  });

  afterAll(async () => {
    await service.stop();
  });

  const thumbPath = (size: string) => `/files/${encodeURIComponent(photo.name)}?thumb=${size}`;

  it('answers ?thumb=md with the resizer’s image, not a 501', async () => {
    const res = await get(thumbPath('md'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(Buffer.from(await res.arrayBuffer())).toEqual(WEBP_BYTES);
    expect(resizer.renders).toMatchObject([{ width: 256, height: 256, fit: 'cover' }]);
  });

  it('keeps it in the bucket under thumbs/, typed, and does not make it again', async () => {
    // The key carries the resizer's encoding (COMMUNITY-CFTHUMBLOSSLESS): 0.1.5's untagged lossless ones are never read.
    expect(thumbKeys()).toEqual([expect.stringMatching(/^thumbs\/[0-9a-f]{64}\/webp-q80-md-256x256-cover$/)]);
    expect(bucket.objects.get(thumbKeys()[0])?.contentType).toBe('image/webp');

    const again = await get(thumbPath('md'));
    expect(again.status).toBe(200);
    expect(Buffer.from(await again.arrayBuffer())).toEqual(WEBP_BYTES);
    expect(resizer.renders).toHaveLength(1);
  });

  it('is never listed by the orphan sweep, so a sweep that deletes leaves it', async () => {
    const files = (service as unknown as { files: { runSweepNow(d: boolean): Promise<{ orphanBlobs: string[] }> } }).files;
    const report = await files.runSweepNow(true);
    expect(report.orphanBlobs.filter((k) => k.startsWith('thumbs/'))).toEqual([]);
    expect(thumbKeys()).toHaveLength(1);
  });

  it('never serves a thumbnail kept under the old untagged key (0.1.5 kept lossless WebP there)', async () => {
    const hash = thumbKeys()[0].split('/')[1];
    const old = `thumbs/${hash}/sm-64x64-cover`;
    const lossless = Buffer.from('RIFF....WEBPVP8L lossless-from-0.1.5', 'latin1');
    await bucket.put(old, lossless, { httpMetadata: { contentType: 'image/webp' } });
    const before = resizer.renders.length;
    const res = await get(thumbPath('sm'));
    expect(Buffer.from(await res.arrayBuffer())).toEqual(WEBP_BYTES);
    expect(res.headers.get('etag')).toMatch(/-webp-q80-sm-64x64-cover"$/);
    expect(resizer.renders.length).toBe(before + 1);
    bucket.objects.delete(old);
  });

  it('a resizer that refuses (the monthly allowance spent) answers the original, said so, kept a day, not cached', async () => {
    resizer.fail = new TransformServiceError('Cloudflare Images refused: 9422 monthly transformations exceeded');
    const before = thumbKeys().length;
    try {
      const res = await get(thumbPath('lg'));
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/png');
      expect(Buffer.from(await res.arrayBuffer())).toEqual(PNG);
      expect(res.headers.get('x-nodegx-thumb')).toBe('original');
      expect(res.headers.get('x-nodegx-thumb-reason')).toContain('9422');
      expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
      expect(res.headers.get('etag')).toBeNull();
      expect(thumbKeys()).toHaveLength(before);
    } finally {
      resizer.fail = null;
    }
    // The allowance renewed: the same URL is the thumbnail again, made and kept.
    const renewed = await get(thumbPath('lg'));
    expect(renewed.headers.get('content-type')).toBe('image/webp');
    expect(renewed.headers.get('x-nodegx-thumb')).toBeNull();
    expect(thumbKeys()).toHaveLength(before + 1);
  });

  it('a deleted file takes its thumbnails with it', async () => {
    await get(thumbPath('sm'));
    expect(thumbKeys()).toHaveLength(3); // md, lg, sm
    const del = await request(base, 'DELETE', `/files/${encodeURIComponent(photo.name)}`);
    expect(del.status).toBe(200);
    expect(thumbKeys()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// 3. The Worker's config
// ---------------------------------------------------------------------------------------------------------------------

describe('COMMUNITY-CFTHUMB: wrangler.toml', () => {
  it('declares the Images binding, with or without a bucket', () => {
    for (const bucketName of ['shop-files', null]) {
      expect(wranglerConfig({ name: 'shop', bucket: bucketName })).toMatch(/\n\[images\]\nbinding = "IMAGES"\n/);
    }
  });
});
