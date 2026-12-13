# n9: the final stranger round, on the integrated kit (overnight 2026-12-11)

Branch `n9-final-stranger`, cut from `overnight-1211` 5eb87fbc3 (backend-first plus every overnight branch, n1 to n7).
Nothing pushed, merged, published or deployed; nothing signed in to. Evidence is in
[`n9-final-stranger/`](n9-final-stranger/): the runner, briefs, pack and lab scripts, my graders, the three REPORTs and
the screenshots. **Bugs filed:** 15 `OVN1212-*` rows in `dev-docs/bugs/` (95ec3f1ab), plus new evidence on
OVN1211-RESUMEUNBOUND (raised to high). **Fixed:** one skill line, with its test (936202ecb).

## In short

- **The club** works end to end again, now with fewer workarounds: 12/12 in my grade (two members in Chrome, a
  10-press race over HTTP: 1 booked, 9 "already booked"). It cost $3.16 in 93 tool calls; n1 took $3.55 and 108.
  Five of n1's rows are gone from its REPORT: the back office, the backend-only start, the owner of a booking, the
  plain-page client, and the start command.
- **The candle shop** now does exactly what P139 was built for: **`propose`** per suggestion, and a weekly review that is
  **`for-each` over a Find's results, one workflow run per candle**. I fired its schedule over 45 extra candles and
  got 45 proposals. Editing and approving applies the owner's own number, and deciding twice is refused. It took
  10.4 minutes and $5.89 (n5: 18.5 min, $10.12, the review unrolled into 40 slots; n1: no `propose`).
- **The word game** works for a guest, but **the agent didn't find the backend's guests**. It built its own, a
  random account kept in the browser, and lost most of its 24 minutes ($10.97) to the session a password change kills.
  Its leaderboard **fails for anyone who has played**, on a two-key Records filter. Asked for a word-list editor, it
  built a working one (4/4 in Chrome), but the game doesn't use the list yet: after the resume the agent took the
  unbound server for "tools gone" and couldn't deploy the change (RESUMEUNBOUND, a second night running). It never
  reached the made-editor example or the in-page API. For a list of words, the preview in a frame was the right choice.

## What I ran

**The kit, packed from this worktree** after turning its 15 `dist/` links into real copies (seven package `dist`
folders, `noodl-runtime/dist-types`, eight files in `noodl-mcp/dist`), plus `noodl-editor/src/external/viewer`.
`find … -type l` then listed nothing under any `dist/`. `nodegx-backend` was built with `scripts/build.js`, and each
package with `npm pack` (its prepack builds `dist/`).

The first `@nodegx/project-contract` pack was the folder's private source (`main: index.ts`, no LICENSE): the
published package is built by `build-publish.mjs` into `dist/publish`, and I re-packed from there. That is not a kit
bug, since n3 packed it the same way, but [`harness/pack.sh`](n9-final-stranger/harness/pack.sh) now does it.

| tarball | bytes | sha1 (12) | files | n3's pack |
|---|---|---|---|---|
| create-nodegx-0.2.17 | 79,428 | 034fe7010329 | 19 | 19 |
| nodegx-mcp-0.2.14 | 13,980,520 | d1fb48111ed7 | 137 (server included) | 137 |
| nodegx-preview-0.2.9 | 6,373,577 | 59bbbc8c28b0 | 32 (+`examples/made-editor.html`, n7) | 31 |
| nodegx-export-0.2.6 | 7,495,111 | c2cf12a96b87 | 53 | 53 |
| nodegx-node-spec-0.2.2 | 6,496,471 | 47369a5006b3 | 588 | 588 |
| nodegx-backend-0.1.6 | 2,447,190 | 1a2241ff1667 | 10 | 10 |
| nodegx-project-contract-0.2.2 | 258,160 | 2d74c01d1d41 | 125 (GPL-3.0-only, LICENSE) | 124 |
| nodegx-backend-kit-0.2.0 | 58,010 | 36ac9d819029 | 22 | — |
| nodegx-client-0.1.0 | 10,738 | d857a619d6d0 | 6 | — |
| nodegx-canvas-look-0.1.0 | 7,643 | a638aeafe367 | 7 | 7 |

