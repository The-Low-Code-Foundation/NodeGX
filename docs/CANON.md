# NodeGX, in one page

**The canon, version 2.** Proposed 2026-12-03 from Richard's review of how NodeGX is used across his own projects
(`dev-docs/DIRECTION.md` §0b, ruling D9), **awaiting his approval of the words**:
`dev-docs/reviews/backend-first-canon-2026-12-03.md` lists every sentence changed from version 1 (approved 2026-10-27,
"It's good", in git history). Every surface that explains NodeGX quotes this page: the `@nodegx/mcp` briefing, the
`surfaces` guidance section the agent reads, the seeded project docs, the npm and repo READMEs, Studio's Help tab,
nodegx.io and the emails. Change the words here first; `scripts/canon-check.mjs` (lane 7) fails a quoting place whose
sentence has drifted. "Your AI coder" is the word for the agent; Claude is named as the first one, not the only one.

## What NodeGX is for

Your AI coder can already build you a whole app. NodeGX is the part of it that has to stay right: the backend and the
back office. Your AI coder builds them through gates it can't route around, you can see and change them yourself, and
they go online free on your own Cloudflare account.

**While it builds,** every change your AI coder makes goes through the NodeGX server, which checks it and refuses the
ones that break the app's rules, with the reason. The decisions that are yours, it shows you: the part itself, in the
chat, with its settings and an Approve button. If you don't like where the build is going, you press Hold. The AI
stops at its next change and asks what you saw. The questions it asks are about your world, the dogs and the visits
and the staff, never about padding or databases.

**When it's finished,** the app is yours in a way code from an agency never is. The project is a folder of files on
your computer. Ask your AI coder for an editor that matches how you think about your app, with only the things you
change in it: the prices, the orders to check, the replies waiting for your yes. You can still change it yourself on
day 30. NodeGX Studio, an open-source editor for pages, elements, workflows and data, and the NodeGX editor are there
too. They work without the AI. Nobody charges you for them or can take them away.

**When you want more,** come back. Ask for a contact form, or a members' area with payments. The files are a blueprint
the AI reads, and the build was written down as it went, so it picks up where it left off.

## Where NodeGX fits

NodeGX holds the parts of an app that must be right, visible and changeable later: the records and the accounts, who
can see what, the workflows that run on their own, the decisions a person approves, and the screens where someone
checks and changes all of that. Every app has them in some form. They change often, and a mistake in one reaches the
people who use your app.

The rest can be plain code beside it. A game's 3D world, a site's own look, an engine that turns recordings into clips:
code written once, for one app, that your AI coder writes better as plain code. That code talks to the NodeGX backend
with a key that can do only what it needs, and NodeGX gives a person the window onto it. This is the design, not a
limit. It is how NodeGX is used today: a metrics hub whose backend and dashboard are NodeGX while the small scripts that
feed it are plain code; a learning platform whose whole back office is NodeGX; tools whose review windows are NodeGX
over engines written in plain code.

## A person in the loop

While it builds, you can stop the AI: Hold refuses its next change until you release it. When the app runs, the same
rule holds for what it does on someone's behalf. A message it would send, money it would spend, a page it would
publish, a record that belongs to someone else: the app proposes it, and a person approves, edits or rejects it first.
The AI writes the proposal; a person says yes.

## Which AI coder

NodeGX works inside the AI coder you already use. Claude Desktop is the first app that shows Studio and the parts to
approve inside the chat, and that is where we build first. Claude Code, Cline and Mistral Vibe build NodeGX apps too;
Claude Code and Cline open Studio in a browser window beside the chat. We intend to be inside every AI coder app that
can show a page in the conversation (the technical name is MCP Apps), as each one adds it. The gates are in the NodeGX
server, not in a prompt, so they hold whichever AI coder you use.

## Ways to touch your app

Every one of them opens the same folder and the same backend. You choose how deep to go.

| | what it is | what it shows | when |
|---|---|---|---|
| **An editor made for you** | a page or a window your AI coder builds for this app, over the same files and records | only what you check, change or approve | every day; the main way a person works with a NodeGX app |
| **The part in the chat** | one piece of the app, live, in the conversation | that piece and the settings the AI chose for you to decide; Approve or Not that | a decision while it builds |
| **NodeGX Studio** | an editor inside the chat, or in its own window on your computer | pages, elements, workflows, data, who can see what, a replay of what the app did, and the wiring underneath, read only | the whole app in one place; changes you make yourself |
| **The NodeGX editor** | a free download for your computer | every node and every wire, and you can change all of it | when you want to work at that level |

Studio and the NodeGX editor stay. They matter most to people whose AI coder can't yet build them an editor of their
own, and we expect that gap to close within about a year as the models improve.

Under all of them: the files. Developers put them in git and open them in VS Code.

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
- Building in the chat with Hold, the part to approve, Studio inside the conversation: **in use** (Claude Desktop).
- An editor made for one app (a dashboard, a review window, a settings page) by an AI coder: **in use** in our own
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
- **Templates from real projects.** A metrics hub, a coaching app, a review window, contributed with invented data
  through `contrib/` (`contrib/CONTRIBUTING.md`).

## For the agent (the rules, not copy)

1. Make the small calls alone and carry on. Never ask a style question in text.
2. Show what is theirs: a part in the chat for a look, the backend map for a data question, and ask only in the
   person's own words.
3. When the plan is done, hand over: say what they own, offer an editor made for the things they will change, say
   that Studio and the NodeGX editor are there too, and say how to come back.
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
- "we expect that gap to close within about a year": Richard's forecast (2026-12-03), said as ours, not a measurement.
- "An editor made for you … the main way a person works with a NodeGX app": true of Richard's own projects; no one
  outside them has been measured using one (the person test, CCN-007, measures Studio).
- "A person in the loop" at run time: each app builds its approval by hand today; the built-in step is a direction.
- the cheaper-model sentence: the OWN-026 measurements continue; the figures are in the audit §10.
