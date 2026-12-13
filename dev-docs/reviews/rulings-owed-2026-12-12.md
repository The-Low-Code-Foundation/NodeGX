# Rulings owed, 12 December 2026

Branch `w3-integration` (worktree `w4-rulings`). Written from one source, `rulings-owed-2026-12-12/sheet.mjs`, by `build.mjs` beside it; the same content is the answer sheet `rulings-owed-2026-12-12.html`. Nothing was pushed, deployed or merged, and no package source was changed.

The answer sheet is published as a private artifact, visible to Richard only: <https://claude.ai/artifact/Xe68R7qjwcR6BjMyecws6G> (slug `f81fd6e5-dfe8-47d7-b34e-b1b699a001f9`). His answers are saved in its database, one document per question id: `rulings/<id>` = `{ choice, note, at }`. Read them with the artifact tools (`db_list`, collection `rulings`). What is done with each answer belongs in a section added to this file, as §6 of `backend-first-canon-2026-12-03.md` did for the sheet of 3 December.

**43 questions. 7 of them stop the landing or the publish of npm 0.2.19. 3 more are free to change today and a breaking change once 0.2.19 is public. 35 are single decisions; the other 8 each confirm, in one click, a group of choices already built as recommended (68 choices in all). 13 items that looked owed are listed at the end as dropped, each with the reason. 7 things are not decisions but actions only you can take.**

One box per decision, in plain words, with my recommendation marked and what each answer means for a person using a NodeGX app. The first seven stop the new work landing or npm 0.2.19 going out; the next three are free to change today and a breaking change once 0.2.19 is public. After that the order is by how much built work each answer frees. The "built as recommended" boxes near the end take one click each.

## The words, explained once

| word | what it means here |
|---|---|
| **the branch** | w3-integration: 241 commits of work since the backend-first ruling of 4 December. Nothing on it is pushed, published or deployed. |
| **landing** | merging the branch into cline-dev, the branch every new session starts from. |
| **the main folder** | ~/vscode_projects/OpenNoodl, your checkout of cline-dev, where other sessions have left about 7,000 uncommitted files. |
| **the cut** | the twelve npm packages packed and graded on the branch as "npm 0.2.19". They sit in a folder, unpublished. |
| **backend** | the part of a NodeGX app that holds the records, the accounts, the rules about who may do what, and the workflows. |
| **back office** | the backend's own dashboard at /_admin, where a person checks and changes things. |
| **rule** | a line in the app's security file that says who may read, create, change or delete the records of one table. |
| **key** | a secret a program sends instead of a person signing in. A scoped key can do only what its scope names. |
| **workflow** | a list of steps the backend runs on its own: on a schedule, when a record changes, or when someone calls it. |
| **proposal** | a workflow step called "propose" stops the run and asks a person to approve, edit or reject what it is about to do. What waits is a proposal; the people allowed to answer are its deciders. |
| **stranger** | a fresh AI coder session that knows nothing about this repo and is given only the published kit and one request, to see what a real newcomer would meet. |
| **the NodeGX tools** | the MCP server (@nodegx/mcp) an AI coder uses to build and change a NodeGX app. |
| **Worker** | the app and its backend running on Cloudflare. |

## 1. Before the landing and the publish

These seven stop the branch landing on cline-dev or npm 0.2.19 going out. Nothing else on this sheet does.

### 1. How do we clear the six files that stop the branch landing?

`land-primary`

Git refuses to merge the branch into your main folder because six of its uncommitted files are files the branch also changes. Measured again tonight: two test files for the Star Class template that are byte for byte what the branch lands; package-lock.json, rewritten by an install on 11 December; an old copy of one bug row that the branch replaces with the fixed row; and BOARD.md (9 lines) and one bug row (4 lines), edits some session made and never committed, last touched 11 December 15:52. One thing has changed since the landing prep was written: cline-dev gained a commit today (14 bug rows from the YouTube series), so this is an ordinary merge and no longer a fast-forward. A trial merge of the two committed trees has no conflict.

| answer | what it means |
|---|---|
| **Put back the three that match, move the old bug row aside, commit the two open edits as they stand, then merge** (recommended) | Nothing is lost: the two edits become a commit on cline-dev, the other four are copies of what lands. The other 7,000 files are not touched. Sessions can start from the new work the same day. |
| Save the two open edits as a patch, merge, then put the patch back | The same end result without the extra commit, but the bug row conflicts once and has to be merged by hand afterwards. |
| Wait for the sessions that own those edits to commit them | Safest for whoever made them, but the landing waits on sessions that may already be closed. |

**Why that one:** The two open edits are small and two days old, and a commit keeps them where their owner can find them. Each command is in the landing prep, and I would run them only on your word.

**What it holds up:** Everything on the branch: no new session can build on it, and the publish script and changelog for 0.2.19 are only there.

**Where it came from:** landing-prep-2026-12-12.md, "To land it" step 1; w3-stranger-cut-2026-12-12.md, decision 5 (the same question)

### 2. Run the full test suites on the branch as it stands before it lands?

`regate`

