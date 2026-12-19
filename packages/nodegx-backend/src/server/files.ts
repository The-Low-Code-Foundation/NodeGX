/**
 * File routes (BAK-006, growing WF-004's raw upload/serve/delete):
 *
 *   POST   /files/:name        raw body -> { url, name } (201)
 *   GET    /files/:name        serve bytes (originals, or `?thumb=` a cached resize)
 *   DELETE /files/:name        remove blob + metadata (+ cached thumbnails)
 *   GET    /files/:name/sign   mint a short-TTL signed URL for a private file
 *
 * `:name` is the STORED name the wire has always used — `<random8>_<sanitized
 * original>` — kept byte-identical to WF-004 so existing `CloudFile.url`s
 * (and every File-typed pointer already saved by an app) keep resolving. What
 * changed underneath: bytes now live behind a `StorageDriver` (local disk by
 * default, S3-compatible optionally — see ../storage/), addressed by an
 * OPAQUE, hash-bucketed `key` this route never constructs by hand, and every
 * upload gets a `_Files` metadata row (../storage/MetadataStore.ts) carrying
 * the SNIFFED content type, size, hash, owner, and (optionally) a BAK-003 ACL.
 *
 * ## Metadata/blob consistency
 *
 * `upload()` writes the blob via the driver FIRST, then the metadata row.
 * These are two different systems (filesystem-or-S3, and SQLite) — there is
 * no cross-system transaction. If the row insert throws, the just-written
 * blob is deleted (best-effort rollback) and the request fails loudly (500);
 * if the PROCESS dies between the two steps, the result is a genuine orphan
 * blob, which is exactly what the orphan sweep (../storage/orphanSweep.ts,
 * scheduled via FileSubsystem) exists to find and report. This is the honest
 * shape of "transactional consistency" across a blob store and a database —
 * not a false claim of atomicity, a documented detection net (BAK-006-NOTES
 * §transactional-consistency).
 *
 * ## Private files and signed URLs
 *
 * A file is private when uploaded with the `X-NodeGX-File-Private: true`
 * header (the Upload File node's Private input sends it), or on a backend whose
 * `files.json` says `privateByDefault: true` (P143 NCB-005: every upload is then
 * private, and only the admin credential may publish one by sending `false`).
 * Its `_Files` row gets an ACL granting only the uploader read+write, reusing
 * BAK-003's row-ACL model verbatim (`canAccessRecord`) — there is no second
 * permission system for files. A private file nobody signed in uploaded (the
 * admin, a function, a key) gets an empty ACL: no person reads it, only the
 * admin, an unbound key and a signed address.
 *
 * Reading a private file needs EITHER a principal the row's ACL admits
 * (checked the same way any ACL'd record is checked) OR a valid `?exp=&sig=`
 * pair (../storage/signing.ts) — the escape hatch for `<img src>`, which
 * cannot carry a session-token header. `GET /files/:name/sign` mints one,
 * gated by the SAME row-ACL check. Because a signed URL EXPIRES, the `url`
 * `upload()` returns for a private file is always the PLAIN (unsigned) path —
 * a persisted `CloudFile.url` for a private file is not directly usable in an
 * `<img>` without first calling `/sign`; this is documented, not hidden.
 *
 * ## Shared with a role (P121-TWO001-MEMBERSPHOTO)
 *
 * Private alone means the uploader's alone, and public means anyone holding
 * the URL — neither is "the community's members", which a members-only app
 * needs for every photo in its feed. `X-NodeGX-File-Readers: role:member,
 * role:admin` makes the upload private AND lets those roles read it (and
 * `/sign` it): each becomes a read-only entry in the row's ACL, beside the
 * owner's read+write, so the one ACL check above decides. Only `role:<name>`
 * atoms are accepted — `*` would be the public file the header exists to
 * avoid — and the uploader must hold at least one of the roles they name
 * (the master key may name any), so nobody shares a file into a group they
 * are not in.
 *
 * @module nodegx-backend/server/files
 */

import * as crypto from 'crypto';
import * as path from 'path';