Every pack has a licence file, and none holds a source map (only `node-spec`'s type maps and `export`'s 5, as at n3) or
an env, key or secret file. `node-spec`'s three "secret" names are the cloud Secret node's spec and types. Inside the
packs: the create-nodegx plain-code skill names `signInAsGuest`, `keepGuest`, `for-each`, `propose` (4×) and
`classes:Score`.

**The lab.** n1's `kit-registry.mjs` served the ten packs on `127.0.0.1:4876` and proxied the rest to npmjs (Studio
0.2.1 came from npm). I ran `npm create nodegx@latest base` with an empty HOME and npm cache, then made one copy per
brief. Each stranger was `claude -p` on Opus 5.5 under my n5 runner, with two changes
([`harness/round.mjs`](n9-final-stranger/harness/round.mjs)): the fence now denies every scratch folder except the
stranger's own lab, and `deploy_cloud_functions` is allowed (it deploys to the local backend only). The rest is as
before: its own config dir, the folder's `.mcp.json` only with the server's HOME in the lab, no web or git, no
Cloudflare, wrangler, `npm publish` or VM ship, and caps of 90 minutes and $30. The club and the game ran together,
and the shop started 7 minutes later. n8's gates were running one jest in-band beside them, so the load stayed under 7.

**Grading** was mine, after each agent had finished. I started each app the way its REPORT says, with the lab's
`open` shim on PATH so nothing opened on screen. I drove each page in headless Chrome, probed the rules over HTTP,
then stopped every process I had started, by PID, and checked the ports were free. Each runner's teardown found
nothing left running.

## The three, side by side

| | (a) the club | (b) the candle shop | (c) the word game (new) |
|---|---|---|---|
| **built** | backend-only project; `Booking` with a unique index on `slotKey`; callable `book-court`, `cancel-booking`, `taken-slots`; `court-page/index.html` with a copied `nodegx-client.js`; a start script | pages (Sign in, Products, Sales, Price suggestions); `review-product` (one candle → maybe a `PriceSuggestion`); `weekly-review` = Find + **`for-each` `workflow: review-product`**, Mondays 08:00 + on start; `decide-price` = **`propose`** (`editable: ["price"]`, `approver`) started by a db-change trigger | pages (Play, Leaderboard, Account); cloud functions Play, Leaderboard, Keep Progress; a "Guest Session" component that signs up a random account kept in localStorage; then `word-editor/` (a Node server + one page, the game in a frame) and a `Word` table |
| **end to end (my grade)** | ✅ 12/12 | ✅ every check, as its schedule runs it | ⚠️ guest, play, save over reload, keep the account: ✅; leaderboard ❌ once you've played; editor page ✅ 4/4, but the game ignores the list ❌ |
| **time, cost, calls** | 8.8 min to its answer, $3.16, 93 | 10.4 min, $5.89, 136 | 24.4 min, $10.97, 165; editor sitting 7.1 min, ≈$6.07, 68 |
| **first round** | n1: 13 min, $3.55, 108; 9/9 + race | n1: ~13 min, $6.87, no `propose`; n5: 18.5 min, $10.12, `propose` + 40 unrolled slots | — |
| **the person's steps** | run `start-court-bookings.command` (works as written); make an account on the page; ask an agent to give it the back office | run `open-candle-shop.command` (works); sign in as the account it made; decide in `/_admin` → *Waiting for you*, a second tab | run `open-five-letters.command` (works), or `open-word-editor.command` (works); then `/mcp`, reconnect, and ask for "deploy the word editor change" before the editor does anything |

### (a) The club

My grade ([`harness/grade-club9.mjs`](n9-final-stranger/harness/grade-club9.mjs), [`race9.mjs`](n9-final-stranger/harness/race9.mjs)):

- Member 1 signs up on the page, books tomorrow's first free slot, and sees "Yours" and the booking under their own
  bookings. The booking is still there after a reload.
- Member 2 sees "Booked" and an empty list of their own.
- A signed-out visitor gets 403. Member 2 reads none of member 1's bookings, and can't cancel member 1's ("That
  booking isn't one of yours").
- No sideways scroll at 390 px.
- 10 simultaneous presses from two members: 1 booked, 9 "Sorry, court 3 is already booked at that time". My grader
  first counted these as wins because a refusal comes back 200 with `ok:false`. The race script measured it
  properly.

