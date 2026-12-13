# Phase 141 — Sign in to your backend from Claude (OAuth on `/mcp`)

> **Ruled 2026-12-13** ([RULINGS.md](../../rulings/RULINGS.md), #32): R1, R2 and the run-history rule stay as built. R3, the live claude.ai test, is Richard's to run.

**Lane 9 (the backend), D9's audit, ranked item 7.** Fixes **P78-DBT-MCPOAUTH** (HIGH). Started 2026-12-11 as stream 4
of the five launched that day ("launch all five"), on branch `s4-mcp-oauth` off `backend-first`.

## Why

A NodeGX backend's own MCP door (`POST /mcp`, FED-005) takes a pasted API key and nothing else. Claude on the web, on
a phone and in Claude Desktop's custom connectors are OAuth 2.1 clients: they never take a pasted header. So today a
person can only let Claude use their app's backend from Claude Code on the one computer the key lives on. The canon's
"an editor in the chat" (direction 4) needs the chat Claude to reach the backend, as the person, from anywhere.

## What "done" means

A spec-compliant MCP client, given only `https://<backend>/mcp`, discovers the backend's sign-in, registers itself,
sends the person to a page on the backend where they sign in with the backend's **own** sign-in and allow it, and then
calls the backend's tools **as that person**: never more than that person's rules allow. Graded on Node and on the
Cloudflare Worker (workerd, `--local`) by suites that run the whole flow over HTTP, with the official MCP SDK client
doing the dance end to end.

## The spec it is built to

Read 2026-12-11 from modelcontextprotocol.io: the **2025-11-25** authorization spec, and the **draft** (labelled
`2026-07-28`) where it is newer. What each MUST becomes here:

| the spec | here |
|---|---|
| RFC 9728 protected-resource metadata, found from `WWW-Authenticate` or the well-known URIs (path-suffixed first, then root) | `GET /.well-known/oauth-protected-resource/mcp` and `/.well-known/oauth-protected-resource`, one document; every 401 on `/mcp` carries `WWW-Authenticate: Bearer resource_metadata="…", scope="…"` |
| RFC 8414 or OIDC discovery; `code_challenge_methods_supported` or the client must refuse | `GET /.well-known/oauth-authorization-server`, `["S256"]` (`/.well-known/openid-configuration` is not routed: the spec needs one of the two; corrected 2026-12-11, see NOTES) |
| client registration: pre-registered, then **Client ID Metadata Documents** (SHOULD), then DCR (MAY; deprecated in the draft) | **both**: a URL-shaped `client_id` is fetched and checked (CIMD, Claude's default); `POST /connector/register` is RFC 7591 DCR (Claude's "automatic registration", MCP Inspector, older clients) |
| PKCE, S256 | required; `plain` refused |
| `resource` (RFC 8707) on authorize and token, the canonical URI of the MCP server | checked on both against `<origin>/mcp` (no trailing slash); an absent one is taken as ours (older clients), a different one refused |
| tokens audience-bound; no passthrough | an access token is stored with its resource and works on `/mcp` and nowhere else; it never leaves the backend |
| refresh tokens rotated for public clients | rotated on every use; a spent refresh token presented again ends the whole connection (reuse detection) |
| exact redirect URI match; `https` or `localhost` only | exact string match against the registration or the metadata document |
| `iss` in the authorization response (RFC 9207, draft) | sent on every redirect back, success and error; `authorization_response_iss_parameter_supported: true` |
| consent shows the redirect host; extra warning for localhost-only clients | the consent page names the app AND the host it returns to, and warns when that host is this computer |
| `offline_access` listed by the AS so Claude asks for a refresh token | in the AS's `scopes_supported`, never in the resource's |

## The decisions taken (each recommended, none needs Richard before building)

1. **The backend is its own authorization server.** No third party, no new secret: codes and tokens are random 32
   bytes, stored as SHA-256 hashes (the `_EmailToken` and `_ApiKey` idiom). Ported from DBT's TASK-L172 (proven
   against real claude.ai on 2026-09-22): hashes at rest, one-hour access tokens, rotating refresh tokens in a family
   that reuse revokes, the consent GET issuing nothing, the consent POST bound to the signed-in session.
2. **A token is the person, narrowed, never widened.** It resolves to the principal a bound API key already is
   (`kind: 'apiKey'` with `actsAs` = the signed-in person, FED-005 §3.3), so every rule, row ACL, owner stamp and
   function `call` rule that already narrows a bound key narrows it, through the code that already does it. Its scopes
   are what the person allowed on the consent page (`mcp:read` → `classes:read`, `mcp:write` → `classes:write`,
   `mcp:functions` → `functions:*`), and the person's own rules are applied on top. Roles and the account's
   disabled flag are re-read on every request, so a role taken away or an account disabled takes effect on the next
   call.
