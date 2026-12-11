/**
 * P141 — the single owner of the connector's rows: who registered, which codes are out, which connections are live.
 *
 * Four system collections, made beside `_ApiKey` (`ensureConnectorTables`, called from `service.ts`):
 *
 *   _McpClient      a client registered by DCR (RFC 7591): its id, name, exact redirect URIs. A CIMD client has no row:
 *                   its URL is its id and its document is fetched (clientMetadata.ts).
 *   _McpCode        an authorization code, hashed: who allowed it, for which client, redirect, challenge, resource and
 *                   scopes; ten minutes; spent once.
 *   _McpConnection  one per "Allow": the person, the app (name and redirect host as they were shown), what it may do,
 *                   when it was last used, whether it was ended. What the dashboard lists and what revocation ends.
 *   _McpToken       one per access/refresh pair. A refresh mints the next pair and marks this one rotated; presenting a
 *                   rotated refresh token again ends the connection (OAuth 2.1 §4.3.1, reuse detection).
 *
 * Every secret is stored as its SHA-256, never itself (the `_EmailToken` / `_ApiKey` idiom). There is no pepper and
 * no new secret: an access token lives an hour in the client's own store and a refresh token is never shown to a
 * person (DBT TASK-L172 §3's reasoning, which holds here).
 *
 * Times are epoch milliseconds in Number columns: one reading, on every engine.
 *
 * ## One use, under a lock
 *
 * A code must be redeemed once and a refresh token rotated once even when two requests race. The record store has no
 * conditional UPDATE, so each is done under a per-key lock in this process: correct because a backend is one process
 * on Node and one Durable Object on Cloudflare (the scheduler's stated assumption). A backend run as several processes
 * over one Postgres would need the adapter's conditional write; recorded in the phase notes, not built.
 *
 * @module nodegx-backend/connector/ConnectorStore
 */

import type { IStorageFacade } from '@noodl/backend-contract';
import {
  ACCESS_PREFIX,
  ACCESS_TTL_MS,
  CLIENT_PREFIX,
  CODE_PREFIX,
  CODE_TTL_MS,
  REFRESH_PREFIX,
  isScope,
  mintSecret,
  sha256,
  type ConnectorScope
} from './model';

export const CLIENT_TABLE = '_McpClient';
export const CODE_TABLE = '_McpCode';
export const CONNECTION_TABLE = '_McpConnection';
export const TOKEN_TABLE = '_McpToken';

/** The schema surface `ensureConnectorTables` needs (SchemaManager's). */
interface SchemaLike {
  createTable(def: { name: string; columns: { name: string; type: string }[] }): unknown;
}

export function ensureConnectorTables(sm: SchemaLike): void {
  sm.createTable({
    name: CLIENT_TABLE,
    columns: [
      { name: 'clientId', type: 'String' },
      { name: 'clientName', type: 'String' },
      { name: 'redirectUris', type: 'Array' },
      { name: 'lastUsedMs', type: 'Number' }
    ]
  });
  sm.createTable({
    name: CODE_TABLE,
    columns: [
      { name: 'codeHash', type: 'String' },
      { name: 'clientId', type: 'String' },
      { name: 'clientName', type: 'String' },
      { name: 'userId', type: 'String' },
      { name: 'redirectUri', type: 'String' },
      { name: 'codeChallenge', type: 'String' },
      { name: 'resource', type: 'String' },
      { name: 'scopes', type: 'Array' },
      { name: 'expiresMs', type: 'Number' },
      { name: 'consumedMs', type: 'Number' },
      // The connection the code became, so a second redemption can end it.
      { name: 'connectionId', type: 'String' }
    ]
  });
  sm.createTable({
    name: CONNECTION_TABLE,
    columns: [
      { name: 'userId', type: 'String' },
      { name: 'clientId', type: 'String' },
      { name: 'clientName', type: 'String' },
      { name: 'redirectHost', type: 'String' },
      { name: 'resource', type: 'String' },
      { name: 'scopes', type: 'Array' },
      { name: 'lastUsedMs', type: 'Number' },
      { name: 'revokedMs', type: 'Number' },
      { name: 'revokedWhy', type: 'String' }
    ]
  });
  sm.createTable({
    name: TOKEN_TABLE,
    columns: [
      { name: 'connectionId', type: 'String' },
      { name: 'accessHash', type: 'String' },
      { name: 'refreshHash', type: 'String' },
      { name: 'accessExpiresMs', type: 'Number' },
      { name: 'refreshExpiresMs', type: 'Number' },
      { name: 'rotatedMs', type: 'Number' }
    ]
  });
}

