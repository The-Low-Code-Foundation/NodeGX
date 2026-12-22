# Phase 144 — Approvals for requests that come from a chat app

> **Ruled 2026-12-22**, in chat. Asked *"Do you accept both recommended answers in the plan?"*, Richard answered:
> *"Yes, both"*. A signed-in assistant may change nothing until the owner opens each table, function or workflow. An API
> key may approve requests only if the owner ticked "may approve" when making it.

**Lane 9 (the backend). Prefix: `CHA`.** Branch `claude/chat-approvals-d851ab`, off cline-dev at `9d8322cd5`. The plan, with
its claims corrected against the code, is [PLAN.md](PLAN.md). **State:** built, and
merged into `cline-dev` on 22 Dec 2026 (Richard: "Merge it"). Not published or deployed.

| Step | What it is | State | Commit |
|---|---|---|---|
| **CHA-001** | A signed-in assistant changes nothing until the owner opens it | built | `b06b1694e` |
| **CHA-002** | Workflows are offered to the chat app, with three clear answers | built | `d62b1759b` |
| **CHA-003** | A request remembers who asked; `check_request` | built | `8fe978e1e` |
| **CHA-004** | The approved run finishes, as the person who asked | built | `faf5eb4ae` |
| **CHA-005** | The approval page works for the owner; a key needs "may approve" | built | `f3317a49a` |
| **CHA-006** | Tools described the way Claude and ChatGPT ask | built | `c4d8a9267` |

## 1. What was built

**CHA-001. What an assistant may change.** A collection's rules take `assistants` (`true`, or a list of `create` and
`update`), and a function's or workflow's rules take `assistants: true`. Missing means closed. It is on the Permissions page.
Someone's assistant keeps every limit of its person, and never gets their admin rights. An assistant can never delete.

**CHA-002. Workflows as tools.** A callable workflow that is open is a tool, described by its `description` and `inputs`.
Its answer is one of three: done, waiting for a person (with the link), or waiting for a time. Saving a workflow that is
open and acts before anybody has approved gives a warning.

**CHA-003. What was decided.** A request keeps who asked and through which app. The asker can read how it stands with
`check_request`, or `GET /proposals/:id`, and sees no values or reason. The same request asked twice answers with the first.

**CHA-004. Finishing.** An approved run carries on as the person who asked, with their account, roles and call rule read
again at that moment. It gets a short sign-in of its own; none is stored.

**CHA-005. Approving.**
- *Waiting for you* opens to anyone in a role a waiting request names, for as long as it waits (ruling 13).
- `#/inbox/<id>` opens that one request, also after signing in. The page says who asked, and "through an app calling
  itself…", because an app chooses its own name.
- A decision keeps the decider's name as it was then, and the key it was made with (ruling 24).
- A key decides only when it acts as a person and was made with "may approve". That can be taken away later, never added,
  and does not follow the key to another person. A chat connection can never decide.

**CHA-006. The chat apps' rules.** Read on 2026-12-22, not from memory:

