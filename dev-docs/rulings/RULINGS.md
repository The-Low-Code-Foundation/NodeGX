# NodeGX rulings

Where Richard's rulings are kept, newest first. Each set has its answers file beside this one, word for word (the
`*.answers.md` files), and a section here saying what each answer settled and what was done about it.

A ruling here is settled. Something not here, or marked "open" in a phase README, is not.

## 22 December 2026: approvals from a chat app (2 rulings)

Asked in chat, about the two decisions in the plan that is now
[phase 144](../tasks/phase-144-approvals-from-a-chat-app/PLAN.md):

> **Asked:** "Do you accept both recommended answers in the plan?"
>
> **Richard:** "Yes, both"

| the decision | the recommended answer he accepted, word for word from the plan | done |
|---|---|---|
| 1. What may a signed-in assistant change before the owner has set anything? | "**A. Nothing (recommended).** It can read what its person can read. The owner opens each table, function or workflow that it may use to change things." | phase 144, step 1 |
| 2. May an API key approve requests? | "**A. Only if the owner ticked "may approve" when they made the key (recommended).**" | phase 144, step 5 |

The options he did not take are in the plan. This build also carries rulings 13 (`inbox-who`), 15 (`proposer-reads`) and
24 (`decider-name`) of 13 December.

## 13 December 2026: the weekend sheet (48 rulings)

