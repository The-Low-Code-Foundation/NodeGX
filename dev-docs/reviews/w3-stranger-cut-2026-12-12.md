# The w3 stranger round and the npm 0.2.19 cut (2026-12-12)

Branch `w3-integration`, from `a67c195d4`. Nothing pushed, merged, published or deployed; nothing signed in to. Every
backend ran on this computer: the stranger's own start command, and workerd in `--local` mode. Evidence is in
[`w3-stranger-cut-2026-12-12/`](w3-stranger-cut-2026-12-12/): the runner, briefs, pack, lab and grade scripts
(`harness/`), the four REPORTs that were written (`reports/`), the screenshots (`shots/`) and the cut's grade output (`grades/`).

## In short

- **Five strangers, five apps that work.** Each was a fresh `claude -p` session (Claude Code 2.1.330,
  `claude-opus-5-5`) that knew nothing of this repo and started from the packed `npm create nodegx` and the skills it
  writes. I graded each twice: on the stranger's own start command, and on workerd `--local` through the packed
  `@nodegx/client`.
- **`Noodl.Users.signInAsGuest()` is now found.** The word-game stranger wrote `await Noodl.Users.signInAsGuest()` on its
  first screen and `Noodl.Users.keepGuest({ email, password })` on its account page, from the skill. Last night's
  built its own guest and lost the session on keep. This one's game keeps a guest's rounds over a reload, through
  "Keep my progress", and on a second device: 17/17. **It never wrote its REPORT, though:** it met the backend's
  limit of ten new guests an hour four times, waited about twenty of its forty-five minutes, and was cut off at the
  cap (W3SC-GUESTRATELIMIT).
- **`client.proposals` is found, with no prompting.** The refunds stranger built the treasurer's page on
  `proposals.all`, `approve`, `edit` and `reject`, exactly as the skill teaches, and never opened `/_admin`. It did not
  meet `contrib/templates/review-window-on-propose`: that folder is in no package, so a stranger cannot. Its page is
  the same pattern, written from the skill.
- **Nineteen bug rows filed** (`W3SC-*`), **ten fixed with a test each**, nine open or waiting for a ruling. The
  two that mattered most: a first Cloudflare deploy made a table without its "never twice" rule, and a field typed
  `string` was left off its table without a word.
- **The cut is packed and graded**: twelve tarballs in `~/vscode_projects/OpenNoodl-worktrees/w3-cut-packs/`, S1 to
  S3 green from an empty HOME. Both pre-cut gates refuse, for reasons that are Richard's to settle (below).

## A. The stranger round

### How it was run

