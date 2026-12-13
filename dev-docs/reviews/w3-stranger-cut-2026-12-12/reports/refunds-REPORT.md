# PTA Refunds: report

## What I built

A refunds app for the parents' association. It has two parts:

1. **A NodeGX backend** in `refunds-backend/`. It has no NodeGX pages. It holds the accounts, the requests, the
   payments and the rules.
2. **Plain HTML pages** in `site/` for your nephew to restyle. Each page is ordinary HTML with a small script. All
   the styling is in `site/style.css`, and the pages don't depend on its class names.

### How it works

- **Parents** open the start page and create an account (email and password) or sign in. Then they fill in:
  - what they bought;
  - which event it was for (optional);
  - how much it cost;
  - why they bought it.

  Below the form they see their own requests and where each one stands: waiting, approved (with the approved
  amount) or not approved, with the treasurer's note. Parents can't see anyone else's requests. They also can't
  change or delete a request once it's sent, or mark it approved themselves. The backend refuses all of that, not
  just the page.
- **Nothing is paid by itself.** Each new request becomes an item waiting for the treasurer's decision. Nothing
  else happens until she decides.
- **The treasurer** signs in on the same start page and goes straight to her own page, which works on a phone:
  - **To decide** shows each request with the amount box already filled in. She can change the amount, write a
    note and press **Approve** or **Reject**. A rejection needs a note, so the parent knows why.
  - **Decided** shows her past decisions, with the dates and notes.
  - **Payments to make** lists only the requests she approved, each with the amount she approved, plus the total.
    After she pays one herself, she presses **I have paid this** to move it to the **Paid** list.

  She never has to open an admin area.
- If two people decide the same request at the same moment, the backend keeps the first decision and the page
  says so. A request can never be paid twice: the payments table allows only one payment per request.

### Small choices I made on my own (each one is easy to change)

- Money is shown in pounds (£). To change it, edit `currency` in `site/config.js`.
- An amount must be more than 0 and at most 10,000.
- The event field is optional. A note is optional when approving and required when rejecting.
- I added the "I have paid this" tick on the payments list. You didn't ask for it, but a list you can't tick off
  gets confusing fast.
- The treasurer is anyone in the backend's built-in **approver** role.
- The treasurer account I made for trying the app is **treasurer@pta.example**, password **(left out of this copy: a trial account on a scratch backend)**.
  Before real use, see "Making the real treasurer" below.

## How to open it

**Right now:** while this session is running, open **http://127.0.0.1:8080/** in your browser.

**Another day:** double-click **`start.command`** in this folder (or run `./start.command` in Terminal). It starts
the backend, serves the pages and opens the browser at http://127.0.0.1:8080/. Closing that window stops
everything.

- **On a phone on the same Wi-Fi:** run `./start.command --phone`. It prints an address such as
  `http://192.168.1.23:8080/`, which you open on the phone. Anyone on that Wi-Fi can reach the address, so only use
  it on a network you trust.
- **The backend's own back office** (you don't need it day to day) is at http://127.0.0.1:8578/_admin.

**Not tested:** I couldn't run `start.command` from start to finish. This session wasn't allowed to start the
backend the way the script does (see point 2 below). Everything else was tested. If the backend doesn't start the
first time, read the message in that window. Point 2 explains the likely cause.

## What I tested

- **Backend, with a script** (`node .tmp-client/e2e.mjs http://127.0.0.1:8578 all`). Two parents and the treasurer
  checked the following:
  - bad input is refused;
  - a parent can't write a request directly, change one or mark it approved;
  - parent B sees none of parent A's requests;
  - parents can't see payments or the treasurer's list;
  - changing the amount and approving puts exactly that amount on the payments list;
  - a rejection puts nothing on the list;
  - the parent sees the outcome and the note.
- **Pages, in Chrome at phone size** (`.tmp-client/ui.mjs`). Starting from the start page, a new parent signed up
  and sent two requests. The treasurer signed in on a "phone", changed 15.80 to 14.30, approved it with a note,
  tried to reject without a note (refused), then rejected with a note. She then opened the payments list and marked
  one as paid. The parent saw both outcomes. When the parent typed the treasurer's page addresses directly, they
  were sent back to their own page. I also looked at the screenshots.

The test data is still in the app: a few `@pta.example` accounts and their requests, with some payments on the
list. You can try with them, or ignore them.

## Where NodeGX got in my way, and the workarounds

