# Connecting Claude on the web or on your phone, by signing in

Claude on the web, the Claude mobile app and custom connectors in Claude Desktop
can't take a pasted key. They connect by asking you to sign in. Your backend
handles that sign-in itself. You add one address, sign in with the account you
already use for your app, and say what Claude may do.

Related: [Connecting with a key](./BACKEND-MCP.md) for clients that accept one,
and [Sign-in](./BACKEND-AUTH.md) for the ways people sign in to your app.

---

## What you need first

- **A backend people can reach over https on the normal port (443).** Claude
  connects from Anthropic's servers, not from your computer, so a backend on
  `localhost` or a home network can't be added. A deployed Cloudflare Worker or
  a VM with a domain both work.
- **The backend's address set in Email → Base URL** (`baseUrl`) when it sits
  behind a proxy, so the sign-in links and the addresses Claude is given are the
  public ones.
- **An account on the backend** that can sign in by one of the ways it offers:
  password, email code, magic link, or a provider such as Google.

## Adding it in Claude

1. In Claude, open **Settings → Connectors → Add custom connector**.
2. Name it, and give this address:

   ```
   https://your-backend.example.com/mcp
   ```

   Leave the client ID and secret empty. Claude names itself to your backend.
3. Claude opens your backend's sign-in page. Sign in.
4. The next page names the app and lists what it asks to do:
   - **Read** your records
   - **Add and change** your records
   - **Run** your backend's functions

   Under each one the page says what is open in this app right now, by name.
   Untick anything you don't want, then press **Allow**.
5. Claude returns and lists the tools. The connector works on the phone too,
   with no second sign-in.

## What Claude can do once connected

It acts as **you**, never more:

- It sees only the rows your permissions let you see.
- **It changes nothing until the app's owner opens it.** On a new app, Claude can
  read what you can read, and that is all, even when the owner is the one who
  connected it. See the next section.
- Where something is open, it changes only the rows your permissions let you
  change.
- It does only what you ticked. If you allowed only *Read*, it gets no tools
  that change anything.
- It reaches `/mcp` and nothing else. The same token can't open
  `/classes/…`, `/users/me` or the admin dashboard.
- An admin of the backend who connects does **not** pass admin power to Claude.
  It acts as that person's own account. For admin tools, use a key
  ([BACKEND-MCP.md](./BACKEND-MCP.md)) or the NodeGX app on your computer.

Claude gets a token that lasts an hour and renews itself. You can stay
connected for as long as your Sign-in settings keep a person signed in
(30 days idle by default). After that, Claude asks you to sign in again.

## Opening a table, a function or a workflow to assistants

The owner opens things one at a time:

- **In the backend manager:** Permissions, then the collection. *Chat assistants*
  has two switches, *May add records* and *May change records*. On the Functions
  tab, each function and each callable workflow has *Chat assistants may call it*.
- **From an agent:** `set_collection_permissions` and `set_function_permissions`
  take `assistants`.
- **In the project's rules file,** `nodegx.security.json`:

  ```json
  {
    "collections": { "Note": { "assistants": true }, "Order": { "assistants": ["create"] } },
    "functions": { "request-refund": { "assistants": true } }
  }
  ```

`true` on a collection opens adding and changing. A list opens only what it
names. Without the setting, it is closed. Opening something never lets an
assistant do more there than its person may, and an assistant can never delete.
Closing takes effect on the assistant's next call. Resetting a collection or a
function to its defaults closes it.

An open table is changed at once: nobody is asked first. Where someone should
approve a change, leave the table closed and open a workflow that asks for the
approval. Saving a workflow that is open to assistants and that changes a record,
sends an email or calls another service before anyone has approved shows a
warning.

This setting is only for people who sign in from a chat app. An API key works by
its scopes, as before.

## Asking first, and approving in the app

A workflow with a *Propose* step can take a request from a chat and wait. For
example, a `request-refund` workflow asks, and only refunds after a person says
yes. To set one up:

