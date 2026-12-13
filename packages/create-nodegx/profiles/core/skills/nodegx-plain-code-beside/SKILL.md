---
name: nodegx-plain-code-beside
description: "How to give code the person writes themselves (a site in plain HTML, a game, a script, an app in another framework) a NodeGX backend: sign-in, records, saves, files, a leaderboard and server logic, with the rules kept in the backend and a back office at /_admin. LOAD when the person wants a backend for code of their own rather than an app with NodeGX pages, or when a project was made with create_project backendOnly."
user-invocable: false
---

# A NodeGX backend for code the person writes

The person writes the front themselves. NodeGX gives it sign-in, records, saves, files and server logic. The backend
keeps the rules, so a player can't post a fake score and a reader can't see another reader's drafts. The person
manages it all from the backend's own back office, at `/_admin` on its address.

Their code reaches the backend through one package, `@nodegx/client`. Don't write a fetch wrapper of your own. The
client already handles the session, the errors, the retries and the paging.

## 1. Make the project

Ask the person first: "pages, or a backend for your own code?" For their own code, call `create_project` with
`backendOnly: true`. Name the tables in `backend.collections`, with their fields. What may never happen twice (a
court at an hour, one vote each) is `unique` on its table, `unique: [["court", "date", "hour"]]`: the backend refuses
the second one even when two arrive at once, which a look-then-write check can't. The project then has no page and no
router. Its rules are locked from the start: nobody reads or writes anything until a rule allows it.

Then call `provision_backend`. The tables already declared are made on it. The result gives the backend's address.
The person's back office is `<address>/_admin`, and they sign in there with their own account, never the admin key.
Once they have an account, give a role the pages and tables they work in with `set_backoffice_access` (`addMembers`
names them by email). Then tell them: open `<address>/_admin` and sign in with your email and password. Someone who
approves what a workflow proposes goes in the built-in `approver` role, and sees *Waiting for you*.

## 2. Open what each table needs, and no more

The locked defaults let a signed-in person read and change only the records they made. Open a table further with
`set_collection_permissions`:

- **A board anyone reads, each row changed only by its maker:** `find` and `get` `"public"`, `update` and `delete`
  `"creator"`, and `creatorOwns: false`. With `creatorOwns: true` (the default) each person sees only their own rows,
  so a top-ten board would show one row.
- **Something people read before signing in:** `find` and `get` `"public"`.
- **Something only server logic writes:** `create` `"nobody"`, and the write happens in a workflow with `"runAs": "system"` (section 3): without it the workflow writes as the caller, and the table refuses them.
- **A row someone may change one field of** (tick `paid`, never the amount): a table's rule covers the whole row. A
  role that may `update` the table may change every field of it. Set `update` to `"nobody"`. A callable workflow with
  `"runAs": "system"` (section 3) changes the one field. Its `functions.<id>` rule says who may call it.

Test it as two people: what one makes, the other must not change.

## 3. Logic that must run on the server

Put it in a backend workflow marked callable: `create_backend_workflow` with `callable: true`. The person's code calls
it with `functions.call('<id>', params)`. It runs as whoever is signed in, so its record steps get exactly what that
person's own requests would get. `params` arrive as `body.*`, and the person as `caller.id`, `caller.roles` and
`caller.email`. Its `return` step is the answer.

