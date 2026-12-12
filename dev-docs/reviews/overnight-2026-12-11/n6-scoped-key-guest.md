# n6: two backend audit items and the stranger's two new rows (overnight 2026-12-11)

Branch `n6-scoped-key-guest`, cut from `n5-stranger-fixes` 4f25f7cf2 with `make-worktree.sh`. Nothing pushed, merged,
published or deployed. Every `dist/` link `make-worktree.sh` made (15: seven package `dist` folders,
`noodl-runtime/dist-types`, eight files in `noodl-mcp/dist`) was turned into a real copy before anything was built or
run, so nothing here could write through into the primary checkout (N3-WTMCPDISTWRITE).

## In short

- **A rejected proposal hands on the proposed values** (OVN1211-REJECTNOVALUES). Fixed in the engine, as P139 reads:
  either route reads `previous.values.<name>`. P139's own AC3 spec is unchanged and green.
- **A workflow can go through every record it found** (OVN1211-REVIEWUNROLLED). `for-each` takes
  `"workflow": "<piece>"` and runs it once per item, through the same path as `run-workflow`. That was small and safe,
  so it is built, not left as a design: 45 products, 45 suggestions, each proposed.
- **An API key for one collection** (audit item 10): `classes:Score:write`, `classes:Score:read` and `classes:Score:*`
  cover that collection only, on every route that checks a key's data scope.
- **A guest account that keeps its saves** (audit item 9). `POST /auth/guest`, then `POST /auth/guest/upgrade
  { email, password }` keeps the **same** account. In `@nodegx/client`: `auth.signInAsGuest()` and `auth.keepGuest()`.
  Graded on Node and on workerd (`wrangler dev`).
- **One more row, found and fixed while building the upgrade** (OVN1211-PUTUSERNAMECLASH): a person, or a guest,
  could rename themselves to another account's username.

## Rows

| # | row | result | commit | regression (run) |
|---|---|---|---|---|
| 1 | OVN1211-REJECTNOVALUES | fixed in the engine. P139's design: the decision records "the final values" and the next step reads them as `previous.values` on either route; its AC3 spec pins that a rejection records no values of its own. So the run a rejection continues reads the proposed values unchanged (`decision.values ?? proposal.values`), and `decision.values` stays absent on a rejection. The step's output docs and the plain-code skill say it. Control: the rejected route's row had a null id and a null price | e5080e36e | `nodegx-backend/tests/ovn1211-reject-values.test.ts` 3/3; P139's `p139-pil-propose-and-decide`, `p139-pil-kit` and n5's `ovn1211-propose-per-row`: 17/17 together |
| 2 | OVN1211-REVIEWUNROLLED | built, not left for a ruling (details below). `for-each` takes `params.workflow` in place of `ref`: each item runs that piece as its own recorded run, `body.item` and `body.index`, through `runPiece`, the code `run-workflow` already ran (depth guard, cancel, caller, the recorded child run). A ring through it is refused at save; naming neither or both is refused in words; a piece still may not `propose`. The MCP's `ref` description, the step catalog and the plain-code skill say it; the canvas does not ring a for-each that names a workflow. Control (HEAD sources): 3 of 4 fail, the definition refused | b8456d91f | `nodegx-backend/tests/ovn1211-for-each-workflow.test.ts` 4/4; the workflow, pieces and catalog specs 189/189 |
| 3 | audit item 10: a key for one collection | built. `classes:<Collection>:read`, `:write`, `:*`. Covers the record routes, `/api/_batch` per operation, the row-ACL bypass, realtime delivery, and a bound key, which stays ANDed with its user's rule. A route that names no collection counts only the all-collection scopes. A system collection cannot be named. The admin key page keeps such a scope through an edit (before, `fromScopes` dropped it and a save lost it), shows it as a box to untick, and names it in the list. The MCP's scope description, `BACKEND-ACCESS-CONTROL.md` and the plain-code skill say it. Control: 6 of 7 fail | 9048c2db9 (skill line in 41493e764) | `nodegx-backend/tests/audit-2026-12-item10-collection-key.test.ts` 7/7; the key, scope, security, ACL, realtime and admin-app specs 183/183 |
| 4 | audit item 9: a guest account | built (details below). The whole suite then caught two rules the routes broke, both fixed: `roles` on every response that hands out a session (HLT-024), and the `auth` rate-limit class (BAK-009). Control: both routes 404 | 41493e764, 2ef3d3142 | `nodegx-backend/tests/audit-2026-12-item9-guest.test.ts` 8/8 (one case through `@nodegx/client`); `bos-001-client` green; the account, session and sign-in specs 209/209 after BMG-004's pinned column list gained `guest` |
| — | items 9 and 10 on workerd | graded. One set of HTTP cases runs against a `BackendService` and against the Worker bundled from this branch by the deploy's own `buildWorker`, under `wrangler dev` (4.171.1, Node 22.22, records in the Durable Object). The cases: a guest saves, keeps the account, and a new sign-in finds the save; the 11th guest from one address is refused; `classes:Score:write` writes scores and reaches nothing else | 74398c178 | `nodegx-backend/tests/audit-2026-12-items9-10-workerd.test.ts`: Node 3/3, workerd 4/4 (with the Worker-answers check) |
| 5 | OVN1211-PUTUSERNAMECLASH (new, found here) | fixed. Found while building the upgrade: `_User.username` has no unique index, and `PUT /users/:id` didn't check, so Bo renamed himself to `ana` (200), the backend held two accounts named `ana`, and `/login` signed in whichever row came first. A guest could do it with no signup at all, so it belongs to item 9. Now 400 (202 for a name, 203 for an address). Control: 2 of 3 fail | b7d0718c8 (row 770167fec) | `nodegx-backend/tests/ovn1211-put-username-clash.test.ts` 3/3; with the guest, BMG-004, `bos-001`, system-users and account specs 84/84 |

