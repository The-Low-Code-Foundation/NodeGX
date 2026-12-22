/**
 * P141 — the backend as its own OAuth 2.1 authorization server, for its own `/mcp`.
 *
 *   GET  /.well-known/oauth-protected-resource[/mcp]   RFC 9728: the resource, and who signs you in for it
 *   GET  /.well-known/oauth-authorization-server       RFC 8414: the endpoints below
 *   POST /connector/register                           RFC 7591 dynamic registration (a public client, no secret)
 *   GET  /connector/authorize                          sign in, then consent: issues nothing
 *   POST /connector/authorize                          the consent form: Allow → a code; Deny → access_denied
 *   POST /connector/session  { sessionToken }          the page's sign-in, kept in a cookie scoped to /connector
 *   POST /connector/sign-out                           "Not you?"
 *   POST /connector/token                              authorization_code / refresh_token
 *   POST /connector/revoke                             RFC 7009
 *   GET  /admin/connections, POST /admin/connections/:id/revoke      the backend manager's list
 *   GET  /users/me/connections, DELETE /users/me/connections/:id     a person's own
 *
 * The spec read for this (2025-11-25 and the 2026-07-28 draft) and what each MUST became is the table in
 * `dev-docs/tasks/phase-141-mcp-sign-in/README.md`.
 *
 * ## The order of the authorize checks
 *
 * A request naming an unknown client, or a redirect URI the client did not register, is answered on a PAGE and never
 * redirected: redirecting to an unverified URI is the open redirect RFC 6749 §4.1.2.1 forbids. Every later failure
 * (response type, PKCE, resource) is redirected back with `error`, `state` and `iss`, as the client expects.
 *
 * @module nodegx-backend/connector/ConnectorRoutes
 */

import * as crypto from 'crypto';
import type * as http from 'http';

import type { IStorageFacade } from '@noodl/backend-contract';
import type { AuthConfigState } from '../auth/AuthConfigState';
import type { Sessions } from '../auth/sessions';
import type { EmailConfigState } from '../email/EmailConfigState';
import type { RateLimiter } from '../ops/rate-limit';
import type { RateLimitPolicy } from '../ops/model';
import { logger } from '../ops/logger';
import { isAccountDisabled } from '../users/accountColumns';
import { HttpError, readRawBody, sendJSON } from '../server/http-util';
import { requestOrigin } from '../server/static-app';
import type { RequestContext } from '../server/HttpServer';
import { ClientMetadataError, ClientMetadataFetcher } from './clientMetadata';
import { consentPage, signInPage, stopPage, type OpenNow, type PageRequest } from './consentPage';
import { ConnectorStore, GrantError, type ConnectionRow } from './ConnectorStore';
import {
  SCOPES,
  canonicalResource,
  isMetadataClientId,
  isS256Challenge,
  isScope,
  onlyLoopback,
  pkceMatches,
  redirectUriAllowed,
  requestedScopes,
  resourceIsOurs,
  type ConnectorScope
} from './model';
import { isSessionMarker, readCookie, SESSION_COOKIE as APP_SESSION_COOKIE } from '../auth/sessionCookie';

const SESSION_COOKIE = 'nodegx_connect';
const COOKIE_PATH = '/connector';
const COOKIE_MAX_AGE_S = 60 * 60;

export interface ConnectorRoutesDeps {
  facade: IStorageFacade;
  store: ConnectorStore;
  sessions: Sessions;
  auth: AuthConfigState;
  emailConfig: EmailConfigState;
  limiter: RateLimiter;
  clientAddress: (req: http.IncomingMessage) => string;
  backendName: string;
  metadata?: ClientMetadataFetcher;
  /** P144 CHA-001: what a connection of this person's, allowed these scopes, would be offered now. */
  openNow: (userId: string, scopes: ConnectorScope[]) => Promise<OpenNow>;
}

interface Client {
  clientId: string;
  clientName: string;
  redirectUris: string[];
}

