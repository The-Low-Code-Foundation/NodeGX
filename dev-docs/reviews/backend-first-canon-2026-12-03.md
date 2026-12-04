# The canon, version 2: backend first, editors made on demand — for Richard's approval

**Date:** 2026-12-03. **Branch:** `claude/backend-first-canon-1338b6` (from `cline-dev`), not pushed.
**What you are asked:** approve, change or refuse the canon's new words (§2), rule on the licence (§4), and confirm D9
as the ruling's number (§4). Nothing outside this repo has been changed; §5 lists what will need to be.

**Where it comes from.** Your review of how NodeGX is used across your projects, and your words:

> "one of the biggest realisations is how little I'm ever going to use the full NodeGX editor or NodeGX Studio. That's
> not to say they're redundant, but they shouldn't be the main focus anymore. When you can create your own editors on
> the fly at a micro or macro level, the full editor suites feel silly. They're important for people who can't afford
> to use frontier LLMs yet, but this gap will close in the next 12 months as the technology evolves."

The evidence table and what it supersedes are in `dev-docs/DIRECTION.md` §0b, ruling D9 (proposed).

## 1. In one paragraph

Version 1 (approved 2026-10-27) said NodeGX is "about what happens around" the app your AI coder builds, led with
Studio, and put apps online on "a Linux server you rent, over SSH". Version 2 says NodeGX **is the backend and back
office**: built through gates the AI can't route around, seen and changed by a person, online free on Cloudflare. It
adds three sections (Where NodeGX fits, A person in the loop, Where we are going), puts **an editor made for you**
first among the ways to touch the app with Studio and the NodeGX editor kept as secondary, makes Cloudflare first and
SSH second, and adds two rules for the agent. Everything not true today is under "Where we are going" or "Waits on".

## 2. Every sentence changed, old → new

Sections and sentences not listed are unchanged: the "When you want more" paragraph, rules 1, 2, 4 and 5, "Which AI
coder" (one sentence added), the offer sentence in "The wiring underneath", the "Leaving with source" and
cheaper-model lines.

### The header

