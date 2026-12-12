# The review window, the first `contrib/` template (2026-12-12)

D9's third step (`dev-docs/DIRECTION.md` §0b, ruled 2026-12-04): "the review window as the first `contrib/` harvest".
Done on branch `w3-review-window` (worktree `OpenNoodl-worktrees/w3-review-window`, cut from `backend-first` at
`6acf1e0d8`). Not merged, not pushed, nothing published or deployed.

**In one paragraph.** The entry is `contrib/templates/review-window-on-propose`: a NodeGX backend with no pages whose
one workflow waits for a person at a `propose` step, and a small window in plain code on `@nodegx/client` where that
person approves, changes or rejects. It came from the Money Printer hub's decision card, and none of the hub's files
is in it. It went through the pipeline the way a stranger's would: staged outside every repo, scanned with 367 deny
terms built from the origin, landed clean, MIT. `contrib:check` and its self-test exit 0. It was run on a local
backend: one proposal changed and approved, one rejected, one approved at phone width after a restart, and the
steps after each decision did what they should. The pipeline had six gaps, all fixed in `scripts/contrib/` except
one that is part fixed. `propose` had four small ones, filed. Richard owes five decisions (§6).

| commit | what |
|---|---|
| `f7cfb67d0` | `scripts/contrib/`: the six pipeline fixes, each proved by `contrib:check --self-test` |
| `12af4585d` | the entry, and `contrib/`'s README, CONTRIBUTING and HARVEST-SKILL |
| (this one) | this report, its four screenshots, ten bug rows |

## 1. A second review window, and why