export class ConnectorRoutes {
  private readonly deps: ConnectorRoutesDeps;
  private readonly metadata: ClientMetadataFetcher;

  /**
   * Per address. ⚠️ Claude reaches a backend from Anthropic's SHARED addresses, so every Claude user of one backend
   * spends from one bucket here: the budgets are set for that, not for one client. Registration is unauthenticated
   * by design (an hour's 60, with a day's unused registrations pruned); the token endpoint is guarded by 256-bit
   * secrets, so its budget is against floods, not guessing. The page is the person's own browser.
   */
  private static readonly REGISTER_POLICY: RateLimitPolicy = { ratePerMinute: 1, burst: 60 };
  private static readonly TOKEN_POLICY: RateLimitPolicy = { ratePerMinute: 600, burst: 600 };
  private static readonly PAGE_POLICY: RateLimitPolicy = { ratePerMinute: 120, burst: 120 };

  constructor(deps: ConnectorRoutesDeps) {
    this.deps = deps;
    this.metadata = deps.metadata || new ClientMetadataFetcher();
  }

  // ==========================================================================
  // Where this backend is
  // ==========================================================================

  /**
   * The public origin: `baseUrl` when the operator set one (the ONE canonical origin setting, EmailConfigState), else
   * the address the request came in on (Host, and the proxy's proto and prefix). Unset on a fresh Worker, where the
   * request's own address is right.
   */
  origin(req: http.IncomingMessage): string {
    const configured = (this.deps.emailConfig.config.baseUrl || '').trim().replace(/\/+$/, '');
    return configured || requestOrigin(req).replace(/\/+$/, '');
  }

  resource(req: http.IncomingMessage): string {
    return canonicalResource(this.origin(req));
  }

  /** Where the protected-resource document is, for `WWW-Authenticate` (RFC 9728 §5.1: path inserted after the host). */
  resourceMetadataUrl(req: http.IncomingMessage): string {
    const u = new URL(this.resource(req));
    return `${u.origin}/.well-known/oauth-protected-resource${u.pathname}`;
  }

  /** The challenge every 401 on `/mcp` carries. */
  challenge(req: http.IncomingMessage): string {
    return `Bearer resource_metadata="${this.resourceMetadataUrl(req)}", scope="${SCOPES.join(' ')}"`;
  }

  // ==========================================================================
  // Metadata
  // ==========================================================================

  protectedResource(ctx: RequestContext): void {
    sendJSON(
      ctx.res,
      200,
      {
        resource: this.resource(ctx.req),
        authorization_servers: [this.origin(ctx.req)],
        scopes_supported: [...SCOPES],
        bearer_methods_supported: ['header'],
        resource_name: this.deps.backendName
      },
      { 'Cache-Control': 'public, max-age=300' }
    );
  }