The full suites (backend, the NodeGX tools, the editor) last ran this afternoon on the landing-prep branch: green except the three reds in the next two boxes. The branch has had 24 commits since: two more branches merged in (the client's proposals calls, the review-window template), ten fixes from the stranger round, and the release commit. Each fix ran its own test and the tests beside it, and the cut was graded from an empty folder, but nobody has run the whole suites on the result. A full run is about two hours of this computer, one suite at a time.

| answer | what it means |
|---|---|
| **Yes: run them on the branch first, land only on the same three reds** (recommended) | A break caused by the merges is found before every new session inherits it. Costs an evening of machine time; nothing for a person using an app. |
| Land first, run them on cline-dev straight after | Sessions can start from the new work tonight. If something is red, it is red on the branch everyone uses. |
| No: the per-fix tests and the cut's grade are enough | Fastest. A break between two merged branches would surface later, in someone else's session. |

**Why that one:** Two branches were merged and ten fixes made after the last full run, in the backend's security model, the deploy and the tools. That is exactly where a quiet break hides, and the same packs are about to be published.

**What it holds up:** A landing you can trust. It also tells you whether the packs graded for 0.2.19 came from a tree whose own tests pass.

**Where it came from:** landing-prep-2026-12-12.md, "The gates" (run on w3-landing-prep); w3-stranger-cut-2026-12-12.md, "What was not run"; measured tonight: 24 commits between the two

### 3. One backend test has been red since 3 December. Land with it red, and which repair?

`ac2`

The test (ac2) drives a template's page editor and makes two claims: the shipped page raises no "query failed" error, and a deliberately broken copy does raise it. The first half holds. The second no longer does: the broken copy now fails in a different way, so nothing proves the counter can count. No person meets this; the shipped page is quiet. It is a ruling because each repair changes what the test claims. Each run takes 8 minutes.

| answer | what it means |
|---|---|
| **Land with it red; repair by pairing the shipped zero with a query the test makes fail on purpose** (recommended) | The test goes green and still proves its counter works. It stops claiming that this particular breakage reaches the page's query, and says so. |
| Land with it red; repair by finding a new broken copy in which the page's query is refused again | Keeps the original claim, but nobody knows yet whether such a copy exists; it could take several 8-minute runs to find. |
| Do not land until it is green | The landing waits on the repair. |

**Why that one:** The red is nine days old, was there before any of this work, and the merge did not touch it. The on-purpose failure is the repair that can be finished in one session.

**What it holds up:** A green backend suite on cline-dev. It is the one red of 4,474 backend tests.

**Where it came from:** landing-prep-2026-12-12.md, "What was not fixed"; bug row CI1203-AC2DEFECTQUERY

### 4. Two smaller gates are red too. Land with them, and what happens to each?

`other-reds`

Both were red before the merge. (1) A count of "fix me later" type shortcuts in the code is 67 over its allowed number (64 of them in tests). The gate exists so that someone decides: write 67 real types, or accept today's count as the new allowed number. (2) One conformance test of the Logic Builder node fails on one of its random seeds and needs a hand-written case to pass on it. No person using an app meets either.

| answer | what it means |
|---|---|
| **Land; accept today's count as the new allowed number; file the Logic Builder case as a task** (recommended) | Both gates go quiet honestly. The 67 shortcuts stay in the code, almost all in tests. |
| Land; write the 67 types instead of moving the number | Cleaner code, about a session of work that frees nothing else. |
| Do not land until both are green | The landing waits on work unrelated to it. |

**Why that one:** Neither red was caused by this work, and neither touches what a person meets. Moving the number is what the gate's own command is for.

**What it holds up:** A fully green cline-dev after the landing.

**Where it came from:** landing-prep-2026-12-12.md, "The gates" and "What was not fixed"; bug rows LANDPREP-TSFIXMEOVER, N11-SEED20799

### 5. The publish script refuses to run until 250 "learnings" are sorted. Sort them, or skip with a reason?

`harvest-gate`

You asked on 3 November that lessons from every project reach the npm kit. So the publish script stops while any lesson from the last 14 days has not been looked at: is it something a stranger's AI coder would hit (then it goes into a skill), or only about one project (then it is marked and dropped)? Today 250 are waiting: 231 this morning, and the 19 bug rows from today's stranger round. A sibling session (w4-harvest) is working on this tonight.

| answer | what it means |
|---|---|
| **Sort them first; publish after** (recommended) | Lessons a newcomer would hit reach the kit in this version. If sorting changes a skill, the create-nodegx package is packed and checked again before you publish (the other eleven packs stay as graded). |
| Skip this once, with the reason written down | You can publish tonight. Any lesson worth teaching waits for 0.2.20. |
| Sort only the 19 rows from this week's stranger round; skip the rest with a reason | The lessons from the newest real builds go in; older ones wait. |

**Why that one:** The gate is your own rule and the work is already under way. If w4-harvest finishes tonight this answers itself.

**What it holds up:** The publish of all twelve packages: the script stops here.

**Where it came from:** w3-stranger-cut-2026-12-12.md, "The two gates" and decision 1; dev-docs/guidelines/KIT-LEARNINGS.md

### 6. Publish @nodegx/client for the first time?

`client-public`

@nodegx/client is the small MIT library a plain-code app or game uses to talk to a NodeGX backend: sign-in, records, live updates, calling a workflow, deciding a proposal. It has never been on npm. The skills in the cut already tell AI coders to install it, so today that instruction ends in "not found". A first publish is the one that cannot be taken back: the name and version 0.1.0 are public for good. @nodegx/backend-kit 0.2.0 goes out in the same run.

| answer | what it means |
|---|---|
| **Yes, publish 0.1.0 with this cut** (recommended) | A person whose AI coder builds a backend with plain code beside it gets a working install. The pre-publish check that fails today on "not on npm" then passes. |
| Hold the whole cut until the client has had more use | Nothing new is public; 0.2.18 stays the kit, without guests, proposals or a backend-only start. |

**Why that one:** It was graded in five stranger builds today (the refunds one built a treasurer's page on it unprompted) and by its own tests on Node and on a local Worker. The kit cannot be cut without it.

**What it holds up:** The cut: create-nodegx 0.2.19 names it, and the pre-publish check refuses until it is live.

**Where it came from:** w3-stranger-cut-2026-12-12.md, decision 2; w3-client-proposals-2026-12-12.md, decision 6; overnight-2026-12-11/README.md, decision 1; bug row OVN1211-CLIENTUNPUBLISHED (all the same question)

### 7. Does @nodegx/canvas-look 0.1.1 go out with this cut?

`canvas-look`

@nodegx/canvas-look is a small package of the NodeGX canvas's colours, wire styles and fonts as data, for a home-made editor that wants to look like NodeGX. Its 0.1.1 changes no code: it adds a LICENSE file and corrects the README. Leaving its file out of the folder skips it.

| answer | what it means |
|---|---|
| **Yes, publish it with the rest** (recommended) | The package on npm carries its licence file. Nothing else changes for anyone. |
| Leave it out of this cut | One fewer one-time password to type. The licence file waits for the next cut. |

**Why that one:** A package without its licence file is the kind of thing an npm audit flags, and it is already packed and listed in the publish order.

**What it holds up:** Nothing but itself. It has to be decided before the publish runs, because the script publishes whatever is in the folder.

**Where it came from:** w3-stranger-cut-2026-12-12.md, "Versions" and decision 4

## 2. Free to change today, a breaking change once 0.2.19 is public

These three ship in the cut as built. Each one, changed after people have installed it, takes something away from them. None stops the publish by itself.

### 8. May a key that can "write" one table also delete from it?

`write-key`

New in this cut: a key can be limited to one table, for example a script that sends hourly visit numbers gets a key scoped to "write" the Visit table. Read in the code tonight: "write" means create, change and delete, and it does not include reading. A key like that ignores the table's own rules. So the script cannot read back what it just wrote, and if the key leaks, whoever has it can empty the table.

| answer | what it means |
|---|---|
| **"write" means create and change; deleting becomes its own scope** (recommended) | A leaked script key can add or alter rows but cannot wipe the table. Reading stays its own scope, as today: a script that must check its writes is given "read" as well. Free today; after the publish it would narrow keys people have already made. |
| The same, and add a "create only" scope for programs that only ever add rows | The hourly script gets a key that can add a row and do nothing else, which is all it needs. One more word for the AI coder to choose from. |
| Keep it: write includes delete | Nothing to build. A leaked write key can delete every row of its table. |

**Why that one:** The stranger that built the visits dashboard reported both halves as surprises. The whole point of a one-table key is that losing it costs little.

**What it holds up:** Saying "a key that can do only what it needs" (the canon's words) without a footnote. Part of @nodegx/backend 0.1.8 and @nodegx/mcp 0.2.16.

**Where it came from:** bug row W3SC-WRITEKEYDELETES; w3-stranger-cut-2026-12-12.md, decision 6; checked in packages/nodegx-backend/src/security/model.ts (keyAllowsData, checkClp)

### 9. Do the app's own rules bind a member of staff working in the back office?

`staff-rules`

New in this cut: the back office can be given to staff for part of the work. Marie at the counter signs in and sees only Orders, only the fields she was given, and may change only the ones she was allowed. As built, her changes go through the admin path, so the app's own rules do not apply to them. The app may say "an order goes new, then packed, then ready, never back" or "the amount never changes once issued"; Marie can still move an order from ready back to new if status is a field she may edit. Read in the code tonight: the staff routes save without the caller, which is what switches those rules off.

| answer | what it means |
|---|---|
| **The grant decides who may touch a table; the record's own "what must stay true" rules still hold for staff** (recommended) | Marie needs nothing but her grant to open and change orders, so no grant is ever refused by a "who" rule. But she can only move an order forward, and a frozen amount stays frozen. Only an admin can override those. |
| Staff follow every rule of the app, as an ordinary signed-in user would | Marie can never do what the app forbids its users. Each grant has to be matched by the app's own permissions, or she sees a Save the rules then refuse. |
| As built, plus a tick on a grant: "follow the app's rules" for this table | The person giving access chooses, table by table. The safe behaviour is the one they have to remember to switch on. |
| Keep it: staff are a narrowed admin and no rule applies | One place decides what Marie may touch. She can break an order of steps the app relies on. |

**Why that one:** This differs from what was built, and it is my own reading. An app's rules are of two kinds: who may touch a table, and what must stay true about a record (an order of steps, a value that never changes). A grant is a fair replacement for the first kind: that is what "give Marie the orders" means. It should not switch off the second, because those are what the app's other parts rely on, and the canon's promise is that they cannot be routed around. I read the save path: staff saves skip both kinds for one reason (they carry no caller), so separating them looks small, but I have not built or measured it. Tightening this after people have given staff access would take something away from them, which is why it is in this section.

**What it holds up:** Saying "a back office for staff" on the site. Phase 140 (six tasks, built and graded on Node and a local Worker) has four more rulings in section 4 that wait behind this one.

**Where it came from:** phase-140-a-back-office-for-staff/README.md §5, R1; BOARD.md ("R1 first: staff bypass moves"); checked in packages/nodegx-backend/src/server/admin-office.ts and persistence/AdapterFacade.ts

### 10. May the NodeGX tools on your computer hold the admin password of an app that is online?

`online-credential`

Until this week the AI coder's tools could only reach a backend running on your own computer; anything on the online app (import records, set a person's role, check who can see what) was done by hand in the back office. Built overnight: the tools read the online app's admin credential from the record the deploy left on your disk, never show it, and only read until you name the app in a setting (NODEGX_ONLINE_WRITES) that the AI coder cannot change by itself. They never change rules or permissions online: for those the answer is "change the project and deploy again".

| answer | what it means |
|---|---|
| **Yes, as built: read only, until I name the app** (recommended) | An AI coder can look at the live app's records and roles when asked. It changes live data only after the person has switched that on for that app, outside the chat. |
| Yes, but ask in the chat each time before changing anything online | No setting to learn; a question appears before each change. Needs a client that can show such a question, which not all can. |
| No: the tools stay local; online changes are by hand or through a person's own sign-in | The safest reading. Importing records or setting roles on a live app stays manual. |

**Why that one:** The switch being outside the AI coder's reach is the important part, and it is. Reads alone already answer most "what does the live app say?" questions.

**What it holds up:** Part of @nodegx/mcp 0.2.16. Removing it later takes a tool away from people who use it.

**Where it came from:** overnight-2026-12-11/n4-mcp-reaches-deployed.md, "Needs Richard"; overnight README, decision 3; bug row GUILD-MCPLOCALONLY (fixed on this default)

## 3. Decisions that free built work

In order of how much each one frees.

### 11. How does @nodegx/backend become MIT, as you ruled on 4 December?

`licence-split`

You ruled MIT for the client library and for @nodegx/backend. The client is MIT. The backend package cannot simply be relabelled: its deploy command carries the editor's cloud-function bundler, which is GPL code (46 files from Noodl's first commit and files by two outside authors). The Worker it deploys is clean. In this cut it still publishes as GPL-3.0-only. Not legal advice: a plain reading to decide on.

| answer | what it means |
|---|---|
| **B: make it MIT, and have it fetch and run the GPL tools as separate programs only when a project has pages or graph cloud functions** (recommended) | A backend-only project runs no GPL code at all. A game studio or agency can use the backend without the GPL question. About 2 sessions. Whether "a separate program" is enough is a legal reading; the FSF treats programs that talk through the command line as separate works. |
| A: leave @nodegx/backend GPL; publish the Worker and client as new MIT packages | No legal reading needed, but the package you named stays GPL and people have a second name to learn. |
| C: rewrite the bundler without the editor's code | MIT with no reading at all. 6 to 10 sessions. |
| B, but take legal advice before the label changes | The 2 sessions of moving code go ahead; the licence line waits for the advice. |

**Why that one:** B keeps the name you ruled on and is small. If you want certainty rather than a reading, choose the fourth answer: the work is the same either way.

**What it holds up:** Task BOS-004 (scoped, measured, 2 sessions) and any sentence that says the backend is MIT. Until then 0.1.8 goes out as GPL-3.0-only, as 0.1.7 is.

**Where it came from:** phase-138-the-backend-on-its-own/README.md §7, R1; BOS-004-THE-LICENCE-SPLIT.md; backend-audit-2026-12.md §7

### 12. When the NodeGX tools restart, should they open the folder's project by themselves?

`resume-unbound`

The tools start "unbound": seven starter tools, and the rest arrive when the AI coder opens a project. After a restart (a resumed chat, an update) they are unbound again. Two strangers in two nights read that as "the NodeGX tools have gone", stopped using them, and left the person with a half-built feature: one a security hole it had planned to close, one a word-list editor the running game ignores. The opening message already says "this folder holds a project, open it first"; both read past it.

| answer | what it means |
|---|---|
| **Yes, when the folder holds exactly one project** (recommended) | After a restart the tools are simply there. With two or more projects in the folder it still starts unbound and says which exist. The cost: in a one-project folder, starting a second project needs the tools restarted, and they say so. |
| No: keep "starts unbound, binds once to what the AI coder opens" | One rule for every client. The stall the two strangers hit stays possible. |
| Only reopen the project this folder had open last time | Covers the restart without guessing in a fresh folder. Needs a small file written beside the project. |

**Why that one:** It is the only bug marked high that is waiting on you, and it cost a person the feature both times. One project in the folder is the common case for everyone who starts with npm create nodegx.

**What it holds up:** The highest-ranked open finding of the two stranger rounds (OVN1211-RESUMEUNBOUND). Small to build.

**Where it came from:** bug row OVN1211-RESUMEUNBOUND; overnight README, decision 2; n5, n9 and n10 reports, "Needs Richard"

### 13. Who sees "Waiting for you" in the back office?

`inbox-who`

A proposal names its deciders by role. The back-office page that lists what waits opens by default only to the built-in role "approver". So an app that names its own deciders (your Money Printer uses "owner") has people who are allowed to decide and cannot open the page where deciding happens. Since the staff back office merged there is a way round it by hand: one setting gives the page to another role.

| answer | what it means |
|---|---|
| **Anyone in a role that some waiting proposal names as a decider** (recommended) | If the app says the owner decides, the owner sees the page with no extra step. They see only proposals they may decide. |
| Approvers only, plus whoever is given the page by hand | Works today. Every app with its own decider role needs the extra setting, and an AI coder has to know to make it. |

**Why that one:** The person who may decide should not need a second permission to see the question. It is a day or less.

**What it holds up:** Moving Money Printer's decisions onto the built-in step (the migration note is written), which is also what would let the review-window template count as used by a real app.

**Where it came from:** phase-139-a-person-in-the-loop/README.md §8.5, PR9 (gap G4); checked in packages/nodegx-backend/src/proposals/inboxPage.ts and admin/office/model.ts

### 14. May a person decide a proposal on a page of their own app, and should NodeGX pages get a node for it?

`decide-in-app`

Phase 139 put deciding in the back office. This week the client library gained the calls (list, approve, edit, reject), so a plain-code page can do it: the refunds stranger built the treasurer's phone page that way, unprompted. The backend still decides who may. A page built in NodeGX has no node for it, so a pages app sends its person to the back office.

| answer | what it means |
|---|---|
| **Yes for plain code (as built); no node for NodeGX pages yet** (recommended) | A treasurer decides on her own page when the app is plain code. In a pages app she uses "Waiting for you" in the back office. Revisit when a real pages app asks. |
| Yes for plain code, and build the node now | Pages apps can decide in the app too. Not small: the node, its description for the AI coder, the picker, and the export's copy. |
| No: deciding belongs in the back office only | The client's proposals calls come out before the publish. Every decision happens at /_admin. |

**Why that one:** The rule that matters (the backend checks who decides) holds on every route. Under backend-first, plain code beside the backend is the main case; the node can wait for a need.

**What it holds up:** Nothing mechanically: the plain-code half is built and in the cut. A yes to the node opens a new task.

**Where it came from:** phase-139 README §8.5, PR11; w3-client-proposals-2026-12-12.md, decisions 1 and 2; bug row OVN1212-PROPOSEPAGELESS; n9 and n10 reports (one question asked four times)

### 15. May the program that raised a proposal read what was decided?

`proposer-reads`

An AI agent proposes something through a workflow and gets back an id. Today, asking for that proposal by id is refused, because the agent is not a decider. To learn the outcome, the app has to keep a log table of its own that the agent may read.

| answer | what it means |
|---|---|
| **Yes: whoever started the run may read (never decide) its proposal** (recommended) | An agent can ask "was it approved, and with what changes?" with no extra table. It still cannot see anyone else's proposals. |
| No: keep it to deciders and admins; apps log outcomes themselves | Nothing to build. Every app that proposes writes its own log. |

**Why that one:** Every proposer needs the answer, and reading your own question back gives nothing away. A day or less.

**What it holds up:** A simpler Money Printer migration (its agent reads outcomes today), and one fewer table in every app that uses the step.

**Where it came from:** phase-139 README §8.5, PR10 (gap G6)

### 16. Should "Waiting for you" be first in the back office, and the page it opens on when something waits?

`inbox-first`

The page is last in the menu today. It was built last on purpose: moving it changes the first screen of the back office, which is a decision and not a side effect.

| answer | what it means |
|---|---|
| **Yes: first in the menu, and the opening page whenever something is waiting** (recommended) | A person who signs in with decisions waiting sees them at once. With nothing waiting, the back office opens where it does today. |
| First in the menu with a count, but never the opening page | Easier to find; the opening screen never changes. |
| Leave it last | Nothing changes. |

**Why that one:** It is the one page that asks something of the person, and the canon says a person approves before the app acts. A waiting decision should not be four clicks down.

**What it holds up:** Nothing else. Small.

**Where it came from:** phase-139 README §6, PR7

### 17. A workflow step was running when the backend stopped. Run it again when it comes back?

`interrupted-step`

New on the branch: a run survives a restart and carries on from its last finished step. The step that was in the middle of running is the hard case, because nobody knows whether it happened.

| answer | what it means |
|---|---|
| **Run it again only if it changes nothing outside the run; otherwise fail it with "interrupted by a restart; it may or may not have happened"** (recommended) | A step that only reads or works something out repeats invisibly. A step that sends an email, charges a card or calls another service is never done twice; the run takes its error route, where the author can check and retry. |
| Always run it again | Runs finish more often. Once in a while someone gets the same email or the same charge twice. |
| Never: fail the run at that step every time | Nothing is ever repeated. Harmless steps fail too, and more runs need a person. |

**Why that one:** A double send or a double charge is the one failure a person cannot undo. A later task adds a "safe to repeat" tick for steps whose author knows better.

**What it holds up:** Confirms phase 142 (runs that survive), built and graded on Node and a local Worker. Its eight smaller rulings are in section 4.

**Where it came from:** phase-142-runs-that-survive/README.md §6, DR1

### 18. The "where people get stuck" promise says a visitor's address is never stored anywhere. Take it out of the request log too?

`stuck-ip`

"Where people get stuck" is the light analytics built into the backend. Its design says an IP address is never stored, and its own tables store none. But the backend's ordinary request log writes the caller's address for every route, the analytics ones included, and on Cloudflare those logs may be kept. So the promise is not quite true as built.

| answer | what it means |
|---|---|
| **Drop the address from the log line for the two analytics routes** (recommended) | The promise becomes true as written. The limit on how fast one address may send still works, in memory. An operator reading the log sees no address on those two routes. |
| Keep the log as it is and change the promise to "not stored by the analytics" | Nothing to build; the promise is weaker and has a footnote. |

**Why that one:** It is a two-line change, held back only because it alters a log every operator reads. A privacy promise with a footnote is worth less than one without.

**What it holds up:** Saying "IP addresses are never stored" in the legal defaults and on the site.

**Where it came from:** phase-137-where-people-get-stuck/README.md, session S2, R28

### 19. Ten new guests an hour from one address: who can change that limit?

`guest-limit`

A guest is a visitor who can play or use the app at once, with no sign-up, and keep their progress later by adding an email. To stop a flood of fake accounts the backend allows ten new guests an hour from one internet address, and nothing can change that number. A classroom behind one router hits it at the eleventh child. On your own computer every test browser is the same address: today's word-game stranger met the limit four times, waited twenty of its forty-five minutes, and never wrote its report.

| answer | what it means |
|---|---|
| **Make it a setting in the sign-in policy the AI coder can reach; the default stays ten** (recommended) | A teacher's app can be set to forty. An AI coder testing locally can raise it for the test. Every other app keeps the guard. |
| No limit when the backend runs on this computer; ten everywhere else, fixed | Local testing never stalls. The classroom still hits the limit, and a server behind a proxy can look like "this computer" and lose the guard without anyone choosing that. |
| Both: a setting, and no limit locally | Covers both cases, with the proxy risk of the second answer. |
| Keep it fixed at ten | The skills now tell the AI coder about the limit; nothing else changes. |

**Why that one:** A setting solves the classroom and the test run with a choice somebody made. Skipping the guard by address is the kind of exception that fails silently on a real server.

**What it holds up:** Guests for any app used by a group in one place (a class, a club night, an office).

**Where it came from:** bug row W3SC-GUESTRATELIMIT; overnight n6 report, item 4; overnight README, decision 6; checked in packages/nodegx-backend/src/server/oauth-routes.ts (GUEST_POLICY)

### 20. A Cloudflare deploy could not apply one of the app's rules. Should it still say "Running"?

`deploy-exit`

A table can carry a "never twice" rule (two people never book the same court) or a check on a value. If the deploy cannot apply one, for instance because rows already online break it, it prints one "Not applied" line in the middle of its output, ends with "Running on …" and reports success. The AI coder reads the last line and tells the person the app is online.

| answer | what it means |
|---|---|
| **End as failed, with the unapplied rule repeated as the last line** (recommended) | The AI coder sees a failure and tells the person which rule is missing online and why. The app itself is still up. A skipped change of a column's type stays a note, as today. |
| Still succeed, but repeat the line last and in plain words | Easier to notice; an AI coder that only checks success still misses it. |
| Keep it | A rule the app depends on can be missing online with nobody told. |

**Why that one:** Today's worst finding was exactly this: a first deploy without its "never twice" rule, and the same row saved twice. A deploy that left a rule off has not finished.

**What it holds up:** Trusting "it is online" from a deploy. Small.

**Where it came from:** bug row W3SC-DEPLOYNOTAPPLIEDEXIT; w3-stranger-cut-2026-12-12.md

### 21. Should a rule be able to say "this role may change only this field"?

`field-rule`

The refunds stranger gave the treasurer permission to change Payment rows so she could tick "paid", then warned its person that she could change the amount too, and the bug row says a rule cannot name fields. Read in the code tonight, that is only half true. A rule can already say "every field but paid never changes" (the same mechanism as "the amount never changes once issued"). What is missing is that no skill teaches it, so the AI coder did not know. What truly cannot be said is "role A may change field X and role B field Y".

| answer | what it means |
|---|---|
| **No new kind of rule: teach the one that exists, and the small-workflow way for the rest** (recommended) | An AI coder asked for an "I have paid this" button freezes every other field, or routes the tick through a one-step workflow. The treasurer cannot alter an amount. Nothing new in the backend. |
| Add rules that name fields per role | Anything can be said directly in the rules. A new piece of the security model to build, test on both backends, and teach. |

**Why that one:** The stranger's gap was knowledge, not capability. Adding a second way to say something before the first is taught would double what an AI coder has to get right.

**What it holds up:** Closes W3SC-FIELDLEVELRULE with a skill paragraph instead of a backend change.

**Where it came from:** bug row W3SC-FIELDLEVELRULE; checked in packages/nodegx-backend-contract/src/storage.ts (OnlyWhileFrozen) and security/model.ts; no skill in packages/create-nodegx mentions it

### 22. Where does a backend on your own computer put an email nobody can receive?

`local-mailbox`

An app that signs people in with an emailed link cannot be tried locally: there is no mail server, so the link goes nowhere. The recipe-site stranger wrote its own 119-line mail catcher to get past this. The bug row is marked open, but the report asks for your word because it decides what a local backend is.

| answer | what it means |
|---|---|
| **A local outbox: the backend keeps the last messages and shows them on a back-office page** (recommended) | While building, the person (and the AI coder) can open "Sent mail", read the message and click the link. Online, nothing changes: real mail needs real settings. |
| Print the message and its link in the backend's log | The smallest change. Fine for an AI coder, awkward for a person. |
| Nothing: say in the skill that email needs a mail service even locally | Nothing to build. Sign-in by link stays untestable on a fresh machine. |

**Why that one:** Email-link sign-in is the easiest sign-in for a small app, and it should be testable in the first ten minutes. The outbox must refuse to exist on a deployed backend.

**What it holds up:** Trying email-link sign-in, proposals by email and any "send" step without a mail account.

**Where it came from:** bug row W3SC-NOLOCALMAILBOX; w3-stranger-cut-2026-12-12.md, decision 6 ("the two worth a sitting")

### 23. Should a backend started from a project folder make the tables the project declares?

`tables-at-start`

Started from a project folder, a backend loads the project's rules and workflows but not its tables: three programs each read part of the project. The first run then writes to a table made on the spot with no declared columns. The usual routes (the AI coder's tools, the Cloudflare deploy) do make the tables; this is the by-hand route. You ruled once that roles are not made at start, because a deleted role would come back.