| old | new |
|---|---|
| **The canon.** Approved by Richard 2026-10-27 ("It's good") from `…/CANON-draft.md` (the audit's §9–§11 hold the reasons and his rulings). | **The canon, version 2.** Proposed 2026-12-03 from Richard's review of how NodeGX is used across his own projects (`dev-docs/DIRECTION.md` §0b, ruling D9), **awaiting his approval of the words**: this file lists every sentence changed from version 1 (approved 2026-10-27, "It's good", in git history). |

### What NodeGX is for

| old | new |
|---|---|
| Your AI coder can already build you a whole app. NodeGX is about what happens around that. | Your AI coder can already build you a whole app. NodeGX is the part of it that has to stay right: the backend and the back office. Your AI coder builds them through gates it can't route around, you can see and change them yourself, and they go online free on your own Cloudflare account. |
| **While it builds,** you are not left out and you are not buried in questions. The AI makes the small decisions and carries on. | **While it builds,** every change your AI coder makes goes through the NodeGX server, which checks it and refuses the ones that break the app's rules, with the reason. |
| The decisions that are yours, it shows you: … an Approve button. If you don't like … Hold. The AI stops … what you saw. The questions it asks are about your world … | unchanged |
| The project is a folder of files on your computer. NodeGX Studio is installed beside it: an open-source editor for pages, elements, workflows and data. | The project is a folder of files on your computer. |
| Change a heading, a font, a button colour or a translation yourself. It works without the AI. Nobody charges you for it or can take it away. | *(moved and widened, below)* |
| If Studio itself is more than you want, ask your AI coder for an editor that matches how you think about your app, with only the things you change in it. | Ask your AI coder for an editor that matches how you think about your app, with only the things you change in it: the prices, the orders to check, the replies waiting for your yes. You can still change it yourself on day 30. |
| — | NodeGX Studio, an open-source editor for pages, elements, workflows and data, and the NodeGX editor are there too. They work without the AI. Nobody charges you for them or can take them away. |

### Where NodeGX fits *(new section)*

Folds in the "Where NodeGX fits, and where it stops" draft of 2026-11-03, which was never approved or committed (it
sits uncommitted in the primary checkout's `docs/CANON.md`; this replaces it, and the primary checkout was not
touched). That draft framed plain code as where NodeGX *stops*; this frames it as the design.

> NodeGX holds the parts of an app that must be right, visible and changeable later: the records and the accounts, who
> can see what, the workflows that run on their own, the decisions a person approves, and the screens where someone
> checks and changes all of that. Every app has them in some form. They change often, and a mistake in one reaches the
> people who use your app.
>
> The rest can be plain code beside it. A game's 3D world, a site's own look, an engine that turns recordings into
> clips: code written once, for one app, that your AI coder writes better as plain code. That code talks to the NodeGX
> backend with a key that can do only what it needs, and NodeGX gives a person the window onto it. This is the design,
> not a limit. It is how NodeGX is used today: a metrics hub whose backend and dashboard are NodeGX while the small
> scripts that feed it are plain code; a learning platform whose whole back office is NodeGX; tools whose review
> windows are NodeGX over engines written in plain code.

The three examples name no project; they are the Money Printer hub, DBU, and Cairn / HiveClip / the quoting tool.

### A person in the loop *(new section: the tenet, extended to run time)*

> While it builds, you can stop the AI: Hold refuses its next change until you release it. When the app runs, the same
> rule holds for what it does on someone's behalf. A message it would send, money it would spend, a page it would
> publish, a record that belongs to someone else: the app proposes it, and a person approves, edits or rejects it
> first. The AI writes the proposal; a person says yes.

Said as a rule the agent follows (rule 7), not as a feature: the built-in step is under "Where we are going", and
"Waits on" says each app builds the approval by hand today.

### Which AI coder

| old | new |
|---|---|
| — | The gates are in the NodeGX server, not in a prompt, so they hold whichever AI coder you use. *(added as the last sentence)* |

### Three ways to touch your app → **Ways to touch your app**

| old | new |
|---|---|
| heading: Three ways to touch your app | heading: Ways to touch your app |
| Every one of them opens the same folder. You choose how deep to go. | Every one of them opens the same folder and the same backend. You choose how deep to go. |
| — | new first row: **An editor made for you** · a page or a window your AI coder builds for this app, over the same files and records · only what you check, change or approve · every day; the main way a person works with a NodeGX app |
| Studio row, "when": the day-to-day; changes you make yourself | the whole app in one place; changes you make yourself |
| — | Studio and the NodeGX editor stay. They matter most to people whose AI coder can't yet build them an editor of their own, and we expect that gap to close within about a year as the models improve. |
| Under all three: the files. Developers put them in git and open them in VS Code. If none of that means anything to you, ask your AI coder to build you an editor that suits your understanding of the app, so you are never shown a thing you can't understand. | Under all of them: the files. Developers put them in git and open them in VS Code. *(the editor sentence became the table's first row)* |

### The wiring underneath

| old | new |
|---|---|
| If you want to change what you see there, download the NodeGX editor. | If you want to change what you see there, ask your AI coder for an editor for that part, or download the NodeGX editor. |
| Or ask your AI coder, which will say: | Your AI coder will say: |

### Get the tools

Reordered: **Your own editor** first; a new line **The backend on Cloudflare**: the guide to putting it online:
the-low-code-foundation.github.io/NodeGX/docs/deploy/cloudflare; then Studio, then the NodeGX editor (lines unchanged).

### Putting it online

| old | new |
|---|---|
| From the chat, the AI ships the app and its database to a Linux server you rent, over SSH, and gives you the address. | Your AI coder puts the app and its backend on your own Cloudflare account and gives you the address. One Worker holds the pages, the records, the accounts, the files, the cloud functions and the schedules. A free Cloudflare account is enough; past the free plan's daily limit, Cloudflare refuses requests rather than charging you. Running it again after a change keeps the address and every record. |
| — | If you would rather rent a Linux server, the AI ships the app and its database there over SSH instead. |

