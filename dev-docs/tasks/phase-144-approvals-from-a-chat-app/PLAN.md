# NodeGX: approvals for requests that come from a chat app (plan)

Written 22 Dec 2026 outside NodeGX's own session, as `NODEGX-CHAT-APPROVALS-PLAN.md` in the projects folder. This is the
copy the build works from. Its claims about today's code were checked against this checkout (`9d8322cd5`) on 22 Dec 2026
before anything was built; what was wrong is corrected in the table below and listed under "What the check changed".
What was built is in the [README](README.md).

## What a person will be able to do

The owner of a NodeGX app connects it to Claude. They type: "Refund Mrs Patel's deposit."

1. Claude finds the app's refund workflow and asks for the refund.
2. The app writes the request down and stops. Claude says: "This is waiting for your approval", with a link.
3. The owner opens the link, signs in to the app's back office, reads the request, corrects the amount and presses
   Approve.
4. The app makes the refund. The owner asks Claude "did it go through?" and Claude can answer.

Claude cannot do step 3. The approval happens on the app's own page, outside the chat.

## What happens today

| The situation today | Where it is in the code |
|---|---|
| Only cloud functions are offered to a chat app. Workflows are not, and the approval step exists only in workflows. | `server/mcp/McpRoutes.ts`, `surface()` |
| A signed-in assistant is offered "add" and "change" on every table its person may write to. Nothing asks first. | `server/mcp/toolSurface.ts`, `connector/model.ts` |
| After an approval, the rest of the run has lost the person's sign-in. It carries on as a visitor who is not signed in, so its changes to records are refused wherever the table's rules refuse a visitor, and a cloud function it calls sees nobody signed in. The same happens after a long timer or a restart. Only a workflow set to act as the app (`runAs: "system"`) is spared. | `workflow/WorkflowEngine.ts`, the comment above `const caller` |
| A request keeps the asker's account id, roles and email inside its stored copy of the run, but never shows them, and does not keep which app they asked through. Nobody but a decider may read a request, so the assistant cannot be told the outcome. | `workflow/continuation.ts`, `proposals/ProposalStore.ts`, `proposals/ProposalService.ts` |
| Someone in the role "owner" can decide a request, but the back office page for it opens by default only to the role "approver". An admin can give the page to another role by hand. | `proposals/inboxPage.ts` |
| An API key that belongs to a person can approve as that person. | `proposals/ProposalService.ts`, `personOf` |
| A workflow's description is dropped when it is saved, and a workflow cannot say what information it needs. | `workflow/WorkflowRegistry.ts`, `workflow/types.ts` |

One part is already right. A token from the chat sign-in is refused everywhere except `/mcp` and the few addresses that
are open to anyone at all, so an assistant connected that way cannot reach the approval route (`server/HttpServer.ts`,
`checkAccess`).

The chat sign-in is not in the published package (npm has 0.1.7, the repo has 0.1.8). Nobody depends on how it behaves
yet, so its defaults can still change without breaking an app.

### What the check changed

- "A request does not record who asked" was not quite right: the id, roles and email are stored, and never shown.
- "Its changes to records are refused" was too strong: they run as a visitor, so a table open to visitors accepts them.
- The approval page can already be given to another role by hand; only the default is `approver` alone.
- The chat sign-in's token is also accepted by the addresses that need no credential (they ignore it).
- The rest held, the version numbers included (npm answered 0.1.7 on 22 Dec; the repo says 0.1.8).
- One thing the plan did not know: a person who may open the backend manager is treated as the app's admin by the short
  sign-in a function or workflow step runs with. An assistant signed in as that person would have reached past every
  table rule through any function opened to it. Step 1 and step 4 close it (see the README).

## Decisions for Richard

**Ruled 22 Dec 2026, in chat.** Asked "Do you accept both recommended answers in the plan?", Richard answered:
"Yes, both". So decision 1 is A and decision 2 is A.

### 1. What may a signed-in assistant change before the owner has set anything?

- **A. Nothing (recommended).** It can read what its person can read. The owner opens each table, function or workflow
  that it may use to change things.
- **B. Whatever its person can change.** This is how the code works today.
- **C. Anything its person can change, but every change waits for approval.** The app would create the approval by
  itself, with no workflow to write. This is a bigger build. It can be added after A without undoing anything.

Why A: with B, an owner who connects Claude has given it the power to make every change they can make themselves.

### 2. May an API key approve requests?

- **A. Only if the owner ticked "may approve" when they made the key (recommended).**
- **B. Yes, any key that belongs to a person.** This is how the code works today.
- **C. Never.** This would also rule out approving from a Telegram bot later (gap G10 in the phase 139 notes).

Why A: a coding assistant is often given such a key. With B it can approve its own request.

## What gets built, in order

### Step 1. Close what is open by default (decision 1)

