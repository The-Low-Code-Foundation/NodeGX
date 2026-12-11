# BOS-001 — The client: `@nodegx/client`

**Phase:** [138](README.md) · **Kind:** product · **Depends on:** R2, R4 (the first slice was built on the
recommendations) · **State:** 🔨 first slice built (§6), graded on a real backend; not yet a package, not published.

## 1. What is missing

A plain-code app, game, site or script reaches a NodeGX backend through its HTTP API, and every project that did so
wrote its own wrapper (README §3 row 6; the audit's appendix A). Each rebuilt the same things: which header carries
which token, the query tunnel (`_method: 'GET'`), `objectId` → `id`, paging with `limit` and `skip`, a 429 retry, error
209 meaning "signed out", the upsert header (one of them did the upsert by hand, as a GET then a PUT or a POST), and a
`User-Agent` for Cloudflare. The React export writes a good client into every exported app
(`packages/nodegx-export/src/emit/emitApp.ts:1809-2167`), and nobody outside an export can import it.

## 2. Scope

One package, `packages/nodegx-client`, published as `@nodegx/client`, licence MIT, no dependencies, ES module plus a
CommonJS build, types included. It runs in a browser, in Node 18+ and in a Cloudflare Worker (`fetch` only).

| part | calls | wire |
|---|---|---|
| `createClient({ url, key?, session?, storageKey?, retries?, headers?, fetch? })` | | |
| `auth` | `user`, `signUp`, `logIn`, `logOut`, `me`, `requestMagicLink`, `onChange`; then `requestEmailCode` / `verifyEmailCode`, `signInWith(provider)` (OAuth start, then `oauth/exchange` on return), `updateMe` | `/users`, `/login`, `/logout`, `/users/me`, `/auth/magic-link`, `/auth/email-code*`, `/oauth/*` |
| `records(name)` | `find`, `first`, `get`, `create`, `update`, `remove`, `upsert(field, row)`, `all(query, pageSize)`; then `count(where)`, relations | `/classes/:c[/:id]`, `X-NodeGX-Upsert`, `X-NodeGX-If` (a guarded update) |
| `functions.call(name, params)` | | `/functions/:name`, and BOS-002's callable workflows on the same route |
| `files` | `upload(name, blob, { private? })`, `url(name)` (a signed link) | `/files/:name`, `/files/:name/sign` |
| `realtime` | `subscribe(collection, where, onChange)` where the backend has it (not on Cloudflare yet: README §6) | `/realtime` |
| errors | one class, `NodegxError`: `status`, `code`, `signedOut`, `overPlanLimit` | 209 clears the session; Cloudflare's 1102 / 1027 said in words |

**Never in it:** the admin credential (no option takes one), any rule or permission check, an admin route. An
operator's script that needs `/admin/*` keeps calling it directly; a later `@nodegx/client/admin` is its own ruling.

## 3. Acceptance criteria

1. **Each runtime:** the same spec passes in Node, in a browser page (headless Chrome, a cross-origin page against a
   backend on another port) and in a Worker on workerd (`deploy cloudflare --local`), against a real backend.
2. **The hand-written clients' operations, one call each**, graded on a real locked backend: `hub.py`'s `rows`,
   `function`, `upsert`, `create`, `update`; `lib.mjs`'s session and key calls; Hearth's `query`, `create`, `update`
   and its "signed out" on 209; `reminders.js`'s upsert. A table in this file maps each to its call.
3. **The rules stay in the backend:** a signed-out visitor, another player and a key scoped to one function are each
   refused what the policy refuses, with a `NodegxError` in the backend's words.
4. **Preflight:** every header the client can send passes a cross-origin preflight on the backend (the fourth-time
   defect: EXP-011 §45, P121-TWO001, FED-002 each found a header missing from the allow-list).
5. **One copy:** a spec sends the same call through `@nodegx/client` and through the export's generated client and
   asserts the same request (method, path, headers, body), until the export imports the package (README §6).
6. **The tarball is MIT and alone:** `npm pack` holds `dist/`, `README.md`, `LICENSE` (MIT) and `package.json` with no
   dependency; the licence-reach script (BOS-004) finds no GPL-labelled input in the build.
7. **The skill:** a section in `nodegx-your-own-backend-editor`'s sibling, a new skill `nodegx-plain-code-beside`, says
   when to use the client (plain code beside a NodeGX backend), with the three BOS-005 shapes as examples.

## 4. Gates

- `cd packages/nodegx-backend && nice -n 19 npx jest --runInBand tests/bos-001-client.test.ts` (Node, against the
  service), then the package's own spec once it is a package.
- The browser arm drives Chrome: run it outside the shell sandbox (memory: the sandbox hangs Chrome).
- The Worker arm: `node packages/nodegx-backend/cloudflare/deploy.mjs <fixture> --local`, then the spec against it.
- `node packages/noodl-mcp/check-pack-paths.mjs` on the packed tarball.
- `node scripts/bugs.js check` for any bug filed.

## 5. Making it a package (not done in session 1, and why)

A new folder under `packages/` with a `package.json` is a new npm workspace (`package.json` `workspaces:
["packages/*", …]`). The lockfile then needs its entry, and `npm install` in a worktree writes into the primary
checkout's modules through the worktree's symlinks (`scripts/devtools/make-worktree.sh`, trap 3). So session 1 left
`packages/nodegx-client/` without a `package.json` and graded the source from `nodegx-backend`'s jest. The next
session, in the primary checkout: add `package.json` (`@nodegx/client`, MIT, `type: module`, `exports`, a build with
the repo's esbuild), run `npm install` once to write the lockfile entry, add the package to `test:packages`, and move
the spec beside it (it still boots `BackendService`, as a dev-dependency by path).

## 6. Session 1: the first slice

Built 2026-12-04 from the export's generated client, with the hand-written clients' operations as the cases:

| file | what |
|---|---|
| `packages/nodegx-client/src/index.ts` | `createClient`, `auth` (`user`, `signUp`, `logIn`, `logOut`, `me`, `requestMagicLink`, `onChange`), `records` (`find`, `first`, `get`, `create`, `update`, `remove`, `upsert`, `all`), `functions.call`, `request` (the escape hatch), `NodegxError`, `memorySession`, `localSession` |
| `packages/nodegx-client/README.md`, `LICENSE` | the four-line start, and MIT |
| `packages/nodegx-backend/tests/bos-001-client.test.ts` | the grade: a locked backend (enforcement on), a `Score` leaderboard with a unique `player` index, a function and a key scoped to it; 9 tests against it and 4 on a stub (429, retries, Cloudflare's plan limit, an address that cannot be reached) |

Not in the slice: files, realtime, email code, OAuth, `count`, the browser and Worker arms (AC1), the export
comparison (AC5), the package (§5), the skill (AC7). The run is recorded in the audit's §9: 13/13 in 2.2 s; red on
two client mutants (no session header: 7 red; 429 not retried: 1 red). What the run taught the spec: a public board is
`update: "creator"` with `creatorOwns: false` (the defaults' `creatorOwns: true` hides other players' rows), and the
policy file needs its `files` block or the backend refuses to start. Both belong in the skill (AC7).