3. **A person with backend-manager access does not get admin power through Claude.** Their token is them as a user
   (their rules), not the admin credential, for the same reason `/mcp` refuses the master key (FED-005 AC7). See
   ruling R1.
4. **A token opens `/mcp` only.** Presented anywhere else (`/classes`, `/functions`, `/admin`) it is refused 401.
   Audience binding, and it keeps the blast radius of a token held by a third party to the tool list.
5. **Sign-in is the backend's own, reused, not rebuilt.** The authorize page signs the person in through the same
   endpoints an app uses: password (`POST /login`), a six-digit code (`/auth/email-code`), a magic link
   (`/auth/magic-link`, which returns to the authorize page through the existing handoff) and every usable provider
   (`/oauth/:provider/start`, likewise). Only what the backend has switched on is offered. The sign-in lives in an
   HttpOnly cookie scoped to `/connector`, holding a normal backend session (so an idle-day policy and "sign out
   everywhere" apply to it too).
6. **Four new system collections**, created like `_ApiKey`: `_McpClient` (DCR registrations), `_McpCode`
   (authorization codes), `_McpConnection` (one per allowed connection: who, which app, what it may do, when last
   used, revoked) and `_McpToken` (one row per access/refresh pair, rotated). System collections are off `/classes`
   by construction, and they live in the record store, so the same code runs on SQLite, Postgres and a Durable Object.
7. **One-use is enforced in-process.** A code is redeemed, and a refresh token rotated, under a per-key lock in the
   process: correct because a backend is one process (Node) or one object (Cloudflare), the same assumption the
   scheduler states. A multi-process backend would need a conditional UPDATE in the adapter; recorded, not built.
8. **Refresh lifetime follows the Sign-in page's idle days** (`auth.json` `sessions.idleDays`, default 30): a
   connection unused that long ends, as a sign-in does. Access tokens live one hour.
9. **CIMD is fetched carefully.** `https` only, no IP literals or private/loopback hosts (resolved first on Node),
   5 s timeout, 16 KB cap, no redirects, cached in memory for at most an hour. The fetched document must name itself
   as the `client_id` and list the redirect URI exactly.

## Acceptance criteria

1. Discovery: `POST /mcp` with no credential → 401 with `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource/mcp"`;
   both metadata documents served on both well-known paths, with `issuer` equal to the origin.
2. DCR and CIMD both reach a code: a DCR client with an exact redirect URI; a CIMD client whose document is fetched and
   checked; a mismatched redirect, a `plain` challenge, a wrong `resource`, a document that does not name itself →
   refused, nothing issued.
3. The authorize GET issues nothing (no `_McpCode` row after any number of GETs); the POST without the session-bound
   form token is 403 and issues nothing; Deny redirects with `error=access_denied`, `state` and `iss`.
4. Token: wrong verifier, wrong redirect, wrong client, wrong resource, a code used twice → `invalid_grant`, one
   token family at most; the response is `no-store`.
5. Refresh rotates; the old access token is 401 at once; presenting a spent refresh token ends the connection (its
   live access token 401). Revocation (RFC 7009) ends it too.
6. As the person: the token's `tools/list` and rows are exactly those of a key bound to that person with the
   allowed scopes; a read-only consent gets no `_create`; another person's row is invisible; a token is 401 on
   `/classes`; an admin person's token is not admin.
7. Pasted API keys keep working unchanged (the FED-005 suites green).
8. The connections are listed and revocable from the backend manager (admin API + dashboard) and through `@nodegx/mcp`.
9. The official MCP SDK client (`@modelcontextprotocol/sdk` 1.29, `auth()` + `StreamableHTTPClientTransport`) signs
   in and calls a tool, against Node and against the Worker on workerd (`wrangler dev --local`).
10. `docs/runtime/BACKEND-MCP-SIGN-IN.md`: connecting Claude on the web or the phone.

## Rulings Richard owes (each with a recommendation; building does not wait on them)

- **R1. Should a person with backend-manager access get admin tools through Claude?** Today their token is them as a
  user. *Recommend: no, keep it.* An admin back office in the chat is a separate, deliberate tool set (the editors made
  on demand), not the master key handed to a third party.
- **R2. Who may connect?** Today anyone who can sign in to the app may connect their own Claude, with exactly their
  own rules. *Recommend: keep, plus a switch on the Sign-in page ("Let people connect Claude to their account",
  default on) if a real app asks for it.* Not built until asked.
- **R3. A live test with real claude.ai** needs a backend on a public `https` address on port 443 (Claude connects
  from Anthropic's cloud) and a real account. *Recommend: a throwaway Worker on Richard's Cloudflare account, a test
  user, Claude → Settings → Connectors → Add custom connector → `https://<worker>/mcp`.* This session does no live
  deploy (stream rule).

## Status

See `NOTES.md` beside this file for what was built, measured and left.