export interface RegisteredClient {
  clientId: string;
  clientName: string;
  redirectUris: string[];
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scopes: ConnectorScope[];
  connectionId: string;
}

/** A live access token, resolved: whom it is, for which connection, allowed what. */
export interface ResolvedAccess {
  connectionId: string;
  userId: string;
  clientId: string;
  clientName: string;
  resource: string;
  scopes: ConnectorScope[];
}

export interface ConnectionRow {
  id: string;
  userId: string;
  clientId: string;
  clientName: string;
  redirectHost: string;
  scopes: ConnectorScope[];
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  revokedWhy: string | null;
}

/** Why a token request was refused, as the token endpoint's `error` (RFC 6749 §5.2). Never which check failed. */
export class GrantError extends Error {
  constructor(readonly error: 'invalid_grant' | 'invalid_client' | 'invalid_request' | 'invalid_target') {
    super(error);
  }
}

export class ConnectorStore {
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(
    private readonly facade: IStorageFacade,
    /** The refresh lifetime, read per use: the Sign-in page's idle days (decision 8). */
    private readonly refreshMs: () => number
  ) {}

  // ==========================================================================
  // Clients (DCR)
  // ==========================================================================

  async registerClient(clientName: string, redirectUris: string[]): Promise<RegisteredClient> {
    const clientId = mintSecret(CLIENT_PREFIX).slice(0, CLIENT_PREFIX.length + 32);
    await this.facade.rawCreate(CLIENT_TABLE, { clientId, clientName, redirectUris, lastUsedMs: Date.now() });
    return { clientId, clientName, redirectUris };
  }

  async findClient(clientId: string): Promise<RegisteredClient | null> {
    if (!clientId.startsWith(CLIENT_PREFIX)) return null;
    const { results } = await this.facade.rawQuery(CLIENT_TABLE, { where: { clientId }, limit: 1 });
    const row = results[0];
    if (!row) return null;
    return {
      clientId,
      clientName: String(row.clientName || ''),
      redirectUris: Array.isArray(row.redirectUris) ? (row.redirectUris as unknown[]).map(String) : []
    };
  }

  /**
   * Registrations nobody used: DCR is unauthenticated by design, so a registration that never became a connection is
   * removed a day later. Called on each registration; cheap (one query over a small table).
   */
  async pruneIdleClients(now = Date.now()): Promise<number> {
    const { results } = await this.facade.rawQueryAll(CLIENT_TABLE, {});
    let removed = 0;
    for (const row of results) {
      if (Number(row.lastUsedMs || 0) > now - 24 * 60 * 60 * 1000) continue;
      const live = await this.facade.rawCount(CONNECTION_TABLE, { clientId: row.clientId });
      if (live > 0) continue;
      await this.facade.rawDelete(CLIENT_TABLE, row.objectId as string);
      removed++;
    }
    return removed;
  }

  // ==========================================================================
  // Codes
  // ==========================================================================

  /** Only the consent POST calls this (the GET never issues: DBT L122's rule). */
  async issueCode(input: {
    clientId: string;
    clientName: string;
    userId: string;
    redirectUri: string;
    codeChallenge: string;
    resource: string;
    scopes: ConnectorScope[];
  }): Promise<string> {
    const code = mintSecret(CODE_PREFIX);
    const now = Date.now();
    await this.facade.rawCreate(CODE_TABLE, { ...input, codeHash: sha256(code), expiresMs: now + CODE_TTL_MS, consumedMs: 0 });
    void this.pruneCodes(now).catch(() => undefined);
    return code;
  }