| answer | what it means |
|---|---|
| **Yes, into an empty backend only** (recommended) | Whichever way a backend is started from a project, it has the project's tables. A backend that already has data is never altered at start. |
| No: tables are made by the tools and the deploy, never at start | One fewer thing happening on its own. The by-hand route needs a setup script, as the review-window template carries today. |

**Why that one:** The other two loaders already work this way, and "empty only" avoids the trap you ruled on for roles. Small.

**What it holds up:** The review-window template losing its setup script; a contributed template working from its README alone.

**Where it came from:** bug row W3RW-TABLESNOTSEEDED; w3-review-window-2026-12-12.md §6, decision 5

### 24. Should a decided proposal say who decided, by name?

`decider-name`

A decision records the decider as an internal id. Approvers may not read the accounts table (correctly), so a list of decided proposals can only say "approved by you" or "approved by another approver". With three approvers nobody can tell who said yes to a spend.

| answer | what it means |
|---|---|
| **Yes: keep the decider's username in the decision, as it was at that moment** (recommended) | Other deciders of the same proposal see "Approved by Marie". The name does not change later if she renames herself. |
| No: an id only; an app that wants names keeps its own log | No name is copied anywhere. The built-in list stays vague. |

**Why that one:** An approval trail without a name is not much of a trail, and the name goes only to people who could already decide that proposal.