### Why REVIEWUNROLLED was built and not left for Richard

The task said: build it if `for-each` over a Find's results is a small, safe addition, otherwise write the design. It
was small, because the step already existed and only its unit changed: a function per item, or now a workflow per
item. It was safe, because nothing new runs: each item goes through `runPiece`, lifted out of `run-workflow` unchanged.
So the guards that already keep pieces safe apply as they are: the depth limit, the ring refusal at save (`pieceOf` now
names a for-each's piece too), cancellation, the caller and the recorded child run. And a piece still cannot wait for a
person. The engine's scheduler, the db-change depth guard and `propose` are untouched. To reverse it, drop the
`workflow` param and its validation; the four files are in b8456d91f.

### The guest account, as built

- `POST /auth/guest` makes a `_User` with `username: guest-<16 hex>`, no password, `guest: true` and
  `emailVerified: false`, and answers `{ objectId, username, guest, sessionToken }`. What the guest makes is owned by its
  `objectId` (creatorOwns), so another guest sees none of it.
- `POST /auth/guest/upgrade { email, password, username? }`, with the guest's session, saves the address (lower-cased),
  a password and `guest: false` on the same row. The username is the address unless one is given. A name or address
  another account has is refused (202, 203), as a signup refuses it. An account that was never a guest is refused. The
  session that asked stays signed in, and `/login` with the address and password reaches the same `objectId` and its
  records.
- **Who may make guests.** Guests follow the backend's signup rule (`signup: "nobody"` makes none), as OAuth and magic
  links already do. One address makes at most 10 guests an hour (`GUEST_POLICY`); an upgrade has the budget of a
  sign-in.
- `guest` is a server-owned column (`ACCOUNT_COLUMNS`, `ADMIN_ONLY_USER_FIELDS`): no signup or `PUT /users/:id` sets or
  clears it, and readers bound by the row ACL don't see it on someone else's account.
- Taught in `BACKEND-AUTH.md` (a section and two reference rows), the `@nodegx/client` README and types, and
  `nodegx-plain-code-beside` §4.

## Gates

Run as `nice -n 19 … --runInBand`, one heavy job at a time. Each waited for another session's suite (n4's, then n7's)
to finish first.

| gate | n6 | n5 (backend-first + n5) | verdict |
|---|---|---|---|
| nodegx-backend, whole suite | 372 files: 4,095 passed, 14 failed (7 files), 258 skipped. Every file loaded, because the export `dist` is a real copy here | 366 files plus the 47 export files re-run: 4,069 passed, 12 failed | **3 new red, from n6's own guest routes, now fixed (2ef3d3142) and green when re-run:** `hlt-024-exchange-roles` ×2 (every response that hands out a session carries `roles`) and `ops-rate-limit` ×1 (a route that obtains a session is in the `auth` class). The other 11 are n5's own: `deploy-assets`, `community-cfsecrets`, `p135-odt003` ×2 (red at backend-first), `isl045` ×6 (the viewer runtime a worktree lacks) and `ac2-page-editor-drag-drive` ×1. n5's `dep-002` flake passed here |
| noodl-mcp, whole suite | 308 files: 5,128 passed, 5 failed (4 files), 11 skipped; 677 s | 308 files: 5,128 passed, 5 failed (the same 4 files) | **no new red.** `instructions` ×2, `tpl013Edition` and `sbr013Doctrine` are red at backend-first; `own019PreviewOwnedBackend` is the worktree's missing viewer runtime |
| every spec n6 added | `ovn1211-reject-values` 3/3, `ovn1211-for-each-workflow` 4/4, `audit-2026-12-item10-collection-key` 7/7, `audit-2026-12-item9-guest` 8/8, `ovn1211-put-username-clash` 3/3, `audit-2026-12-items9-10-workerd` Node 3/3 | — | green, and each control (HEAD's sources) fails as its header says |
| workerd (`wrangler dev` 4.171.1, Node 22.22) | `audit-2026-12-items9-10-workerd` 7/7, run twice (before and after the HLT-024 fix) | — | green: guest, upgrade, the 10-an-hour limit and the one-collection key behave on the Worker as on Node |
| MCP token budget (`toolDisclosure`, `tvw009Vocabulary`, `backendTools`) | 60/60 after each MCP description change (`ref`, the scope list) | green | green: no resident tool added; two parameter descriptions grew by a clause |
| create-nodegx `node --test` | 44: 42 pass, 2 fail (`--vibe`, `--cline` wrappers) | the same | harness, as n5 recorded: the wrappers resolve `create-nodegx` from the primary checkout |
| nodegx-client `node --test` | 16/16 (build + specs) | 16/16 | green; the guest calls are graded against a real backend in the guest spec and in `bos-001-client` (green) |
| editor canvas (`WorkflowDocument.resolveRef`) | not run | — | a two-line guard; no unit spec reaches it, and the editor's Electron `test:ci` was not run |
| `node scripts/bugs.js check` | nothing about any OVN1211 row | — | green for this branch's rows (the 189 problems are older rows) |

The suites rewrote 156 committed screenshots under `phase-121` and `phase-140` as they drove. They were restored with
`git restore --worktree` in this worktree only, as n5 did.

## Needs Richard

Each is a reversible default taken because nobody was awake.

1. **A rejected route reads the proposed values** (REJECTNOVALUES). A route that told a rejection apart by `values`
   being empty would now see values. Nothing in the repo or the kit does that, because the route itself names the
   decision. To reverse it, change `decision.values ?? proposal.values` back to `?? {}` in `ProposalService.ts` and
   say "read `previous.proposed`" in the docs, as the row's first fix suggested.
2. **`for-each` runs a workflow per item, built without the ruling the n5 row asked for.** The reasons are above. To
   reverse it, see b8456d91f.
3. **Guests follow the signup rule; there is no switch of their own.** A backend that lets people sign up but wants no
   guests can't say so today. The smallest reversal is an `auth.json` flag that `guest()` reads before the signup rule.
4. **10 guests an hour from one address.** A classroom behind one router, with 30 children starting a game at once,
   would meet the limit after 10. It is the `GUEST_POLICY` constant in `oauth-routes.ts`; it isn't configurable yet.
5. **Guest accounts are never cleaned up.** A guest whose device loses its session stays a row with no way in. A sweep
   of guests idle for N days, like the file sweep, is a follow-up.
6. **The upgrade takes an address and a password only.** Keeping a guest through a magic link, an email code or a
   provider isn't built, and the upgrade sends no verification email even when `sendOnSignup` is on (`emailVerified`
   is left false).
7. **The admin key page can't make a key for one collection.** It keeps, shows and drops one, but a new one is made
   through `POST /admin/keys` or the MCP's `create_backend_api_key`. A per-table picker is the follow-up.
8. **Realtime and a key for one collection.** A key scoped to one collection, subscribed to realtime, gets that
   collection's rows, but its field mask is computed as a reader's (`hiddenFor` names no collection), which is
   stricter than the same key over HTTP. Nothing uses a scoped key for realtime today.

## Harness notes for the next worktree session

- `make-worktree.sh` still makes `dist/` links into the primary (15 here). The loop that turned them into real copies
  is `find . \( -name node_modules -prune \) -o -type l -print | grep -E "/dist(-types)?(/|$)"`, then `rm` and
  `cp -R` each link's target. Run it before any build, pack or suite.
- The workerd half of the new spec is opt-in, as P140's is. It needs wrangler 4 (npx's cache has 4.171.1) on Node 22.12
  or later (`PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"`), and `NODEGX_AUDIT_WORKERD=1`.
- The MCP's specs run on jest (`node_modules/.bin/jest`), not vitest: vitest answers "describe is not defined".