`contrib/components/review-window` already exists (landed 2026-12-04, from another project's desk app). It is the
pattern from before `propose`: a `proposals` collection, a status field, rules for who may move the status, and an
engine that reads the decisions later. Its own README said where it was going: "a workflow step that waits for a
person". That step shipped in P139. So this is the same idea on today's primitives, from the origin D9 named, and as a
template (a whole small app) where the first was a component (one page).

They are kept apart by slug. The old entry's README now points at the new one and says when to use which.

## 2. What was harvested, and what was left behind

**Read, in the origin** (`the-money-printer/hub`, read-only): the `DecisionCard` component, the two pages that place
it (*Today*: what waits; *Decisions*: everything), the two proposing functions, the `decisions` rules, the README's
API section. P139's README §8 had already compared the hand-built flow with `propose` (PIL-007).

**Taken, as a design, not as files:**

| from the origin's card | in the window |
|---|---|
| kind, status, what it is about, the day | a chip, the subject and the time on every card |
| the proposal, then *Why*, then *Evidence the proposal cited* | the same three, in the same order |
| a note field, optional, with Approve and Reject | the same; the note is kept with the decision |
| a line under the buttons when the backend refuses | the backend's own sentence, in the same place |
| "Nothing is waiting for you." | the same words |
| a second page with every decision, who decided and the note | the *Decided* tab |

**Added, because `propose` allows it and the origin could not:**

- changing a value before approving (the text, the amount), with the changed field marked, a way to put it back, and
  the button reading "Approve with your changes";
- the steps after the decision run at once, in the same workflow, and the window says what was done. The origin's
  approved decisions waited for a later run, and nothing in its backend stopped the agent acting without one;
- in *Decided*, the proposed value struck through above the one the person approved;
- a phone layout. The origin's card was a desktop page.

**Left behind, on purpose:**

- every file of the origin: 108 were staged (six pages, sixteen components, four cloud functions, tests, tools) and
  none kept. 113 more were never copied (43 gitignored, the owner's local credential and its key files among them);
- the hand-built approval: the `decisions` collection, the status moves, the frozen fields, the proposing function;
- everything the origin is about: ventures, visits, costs, reviews, lessons, experiments, its six kinds of decision;
- the origin's sign-in page (the window has its own small form), its shell and navigation;
- what the origin's *chat* approvals have and `propose` lacks (P139 §8.3): telling the person, an expiry, "Ask",
  undo. The template's README lists the two a user will meet first under "What it does not do".

**Invented:** a second-hand bookshop, five proposals (two messages, two purchases, a notice), two customers (declared
in the manifest), two accounts.

## 3. The entry

```
contrib/templates/review-window-on-propose/
  contrib.json   README.md
  project/
    nodegx.project.json       backendOnly; four tables: Outbox, Purchase, Notice, DecisionLog
    nodegx.security.json      enforcement on; nobody writes a table; approver reads; agent calls the workflow and reads DecisionLog
    nodegx.automations.json   propose-action: validate → propose → (approved) log, switch by kind, write → return
                                                               → (rejected) log → return
    seed/proposals.json       five invented proposals
    tools/setup.mjs           tables, role, two accounts, the program's key; --seed raises the proposals
    tools/propose.mjs         the program's side: propose one, or list what was decided
    tools/serve.mjs           serves the window locally
    window/                   index.html, window.css, window.js, proposals.js
```

Three choices worth knowing:

- **The deciders are the built-in `approver` role**, so the same people can also use the dashboard's *Waiting for
  you*. P139's gap G4 (the dashboard opens to `approver` only) does not bite.
- **The seed is raised, not imported.** A waiting proposal is a row of a system table with a run's continuation in
  it. It cannot be loaded from a file, so `setup.mjs --seed` calls the workflow five times with the program's key.
  That also proves the key on every setup.
- **The proposals calls sit behind one function** (`window/proposals.js`, on the client's `request`).
  `@nodegx/client` has no proposals call yet (OVN1212-PROPOSEPAGELESS, which the sibling session
  `w3-client-proposals` is closing). When it lands, that one file changes.

`tools/setup.mjs` exists because a backend started from the project's files gets the rules and the workflow and
nothing else: not the tables the project file declares, not the role the rules name (W3RW-TABLESNOTSEEDED).

## 4. The pipeline, as a stranger would meet it

| step | what happened |
|---|---|
| stage | `harvest.mjs --from the-money-printer/hub --kind template`, staging folder in the session's scratch space, outside every repo. 108 files copied, 113 stripped. The scan: 56 deny-term hits, 5 hosts, 3 emails, all in the origin's README, a test and `tools/setup.mjs` |
| rework | the staged `project/` emptied and written new (§3) |
| scan again | with `--deny-from` the origin's `docs/`, `telegram/` and `portfolio/` and a deny file of product names kept in scratch: 367 terms. Two false findings, both the pipeline's own (below). Then `scrub: nothing found.` |
| read by eye | every heading, label, sample sentence and comment of the entry. Nothing of the origin but its folder name, in Provenance, where the gate requires it |
| drive | §5, on a copy of the staged `project/`; `diff -r` confirmed the copy and the staged files were the same before landing |
| land | `harvest.mjs --land`: re-scanned with the 367 terms, `validate:project` 0 errors, copied to `contrib/templates/review-window-on-propose/` |
| gate | `npm run contrib:check` exit 0 (2 entries); `npm run contrib:check:self-test` exit 0; `npm run contrib:promote` refuses it, as it should (a prototype) |

**The gaps, each a row in `dev-docs/bugs/`:**

| row | what | state |
|---|---|---|
| W3RW-HOSTEXCERPT | a host finding printed the origin's live domain and Cloudflare account subdomain in the "masked" report | fixed |
| W3RW-DENYONEFOLDER | the deny list read only the NodeGX app's folder; the origin's names live in its other folders | fixed: `--deny-from` |
| W3RW-DENYPUNCTUATION | `...` in the origin became a deny term and refused a spread in the template's code | fixed |
| W3RW-REPORTSELFSCAN | the re-scan read its own last report and was found by the terms in it | fixed |
| W3RW-SCRUBSTAMPSTALE | the landed manifest kept the first scan's count and time; a draft claimed "used once" and a tested version before anything ran | fixed |
| W3RW-SLUGCOLLISION | a template and a component could share a slug; promote would take the template | fixed |
| W3RW-GATEBLINDTOBACKEND | the gate's project check reads components only: a pageless template with a broken workflow and a rule that is not a rule passed ("0 nodes checked") | **part fixed**: the gate now reads the two backend files for shape. Step kinds and params need the backend's validator as a command (about a day) |

Two things the pipeline does not do and no row covers, because nothing was measured wrong:

- It never runs plain code. The window and the three tools are scanned as text. Their proof is the drive.
- `contrib:promote` for a template prints a command for nodegx-community. Its publish script takes a folder of text
  files, so `window/` and `tools/` should travel. What the editor's New Project picker does with a project that has no
  page was not measured (§6, decision 3).

Also met, already filed: a worktree off `backend-first` cannot build the backend until `@nodegx/where-contract` is
linked into its `node_modules` (LAND1212-WHERECONTRACTLINK). Linked by hand in this worktree, with `@nodegx/client`.

## 5. The proof run

A backend built in the worktree (`packages/nodegx-backend`, its `dist` link to the primary checkout replaced by a real
build), started on an empty scratch data folder with `serve --project-dir <copy of the staged project>
--enforce-rules`. Its log: the project's rules applied, enforcement on, 1 workflow loaded. Then `tools/setup.mjs
--seed`: four tables, the role, two accounts, the key, five proposals raised (five 202s). The window was served by
`tools/serve.mjs` and driven in a browser with real clicks and typing, signed in as a throwaway approver.

| what was done | what was read |
|---|---|
| the first message's text replaced, a note typed, **Approve with your changes** (1280 px) | "Approved with your changes. The message is in the outbox." `Outbox`: 1 row, the changed text. `DecisionLog`: approved, `edited: true`, the note |
| the envelopes purchase rejected with a note | "Rejected. Nothing was done." `Purchase`: 0 rows. `DecisionLog`: rejected, the note |
| the backend stopped and started again, three still waiting | the window lists the same three |
| the notice approved as proposed, at 390 px | "Approved. The notice is published." `Notice`: 1 row |
| the program's side, `tools/propose.mjs --decided` | the decisions, with "(edited)" and the notes, read with the program's key |
| a signed-in person outside `approver` | an empty list; a decision refused, 403 "Only the role "approver" may decide this proposal." |
| the program's key | a decision 403; a write to `Outbox` 403; `Outbox` unreadable; `DecisionLog` readable |
| nobody signed in | 401 |
| a second decision on a decided proposal | 409 "This proposal was already approved on …" |

Console errors in the browser: none. Two faults were found and fixed in the window during the drive (the word "null"
under the header; a phone header that clipped "Sign out").

Desktop, a proposal changed and about to be approved; then the *Decided* list with the proposed text struck through:

![The window at desktop width: a list of five waiting proposals and one open, its text changed](w3-review-window-2026-12-12-assets/desktop-waiting-edited.jpg)

![The Decided tab at desktop width](w3-review-window-2026-12-12-assets/desktop-decided.jpg)

Phone width (390 px), the list and one proposal:

![The waiting list at phone width](w3-review-window-2026-12-12-assets/phone-list.jpg)

![One proposal at phone width, with Approve and Reject fixed at the bottom](w3-review-window-2026-12-12-assets/phone-detail.jpg)

**Not proved:**

- `provision_backend` (the MCP route a stranger's AI coder would take) was not driven. The backend was started from
  the project folder by hand. The README says so.
- Not on workerd or Cloudflare. P139 graded `propose` there; this template was not.
- A purchase was never approved, so the `record-purchase` step and the number field's edit did not run. The `send`
  and `publish` arms did.
- The dashboard's own inbox beside the window was not opened (the worktree has no admin build).
- Two approvers at once, and the 15-second refresh picking up a proposal raised while the window is open, were not
  watched.
- No person other than this session has used it.

**Gaps in `propose` met on the way**, filed: W3RW-EDITABLEABSENT (a proposal lists as editable a value it does not
have), W3RW-DECIDERBYID (who decided is an id only, and an approver cannot turn it into a name),
W3RW-PROPOSALSLISTNODECIDED (no "decided" filter, no order), W3RW-TABLESNOTSEEDED (above). One more was read and not
measured, so it is not a row: a proposal's title is not in the `propose` step's output, so the log steps read it
again from the run's `body`.

## 6. The decisions Richard owes

1. **Its name.** It landed as `review-window-on-propose`, because `review-window` is taken by the component. Options:
   keep both names; or call this one `review-window` and rename the older one (`review-window-by-status`, say); or
   retire the older one now that the step exists. Recommendation: this one becomes `review-window`, the older is
   renamed and kept for backends without `propose`. A rename is a folder move and two manifest lines.
2. **Whether it is promoted.** The gate refuses a prototype. It becomes `used-once` when one real app runs on it. The
   honest first user is the origin: the Money Printer hub's own session moving its decisions onto `propose` (P139
   §8.4 has the steps) with this window in front. Recommendation: do that before promoting.
3. **Where it is offered.** The template route is the shelf in every editor's New Project picker. This template has
   no page, and a person who picks it in the editor would open an empty canvas. It may fit better where a
   backend-only start begins: something the AI coder is offered when `create_project` is called with `backendOnly`,
   or an example the `nodegx-plain-code-beside` skill points at. Recommendation: the second, and measure the picker
   before putting any pageless template on the shelf.
4. **What it waits on before anyone outside can follow its README.** `@nodegx/client` is not on npm (404 today) and no
   published backend has `propose`. Both are releases you have not made yet. Nothing to do here but know that the
   template is ahead of the packages.
5. **Two rulings in the bug rows:** should a backend started from a project folder make the declared tables
   (W3RW-TABLESNOTSEEDED), and should a decision carry the decider's name (W3RW-DECIDERBYID).

## 7. For the next session

- When `w3-client-proposals` lands the client's proposals calls, replace the body of `window/proposals.js` and run the
  §5 drive again.
- W3RW-GATEBLINDTOBACKEND's second half: a command that runs the backend's validators on a project folder, called by
  `contrib:check`.
- After decision 1, the rename.
- The scratch backend, its data and the staging folder were in the session's scratch space and are not kept. To run
  the drive again: build `packages/nodegx-backend` in a worktree, `serve --project-dir` a copy of `project/` on an
  empty data folder, then the README's steps 2 to 5.