**What it holds up:** A usable "Decided" list in the review-window template and the back office.

**Where it came from:** bug row W3RW-DECIDERBYID; w3-review-window-2026-12-12.md §6, decision 5

### 25. What is the new review-window template called?

`rw-name`

The first contributed template is a review window: a plain page where a person approves, edits or rejects what an AI proposed. An older contributed component already has the name "review-window" and does the job by hand with a status field, so the new one, built on the propose step, landed as "review-window-on-propose".

| answer | what it means |
|---|---|
| **The new one becomes "review-window"; the older becomes "review-window-by-status" and stays for backends without the step** (recommended) | A newcomer who looks for a review window finds the one built on the real step. |
| Keep both names as they are | Nothing to do. The better one has the clumsier name. |
| The new one takes the name; retire the older | One review window. Anyone on a backend older than this cut has no template. |

**Why that one:** A folder move and two lines. Better done before anyone outside has seen either name.

**What it holds up:** The rename; nothing else.

**Where it came from:** w3-review-window-2026-12-12.md §6, decision 1

### 26. When and where does a stranger meet a contributed template?

`contrib-ship`

Contributed templates live in a folder (contrib/) that is in no npm package, so today nobody outside can meet one. Two things are tangled here. The contribution gate refuses to promote a template until one real app runs on it; the honest first user is Money Printer. And the usual home for templates, the editor's New Project list, is wrong for this one: it has no page, so picking it opens an empty canvas. Today's refunds stranger built the same pattern from the skill alone and scored 21 of 21.

