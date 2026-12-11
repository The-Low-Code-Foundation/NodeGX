/**
 * P141 — Client ID Metadata Documents: a client whose `client_id` is an https URL, fetched and checked.
 *
 * This is how Claude identifies itself by default ("Claude's OAuth client (CIMD)"), and the spec's SHOULD for an
 * authorization server. The AS fetches a URL a stranger chose, so the fetch is the dangerous part (the spec's SSRF
 * note) and is fenced here:
 *
 *   - `https` only, with a path, no credentials in the URL, and no port but 443;
 *   - the host is never an IP literal, `localhost`, or a name that resolves to a private, loopback or link-local
 *     address (resolved first where the runtime can: Node; a Worker cannot reach a private network anyway);
 *   - no redirects followed, a 5 s timeout, a 16 KB cap on the body;
 *   - the document must be a JSON object whose `client_id` is the URL, byte for byte, with `client_name` and a
 *     non-empty `redirect_uris` of allowed URIs (the spec's three MUSTs).
 *
 * A document is cached in memory for its `max-age`, at most an hour and at least a minute. A process restart forgets
 * it, which costs one fetch.
 *
 * @module nodegx-backend/connector/clientMetadata
 */

import { isMetadataClientId, redirectUriAllowed } from './model';

export interface ClientMetadata {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  clientUri?: string;
}

/** What the fetch is given, so a test can serve a document without the network. */
export type MetadataFetch = (url: string, init: { signal: AbortSignal; redirect: 'manual'; headers: Record<string, string> }) => Promise<Response>;

const MAX_BYTES = 16 * 1024;
const TIMEOUT_MS = 5000;
const MAX_CACHE_MS = 60 * 60 * 1000;
const MIN_CACHE_MS = 60 * 1000;

export class ClientMetadataError extends Error {}

export class ClientMetadataFetcher {
  private readonly cache = new Map<string, { doc: ClientMetadata; until: number }>();

  constructor(
    private readonly fetchImpl: MetadataFetch = (url, init) => fetch(url, init),
    /** Whether to resolve the host and refuse a private address first. Off only in a test that serves a fake host. */
    private readonly checkAddresses = true
  ) {}

  async get(clientId: string): Promise<ClientMetadata> {
    const cached = this.cache.get(clientId);
    if (cached && cached.until > Date.now()) return cached.doc;

    const url = this.assertFetchable(clientId);
    if (this.checkAddresses) await assertPublicHost(url.hostname);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let res: Response;
    try {
      res = await this.fetchImpl(clientId, { signal: controller.signal, redirect: 'manual', headers: { accept: 'application/json' } });
    } catch (e) {
      throw new ClientMetadataError(`The app's description at ${clientId} could not be fetched (${e instanceof Error ? e.message : String(e)}).`);
    } finally {
      clearTimeout(timer);
    }
    if (res.status !== 200) throw new ClientMetadataError(`The app's description at ${clientId} answered ${res.status}, not 200.`);
    const text = await readCapped(res);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ClientMetadataError(`The app's description at ${clientId} is not JSON.`);
    }
    const doc = validate(parsed, clientId);
    this.cache.set(clientId, { doc, until: Date.now() + cacheMs(res.headers.get('cache-control')) });
    return doc;
  }

  private assertFetchable(clientId: string): URL {
    if (!isMetadataClientId(clientId)) throw new ClientMetadataError('A URL client_id must be an https URL with a path.');
    const url = new URL(clientId);
    if (url.username || url.password) throw new ClientMetadataError('A URL client_id may not carry credentials.');
    if (url.port && url.port !== '443') throw new ClientMetadataError('A URL client_id must be on port 443.');
    if (url.hash) throw new ClientMetadataError('A URL client_id may not carry a fragment.');
    const host = url.hostname.toLowerCase();
    if (isIpLiteral(host) || host === 'localhost' || host.endsWith('.localhost') || !host.includes('.')) {
      throw new ClientMetadataError(`A URL client_id must name a public host, not "${host}".`);
    }
    return url;
  }
}