Who may call it is the `functions.<id>` rule in `nodegx.security.json` (`call`, and `rateLimit` for a limit per caller,
applied when the backend's rate limiting is on). A workflow that must write what the caller may not, like the best score
on a board nobody writes directly, needs `"runAs": "system"` in that same rule. Say so to the person: it is the one
place the rules step aside. A record it creates is still the caller's, as if their page had made it: they see their
own booking, and nobody else does. To share one, give the step an `ACL` field (`{ "*": { "read": true } }`).

**When the person must approve what the app does** (a price change, an email, a refund), the workflow asks them with a
`propose` step and does the thing on its `approved` route. Don't build a table of suggestions and an approve button:
the backend's inbox already does that. A run waits on one proposal, so when a review suggests many things, ask about
each one in its own run. The review writes one row per suggestion: to go through every record it found, a `find-records`
step then a `for-each` with `"workflow": "<piece>"` runs that piece once per record (it reads `body.item`), however many
there are, so never write one step per record. A row-change trigger
(`create_backend_trigger`, `type: "db-change"`) on that table's `create` starts a small workflow for each row:

```json
{ "id": "decide-price", "entry": "ask", "steps": [
  { "id": "ask", "kind": "propose", "params": {
      "title": { "$path": "body.productName" }, "reason": { "$path": "body.reason" },
      "values": { "price": { "$path": "body.suggestedPrice" }, "productId": { "$path": "body.productId" } },
      "editable": ["price"] },
    "routes": { "approved": ["apply"], "rejected": ["skip"] } },
  { "id": "apply", "kind": "update-record", "params": { "table": "Product",
      "record": { "$path": "previous.values.productId" }, "fields": { "price": { "$path": "previous.values.price" } } } },
  { "id": "skip", "kind": "transform", "params": { "output": { "rejected": true } } } ] }
```

The trigger: `dbChange: { collection: "PriceSuggestion", actions: ["create"] }`, `target: { kind: "workflow", name:
"decide-price" }`. Either route reads `previous.values.<name>`: on `rejected`, the proposed values, unchanged. The person decides in `/_admin`, under *Waiting for you*. Put them in the built-in `approver` role
(`assign_role_user`) so they sign in with their own account, not the admin key. Their own page can hold the same
inbox: `proposals` in section 4.

## 4. The client in their code

```js
import { createClient } from '@nodegx/client';

const ngx = createClient({ url: 'http://127.0.0.1:8090' }); // the backend's address

await ngx.auth.signUp({ username: 'ada', password: 'her password' });
const best = await ngx.functions.call('submit-score', { points: 42 });
const top = await ngx.records('Score').find({ order: '-points', limit: 10 });
```

- **Sign-in:** `auth.logIn`, `auth.signUp`, `auth.requestMagicLink(email)` (an email link), `auth.requestEmailCode`
  then `auth.verifyEmailCode`, or `auth.signInWith('google')`. A magic link and a provider both come back to the page
  with the session in its address: call `auth.completeSignIn()` when that page loads.
- **A game that saves before anyone signs up:** `auth.signInAsGuest()` on the first screen. The guest's records are
  theirs, as any account's are. Later, `auth.keepGuest({ email, password })` keeps the same account (the same id, so
  the saves stay) and from then on `auth.logIn(email, password)` reaches it on any device. Only the session reaches a
  guest, so offer to keep it before it matters. Guests need the backend's sign-up rule to let anyone sign up (`set_backend_enforcement` with `signup: "public"`; `"nobody"` closes it). The backend starts at most
  ten new guests an hour from one address, so a test signs its guest in once and keeps that session
  (`createClient({ url, session })`): a new guest for every check is refused at the eleventh.
- **Records:** `find`, `first`, `get`, `create`, `update` (`ifMatch` refuses the write if the row changed under you),
  `remove`, `count`, `all` (every page of a long list), `upsert(field, row)`. `upsert` needs that field unique,
  declared with the table (`unique: ["player"]`, section 1). It takes one field. For a table unique on a pair
  (`unique: [["site", "hour"]]`), `create` the row. When the backend refuses a second one, `find` the first and
  `update` it.
- **Files:** `files.upload(name, data, { private: true })` returns the stored file. Keep its `name`: the backend adds a
  prefix to the one you gave. `files.url(storedName)` gives a signed address for a private file. `readers` names roles
  (`'role:crew'`), never a person's id.
- **Live updates:** `realtime.subscribe(collection, { where }, onEvent)` reads the rows that match and keeps them
  current in `.rows`. Each change is an event: `create`, `update`, `delete`, `enter` (now matches), `leave` (no longer
  matches), or `error` (the subscription ended). The backend's rules decide what arrives, so a board that only some
  people may read needs no check in the page. After a dropped connection or a sign-in, the client subscribes again and
  says what changed. A top-ten board:

  ```js
  const board = ngx.realtime.subscribe('Score', { where: { level: 3 } }, () => {
    draw(board.rows.sort((a, b) => b.points - a.points).slice(0, 10));
  });
  draw((await board.ready).sort((a, b) => b.points - a.points).slice(0, 10));
  ```