  authorizationServer(ctx: RequestContext): void {
    const issuer = this.origin(ctx.req);
    sendJSON(
      ctx.res,
      200,
      {
        issuer,
        authorization_endpoint: `${issuer}/connector/authorize`,
        token_endpoint: `${issuer}/connector/token`,
        registration_endpoint: `${issuer}/connector/register`,
        revocation_endpoint: `${issuer}/connector/revoke`,
        response_types_supported: ['code'],
        response_modes_supported: ['query'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        revocation_endpoint_auth_methods_supported: ['none'],
        // `offline_access` is the AS's to list (Claude asks for it when it is here), never the resource's.
        scopes_supported: [...SCOPES, 'offline_access'],
        client_id_metadata_document_supported: true,
        authorization_response_iss_parameter_supported: true,
        service_documentation: 'https://nodegx.io'
      },
      { 'Cache-Control': 'public, max-age=300' }
    );
  }

  // ==========================================================================
  // Registration (RFC 7591)
  // ==========================================================================

  async register(ctx: RequestContext): Promise<void> {
    this.enforce(ctx, 'connector:register', ConnectorRoutes.REGISTER_POLICY);
    const body = await readBody(ctx.req);
    const refuse = (error: string, description: string) => sendJSON(ctx.res, 400, { error, error_description: description }, { 'Cache-Control': 'no-store' });

    const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris : null;
    if (!uris || uris.length === 0 || uris.length > 5 || !uris.every((u) => typeof u === 'string')) {
      return refuse('invalid_redirect_uri', 'redirect_uris must list one to five URIs.');
    }
    const bad = (uris as string[]).find((u) => !redirectUriAllowed(u));
    if (bad) return refuse('invalid_redirect_uri', `${bad} is neither an https URI nor one on this computer.`);
    const method = body.token_endpoint_auth_method;
    if (method !== undefined && method !== 'none' && method !== 'client_secret_post' && method !== 'client_secret_basic') {
      return refuse('invalid_client_metadata', `token_endpoint_auth_method "${String(method)}" is not supported; this server registers public clients ("none").`);
    }
    const grants = Array.isArray(body.grant_types) ? body.grant_types.map(String) : ['authorization_code'];
    if (!grants.includes('authorization_code')) {
      return refuse('invalid_client_metadata', 'This server only signs a person in (grant_types must include authorization_code).');
    }
    const name = typeof body.client_name === 'string' && body.client_name.trim() ? body.client_name.trim().slice(0, 100) : 'An app';

    void this.deps.store.pruneIdleClients().catch(() => undefined);
    const client = await this.deps.store.registerClient(name, uris as string[]);
    // A client that asked for a secret gets "none": this server keeps no client secrets (RFC 7591 §3.2.1 lets the
    // server answer with the metadata it actually registered).
    sendJSON(
      ctx.res,
      201,
      {
        client_id: client.clientId,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: client.clientName,
        redirect_uris: client.redirectUris,
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code']
      },
      { 'Cache-Control': 'no-store' }
    );
  }

  // ==========================================================================
  // Authorize
  // ==========================================================================

  async authorizePage(ctx: RequestContext): Promise<void> {
    this.enforce(ctx, 'connector:page', ConnectorRoutes.PAGE_POLICY);
    const params = pick(ctx.query);
    const checked = await this.checkAuthorize(ctx, params);
    if (!checked) return;
    const { client, scopes, page } = checked;

    const nonce = crypto.randomBytes(16).toString('base64');
    const signedIn = await this.signedIn(ctx.req);
    if (!signedIn) {
      const options = {
        providers: this.deps.auth.usableProviders().map((p) => ({ id: p.id, displayName: p.displayName || p.id })),
        magicLink: this.deps.auth.config.magicLink.enabled && this.deps.emailConfig.isConfigured(),
        emailCode: this.deps.auth.config.emailCode.enabled && this.deps.emailConfig.isConfigured(),
        password: true
      };
      return this.sendPage(ctx, 200, signInPage(page, options, nonce), nonce, params.redirect_uri);
    }
    const token = formToken(signedIn.sessionToken, client.clientId, params.redirect_uri, params.code_challenge);
    const openNow = await this.deps.openNow(signedIn.userId, scopes);
    this.sendPage(ctx, 200, consentPage(page, signedIn.who, scopes, token, nonce, openNow), nonce, params.redirect_uri);
  }

  async authorizeDecision(ctx: RequestContext): Promise<void> {
    this.enforce(ctx, 'connector:page', ConnectorRoutes.PAGE_POLICY);
    const form = await readBody(ctx.req);
    const params = pick(form as Record<string, unknown>);
    const checked = await this.checkAuthorize(ctx, params);
    if (!checked) return;
    const { client, scopes } = checked;

    const signedIn = await this.signedIn(ctx.req);
    const expected = signedIn ? formToken(signedIn.sessionToken, client.clientId, params.redirect_uri, params.code_challenge) : '';
    const given = typeof form.form_token === 'string' ? form.form_token : '';
    if (!signedIn || !safeEqual(expected, given)) {
      // Not redirected: a forged or stale form is not the client's error to receive.
      throw new HttpError(403, 'This consent form is not valid for your sign-in. Go back and try again.');
    }
    if (form.decision !== 'allow') {
      return this.redirectBack(ctx, params, { error: 'access_denied', error_description: 'The person declined.' });
    }
    const granted = toArray(form.grant).filter((s): s is ConnectorScope => isScope(s) && scopes.includes(s as ConnectorScope));
    if (granted.length === 0) {
      return this.redirectBack(ctx, params, { error: 'access_denied', error_description: 'Nothing was allowed.' });
    }
    const code = await this.deps.store.issueCode({
      clientId: client.clientId,
      clientName: client.clientName,
      userId: signedIn.userId,
      redirectUri: params.redirect_uri,
      codeChallenge: params.code_challenge,
      resource: this.resource(ctx.req),
      scopes: granted
    });
    ctx.audit({ connector: 'allowed', clientId: client.clientId, clientName: client.clientName, scopes: granted });
    logger.info('connector.allowed', { userId: signedIn.userId, clientId: client.clientId, scopes: granted });
    this.redirectBack(ctx, params, { code });
  }

  /**
   * The checks both halves make, in the order the header gives. Answers (a page or a redirect) and returns null when
   * the request cannot go on.
   */
  private async checkAuthorize(
    ctx: RequestContext,
    params: Record<string, string>
  ): Promise<{ client: Client; scopes: ConnectorScope[]; page: PageRequest } | null> {
    const nonce = crypto.randomBytes(16).toString('base64');
    const client = await this.findClient(params.client_id);
    if (typeof client === 'string') {
      this.sendPage(ctx, 400, stopPage('This app could not be identified', client, nonce));
      return null;
    }
    if (!params.redirect_uri || !client.redirectUris.includes(params.redirect_uri)) {
      this.sendPage(
        ctx,
        400,
        stopPage('This app asked to go somewhere it did not register', `"${params.redirect_uri || '(none)'}" is not one of the addresses ${client.clientName} registered, so this backend will not send you there.`, nonce)
      );
      return null;
    }
    if (params.response_type !== 'code') {
      this.redirectBack(ctx, params, { error: 'unsupported_response_type', error_description: 'Only response_type=code is supported.' });
      return null;
    }
    if (params.code_challenge_method !== 'S256' || !isS256Challenge(params.code_challenge || '')) {
      this.redirectBack(ctx, params, { error: 'invalid_request', error_description: 'PKCE with S256 is required (code_challenge, code_challenge_method=S256).' });
      return null;
    }
    if (!resourceIsOurs(params.resource, this.resource(ctx.req))) {
      this.redirectBack(ctx, params, { error: 'invalid_target', error_description: `This server signs you in for ${this.resource(ctx.req)} only.` });
      return null;
    }
    const scopes = requestedScopes(params.scope);
    const redirect = new URL(params.redirect_uri);
    const query = new URLSearchParams(params).toString();
    return {
      client,
      scopes,
      page: {
        backendName: this.deps.backendName,
        clientName: client.clientName,
        redirectHost: redirect.host,
        loopbackOnly: onlyLoopback([params.redirect_uri]),
        params,
        selfPath: `/connector/authorize?${query}`
      }
    };
  }

  /** A registered client, a fetched metadata document, or the reason there is neither (shown on a page). */
  private async findClient(clientId: string | undefined): Promise<Client | string> {
    if (!clientId) return 'The request names no client_id.';
    if (isMetadataClientId(clientId)) {
      try {
        const doc = await this.metadata.get(clientId);
        return { clientId, clientName: doc.clientName, redirectUris: doc.redirectUris };
      } catch (e) {
        return e instanceof ClientMetadataError ? e.message : `The app's description at ${clientId} could not be read.`;
      }
    }
    const registered = await this.deps.store.findClient(clientId);
    return registered || 'This app is not registered with this backend (it may have been removed after a day unused). Connect again from the app.';
  }

  private redirectBack(ctx: RequestContext, params: Record<string, string>, extra: Record<string, string>): void {
    const url = new URL(params.redirect_uri);
    for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v);
    if (params.state) url.searchParams.set('state', params.state);
    url.searchParams.set('iss', this.origin(ctx.req));
    ctx.res.writeHead(303, { Location: url.toString(), 'Cache-Control': 'no-store' });
    ctx.res.end();
  }

