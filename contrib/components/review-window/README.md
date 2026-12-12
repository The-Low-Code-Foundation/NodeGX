# Review window

A page where a person decides what a program proposes. The program, called the **engine** here, is plain code: a
script, a worker, an agent. It never acts on its own. It writes each thing it wants to do as a **proposal**, a record in
the `proposals` collection of a NodeGX backend. A person opens this page and confirms, keeps for later or rejects each
one. The engine reads the decisions and does only what was confirmed.

Use it for any engine that should ask first: replies drafted from a support inbox, refunds, stock orders, posts to
publish, facts extracted from a document.

The page has three columns:

- **Left:** the groups that hold something to decide, each with a count and the engines that proposed into it, then
  **Kept for later**.
- **Middle:** the proposals of the selected group, as cards with **Confirm**, **Later** and **Reject**. **Later** asks
  for an optional note on what would settle it.
- **Right:** what the selected proposal is based on: the proposal in full, then each piece of evidence the engine
  attached.

The keys: `j` / `k` (or the arrow keys) move, `c` confirms, `l` keeps for later, `r` rejects, `Esc` leaves the note.
After each decision the next proposal is selected.

## Use it

1. Open `project/` in NodeGX, or copy `components/Pages/Review` and `components/Rows/*` into your own app. The page
   needs nothing else.
2. Bind a local backend, in the editor or by asking your AI coder to call `provision_backend`. It creates the
   `proposals` collection from `nodegx.project.json`, with its columns and the rule that `status` is one of the four
   words below.
3. Load the invented seed, `seed/proposals.json`: nine proposals from a made-up bicycle repair shop, from three
   engines (`reply-drafter`, `refund-checker`, `stock-watcher`), in every status. Ask your AI coder to call
   `import_backend_collection` with `collection: "proposals"`, `format: "json"` and the file's text. (The back
   office's Import takes CSV only, and the seed's evidence is a list.)
4. Run the app. The page opens on the first group. Confirm, keep for later or reject a few.
5. Try the engine side. Make an API key (see "The key" below), then:
   ```bash
   NODEGX_URL=http://127.0.0.1:<port> NODEGX_KEY=<key> node engine/engine.mjs propose
   NODEGX_URL=http://127.0.0.1:<port> NODEGX_KEY=<key> node engine/engine.mjs decided
   ```
   The first adds a proposal, which shows on the open page within 10 seconds. The second lists what a person confirmed
   or rejected, oldest first. `<port>` is in `nodegx.project.json`, `metadata.cloudservices.endpoint`, once a backend
   is bound.

## The contract an engine writes to

This is the record-and-status pattern. A proposal is one record, and a decision is a change of its `status` by a
person. The engine creates proposals and reads them. It never changes one.

**The collection:** `proposals`.

| field | type | who writes it | what it is |
|---|---|---|---|
| `title` | String | engine | what it proposes, in one sentence; the card's main line |
| `kind` | String | engine | a short word for the card's chip: `Reply`, `Refund`, `Order`… |
| `group` | String | engine | what the proposal belongs to (a ticket, a batch, a document); a row in the left column |
| `detail` | String | engine, optional | the proposal in full (the draft reply itself), shown first on the right |
| `evidence` | Array | engine, optional | what it is based on, `[{ "label", "at", "text" }]`, shown on the right in order |
| `proposedBy` | String | engine | the engine's name, shown on the card and in the left column |
| `ref` | String | engine | the engine's own id for the thing, so it can find its proposal again. Keep it unique by looking for it before you propose (the example does); the backend does not hold it unique today |
| `status` | String | engine creates, person moves | `proposed`, `later`, `confirmed` or `rejected`; the backend refuses any other word |
| `note` | String | person | with `later`: what would settle it |
| `decidedBy` | String | person (the page) | the signed-in user's username or id when the status last moved |
| `decidedAt` | Date | person (the page) | when the status last moved |

**The statuses, and who moves them:**

| from | to | by |
|---|---|---|
| (new) | `proposed` | the engine, on create |
| `proposed` | `confirmed`, `later`, `rejected` | a person with the role `reviewer` |
| `later` | `confirmed`, `rejected`, back to `proposed` | a person with the role `reviewer` |
| `confirmed`, `rejected` | nothing: final | |

The engine acts on `confirmed` only, once per `ref`. It keeps its own record of what it already did (a file, a table of
its own), because it may not write to a proposal.

**The rules,** in `nodegx.security.json`: `reviewer` and `engine` may read proposals; only `engine` may create them;
only `reviewer` may update them; nobody may delete one. The status moves above are written as `onlyWhile.update.moves`.
The fields the engine wrote are frozen, so a person decides on a proposal and never rewrites it. A different proposal
is a new record.

