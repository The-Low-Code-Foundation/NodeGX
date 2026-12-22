/**
 * P141 — signing in to a backend's `/mcp` from Claude: the pure parts.
 *
 * The backend is its own OAuth 2.1 authorization server for exactly one resource, its own MCP door. This module holds
 * what has no I/O in it: the token shapes, the scopes and what each opens, PKCE, the canonical resource, and the
 * redirect-URI rules. `ConnectorStore` owns the rows; `ConnectorRoutes` owns the HTTP.
 *
 * Ported from DBT's TASK-L172 (the Digital Bricks Training product's connector, proven against real claude.ai on
 * 2026-09-22): hashes at rest, short access tokens, rotating refresh tokens in a family that reuse revokes.
 *
 * "Connector" is the word throughout, not "oauth": this backend already has an `oauth/` route family and an
 * `auth/oidc.ts` that point the OTHER way (the backend as a client of Google or GitHub). Two `oauth` families in
 * opposite directions is a reading error waiting to be made (DBT's recorded deviation, for the same reason).
 *
 * @module nodegx-backend/connector/model
 */

import * as crypto from 'crypto';

/** An access token's prefix: so `resolvePrincipal` dispatches on shape, and a value found in a log names its kind. */
export const ACCESS_PREFIX = 'ngxoa_';
/** A refresh token's prefix. Never accepted as a Bearer. */
export const REFRESH_PREFIX = 'ngxor_';
/** An authorization code's prefix. */
export const CODE_PREFIX = 'ngxoc_';
/** A DCR client id's prefix (a CIMD client id is its URL). */
export const CLIENT_PREFIX = 'ngxcl_';

/** One hour: the spec's "short-lived", and DBT's measured choice. */
export const ACCESS_TTL_MS = 60 * 60 * 1000;
/** Ten minutes from consent to redemption: a redirect and one POST, with room for a slow phone. */
export const CODE_TTL_MS = 10 * 60 * 1000;
/** The default refresh lifetime, when the Sign-in page's idle days cannot be read. */
export const DEFAULT_REFRESH_DAYS = 30;

/** The path the MCP door lives at; the resource identifier is the origin plus this. */
export const MCP_PATH = '/mcp';

/** The scopes a connection may hold, in the order the consent page shows them. */
export const SCOPES = ['mcp:read', 'mcp:write', 'mcp:functions'] as const;
export type ConnectorScope = (typeof SCOPES)[number];

/**
 * What each scope opens, as the API-key scopes the tool surface already reads (FED-005). A connection is a bound key
 * in everything but its storage: these scopes, AND the signed-in person's own rules (`actsAs`), never the union.
 */
export const SCOPE_GRANTS: Record<ConnectorScope, string> = {
  'mcp:read': 'classes:read',
  'mcp:write': 'classes:write',
  'mcp:functions': 'functions:*'
};

/** The consent page's sentence for each scope: plain words, what the app could then do as you. */
export const SCOPE_WORDS: Record<ConnectorScope, string> = {
  'mcp:read': 'Read the records you can read',
  'mcp:write': 'Add and change records, as you, only where the app\'s owner has opened it to assistants',
  'mcp:functions': "Run this app's functions and workflows, as you, only those its owner has opened to assistants"
};

export function isScope(value: string): value is ConnectorScope {
  return (SCOPES as readonly string[]).includes(value);
}

/**
 * The scopes a request asked for, as this server reads them. Unknown scopes are dropped, not refused (RFC 6749 §3.3:
 * the server may issue fewer than asked); `offline_access` is understood and grants nothing extra here, because every
 * connection gets a refresh token. Nothing asked → everything, which is what a client that read no `scope` from us
 * expects (the spec's fallback is "all of `scopes_supported`").
 */
export function requestedScopes(raw: string | undefined | null): ConnectorScope[] {
  const asked = String(raw || '')
    .split(/\s+/)
    .filter(Boolean);
  if (asked.length === 0) return [...SCOPES];
  const known = SCOPES.filter((s) => asked.includes(s));
  // A client that asked only for things we do not know (or only offline_access) asked for nothing we can name; give
  // it the default rather than an empty grant it can do nothing with. The person still sees and trims it.
  return known.length ? known : [...SCOPES];
}

/** The API-key scopes a connection's grant opens. */
export function keyScopesFor(scopes: readonly string[]): string[] {
  return scopes.filter(isScope).map((s) => SCOPE_GRANTS[s]);
}

/** 32 random bytes, base64url, behind a prefix. */
export function mintSecret(prefix: string): string {
  return prefix + crypto.randomBytes(32).toString('base64url');
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/** PKCE S256 (RFC 7636 §4.6): base64url(sha256(verifier)) === challenge, compared in constant time. */
export function pkceMatches(verifier: string, challenge: string): boolean {
  // RFC 7636 §4.1: 43–128 characters of the unreserved set. A verifier outside it never matches.
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  const computed = crypto.createHash('sha256').update(verifier).digest('base64url');
  const a = Buffer.from(computed);
  const b = Buffer.from(challenge);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** A challenge as RFC 7636 shapes one for S256: 43 base64url characters. */
export function isS256Challenge(challenge: string): boolean {
  return /^[A-Za-z0-9\-_]{43}$/.test(challenge);
}

/**
 * The canonical URI of this backend's MCP door (the spec's resource identifier): the origin, lower-cased scheme and
 * host, plus `/mcp`, no trailing slash.
 */
export function canonicalResource(origin: string): string {
  const u = new URL(origin);
  return `${u.protocol.toLowerCase()}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, '')}${MCP_PATH}`;
}

/**
 * Does a client's `resource` name this door? Absent is taken as ours (the 2025-03-26 spec did not send it, and a
 * generic client may not: DBT's recorded deviation). Present, it must be this door, compared after the spec's own
 * normalisation (case of scheme and host; one trailing slash).
 */
export function resourceIsOurs(asked: string | undefined | null, canonical: string): boolean {
  if (asked === undefined || asked === null || asked === '') return true;
  let u: URL;
  try {
    u = new URL(asked);
  } catch {
    return false;
  }
  if (u.hash || u.search) return false;
  const normal = `${u.protocol.toLowerCase()}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, '')}`;
  return normal === canonical;
}

/**
 * Is this a redirect URI the spec lets a client register: `https`, or `http` on a loopback host (a desktop client or
 * MCP Inspector)? Custom schemes are refused: Claude uses https, and a native-app scheme is a phishing surface this
 * backend has no way to vet.
 */
export function redirectUriAllowed(value: string): boolean {
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return false;
  }
  if (u.hash) return false;
  if (u.protocol === 'https:') return true;
  if (u.protocol === 'http:') return isLoopbackHost(u.hostname);
  return false;
}

export function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h.endsWith('.localhost') || h === '::1' || /^127(\.\d{1,3}){3}$/.test(h);
}

/** Every redirect URI a client lists points back at this computer: the consent page warns (the spec's SHOULD). */
export function onlyLoopback(uris: readonly string[]): boolean {
  return uris.length > 0 && uris.every((u) => {
    try {
      return isLoopbackHost(new URL(u).hostname);
    } catch {
      return false;
    }
  });
}

/** A URL-shaped client id (a Client ID Metadata Document): https with a path. */
export function isMetadataClientId(clientId: string): boolean {
  try {
    const u = new URL(clientId);
    return u.protocol === 'https:' && u.pathname.length > 1;
  } catch {
    return false;
  }
}