  /**
   * Redeem a code for the first pair of a new connection. Every check is made, then the code is spent, under one lock;
   * a failure says `invalid_grant` and nothing else. A code presented a second time is refused AND ends the connection
   * the first redemption made (OAuth 2.1 §4.1.3: a reused code means it leaked).
   */
  async redeemCode(input: {
    code: string;
    clientId: string;
    redirectUri: string;
    codeVerifier: string;
    resource: string;
    verify: (verifier: string, challenge: string) => boolean;
    redirectHost: string;
  }): Promise<IssuedTokens> {
    const hash = sha256(input.code);
    return this.locked(`code:${hash}`, async () => {
      const { results } = await this.facade.rawQuery(CODE_TABLE, { where: { codeHash: hash }, limit: 1 });
      const row = results[0];
      if (!row) throw new GrantError('invalid_grant');
      if (Number(row.consumedMs || 0) > 0) {
        const connectionId = typeof row.connectionId === 'string' ? row.connectionId : '';
        if (connectionId) await this.revoke(connectionId, 'code-reused');
        throw new GrantError('invalid_grant');
      }
      const ok =
        Number(row.expiresMs) > Date.now() &&
        row.clientId === input.clientId &&
        row.redirectUri === input.redirectUri &&
        row.resource === input.resource &&
        input.verify(input.codeVerifier, String(row.codeChallenge));
      // Spent whether or not the checks passed: a code that met a wrong verifier has been seen by someone guessing.
      await this.facade.rawSave(CODE_TABLE, row.objectId as string, { consumedMs: Date.now() });
      if (!ok) throw new GrantError('invalid_grant');

      const scopes = toScopes(row.scopes);
      const connection = await this.facade.rawCreate(CONNECTION_TABLE, {
        userId: row.userId,
        clientId: row.clientId,
        clientName: row.clientName,
        redirectHost: input.redirectHost,
        resource: row.resource,
        scopes,
        lastUsedMs: Date.now(),
        revokedMs: 0
      });
      const connectionId = connection.objectId as string;
      await this.facade.rawSave(CODE_TABLE, row.objectId as string, { connectionId });
      await this.touchClient(String(row.clientId));
      return this.mintPair(connectionId, scopes);
    });
  }

  // ==========================================================================
  // Refresh
  // ==========================================================================

  /**
   * Rotate. The presented refresh token must be live and this client's; it is marked rotated and a new pair issued in
   * the same connection. A rotated one presented again ends the connection: either the client lost track, or someone
   * else holds a copy, and this server cannot tell which.
   */
  async refresh(input: { refreshToken: string; clientId: string; resource: string | null }): Promise<IssuedTokens> {
    if (!input.refreshToken.startsWith(REFRESH_PREFIX)) throw new GrantError('invalid_grant');
    const hash = sha256(input.refreshToken);
    return this.locked(`refresh:${hash}`, async () => {
      const { results } = await this.facade.rawQuery(TOKEN_TABLE, { where: { refreshHash: hash }, limit: 1 });
      const token = results[0];
      if (!token) throw new GrantError('invalid_grant');
      const connection = await this.connection(String(token.connectionId));
      if (!connection || Number(connection.revokedMs || 0) > 0) throw new GrantError('invalid_grant');
      if (Number(token.rotatedMs || 0) > 0) {
        await this.revoke(String(token.connectionId), 'refresh-reused');
        throw new GrantError('invalid_grant');
      }
      if (connection.clientId !== input.clientId) throw new GrantError('invalid_grant');
      if (input.resource !== null && input.resource !== connection.resource) throw new GrantError('invalid_target');
      if (Number(token.refreshExpiresMs) <= Date.now()) throw new GrantError('invalid_grant');
      await this.facade.rawSave(TOKEN_TABLE, token.objectId as string, { rotatedMs: Date.now() });
      const scopes = toScopes(connection.scopes);
      const pair = await this.mintPair(String(token.connectionId), scopes);
      void this.pruneTokens(String(token.connectionId)).catch(() => undefined);
      return pair;
    });
  }

