/**
 * P143 NCB-003 — a sign-in carried in a cookie the page's script cannot read.
 *
 * By default a sign-in answers with its token and the app's client sends it back in `X-Parse-Session-Token`. The
 * token then lives where the page's script can read it (the client keeps it in local storage), so a script injected
 * into the page can take it away. With the sign-in setting `sessions.carry: "cookie"`, every door that signs a person
 * in (password, sign-up, guest, e-mailed code, magic link, provider) instead:
 *
 *   - sets the token in `__Host-nodegx-session`: `HttpOnly` (no script reads it), `Secure`, `SameSite=Strict` (no
 *     other site's page sends it), `Path=/` and no domain (only this exact host);
 *   - answers with a marker in the token's place, `cookie:` and random letters, which is worth nothing on its own.
 *
 * The app's client needs no change: it keeps the marker and sends it back in the header as it would a token. At the
 * request's entry (`liftSessionCookie`) a marker in the header is swapped for the cookie's token, so every reader of
 * the header (the access check, `/users/me`, sign-out, the guest upgrade) works as before. The cookie is honoured only
 * beside a marker: a form another site posts can carry neither the header nor (SameSite=Strict) the cookie, so this
 * adds no cross-site request forgery.
 *
 * ⚠️ The page and the backend must answer on one host for the browser to send the cookie: a NodeGX app deployed with
 * its backend (the Cloudflare deploy's front Worker, or `nodegx-backend` serving the app) is. A page on another host
 * keeps the header.
 *
 * @module nodegx-backend/auth/sessionCookie
 */

import * as crypto from 'crypto';
import type * as http from 'http';

export type SessionCarry = 'header' | 'cookie';
export const SESSION_CARRIES: readonly SessionCarry[] = ['header', 'cookie'];

export const SESSION_COOKIE = '__Host-nodegx-session';
const MARKER = 'cookie:';
const HEADER = 'x-parse-session-token';
/** Where the entry keeps the marker it swapped out, so a door that echoes the header echoes the marker. */
const MARKER_KEY = Symbol.for('nodegx.sessionMarker');

/** A token handed to the person in a cookie: the marker answered in its place. */
export function newSessionMarker(): string {
  return MARKER + crypto.randomBytes(12).toString('hex');
}

export function isSessionMarker(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(MARKER);
}

/** The `Set-Cookie` value that keeps a token (or, with `clear`, forgets it). */
export function sessionCookie(token: string, maxAgeSeconds: number, clear = false): string {
  return `${SESSION_COOKIE}=${clear ? '' : encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${clear ? 0 : Math.max(0, Math.floor(maxAgeSeconds))}`;
}

/** One cookie by name from a `Cookie` header, or ''. */
export function readCookie(header: string | undefined, name: string): string {
  for (const part of (header || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1 || part.slice(0, eq).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return '';
    }
  }
  return '';
}

/** Add a `Set-Cookie` to the response without dropping one already set. */
export function appendSetCookie(res: http.ServerResponse, value: string): void {
  const had = res.getHeader('Set-Cookie');
  const list = had === undefined ? [] : Array.isArray(had) ? had.map(String) : [String(had)];
  res.setHeader('Set-Cookie', [...list, value]);
}

/**
 * At the request's entry: a marker in the session header is swapped for the cookie's token. No cookie, no session
 * (the header is removed, so the request is anonymous and a door that needs a session answers 209 as for any ended
 * one). Anything else in the header, and a cookie with no marker beside it, is left as it is.
 */
export function liftSessionCookie(req: http.IncomingMessage): void {
  const sent = req.headers[HEADER];
  if (!isSessionMarker(sent)) return;
  (req as unknown as Record<symbol, string>)[MARKER_KEY] = sent;
  const token = readCookie(req.headers.cookie, SESSION_COOKIE);
  if (token) req.headers[HEADER] = token;
  else delete req.headers[HEADER];
}

/** The marker this request came with, if it came with one. */
export function sessionMarkerOf(req: http.IncomingMessage): string | undefined {
  return (req as unknown as Record<symbol, string | undefined>)[MARKER_KEY];
}
