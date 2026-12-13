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

## A finding on the Worker (pre-existing, filed, not fixed here; fixed after, see the last section)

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
  matters: route only the three OAuth paths to the object. On Node with `--serve-app` it was not checked either. **Measured and fixed
  2026-12-11 (P141-WELLKNOWN): true on both, see the last section.**
- **Disabling an account** refuses its connections at once (graded). The rows stay open, so enabling the account
  again restores them. An unused `revokeAllFor` was removed rather than left looking wired in.
- **The magic link** on the sign-in page needs Email → Base URL on a deployed backend, as it already did.

## Still owed

- **A live connection from claude.ai.** Ruling R3: a backend on a public https address on port 443, and a test
  account on it. Then add it in Settings → Connectors, sign in, allow, and call a tool on the web and on a phone.
  Nothing in the code is known to be missing for this. The SDK client follows the same spec, but claude.ai's own
  client has not been tried.
- Rulings R1–R3 in the README.

## After P141: the two findings, fixed (stream w2-leak-wellknown, 2026-12-11)

Branch `w2-leak-wellknown`, off `backend-first` at `b5241e958`. Not merged, not pushed. Commits `ae06b8c92` (both
fixes and their tests), `6ff8e16c1` (the Node half of `/.well-known` and the test hardening), then the docs commit.

**P141-HISTORYTOOLS (with P115-HST014-HISTORYTABLES): fixed.** Reproduced on workerd before fixing, with a public
`subscribe` workflow run once and a `classes:read` key: six history tools offered on `/mcp`, the subscriber's email
returned by `workflow_executions_find`, and the same row from plain `GET /classes/workflow_executions` (so every data
door, not only `/mcp`). The history's three table names are now system collections (`src/security/historyTables.ts`
behind `isSystemCollection`), refused to every principal but the admin credential; the Worker's `node:sqlite` shim
reserves any table the history creates later; the Data Browser and `/api/_schema` drop them; `createTable`,
`renameTable` and back-office roles refuse the names. **Ruling owed (recommended, built): the history is the owner's,
admin credential only, no `executions:read` scope until an app asks.** See the bug file for why.

**P141-WELLKNOWN: fixed.** Measured: an app's `/.well-known/security.txt` answered the backend's JSON 404 on workerd and
on Node with `--serve-app`. Under `.well-known` a route family is now the route's whole path, matched exactly
(`cloudflare/routing.ts`, `HttpServer.appFamilies`), and `serve.js` serves the site's root `.well-known/` (it refused
every dot segment, which also affected a self-hosted `nodegx deploy`). No route was added, moved or removed: the
`tests/ops-rate-limit.test.ts` tally is unchanged; what changed is which half of a Worker answers an unrouted
`/.well-known/*` path.

**Graded** (Node 22.22.0; workerd through wrangler 4.171.1, the Worker bundled from source by `buildWorker`):

| Suite | Result |
|---|---|
| `tests/p141-historytools.test.ts` (Node: the gate, the router, the HTTP cases, `--serve-app`) | 18/18; 10 of the first 14 red on the unfixed code |
| `tests/p141-history-wellknown-workerd.test.ts` (`NODEGX_P141_WORKERD=1`) | 14/14; 9 red on the unfixed code, the red run showing `"body":{"email":"subscriber-7f3a@example.test"}` through `/mcp` and `/classes` |
| `noodl-viewer-react` `dep-002-serve-hostile-paths` | 13/13 (4 new rows) |
| 27 neighbouring backend suites (fed-005 ×3, security-enforcement, p141-mcp-sign-in, p140-staff-backoffice, dep-002 ×2, ops-rate-limit, ops-audit, admin-dashboard, ont-007/012, bmg-003/011, search-http, realtime, bos-002, backend-first-merge-seams, p115-hst014 ×2, isl040-sessions, backup-schema, p121-r12) | 510/510 |
| `npm run typecheck` (backend and admin app) | exit 0 |

**Mutants:** eleven, each one piece of a fix undone by hand and restored: the gate, the Data Browser filter, the
`createTable` and `renameTable` refusals, the back-office refusal, the Worker's family set and its lookup, the shim's
reservation, its DDL expression, `serve.js`, `appFamilies`. Each turns a test red. Two were caught surviving and
fixed: the back-office case was 400 for an invalid field list, not for the name (now a valid grant on `Task` stands
beside it), and a second `appFamilies` edit was redundant (removed).

**Not run:** `noodl-preview`'s `dep-002-full-stack-deploy` refuses in a worktree (its `dist/`, linked from the
primary checkout, is older than the checked-out sources; rebuilding would write into the primary's `dist`). Run it on
the primary after the merge. The specs' own tsconfig (`tsconfig.tests.json`) reports 6 errors, all in
`bos-001`/`bos-002` (not touched here).

**The audit of the other `/mcp` tools for the same pattern** (a narrow key reading something wider):

- Collection tools are derived from `checkClp`, so the gate closes the surface. Every table the backend makes in the
  records' database is `_`-prefixed (`_User`, `_Session`, `_ApiKey`, `_Audit`, `_Files`, `_UserIdentity`, `_HttpCache`,
  `_Proposal`, `_Mcp*`, `_Join_*`, `_nodegx_*`, `_Schema`, `__nodegx_*`) except the history's (fixed) and **a search
  index's: filed as P141-SEARCHTABLES** (low: `<Collection>_fts*`, ten tools per searchable collection, a 500 for a
  person, `_create` offered on the index to a write key; an unbound key reads nothing it could not already).
- Field rules are applied in the shared facade (`AdapterFacade.stripped`), the same for `/mcp` and `/classes`. An
  unbound key is not held to them, by design (`fieldRules.ts`).
- No cross-collection query operator reaches the adapter (`$inQuery`, `$select`, `$relatedTo` do not exist in the
  local SQL query builder), and `/mcp`'s `_find` passes no `include`, so a tool cannot join into a system table.
- Function tools come from `checkFunctionCall`; what a function reads is its author's choice.
- The back office: a role could name a history table (an admin's grant, but a narrower person reading wider data);
  now refused.
- Dev-open (loopback only) returns before the data gate (`checkAccess`, `assertDataAccess`), so on a dev-open backend
  the history's names are no more closed than `_Session` is. Read from the code, not measured; not changed.
