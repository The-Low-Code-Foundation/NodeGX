# Review window

A small app that asks a person before it acts. A program (a script, an agent, a nightly job) proposes to send a
message, spend money or publish a notice. Nothing happens. A person opens the review window, reads what is proposed and
why, changes the text or the amount if it is wrong, and approves or rejects. Only then does the backend act, with what
the person approved.

It is two things:

- **A NodeGX backend with no pages** (`project/`): four tables, the rules, and one workflow, `propose-action`, whose
  `propose` step waits for a person.
- **The window** (`project/window/`): one page in plain HTML, CSS and JavaScript, on `@nodegx/client`. It works on a
  phone.

Use it as the start of any app where a program should ask first: replies drafted from an inbox, refunds, stock orders,
posts to publish.

## What the person sees

- **Waiting:** what is waiting for them, the one that has waited longest first. Each has what it is (a message, a
  purchase, a notice), the sentence that says what is proposed, what it is about and when it was proposed.
- **One proposal:** why, the evidence the program gave, what will happen on approval, and the values. The ones they
  may change (the text, the amount) are fields. A changed field is marked, and **Put it back** undoes it. The button
  reads **Approve**, or **Approve with your changes** once something is changed. **Reject** does nothing but record it.
  A note is optional and is kept with the decision.
- After a decision the window says what was done ("Approved. The message is in the outbox.") and opens the next one.
- **Decided:** what was approved or rejected, by whom and when, with the note. Where the person changed a value, the
  proposed one is shown struck through above it.
- A refusal is shown in the backend's own words: someone else decided it first, or you may not decide this one.

On a phone the list and the proposal are two screens, with the two buttons fixed at the bottom.

## Use it

You need Node 20 or later, a NodeGX backend that has the `propose` step, and `@nodegx/client`.

1. **Copy `project/` to a folder of your own** and open it with your AI coder. Ask it to make a local backend for the
   project (`provision_backend`). The backend takes its rules from `nodegx.security.json` and the workflow from
   `nodegx.automations.json`.
2. **Finish the backend:**
   ```bash
   NODEGX_ADMIN_TOKEN=<the backend's admin credential> node tools/setup.mjs --url http://127.0.0.1:<port> --seed
   ```
   It makes the tables, the role `agent`, a reviewer account in the built-in role `approver`, an account and a key for
   the program, and, with `--seed`, raises the five invented proposals in `seed/proposals.json` through the workflow.
   The reviewer's sign-in and the key are written to `.local/` on your computer and never printed. The admin
   credential is in the backend's own folder (your AI coder knows where). Do not put it in a file of the project.
3. **Get the client.** `npm install @nodegx/client` in the project folder, or set `NODEGX_CLIENT` to the path of its
   `dist/index.js`.
4. **Open the window:**
   ```bash
   node tools/serve.mjs
   ```
   Open the address it prints and sign in as `reviewer`, with the password `setup.mjs` kept in `.local/people.json`.
5. **Propose something, as the program would:**
   ```bash
   node tools/propose.mjs
   node tools/propose.mjs --decided
   ```
   The first adds a proposal. It shows in the open window within 15 seconds. The second lists what people decided.

To host the window, upload `window/` to any static host with two more files in it: `config.json`, holding
`{ "url": "<your backend's address>" }`, and `nodegx-client.js`, a copy of the client's `dist/index.js`.

## How it works

**The workflow** (`nodegx.automations.json`, `propose-action`), which the program calls at `POST /functions/propose-action`:

1. `check` refuses a proposal with no kind, title, subject, reason, evidence or text, in a sentence.
2. `ask` is the `propose` step. It writes the proposal and **ends the run**. The program is answered 202, with the
   proposal's id. `deciders` is `approver`. `editable` is `text` and `amount`: a person may change those, and not who
   the message goes to or what it is about.
3. On **approved**: a row in `DecisionLog`, then by kind a row in `Outbox`, `Purchase` or `Notice`, with the values
   the person approved.
4. On **rejected**: a row in `DecisionLog`, and nothing else.

The approved steps only record what was approved. Put your real step after them or in their place: `send-email`
after `queue-message`, an `http-request` to your supplier after `record-purchase`.

**The body a program sends:** `kind` (`send`, `spend` or `publish`), `title` (what it proposes, one sentence),
`subject` (what it is about), `text` (the message, the notice, or what is bought), `why`, `evidence`, and for a
message `to`, for a purchase `amount`.

**The rules** (`nodegx.security.json`). Enforcement is on.