Answers: [`2026-12-13-weekend.answers.md`](2026-12-13-weekend.answers.md), from the sheet "Weekend catch-up: what you
need to decide" (`2026-12-13-weekend-v2`), signed off in chat ("all answered"). The questions and every option are in
[`../reviews/rulings-owed-2026-12-12.md`](../reviews/rulings-owed-2026-12-12.md) (#1–#43) and on the artifact
"NodeGX: what waits on you" (N1–N5).

Seven answers were his own, and one (`n-rest`, "Take all the recommendations") accepts the recommendation on the
other 41 questions plus the 5 found after the sheet was written. The five answers that needed a build were built on
`w4-integration` on 13 Dec, before the landing, because each one is a breaking change once npm 0.2.19 is public.

### Richard's own answers

| ruling | answer | done |
|---|---|---|
| `n-land` (#1 land-primary) | "Yes, land it": clear the six files as proposed, re-run the MCP and backend suites, accept the known reds as the new baseline, merge and push | landing of `w4-integration` into `cline-dev`, 13 Dec (see the landing commit) |
| `n-client` (#6 client-public) | "Publish it" | `@nodegx/client` 0.1.0, published 13 Dec after its checks |
| `n-writekey` (#8 write-key) | "No: delete gets its own scope" | built: `classes:delete` / `classes:<C>:delete`; `write` creates and changes only (commit "deleting is its own key scope") |
| `n-staff` (#9 staff-rules) | "Yes, invariant rules still apply" | built: a record's `onlyWhile` rules bind staff in the back office; the grant still decides who (commit "a record's own rules bind staff") |
| `n-licence` (#11 licence-split) | "Yes (option B)" | BOS-004 built: `@nodegx/backend` MIT, the GPL tools run as separate programs |
| `n-delete` (#27 record-delete-tool) | "Yes" | built: `delete_backend_records`, local only, by name, never through `call_tool` |
| `n-worktree` (N1 worktree-copy) | "Copy them" | built: `make-worktree.sh` copies build output and refuses a link |
| `n-rest` | "Take all the recommendations" | the table below |

### Taken as recommended (`n-rest`)

"Built" means the answer is what the code already does: the "owed" mark comes off and nothing changes. "Task" means
the answer asks for work that is not built yet; it is settled, and waits for a session. Nothing in this table was
built on 13 Dec unless it says so.

| # | id | the recommendation, now ruled | state |
|---|---|---|---|
| 2 | `regate` | Run the full suites on the branch before it lands; land only on the known reds | done at the landing, 13 Dec |
| 3 | `ac2` | Land with `ac2` red; repair by pairing the shipped zero with a query the test makes fail on purpose | landed red; the repair is a task |
| 4 | `other-reds` | Land; accept today's `tsfixme` count as the new allowed number; file the Logic Builder seed case as a task | baseline moved at the landing; Logic Builder (N11-SEED20799) a task |
| 5 | `harvest-gate` | Sort the learnings first; publish 0.2.19 after | w4-harvest sorted 252; the 22 left are sorted before 0.2.19 is published |
| 7 | `canvas-look` | `@nodegx/canvas-look` 0.1.1 goes out with the cut | with 0.2.19 |
| 10 | `online-credential` | The tools may read an online app with its admin credential, and change it only when `NODEGX_ONLINE_WRITES` names it | built |
| 12 | `resume-unbound` | After a restart the tools open the folder's project by themselves when it holds exactly one | task (OVN1211-RESUMEUNBOUND, high) |
| 13 | `inbox-who` | "Waiting for you" opens to anyone in a role some waiting proposal names as a decider | built 22 Dec (P144 CHA-005), while such a proposal waits |
| 14 | `decide-in-app` | Deciding in a page is for plain code (as built); no node for NodeGX pages yet | built; revisit when a pages app asks |
| 15 | `proposer-reads` | Whoever started the run may read (never decide) its proposal | built 22 Dec (P144 CHA-003): how it stands, without the values or the reason |
| 16 | `inbox-first` | "Waiting for you" first in the menu, and the opening page whenever something waits | task |
| 17 | `interrupted-step` | A step interrupted by a restart runs again only if it changes nothing outside the run; otherwise the run fails it with "interrupted by a restart; it may or may not have happened" | built (phase 142 DUR-002: the step list is in its README) |
| 18 | `stuck-ip` | Drop the caller's address from the log line of the two analytics routes | task (small) |
| 19 | `guest-limit` | The guests-per-hour limit is a sign-in policy setting the AI coder can reach; default 10 | task |
| 20 | `deploy-exit` | A deploy that could not apply a rule ends as failed, with the rule repeated as the last line | task (W3SC-DEPLOYNOTAPPLIEDEXIT) |
| 21 | `field-rule` | No new kind of rule: teach freezing every other field, and the small-workflow way | skill paragraph is a task; no backend change (closes W3SC-FIELDLEVELRULE) |
| 22 | `local-mailbox` | A local outbox: the last messages on a back-office page, refused on a deployed backend | task (W3SC-NOLOCALMAILBOX) |
| 23 | `tables-at-start` | A backend started from a project folder makes the declared tables, into an empty backend only | task (W3RW-TABLESNOTSEEDED) |
| 24 | `decider-name` | A decision keeps the decider's username as it was then | built 22 Dec (P144 CHA-005) (W3RW-DECIDERBYID) |
| 25 | `rw-name` | The new template becomes `review-window`; the older becomes `review-window-by-status` | task (a folder move) |
| 26 | `contrib-ship` | Money Printer runs on the template first; then it ships as an example offered for a backend-only start | waits on Money Printer's own session |
| 28 | `test-deploy-guard` | Under a test runner, deploy uploads nothing unless the test sets a flag saying it means to | task |
| 29 | `studio-cut` | One Studio cut once 0.2.19 is live | after 0.2.19, in the Studio repo (Studio stays parked otherwise) |
| 30 | `p139-built` | PR1–PR6, PR8 stay as built | built |
| 31 | `p140-built` | R2–R5 stay as built; R4 (grants on the Roles page) is the next small task | built; R4 a task |
| 32 | `p141-built` | R1, R2 and the run-history rule stay as built | built; the live claude.ai test is Richard's |
| 33 | `p142-built` | DR2–DR9 stay as built | built |
| 34 | `p137-built` | R11/R19, R12–R17, R20–R27, R29 stay as built; R17 and R22 are small follow-ups | built; R17, R22 tasks |
| 35 | `p138-built` | R2–R5 and D1–D5 stay as built | built |
| 36 | `night-backend` | The twelve overnight backend defaults stay as built | built |
| 37 | `night-tools` | The nine overnight tool and kit defaults stay as built | built |
| 38 | `schema-url` | Serve the nine format files at the address the files already name, if opennoodl.dev is Richard's to point | waits on Richard: is opennoodl.dev his? |
| 39 | `package-size` | Trim duplicates and source text in the next cut; add a separate self-contained browser file | the cut after 0.2.19 |
| 40 | `contrast-check` | A contrast warning in the project check | task (P112-OWN030-PRIMARYCONTRAST) |
| 41 | `unknown-type` | An unknown node type is an error in the preview's check, which still draws the rest; the published checker says it checks shape only | task (NPMAUDIT-UNKNOWNTYPEWARN) |
| 42 | `studio-tokens` | Park it with Studio's wish list | parked (P123-GH-NOTOKENS) |
| 43 | `local-dev-viewer` | On a local run, the development-build warning is a note; the refusal stays for real deploys | task (P137-STK-LOCALDEVVIEWER) |
| N2 | `yt-examplerules` | A new project's CONVENTIONS.md seeds the headings and one "add your rules here" line, no example bullets | task (YT1212-EXAMPLERULES) |
| N3 | `yt-stalesummary` | Refresh only between NodeGX's markers in CLAUDE.md, and add an optional `supersedes` field to decisions | task (YT1212-STALESUMMARY) |
| N4 | `yt-desktopassets` | Add the starter icons to the editor's packaged resources, and ✓ to the bundled DM Sans | the next desktop build (YT1212-DESKTOPASSETS) |
| N5 | `kit-learnings-table` | Add rows for `nodegx-plain-code-beside` and `nodegx-putting-it-online` to KIT-LEARNINGS.md's table | done 13 Dec |

### Also from Richard on 13 Dec, on another card

He has not given up on node-based, spec-driven development, and wants Claude to judge when NodeGX as a framework is
worth it for future-proofing. What he is giving up for now are the editors (the main editor and Studio): editor work
stays parked. (#29's Studio cut and #42 follow from that.)