  // ==========================================================================
  // Using an access token
  // ==========================================================================

  /**
   * The connection behind a live access token; `'stale'` for one this server issued that no longer works (expired,
   * rotated away, its connection ended); null for one it never issued.
   *
   * The difference is not told to the client (both are the same 401), but it decides whether the request counts
   * against the credential-failure budget (BAK-005, 10 per address per 5 minutes). Claude reaches a backend from
   * Anthropic's shared addresses, so an hour-old token presented once by each of eleven people would otherwise lock
   * every one of them out. A stale token is not a guess: only a holder of the real token can present its hash.
   */
  async resolveAccess(accessToken: string): Promise<ResolvedAccess | 'stale' | null> {
    if (!accessToken.startsWith(ACCESS_PREFIX)) return null;
    const { results } = await this.facade.rawQuery(TOKEN_TABLE, { where: { accessHash: sha256(accessToken) }, limit: 1 });
    const token = results[0];
    if (!token) return null;
    if (Number(token.rotatedMs || 0) > 0) return 'stale';
    if (Number(token.accessExpiresMs) <= Date.now()) return 'stale';
    const connection = await this.connection(String(token.connectionId));
    if (!connection || Number(connection.revokedMs || 0) > 0) return 'stale';
    // Advisory, like `_ApiKey.lastUsedAt`: never fails the request it describes. Written at most once a minute.
    if (Number(connection.lastUsedMs || 0) < Date.now() - 60_000) {
      void this.facade.rawSave(CONNECTION_TABLE, connection.objectId as string, { lastUsedMs: Date.now() }).catch(() => undefined);
    }
    return {
      connectionId: connection.objectId as string,
      userId: String(connection.userId),
      clientId: String(connection.clientId),
      clientName: String(connection.clientName || ''),
      resource: String(connection.resource || ''),
      scopes: toScopes(connection.scopes)
    };
  }

  // ==========================================================================
  // Revocation and listing
  // ==========================================================================

  /**
   * RFC 7009: a token (access or refresh) the client holds, ended with its whole connection. Unknown tokens are not an
   * error (§2.2: "invalid tokens do not cause an error response"). A token of another client is left alone.
   */
  async revokeToken(token: string, clientId: string | null): Promise<void> {
    const where = token.startsWith(ACCESS_PREFIX)
      ? { accessHash: sha256(token) }
      : token.startsWith(REFRESH_PREFIX)
        ? { refreshHash: sha256(token) }
        : null;
    if (!where) return;
    const { results } = await this.facade.rawQuery(TOKEN_TABLE, { where, limit: 1 });
    const row = results[0];
    if (!row) return;
    const connection = await this.connection(String(row.connectionId));
    if (!connection) return;
    if (clientId !== null && connection.clientId !== clientId) return;
    await this.revoke(String(row.connectionId), 'revoked-by-client');
  }

  /** End a connection: every token in it stops at once (the next `/mcp` call is 401). Idempotent. */
  async revoke(connectionId: string, why: string): Promise<boolean> {
    const row = await this.connection(connectionId);
    if (!row) return false;
    if (Number(row.revokedMs || 0) > 0) return true;
    await this.facade.rawSave(CONNECTION_TABLE, connectionId, { revokedMs: Date.now(), revokedWhy: why });
    return true;
  }