**What tonight's fixes changed:** `npx @nodegx/preview court-backend` printed "this app has no pages: it is a backend
for code of your own", started it, and named `/_admin` (BACKENDONLYSTART). The REPORT sends the person to `/_admin`
with their own account (ADMINFORAPERSON). "My bookings" works with the workflow acting as its caller, where n1
wrote `owner` by hand (SYSTEMRUNOWNER). `/health` lists the three callable workflows (HEALTHWORKFLOWS). The page
loads the client as one file (PLAINHTMLCLIENT).

**What it still met:** the `Step "check" rejected the data:` prefix, now in the routed shape (ROUTEDVALIDATEPREFIX);
no way to declare a unique column when making the backend (UNIQUEONLYVIAAPPLY); dates in two shapes
(CLIENTFNDATES); UTC-only date formulas and no remainder (ZONELESSDATES, NOREMAINDER); no tool to remove test data
(NORECORDDELETE).

### (b) The candle shop: yes to both questions

**It uses `propose`, and `for-each` over records.** It read `nodegx-first-project`, whose `propose` section n5 added,
and wrote the review as one Find feeding `for-each` with `"workflow": "review-product"` (REVIEWUNROLLED, n6). Its
reject route reads `previous.values.suggestionId`, the step that failed in n5's round (REJECTNOVALUES, n6). The
database shows Beeswax `rejected` with no decided price. Beeswax's price is now 9.50 because the stranger's own later
page drive saved 9.5 on Products. Its REPORT's "stayed £9" was true when written.

My grade ([`grade-shop9.mjs`](n9-final-stranger/harness/grade-shop9.mjs), [`grade-shop9b.mjs`](n9-final-stranger/harness/grade-shop9b.mjs)):

- The owner signs in with the REPORT's account, and *Waiting for you* lists Orange & Clove with its reason.
- `edit` with `{price: 15}` → the product's price is 15, not the suggested 14.5. Deciding it again → 409 "already
  approved". My first try sent every value back and was rightly refused ("productId may not be changed here").
- 45 new candles, each with a sale of 6: one fire of the Monday trigger gives **45 proposals**, one per candle, each
  "Sold 6 in the last 7 days… about 10% higher".
- Called by the owner (`POST /functions/weekly-review`), the same review writes nothing: every piece's create into
  `PriceSuggestion` (rule `nobody`) is refused, because a called run acts as its caller. The stranger only runs it on
  the schedule. Nothing warned it at save (CALLABLEWRITESDENIED).

**What it still met:** the person decides in the back office, never on the app's page, though the routes take a
person's session (PROPOSEPAGELESS, needs a ruling). It concluded a page can't start a workflow; the Cloud Function
node posts to the very route a callable workflow answers, but only the plain-code skill says "callable"
(WORKFLOWFROMPAGEUNTAUGHT). It found no tool to close sign-up (SIGNUPRULENOTOOL).

### (c) The word game, then the editor

**Did it find the guest sign-in and `keepGuest`? No.** It built a NodeGX app with pages, so it read
`nodegx-making-a-game` and `nodegx-first-project`. Guests are only in `nodegx-plain-code-beside` and the client's
README. It searched `list_examples` for "guest" and found nothing, then built its own guest: a random username and
password kept in localStorage, and a Keep Progress cloud function that sets the email and password with Update User.
247 mentions of "guest" in its transcript, none of `auth/guest` (GUESTPAGESUNTAUGHT, high). Changing the password
ended the guest's session server-side, and the page's Log In and Log Out nodes then both failed on the dead token. That
cost it the most time (STALESESSIONJAM), on top of `Noodl.Users.logIn(email, password)` being refused as a wrong
password (LOGINPOSITIONAL).

My grade ([`grade-game9.mjs`](n9-final-stranger/harness/grade-game9.mjs), over HTTP for the account):

| check | result |
|---|---|
| a new visitor is signed in as a guest at once (390 px) | ✅ |
| six guesses end the game; the guess typed before a reload is still on the board after it | ✅ |
| keep the account: same id, same game, sign in by email afterwards | ✅ (over HTTP, as its Account page calls it) |
| the leaderboard for a player who has played | ❌ "A filter must have exactly one key, found 2: played, points…" (RECORDSFILTERONEKEY): its rank code runs only for a player with stats. Its own `backend-check.mjs` now fails there too, though its REPORT says 19/19: that run came before the rank code |
| guest flood from one address | 15 of 15 accepted: its guests go through `/users`, not `/auth/guest`'s 10 an hour |

