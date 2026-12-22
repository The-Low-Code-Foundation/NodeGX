# @nodegx/client

Plain code beside a NodeGX backend: a game, a site or a script gets sign-in, records, saves, files, function calls
and live updates with one import. No dependencies; it runs in a browser, in Node 18+ and in a Cloudflare Worker.

```js
import { createClient } from '@nodegx/client';

const ngx = createClient({ url: 'https://my-game.example.workers.dev' });

await ngx.auth.logIn('ada', 'her password');
await ngx.records('Score').upsert('player', { player: 'ada', points: 42 });
const top = await ngx.records('Score').find({ order: '-points', limit: 10 });
```

A plain HTML page with no bundler can't resolve `'@nodegx/client'`. The package is one file with no dependencies,
so copy `node_modules/@nodegx/client/dist/index.js` next to the page and import that:

```html
<script type="module">
  import { createClient } from './nodegx-client.js';
</script>
```

A script on a server you own uses a key instead of a person, scoped to only what it needs:

```js
const hub = createClient({ url: process.env.HUB_URL, key: process.env.HUB_KEY, headers: { 'User-Agent': 'my-site/1' } });
await hub.functions.call('collect', { visits: 12 });
```

## What it does

| | |
|---|---|
| `auth` | `user`, `signUp`, `logIn`, `logOut`, `me`, `updateMe`, `signInAsGuest` then `keepGuest({ email, password })` (a guest keeps its records when it becomes an account), `requestMagicLink`, `requestEmailCode` / `verifyEmailCode`, `signInWith(provider)` then `completeSignIn()` on the page it comes back to (a magic link comes back the same way), `onChange` |
| `records(name)` | `find`, `first`, `get`, `create`, `update` (with `ifMatch` for a guarded write), `remove`, `upsert(field, row)`, `all` (every page), `count`, `relate` / `unrelate` |
| `functions.call(name, params)` | a cloud function, or a workflow the backend marks callable, as whoever is signed in; dates in the answer are `Date`s, as in records |
| `files` | `upload(name, data, { private, readers })`, `url(name)` (a signed address), `remove(name)` |
| `realtime` | `subscribe(collection, { where, load }, onEvent)`, `record(collection, id, onEvent)`, `close()` |
| `proposals` | what the app is waiting for a person to decide: `list({ status, limit, skip })`, `all()` (every page), `get(id)`, `approve(id)`, `edit(id, values)`, `reject(id)` |
| `request(method, path, body)` | one request on the wire, for what is not covered yet |

The session is kept in `localStorage` in a browser and in memory elsewhere; pass `session: { get, set }` to keep it
somewhere else (a desktop app's keychain, say). Two clients for one backend in one page share the stored session: give
the second `session: memorySession()` to keep it apart.

`files.upload` returns the stored file, whose `name` carries a prefix the backend adds: keep it, and pass it to
`files.url` and `files.remove`. `readers` names roles (`'role:crew'`), never a person's id.

## Live updates

A subscription reads the rows that match and keeps them current. Each change arrives as an event.

```js
const board = ngx.realtime.subscribe('Score', { where: { level: 3 } }, (e) => {
  if (e.type === 'error') return console.warn(e.error.message);
  draw(board.rows); // the matching rows now
});
const rows = await board.ready; // the rows at the start
board.close();
```

| `e.type` | when |
|---|---|
| `create` | a new row matches |
| `update` | a row you hold changed |
| `delete` | a row you hold was deleted |
| `enter` | a row changed and now matches |
| `leave` | a row changed and no longer matches |
| `error` | the subscription ended (refused for the person now signed in); it sends nothing more |

`e.record` is in the shape `find` answers. `realtime.record('Score', id, onEvent)` follows one record.

The backend's rules decide what arrives. A row the person may not read never arrives, and a detail they may not read
isn't in the record. A refused subscription makes `ready` reject with a `NodegxError` in the backend's words.

When the stream drops, the client opens it again after 1, 2, 4… up to 30 seconds. It then reads the rows again and
says what changed while it was down. When the person signs in or out, the client subscribes again as the new person:
rows they may no longer read `leave`, and rows they may now read `enter`.

A script that only reacts to what happens next can pass `load: false`. The client then reads no rows and holds none.
It cannot tell `enter` from `update`. After a drop it sends `{ type: 'resync' }` in place of the difference.

It uses `fetch` and reads the backend's event stream, so it needs no WebSocket and no `EventSource`. Browsers, Node 18
and later (Node 20 included) and Workers all have what it needs. On Cloudflare, an open stream keeps the backend's
Durable Object awake, and that time counts towards the plan. A backend with no live updates makes `ready` reject with a
`NodegxError` that says so.

## A person in the loop

A workflow with a `propose` step stops and asks a person before it acts: before it changes a price, sends an email or
refunds an order. What it asks waits in the backend. `proposals` is that list for whoever is signed in, so a page made
for one shop or one team can hold its own "waiting for you" and the person never has to open the back office.

```js
const waiting = await ngx.proposals.list(); // newest first
for (const p of waiting) show(p.title, p.reason, p.values, p.editable);

await ngx.proposals.approve(id); // do it as proposed
await ngx.proposals.edit(id, { price: 15 }, { note: 'Rounded up' }); // do it with this value changed
await ngx.proposals.reject(id, { note: 'Not this week' }); // don't
```

Each decision answers `{ proposal, run }`. `run` is the rest of the workflow, finished: its `status` and its `output`.
Pass `{ wait: false }` to get the answer as soon as the run has started. If the run could not start, `run` is `null`
and `proposal.resumeError` says why.

`list` takes `status` (`'waiting'` by default, or `'approved'`, `'rejected'`, `'all'`), `limit` and `skip`. `all()`
reads every page. `get(id)` reads one, and once it is decided, `decision` says who decided, when, and with which values.
`askedBy` says who asked, and through which app or key. `outcome` says what came of it.

The backend decides who sees and decides what:

| who | what they get |
|---|---|
| someone in one of the step's `deciders` roles (`approver` unless the step names others) | their proposals, and may decide them |
| whoever asked for it, when they don't decide it | `get` answers how it stands (`status`, `decision`, `outcome`), with no values or reason; 403 for a decision |
| anyone else signed in | an empty list; 403 for `get` and for a decision |
| nobody signed in | 401 |
| a value the step did not list in `editable`, or one the proposal does not have | 400, and it still waits |
| a proposal already decided (someone else got there first) | 409: read the list again |

`limit` and `skip` count the proposals this person may see. A script on a server decides with a key
that acts as a person and was made with *It may approve requests* ticked. Any other key decides nothing. Leave it
unticked on a key an AI assistant uses: with it, the assistant could approve what it asked for itself.

## The rules stay in the backend

This client never decides who may do what, and it takes no admin credential. A signed-out visitor, another player and a
key scoped to one function are refused what the backend's rules refuse.

When a call fails it throws a `NodegxError` with the backend's message, its `status`, and `signedOut` (the session has
ended; the stored one is cleared) or `overPlanLimit` (the Worker is past its Cloudflare plan for now). A 429 is asked
again as the backend says, three times by default.

## Licence

MIT.
