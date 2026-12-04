# NodeGX, in one page

**The canon, version 2.** Proposed 2026-12-03 from Richard's review of how NodeGX is used across his own projects
(`dev-docs/DIRECTION.md` §0b, ruling D9). Richard ruled on 2026-12-04: the identity, "Putting it online" and "Where we
are going" approved; the opening, "When it's finished", "Where NodeGX fits", "A person in the loop", "Ways to touch your
app" and the rules rewritten to his notes, **awaiting his read**. `dev-docs/reviews/backend-first-canon-2026-12-03.md`
lists every sentence changed from version 1 (approved 2026-10-27, "It's good", in git history). Every surface that
explains NodeGX quotes this page: the `@nodegx/mcp` briefing, the `surfaces` guidance section the agent reads, the
seeded project docs, the npm and repo READMEs, Studio's Help tab, nodegx.io and the emails. Change the words here first;
`scripts/canon-check.mjs` (lane 7) fails a quoting place whose sentence has drifted. "Your AI coder" is the word for the
agent; Claude is named as the first one, not the only one.

## What NodeGX is for

Your AI coder can already build you a whole app. Every app has a backend behind it. That's the part that keeps the
records, signs people in and sends the reminder email the night before. Your AI coder often chooses one for you without
showing it to you.

NodeGX is a backend you can see and change. It comes with a back office. That's where you check orders, answer requests
and change prices. It goes online free, on your own Cloudflare account.

**While it builds,** your AI coder makes every change through the NodeGX server. The server checks each change against
your app's rules. If a change breaks one, the server refuses it and says why. When a choice is yours, the AI asks you
about your business, such as your prices or your opening hours.

**When it's finished,** the app is yours. It's a folder of files on your computer. Nobody can charge you for it or take
it away. Ask your AI coder to make you an editor for it: a page with only the things you change. If you run a café, that
might be the menu, the prices and today's bookings. You can still change it yourself on day 30, without the AI.

**When you want more,** come back. Ask for a contact form, or a members' area with payments. The files are a plan the
AI can read. NodeGX wrote the build down as it went, so the AI picks up where it left off.

## Where NodeGX fits

NodeGX holds the parts of an app that have to stay right. They include the records, the accounts and the rules on who
can see what. They include the jobs that run on their own and the decisions a person approves. NodeGX also holds the
back office, where someone checks all of that. Someone will want to see and change these parts long after the build.

By design, the rest of an app can be plain code beside NodeGX. A game's 3D world is one example. A website's own look is
another. Your AI coder writes that kind of code better without NodeGX. The plain code talks to the NodeGX backend with a
key that can do only what it needs.

We use NodeGX this way in our own projects. A website statistics hub keeps its records and its dashboard in NodeGX.
Small scripts on each website send it the numbers. A learning platform runs its whole back office in NodeGX. Some tools
keep only their review page in NodeGX. That's the page where a person approves what the tool proposes.

## A person in the loop

An app built with NodeGX asks a person before it acts on someone's behalf. Before it sends a message, spends money or
publishes a page, it writes a proposal. The app acts only after a person approves, edits or rejects the proposal in the
back office.

## Which AI coder

NodeGX works inside the AI coder you already use, such as Claude, Cline or Mistral Vibe. The checks are in the NodeGX
server, not in a prompt, so they hold in each of them. Claude Desktop can show NodeGX Studio inside the chat. Claude Code
and Cline open Studio in a browser window beside the chat.

## Ways to touch your app

Every way opens the same folder and the same backend.

| | what it is | when |
|---|---|---|
| **An editor made for you** | a page your AI coder builds for this app, with only what you check, change or approve | every day |
| **NodeGX Studio** | an open-source editor for pages, elements, workflows and data | the whole app in one place, and changes you make yourself |
| **The NodeGX editor** | a free download that shows every node and every wire | when you want to change all of it |
| **The files** | the project, as a folder | developers put it in git and open it in VS Code |

## The wiring underneath

Some of what the AI builds is a part Studio does not edit: a script, a logic node with its own states, a function's
insides. Studio does not hide them. It shows you the value such a part produces and names the part, and from there
you can look at the wiring underneath: the page as it really is, every node and wire, read only. If you want to
change what you see there, ask your AI coder for an editor for that part, or download the NodeGX editor. It is the
unrestricted version, and it has a learning curve: the lessons inside it take you through the canvas step by step.
Your AI coder will say:
*"I could make you an editor to tweak that now if you want, or you download the NodeGX editor to get full access and
connect me as an MCP so I can guide you. It's easy and I'll walk you through every step."*

## Get the tools

- **Your own editor**: how to ask your AI coder for an editor built for you or your team: nodegx.io/your-own-editor
- **The backend on Cloudflare**: the guide to putting it online: the-low-code-foundation.github.io/NodeGX/docs/deploy/cloudflare
- **NodeGX Studio for your computer** (macOS, Windows, Linux): nodegx.io/start
- **The NodeGX editor**: nodegx.io/start#download