  /** Every connection, newest first; `userId` narrows to one person's. Never a hash. */
  async list(userId?: string): Promise<ConnectionRow[]> {
    const { results } = await this.facade.rawQueryAll(CONNECTION_TABLE, userId ? { where: { userId } } : {});
    const iso = (ms: unknown) => (Number(ms || 0) > 0 ? new Date(Number(ms)).toISOString() : null);
    return results
      .map((r) => ({
        id: r.objectId as string,
        userId: String(r.userId),
        clientId: String(r.clientId),
        clientName: String(r.clientName || ''),
        redirectHost: String(r.redirectHost || ''),
        scopes: toScopes(r.scopes),
        createdAt: typeof r.createdAt === 'string' ? r.createdAt : (r.createdAt as { iso?: string })?.iso || '',
        lastUsedAt: iso(r.lastUsedMs),
        revokedAt: iso(r.revokedMs),
        revokedWhy: typeof r.revokedWhy === 'string' && r.revokedWhy ? r.revokedWhy : null
      }))
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  }

  /** End every live connection a person has (an account disabled or deleted, or "sign out of every app"). */
  async revokeAllFor(userId: string, why: string): Promise<number> {
    let n = 0;
    for (const c of await this.list(userId)) {
      if (c.revokedAt) continue;
      await this.revoke(c.id, why);
      n++;
    }
    return n;
  }

  // ==========================================================================
  // Internals
  // ==========================================================================

  private async mintPair(connectionId: string, scopes: ConnectorScope[]): Promise<IssuedTokens> {
    const accessToken = mintSecret(ACCESS_PREFIX);
    const refreshToken = mintSecret(REFRESH_PREFIX);
    const now = Date.now();
    await this.facade.rawCreate(TOKEN_TABLE, {
      connectionId,
      accessHash: sha256(accessToken),
      refreshHash: sha256(refreshToken),
      accessExpiresMs: now + ACCESS_TTL_MS,
      refreshExpiresMs: now + this.refreshMs(),
      rotatedMs: 0
    });
    return { accessToken, refreshToken, expiresIn: Math.floor(ACCESS_TTL_MS / 1000), scopes, connectionId };
  }

  private async connection(id: string): Promise<Record<string, unknown> | null> {
    if (!id) return null;
    try {
      return await this.facade.rawFetch(CONNECTION_TABLE, id);
    } catch {
      return null;
    }
  }

  private async touchClient(clientId: string): Promise<void> {
    if (!clientId.startsWith(CLIENT_PREFIX)) return;
    const { results } = await this.facade.rawQuery(CLIENT_TABLE, { where: { clientId }, limit: 1 });
    if (results[0]) await this.facade.rawSave(CLIENT_TABLE, results[0].objectId as string, { lastUsedMs: Date.now() });
  }

  /** Codes past their ten minutes, spent or not: nothing reads them again. */
  private async pruneCodes(now: number): Promise<void> {
    const { results } = await this.facade.rawQueryAll(CODE_TABLE, {});
    for (const row of results) {
      if (Number(row.expiresMs) < now - CODE_TTL_MS) await this.facade.rawDelete(CODE_TABLE, row.objectId as string);
    }
  }

  /**
   * A connection's rotated pairs whose refresh time has passed: a spent refresh token is kept (to recognise its reuse)
   * only for as long as it could have been used.
   */
  private async pruneTokens(connectionId: string): Promise<void> {
    const { results } = await this.facade.rawQueryAll(TOKEN_TABLE, { where: { connectionId } });
    const now = Date.now();
    for (const row of results) {
      if (Number(row.rotatedMs || 0) > 0 && Number(row.refreshExpiresMs) < now) {
        await this.facade.rawDelete(TOKEN_TABLE, row.objectId as string);
      }
    }
  }

  private locked<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prior = this.locks.get(key) || Promise.resolve();
    const run = prior.then(fn, fn);
    const tail = run.catch(() => undefined);
    this.locks.set(key, tail);
    void tail.then(() => {
      if (this.locks.get(key) === tail) this.locks.delete(key);
    });
    return run;
  }
}

function toScopes(value: unknown): ConnectorScope[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? safeArray(value) : [];
  return list.map(String).filter(isScope);
}

function safeArray(text: string): unknown[] {
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