  private sendPage(ctx: RequestContext, status: number, html: string, nonce?: string, redirectUri?: string): void {
    // `form-action` also governs the redirect the consent POST answers with, so the client's origin is allowed there.
    let formTargets = "'self'";
    if (redirectUri) {
      try {
        formTargets += ` ${new URL(redirectUri).origin}`;
      } catch {
        // an unparseable one never reaches a page that posts
      }
    }
    const csp = [
      "default-src 'none'",
      nonce ? `script-src 'nonce-${nonce}'` : "script-src 'none'",
      nonce ? `style-src 'nonce-${nonce}'` : "style-src 'none'",
      "connect-src 'self'",
      `form-action ${formTargets}`,
      "frame-ancestors 'none'",
      "base-uri 'none'"
    ].join('; ');
    ctx.res.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': Buffer.byteLength(html),
      'Cache-Control': 'no-store',
      'Content-Security-Policy': csp,
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    });
    ctx.res.end(html);
  }

  // ==========================================================================
  // The page's sign-in
  // ==========================================================================

  /** `POST /connector/session { sessionToken }`: a session one of the backend's own sign-ins just made, kept. */
  async keepSession(ctx: RequestContext): Promise<void> {
    this.enforce(ctx, 'connector:page', ConnectorRoutes.PAGE_POLICY);
    const body = await readBody(ctx.req);
    const sent = typeof body.sessionToken === 'string' ? body.sessionToken : '';
    // P143 NCB-003: on a backend that keeps sign-ins in a cookie, the page holds a marker and the token is the cookie's.
    const token = isSessionMarker(sent) ? readCookie(ctx.req.headers.cookie, APP_SESSION_COOKIE) : sent;
    const who = token ? await this.userForSession(token) : null;
    if (!who) throw new HttpError(400, 'That sign-in is not valid any more. Sign in again.');
    ctx.res.writeHead(204, { 'Set-Cookie': this.cookie(ctx.req, token), 'Cache-Control': 'no-store' });
    ctx.res.end();
  }

  /** `POST /connector/sign-out`: forget the page's sign-in (and end that session), then back to the page. */
  async signOut(ctx: RequestContext): Promise<void> {
    const body = await readBody(ctx.req);
    const token = cookies(ctx.req.headers.cookie)[SESSION_COOKIE];
    if (token) {
      try {
        const { results } = await this.deps.facade.rawQuery('_Session', { where: { sessionToken: token }, limit: 1 });
        if (results[0]) await this.deps.facade.rawDelete('_Session', results[0].objectId as string);
      } catch {
        // the cookie is cleared regardless
      }
    }
    const back = typeof body.back === 'string' && body.back.startsWith('/connector/authorize?') ? body.back : '/connector/authorize';
    ctx.res.writeHead(303, { Location: back, 'Set-Cookie': this.cookie(ctx.req, '', true), 'Cache-Control': 'no-store' });
    ctx.res.end();
  }

  private cookie(req: http.IncomingMessage, value: string, clear = false): string {
    const secure = this.origin(req).startsWith('https:') ? '; Secure' : '';
    return `${SESSION_COOKIE}=${encodeURIComponent(value)}; Path=${COOKIE_PATH}; HttpOnly; SameSite=Lax; Max-Age=${clear ? 0 : COOKIE_MAX_AGE_S}${secure}`;
  }

  private async signedIn(req: http.IncomingMessage): Promise<{ sessionToken: string; userId: string; who: string } | null> {
    const token = cookies(req.headers.cookie)[SESSION_COOKIE];
    if (!token) return null;
    const user = await this.userForSession(token);
    return user ? { sessionToken: token, ...user } : null;
  }

  private async userForSession(token: string): Promise<{ userId: string; who: string } | null> {
    const session = await this.deps.sessions.resolve(token);
    if (!session) return null;
    let user: Record<string, unknown>;
    try {
      user = await this.deps.facade.rawFetch('_User', String(session.userId));
    } catch {
      return null;
    }
    if (isAccountDisabled(user)) return null;
    const who = String(user.email || user.username || user.objectId);
    return { userId: String(user.objectId), who };
  }

  // ==========================================================================
  // Token
  // ==========================================================================

  async token(ctx: RequestContext): Promise<void> {
    this.enforce(ctx, 'connector:token', ConnectorRoutes.TOKEN_POLICY);
    const body = await readBody(ctx.req);
    const noStore = { 'Cache-Control': 'no-store', Pragma: 'no-cache' };
    const fail = (status: number, error: string) => sendJSON(ctx.res, status, { error }, noStore);
    const clientId = clientIdOf(ctx.req, body);
    if (!clientId) return fail(401, 'invalid_client');
    // A client id we cannot place is refused as a client, before any grant is read.
    if (!isMetadataClientId(clientId) && !(await this.deps.store.findClient(clientId))) return fail(401, 'invalid_client');

    try {
      let issued;
      if (body.grant_type === 'authorization_code') {
        const code = str(body.code);
        const redirectUri = str(body.redirect_uri);
        const verifier = str(body.code_verifier);
        if (!code || !redirectUri || !verifier) return fail(400, 'invalid_request');
        const resource = this.resource(ctx.req);
        if (!resourceIsOurs(str(body.resource) || null, resource)) return fail(400, 'invalid_target');
        let redirectHost = '';
        try {
          redirectHost = new URL(redirectUri).host;
        } catch {
          return fail(400, 'invalid_grant');
        }
        issued = await this.deps.store.redeemCode({ code, clientId, redirectUri, codeVerifier: verifier, resource, verify: pkceMatches, redirectHost });
      } else if (body.grant_type === 'refresh_token') {
        const refreshToken = str(body.refresh_token);
        if (!refreshToken) return fail(400, 'invalid_request');
        const asked = str(body.resource);
        if (asked && !resourceIsOurs(asked, this.resource(ctx.req))) return fail(400, 'invalid_target');
        issued = await this.deps.store.refresh({ refreshToken, clientId, resource: asked ? this.resource(ctx.req) : null });
      } else {
        return fail(400, 'unsupported_grant_type');
      }
      sendJSON(
        ctx.res,
        200,
        {
          access_token: issued.accessToken,
          token_type: 'Bearer',
          expires_in: issued.expiresIn,
          refresh_token: issued.refreshToken,
          scope: issued.scopes.join(' ')
        },
        noStore
      );
    } catch (e) {
      if (e instanceof GrantError) return fail(e.error === 'invalid_client' ? 401 : 400, e.error);
      throw e;
    }
  }

  /** RFC 7009: always 200, whatever was sent (§2.2). */
  async revoke(ctx: RequestContext): Promise<void> {
    this.enforce(ctx, 'connector:token', ConnectorRoutes.TOKEN_POLICY);
    const body = await readBody(ctx.req);
    const token = str(body.token);
    if (token) await this.deps.store.revokeToken(token, clientIdOf(ctx.req, body) || null);
    sendJSON(ctx.res, 200, {}, { 'Cache-Control': 'no-store' });
  }

  // ==========================================================================
  // Seeing and ending connections
  // ==========================================================================

  async adminList(ctx: RequestContext): Promise<void> {
    const rows = await this.deps.store.list(ctx.query.userId || undefined);
    sendJSON(ctx.res, 200, { results: await this.withPeople(rows) });
  }

  async adminRevoke(ctx: RequestContext): Promise<void> {
    const ended = await this.deps.store.revoke(ctx.params.id, 'revoked-by-admin');
    if (!ended) throw new HttpError(404, `No connection ${ctx.params.id}.`);
    ctx.audit({ connector: 'revoked', connectionId: ctx.params.id });
    sendJSON(ctx.res, 200, { revoked: true });
  }

  async ownList(ctx: RequestContext, userId: string): Promise<void> {
    const rows = await this.deps.store.list(userId);
    sendJSON(ctx.res, 200, { results: rows.map(({ userId: _u, ...r }) => r) });
  }

  async ownRevoke(ctx: RequestContext, userId: string): Promise<void> {
    const mine = (await this.deps.store.list(userId)).some((c) => c.id === ctx.params.id);
    // Somebody else's connection reads exactly like one that is not there.
    if (!mine) throw new HttpError(404, `No connection ${ctx.params.id}.`);
    await this.deps.store.revoke(ctx.params.id, 'revoked-by-person');
    sendJSON(ctx.res, 200, { revoked: true });
  }

  private async withPeople(rows: ConnectionRow[]): Promise<(ConnectionRow & { person: string | null })[]> {
    const names = new Map<string, string | null>();
    for (const r of rows) {
      if (names.has(r.userId)) continue;
      try {
        const u = await this.deps.facade.rawFetch('_User', r.userId);
        names.set(r.userId, String(u.email || u.username || r.userId));
      } catch {
        names.set(r.userId, null);
      }
    }
    return rows.map((r) => ({ ...r, person: names.get(r.userId) ?? null }));
  }

  private enforce(ctx: RequestContext, bucket: string, policy: RateLimitPolicy): void {
    const decision = this.deps.limiter.checkPolicy(bucket, this.deps.clientAddress(ctx.req), policy);
    if (decision.allowed) return;
    ctx.res.setHeader('Retry-After', String(decision.retryAfterSeconds));
    throw new HttpError(429, `Too many requests. Try again in ${decision.retryAfterSeconds}s.`);
  }
}