**The key:** the engine reaches the backend over its HTTP API with an API key. Give it the scope `classes:*`, bound
("acts as") to an account that holds the role `engine` and nothing else. The scope opens records; the binding limits
the key to what that account may do, which is to create and read proposals. Make it in the back office: Keys → New
key, tick Read records and Write records, and choose the user it acts as. The secret is shown once. Keep it in the
engine's own secrets, never in the project. The example engine sends it as the `x-nodegx-api-key` header.

### Before it leaves your machine

The project ships with `"devOpen": true`, so it runs on its own on your machine without a sign-in. While dev-open,
none of the rules above is enforced. To put it in front of people:

1. Turn enforcement on (the back office's Permissions page, or `"devOpen": false`).
2. Create the roles `reviewer` and `engine`. Give `reviewer` to the people who decide, and `engine` to one account
   made for the engine.
3. Put the page behind your app's sign-in (the Library's sign-in pages do this). A reviewer must be signed in, or the
   page reads nothing.
4. Bind the engine's key to the engine's account, as above. An unbound key is not held by the rules.

### What the backend does not hold

- **The first status.** The backend has no rule on a record's values when it is created, so an engine that may create
  could write a proposal that is already `confirmed`. Your engine writes `proposed`. If the backend must hold that, put
  the create behind a cloud function the key may call (`functions:propose`) that sets the status itself.
- **`ref` unique.** See the table above.

## Where this is going

NodeGX's direction (the canon's "Where we are going") is a workflow step that waits for a person: the workflow
proposes, waits until someone approves, edits or rejects, and then acts. This component was written before that step
existed, so it builds the approval by hand from a record and its status. The step now exists (`propose`), and
[`templates/review-window-on-propose`](../../templates/review-window-on-propose/README.md) is the review window built
on it: the engine's half is a workflow, a person may change a value before approving, and the steps after the decision
run at once. Use this component where the backend has no `propose` step, or where the proposals must be ordinary
records.

## How it was checked

On 2026-12-04, on a copy of `project/` with a fresh local backend and the seed imported:

- the page drew the three columns from the seed;
- Confirm, Later with a note, and the `r` key each saved the move, and the page redrew;
- a proposal written while the page was open appeared within 10 seconds;
- `engine/engine.mjs propose` (twice: the second finds the `ref` and stops) and `decided` worked against it;
- a status outside the four words was refused.

It was not checked with enforcement on, signed-in reviewers or a bound key. Those rules (`onlyWhile` moves and frozen
fields) are the backend's own. They pass its validator but were not driven here, which is why the entry is marked
`prototype`.

## Licence

MIT. The contributor attests they may give it under that licence.

## Provenance

Origin: `brain`, its `ui` folder: the window of a desk app (Cairn) where a person confirms what was proposed from
recorded meetings. Harvested 2026-12-04 with `scripts/contrib/harvest.mjs`. The origin project is the live version;
this is a snapshot, reworked to stand alone.

Kept from the origin: the review page's three-column layout, its cards (Confirm, Later with a note, Reject), the group
rows, the evidence rows, the keys, the selection moving to the next proposal after a decision, and the design tokens and
control styles.

Changed: the origin read and wrote through its own local server. This version reads and writes a NodeGX collection
with `Noodl.Records`, and the decision logic lives on the page (`window.reviewDecide`). The components are renamed for
a stranger: `ItemCard` → `ProposalCard`, `SourceRow` → `GroupRow`, `LineRow` → `EvidenceRow`.

## What was stripped

- Gitignored files in the origin project: never copied (22 files).
- The origin project's agent notes, `CLAUDE.md` and `AGENTS.md` (2 files).
- `docs/`: the origin project's brief, decisions and memory (4 files).
- NodeGX's own starter assets: the editor adds them back (62 files).
- Every component but the review page and its three row types (48 files): the item, search, people, settings and
  record pages, the navigation bar and the option sets.
- The origin's own server: the App function that found its address and token, polled it every 3 seconds and played
  audio, and `scripts/cairn/rows.js`.
- Everything about meetings: transcript lines and their player, speakers, people to confirm, the context picker,
  "see all of this meeting", the similar validated items.
- Reactions from a sibling app, and the per-item editing and reopening that lived on the item page.
- One placeholder that named a real person, replaced by a generic example.

Invented for this entry, all made up: the bicycle shop, its tickets, parts and prices, the three engines, the
customers Ines Varga, Tomasz Ellery and Priya Halloran, and the reviewer Noor Castell (`seed/proposals.json`); the
example engine (`engine/engine.mjs`); the `proposals` collection and `nodegx.security.json`.