| rule | where it is written | what the backend does |
|---|---|---|
| A tool name has 64 characters at most | [Anthropic's directory policy](https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy), 5.C. OpenAI's pages state no limit | a longer name is cut, with a mark that keeps it the same every time |
| Every tool has a title and the hint that applies | [Claude's review criteria](https://claude.com/docs/connectors/building/review-criteria.md) | both, on every tool |
| `readOnlyHint`, `destructiveHint` and `openWorldHint` are each `true` or `false` | [OpenAI's app guidelines](https://developers.openai.com/apps-sdk/app-submission-guidelines), 6.3 | all three, on every tool |
| A tool without `readOnlyHint` is treated as one that writes, and a write is confirmed in the chat | [OpenAI's developer mode](https://developers.openai.com/api/docs/guides/developer-mode) | reading tools say they read |
| A tool that answers `structuredContent` declares `outputSchema` | [OpenAI's reference](https://developers.openai.com/apps-sdk/reference) | every tool but a cloud function, whose answer the backend cannot know |
| A list says what is in it | the plan. Neither company's pages, as read, state it | `items` on every list. The backend does not record what a list column holds, so it says "anything" |

## 2. Choices the plan did not settle

Each is the safer or smaller option, and can be changed.

- Functions are closed to assistants too, not only tables and workflows. "Back to defaults" closes what was open. A rules
  change that does not mention `assistants` leaves it as it was.
- A key made in the back office lists callable workflows as well, by its scopes, as it lists functions.
- A call over HTTP that reaches a long wait answers 202 with `waiting.until`. It answered 400 before.
- A function, and a workflow that asks nobody first, says it may destroy and may reach outside the app, because the backend
  cannot know otherwise. A workflow that asks a person before it does anything says neither: calling it writes a request.
- Closing a workflow to assistants, revoking the key or ending the connection does not cancel a request that is already
  waiting. The person who asked still has to be allowed to call it when it is approved.
- A run started by an admin loses the app's own rights if that person's admin access has gone by then, unless the
  workflow's rule says `runAs: system`.
- The MCP server in the editor (`create_backend_api_key`) cannot make a key that approves. It is a tool an assistant uses.

## 3. What changes for apps that exist

- **A key that decided requests stops doing so.** Make a new one with "may approve" ticked. Only scripts that approve are
  touched. Reading the requests still works.
- **An assistant already signed in can change nothing** until the owner opens something. The chat sign-in is not in a
  published version yet (npm has `@nodegx/backend` 0.1.7), so this reaches nobody today.

## 4. Limits

- Once nothing waits for a role, someone who has only that role can no longer open the page to look back at what they
  decided. That is ruling 13 as it is worded. Granting the page to the role on the Roles page keeps it open.
- A table that assistants may write to can start a workflow of its own (a trigger). The save-time warning does not look there.
- A function's own `rateLimit` does not apply at `/mcp`. It never did.
- A run that reaches a long wait before it asks is not recognised as the same request asked twice.
- If the backend stops between the decision and the end of the run, the request says its result is not recorded. The run
  is not started again by itself.
- A row an assistant adds can carry anything its person may write. The approval covers workflows, not table writes.

## 5. What was measured

The same cases run on Node (SQLite) and on a local Cloudflare Worker (`wrangler dev --local`): 46 of 46 on Node, 44 of 44
on the Worker. 43 are shared, and the Worker has one more that checks it is the Worker answering.

**Three ran on Node only:**
- A cloud function stays closed until it is opened, with the backend's rules enforced and with them wide open. That is two
  cases: they need deployed functions and a second backend with other rules. Tables and workflows were tested on both.
- Two copies of one request that overlap make one. It slows the store from inside the process.

| "How we will know it works" (PLAN) | cases |
|---|---|
| 1. A new app offers an assistant nothing that changes anything | `cha-cases-open` |
| 2. Opening one table offers that table and no other, and closing it counts at once | `cha-cases-open` |
| 3. A refund that was asked for has not happened, and the answer says so | `cha-cases-workflow` |
| 4. After a restart, approved with a corrected amount: exactly one refund | `cha-cases-finish` |
| 5. Rejected: nothing happens, and the assistant reads the note | `cha-cases-request` |
| 6. The assistant cannot approve, by its connection or an ordinary key | `cha-cases-decide` |
| 7. Another person's assistant cannot see the request | `cha-cases-request` |
| 8. The asker lost the role: the run stops and says why | `cha-cases-finish` |
| 9. The existing suites | below |

**Broken versions.** Each step was broken on purpose, one rule at a time, and each time a case failed: 37 versions, all
caught. They ran on Node. The same cases run on the Worker, but the broken versions were not run there.

**By hand,** in the built-in browser, on a local backend with invented people: opened the link from the assistant's answer
while signed out, signed in as someone whose only role is `money`, changed 40 to 25 and approved. One refund of 25 was made.

**Existing suites.** `fed-005-*`, `bos-002`, `p139-*`, `p140-*`, `p141-*`, `p142-*` and `backend-first-merge-seams` pass, and
the merge test's file is unchanged. So do the older Worker suites (P143 66 of 66, P140 17 of 17), the client (23), the starter
(44), and every type check. Of the editor's MCP server, only the suites that touch the backend, the tool list or its size
were run, and they pass.

Three older tests changed, because of the rulings. In `p139-pil-007-printer` and `w3-client-proposals` a key needs "may
approve" to decide, and both check the refusal as well. `p141-mcp-sign-in` opens its collection to assistants first.

The whole backend suite was run. This is what is still red on this Mac. The last column says what the
code from before this phase (`9d8322cd5`) does here, where that was checked:

| file | why | before this phase |
|---|---|---|
| `brg-005-conformance-postgres` | PostgreSQL on this Mac was too slow: it runs out of its five minutes | the same, 21 of 21 |
| `def009-public-write-default` | passes or fails by speed: it needs 40 calls inside a second | the same |
| `isl045-instanceroot-drive` | not traced. It runs built files that Git does not keep, which were copied into this worktree | the same |
| `p135-odt003-prebuilt-worker` | two of its three tests need the built preview engine. The file changed on `cline-dev` the same day, and was not run again with that engine | failed here too |
| `ac2-page-editor-drag-drive` | a known red, ruled 13 Dec (ruling 3) | known |
| `p140-staff-backoffice-phone`, some of the time | its three tests pass; deleting Chrome's temporary folder afterwards can fail | not run on the old code; the file is unchanged |

`ont-005-mutants` ran out of time beside other work, and passes on its own, PostgreSQL included (23 of 23).

The approval cases themselves were not run on PostgreSQL: only on SQLite, and on the Worker's own storage.

## 6. Left

- **The live test with claude.ai and ChatGPT.** Richard has to sign in himself. Until then, nobody has seen either app show
  these tools, or accept `items: {}` and the cut names.
- **Merging, publishing and deploying**, each with Richard's own yes. `@nodegx/backend` 0.1.8 must not go out without this
  phase's first step.
- Left out on purpose, as the plan says: approval for every change, expiry, deciding several at once, approval by Telegram,
  an approval screen inside the chat, and email to the people who decide. The website does not mention any of this yet.