import type { RequestContext } from './HttpServer';
import { HttpError, readRawBody, sendJSON } from './http-util';
import { requestOrigin } from './static-app';
import { canAccessRecord, principalKeys } from '../security/model';
import { fileUrlAt } from '../storage/fileAddress';
import type { FileSubsystem } from '../storage/FileSubsystem';
import type { FileRecord } from '../storage/MetadataStore';
import { sniff } from '../storage/sniff';
import { signFileAccess, verifyFileAccess } from '../storage/signing';
import { TransformServiceError, TransformUnavailableError, type FitMode, type RenderedThumb } from '../storage/transform';
import type { ByteRange } from '../storage/types';

/**
 * The 201 body of `POST /files/:name` — the Parse-compatible upload result.
 * Named because it is the file surface's whole public contract with a client;
 * it was an inline literal, so nothing on either side checked the field names.
 */
export interface FileUploadResult {
  /** Absolute URL the file is served from. */
  url: string;
  /** The STORED name (hash-prefixed and sanitised), not what was uploaded. */
  name: string;
  size: number;
  /** The SNIFFED type — deliberately not the client's declared one. */
  contentType: string;
}

/** The 200 body of `GET /files/:name/sign`. */
export interface SignedUrlResult {
  url: string;
  expiresAt: string;
  ttlSeconds: number;
}

/** At most this many roles in `X-NodeGX-File-Readers`: a file is shared with groups, not a guest list. */
export const MAX_FILE_READERS = 8;

const READER_ATOM = /^role:[A-Za-z0-9_-]{1,64}$/;

/**
 * P121-TWO001-MEMBERSPHOTO: `X-NodeGX-File-Readers` as a list of `role:<name>`
 * keys, or a 400 that says which part is wrong. Absent or blank: no readers.
 */
export function parseFileReaders(raw: string | string[] | undefined): string[] {
  const text = Array.isArray(raw) ? raw.join(',') : raw ?? '';
  const atoms = text
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean);
  const readers = [...new Set(atoms)];
  for (const atom of readers) {
    if (!READER_ATOM.test(atom)) {
      throw new HttpError(
        400,
        `X-NodeGX-File-Readers takes roles written role:<name>, separated by commas; "${atom}" is not one.`
      );
    }
  }
  if (readers.length > MAX_FILE_READERS) {
    throw new HttpError(400, `X-NodeGX-File-Readers names ${readers.length} roles; at most ${MAX_FILE_READERS}.`);
  }
  return readers;
}

