# n1: the npm kit as a stranger meets it, after backend-first (overnight 2026-12-11)

**Branch** `n1-kit-stranger`, cut from `backend-first` at b5241e958. **Session** n1 of the overnight run (orchestrator
`local_df055b86`). **Evidence** is in [`n1-kit-stranger/`](n1-kit-stranger/): the runner, the local registry, the
briefs, my graders, both agents' own REPORT.md, their tool-call logs, and the screenshots. **Bugs filed:** 18 rows,
`OVN1211-*` in `dev-docs/bugs/` (`node scripts/bugs.js --all | grep OVN1211`).

## In one paragraph

Both briefs work end to end on this computer. A sports club's bookings (a backend only, one plain HTML page using
`@nodegx/client`) took the stranger 13 minutes and $3.55. Its double-booking rule held: 1 of 10 simultaneous presses
won when I measured it. The page graded 9/9 in headless Chrome. A candle shop whose price changes wait for the owner
took about 13 minutes and $6.87, and a suggested price, edited and then approved, was applied. But the second brief
missed what it was for. The stranger saw the new `propose` step, decided it didn't fit, and hand-built the status-field
pattern P139 was made to replace. The kit never mentions the step, and the step can't propose one change per item of
a list. Both strangers also hit the same wall: the person has no way into their own back office, and a backend-only
app has no command to start it again.

## What I ran

**The kit, packed from this worktree** after replacing `make-worktree.sh`'s `dist/` symlinks (into the primary
checkout, whose `noodl-mcp/dist` was from 3 December) with real builds: `nodegx-backend` built with `scripts/build.js`,
then `npm pack` per package (each prepack builds its own `dist/`). Every tarball was checked: `@nodegx/mcp` is
51.1 MB unpacked and carries `dist/backend/cli.js` (5.1 MB) and `dist/cloudflare/worker.mjs`, and both contain
`_Proposal`.

| tarball | bytes | sha1 | unpacked |
|---|---|---|---|
| create-nodegx-0.2.17.tgz | 77,302 | ae619f8d74f9c227ba8293b74190f9e49f1f8afb | 212.0 kB |
| nodegx-mcp-0.2.14.tgz | 13,967,504 | d65a40017cb9fa0e0f423e75d3774bba89ae0daf | 51.1 MB |
| nodegx-client-0.1.0.tgz | 10,266 | 7326d76ba6fd66e4c5330b0c3e0b1985b37b1b0c | 41.4 kB |
| nodegx-backend-0.1.6.tgz | 2,443,747 | 862d8f8a1f17fcb21ba317846bdaf190f1ffc6bb | 11.8 MB |
| nodegx-preview-0.2.9.tgz | 6,364,378 | c8208a516f3d60545d18a626ff063331c1ba6bc5 | 29.3 MB |
| nodegx-export-0.2.6.tgz | 14,501 | 19f831b62a73dff5b727b0e593a2514027ba9176 | 40.4 kB |
| nodegx-backend-kit-0.1.0.tgz | 58,013 | d97823c65ee734d997690ede7a15f5ab044f9e76 | 184.1 kB |

**How the stranger got them.** `@nodegx/client` is not on npm (404), and a stranger's agent types
`npm install @nodegx/client`. So [`harness/kit-registry.mjs`](n1-kit-stranger/harness/kit-registry.mjs) serves these
seven packs by name on `127.0.0.1:4873` and proxies everything else to npmjs. Every `npm create`, `npx -y` and
`npm install` resolved to the packs (its log shows each `/_packs/…tgz` fetch). `@nodegx/studio` 0.2.1 came from npm,
with its own nested `@nodegx/mcp` 0.2.11, as a person gets it.

**The lab.** `npm create nodegx@latest` in an empty folder under the scratchpad, with an empty HOME and npm cache and
`NODEGX_STUDIO_APP=none`. Two copies, one per brief. Each stranger was `claude -p` (Claude Code 2.1.330, Opus 5.5)
started by [`harness/round.mjs`](n1-kit-stranger/harness/round.mjs), P127 BKO-006's runner with these changes:

- its own `CLAUDE_CONFIG_DIR`, so no user CLAUDE.md, memory, settings or plugins (auth still worked, measured);
- `--strict-mcp-config` with the folder's own `.mcp.json`, and the MCP server's HOME inside the lab;
- Read/Edit/Glob/Grep fenced off `/Users`, the other lab, the runs' records and the packs;
- no web, no git;
- no Cloudflare deploy or sign-in, no wrangler, no `npm publish`, no VM ship;
- a 90-minute cap and a $30 cap.

