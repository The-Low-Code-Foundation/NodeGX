# @nodegx/client

Plain code beside a NodeGX backend: a game, a site or a script gets sign-in, records, saves, files and function calls
with one import. No dependencies; it runs in a browser, in Node 18+ and in a Cloudflare Worker.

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
| `request(method, path, body)` | one request on the wire, for what is not covered yet |

The session is kept in `localStorage` in a browser and in memory elsewhere; pass `session: { get, set }` to keep it
somewhere else (a desktop app's keychain, say). Two clients for one backend in one page share the stored session: give
the second `session: memorySession()` to keep it apart.

`files.upload` returns the stored file, whose `name` carries a prefix the backend adds: keep it, and pass it to
`files.url` and `files.remove`. `readers` names roles (`'role:crew'`), never a person's id.

## The rules stay in the backend

This client never decides who may do what, and it takes no admin credential. A signed-out visitor, another player and a
key scoped to one function are refused what the backend's rules refuse.

When a call fails it throws a `NodegxError` with the backend's message, its `status`, and `signedOut` (the session has
ended; the stored one is cleared) or `overPlanLimit` (the Worker is past its Cloudflare plan for now). A 429 is asked
again as the backend says, three times by default.

## Licence

MIT.
