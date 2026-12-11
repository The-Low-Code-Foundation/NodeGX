# @nodegx/client

Plain code beside a NodeGX backend: a game, a site or a script gets sign-in, records, saves and function calls with
one import. No dependencies; it runs in a browser, in Node 18+ and in a Cloudflare Worker.

> **Not published yet.** This folder is the first slice of phase 137 BOS-001
> (`dev-docs/tasks/phase-137-the-backend-on-its-own/BOS-001-THE-CLIENT.md`). It has no `package.json` until the
> lockfile entry is made in the primary checkout (BOS-001 §5). Its spec is
> `packages/nodegx-backend/tests/bos-001-client.test.ts`.

```js
import { createClient } from '@nodegx/client';

const ngx = createClient({ url: 'https://my-game.example.workers.dev' });

await ngx.auth.logIn('ada', 'her password');
await ngx.records('Score').upsert('player', { player: 'ada', points: 42 });
const top = await ngx.records('Score').find({ order: '-points', limit: 10 });
```

A script on a server you own uses a key instead of a person, scoped to only what it needs:

```js
const hub = createClient({ url: process.env.HUB_URL, key: process.env.HUB_KEY, headers: { 'User-Agent': 'my-site/1' } });
await hub.functions.call('collect', { visits: 12 });
```

The rules stay in the backend. This client never decides who may do what, and it takes no admin credential.

When a call fails it throws a `NodegxError` with the backend's message, its `status`, and `signedOut` (the session has
ended; the stored one is cleared) or `overPlanLimit` (the Worker is past its Cloudflare plan for now). A 429 is asked
again as the backend says, three times by default.

## Licence

MIT.
