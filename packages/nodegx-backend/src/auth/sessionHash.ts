/**
 * P143 NCB-003 — a session's token is kept as a hash, never as itself.
 *
 * Before this a `_Session` row held its token in plain text, so anyone who could read the table (a backup, an export,
 * a copy of the database, the Durable Object's storage) held a working sign-in for every person on the backend. Now a
 * row holds `h:` + the SHA-256 of the token, and the token itself exists only with the person it was handed to.
 *
 * **Where it is done: the facade's one call into the adapter** (`AdapterFacade.call`), for the `_Session` collection
 * only. Every writer goes through it — `Sessions.mint`, the acting session a bound key's function run is shown, the
 * cloud runtime's `Users.impersonate()` over `/classes/_Session`, a restore — and so does every lookup by token. A
 * writer added later cannot forget.
 *
 *   - **A write** stores the hash. A value that is already a hash (`h:` and 64 hex digits) is kept as it is, which is
 *     what a restore or an import of hashed rows needs; it gains a caller nothing, since it is not a token.
 *   - **A lookup** (`where: {sessionToken: …}`, plain or `$eq`/`$in`/`$ne`/`$nin`) hashes what it is given, always, even a
 *     value that looks like a hash. So a hash read from a stolen copy of the table is not a token: sent back as one,
 *     it is hashed again and matches nothing.
 *   - **A row read back** carries the hash. Nothing hands a stored token back to anyone (the doors that sign a person
 *     in answer with the token they minted, which they still hold).
 *
 * Rows written before this are plain text. `Sessions.settle()` rewrites them on start, so nobody is signed out by the
 * deploy that brings it in; until it has, `Sessions.resolve` also finds a plain row by its token (`legacyLookup`).
 *
 * @module nodegx-backend/auth/sessionHash
 */

import * as crypto from 'crypto';

export const SESSION_COLLECTION = '_Session';
const PREFIX = 'h:';
const HASHED = /^h:[0-9a-f]{64}$/;

/** True when a stored value is already a hash, not a token. */
export function isHashedSessionToken(value: unknown): value is string {
  return typeof value === 'string' && HASHED.test(value);
}

/** The form a token is kept in. Always hashes: a lookup is never answered by the hash itself. */
export function hashSessionToken(token: string): string {
  return PREFIX + crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

/** What a write stores: the hash of a token, or a hash kept as it is. */
function atRest(value: unknown): unknown {
  if (typeof value !== 'string' || value === '' || isHashedSessionToken(value)) return value;
  return hashSessionToken(value);
}

/** What a lookup asks for: the hash of every token it names. */
function lookup(value: unknown): unknown {
  if (typeof value === 'string') return hashSessionToken(value);
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const out: Record<string, unknown> = { ...(value as Record<string, unknown>) };
    for (const op of ['$eq', '$ne', 'equalTo', 'notEqualTo']) if (typeof out[op] === 'string') out[op] = hashSessionToken(out[op] as string);
    for (const op of ['$in', '$nin', 'containedIn', 'notContainedIn']) {
      if (Array.isArray(out[op])) out[op] = (out[op] as unknown[]).map((v) => (typeof v === 'string' ? hashSessionToken(v) : v));
    }
    return out;
  }
  return value;
}

/** A `where` with every `sessionToken` it names hashed, through `$and`/`$or`/`$nor` too. */
function hashWhere(where: unknown): unknown {
  if (!where || typeof where !== 'object') return where;
  if (Array.isArray(where)) return where.map(hashWhere);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(where as Record<string, unknown>)) {
    if (key === 'sessionToken') out[key] = lookup(value);
    else if (key === '$and' || key === '$or' || key === '$nor' || key === 'and' || key === 'or') out[key] = hashWhere(value);
    else out[key] = value;
  }
  return out;
}

/**
 * The adapter call's options with `_Session`'s token kept as a hash. Any other collection is passed through untouched.
 * `data` (create, save), `rows` (a batch of `{data}`) and `where` are the shapes a call carries a token in.
 */
export function sessionTokensAtRest(options: Record<string, unknown>): Record<string, unknown> {
  if (options.collection !== SESSION_COLLECTION) return options;
  let out = options;
  const data = options.data as Record<string, unknown> | undefined;
  if (data && typeof data === 'object' && 'sessionToken' in data) {
    out = { ...out, data: { ...data, sessionToken: atRest(data.sessionToken) } };
  }
  if (Array.isArray(options.rows)) {
    out = {
      ...out,
      rows: (options.rows as Array<Record<string, unknown>>).map((row) => {
        const d = row?.data as Record<string, unknown> | undefined;
        return d && 'sessionToken' in d ? { ...row, data: { ...d, sessionToken: atRest(d.sessionToken) } } : row;
      })
    };
  }
  if (options.where) out = { ...out, where: hashWhere(options.where) };
  return out;
}
