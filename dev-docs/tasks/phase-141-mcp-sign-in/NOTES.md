# P141 notes: what was built, what was measured, what is left

Branch `s4-mcp-oauth`, cut from `backend-first` at `7ac53c6a2`. Not merged and not pushed.

## Built

| Piece | Where |
|---|---|
| The authorization server: metadata, registration (DCR) and CIMD, authorize page, consent, token, revoke | `packages/nodegx-backend/src/connector/` (`ConnectorRoutes.ts`, `ConnectorStore.ts`, `clientMetadata.ts`, `consentPage.ts`, `model.ts`) |
| The token as a principal: an API-key principal that acts as the person, scopes as consented, `/mcp` only, audience-checked | `security/state.ts` (`resolvePrincipal`), `security/model.ts`, `server/HttpServer.ts` (`checkAccess` and `handle`) |
| `WWW-Authenticate` on a `/mcp` 401; CORS for browser MCP clients | `HttpServer.ts` (catch), `ops/headers.ts` |
| Connected apps in the dashboard (list, show ended, End) | `src/admin/app/views/connections.tsx`, mounted on the API keys page |
| Connections for each person | `GET /users/me/connections`, `DELETE /users/me/connections/:id` |
| Connections from an agent | `@nodegx/mcp`: `list_backend_api_keys` returns `connections`; `revoke_backend_api_key` takes `connectionId`. No new tools, so the tool budget is unchanged |
| Docs | `docs/runtime/BACKEND-MCP-SIGN-IN.md`, linked from `BACKEND-MCP.md` |

Commits (oldest first): `58c03809a` the server, `c5e1929f6` the inventory gates, `9c8af32bf` workerd grading plus
the P141-HISTORYTOOLS bug, `30f8a955d` the dashboard, `1f014d0d7` the `@nodegx/mcp` tools, then the CORS, docs and
notes commit.

## Measured

**Node** (`npx jest tests/p141-mcp-sign-in.test.ts --runInBand`): **29/29**. The run includes the official
`@modelcontextprotocol/sdk` 1.29.0 client doing discovery, registration, the browser step, the code exchange and a
tool call, end to end.

**workerd** (the product `cloudflare/deploy.mjs --local` on a scratch copy of fixture B, wrangler 4.171.1, the
suite run with `P141_BASE_URL` and `P141_ADMIN_TOKEN`): **26 passed, 3 skipped**. The three skips are CIMD tests,
which need a metadata document served without the network, so they run on Node only. The first workerd run had 3
failures. All three were tool lists that included fixture B's own function and the execution history's tables, not
OAuth. The suite now grades only its own collections. See the finding below.

**Mutations.** Each guard was broken by hand and the file restored byte for byte. Each broken guard failed the test
that names it:

| Guard broken | Tests that failed |
|---|---|
| PKCE check | 1 (wrong verifier) |
| Audience check | 1 (opens /mcp only) |
| `actsAs` (the token is the person) | 5 |
| Refresh reuse ends the connection | 1 |
| Form token bound to the session | 1 (AC3) |
| `WWW-Authenticate` challenge | 2 (AC1) |
| Exact redirect match | 1 |
| Scopes as consented | 2 |

**Neighbouring suites**, all passing: fed-005 (acts-as, surface, client), isl040-sessions, security-enforcement,
admin-dashboard, dep-002-serve-app, p115-hst014-cloudflare-deploy, p124-s1-door-refusal, bmg-011, def045, ops-audit
and ops-rate-limit (these two needed their inventories updated, in `c5e1929f6`), ops-metrics-headers, the
admin-app keys view and the new connections view (2/2). In `@nodegx/mcp`: backendTools (32/32, run against the
primary checkout's built backend, which has no connector, so it also proves an older backend lists with an empty
`connections`), toolDisclosure, tvw009Vocabulary, and the new p141Connections (3/3).

## A finding on the Worker (pre-existing, filed, not fixed here)

`dev-docs/bugs/p141-historytools-on-a-worker-an-api-key-reads-the-execution-history-through-mcp.md`. On a Worker,
the execution history's tables sit in the Durable Object's one database. `/mcp` builds tools for them. An unbound
API key with `classes:read` reads past runs, including the request bodies and headers sent to functions. A
signed-in person's token cannot (the query fails on the missing ACL column), so this phase does not widen the
leak. The fix is small and is not auth code. It extends `P115-HST014-HISTORYTABLES`, which rated the same root
cause low.

## Known limits

- **One-use is enforced in one process.** A code is redeemed, and a refresh token rotated, under an in-process lock.
  That holds on Node and in the single Durable Object of a Worker. A deployment with several Node processes on one
  Postgres would need a conditional write instead.
- **Shared egress.** Claude connects from Anthropic's shared addresses. The per-IP limits are sized for that:
  register 60 burst, token 600 per minute, pages 120 per minute. An expired or rotated token is refused without
  counting as a failed sign-in, so one person's stale token can't lock everyone out. A busy backend with many
  Claude users could still meet the limits. Watch for 429s in the audit log.
- **CIMD on a Worker** fetches with every fence except the DNS check for private addresses, because a Worker has no
  resolver. Cloudflare's own egress does not reach private networks.
- **On a Worker, all of `/.well-known/*` now goes to the backend**, not only the three OAuth documents. The Worker
  sends a request to the Durable Object by its first path segment (`cloudflare/routing.ts` `routeFamilies`), and
  `.well-known` is now a backend family. So an app's own `.well-known` files (`assetlinks.json`, `security.txt`)
  would no longer be served from its assets. This comes from reading the code and was not measured. Fix if it
  matters: route only the three OAuth paths to the object. On Node with `--serve-app` it was not checked either.
- **Disabling an account** refuses its connections at once (graded). The rows stay open, so enabling the account
  again restores them. An unused `revokeAllFor` was removed rather than left looking wired in.
- **The magic link** on the sign-in page needs Email → Base URL on a deployed backend, as it already did.

## Still owed

- **A live connection from claude.ai.** Ruling R3: a backend on a public https address on port 443, and a test
  account on it. Then add it in Settings → Connectors, sign in, allow, and call a tool on the web and on a phone.
  Nothing in the code is known to be missing for this. The SDK client follows the same spec, but claude.ai's own
  client has not been tried.
- Rulings R1–R3 in the README.
