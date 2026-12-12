# `@nodegx/client` before its first publish: proposals, and two export fixes (2026-12-12)

Branch `w3-client-proposals`, worktree `OpenNoodl-worktrees/w3-client-proposals`, cut from `backend-first` at
`6acf1e0d8`. Nothing pushed, published, deployed or merged.

| commit | what | bug row |
|---|---|---|
| `8c22c97f7` | `@nodegx/client` gets `proposals`; `GET /proposals` gets `skip` and pages by what the caller may see | OVN1212-PROPOSEPAGELESS (fixed), W3-PROPOSALPAGEBLIND (new, fixed) |
| `75fc46ea0` | `proposals.all` keeps its page size within the backend's most (1000) | the same |
| `96ac3858f` | an exported app's Subscribe To Changes registers with no credential | P138-EXPORTLIVEANON (fixed) |
| `a1eddfa4b` | an exported app reads a filter with two fields as both holding | OVN1212-EXPORTFILTERONEKEY (fixed) |
| the docs commit after them | the four bug rows, two notes on existing rows, the phase pages, this report | |

## 1. What changed

### The client's `proposals` (OVN1212-PROPOSEPAGELESS)

A person's own page can now hold the inbox a `propose` workflow step fills. Before, their app could only send them to
the back office.

```js
const waiting = await ngx.proposals.list();            // what this person may decide, newest first
await ngx.proposals.approve(id);                        // as proposed
await ngx.proposals.edit(id, { price: 15 }, { note }); // with a value changed
await ngx.proposals.reject(id, { note });
```

- Calls: `list({ status, limit, skip })`, `all(query, pageSize)`, `get(id)`, `approve`, `edit`, `reject`. Each decision
  answers `{ proposal, run }`; `{ wait: false }` answers once the run has started.
- It uses the client's one `request`, so the session header, a key, the 429 retry and "signed out" on 209 are the same
  as for every other call. No rule is in the client.
- It works with a person's session, and with a key bound to a person (a script on a server). A key with no person is
  refused by the backend.
- `all()` says each proposal once when a new one arrives between two pages, stops against a backend that ignores
  `skip`, and never asks for a page larger than the backend answers (1000).
- Size of the ES module: 23,140 → 24,200 bytes (gzip 6,787 → 6,964). Minified: 12,556 → 13,480 (gzip 5,224 → 5,540).
  No dependency added. The tarball's file list is unchanged.

### The backend's list (W3-PROPOSALPAGEBLIND, found while building the paging)

`GET /proposals` read the newest 200 proposals and then dropped the ones the caller may not see. So more than 200
waiting proposals for another role hid a decider's own, and there was no `skip`. Now `limit` and `skip` count the
proposals the caller may see. A `limit` or `skip` that is not a whole number is a 400 (it was ignored). Files:
`ProposalService.ts`, `ProposalStore.ts`, `src/server/proposals.ts`. `HttpServer.ts` was not touched.

### The export's realtime (P138-EXPORTLIVEANON, high)

`realtimeLib.ts` no longer sends the session as `Authorization: Bearer` on `POST /realtime/subscriptions`. With it,
every signed-in person's subscription in an exported app was refused 401. The line array was edited by hand, because
the generator its header names lived in a session scratchpad that is gone.

### The export's two-field filter (OVN1212-EXPORTFILTERONEKEY)

`noodlLib.ts` reads `{ a: …, b: … }` as an and-group, as the contract has since `9c466e13f`. This was worth more than
its "low": on `backend-first` the export's `the-noodl-api-travels.test.ts` was red, 10 of 35, because the runtime arm
no longer refused the filter the fixture called bad. The Noodl Desk's "Bad filter" is now two operators on one field.

### Docs

- `packages/nodegx-client/README.md`: a "A person in the loop" section and a row in the table.
- `create-nodegx` skill `nodegx-plain-code-beside`: a "What waits for the person" entry in section 4, and a pointer
  from section 3.
- `create-nodegx` skill `nodegx-your-own-backend-editor`: a "What waits for a person" section (the kit's
  `makeProposals`, which the skill did not mention, and the client for a staff page).
- P139's README (session 3) and BOS-001's scope table.

## 2. Test numbers

All in this worktree, Node 22.22.0, `nice -n 19`, `--runInBand`.