| answer | what it means |
|---|---|
| **Money Printer runs on it first; then ship it as an example the AI coder is offered for a backend-only start** (recommended) | Strangers get a template a real app has already used, offered at the moment it fits. Until then the skill teaches the pattern, which worked today. |
| Ship it now as an example, marked as a prototype | Strangers can copy it from the next cut. It reaches people before any real app has run on it. |
| Put it on the editor's template list | Visible where templates are today, with the empty-canvas problem. |
| Keep contributed templates out of the packages for now | Nothing ships. The contribution route stays a repo-only idea. |

**Why that one:** The stranger did not need it, so there is no rush, and "used by a real app first" is the gate's own rule. A yes here means asking Money Printer's own session to make the move.

**What it holds up:** Whether "templates from real projects" can be said as true anywhere, and the template's promotion.

**Where it came from:** w3-review-window-2026-12-12.md §6, decisions 2 and 3; w3-stranger-cut-2026-12-12.md ("that folder is in no package, so a stranger cannot") (three questions that are one)

### 27. Should the AI coder have a tool that deletes records and test accounts?

`record-delete-tool`

There is none. After testing, an AI coder either leaves its test rows and test accounts in the person's app or writes a throwaway workflow to remove them. Both happened in the stranger rounds.

| answer | what it means |
|---|---|
| **Yes, on a local backend only, naming what it will delete, and never through the catch-all tool** (recommended) | Test data gets cleaned up. Nothing online can be deleted by an AI coder; the client asks the person to approve each call by name. |
| Yes for records, never for accounts | Test rows go; test accounts are removed by hand in the back office. |
| No: deleting stays a person's job in the back office | Nothing an AI coder does can delete. Test leftovers stay until someone removes them. |

**Why that one:** Leftover test accounts in a real app are a small security problem of their own. Keeping it local and by-name matches what was already decided for the other destructive tools.

**What it holds up:** Bug row OVN1212-NORECORDDELETE; a new tool, so it waits for your word.

**Where it came from:** overnight-2026-12-11/n10-stranger-top3.md, "Needs Richard"; w3-stranger-cut-2026-12-12.md ("not filed: no MCP tool deletes a record")

### 28. Should the deploy command refuse to upload when a test is running it?

`test-deploy-guard`

For two days a test deployed a real Worker to your Cloudflare account on every run (seven uploads), because a change elsewhere made it skip the step that used to stop it. That test is fixed. Nothing stops the next one.

| answer | what it means |
|---|---|
| **Yes: under a test runner, deploy uploads nothing unless the test sets a flag that says it means to** (recommended) | A test can never again put something on your account, or a contributor's, by accident. |
| No: tests are trusted to pass the dry-run flag | Nothing to build. The same accident is one refactor away. |

**Why that one:** This one reached your real account and nobody noticed for two days. A guard in the command is the only fix that does not depend on every future test being careful.

**What it holds up:** Nothing. Small. The Worker and bucket it left behind are in "Only you can do these".

**Where it came from:** landing-prep-2026-12-12.md, "By hand, yours only"; bug row LANDPREP-CFSECRETSUPLOADS

### 29. Cut NodeGX Studio again after 0.2.19 is out?

`studio-cut`

Studio 0.2.1 carries its own copy of the NodeGX tools at version 0.2.11, five versions behind this cut, and pins the old backend kit. Everything in this cut works beside it, but none of the changes reach someone working inside Studio until Studio is cut again in its own repo.

| answer | what it means |
|---|---|
| **Yes, one Studio cut once 0.2.19 is live** (recommended) | Studio users get this fortnight's fixes. A session in the Studio repo does it, and you publish. |
| Not now: Studio waits for its own next reason | Studio keeps working on the older tools. Fits "Studio is no longer the headline". |

**Why that one:** Cheap, and it avoids two versions of the same tools answering differently on one machine. Not urgent.

**What it holds up:** This cut's changes reaching Studio.

**Where it came from:** w3-stranger-cut-2026-12-12.md, decision 3; overnight n5 report, item 5

## 4. Built as recommended: confirm or name the exceptions

Each line below was a choice a session made while building, took the recommended way, and can be reversed. One click confirms a whole box; use the note to name any you want changed.

### 30. A person in the loop (the propose step): seven choices

`p139-built`

The workflow step that waits for a person, its inbox and the approver role. Built and graded on Node and a local Worker.

- **PR1.** A decision finishes the workflow as it was when the proposal was raised, not as it has been edited since. The person approved what that version proposed.
- **PR2.** A full admin may decide any proposal, even one that does not name them, so a stuck queue can be cleared. A read-only admin may not.
- **PR3.** The built-in role is called "approver".
- **PR4.** "Edit" may change only the values the step lists as editable (a price, a date), never the others (who it goes to).
- **PR5.** A propose step inside a reusable piece of workflow is refused when it runs, with a sentence saying to put it in the calling workflow.
- **PR6.** A test run that reaches a propose step raises a real proposal, marked "test".
- **PR8.** The AI coder's two tools are named "inbox" (list_backend_inbox, decide_backend_inbox), because "proposal" already means something else in that tool list.