function sanitizeName(name: string): string {
  const base = path.basename(name);
  return base.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function sha256hex(data: Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

interface ThumbSpec {
  key: string; // cache-path-safe identifier for this spec (preset name, or "WxHfit")
  width: number;
  height: number;
  fit: FitMode;
}

/** An ACL with no entry at all: a private file no person was named on. */
function namesNobody(acl: unknown): boolean {
  return !!acl && typeof acl === 'object' && Object.keys(acl as object).length === 0;
}

export class FileRoutes {
  constructor(
    _dataDir: string,
    private readonly subsystem: FileSubsystem,
    /** Dev-open on loopback: every rule is off (`SecurityState.devOpenActive`). Absent: never. */
    private readonly devOpen: () => boolean = () => false
  ) {}

  // ==========================================================================
  // Upload
  // ==========================================================================

  async upload(ctx: RequestContext): Promise<void> {
    const config = this.subsystem.config.get();

    // Reject on the declared Content-Length first, so an oversized upload is
    // refused before a single byte of it is read. `readRawBody`'s own maxSize
    // is the backstop for chunked / unset-length bodies, and since BAK-009 it
    // delivers a real 413 there too rather than resetting the connection.
    const declaredLength = Number(ctx.req.headers['content-length'] || '0');
    if (declaredLength && declaredLength > config.maxUploadBytes) {
      throw new HttpError(413, `Upload exceeds this backend's ${config.maxUploadBytes}-byte limit.`);
    }

    // Before the body is read: a refused share costs the uploader no bytes.
    const readers = parseFileReaders(ctx.req.headers['x-nodegx-file-readers']);
    if (readers.length && ctx.principal.kind !== 'admin') {
      const held = new Set(principalKeys(ctx.principal));
      if (!readers.some((r) => held.has(r))) {
        throw new HttpError(
          403,
          `You can share a file only with a role you hold, and you hold none of ${readers.join(', ')}.`,
          119
        );
      }
    }

    const body = await readRawBody(ctx.req, config.maxUploadBytes);
    if (body.length === 0) throw new HttpError(400, 'Refusing an empty upload.');

    const originalName = sanitizeName(ctx.params.name);
    const sniffed = sniff(body, originalName);

    if (config.contentTypes.denyList.includes(sniffed.contentType)) {
      throw new HttpError(400, `Content type "${sniffed.contentType}" is not allowed on this backend.`);
    }
    if (config.contentTypes.allowList && !config.contentTypes.allowList.includes(sniffed.contentType)) {
      throw new HttpError(400, `Content type "${sniffed.contentType}" is not in this backend's allow list.`);
    }

    const hash = sha256hex(body);
    const storedName = `${crypto.randomBytes(8).toString('hex')}_${originalName}`;
    // P143 NCB-005: on a backend that keeps every upload private, only the admin credential may publish one.
    const asked = String(ctx.req.headers['x-nodegx-file-private'] || '').toLowerCase();
    const isPrivate =
      readers.length > 0 ||
      asked === 'true' ||
      (config.privateByDefault && !(asked === 'false' && ctx.principal.kind === 'admin'));
    const owner = ctx.principal.kind === 'user' ? ctx.principal.userId : null;

    const driver = this.subsystem.getDriver();
    const key = await driver.put(hash, body);
    try {
      const record = await this.subsystem.metadata.create({
        storedName,
        originalName,
        size: body.length,
        contentType: sniffed.contentType,
        hash,
        driver: driver.kind,
        key,
        owner,
        private: isPrivate,
        readers
      });
      sendJSON(ctx.res, 201, {
        // P112-OWN023-FILEURLHOST: the address this upload reached the backend on, not its listen address.
        url: fileUrlAt(requestOrigin(ctx.req), storedName),
        name: storedName,
        size: record.size,
        contentType: record.contentType
      } satisfies FileUploadResult);
    } catch (e) {
      // Best-effort rollback of the blob we just wrote — see module doc.
      try {
        await driver.delete(key);
      } catch {
        /* the orphan sweep will find it if this also fails */
      }
      throw e;
    }
  }

  // ==========================================================================
  // Serve (original or thumbnail)
  // ==========================================================================

  async serve(ctx: RequestContext): Promise<void> {
    const storedName = ctx.params.name;
    const record = await this.subsystem.metadata.findByStoredName(storedName);
    if (!record) throw new HttpError(404, 'File not found.', 153);

    this.assertReadable(ctx, record);

    const thumbParam = ctx.query.thumb;
    if (thumbParam) {
      await this.serveThumbnail(ctx, record, thumbParam);
      return;
    }

    const etag = `"${record.hash}"`;
    if (ctx.req.headers['if-none-match'] === etag) {
      ctx.res.writeHead(304, { ETag: etag });
      ctx.res.end();
      return;
    }

    // BMG-015: the driver the row names, not the current one — a file uploaded
    // before the switch to a bucket still lives on this machine.
    const driver = this.subsystem.driverFor(record);
    const headers: Record<string, string | number> = {
      'Content-Type': record.contentType,
      'Content-Length': record.size,
      ETag: etag,
      'Cache-Control': record.private ? 'private, no-store' : 'public, max-age=31536000, immutable',
      'Accept-Ranges': 'bytes'
    };
    // P112-OWN023-NORANGE: an audio player seeks by asking for a slice, and Safari plays nothing from a server that
    // will not give one. An `If-Range` naming another version gets the whole of this one.
    const ifRange = ctx.req.headers['if-range'];
    const range = ifRange === undefined || ifRange === etag ? parseByteRange(ctx.req.headers.range, record.size) : null;
    if (range === 'unsatisfiable') {
      ctx.res.writeHead(416, { 'Content-Range': `bytes */${record.size}`, ETag: etag, 'Accept-Ranges': 'bytes' });
      ctx.res.end();
      return;
    }
    if (range) {
      headers['Content-Length'] = range.end - range.start + 1;
      headers['Content-Range'] = `bytes ${range.start}-${range.end}/${record.size}`;
    }
    ctx.res.writeHead(range ? 206 : 200, headers);
    const stream = range ? driver.createReadStream(record.key, range) : driver.createReadStream(record.key);
    stream.on('error', (e: Error) => {
      // Headers are already sent; the best we can do is end the connection loudly in the log.
      // eslint-disable-next-line no-console
      console.error(`[nodegx-backend] error streaming file "${storedName}": ${e.message}`);
      ctx.res.destroy();
    });
    stream.pipe(ctx.res);
  }

  /** `GET /files/:name/sign` — mint a short-TTL signed URL for a (typically private) file. */
  async signUrl(ctx: RequestContext): Promise<void> {
    const storedName = ctx.params.name;
    const record = await this.subsystem.metadata.findByStoredName(storedName);
    if (!record) throw new HttpError(404, 'File not found.', 153);
    this.assertReadable(ctx, record, { allowSignature: false });

    const ttl = this.subsystem.config.get().signedUrlTtlSeconds;
    const secret = this.subsystem.getSigningSecret();
    const { exp, sig } = signFileAccess(secret, storedName, ttl);
    sendJSON(ctx.res, 200, {
      url: `${fileUrlAt(requestOrigin(ctx.req), storedName)}?exp=${exp}&sig=${sig}`,
      expiresAt: new Date(exp * 1000).toISOString(),
      ttlSeconds: ttl
    } satisfies SignedUrlResult);
  }

  /**
   * Row-level read gate for a private file: the presented signature (unless
   * `allowSignature: false`, used by /sign itself — minting a NEW signature
   * must be justified by real read access, not a still-valid old one) OR the
   * resolved principal's BAK-003 ACL standing. Public files (no ACL) always
   * pass — this only ever narrows, never widens, what the coarse `files.read`
   * route gate (HttpServer's `checkAccess`) already allowed through.
   */
  private assertReadable(ctx: RequestContext, record: FileRecord, opts: { allowSignature?: boolean } = {}): void {
    if (!record.private && !record.ACL) return;
    if (opts.allowSignature !== false) {
      const exp = Number(ctx.query.exp);
      const sig = ctx.query.sig;
      if (sig && verifyFileAccess(this.subsystem.getSigningSecret(), record.storedName, exp, sig)) return;
    }
    if (canAccessRecord(ctx.principal, record, 'read')) return;
    // P143 NCB-005: a private file that names nobody (made by no one signed in) is closed to every person once the
    // rules are enforced. Under dev-open, which switches every rule off for rows, it stays open as it always was.
    if (this.devOpen() && namesNobody(record.ACL)) return;
    throw new HttpError(403, 'This file is private.', 119);
  }

  // ==========================================================================
  // Thumbnails
  // ==========================================================================

  private resolveThumbSpec(ctx: RequestContext, raw: string): ThumbSpec {
    const presets = this.subsystem.config.get().thumbnails.presets;
    const preset = presets[raw];
    // BMG-011: the cache key (and the ETag) carry the SIZE, not just the
    // preset's name — an edited preset used to keep serving the render made
    // under its old size from `thumbs/<hash>/<name>.bin` for as long as the
    // cache lived. The name stays in the key so two presets of one size are
    // still two files a person can reason about.
    if (preset) return { key: `${raw}-${preset.width}x${preset.height}-${preset.fit}`, width: preset.width, height: preset.height, fit: preset.fit };

    const m = /^(\d{1,4})x(\d{1,4})$/.exec(raw);
    if (m) {
      if (ctx.principal.kind !== 'admin') {
        throw new HttpError(403, 'Arbitrary thumbnail dimensions are admin-only; use a named preset.', 119);
      }
      const width = Number(m[1]);
      const height = Number(m[2]);
      return { key: `${width}x${height}`, width, height, fit: 'contain' };
    }
    throw new HttpError(400, `Unknown thumbnail preset "${raw}". Known presets: ${Object.keys(presets).join(', ') || '(none configured)'}.`);
  }

  private async serveThumbnail(ctx: RequestContext, record: FileRecord, rawSpec: string): Promise<void> {
    const spec = this.resolveThumbSpec(ctx, rawSpec);
    const cacheKey = this.subsystem.thumbKey(spec.key);
    const etag = `"${record.hash}-${cacheKey}"`;
    if (ctx.req.headers['if-none-match'] === etag) {
      ctx.res.writeHead(304, { ETag: etag });
      ctx.res.end();
      return;
    }

    // A cache read that fails is a miss: the thumbnail is made again, never refused for the cache's sake.
    let thumb: RenderedThumb | null = await this.subsystem.thumbCache.read(record.hash, cacheKey).catch(() => null);
    if (!thumb) {
      const status = this.subsystem.transformStatus();
      if (!status.available) {
        sendJSON(ctx.res, 501, {
          error: 'Image transforms are unavailable on this backend.',
          reason: status.reason
        });
        return;
      }
      const source = await this.subsystem.driverFor(record).get(record.key);
      try {
        thumb = await this.subsystem.renderThumbnail(source, record.contentType, spec);
      } catch (e) {
        if (e instanceof TransformUnavailableError) {
          sendJSON(ctx.res, 501, { error: 'Image transforms are unavailable on this backend.', reason: e.reason });
          return;
        }
        // COMMUNITY-CFTHUMB: the host's resizer said no (Cloudflare's monthly allowance spent, Images not switched
        // on, the service down). The file is fine, so the photo is shown: the original, said so in two headers and
        // the log. Richard's ruling (2026-11-30): a photo that costs more bytes beats a broken one. Nothing is cached
        // as the thumbnail, there is no ETag (a revalidation must not pin the original under the thumbnail's URL),
        // and the browser keeps it a day, so thumbnails come back within a day of the allowance renewing.
        if (e instanceof TransformServiceError) {
          // eslint-disable-next-line no-console
          console.error(`[nodegx-backend] thumbnail "${spec.key}" of "${record.storedName}" served as the original: ${e.message}`);
          ctx.res.writeHead(200, {
            'Content-Type': record.contentType,
            'Content-Length': source.length,
            'Cache-Control': record.private ? 'private, no-store' : 'public, max-age=86400',
            'X-NodeGX-Thumb': 'original',
            'X-NodeGX-Thumb-Reason': e.message.replace(/[^\x20-\x7e]/g, ' ').slice(0, 200)
          });
          ctx.res.end(source);
          return;
        }
        const why = e instanceof Error ? e.message : String(e);
        throw new HttpError(400, `Could not render a thumbnail for this file: ${why}`);
      }
      try {
        await this.subsystem.thumbCache.write(record.hash, cacheKey, thumb);
      } catch (e) {
        // eslint-disable-next-line no-console
        console.error(`[nodegx-backend] a thumbnail of "${record.storedName}" was made but not kept: ${e instanceof Error ? e.message : e}`);
      }
    }
    const { buffer, contentType } = thumb;

    ctx.res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': buffer.length,
      ETag: etag,
      'Cache-Control': record.private ? 'private, no-store' : 'public, max-age=31536000, immutable',
    });
    ctx.res.end(buffer);
  }

  // ==========================================================================
  // Delete
  // ==========================================================================

  async delete(ctx: RequestContext): Promise<void> {
    const storedName = ctx.params.name;
    const record = await this.subsystem.metadata.findByStoredName(storedName);
    if (!record) {
      // Idempotent, matching WF-004's original behavior.
      sendJSON(ctx.res, 200, {});
      return;
    }
    if ((record.private || record.ACL) && !canAccessRecord(ctx.principal, record, 'write')) {
      throw new HttpError(403, 'You cannot delete this file.', 119);
    }

    // Blob, row and cached thumbnails — the success criterion "a replaced
    // file invalidates its cached thumbnails": a replace in this wire protocol
    // is delete-then-reupload (there is no in-place "replace this stored
    // name"), and the reupload gets a NEW hash (different bytes) or a brand-new
    // storedName+key (identical bytes) — either way the OLD cache entries are
    // for content nothing points at anymore once this delete completes.
    // BMG-011: the admin page's delete shares this implementation.
    await this.subsystem.deleteStored(record);

    sendJSON(ctx.res, 200, {});
  }
}

/**
 * P112-OWN023-NORANGE — one `Range: bytes=…` against a file of `size` bytes: the bytes it names (the end clamped to
 * the file), `'unsatisfiable'` when it starts past the end, or null when there is no range this answers: none, another
 * unit, several ranges, or a malformed one. A null serves the whole file, which RFC 9110 allows for all of those.
 */
export function parseByteRange(header: string | string[] | undefined, size: number): ByteRange | 'unsatisfiable' | null {
  if (typeof header !== 'string') return null;
  const m = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(header);
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    // A suffix: the last n bytes.
    const n = Number(m[2]);
    if (n === 0 || size === 0) return 'unsatisfiable';
    return { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(m[1]);
  const end = m[2] === '' ? Infinity : Number(m[2]);
  if (end < start) return null;
  if (start >= size) return 'unsatisfiable';
  return { start, end: Math.min(end, size - 1) };
}