// ============================================================================
// Helpers
// ============================================================================

const AUTHORIZE_PARAMS = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'];

/** The authorize parameters and nothing else (an extra one is not carried into the form or the page's address). */
function pick(source: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of AUTHORIZE_PARAMS) {
    const v = source[k];
    if (typeof v === 'string' && v !== '') out[k] = v;
  }
  return out;
}

/** A form or JSON body: the token endpoint takes form-encoding (RFC 6749), and a generous server takes JSON too. */
async function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const raw = (await readRawBody(req, 64 * 1024)).toString('utf-8');
  const type = String(req.headers['content-type'] || '');
  if (type.includes('application/json')) {
    try {
      const parsed = JSON.parse(raw || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      throw new HttpError(400, 'The body is not valid JSON.');
    }
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of new URLSearchParams(raw)) {
    if (k in out) out[k] = ([] as unknown[]).concat(out[k], v);
    else out[k] = v;
  }
  return out;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function toArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  return typeof value === 'string' ? [value] : [];
}

/** `client_id` from the body, or from HTTP Basic (a client that sends it there with an empty secret). */
function clientIdOf(req: http.IncomingMessage, body: Record<string, unknown>): string {
  if (typeof body.client_id === 'string' && body.client_id) return body.client_id;
  const auth = String(req.headers.authorization || '');
  if (auth.startsWith('Basic ')) {
    const decoded = Buffer.from(auth.slice(6), 'base64').toString('utf-8');
    const id = decoded.split(':')[0];
    try {
      return decodeURIComponent(id);
    } catch {
      return id;
    }
  }
  return '';
}

function cookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    try {
      out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      // a malformed cookie is ignored
    }
  }
  return out;
}

/**
 * The consent form's token: bound to this sign-in and to this request (client, redirect, challenge), so a form from
 * another page, another person or another request is refused. No secret: the session token already is one, and it
 * never leaves the HttpOnly cookie (DBT's `sessionBinding`).
 */
function formToken(sessionToken: string, clientId: string, redirectUri: string, challenge: string): string {
  return crypto.createHash('sha256').update(['nodegx-connector-consent', sessionToken, clientId, redirectUri, challenge].join('\n')).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}