- **What waits for the person:** when the person should decide on their own page and not in `/_admin`, use
  `proposals`. `proposals.list()` answers what the signed-in person may decide, newest first, each with its `title`,
  `reason`, `values` and `editable` (the values they may change). `proposals.approve(id)`, `proposals.edit(id, {
  price: 15 })` and `proposals.reject(id, { note })` decide one and answer `{ proposal, run }`, where `run` is the rest
  of the workflow, finished. The backend shows and takes a decision only from someone in the step's `deciders` (the
  `approver` role unless the step names others), so the page checks nothing itself: anyone else gets an empty list and
  a 403. A 409 means someone decided it first, so read the list again. Never keep your own table of what was decided:
  `proposals.list({ status: 'all' })` has it, with who and when. A call that reaches a `propose` step answers its
  caller at once with nothing (`functions.call` resolves `null`), because the rest runs after the decision. So the
  page says "waiting for approval" itself, and shows the outcome from a record the two routes update.

  ```js
  for (const p of await ngx.proposals.list()) {
    row(p.title, p.reason, p.values, {
      approve: () => ngx.proposals.approve(p.id),
      change: (price) => ngx.proposals.edit(p.id, { price }),
      reject: (note) => ngx.proposals.reject(p.id, { note })
    });
  }
  ```

- **A script on a server** uses a key, not a person: `createClient({ url, key })`. Make the key in `/_admin` (API keys),
  scoped to the one function or table the script needs (`functions:submit-score`, or `classes:Score:write` for one
  table). `write` creates and changes rows but never deletes: deleting is its own scope (`classes:Score:delete`), and
  reading is `classes:Score:read`. A script that must read back what it wrote gets `read` as well.
- **A script in another language** (Python, a shell with `curl`) speaks HTTP to the same address, with the key as
  `Authorization: Bearer <key>` and JSON bodies. `POST /classes/Visit` with the row creates one. `POST /classes/Visit`
  with `{ "_method": "GET", "where": { "site": "north" }, "order": "-createdAt", "limit": 10 }` reads, and answers
  `{ "results": [...] }`. `PUT /classes/Visit/<objectId>` changes one, and `POST /functions/<name>` calls a function
  and answers `{ "result": ... }`. A date is sent as `{ "__type": "Date", "iso": "2026-12-12T10:00:00.000Z" }`. A
  refusal is a 4xx status with `{ "error": "<the backend's words>" }`.
- **A record's id** is `id` in the client and `objectId` everywhere else: in a workflow step
  (`upstream.<step>.record.objectId`), over HTTP, and in `/_admin`. They are the same value.
- **A plain HTML page with no bundler** can't resolve `'@nodegx/client'`. Install the package anywhere, copy its
  one file, `node_modules/@nodegx/client/dist/index.js`, next to the page as `nodegx-client.js`, and import it with
  `<script type="module">import { createClient } from './nodegx-client.js'`. Delete the install afterwards: the page
  needs only the copied file.
- **Two clients in one page** share the browser's stored session. Give the second its own:
  `createClient({ url, session: memorySession() })`.

When a call is refused, the client throws a `NodegxError` with the backend's own words, its `status`, and `signedOut`
when the session has ended. Show the person's user that message rather than a guess.

To start it again another day (the backend stops with the agent's session): `npx @nodegx/preview <the project's
folder>`. For a project with no pages it starts the backend and prints its address and `/_admin`. The person's own
page is served however they like beside it.

## 5. Putting it online

`npx @nodegx/backend deploy cloudflare <the project's folder> --no-bucket` (the `nodegx-putting-it-online` skill has
the steps, and says when to leave `--no-bucket` out).
For a project with no pages it builds no site and runs no bundler. The Worker answers the API, and `/_admin` is the
back office there too. Point the client's `url` at the address the deploy prints. The person's own code is hosted
wherever they like.

## Three shapes

- **A plain HTML site with comments to approve:** readers sign in with `requestMagicLink`. A `Comment` table has a
  `status` field that starts as `pending`. Signed-in readers `create`, and nobody may `find`. A callable workflow with
  `"runAs": "system"` returns the approved comments of one post, so a pending one is never sent to a page. The person
  approves comments in `/_admin` by changing `status`.
- **A game with a top-ten board:** players sign up. A callable `submit-score` workflow finds the caller's row, keeps
  the higher score, and returns the best. The `Score` table is public to read and written by nobody but that workflow.
- **A script that sends numbers every hour:** a key scoped to one function or one table. `records('Visit').create(…)`
  each hour, and the dashboard is `/_admin` or a page of the person's own that uses `all()`.