The kit was packed from this worktree after turning its linked `dist/` folders into copies and building each
package here (`harness/pack.sh`). A local registry (`harness/kit-registry.mjs`) served the packs and passed everything
else on to npmjs. `npm create -y nodegx@latest` ran with an empty HOME and npm cache and `NODEGX_STUDIO_APP=none`.
Each stranger got one message (`harness/briefs.json`: the frame is last night's, word for word), its own config
folder, fences around the repo, a shim in place of `open`, a $30 cap and 45 minutes.

**The strangers ran on the first pack, made before today's fixes.** Arm B (workerd) used this worktree's
`deploy.mjs` as it stood when each was graded, which is why the script brief has a before and an after.

### Results

| brief | what it built | cost, time, tool calls | arm A: its own start, in Chrome and over HTTP | arm B: workerd `--local`, packed client |
|---|---|---|---|---|
| 1. recipe site: email-link sign-in, comments to approve (BOS-005) | backend only + plain `blog/` | $4.03, 9.2 min, 121 | **20/20** | **17/17** |
| 2. three.js asteroids: sign-in, best score, top ten, no fake scores (BOS-005) | backend only + plain `game/` | $5.24, 16.4 min, 126 | **16/16** | **16/16** |
| 3. Python script sends hourly numbers to a dashboard (BOS-005) | a NodeGX dashboard page + `send_visits.py` | $2.66, 5.7 min, 72 | **13/13** | 9/12 before the fix, **12/12** after |
| 4. word game with guest saves (n9's brief) | a NodeGX app with pages + one cloud function | cut off at 45 min, 149 calls, no REPORT, no cost line | **17/17** | **11/11** (the function and the rules; the pages were not driven there) |
| 5. refunds the treasurer approves on her phone (new) | backend only + plain `site/` | $2.90, 7.4 min, 83 | **21/21** | **15/15** |

**1. The recipe site.** A `Comment` table nobody may read or write; `post-comment` (callable, signed-in, runs as
system) validates, creates the row, then **proposes** it to the owner with the text editable; `list-comments` answers
only approved ones. Readers sign in by email link. The backend has no mailbox on this computer, so the stranger wrote
a 119-line SMTP catcher and pointed the backend at it (W3SC-NOLOCALMAILBOX). The owner decides in `/_admin` under
*Waiting for you*; the brief did not ask for a page of their own. Arm A: two readers by link, a comment hidden until
approved, the rules refuse by hand (403), approve and reject in the back office in Chrome, 390 px. Arm B adds
`proposals.edit` and `reject` by an approver and a 409 on a second decision. On the Worker a magic-link request is
"accepted" with no email set up; I did not check that anything is delivered.

**2. The asteroids game.** The browser never sends a score. Play starts a hidden `Run` row with a seed; the page sends
the key presses; a cloud function replays the game with the same rules file and writes the best score. The grader
claimed 987,654 and was given 50. Refused, on both arms: a `curl` POST of a Score row with no session and with the
player's own; PUT and DELETE on the player's own row; another player's session finishing this player's run ("That
game was not started by you on this server."); made-up key presses; a whole game sent at once; a run scored twice.
In Chrome the page opens from disk, a new player plays, is hit, and the board shows them.
*A first run of this brief is void:* two strangers started together on a cold npm cache, its MCP server failed to
connect, and it drove the server by a hand-written stdio client. That is the harness, not the kit. It was stopped
and run again alone.

**3. The Python sender.** It built a pages app (a dashboard in NodeGX, the only stranger not to go backend-only),
a `Visit` table unique on site and hour, public to read, and a key scoped `classes:Visit:write`. The script is plain
`urllib`: there is no Python client, and it read the JavaScript client's source for the wire (W3SC-NONJSWIRE, now a
paragraph in the skill). Arm A: the script runs twice with no duplicate rows, the key reaches only its table, the
dashboard shows the numbers in Chrome at 1280 and 390 px. Arm B found the round's worst defect: **on a first deploy
the table had no unique rule**, so the same site and hour saved twice (W3SC-FIRSTDEPLOYNOUNIQUE, fixed).

**4. The word game.** A NodeGX app with three pages (Play, Leaderboard, Account) and one cloud function, `Game`,
that holds the hidden word: the page sends a guess and gets marks back, so the answer is never in the browser. The
`Game` table is closed to everyone; `PlayerStat` is public to read and written only by the function. A visitor is a
guest at once, through `Noodl.Users.signInAsGuest()`. Arm A, over HTTP: a guest plays, the same stored session finds
the same two guesses "another day", `keepGuest` keeps the same id, and a second client that logs in with the email
finds the same finished round and count. In Chrome at 390 px: no sign-in field on the first screen, CRANE typed on
the on-screen keys is coloured, it is still there after a reload, "Keep my progress" answers "Signed in as …" with
the board intact, a cleared browser logs in and finds CRANE, and the leaderboard lists players. n9's leaderboard
failed for anyone who had played; this one does not.
There is no REPORT. The transcript says why: every headless check was a new guest, the backend starts ten an hour
from one address, and it waited out "Try again in 333s" four times. It said it would report that no setting reaches
the limit. My own runs made five guests in a few minutes with no refusal, straight after I restarted its backend:
the count does not outlive the process.

**5. The refunds.** The brief says: the treasurer decides on her own page, on her phone, never in an admin area; plain
HTML pages. The stranger made `submit-request` (callable), a row-change trigger that starts `decide-refund`, and in
it a **`propose`** step with only `amount` editable, `deciders: ["approver"]`, an approved route that creates the
`Payment` with the approved amount, and a rejected route that keeps her note. Her page is `client.proposals`:

```js
const items = await ngx.proposals.all({ status: 'waiting' });
res = rounded === asked ? await ngx.proposals.approve(id, options)
                        : await ngx.proposals.edit(id, { amount: rounded }, options);
```

Arm A: a parent signs up and asks twice; typing the treasurer's addresses sends them back; at 390 px the treasurer
changes 22.50 to 20 and approves, a rejection without a note is refused and with one goes through; the payments list
shows 20.00 and not the rejected cake; the parent sees both outcomes. Over HTTP: a parent cannot write a request by
hand, read payments, see a proposal or decide one (403); changing the payee is refused (400); a second decision is
409. Its own `start.command`, which it could not test inside its fences, works. The phone needs the backend on the
network, and the backend-only preview has no `--host`, so it wrote a 61-line page server that passes `/api` on
(W3SC-PREVIEWNOHOST).

### What the strangers reported that is not a kit defect

- **Three of five wrote a start script around `HOME`.** The round gives each stranger its own `HOME` (`./.home`), so
  the backend's data is there and a plain `npx @nodegx/preview` does not find it. A person has one HOME.
- **"The tools didn't appear."** `claude -p` does not re-read the tool list after `create_project`, so two strangers
  called every tool through `call_tool`. That works, and the server says how.
- Workflows have no step that runs code, and a cloud function cannot load a script file. Both are known limits; the
  asteroids stranger pasted its rules file into the function and wrote a check that fails when the two differ.

### The review window

`contrib/templates/review-window-on-propose/project/window/proposals.js` now reads and decides through
`client.proposals` (`fc965e934`); it throws a plain sentence when the copied client is too old to have it. Its proof
still passes: 16/16 in headless Chrome (change and approve at 1280 px, reject with a note, approve at 390 px, the
Decided list, and the rows each decision leaves), and `npm run contrib:check` exits 0.

### Bugs

Fixed, each with a test that is red without the fix (the last three are sentences in the skill, asserted in
`packages/create-nodegx/test/create.test.js`):

| id | severity | what a person meets | commit |
|---|---|---|---|
| W3SC-FIRSTDEPLOYNOUNIQUE | high | a first Cloudflare deploy makes a table without its "never twice" rule | `3e854f9a3` |
| W3SC-LOWERCASETYPEDROPSCOLUMN | high | a field typed `string` is left off the table; its unique rule is refused; the project file then holds every column twice | `e45d22599` |
| W3SC-PREVIEWFOREIGNBACKEND | high | the preview takes another app's backend on the port for this app's | `cdbf95591` |
| W3SC-APPROVERSETUPSCREEN | medium | an approver who signs in before any admin exists gets "Create your admin account" | `eabddc0b4` |
| W3SC-EMAILTEMPLATEENUM | medium | the sign-in link's email cannot be reworded: the tools took two of four templates | `4ff2cf229` |
| W3SC-FUNCTIONCALLNAME | medium | the deploy names a function by its component path, not the name it is called by | `126de5805` |
| W3SC-SHELFNAMEDNOTSHIPPED | low | the briefing sends an agent to `list_library`, which the npm server does not have | `c5cc61a59` |
| W3SC-NONJSWIRE | medium | a script that is not JavaScript has no guidance for the wire | `8d6ba5ee9` |
| W3SC-CALLTHATWAITS | low | a call that reaches `propose` answers `null`, and nothing said so | `8d6ba5ee9` |
| W3SC-OBJECTIDVSID | low | `id` in the client, `objectId` in a workflow | `8d6ba5ee9` |

W3SC-GUESTRATELIMIT is half done: the two skills that teach guests now say the limit (`68421ed28`); the limit itself
waits for a ruling.

Open, or waiting for a ruling:

| id | severity | status | what is asked |
|---|---|---|---|
| W3SC-NOLOCALMAILBOX | medium | open | where a local backend puts an email nobody can receive |
| W3SC-ACLINWORKFLOWRESULT | medium | open | a public workflow answers rows with their `ACL`, so with each writer's id |
| W3SC-PREVIEWNOHOST | medium | open | a backend-only start cannot be reached from a phone |
| W3SC-WRITEKEYDELETES | medium | needs a ruling | a `classes:X:write` key may delete and may not read |
| W3SC-GUESTRATELIMIT | medium | needs a ruling | ten new guests an hour from one address, and on this computer every address is one: it cost a stranger its report |
| W3SC-DEPLOYNOTAPPLIEDEXIT | medium | needs a ruling | a deploy that could not apply a constraint exits 0 |
| W3SC-FIELDLEVELRULE | low | needs a ruling | a rule cannot limit an update to one field |
| W3SC-PAIRUPSERT | low | open | `upsert` takes one unique field, not a pair |
| W3SC-WORKERUNIQUEWORDS | low | open | on a Worker a unique refusal names SQLite and not the fields |

Noted in a row and not filed apart: a backend's name is "App backend" unless it is given one, and no tool renames it
(in EMAILTEMPLATEENUM); a type the backend does not have at all is still left off a new table in silence (in
LOWERCASETYPEDROPSCOLUMN). Not filed: no MCP tool deletes a record; `stop_backend` wants a `backendId`.

**Re-runs.** No stranger was run again after a fix. Each fix was graded where it bites: FIRSTDEPLOYNOUNIQUE by
re-running brief 3's workerd arm (9/12 to 12/12); LOWERCASETYPEDROPSCOLUMN by the packed server in the cut grade
(below: a `string` field, a unique rule, no warning); APPROVERSETUPSCREEN in Chrome on a fresh backend, before and
after (`shots/approver-first-run*.png`); the others by their tests.

## B. The cut

### Versions

Decided from what each package ships that changed since the 0.4.7 cut (`e7290514f`), against `npm view` today.

| package | on npm | cut | why |
|---|---|---|---|
| `@nodegx/mcp` | 0.2.15 | **0.2.16** | 49 commits, and four of today's fixes |
| `@nodegx/backend` | 0.1.7 | **0.1.8** | the backend source it bundles: 77 commits, three of today's fixes |
| `@nodegx/preview` | 0.2.10 | **0.2.11** | 13 commits and W3SC-PREVIEWFOREIGNBACKEND |
| `@nodegx/export` | 0.2.7 | **0.2.8** | `src/emit/noodlLib.ts`, `realtimeLib.ts` |
| `@nodegx/node-spec` | 0.2.3 | **0.2.4** | the trace schema and the runner |
| `@nodegx/project-contract` | 0.2.2 | **0.2.3** | the editor suite's new edits; depends on node-spec `^0.2.4` |
| `@nodegx/canvas-look` | 0.1.0 | **0.1.1** | a LICENSE file and the README only: could be left out of this cut |
| `@nodegx/backend-kit` | 0.1.0 | **0.2.0** | already 0.2.0 in the tree |
| `@nodegx/client` | never published | **0.1.0** | its first publish |
| `create-nodegx`, `-vibe`, `-cline` | 0.2.18 | **0.2.19** | the skills; pins `@nodegx/mcp` 0.2.16 |
| `@nodegx/studio`, `@nodegx/core` | 0.2.1, 0.1.0 | unchanged | not cut |

Commit `1204b10a0`: the version lines, `MCP_VERSION`, the lockfile's version lines only, `profiles.stamp.json`, and
`CHANGELOG.md`'s `## npm 0.2.19 · 2026-12-12`. `68421ed28` restamped the profiles after the last skill change
(fingerprint `9537298c95fd1d95`). The editor stays 0.4.7.

### The two gates (reported, not forced)

- `npm run precut:packages` (in `packages/create-nodegx`): **exit 1**. Ten of eleven named packages resolve. The one
  that does not is `@nodegx/client`, "not on npm": it is published in this cut, before `create-nodegx`. The check
  reads the registry, so it passes once the client is live.
- `node scripts/kit-learnings/harvest.mjs --gate`: **exit 1**. "250 learnings from the last 14 days are unconsidered"
  (231 this morning; today's bug rows are the rest). `scripts/own/publish-npm.sh` runs this gate itself when the
  folder holds a `create-nodegx` tarball, so the publish stops there until the learnings are triaged or
  `KIT_HARVEST_SKIP="<why>"` is set.

### The packs

In `~/vscode_projects/OpenNoodl-worktrees/w3-cut-packs/`, packed at `1204b10a0` by `harness/pack.sh` (each package
built in this worktree first; no linked `dist/`). `create-nodegx` was packed again at `68421ed28`, after the guest
sentence went into two skills; the other eleven are from the first pack. The same list is in `grades/cut-sha1.txt`.

| tarball | sha1 | files |
|---|---|---|
| `create-nodegx-0.2.19.tgz` | `c456a17b233821e5073fe6f1b347f6c494ce1307` | 19 |
| `create-nodegx-cline-0.2.19.tgz` | `9586b300aec8e4e95a9c31671cac697b59b8104d` | 4 |
| `create-nodegx-vibe-0.2.19.tgz` | `23163ba8605608c0e37cc38eceef1a525e346395` | 4 |
| `nodegx-backend-0.1.8.tgz` | `a27c229ab2351f55435ae445890342b700669e94` | 10 |
| `nodegx-backend-kit-0.2.0.tgz` | `36ac9d8190294b734e29e4667d9a10f2cef3dde5` | 22 |
| `nodegx-canvas-look-0.1.1.tgz` | `a761553194287bc284d6bd51e9eeefa6512c7fcb` | 7 |
| `nodegx-client-0.1.0.tgz` | `fb38d63c2ecc8090d91c745a6c5c53fc1f79fa31` | 6 |
| `nodegx-export-0.2.8.tgz` | `22cf77288b7f929c9bac20fc9728e9ae4b2c8f21` | 53 |
| `nodegx-mcp-0.2.16.tgz` | `9a93ecb5bba41f2278627f616516141452a48bd3` | 137 |
| `nodegx-node-spec-0.2.4.tgz` | `52ed35846a0fd666bc595e7804061d6bb6e867e8` | 588 |
| `nodegx-preview-0.2.11.tgz` | `1abeee158e9536bc65459f8cb3b6fbbb4e9eb47c` | 32 |
| `nodegx-project-contract-0.2.3.tgz` | `963342156d10ac075fb4c99de6dc1ce3b156c7ee` | 125 |

Checked inside the tarballs: `@nodegx/mcp` has `dist/noodl-mcp.cjs`, `dist/backend/cli.js` and
`dist/cloudflare/worker.mjs`, and all three carry today's fixes; `@nodegx/backend`'s Worker has them; the preview has
the port check; `create-nodegx` pins 0.2.16 and its skill has the new paragraphs; the client has `proposals`.

### The grade, from a fresh folder with an empty HOME

A second local registry served the cut packs (`harness/cutgrade.sh`, `harness/mcp-drive.mjs`).

| | what | result |
|---|---|---|
| S1 | `npm create -y nodegx@latest app` (run again on the final `create-nodegx` pack: same pins, seven skills, the new sentence in both): `.mcp.json` pins `@nodegx/studio@0.2.1` and `@nodegx/mcp@0.2.16`, seven skills. The server starts from that file (11 s cold), advertises seven tools, `create_project` writes a project, 25 tools arrive, **`open_studio` answers an address and GET on it is 200** (850 KB page) | **5/5** |
| S2 | a second folder: `create_project` backend-only with a field typed `string` and `unique: ["code"]`; the file says `String`; `provision_backend` starts the backend with **no warning**; `/health` answers; the file holds each column once and the index as built. Then, the server closed, `npx @nodegx/preview <project>` starts the backend again: `/health` ok, `/_admin` 200 | **7/7**, and the start answers |
| S3 | `npx @nodegx/backend deploy cloudflare <fixture> --local` from the pack (the backend-only fixture `tide-table`), then P138's `worker-arm.mjs` and `proposals-arm.mjs` with the client installed from the pack | **12/12** and **13/13** |

S3 used a wrangler already in this machine's npx cache (`NODEGX_WRANGLER`, 4.171.1) rather than letting the deploy
fetch `wrangler@4`. With an empty HOME there is no Cloudflare sign-in to use, and the log shows `wrangler dev` only.

### Publishing (for Richard; none of this was run)

The tarballs are the graded ones. Publish them as they are, never re-packed. Node 22.12 or later is not needed for
`npm publish`, but the gate script wants the repo's Node.

1. Settle the harvest gate: triage (`dev-docs/guidelines/KIT-LEARNINGS.md`), or choose to skip with a reason.
2. From the checkout that has `1204b10a0` (this branch, or wherever it is merged):

```bash
scripts/own/publish-npm.sh ~/vscode_projects/OpenNoodl-worktrees/w3-cut-packs
```

   or, to skip the gate with a reason:

```bash
KIT_HARVEST_SKIP="<why>" scripts/own/publish-npm.sh ~/vscode_projects/OpenNoodl-worktrees/w3-cut-packs
```

The script publishes in this order, waits for the registry to serve each with the graded sha1, and skips what is
already live (it asks for the one-time password for each):

1. `@nodegx/node-spec` 0.2.4
2. `@nodegx/project-contract` 0.2.3 (depends on node-spec)
3. `@nodegx/canvas-look` 0.1.1
4. `@nodegx/client` 0.1.0 (new in the script's order today)
5. `@nodegx/backend-kit` 0.2.0 (new in the script's order today; depends on project-contract)
6. `@nodegx/preview` 0.2.11
7. `@nodegx/export` 0.2.8
8. `@nodegx/backend` 0.1.8 (depends on preview and export)
9. `@nodegx/mcp` 0.2.16
10. `create-nodegx` 0.2.19 (pins mcp 0.2.16)
11. `create-nodegx-vibe` 0.2.19, then `create-nodegx-cline` 0.2.19 (each pins create-nodegx)

By hand, the same thing is `npm publish <tarball> --access public` for each, in that order.

After it: a fresh `npm create nodegx@latest` from the registry, as R1 did, and `npm run precut:packages` should then
exit 0.

### Decisions Richard owes

1. **The harvest gate**: triage 250 learnings, or skip with a reason.
2. **`@nodegx/client` 0.1.0 goes public.** It is MIT and has never been published; `create-nodegx`'s skills name it,
   so the kit cannot be cut without it.
3. **Studio.** 0.2.1 carries its own copy of `@nodegx/mcp` 0.2.11. S1 passes with it, but none of this cut's server
   changes reach Studio until it is cut again.
4. **`@nodegx/canvas-look` 0.1.1** is a LICENSE and README publish. Leave its tarball out of the folder to skip it.
5. **Merging.** This branch is not merged into `backend-first` or `cline-dev`. The publish script and the changelog
   are on it.
6. The seven rulings in the table above. The two worth a sitting: whether a `write` key may delete, and what a
   local backend does with an email nobody can receive.

## What was not run

- No stranger was re-run after a fix (see *Re-runs*).
- The full package suites and `test:ci` were not run: each fix ran its own test and the suites beside it (named in
  each commit's row), and `tsc` on the packages touched. `hls013-deploy-cloud-functions.test.ts` skips on this
  machine (the project it copies is gone), so `deploy_cloud_functions`'s new answer was graded on its helper only.
- Nothing was deployed, uploaded or signed in to. On a Worker, whether a magic-link email is delivered was not checked.
- The cut was not graded on the registry (it is not published), on Windows or Linux, or in Claude Desktop.
- `create-nodegx-vibe` and `-cline` were packed and their manifests read; neither was run.
- The word game's pages were not driven on workerd; arm B there is its function and rules over HTTP.
- After the final `create-nodegx` pack, only `npm create` was run again, not the server drive (the server's tarball
  did not change).
- The review window's proof was run before today's later fixes, not again after the cut.

## A mistake of mine to know about

The word game's first two Chrome runs did not use my own browser. My launcher asked for debugging port 9345, which
a Chrome belonging to another project (hiveclip, profile `tutorials/clients/lx/profile`, open since 08:32) already
held, and it attached to that Chrome's tab instead: it navigated the tab to the game, clicked in it and cleared the
game address's storage there. Nothing else in that browser was read or changed. I sent the tab back to the page it
had been on (a claude.ai chat) through its own history, made `harness/cdp.mjs` refuse a port that is taken, and ran
the whole grade again in my own headless Chrome on a free port. The 17/17 above and `grades/game-arm-a.txt` are that
last run. If the hiveclip session was mid-drive at about 17:42 to 17:50, its tab was away for those minutes.