The Cloudflare sentences are `@nodegx/backend`'s README, measured there. "From the chat" was dropped: today it is a
terminal command; Claude Desktop with no terminal is phase 135.

### What we can say today

Added (each checked against the repo on 2026-12-03):

- The backend, its dashboard and the app on your own Cloudflare account, with one command: **in use**
  (`@nodegx/backend` on npm). From Claude Desktop with no terminal: being built.
- Every change the AI makes checked by the server, and the ones that break the app's rules refused with the reason:
  **in use**.
- An editor made for one app (a dashboard, a review window, a settings page) by an AI coder: **in use** in our own
  projects; not yet tested with someone outside them.
- Plain code beside a NodeGX backend, calling it with a key scoped to one function: **in use** in our own projects.

Changed: "Shipping to your own server from the chat: **in use**." → "Shipping to your own server over SSH: **in use**."

### Where we are going *(new section: directions, not facts)*

> These are directions, not things NodeGX does today. Nothing outside this repo says them as true.

A backend-only start (`npm create nodegx` making only the backend and back office, with a small client library); a step
that waits for a person; one NodeGX part inside a plain page (measured once in phase 134, not a documented path);
templates from real projects through `contrib/`.

### For the agent

| old | new |
|---|---|
| 3. When the plan is done, hand over: say what they own, what they can change in Studio themselves, that an editor can be built for them if Studio is too much, and how to come back. | 3. When the plan is done, hand over: say what they own, offer an editor made for the things they will change, say that Studio and the NodeGX editor are there too, and say how to come back. |
| — | 6. Put what must be right, visible and changeable in NodeGX: records, accounts, permissions, workflows, approvals and the screens that show them. Write what is written once for one app (a game's world, an engine, a one-off script) as plain code beside it, calling the backend with a key that can do only what it needs. Never force that code into nodes, and never move a rule out of the backend into it. |
| — | 7. Anything the app sends, spends, publishes or changes on someone's behalf waits for a person: build it as a proposal the person approves, edits or rejects in the app's back office, and let the workflow act only after that. Never let it act first and report after. |

### Waits on

Removed: "a Linux server you rent, over SSH": stays SSH until lane 5 lands a provider from a key (DEP-003) — Cloudflare
is now first. "(Mistral resumes 1 November)" dropped from the cheaper-model line, since that date has passed.
Added: the whole of version 2 (your approval); Cloudflare from Claude Desktop (phase 135); "within about a year" (your
forecast, said as ours); "the main way a person works with a NodeGX app" (true of your projects, unmeasured outside
them; CCN-007 measures Studio); the run-time approval (by hand today).

## 3. What changed in this repo with it

- The quoting places, so `npm run canon:check` passes (22 quotes): the three READMEs (repo, `@nodegx/mcp`,
  `create-nodegx`), `docs-site/docs/three-ways.md` (now four ways; title "Ways to use NodeGX"), the pin
  (`models/canon.ts`, regenerated), the seeded `CLAUDE.md` / `AGENTS.md` lead, the `surfaces` doctrine lead and the
  hand-over note (they follow the new rule 3).
- "Three ways to touch your app" → "Ways to touch your app" in `pin-canon.mjs`, `canon-check.mjs`, `surfaces.ts` and
  `p128CanonPin.test.ts`. Tests run: 154/154 across the eleven noodl-mcp suites that read the canon or the briefing.
- `dev-docs/DIRECTION.md` §0b and D9 (proposed). `dev-docs/BOARD.md` was not changed: no lane changes priority until D9
  is ruled, and the primary checkout holds uncommitted BOARD edits.
- `contrib/` and `scripts/contrib/`: the contribution pipeline (`contrib/CONTRIBUTING.md`), wired into CI.

## 4. Open rulings

| # | the question | recommendation |
|---|---|---|
| R1 | **The canon's words.** Approve version 2 as written, change any sentence in §2, or refuse it. Watch most closely: the first paragraph (the identity in one breath), "the main way a person works with a NodeGX app" (true of you, unmeasured on anyone else), "we expect that gap to close within about a year" (your forecast in the canon's voice), and rules 6 and 7. | Approve, with the first paragraph read aloud once. |
| R2 | **The licence.** `@nodegx/backend` and `@nodegx/mcp` are GPL-3.0-only; `packages/nodegx-backend` (`@noodl/nodegx-backend`, the engine inside) is MIT; `create-nodegx` is GPL-3.0-only. A plain-code app that only calls the backend over HTTP is usually read as outside the GPL's reach; a client library plain-code apps *link* (direction 1) usually is not (this is a reading, not legal advice), and so would anything `contrib/` hands out (CONTRIBUTING §7 allows MIT, CC0, Apache, BSD, GPL-3). | Yours to rule; not decided here. If the client library is meant for anyone's app, it wants a permissive licence of its own. |
| R3 | **The ruling's number.** D9 is the next free number in `DIRECTION.md` §5. | D9. |
| R4 | **D9 itself** (DIRECTION §0b): is NodeGX the backend and back office, editors made on demand first, Studio and the full editor secondary? | Yes; it is what your projects already do. |

