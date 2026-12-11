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

   Untick anything you don't want, then press **Allow**.
5. Claude returns and lists the tools. The connector works on the phone too,
   with no second sign-in.

## What Claude can do once connected

It acts as **you**, never more:

- It sees only the rows your permissions let you see, and changes only the rows
  they let you change.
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