- A new setting, `assistants`, on each table, function and workflow in `nodegx.security.json`. Missing means closed.
- It applies only to a signed-in assistant (`principal.connection`). API keys made by the owner keep working as now.
- The check goes in `checkClp` and `checkFunctionCall`, which already decide both what is listed and what may run.
- The consent page says what is really open in this app, instead of a general "Add and change records".
- The dashboard and the NodeGX MCP tools can both change the setting.
- When a workflow open to assistants can change a record, send an email or call another service before any approval
  step, saving it shows a warning (beside `callableWriteWarnings`).

This step comes first because 0.1.8 already contains the chat sign-in. Do not publish 0.1.8 without it.

### Step 2. Offer workflows to the chat app

- `surface()` also lists callable workflows, through the same call rule that functions pass.
- Move `runCallableWorkflow` out of `HttpServer.ts` into one shared function, so both routes run a workflow the same way.
- A workflow keeps its `description`, and gains `inputs` in the same form a function's Request node uses. Inputs are
  checked before the first step runs.
- Three answers: done, with the result; refused, with the workflow's own words; or waiting for a person, with who may
  decide, the link, and the plain statement that nothing has happened yet.
- A run paused on a long timer also ends as `waiting`, with no request attached. From reading the code, the current
  route reports that as a failure. Test it, and answer it properly.

### Step 3. Let the assistant find out what was decided

- A request records who asked, and through which app.
- A new read-only tool, `check_request`, gives the state, the decision, the note and the result. It shows only requests
  made by that same person. Richard already ruled that whoever asked may read a request and never decide it (ruling 15).
- "Proposal" already has another meaning in the NodeGX tools (PR8), so this tool says "request".
- If the assistant sends the same request twice while the first one waits, it gets the first one back.

### Step 4. Make the approved run finish

- The run continues as the person who asked. The app gives it a fresh, short sign-in at that moment, and no sign-in is
  stored in the request.
- Their roles are read again then. If their account was closed or they lost the right, the run stops and the request
  says why.
- A run that lasts longer than the one-minute sign-in, or pauses again, gets a new one when it needs it.
- `runAs: "system"` keeps working as it does now.

### Step 5. Make the approval page usable by the owner

- "Waiting for you" opens to anyone in a role that a waiting request names (ruling 13, not built).
- The link from the chat opens that one request.
- The page shows who asked and through which app. An app chooses its own name, so the page says "an app calling itself…".
- A decision keeps the decider's name as it was then (ruling 24, not built).
- A key needs "may approve" to decide (decision 2).

### Step 6. Meet the chat apps' rules for tools

- Mark each tool as read-only, or as one that changes things.
- Say what a list contains (`items` on arrays), and keep names to 64 characters.
- Check the current Claude and ChatGPT documentation before building this step. These rules change often.

## How we will know it works

Each line gets a test on Node and on a Cloudflare Worker, and a broken version that the test must catch.

1. An assistant connected to a new app is offered nothing that changes anything, even when the owner connected it.
2. Opening one table offers that table and no other. Closing it takes effect on the next request.
3. An assistant asks for a refund. The refund has not happened, and the answer says so.
4. The app restarts, the owner approves with a corrected amount, and exactly one refund is made, with that amount.
5. The owner rejects a request. Nothing happens, and the assistant can read the note.
6. The assistant tries to approve its own request, by the chat connection and by an ordinary key. Both are refused.
7. Another person's assistant cannot see the request.
8. The person who asked loses their role before the approval. The run stops and says why.
9. The existing suites still pass: `fed-005-*`, `bos-002`, `p139-*`, `p141-*`, `backend-first-merge-seams`. The merge
   test must stay green unchanged: a resumed run never acts as the app unless its rule says so.

## What this does not protect against

- An assistant that controls the owner's browser can press Approve there. The app cannot tell the difference.
- Anyone holding the app's admin credential can decide everything, and that includes a coding assistant that was given it.
- A workflow with no approval step still acts at once. Step 1 only warns about it.

## How it reaches people

| Stage | Who gets it | How | What Richard does |
|---|---|---|---|
| 1. A test | Richard | A throwaway app with invented data on his Cloudflare account, connected to Claude, then to ChatGPT | Says yes to the deploy, signs in, asks for something and approves it, on a computer and on a phone |
| 2. People he knows | One or two people with a real use | Their own NodeGX app, with the new package | Chooses who |
| 3. Public | Everyone using NodeGX | The npm package, the guide, and a line on nodegx.io | Says yes to the publish and to the exact wording |

ChatGPT accepts a custom address on Business, Enterprise and Edu plans, by the 20 Dec notes. If Richard has none of
these, stage 1 is Claude only and the site must not claim ChatGPT works.

For stage 2, a person who is not in the chat needs to hear that something is waiting. That is an email to the people who
may decide, and it is not in the six steps. It should be built between stages 1 and 2.

The website says nothing about approvals from chat until stage 1 has passed.

## Left out on purpose

- Automatic approval for every change (option C of decision 1).
- Requests that expire, approving several at once, and approving from Telegram.
- A screen inside the chat for approving. It would put the approval back where the assistant works.