| who | may |
|---|---|
| the program (role `agent`, through its key) | call `propose-action`, and read `DecisionLog` to learn what was decided |
| a reviewer (role `approver`) | see and decide proposals, and read the four tables |
| nobody | write to a table. The workflow runs as the app (`runAs: "system"`), and only after a decision |

So the program cannot do the thing itself, and cannot approve its own proposal. Deciding is the backend's
(`GET /proposals`, `POST /proposals/:id/decide`): the window holds no rule.

**The window** is four files. `window.js` draws and decides. `proposals.js` is the only place that knows the
proposals routes: `@nodegx/client` has no call for them yet, so it uses the client's `request`. When the client gains
proposals calls, change that one file.

To fit it to your app, change three things together: the values in the workflow's `propose` step, the tables its
approved route writes, and the `KINDS` and `LABELS` at the top of `window.js` (the words a person reads). A kind the
window does not know still shows, with its values listed by name.

## What it does not do

- **It tells nobody.** A new proposal shows when the window is open. There is no email or push.
- **A proposal waits for ever.** There is no "decide by".
- **Another reviewer's decision shows as "another approver".** A proposal names who decided by id, and a reviewer may
  not read the accounts.
- **The dashboard has the same inbox.** A person in `approver` can also decide in the backend's own *Waiting for you*
  (`/_admin`). This window is for when they should see nothing else.

## How it was checked

On 2026-12-12, on a copy of `project/` and a backend built from the NodeGX branch that has the `propose` step
(unreleased), started with `--project-dir` on an empty data folder, enforcement on:

- `tools/setup.mjs --seed` made the tables, the role, the accounts and the key, and raised the five proposals;
- in a browser at 1280 px: a message's text was changed and approved, and the `Outbox` row holds the changed text;
  a purchase was rejected with a note, and no `Purchase` row was written; `DecisionLog` holds both, with the notes;
- the backend was stopped and started again with three proposals waiting, and at 390 px a notice was approved: the
  `Notice` row was written;
- a signed-in person outside `approver` saw an empty list and was refused a decision (403); the program's key was
  refused a decision and a write to `Outbox` (403) and could read `DecisionLog`; nobody signed in was refused (401);
  a second decision on a decided proposal was refused (409).

It was not run on Cloudflare, not deployed, and not used in a real app, which is why it is marked `prototype`.
`provision_backend` was not driven: the backend was started from the project folder by hand.

## Licence

MIT. The contributor attests they may give it under that licence.

## Provenance

Origin: `the-money-printer`, its `hub` folder: a metrics dashboard whose owner approves or rejects what a daily
review proposes, on a card with the proposal, the reason, the evidence, a note, and Approve and Reject. Harvested
2026-12-12 with `scripts/contrib/harvest.mjs`. The origin project is the live version.

This is not a copy of it. The origin built its approval by hand, before the `propose` step existed: a `decisions`
collection, a status field, rules for who may move the status, a cloud function to write a proposal, and a card on
two pages. This entry keeps what that card taught and rebuilds it on the step:

- kept, as a design: what a person needs in front of them to decide (what, about what, when, why, the evidence, a
  note), "Nothing is waiting for you." when the pile is empty, a refusal shown in the backend's words, and a second
  list of everything decided;
- added, because the step allows it: changing a value before approving, and the steps after the decision running at
  once, in the same workflow;
- changed: a NodeGX page became plain code on `@nodegx/client`, so the template is a backend with no pages.

`contrib/components/review-window` is the earlier pattern (a record and its status, from another project). Use this
one where the backend has the `propose` step.

## What was stripped

- Gitignored files in the origin project: never copied (43 files, the owner's local credential and the agent and
  ingest keys among them).
- The origin project's agent notes, `CLAUDE.md` and `AGENTS.md` (2 files), and `docs/` (5 files).
- NodeGX's own starter assets (62 files).
- `seed/`: the real records (1 file).
- Every other file of the origin app (108 files): its six pages, sixteen components, four cloud functions, tests and
  tools. None is in this entry.
- The hand-built approval itself: the `decisions` collection, its status moves and frozen fields, and the function
  that wrote a proposal.
- Everything about what the origin measures and decides: its ventures, visits, costs, reviews, lessons and
  experiments, and its kinds of decision.
- The origin's README, with its live address.

Invented for this entry, all made up: the second-hand bookshop, its orders, stock and prices, the five proposals in
`seed/proposals.json`, the customers Ines Varga and Tomasz Ellery, and the accounts `reviewer` and `drafter`.