1. Mark the workflow **callable**, give it a `description` and `inputs`, and put a
   *Propose* step before anything that changes or sends something. `deciders` on
   that step names the roles that may approve.
2. Open the workflow to assistants, as above.

Then, in a chat:

1. Someone asks Claude for a refund. Claude calls the workflow and is told that
   the request is waiting, that nothing has been carried out, who may approve it,
   and the link to it.
2. A person in one of those roles opens the link and signs in to **Waiting for
   you** in the backend manager. The page shows what is asked, the values, who
   asked, and through which app. An app chooses its own name, so the page says
   "an app calling itself…". They approve it, change a value first, or reject it.
3. The workflow finishes as the person who asked, with the rights they have at that
   moment. If their account was closed or they lost the right, it stops and the
   request says why.
4. Asked again, Claude can read what was decided, the note and the result, with
   `check_request`. It sees only what its own person asked for.

*Waiting for you* opens to someone in a role that a waiting request names, for as
long as one is waiting. Someone who should be able to open it at any time needs
the `approver` role, or the page granted to their role on the Roles page.

**Nothing in the chat can approve.** The connection can't, and an API key can't
unless its owner ticked *It may approve requests* when making it.

## Seeing and ending connections

- **The backend manager:** the dashboard's *API keys* page has a **Connected
  apps** section. It shows each app, whose account it uses, what it may do and
  when it was last used. **End** stops a connection at once.
- **Each person:** `GET /users/me/connections` lists your own connections, and
  `DELETE /users/me/connections/:id` ends one.
- **From an agent:** `list_backend_api_keys` returns them as `connections`, and
  `revoke_backend_api_key` with `connectionId` ends one.
- Disabling a person's account stops every connection they made at once: each
  call is refused while the account is disabled.

Each call through a connection appears in the audit log as an MCP call, with the
app's name beside it.

## Pasted keys still work

Nothing about keys changed. A client that accepts a header can still use
`Authorization: Bearer ngxk_…` as in [BACKEND-MCP.md](./BACKEND-MCP.md).

## For people building a client

The backend follows the MCP authorization spec (2025-11-25):

| What | Where |
|---|---|
| Protected-resource metadata (RFC 9728) | `/.well-known/oauth-protected-resource/mcp` (also at the root path) |
| Authorization-server metadata (RFC 8414) | `/.well-known/oauth-authorization-server` |
| The 401 challenge | `WWW-Authenticate: Bearer resource_metadata="…", scope="…"` |
| Clients | Client ID Metadata Documents (an https `client_id`), or registration at `/connector/register` (RFC 7591) |
| Authorize / token / revoke | `/connector/authorize`, `/connector/token`, `/connector/revoke` (RFC 7009) |
| Required | PKCE with S256, the `resource` parameter (RFC 8707), a redirect address that is https or loopback, matched exactly |
| Tokens | Public clients only (`none`). Access tokens last one hour. Refresh tokens rotate, and reusing one ends the connection |
| Scopes | `mcp:read`, `mcp:write`, `mcp:functions`, plus `offline_access` for a refresh token |

## Troubleshooting

- **Claude says it can't reach the server.** The backend must be public, over
  https on port 443. Open
  `https://your-backend.example.com/.well-known/oauth-protected-resource/mcp`
  in a browser. It should show a short JSON document.
- **The sign-in page offers no way to sign in.** Turn on at least one sign-in
  method in the dashboard's Sign-in page.
- **A magic link opens the wrong address.** Set Email → Base URL to the public
  address.
- **Claude connected but lists no tools.** Your account may not read anything
  yet. Check the collection's permissions for signed-in people, or tick *Read*
  when you connect again.
- **Claude can read but says it can't change anything.** Nothing is open to
  assistants yet, or not the thing you asked for. See *Opening a table, a
  function or a workflow to assistants*.