## Putting it online

Your AI coder puts the app and its backend on your own Cloudflare account and gives you the address. One Worker holds
the pages, the records, the accounts, the files, the cloud functions and the schedules. A free Cloudflare account is
enough; past the free plan's daily limit, Cloudflare refuses requests rather than charging you. Running it again after
a change keeps the address and every record.

If you would rather rent a Linux server, the AI ships the app and its database there over SSH instead.

## What we can say today, and what we are still measuring

- The backend, its dashboard and the app on your own Cloudflare account, with one command: **in use**
  (`@nodegx/backend` on npm). From Claude Desktop with no terminal: being built.
- Every change the AI makes checked by the server, and the ones that break the app's rules refused with the reason:
  **in use**.
- One part of the app shown in the chat to approve, Hold to stop the AI, Studio inside the conversation: **in use**
  (Claude Desktop).
- An editor made for one app (a dashboard, a review page, a settings page) by an AI coder: **in use** in our own
  projects; not yet tested with someone outside them.
- Plain code beside a NodeGX backend, calling it with a key scoped to one function: **in use** in our own projects.
- Studio on your computer without the AI: **in use** (the desktop app; the one-file install is being finished).
- Shipping to your own server over SSH: **in use**.
- Leaving with source: React and Swift, the same set of cases on each, on the apps we have tried.
- Cheaper models: DeepSeek and Mistral produced the same apps as on plain code in our tests, a little slower and at a
  higher usage cost. That cost is the investment in making the app editable and visible from the foundation. The
  measurements continue.

## Where we are going

These are directions, not things NodeGX does today. Nothing outside this repo says them as true.

- **A backend-only start.** `npm create nodegx` making only the backend and its back office, with a small client
  library, so a plain-code app, game or site gets sign-in, records, saves and leaderboards from NodeGX. Today a
  plain-code app reaches the backend through its HTTP API.
- **A step that waits for a person.** A workflow that proposes, then waits until someone approves, edits or rejects,
  before it acts. Today the backend's workflows can wait for a time, not for a person; each app builds the approval by
  hand from a record and its status.
- **One NodeGX part inside a plain page.** Exported on its own and placed in a page that is not NodeGX. Measured once
  (a settings menu inside a three.js game, phase 134); not yet a path we document.
- **An editor in the chat.** Your AI coder makes the editor as a page in the conversation, such as a Claude artifact,
  and what you change there reaches the backend. Not yet built or measured.
- **Templates from real projects.** A metrics hub, a coaching app, a review window, contributed with invented data
  through `contrib/` (`contrib/CONTRIBUTING.md`).

## For the agent (the rules, not copy)

1. Make the small calls alone and carry on. Never ask a style question in text.
2. Show what is theirs: a part in the chat for a look, the backend map for a data question, and ask only in the
   person's own words.
3. When the plan is done, hand over: say what they own, offer to make them an editor with only the things they will
   change, and say how to come back.
4. A part Studio does not edit is said so, with the sentence above, and the person is told they can look at the
   wiring underneath from Studio. Never refuse to build it.
5. A fixed list (a language, a status) is a `Static Data` node holding a JSON array, in its own logic component under
   `Option sets/<Name>` with `Component Outputs` items and count, so Studio lists it as an option set and the NodeGX
   editor shows it as the node it is. Never typed strings in several places.
6. Put what must be right, visible and changeable in NodeGX: records, accounts, permissions, workflows, approvals and
   the screens that show them. Write what is written once for one app (a game's world, an engine, a one-off script)
   as plain code beside it, calling the backend with a key that can do only what it needs. Never force that code into
   nodes, and never move a rule out of the backend into it.
7. Anything the app sends, spends, publishes or changes on someone's behalf waits for a person: build it as a proposal
   the person approves, edits or rejects in the app's back office, and let the workflow act only after that. Never
   let it act first and report after.

## Waits on

Lines above are said as true today. These wait on something before they are quoted outside this repo:

- The whole of version 2: Richard's approval of the words (`dev-docs/reviews/backend-first-canon-2026-12-03.md`).
- "NodeGX Studio for your computer" and the one-file install: the download page and the release cut (audit §8, B9 and B13).
- "Claude Code and Cline open Studio in a browser window beside the chat": true only with the `.mcpb` or Studio's
  app on the machine, until `@nodegx/studio` is on npm and the server finds it (P128-S3-NOSTUDIOFORTHEEDITOR).
- "Your AI coder puts the app and its backend on your own Cloudflare account": today through a terminal command;
  from Claude Desktop with no terminal, phase 135.
- "An editor made for you … every day": true of Richard's own projects; no one outside them has been measured using
  one (the person test, CCN-007, measures Studio).
- "If you run a café, that might be the menu, the prices and today's bookings": an illustration, not a project we have
  built.
- "A person in the loop" at run time: each app builds its approval by hand today; the built-in step is a direction.
- the cheaper-model sentence: the OWN-026 measurements continue; the figures are in the audit §10.