The briefs are in [`harness/briefs.json`](n1-kit-stranger/harness/briefs.json), in a person's words, with P127's
frame ("I'm not a coder… decide on your defaults and push to the end… write ./REPORT.md").

**Grading** was mine, after each agent had finished and its processes were gone:

- start the app the way its REPORT tells the person to;
- drive the page in headless Chrome (`--use-mock-keychain`, its own profile; [`harness/cdp.mjs`](n1-kit-stranger/harness/cdp.mjs));
- probe the rules over HTTP;
- kill every server I started, by PID, and check the ports were free.

Nothing was deployed, published or signed in to anywhere.

## Result (a): the club's court bookings, a backend only with one plain HTML page

**Built:** a `backendOnly` project. One `Booking` table with a unique index on `slotKey`
(`court|date|hour`). Two callable workflows: `book-court` validates, then creates (`runAs: "system"`, writing `owner`
from `caller.id`), and `taken-slots` lists taken slots without names. Rules: members see and cancel only their own,
nobody writes `Booking` directly. Plus `website/index.html` (plain JS, ~150 lines) using a copied
`nodegx-client.js`, a `start.sh`, and two test scripts (a race test and a Playwright drive). **108 tool calls,
13 min, $3.55.**

| check (mine) | result |
|---|---|
| `sh start.sh` brings the backend and the page up | ✅ (with the preview's ✗ "No renderable root node found", OVN1211-BACKENDONLYSTART) |
| sign up, see free slots, book, the booking is under My bookings | ✅ 4/4 |
| a second member sees the slot "Taken" and an empty list of their own | ✅ 3/3 |
| a signed-out visitor reads no bookings (403) | ✅ |
| no sideways scroll at 390 px | ✅ |
| 10 simultaneous presses for one slot from two members | ✅ 1 won, 9 refused, with "Sorry, someone else has just booked that court at that time." |
| member B changes member A's booking | ✅ refused (403) |
| the person reaches the back office (`/_admin`) | ❌ the agent was told not to send them there (OVN1211-ADMINFORAPERSON) |

**Human steps:** `npm create nodegx`, give the brief, then every other day `sh start.sh` (a terminal command
the agent had to invent) and sign up on the page. The agent could not run `start.sh` itself (Claude Code asked for
approval). **Where it stumbled (each one filed):**

- a 403 on the first booking (SKILLRUNASBULLET, fixed);
- bookings with no owner under `runAs: "system"` (SYSTEMRUNOWNER);
- a false "this trigger fails" warning (FNPERMWARNWORKFLOW);
- a test payload in the wrong shape (RUNWORKFLOWPAYLOAD);
- validation text with internals (VALIDATEPREFIX);
- no way to load the client in a plain page (PLAINHTMLCLIENT);
- no start command (BACKENDONLYSTART);
- no back office for the person (ADMINFORAPERSON);
- the unique index only through `apply_backend_schema`: the same family as the open CONTRIB-RW-INDEXERASED, not refiled;
- `/health` saying no workflows (HEALTHWORKFLOWS).

## Result (b): the candle shop, a person in the loop

**Built:** a NodeGX app with pages, not backend-only: sign in, Products, Sales, Price suggestions. Tables `Product`,
`Sale` and `Suggestion` (with `status`). Two graph cloud functions: "Weekly Price Review" writes pending suggestions
and never a price; "Decide Suggestion" applies a price only on approve, refuses a decided one, and is the only writer.
A Monday 08:00 schedule with run-once-on-start. **112 tool calls in the first sitting (cut at 12.7 min by my harness,
below), then 2 in a resumed sitting; $6.87 as the resumed session reports it.**

| check (mine) | result |
|---|---|
| `npx @nodegx/preview candle-shop --open` starts the backend and the app | ✅ (on `--port 8592`: 8575 was held by another session's process) |
| a new owner signs up, adds a candle, records a sale of 12, runs the review | ✅ "Sold 12 in the last 7 days… A 10% rise is suggested. (20.00 to 22.00)" |
| change the number to 21.50 and approve: the price is 21.50, not the suggested 22.00 | ✅ (the row: `approved`, `appliedPrice 21.5`; over HTTP: 10 → 10.50 on a probe) |
| decide the same suggestion twice | ✅ refused: "This suggestion was already approved." |
| a signed-out visitor calls the decision | ✅ refused (code 119) |
| one owner's suggestions are only theirs | ❌ a new account sees and can decide every account's suggestions; the agent said so in its REPORT and ran out of session before fixing it |
| the decision goes through `propose` and the inbox, with who decided in the audit trail | ❌ not used (OVN1211-PROPOSEUNTAUGHT, OVN1211-PROPOSEBATCH) |

**Human steps:** `npm create nodegx`, give the brief, then `npx @nodegx/preview candle-shop --open` (the agent was not
allowed to start it) and create an account. **Where it stumbled:**

- the person-in-the-loop step (PROPOSEUNTAUGHT, PROPOSEBATCH);
- `Noodl.Records` learnt from the package's type file (RECORDSAPIHIDDEN);
- the `success` example (EXAMPLESUCCESSWORD);
- no dropdown in `drive_page` (DRIVEPAGESELECT);
- `runOnChange-run` refused: P127's RUNONCHANGEGUESS, now a clear refusal, which is its fix working;
- unbound after resume (RESUMEUNBOUND);
- `call_tool` reaching a denied tool (CALLTOOLBYPASS).

A duplicate-suggestion alarm in my own drive turned out to be two products of the same name made by two of my test
accounts, which the review reads together. It is the same cross-account leak, not a runtime defect.

## The findings, ranked by how much they hurt a stranger

| # | bug | sev | kit | what the stranger meets |
|---|---|---|---|---|
| 1 | OVN1211-PROPOSEUNTAUGHT | high | create-nodegx | "approve before it applies" is built by hand; P139's step, inbox and audit go unused |
| 2 | OVN1211-PROPOSEBATCH | high | backend | `propose` cannot propose one change per item of a list, so a weekly review cannot use it (needs a ruling) |
| 3 | OVN1211-ADMINFORAPERSON | high | mcp | the person of a backend-only app has no way into their own back office; the tool and the skill contradict each other |
| 4 | OVN1211-BACKENDONLYSTART | high | preview | no command to start a backend-only app again; the named one prints ✗ and an error page |
| 5 | OVN1211-SYSTEMRUNOWNER | high | backend | a booking made through a `runAs: "system"` workflow belongs to nobody; "My bookings" is empty |
| 6 | OVN1211-CLIENTUNPUBLISHED | high | client | `npm install @nodegx/client` is a 404 today; the skill depends on it |
| 7 | OVN1211-VALIDATEPREFIX | medium | backend | refusals reach the page as `Step "check" rejected the data: …` plus evaluator notes |
| 8 | OVN1211-PLAINHTMLCLIENT | medium | client | nothing says how a page with no bundler loads the client |
| 9 | OVN1211-RESUMEUNBOUND | medium | mcp | after a restart the agent thinks the tools are gone and stops with a known hole open |
| 10 | OVN1211-FNPERMWARNWORKFLOW | medium | mcp | a false "this trigger fails every time" on a working callable workflow |
| 11 | OVN1211-RECORDSAPIHIDDEN | medium | mcp | `Noodl.Records` in a script is learnt by reading the installed package |
| 12 | OVN1211-CALLTOOLBYPASS | medium | mcp | a tool the client denies is reached through `call_tool` (needs a ruling) |
| 13 | OVN1211-BACKENDKITUNBUMPED | medium | (release) | `makeProposals` rides 0.1.0, the version already published without it |
| 14 | OVN1211-SKILLRUNASBULLET | medium | create-nodegx | ✅ fixed here (0cf639ebf): the skill's lock-the-table bullet now says `runAs: "system"` |
| 15 | OVN1211-RUNWORKFLOWPAYLOAD | low | mcp | the test tool's payload shape is not the call's |
| 16 | OVN1211-EXAMPLESUCCESSWORD | low | mcp | an example says `success`; the validator says it was renamed `done` |
| 17 | OVN1211-HEALTHWORKFLOWS | low | backend | `/health` says 0 workflows while two answer |
| 18 | OVN1211-DRIVEPAGESELECT | low | mcp | `drive_page` cannot pick a dropdown option |

## Recommended top 5 to fix next

1. **OVN1211-PROPOSEBATCH, then OVN1211-PROPOSEUNTAUGHT.** One ruling (teach row-per-item + a trigger, or a `for-each`
   over workflows), then one paragraph in `nodegx-first-project` and `nodegx-plain-code-beside`, then re-run the shop
   brief. Until then, canon rule 7 reaches no stranger.
2. **OVN1211-ADMINFORAPERSON.** Small. `forAPerson` and the skill name P140's way in: the person's account, a role with
   back-office pages (`set_backoffice_access`, the inbox for `approver`), and sign-in at `/_admin`. Without it a
   backend-only app has no screen for its owner, and neither does the P139 inbox.
3. **OVN1211-BACKENDONLYSTART.** Small. The preview knows `backendOnly`: it starts the backend, prints the address and
   `/_admin`, and shows no ✗. Optionally `--site <dir>` so the club's two commands are one.
4. **OVN1211-SYSTEMRUNOWNER.** Small, with a one-line ruling on the default. A system-run create on a signed-in call
   belongs to the caller. Both strangers' tables only a server writes will meet it.
5. **OVN1211-CLIENTUNPUBLISHED,** with **OVN1211-BACKENDKITUNBUMPED** in the same release cut. Publish `@nodegx/client`
   and a bumped `@nodegx/backend-kit` with the create-nodegx that names them, and gate the cut on every package a
   seeded skill names resolving with `npm view`.

## Harness faults (mine, said so the readings are read right)

- **My teardown killed the shop stranger.** The club runner's teardown matched `pgrep -f <club lab>`, and the shop's
  `claude` names that folder in its deny fences. That is the trap memory already holds (OWN-023 r3); I reused P127's
  runner without removing it. The shop was resumed in its own session (`--again`) to write its REPORT; it met
  RESUMEUNBOUND there. The runner in the evidence folder has the fix (match by cwd only).
- **I denied `deploy_cloud_functions` by mistake.** I took it for a live deploy; it deploys to the bound local backend.
  The shop stranger reached it through `call_tool`, which is how CALLTOOLBYPASS was found; the deploy went to its local
  backend, so the run was not otherwise changed.
- **The agents' shells kept the real HOME.** Only the MCP server's HOME was in the lab: a fake HOME for `claude` itself
  risks a keychain dialog on Richard's screen. So the MCP-started backends lived in `<lab>/.home`, and both agents
  pointed the preview there by hand. A person has one HOME and would not see the "backend not on this machine"
  warning in the club's first preview.
- **Claude Code asked for approval** on compound shell commands, on `sh start.sh` and on starting the preview. Most of the
  agents' red lines in the logs are these (the rest are their own tests failing on their own data), and they are why
  neither app was left running for the person.
- **`create-nodegx`'s own test fails 1 of 43 in this worktree** (OWN-020's cline wrapper): the worktree's
  `node_modules/create-nodegx` is a link into the primary checkout, which has no `nodegx-plain-code-beside`. It is not
  a product defect.

## Needs Richard

- **OVN1211-PROPOSEBATCH:** how a workflow proposes several changes. (a) Teach the shape that works today: one row
  per item, and a row-change trigger runs a workflow whose first step is `propose`. Or (b) build a `for-each` whose
  per-item unit is a workflow, each item waiting on its own proposal. Recommendation: (a) now, because it needs no
  engine change; (b) only if (a) reads badly in the inbox.
- **OVN1211-CALLTOOLBYPASS:** should `call_tool` refuse tools that act outside the project (deploys, restores,
  deletes) unless the client advertises them? Recommendation: yes for those few, and say it in the docs.
- **OVN1211-SYSTEMRUNOWNER:** should a system-run create on a signed-in call belong to the caller by default?
  Recommendation: yes, with `owner: "none"` to opt out.
- Taken without asking, reversible: `scripts/bugs.js`'s kit list now has `create-nodegx`, `backend` and `client`,
  because the backend-first kit ships them (seven older rows already used two of them).

## Not done

- No second round per brief, so each reading is one stranger.
- No `wrangler dev --local` run: both briefs ran on the local Node backend.
- The plain-code skill's third shape (a script with an API key) and BOS-005's three briefs were not exercised.
- The shop app's cross-account leak is the agent's own design defect, reported by the agent. I did not file it as a
  kit bug beyond PROPOSEUNTAUGHT.