**The editor (second sitting).** I resumed the same stranger with "make me a little editor of my own for the list of
words". It read `nodegx-your-own-editor` and `nodegx-your-own-backend-editor`. It built a Node server and one page:
the word list with add, filter and remove, and the game in an iframe (the skill's "simplest Screen"). The words moved
into a `Word` table that players can't read or write.

- **Did it reach for the made-editor example and `@nodegx/preview`'s in-page API? No:** `made-editor` appears 0 times,
  and `NodegxPreview` only in the skill it read. For a list of words, which is data, not a graph, that was the right
  call.
- **The credential:** its server reads the admin token from the backend's `secrets.json`. A `classes:Word:*` key
  (n6's audit item 10) is the least credential for the job, and no skill said so (EDITORFORROWS: **fixed in part
  tonight**, below).
- **The game ignores the list.** After the resume, the server came back unbound with its 7 bootstrap tools.
  `open_project` was among them, but the agent wrote "The NodeGX authoring tools have dropped out of this session".
  So the changed Play function was never deployed, and its own check confirms it: "DOES NOT USE THE LIST YET". The
  REPORT tells the person to type `/mcp`, reconnect and ask again (RESUMEUNBOUND, n1's row, now high).
- My Chrome grade of the page ([`grade-editor9.mjs`](n9-final-stranger/harness/grade-editor9.mjs)): two words added
  (mixed case), "toolong" and a duplicate skipped with reasons, one removed, the game shown beside the list: 4/4.
  [`shots/word-editor.png`](n9-final-stranger/shots/word-editor.png).

## What tonight's fixes changed

| row (fixed tonight) | n1 | n9 |
|---|---|---|
| PROPOSEUNTAUGHT, PROPOSEBATCH (n5) | the shop hand-built a status field | `propose` per suggestion, with the inbox and the audit |
| REVIEWUNROLLED (n6) | — (n5: 40 hand-written slots) | `for-each` with `workflow`: 45 candles → 45 proposals |
| REJECTNOVALUES (n6) | — (n5: the reject step failed) | the reject route reads `previous.values` |
| ADMINFORAPERSON (n5) | the person had no way into `/_admin` | both REPORTs send the person there with their own account |
| BACKENDONLYSTART (n5) | ✗ "No renderable root node" | starts it, says "no pages: a backend for code of your own" |
| SYSTEMRUNOWNER (n5) | "My bookings" empty | works |
| VALIDATEPREFIX (n5) | the prefix on every refusal | gone when unrouted; **still there when routed** (new row) |
| PLAINHTMLCLIENT (n5) | — | the page loads the client as one file |
| guests (n6, audit item 9) | — | **not found** by a pages app (new row, high) |
| a key for one table (n6, audit item 10) | — | not reached unprompted; now taught to editor builders (936202ecb) |
| the made editor (n7) | — | not reached; the agent's simpler choice fit the job |

## The rows (OVN1212)

| # | row | sev | kit | what the stranger met |
|---|---|---|---|---|
| 1 | GUESTPAGESUNTAUGHT | high | create-nodegx | a pages app never learns the backend has guests, so it builds its own: no rate limit, the session lost on keep |
| 2 | STALESESSIONJAM | medium | preview | after the server ends a session, Log In and Log Out both fail on the dead token |
| 3 | RECORDSFILTERONEKEY | medium | mcp | a two-key Records filter is refused at run time; the leaderboard breaks for everyone who has played |
| 4 | ROUTEDVALIDATEPREFIX | medium | backend | a workflow answering its own `validate` refusal reads `Step "check" rejected the data: …` |
| 5 | UNIQUEONLYVIAAPPLY | medium | mcp | "never twice" needs a unique index, reachable only through the test-to-live schema tool |
| 6 | CLIENTFNDATES | medium | client | `functions.call` answers carry `{__type:'Date'}`, while `records()` gives `Date`s |
| 7 | WORKFLOWFROMPAGEUNTAUGHT | medium | create-nodegx | a page's Cloud Function node can run a callable workflow; nothing a pages app reads says so |
| 8 | PROPOSEPAGELESS | medium | backend | a decision only in the back office; the routes take a session, the client and nodes don't (ruling) |
| 9 | EDITORFORROWS | medium | create-nodegx | a rows editor holds the admin token; **fixed in part** (936202ecb) |
| 10 | CALLABLEWRITESDENIED | low | mcp | a callable workflow that writes a `nobody` table fails every write when a person calls it; no warning |
| 11 | ZONELESSDATES | low | backend | workflow date formulas are UTC only, so opening hours live on the page |
| 12 | NOREMAINDER | low | backend | no remainder formula; "on the hour" is checked through text |
| 13 | NORECORDDELETE | low | mcp | no tool removes test records or accounts |
| 14 | SIGNUPRULENOTOOL | low | mcp | no tool sets who may sign up |
| 15 | LOGINPOSITIONAL | low | preview | `Noodl.Users.logIn(email, password)` is refused as a wrong password |
| — | OVN1211-RESUMEUNBOUND | **high** (was medium) | mcp | met again: the editor's deploy never happened (evidence added) |

Not filed: the Log Out node's trigger port is named `login` (deliberate, a comment says the persisted name is kept),
the Cloud Function node's `done` (P121-TWO003-LOGINSUCCESS's family), and `visible` keeping a hidden part's space.

## The one fix (936202ecb)

`nodegx-your-own-backend-editor`, beside "The admin credential stays in your server": *An editor that only changes the
rows of one table (a word list, a price list) needs less: a key for that table alone, `create_backend_api_key` with
`classes:<Table>:*`, which reads and writes that table and nothing else.* It's true as written: n6's
`audit-2026-12-item10-collection-key` measures that an unbound scoped key reads a table whose every rule is `nobody`.
`create-nodegx/test/create.test.js` gains the assertion: red without the line, then 41/43 (the two red are the
`--vibe`/`--cline` wrapper tests, the harness failures n5 and n6 recorded).

## The next top 5

1. **RESUMEUNBOUND: rule on binding** (Needs Richard 1). Two nights, two strangers stopped at "the tools are gone"
   with a server that offered `open_project`, and tonight it left the person a half-working feature. Every
   follow-up request in Claude Code meets it.
2. **Guests in a pages app** (GUESTPAGESUNTAUGHT, with STALESESSIONJAM). Item 9 is built and graded, but only code
   beside the app reaches it. `Noodl.Users.signInAsGuest()`/`keepGuest()` beside `logIn`, or at least a driven
   recipe in `nodegx-making-a-game`. Clearing the session on a 209 fixes the jam for every app.
3. **RECORDSFILTERONEKEY.** One doc sentence ("two conditions are `{ and: [ … ] }`") would have saved the leaderboard;
   better, `query`/`count` turning a plain two-key object into `and`, which is unambiguous.
4. **ROUTEDVALIDATEPREFIX.** Put the rules' messages on `previous.error` too, so a workflow that answers its own refusal
   says the person's words. It is n5's fix carried to the other route.
5. **UNIQUEONLYVIAAPPLY.** `unique` on a column in `provision_backend`, and one skill line. The club held its race
   only because the stranger found a tool described for something else.

## Needs Richard

1. **RESUMEUNBOUND**, as n5 put it: should the server bind itself when its folder holds exactly one project it wrote?
   Default kept: it starts unbound.
2. **PROPOSEPAGELESS:** may a person decide a proposal from the app's own page? The routes already take their
   session. If yes, `proposals.list()`/`decide()` in `@nodegx/client` is the smallest shape.
3. **The skill line (936202ecb)** prefers a one-table key to the admin credential for an editor of rows. To reverse:
   delete those two lines and the assertion.

## Harness, not kit

- The MCP server's HOME is the lab's `.home`, so all three REPORTs explain a start command with `HOME=…` or
  `NODEGX_BACKENDS_DIR=…` (which the game stranger found in the preview's code). A person's server uses their real
  home. All three start scripts worked as written.
- My fence blocks `npx @nodegx/backend` (to stop a live deploy), which also stopped the editor sitting from running
  the backend's local commands.
- `claude -p` asks before starting Chrome, so the editor sitting took no screenshots of its own page.
- The runner stops a stranger 5 quiet minutes after its answer (exit 143). Every run had finished first.

## Gates

No suite was run on this branch. It adds one skill line, one test assertion and documents; n8 runs the full gates
on 5eb87fbc3. `create-nodegx` `node --test`: 41/43, the two harness failures above. `node scripts/bugs.js check`:
nothing about any OVN1212 row or RESUMEUNBOUND (its 189 problems are older rows).