| what | result |
|---|---|
| `nodegx-backend` `tests/w3-client-proposals.test.ts` (new; a locked Node backend, the client's source) | 7/7 |
| mutants, `proposals-mutants.mjs` (11 in the client, 5 in the backend) | 16/16 killed; each of the 7 tests turned red by at least one |
| `nodegx-client` `npm test` (wire, pack, one-copy, plain-page, fn-dates) | 23/23 (5 new) |
| workerd `--local`, `proposals-arm.mjs` against `fixtures/tide-table` (port 8871), run twice | 13/13, 13/13 |
| a page on `127.0.0.1:8872` against workerd on `:8871`, `browser-proposals-arm.html`, in the desktop app's browser, run twice | 10/10, 10/10 |
| `nodegx-backend` `tests/p138-export-liveanon.test.ts` (new; the emitted lib's two requests on a locked backend) | 2/2; with the Bearer line put back: 1 red (401) |
| `nodegx-backend`, the suites beside: `p139-pil-kit`, `p139-pil-propose-and-decide`, `p139-pil-007-printer`, `bos-001-client`, `bos-001-realtime` | 50/50 (59/59 with the two new specs) |
| `nodegx-export` `tests/subscribe-to-changes.test.ts` | 45/45 |
| `nodegx-export` `tests/the-noodl-api-travels.test.ts` | 36/36 (10 of 35 red before) |
| `nodegx-export` `tests/html-the-backend.test.ts` | 22/22 |
| `nodegx-export` `hls001-corpus` | 4/4 after regenerating; one hash moved, `src/lib/realtime.ts` |
| `nodegx-export`, the whole suite | 184 of 187 files, 5,700 of 5,732 tests (29 skipped, 3 red), 1,430 s. The 3 red are not this branch's: see below |
| `create-nodegx` `npm test` | 44/44 (42/44 until the worktree's own link was made: §5) |
| typecheck: `nodegx-export` `tsc --noEmit`; `nodegx-backend` `tsc -p tsconfig.json` and the admin app; `nodegx-client` | 0 errors each |
| `nodegx-backend` `tsc -p tsconfig.tests.json` | red before and after: 8 errors before, 9 now (P138-BOS-SPECSTYPECHECK; the new spec adds one TS1479 of the same kind as `bos-001-client`'s) |
| `node scripts/bugs.js check` | 189 problems before and after; none in the rows touched |

The three red files in the whole export suite, each read:

- `html-a-drag.test.ts` E3 and `html-the-kits.test.ts` B1 open `templates/nightbook/nodegx.project.json`. That folder
  is not in git (0 tracked files); it exists only in the primary checkout, so both fail in any worktree.
- `date-column.test.ts` C1 pins two source lines of the backend's `AdapterFacade.ts` that `75212f1d5` (the client's
  live updates, already on `backend-first`) rewrote. Filed as W3-EXPORTDATEPIN, open. This branch touches neither file.

The red-before evidence for each fix: the paging mutant "backend filters after the page is read" is the old code
(the approver's list held 3 of 5); the liveanon spec with the old lib is 401; the two-field filter is the 10 red tests
above, and the new B5.

## 3. Decisions Richard owes

| # | question | what was built | why |
|---|---|---|---|
| 1 | May a decision be made in the person's own app, and not only in the back office? P139 put it in the back office. | Yes, for plain code (`@nodegx/client`). | The task said to build it. The routes always took a person's session, and the backend still decides who may. |
| 2 | Should a NodeGX **page** decide proposals too (a runtime node)? As one node or two (a list, a decision)? | Not built. | It is not small: ports and signals, a node-spec entry, the MCP's catalogue and picker, the export's copy. A pages app still sends its person to *Waiting for you*. |
| 3 | A bad `limit` or `skip` on `GET /proposals` is now a 400. Keep? | Yes. | It was silently ignored, which hides a paging mistake. The dashboard and the MCP send none; the kit sends a number when its caller gives one. |
| 4 | `hls001-corpus.sha256.json` was regenerated. Its header calls that "a design conversation". | One hash moved, `src/lib/realtime.ts`, which is the fix itself. | Checked by diffing the golden: no other line changed. |
| 5 | The Noodl Desk's "Bad filter" and `EXPECTED.md` were re-recorded. | Two operators on one field, `string: The condition on "done" has 2 operators`. | The old bad filter is a good filter now. B3's count went 12 → 11, counted from the runtime arm. |
| 6 | Publishing `@nodegx/client` 0.1.0. | Not done (yours). | The version is unchanged, 0.1.0. OVN1211-CLIENTUNPUBLISHED stays open until it is on npm. |

## 4. Follow-ups, not done

- **The kit's `makeProposals`** has no `skip` (it lists one page). Small; the kit is another lane's file.
- **The dashboard's *Waiting for you*** asks one page of 200 and has no "more". A decider with more than 200 waiting
  sees the newest 200.
- **A decider's deep page** reads every row before it (500 at a time). Nothing was measured past 212 rows.
- **`make-worktree.sh`** links only what the primary has, and never repoints an unscoped package (§5).
- **`realtimeLib.ts`'s generator** is gone; the next change to that lib is by hand too, unless the plain source is
  rebuilt from the array.

## 5. What was not run, and what the worktree needed

Not run:

- The whole `nodegx-backend` suite, `noodl-mcp` (its inbox suites read the same list route), the editor, `test:ci`,
  `test:packages`. Only the suites named in §2.
- A deployed Cloudflare Worker. The Worker arm is workerd `--local`.
- An exported app in a browser against a backend, for either export fix. Both are graded under jest (the emitted
  lib compiled and run, and for realtime its requests sent to a real backend).
- The Swift arm of the Noodl Desk (`the-same-graph-in-swift-s3.test.ts`): it builds only with
  `NODEGX_SWIFT_BUILD=1` and was not run. The Swift export has no filter walk of its own: its host carries the React
  export's emitted `lib/noodl` (`src/emit/swift/client.ts`), so the fix reaches it, unmeasured.
- The browser arm with a key. A key belongs on a server.

The worktree: `make-worktree.sh` left no `node_modules/@nodegx/client` and no `node_modules/@nodegx/where-contract`
(the primary has neither link), and `node_modules/create-nodegx` pointed at the primary's package, which made
`create-nodegx`'s tests 30 and 38 compare this branch's skills with `cline-dev`'s. All three links were made by hand
inside the worktree. Recorded on LAND1212-WHERECONTRACTLINK. `packages/nodegx-backend/dist` and
`packages/nodegx-export/dist` in a worktree are symlinks to the primary's, so neither package was built here; only
`packages/nodegx-client` was (its `dist/` is the worktree's own).

Left running: nothing. The local workerd (port 8871) and the page server (8872) were stopped by pid.