| answer | what it means |
|---|---|
| **All 7 stay as built** (recommended) | Nothing changes for anyone. The "owed" marks come off these. |
| All but the ones I name | Say which in the note, and what you want instead. |
| Not now: leave them marked as owed | They stay built and reversible, and are asked again later. |

**Why that one:** None of these has drawn a complaint in two stranger rounds, and PR1 and PR4 are what make "approve what you were shown" true.

**What it holds up:** Taking "owed" off phase 139 on the board.

**Where it came from:** phase-139-a-person-in-the-loop/README.md §6 (PR7, PR9, PR10 and PR11 are their own boxes above)

### 31. A back office for staff: four choices

`p140-built`

These wait behind the staff-and-rules question in section 2.

- **R2.** The backend's own tables (accounts, roles, keys) can never be given to staff. Managing users is what an admin is.
- **R3.** Staff cannot change links between records, files or relations yet; the page shows them as text marked "changed by an admin".
- **R4.** A person will set staff access on the Roles page, in a "Back office" section per role. Not built: today it is one tool call by the AI coder. Confirming this makes it the next small task.
- **R5.** The phone layout starts at 720 pixels wide and below.

| answer | what it means |
|---|---|
| **All 4 stay as built** (recommended) | Nothing changes for anyone. The "owed" marks come off these. |
| All but the ones I name | Say which in the note, and what you want instead. |
| Not now: leave them marked as owed | They stay built and reversible, and are asked again later. |

**Why that one:** R2 keeps staff from becoming a second admin by accident. R4 is the only one that asks for more work.

**What it holds up:** Taking "owed" off phase 140; R4 opens one task.

**Where it came from:** phase-140-a-back-office-for-staff/README.md §5

### 32. Sign in to your backend from Claude: three choices

`p141-built`

The backend can now sign a person in for Claude on the web or a phone, so Claude reaches the app as that person. The live test with real claude.ai is in "Only you can do these".

- **R1.** A person who has admin access to the backend does not get admin power through Claude: Claude acts as them as an ordinary user, under the app's rules.
- **R2.** Anyone who can sign in to the app may connect their own Claude, with exactly their own rights. A switch to turn that off is built only if a real app asks.
- **History.** The record of past workflow runs is the owner's: readable with the admin credential only, with no key scope for it until an app asks. This closed a real leak found while building.

| answer | what it means |
|---|---|
| **All 3 stay as built** (recommended) | Nothing changes for anyone. The "owed" marks come off these. |
| All but the ones I name | Say which in the note, and what you want instead. |
| Not now: leave them marked as owed | They stay built and reversible, and are asked again later. |

**Why that one:** R1 is the important one: the master key is never handed to a third party, even a trusted one.

**What it holds up:** Taking "owed" off phase 141. Saying "works with Claude on the web" waits for the live test, not for this.

**Where it came from:** phase-141-mcp-sign-in/README.md, "Rulings Richard owes"; NOTES.md, "After P141"

### 33. Runs that survive a restart: eight choices

`p142-built`

The interrupted-step question is its own box in section 3. You already ruled today where a run's checkpoint is kept.

- **DR2.** A wait may be up to 365 days (it was 24 hours), and "days" is a unit.
- **DR3.** A wait of a minute or more ends the run as "waiting" and frees its slot; a shorter wait holds the slot, as before.
- **DR4.** A run that resumes continues its own record, so the id a caller holds stays good. A decided proposal still starts a new record for now.
- **DR5.** A workflow's time limit counts running time, not time spent waiting.
- **DR6.** A checkpoint is saved after every step: about a third more writes per step. If Cloudflare's free plan feels it, saving only after steps with outside effects is a small change. Not measured against the free plan yet.
- **DR7.** A workflow edited while a run waits does not change that run: it finishes the version it started with.
- **DR8.** A test run that reaches a long wait suspends like any other, and can be cancelled.
- **DR9.** A long wait inside a reusable piece is still held in memory, with the old 24-hour limit, until pieces can suspend.

| answer | what it means |
|---|---|
| **All 8 stay as built** (recommended) | Nothing changes for anyone. The "owed" marks come off these. |
| All but the ones I name | Say which in the note, and what you want instead. |
| Not now: leave them marked as owed | They stay built and reversible, and are asked again later. |

**Why that one:** DR6 is the only one with a cost, and it has a cheap way back if the cost shows.

**What it holds up:** Taking "owed" off phase 142.

**Where it came from:** phase-142-runs-that-survive/README.md §6 (DR10 is ruled)

### 34. Where people get stuck: sixteen choices from its first two slices

`p137-built`

The light analytics in the backend. You took the first ten rulings as recommended on 9 December; these came up while building. The address-in-the-log question is its own box in section 3.

- **R11 and R19.** A call that carries no visit id counts as a visit of its own. Asked twice (before and after the browser script existed); the answer built is the same, so it is one line here.
- **R12.** Two published numbers can be subtracted to work out a hidden small one. Accepted and written down: it reveals a count, never a person or a reason, and the page is admin-only.
- **R13.** The nightly tidy-up runs at 03:20 server time.
- **R14.** Only an admin sees the page for now.
- **R15.** Not counted yet: sign-ups through a provider or an emailed link, and refusals that deliberately look like "not found".
- **R16.** Saved funnels are not in backups; one is quick to redraw.
- **R17.** The deployed backend's own door for Claude gets the "where do people get stuck" tool as a small follow-up.
- **R20.** The shared list of event names is published to npm at the end of the third slice, not before.
- **R21.** The browser script is 4 KB on the wire, not the "about 3 KB" the scope said; a minified copy is served.
- **R22.** An option lets the builder say which parts of an address are ids ("/u/:id"), because the automatic guess misses a name used as an id.
- **R23.** A funnel shows visits once at least 5 visits with an id reached its first step.
- **R24.** A script error's file and line are kept 30 days in the raw rows only.
- **R25.** Saving a funnel re-reads up to 30 days of rows: on a full free-plan Worker, about 12% of one day's allowance.
- **R26.** One address may send 300 batches a minute before it is slowed.
- **R27.** Switching the browser script on is one switch until the country profiles exist.
- **R29.** The backend owns the address "/analytics" on the app's own site, and the project check warns about an app page with that address.

| answer | what it means |
|---|---|
| **All 16 stay as built** (recommended) | Nothing changes for anyone. The "owed" marks come off these. |
| All but the ones I name | Say which in the note, and what you want instead. |
| Not now: leave them marked as owed | They stay built and reversible, and are asked again later. |

**Why that one:** Each is the cautious reading. R22 and R17 ask for small follow-up work; the rest are settled by confirming.

**What it holds up:** Taking "owed" off phase 137, and opening its third slice.

**Where it came from:** phase-137-where-people-get-stuck/README.md, "New rulings S1 raised" and "New rulings S2 raised"

### 35. The backend on its own: nine choices

`p138-built`

The client library, a workflow a signed-in person can call, and a project with no pages. The licence question is its own box in section 3.

- **R2.** The client speaks the same wire as the app's own nodes, so one set of rules covers both.
- **R3.** Guests exist (play first, keep progress later). The scope said to wait for a real case after the proof; it was built on the night of 11 December, and today's word-game stranger used it.
- **R4.** The library is its own MIT package named @nodegx/client.
- **R5.** There is no second command for a backend-only project: the AI coder asks "pages, or a backend for your own code?" and sets a flag.
- **D1.** A workflow is callable when it says so in the project's automations file.
- **D2.** "Run as the system" for a called workflow is set in the security file, beside who may call it.
- **D3.** A called workflow that fails answers with the failed step's words, as a refusal, not as a server error.
- **D4.** A backend-only project says so in its project file.
- **D5.** A deploy with no cloud function still clears the old ones, so a deleted function stops running.

| answer | what it means |
|---|---|
| **All 9 stay as built** (recommended) | Nothing changes for anyone. The "owed" marks come off these. |
| All but the ones I name | Say which in the note, and what you want instead. |
| Not now: leave them marked as owed | They stay built and reversible, and are asked again later. |

**Why that one:** All nine were exercised by today's five stranger builds without a complaint.