function validate(parsed: unknown, clientId: string): ClientMetadata {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ClientMetadataError(`The app's description at ${clientId} is not a JSON object.`);
  }
  const d = parsed as Record<string, unknown>;
  if (d.client_id !== clientId) {
    throw new ClientMetadataError(`The app's description at ${clientId} names another client_id.`);
  }
  const name = typeof d.client_name === 'string' ? d.client_name.trim() : '';
  if (!name) throw new ClientMetadataError(`The app's description at ${clientId} has no client_name.`);
  const uris = Array.isArray(d.redirect_uris) ? d.redirect_uris.filter((u): u is string => typeof u === 'string') : [];
  if (uris.length === 0) throw new ClientMetadataError(`The app's description at ${clientId} lists no redirect_uris.`);
  if (!uris.every(redirectUriAllowed)) {
    throw new ClientMetadataError(`The app's description at ${clientId} lists a redirect URI that is neither https nor this computer.`);
  }
  // A public client: this server issues no secret and accepts none, so a document asking for one is refused rather
  // than half-honoured.
  const method = d.token_endpoint_auth_method;
  if (method !== undefined && method !== 'none') {
    throw new ClientMetadataError(`The app's description at ${clientId} asks for "${String(method)}" token authentication; only "none" (a public client) is supported.`);
  }
  return {
    clientId,
    clientName: name.slice(0, 100),
    redirectUris: uris,
    ...(typeof d.client_uri === 'string' ? { clientUri: d.client_uri } : {})
  };
}

async function readCapped(res: Response): Promise<string> {
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > MAX_BYTES) throw new ClientMetadataError('The app\'s description is larger than 16 KB.');
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > MAX_BYTES) throw new ClientMetadataError('The app\'s description is larger than 16 KB.');
  return new TextDecoder().decode(buf);
}

function cacheMs(cacheControl: string | null): number {
  const m = /max-age=(\d+)/i.exec(cacheControl || '');
  const asked = m ? Number(m[1]) * 1000 : MAX_CACHE_MS;
  if (/no-store|no-cache/i.test(cacheControl || '')) return MIN_CACHE_MS;
  return Math.max(MIN_CACHE_MS, Math.min(MAX_CACHE_MS, asked));
}

function isIpLiteral(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':') || host.startsWith('[');
}

/** Private, loopback, link-local, CGNAT, unspecified and unique-local ranges, v4 and v6. */
export function isPrivateAddress(address: string): boolean {
  const a = address.toLowerCase();
  if (a.includes(':')) {
    if (a === '::1' || a === '::') return true;
    if (a.startsWith('fe80:') || a.startsWith('fc') || a.startsWith('fd')) return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
    return mapped ? isPrivateAddress(mapped[1]) : false;
  }
  const p = a.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n))) return true;
  return (
    p[0] === 10 ||
    p[0] === 127 ||
    p[0] === 0 ||
    (p[0] === 169 && p[1] === 254) ||
    (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 192 && p[1] === 168) ||
    (p[0] === 100 && p[1] >= 64 && p[1] <= 127) ||
    p[0] >= 224
  );
}

/**
 * Resolve the host and refuse a private address. Where the runtime has no resolver (a Worker), the check is skipped:
 * a Worker's fetch does not reach a private network, which is the property being protected.
 */
async function assertPublicHost(hostname: string): Promise<void> {
  let lookup: ((host: string, opts: { all: true }) => Promise<{ address: string }[]>) | null = null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    lookup = require('dns').promises.lookup;
  } catch {
    return;
  }
  let addresses: { address: string }[];
  try {
    addresses = await (lookup as NonNullable<typeof lookup>)(hostname, { all: true });
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e && (e as { code?: string }).code === 'ERR_NOT_IMPLEMENTED') return;
    throw new ClientMetadataError(`The host of the URL client_id, ${hostname}, could not be resolved.`);
  }
  if (addresses.some((r) => isPrivateAddress(r.address))) {
    throw new ClientMetadataError(`The host of the URL client_id, ${hostname}, is a private address.`);
  }
}