## 5. Follow-ups outside this repo (not edited)

Read with `node scripts/canon-check.mjs <file>` against version 2 on 2026-12-03 (read only): **33 quotes in 9 files
fail**, and each will need the new words once R1 is ruled.

| place | what fails |
|---|---|
| `nodegx-web/site/_page.html` (home) | 11 quotes of "Three ways to touch your app" (heading renamed; table gains a row) |
| `nodegx-web/site/start/_page.html` | 15 quotes of "Three ways to touch your app" |
| `nodegx-web/site/studio/_page.html` | "The wiring underneath" (the new "ask your AI coder for an editor for that part") |
| `nodegx-web/site/why/_page.html` | passes today; its pitch (Studio-first) should be re-read against D9 |
| `nodegx-learn/docs/what-is-nodegx.md` | "What NodeGX is for", two places |
| `nodegx-learn/docs/ways/three-ways.md` | "Three ways to touch your app" (and the page itself becomes "ways") |
| `nodegx-learn/docs/ways/studio.md` | "The wiring underneath" |
| `nodegx-studio/editor/studio.html` (Studio's Help tab) | "The wiring underneath" |
| `nodegx-studio/app/welcome.html` | "What NodeGX is for" |
| the npm READMEs as published (`@nodegx/mcp` 0.2.14, `create-nodegx` 0.2.17) | the old first paragraph, until the next release carries this branch's READMEs |
| nodegx.io's pitch and the emails | the canon names them as quoting places; none carries a checkable marker |

Also outside the canon, noticed on the way:

- `@nodegx/mcp`'s bootstrap instructions say "do not write a separate web server or hand-made HTML and JavaScript
  instead". Rule 6 makes plain code beside the backend a design; that line wants the same exception `create-nodegx`
  already makes for a game's world, once R1 is ruled.
- `_library/`: a card or prefab README pointing at `contrib/HARVEST-SKILL.md`, so a session in any of your projects
  finds the harvest path. `_library` is shared ground; it was not edited from here.
- The primary checkout's uncommitted "Where NodeGX fits, and where it stops" draft in `docs/CANON.md` is superseded by
  this version; whoever owns that checkout should drop it when this branch merges.

## 6. Rulings of 2026-12-04, and what was done

Richard answered the ruling sheet (`backend-first-rulings.html`, published as a private artifact; his answers are in its
database, owner-write only). His notes are quoted as he wrote them.

| ruling | his answer | done |
|---|---|---|
| D9, the identity | **yes, but**: "I'm not sure we've dug as deep into the richness of what's offered in NodeGX backend as the frontend… let's audit what we've got and work out what we can do to give the backend we offer the TLC it deserves" | D9 ruled in `DIRECTION.md` §0b and §5; the backend audit is the first build, in its own session |
| the opening | change: "too many composite objects in the sentence like 'gates it can't route around'. Concepts that deserve their own sentence. and a lot of people don't know wtf a backend even is" | rewritten: one idea a sentence; says what a backend is (the records, sign-in, the reminder email the night before) and that an AI coder often chooses one without showing it, before saying NodeGX is a backend you can see and change |
| "When it's finished" | change: "Probably don't need to talk about the editors anymore, just that you can create your own editor… a bit clearer visual imagery maybe (and I think examples will be key on the page)" | rewritten: the folder, then "Ask your AI coder to make you an editor for it: a page with only the things you change. If you run a café, that might be the menu, the prices and today's bookings." The Studio sentence is gone |
| "Where NodeGX fits" | change: "Principally ok, but run it through the Claude writing editor repo" | rewritten to `Claude-content-authoring`'s rules; its offline checks (`written`, `closer`, `contract`, `opener`, `accessible`) clean bar list-count false alarms |
| "A person in the loop" | change: "having NodeGX Studio inside the chat is cool but probably not the most important part… Claude works best with artifacts, and might make a custom editor for the user to tweak things or control backend concepts, but the NodeGX Studio thing might just be a party trick now" | the section is now run-time approval only; Hold and the part in the chat moved to the say-today list; "An editor in the chat" (an artifact that changes the backend) added to "Where we are going" as a direction, not yet built |
| "Ways to touch your app" | change: "we probably don't need to talk much anymore about the Studio and original editors" | four rows (your editor, Studio, the NodeGX editor, the files); the part in the chat and the one-year forecast gone |
| the rules | change: "tone down the 'Studio and editor are there too' stuff, probably will just confuse the LLM" | rule 3 now "say what they own, offer to make them an editor with only the things they will change, and say how to come back"; the handover note and the seeded CLAUDE.md/AGENTS.md paragraph follow. Rules 2 and 4 still name the part in the chat and Studio, because they are how the agent works when those are on screen |
| "Putting it online" | approve | unchanged |
| "Where we are going" | approve | unchanged, plus the editor-in-the-chat direction above |
| licence: client library and `@nodegx/backend` | MIT for both | **not yet done for `@nodegx/backend`, and it can't be a relabel.** Its deploy command bundles `dist/cloud-bundle.cjs`, the editor's cloud-function bundler, which pulls in `ProjectModel` and `applypatches` from the Noodl editor (GPL-3.0, in the fork's first commit) and `ProjectImporter` (written by an outside contributor). The Worker it deploys is clean: `packages/nodegx-backend` (MIT) and `noodl-runtime` (MIT) only. So the way to MIT is to split it: the Worker and a client library MIT, the deploy command GPL until its bundler stops reaching the editor model. Given to the backend session |
| licence: contributions | MIT or CC0 only | `scripts/contrib/check.mjs` `LICENCES = ['MIT', 'CC0-1.0']`; the self-test proves a GPL entry is refused; `CONTRIBUTING.md` says so |
| merge into `cline-dev` | yes | waits on the primary checkout, which holds uncommitted edits to `docs/CANON.md` (the superseded 3 November draft) and `BOARD.md` |
| outside pages | yes, one session per repo | sessions for nodegx-web, nodegx-learn and nodegx-studio; commits only, no push (a push to nodegx-web deploys) |
| the server's "no hand-made HTML" line | yes, loosen it | `BOOTSTRAP_INSTRUCTIONS`: the backend and back office are built with the server, never a separate web server or database; plain code is fine beside it for what is written once |
| what to build first | the backend-only start and the client library | after the audit, in the backend session |
| first harvest | the review window | its own session, from this branch |
| BOARD | yes, after the merge | waits on the merge |
| `_library` card | yes | `_library/prefabs/harvest-with-a-source-deny-list/` (outside this repo), linked from the OpenNoodl atlas card |
