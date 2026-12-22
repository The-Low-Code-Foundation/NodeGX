# Access control for the local backend

The standalone NodeGX backend (`nodegx-backend`, the one the editor's **Backend
Services → Local Backends** runs, and the one you deploy) enforces
collection-level permissions and per-record access control. This page is the
operator's guide: how to lock a backend down before it leaves your machine, and
how the pieces fit. The full semantics — evaluation order, every default and
why — live in the design record,
[`dev-docs/tasks-archive/phase-22-production-backend/BAK-003-SECURITY-MODEL.md`](../../dev-docs/tasks-archive/phase-22-production-backend/BAK-003-SECURITY-MODEL.md).

## The one thing you must know

A fresh backend starts in **dev-open** mode: all access is relaxed so local
development is friction-free. Dev-open is **physically incapable of reaching a
deployment** — if the service is asked to bind beyond `127.0.0.1` while dev-open
is on, it **refuses to start** with an error naming the fix. You cannot
accidentally ship an open backend.

Before you deploy, you turn enforcement on (set `devOpen: false`) and decide who
can do what. That's the whole workflow.

## Principals — who a request is

| Principal | How it authenticates | Power |
|-----------|---------------------|-------|
| **Admin** | `Authorization: Bearer <adminToken>` or `X-Parse-Master-Key: <adminToken>` | Full access; bypasses all rules. The editor and ops tooling use this. |
| **API key** | `X-NodeGX-API-Key: ngxk_…` or `Authorization: Bearer ngxk_…` | A named, revocable, scoped server-to-server credential. May optionally **act as one user** — see below. |
| **User** | `X-Parse-Session-Token: r:…` (from login/signup) | An end user; carries their role memberships. |
| **Anonymous** | nothing | No identity. |

The **admin credential** is generated on first start and stored in
`<dataDir>/secrets.json` (mode 0600 — never commit it). If you passed `--token`
(the old WF-004 flag), that value becomes the admin credential. Cloud functions
run as admin automatically.

## Collection permissions (CLPs)

Every collection has a rule per operation — **find, get, create, update,
delete** (`count`, `aggregate`, and `distinct` follow `find`). A rule is one of:

- `public` — anyone, including anonymous
- `authenticated` — any logged-in user
- `role:<name>` — members of that role
- `nobody` — server-only (admin / scoped API keys)
- a comma-separated list = OR (`role:staff, role:auditor`)

The default for a fresh backend is `authenticated` for every operation. Edit
per collection in the **Permissions** panel, over MCP, or by hand in
`<dataDir>/security.json` (it deploys with the backend and diffs in review).

**Closed until written.** Set `"newCollections": "closed"` in `security.json` (or
turn on *Keep a collection closed until it has rules* on the Permissions page, or
`set_backend_enforcement` with `newCollections` over MCP) and a collection with no
rule written for an operation refuses that operation to everyone but the admin
credential and an unbound API key. It applies to the collections you already have
too. The refusal says the rule is missing. Writing a rule for `find` opens `find`
and nothing else. Without the setting (or with `"open"`), such a collection takes
the defaults, as above.

**Add-only collections.** Mark a collection `"appendOnly": true` and nobody can
change or delete a row in it once it is written, by any route: the admin
credential, a key, a workflow, a cloud function, an import, a batch, a schema
change and a cascade from another collection's delete included. A refused attempt
answers 409 and leaves an audit line (`data.append-only.refused`). No route takes
the mark off again: only restoring a backup does, or editing `security.json` while
the backend is stopped. Use it for anything that is a record of what happened:
decisions, approvals, ledgers.

**Chat assistants.** Someone who signs in to your app from Claude or another chat
app connects an assistant that acts as them. It reads what they can read, and
changes nothing until you open the collection to it: `"assistants": true` (or
`["create"]`, `["update"]`) on a collection, `"assistants": true` on a function or
a callable workflow. See
[Connecting by signing in](./BACKEND-MCP-SIGN-IN.md).

The system collections (`_User`, `_Session`, `_Role`, `_ApiKey`) are **not**
world-readable and cannot be opened up — a mistake that has burned every BaaS.
Users read themselves via `/users/me`; build a profile collection for anything
public.

## Per-record ACLs and creator-owns

CLPs gate *whether* an operation is allowed; per-record **ACLs** filter *which
rows* a caller sees. An ACL is Parse-shaped and lives in each row's `ACL`
column:

```json
{ "<userId>": { "read": true, "write": true }, "role:editors": { "read": true } }
```

A row with **no ACL is public** (this is what lets you turn enforcement on
without rewriting existing data). ACL filtering runs in SQL, so `count`, `limit`
and `skip` are correct and a hidden row is indistinguishable from a missing one.

Most apps want "users see only their own records." That's the **creator-owns**
toggle (on by default): when a logged-in user creates a record, the backend
stamps an `owner` pointer and a private ACL automatically. One checkbox, no
hand-written ACL JSON. The Create/Set Record nodes' *Access Control Rules* can
still set an explicit ACL when you need something other than private.

## Private files