**What it holds up:** Taking "to confirm" off phase 138.

**Where it came from:** phase-138-the-backend-on-its-own/README.md §7 (R2 to R5, and "Decided in session 2, to confirm")

### 36. Defaults taken overnight in the backend: twelve choices

`night-backend`

Taken on the night of 11 December and in today's follow-ups, when nobody was awake to ask. Each has a one-line way back written in its report.

- **Owner.** A record that a "run as the system" workflow creates for a signed-in caller belongs to that caller, as you ruled for cloud functions on 25 October. Still open inside this: whether it also counts for a "creator" rule; today it does not.
- **Rejected.** When a proposal is rejected, the rejected route can still read the proposed values.
- **Several.** A workflow proposes several things as one row each, with a trigger per row. A loop that runs a small workflow per item was also built. Both stay.
- **Two fields.** A filter with two fields means both must hold. It used to be refused.
- **Guests follow sign-up.** Guests are allowed wherever sign-up is allowed; there is no separate switch.
- **Old guests.** Guest accounts are never cleaned up. A sweep of long-idle guests is a follow-up.
- **Keeping a guest.** A guest becomes a real account with an email and password only (no emailed link or provider yet), and no verification email is sent.
- **Paging.** A bad page size or offset when listing proposals is refused, where it used to be ignored.
- **Re-recorded.** Two reference recordings were made again after the filter change (the corpus hash file and the Noodl Desk example). Each was checked line by line.
- **Live updates.** A one-table key subscribed to live updates sees slightly fewer fields than the same key asking directly. Nothing uses this yet.
- **Online limits.** The tools that reach an online app cannot delete, cannot touch accounts, and answer one row and a count at a time.
- **Key page.** The back office's key page shows and removes a one-table key but cannot make one; that is done through the AI coder's tool. A picker on the page is a follow-up.

| answer | what it means |
|---|---|
| **All 12 stay as built** (recommended) | Nothing changes for anyone. The "owed" marks come off these. |
| All but the ones I name | Say which in the note, and what you want instead. |
| Not now: leave them marked as owed | They stay built and reversible, and are asked again later. |

**Why that one:** The two that change behaviour people could notice are "Two fields" (now the reading everyone expects) and "Owner" (your earlier ruling, extended).

**What it holds up:** These ship in @nodegx/backend 0.1.8 as they are.

**Where it came from:** overnight-2026-12-11 reports n5, n6, n10 and n4, "Needs Richard"; overnight README, decisions 4, 6, 7 and 8; w3-client-proposals-2026-12-12.md, decisions 3, 4 and 5

### 37. Defaults taken overnight in the AI coder's tools and the kit: nine choices

`night-tools`

As above, for the NodeGX tools, the preview and the skills.

- **Catch-all.** The catch-all tool (call_tool) refuses tools that deploy, restore, delete, revoke or rotate once they are listed by name, so the person's own approval applies to them.
- **Guest calls.** Pages got two new calls, Noodl.Users.signInAsGuest and keepGuest, so a skill does not have to teach a hand-built request. Today's stranger found and used both.
- **Preview address.** The preview gives each app its own port. An old bookmark to the shared port no longer opens the last app.
- **Reading a value.** A made-on-demand editor reads a value with a new read(node, port) call, not from a change to the trace every tool sees.
- **Four edits.** The four new edits mean the narrow thing: detach keeps the node drawn, clearing a position clears both numbers, removing a port removes its wires.
- **Row editor key.** The skill tells the AI coder to give an editor of rows a one-table key, not the admin credential.
- **Backend down.** If the project's own backend is not running, the tools still answer from the only backend that is. Refusing would be safer for writes and is one line.
- **Tool count.** Two tests compare the opening message word for word, including the number of backend tools, so every new tool turns them red; only the number was updated again. The other way is a placeholder for the number.
- **Wording.** The record tools say "objectId", the backend's word. The kit note gets its "--types" line in this cut, which carries the flag.

| answer | what it means |
|---|---|
| **All 9 stay as built** (recommended) | Nothing changes for anyone. The "owed" marks come off these. |
| All but the ones I name | Say which in the note, and what you want instead. |
| Not now: leave them marked as owed | They stay built and reversible, and are asked again later. |

**Why that one:** If you change one, "Backend down" is the candidate: answering from another project's backend is the riskier default.

**What it holds up:** These ship in @nodegx/mcp 0.2.16, @nodegx/preview 0.2.11 and create-nodegx 0.2.19 as they are.

**Where it came from:** overnight-2026-12-11 reports n2, n3, n4, n5, n7, n9 and n10, "Needs Richard"; overnight README, decisions 5 and 8

## 5. Smaller and older

None of these holds up built work. Each is a bug row tagged as needing your word, or a question a report left for you.

### 38. Every project file points at a web address for its format, and nothing answers there. Which fix?

`schema-url`

Each NodeGX project file starts with a line naming its format at opennoodl.dev/schemas/…. A code editor uses that address to check the file. Nothing is served there, and nodegx.io/schemas is empty too. Changing the address inside the files means changing about 7,000 files in the repo and every project people already have.

| answer | what it means |
|---|---|
| **Serve the nine format files at the address the files already name, if opennoodl.dev is yours to point** (recommended) | Every existing project starts checking correctly in a code editor, with no file changed. |
| Move the address to nodegx.io and migrate the files | One domain for everything. A format change for every project in existence. |
| Leave it: the address is only a name | Nothing to do. The README already explains how to point an editor at the packaged copies. |

**Why that one:** Serving nine small files is far cheaper than a migration. It depends on a fact only you know: whether you control opennoodl.dev.

**What it holds up:** Bug row NPMAUDIT-SCHEMAURL.

**Where it came from:** overnight-2026-12-11/n3-kit-packaging.md, "Needs Richard"; overnight README, decision 8

### 39. How much may the npm packages carry?

`package-size`

Two rows ask the same thing from two sides. An October audit found the packages large (the tools 43 MB unpacked, the node descriptions 42 MB) because they ship full source maps and the same bundle more than once. Separately, the node descriptions' browser file cannot load in a plain page without a bundler; fixing that by packing its one dependency in pushes it further over its own size limit.

| answer | what it means |
|---|---|
| **Trim the duplicates and source text in the next cut, and add a separate self-contained browser file** (recommended) | Installs get faster and smaller. A plain page can load the descriptions. The size limit on the main file stays honest. |
| Pack the dependency into the main browser file and raise its size limit | One file to load. The limit moves up. |
| Leave both for now | Nothing changes. Installs stay slow. |

**Why that one:** Neither is urgent, and both are packaging work that fits a quiet cut. Not for 0.2.19.

**What it holds up:** Bug rows NPMAUDIT-SIZE and P112-OWN008-NODESPECBARE.

**Where it came from:** bug row NPMAUDIT-SIZE (tagged needs-ruling); overnight n2 report, "Needs Richard" (two questions merged: both are about what a package carries)

### 40. Should the project check warn when the app's main colour is too pale to read on?

`contrast-check`

The AI coder is warned about contrast when it sets the colours through the two colour tools. A project whose colours were set another way (by hand, by Studio, by an older version) is never told.

| answer | what it means |
|---|---|
| **Yes: a contrast warning in the project check** (recommended) | Any project is told when its buttons are hard to read, however the colours got there. |
| No: the warning at the two tools is enough | Nothing to build. |

**Why that one:** A warning that only fires on one route to the mistake misses the projects that already have it.

**What it holds up:** The rest of bug row P112-OWN030-PRIMARYCONTRAST.

**Where it came from:** overnight-2026-12-11/n2-kit-mcp-bugs.md, "Needs Richard"; overnight README, decision 8

### 41. Should a node type that does not exist be an error everywhere?

`unknown-type`

From the October audit of the published packages: a project with a misspelt node type ("Countr") is refused when the AI coder writes it through the tools, shown as a warning in the preview, which draws the page anyway, and passed without comment by the published format checker.

| answer | what it means |
|---|---|
| **An error in the preview's check, which still draws the rest of the page; the published checker says it only checks shape** (recommended) | A person previewing a hand-edited project is told plainly that a node is not real. |
| Also publish the full checker so every tool agrees | One answer everywhere. A larger package and more to keep in step. |
| Leave it as a warning | Nothing changes. |

