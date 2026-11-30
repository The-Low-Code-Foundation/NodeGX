/**
 * Where a file's rendered thumbnails are kept, by the file's content hash and the thumbnail's spec (BMG-011's key:
 * the preset's name AND size, so an edited preset is a miss, not the old render).
 *
 * Two stores, one shape:
 *   - `DiskThumbCache`: `<dataDir>/files/thumbs/<hash>/<spec>.bin` + `.meta.json`, as BAK-006 always kept them.
 *   - `BucketThumbCache` (COMMUNITY-CFTHUMB): on a Cloudflare Worker the disk is the isolate's memory, so a render
 *     kept there is made again by every fresh isolate, and each new month the Images binding counts it again (its
 *     allowance is "unique transformations per calendar month"). In the app's bucket a thumbnail is made once. Keys
 *     are `thumbs/<hash>/<spec>`, never the shape `isFileKey` lists, so the orphan sweep never sees one.
 *
 * Both are caches: a read that fails is a miss, a write that fails is logged and the thumbnail still answers.
 *
 * @module nodegx-backend/storage/thumbCache
 */
import * as fs from 'fs';
import * as path from 'path';

import type { BucketBinding } from './BindingDriver';
import type { RenderedThumb } from './transform';

export interface ThumbCache {
  read(hash: string, specKey: string): Promise<RenderedThumb | null>;
  write(hash: string, specKey: string, thumb: RenderedThumb): Promise<void>;
  /** Every thumbnail of the content `hash` (the file was deleted). */
  clear(hash: string): Promise<void>;
}

export class DiskThumbCache implements ThumbCache {
  constructor(private readonly root: string) {}

  dir(hash: string): string {
    return path.join(this.root, hash);
  }

  async read(hash: string, specKey: string): Promise<RenderedThumb | null> {
    const file = path.join(this.dir(hash), `${specKey}.bin`);
    const meta = path.join(this.dir(hash), `${specKey}.meta.json`);
    if (!fs.existsSync(file) || !fs.existsSync(meta)) return null;
    const { contentType } = JSON.parse(fs.readFileSync(meta, 'utf-8')) as { contentType: string };
    return { buffer: fs.readFileSync(file), contentType };
  }

  async write(hash: string, specKey: string, thumb: RenderedThumb): Promise<void> {
    fs.mkdirSync(this.dir(hash), { recursive: true });
    fs.writeFileSync(path.join(this.dir(hash), `${specKey}.bin`), thumb.buffer);
    fs.writeFileSync(path.join(this.dir(hash), `${specKey}.meta.json`), JSON.stringify({ contentType: thumb.contentType }));
  }

  async clear(hash: string): Promise<void> {
    const dir = this.dir(hash);
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** The prefix every cached thumbnail sits under in the bucket. */
export const BUCKET_THUMB_PREFIX = 'thumbs/';

export class BucketThumbCache implements ThumbCache {
  constructor(private readonly bucket: BucketBinding) {}

  private key(hash: string, specKey: string): string {
    return `${BUCKET_THUMB_PREFIX}${hash}/${specKey}`;
  }

  async read(hash: string, specKey: string): Promise<RenderedThumb | null> {
    const object = await this.bucket.get(this.key(hash, specKey));
    // No type recorded: not a thumbnail this cache wrote, so make it again rather than serve it as a guess.
    const contentType = object?.httpMetadata?.contentType;
    if (!object || !contentType) return null;
    return { buffer: Buffer.from(await object.arrayBuffer()), contentType };
  }

  async write(hash: string, specKey: string, thumb: RenderedThumb): Promise<void> {
    const { buffer } = thumb;
    await this.bucket.put(this.key(hash, specKey), new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength), {
      httpMetadata: { contentType: thumb.contentType }
    });
  }

  async clear(hash: string): Promise<void> {
    const prefix = `${BUCKET_THUMB_PREFIX}${hash}/`;
    let cursor: string | undefined;
    const keys: string[] = [];
    do {
      const page = await this.bucket.list(cursor ? { prefix, cursor } : { prefix });
      // A binding that ignores `prefix` must not make this delete someone else's object.
      for (const o of page.objects) if (o.key.startsWith(prefix)) keys.push(o.key);
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    for (const key of keys) await this.bucket.delete(key);
  }
}