An upload is public unless it says otherwise: the `X-NodeGX-File-Private: true`
header (the Upload File node's *Private* input sends it), or
`X-NodeGX-File-Readers: role:<name>` to share it with a role. A private file opens
for its uploader, the roles it names, the admin, and a signed link
(`GET /files/<name>/sign`, which lasts `signedUrlTtlSeconds`, 300 by default).

To make **every** upload private, set `"privateByDefault": true` in `files.json`
(*Every upload is private* on the Files page, or `configure_backend_files` over
MCP). A person or a key can then no longer publish a file: only the admin
credential can, by sending `X-NodeGX-File-Private: false` (a logo, say). A private
file that nobody signed in uploaded (a cloud function, a workflow, a key) is read
by no person at all until it is shared with a role or signed.

## Sessions

A session token is stored as a SHA-256 hash, never as it was given out, so a copy
of the database holds no sign-in anyone could use. By default the app sends it in
the `X-Parse-Session-Token` header. Set `sessions.carry` to `"cookie"` (*Keep the
sign-in in a cookie* on the Sign-in page) and the backend instead sets it in an
`HttpOnly`, `Secure`, `SameSite=Strict` cookie (`__Host-nodegx-session`), which no
script in the page can read: the app's own code only ever holds a marker. This
needs the app and the backend on the same address. A page on another address
cannot send the cookie.

Two more limits on a sign-in, both in `auth.json`: `sessions.idleDays` ends one
after that many days unused (30 by default), and `sessions.maxDays` ends it that
many days after it began, however much it is used (no limit by default). A new
number for either reaches the sessions already out.

An e-mailed sign-in code reaches one address at most `emailCode.sendsPerAddress`
times in any 15 minutes (5 by default), counted from the codes it was actually
sent. A request past that answers exactly as any other, and no mail goes.

The limits on sending and checking e-mailed codes, magic links, password resets and
verification e-mails are kept in storage (`_RateBucket`, hashed keys only), so a
restart, or on Cloudflare a new Worker instance, does not hand a guesser a fresh
set of tries. On Cloudflare the front Worker names the caller from
`CF-Connecting-IP` and throws away any address the caller wrote itself.

## Roles and API keys

- **Roles** are flat (no nesting). Create them and add members on the manager's
  Roles page or over MCP; reference them from CLPs and ACLs as `role:<name>`.
- **API keys** are for server-to-server callers (a cron job, a webhook sender).
  Scopes: `functions:<name>` / `functions:*` (call those functions),
  `classes:read` / `classes:write` / `classes:delete` / `classes:*` (data access,
  all collections), and `classes:<Collection>:read` / `classes:<Collection>:write` /
  `classes:<Collection>:delete` / `classes:<Collection>:*` (one collection only: a
  game server that posts scores gets `classes:Score:write` and reaches nothing
  else). `write` creates and changes rows and never deletes them: deleting is its
  own scope, so a leaked write key cannot empty its table (ruling n-writekey,
  2026-12-13). `*` covers read, write and delete. No scope reaches `/admin` — keys can never administer or mint
  keys, and no key of any scope reaches a system collection (`_User`,
  `_Session`, `_ApiKey`, `_Audit`…); those are admin-only. The secret is shown
  **once** at creation and is unrecoverable; store it then.
- **A key can act as one user.** Pass `actsAsUserId` when you create it and the
  key sees exactly what that person sees, creates rows they own, and is bound by
  the roles they hold — while the rate limit, the audit trail and revocation
  still name the key. It can only ever take access away: a bound key is allowed
  what its scopes allow **and** what that user is allowed. A cloud function it
  calls, over `POST /functions/<name>` or through `/mcp`, runs as that person:
  its Request node's User Id is theirs.

  Unbound, a key with `classes:read` sees **every row** in the collections its
  scopes name, including rows belonging to your users. That is right for bulk
  server-to-server work and wrong for a credential you hand to somebody's AI
  client — which is what
  [Connecting a backend to Claude](./BACKEND-MCP.md) is about.

## Deploying: the checklist

1. In the **Permissions** panel, click **Turn enforcement on** (or set
   `"devOpen": false` in `security.json`).
2. Set each collection's permissions. Leave creator-owns on for per-user data.
3. Create roles and assign users as needed.
4. Issue API keys for any external services; store the secrets. Bind one to a
   user (`actsAsUserId`) whenever it should see one person's rows rather than
   everybody's.
5. For an app where one customer must never see another's rows, set
   `newCollections` to `closed`, give each customer a role, put that role in
   the ACL of each of its rows, and write rows through a cloud function that
   stamps the ACL from the caller's role: a collection rule cannot do that on a
   create. `tests/ncb-007-tenant-walk.test.ts` in `packages/nodegx-backend`
   walks every route as one tenant and is the pattern to copy for your own.
6. Deploy. The admin credential in `secrets.json` travels with the backend (keep
   it secret); end users authenticate with sessions, not the admin token.

If you deploy with dev-open still on, the service refuses to start and tells you
exactly what to change — by design.

## Authoring permissions with an agent (MCP)

The `noodl-mcp` server exposes the same surface as tools, so an AI collaborator
can author security the way it authors components:
`get_backend_permissions`, `set_collection_permissions`,
`create_backend_role` / `assign_role_user`, `create_backend_api_key`, and
`check_backend_access` — a dry-run that answers "would this principal be allowed
to do this?" without a live session, so the agent can verify a change took
effect. See the [noodl-mcp README](../../packages/noodl-mcp/README.md).

## Error codes on the wire

| Situation | HTTP | Parse code |
|-----------|------|-----------|
| Invalid session token | 400 | 209 |
| Operation forbidden (CLP / scope) | 403 | 119 |
| Row invisible/unwritable, or genuinely missing | 404 | 101 |
| Admin credential missing or wrong | 401 | — |