**Why that one:** Under backend-first most projects are written through the tools, which already refuse. The preview is the one place a person would meet it.

**What it holds up:** Bug row NPMAUDIT-UNKNOWNTYPEWARN, open since 23 October.

**Where it came from:** bug row NPMAUDIT-UNKNOWNTYPEWARN (tagged needs-ruling)

### 42. Studio cannot set an app's colours or fonts. Build that, or park it?

`studio-tokens`

From building a whole app through Studio on 30 October: Studio reads the project's colour and font settings but cannot change them and offers four fonts, while the AI coder's tools warn about every colour Studio writes by hand. On 4 December you wrote that Studio "might just be a party trick now".

| answer | what it means |
|---|---|
| **Park it with the rest of Studio's wish list** (recommended) | Colours and fonts are set through the AI coder, which already does it well. |
| Build a palette and fonts into Studio's Styles | A person can set the look by hand in Studio. A Studio feature while Studio is not the focus. |

**Why that one:** It follows from the backend-first ruling. The row should say "parked", not "needs a ruling".

**What it holds up:** Bug row P123-GH-NOTOKENS.

**Where it came from:** bug row P123-GH-NOTOKENS (tagged needs-ruling)

### 43. A local trial run refuses the development build "because anyone could read its source". Let it through?

`local-dev-viewer`

Trying an app on your own computer as a local Worker stops with a warning written for a public upload: the development build's source would be readable by anyone. Locally nobody else can open it. From a checkout of this repo every first local run meets this, and is passed with an extra flag.

| answer | what it means |
|---|---|
| **On a local run, say it as a note and carry on; keep the refusal for real deploys** (recommended) | A local trial works first time. The real protection is unchanged. |
| Keep refusing locally, as a rehearsal of the real refusal | The person learns about the refusal before a real deploy; every local run from a checkout needs the flag. |

**Why that one:** It mostly bites sessions working in this repo, and a warning that is wrong about its own reason teaches people to ignore it.

**What it holds up:** Bug row P137-STK-LOCALDEVVIEWER. Small.

**Where it came from:** bug row P137-STK-LOCALDEVVIEWER (tagged needs-ruling)

## Only you can do these

Not decisions. Each is an action nobody else can take.

- **Delete a Worker and a bucket on Cloudflare.** A test uploaded a Worker named cfsecrets-app and a storage bucket named cfsecrets-app-files to your account, seven times between 10 and 12 December. The test is fixed. Nobody holds the Worker's admin credential, so it can only be removed in Cloudflare's dashboard.
- **Type the one-time passwords for the publish.** npm asks for one per package: twelve, or eleven without canvas-look. One command in your own terminal, from the checkout that has the release commit, after the seven answers in section 1. The script publishes in dependency order, checks each package against the graded file and skips what is already live.
- **The live test with real claude.ai.** Phase 141's last step (its R3): put a throwaway backend on a public https address (a Worker on your Cloudflare account), make a test user, then in Claude: Settings, Connectors, Add custom connector, the backend's /mcp address. Sign in, allow, call a tool, on the web and on a phone. Everything short of this is graded; claude.ai's own client has not been tried.
- **BWF-009's sitting.** Phase 132's last task: you build three workflows by hand in the editor with no code and no JSON, an AI coder builds the same three, and both editors draw them. One session plus you.
- **After the landing, in the main folder.** One npm install (the main folder has no link for three new packages), one rebuild of the tools so Claude Desktop runs the new server, and git push origin cline-dev when you want it on GitHub. A session can run the first two on your word.
- **Only if you chose it above.** Legal advice on licence option B. Whether opennoodl.dev is yours to point. A go for Money Printer's own session to move its decisions onto the propose step.
- **Unchanged from the board.** The older sittings in the board's "Waits on Richard" table (the children's play tests, the inspector, your own-editor ask, the security report read) are not repeated here. Nothing on this sheet changes them.

## Dropped, and why

Each of these reads as owed somewhere on the branch and is not on the sheet.

- **Where a run's checkpoint is kept (phase 142 DR10; bug row LAND1212-RUNSWRITEAPPDB).** You ruled it on 12 December: "Beside executions.sqlite". Built and green.
- **The first ten "where people get stuck" rulings (R1 to R10).** You took all ten as recommended on 9 December.
- **"Where people get stuck" R18 (a switch for the server's own signals).** Built in the second slice: both switches are on the page and audited.
- **"Where people get stuck" R11.** Asked again as R19 once the browser script existed. One line in its batch.
- **May the tools reach a deployed backend at all (the "needs ruling" copy of GUILD-MCPLOCALONLY in the main folder).** An old untracked copy. On the branch the row is fixed; what is left of the question is the online-credential box.
- **An installed library module cannot be removed (COMMUNITY-NOUNINSTALL, tagged needs-ruling).** You ruled on 28 November: a line in the guide for now, a Remove button if it comes back. The tag is stale.
- **How a workflow proposes one change per item (OVN1211-PROPOSEBATCH, OVN1211-REVIEWUNROLLED).** Both answers were built overnight. They are one line of the overnight backend batch, to confirm, not an open question.
- **The phase 132 rulings (R1 to R8).** All answered between October and 3 November. Only the sitting is left, under "Only you can do these".
- **"What the template waits on" (review window, decision 4).** Not a decision: it closes itself when the client and this cut's backend are published.
- **The pre-publish package check that fails today.** Not a decision: it fails only because @nodegx/client is not on npm, and passes once it is.
- **Two Threadspace rows tagged needs-ruling (TS-S5-TURRETWALL, TS-S5-WRENBAY).** A game's ship geometry, not NodeGX. They belong to the game's own repo.
- **Open bugs from today's stranger round that need no word from you.** A public workflow's answer includes each row's internal owner ids (W3SC-ACLINWORKFLOWRESULT); a backend-only preview cannot be reached from a phone (W3SC-PREVIEWNOHOST); "save or update" takes one unique field, not a pair (W3SC-PAIRUPSERT); a refusal on a Worker names the database, not the fields (W3SC-WORKERUNIQUEWORDS). Ordinary fixes.
- **Two rows whose text mentions a ruling but are closed (P107-S88-OPTIONSCAST, P109-S5-STRINGFORMAT).** One is fixed, one is a duplicate.

## What was checked, and what was not

- Read on the branch tonight: `dev-docs/BOARD.md`; the READMEs of phases 137 to 142 and BOS-004; the three `w3-*` reviews and the landing prep; every report in `overnight-2026-12-11/`; every bug row tagged `needs-ruling`.
- Re-read in the code before recommending: what a one-table key may do (`security/model.ts`); that staff saves skip the app's rules (`server/admin-office.ts`, `persistence/AdapterFacade.ts`); that a rule can already freeze every field but one (`nodegx-backend-contract/src/storage.ts`), which contradicts the bug row that says it cannot; how the inbox page is opened to a role since the staff back office merged (`proposals/inboxPage.ts`, `admin/office/model.ts`); the guest limit (`server/oauth-routes.ts`).
- Measured tonight in the main folder, reading only: the same six files still stand in the way; the two Star Class test files still match the branch byte for byte; `cline-dev` has one commit the branch lacks, and a trial merge of the two committed trees has no conflict; the branch is 24 commits past the last full run of the suites.
- Not done: nothing was built, run or tested. The staff-rules recommendation is a reading of the code, not a measurement. Whether the R28 log change and the R29 project-check warning exist yet was not confirmed; both are listed as asked. The older rows in section 5 were taken from their bug rows as written.

## Richard's answers, 13 December 2026

Answered on the weekend sheet of 13 Dec (the artifact "NodeGX: what waits on you" replaced the earlier answer sheet,
which held no answers), and signed off in chat. His words are in `dev-docs/rulings/2026-12-13-weekend.answers.md`.
Seven were his own choices (#1, #6, #8, #9, #11, #27 and the worktree copy); the other 41 here and the five found
later were "Take all the recommendations". What each settled, and what was built or is left, is in
`dev-docs/rulings/RULINGS.md`. Every question on this page is ruled.