1. **The preview command doesn't serve your own pages.** For an app with no NodeGX pages,
   `npx @nodegx/preview` only starts the backend. It doesn't serve your HTML, and it ignores `--host`, so a phone
   can't reach the backend: it only listens on this computer (127.0.0.1). The treasurer has to use her phone, so I
   wrote `serve-pages.mjs`, a small page server with no packages. It serves `site/` and passes anything under
   `/api` on to the backend, so the pages and the backend share one address that a phone can reach. `start.command`
   runs both.
2. **The backend's data isn't where the preview command looks.** This folder's NodeGX server is set up (in
   `.mcp.json`) to keep its files in `./.home`, so the backend and all its data live in
   `.home/.noodl/backends/`. Plain `npx @nodegx/preview refunds-backend` looks in your normal home folder and stops
   with *"the app names a backend that is not on this machine"*. I saw that happen. `start.command` points it at
   `./.home`, which is the untested step mentioned above. **Don't delete the `.home` folder**: your accounts,
   requests and payments are in it.
3. **The backend stops when my session ends.** It belongs to the NodeGX server that runs inside this
   conversation. After that, `start.command` is the way to start it.
4. **Tools didn't appear.** After I created the project, the backend tools weren't in my tool list, so I called
   every one indirectly (through `call_tool`). That worked, but it was more roundabout.
5. **Plain HTML pages can't load the NodeGX client package directly.** I copied its single file into
   `site/nodegx-client.js`, as the NodeGX guide suggests. To update it later, copy it again from a newer
   `@nodegx/client`.
6. **Records are identified differently in different places.** The backend's workflow steps call a record's id
   `objectId`, but the client the pages use calls it `id`. Using `objectId` broke "I have paid this" at first. The
   phone test caught it and I fixed it.
7. **Making someone the treasurer can't be done from the pages.** It means adding their account to the
   **approver** role, which takes the NodeGX server (an agent) or the admin key in the back office. There's no
   self-service way. See below.
8. **The treasurer could change more than the "paid" tick.** To let her mark payments as paid, she needs
   permission to change payment rows. The rules can't limit that to the one "paid" field, so a technically minded
   treasurer could edit an amount through the backend directly. My pages never do that, and the original approved
   amount stays on the request and in the decision history (the **Decided** tab).
9. **No "forgot my password" yet.** That needs an email account for the backend to send from, and you didn't give
   one. I didn't invent one.
10. **Test data is hard to remove.** The pages and the normal rules don't let anyone delete requests or payments
    (on purpose), so removing my test data takes the back office.

## Making the real treasurer

1. She creates her account on the start page, like a parent.
2. Someone adds her to the **approver** role. Either ask me (or another agent in this folder) to "make
   `her@email` the treasurer", or do it yourself in the back office (http://127.0.0.1:8578/_admin, Roles → approver).
3. Next time she signs in, she lands on the treasurer page.

To stop the demo treasurer account from deciding anything, remove it from the approver role the same way.

## Files

| Where | What |
|---|---|
| `site/` | The plain HTML pages: `index.html` (sign in), `parent.html`, `treasurer.html`, `payments.html`, plus `style.css`, `config.js`, `app.js` (shared helpers) and `nodegx-client.js` |
| `refunds-backend/` | The NodeGX backend project: tables, rules (`nodegx.security.json`), the workflows and trigger (`nodegx.automations.json`), and `docs/` |
| `serve-pages.mjs` | The small page server that also passes `/api` on to the backend |
| `start.command` | Starts everything (add `--phone` for phone access) |
| `.home/` | The backend's data. Keep it. |
| `.tmp-client/`, `.tmp-preview/` | My test tools and screenshots. Safe to delete. |

## How the backend is put together (for your nephew)

- **Tables:**
  - `RefundRequest` holds item, event, amount, reason, status, approvedAmount, decisionNote and requesterEmail.
    Signed-in people read only their own requests. Nobody writes to it directly.
  - `Payment` holds request (unique), payee, item, amount, note and paid. Only the approver role reads it or ticks
    `paid`. Nobody creates payments directly.
- **The `submit-request` workflow** is called by the parent's page. It checks the input and saves the request as
  `pending`. It's the only way a request gets created.
- **The trigger "New refund request goes to the treasurer"** starts the **`decide-refund`** workflow for each new
  request. That workflow asks the treasurer (a "propose" step: only the amount can be changed). If she approves, it
  checks the amount, creates the `Payment` with the approved amount, and marks the request approved. If she
  rejects, it marks the request rejected with her note.
- **The pages talk to the backend through `@nodegx/client`:**
  - `functions.call('submit-request', …)` sends a request;
  - `records('RefundRequest').find()` lists a parent's own requests;
  - `proposals.list/approve/edit/reject` drive the treasurer page;
  - `records('Payment')` drives the payments list.
