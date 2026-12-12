# Court bookings: report

## What I built

**1. A NodeGX backend (no NodeGX pages)**, in `court-bookings/`:

- **Members**: anyone can make an account with a name and password (an email is optional), then sign in.
- **One table, `Booking`**: court (1–3), date, start hour, the member's name or email, and a "slot key" such as
  `2|2026-12-14|18` (court 2, 14 Dec, 18:00).
- **Double bookings can't happen.** The database has a *unique* rule on the slot key, so it stores each
  court/day/hour only once. If two members press at exactly the same moment, the database accepts one and refuses
  the other, and the loser sees: "Sorry, someone else has just booked that court at that time." I tested this with
  10 presses for the same slot from two members at once: exactly 1 got through, every time.
- **Two server steps (workflows)** that the page calls:
  - `book-court`: checks the request (court 1–3, an hour from 08:00 to 21:00, not in the past, at most 14 days
    ahead), then saves the booking under the member who is signed in.
  - `taken-slots`: lists which slots are taken on a day, **without names**, so members can see what's free.
- **Rules:**
  - Members see and cancel only their own bookings.
  - Nobody can write a booking directly. Every booking goes through `book-court` and its checks.
  - Nobody can change a booking. To move one, cancel it and book again.
  - People who aren't signed in get nothing.

**2. One plain HTML page**, in `website/`, for your friend to take over:

- `index.html` is the whole page: sign in or make an account, pick a day (today plus 14 days), then a grid of
  3 courts × 14 hours (free / yours / taken). Click a free slot to book it. "My bookings" lists your upcoming
  bookings, each with a Cancel button.
- `nodegx-client.js` is NodeGX's official client library (`@nodegx/client`), copied in as one file so the page
  needs no build step. A comment at the top of `index.html` tells your friend how it all connects.

**3. Tests**, in `tests/`:

- `race-test.mjs` checks the backend's rules: the simultaneous presses, two members, bad input and cancelling.
- `page-test.mjs` drives the real page in Chrome as two members.
- Both passed in full, including after I restarted the backend. I removed the test bookings afterwards so you
  start with empty courts. The test *accounts* are still there: names start with `alice-`, `bob-`, `ann-`, `ben-`
  and `probe-`.

### Defaults I chose without asking (tell me to change any)

- Opening hours are 08:00–22:00. The last slot starts at 21:00.
- Members can book up to 14 days ahead.
- There's no limit on how many bookings one member can hold.
- Members can cancel their own bookings at any time.
- Anyone who opens the page can make an account. Nothing checks that they're actually a club member.
  If you want that, say so and I can make it invite-only.
- The backend counts days in UTC. Near midnight it may allow "yesterday" or refuse the 14th day by an hour or so.
  The page itself hides hours that have already passed today.
- Each member can make up to 30 bookings a minute, to stop accidental button-mashing.

## How to open it again

Right now (while this session is running) it's live at **http://localhost:8591**.

Another day, in Terminal:

```
cd /private/tmp/claude-501/s/526098983191/scratchpad/lab-n1/lab/club
sh start.sh
```

That starts the backend and the page, then opens http://localhost:8591 in your browser. Ctrl+C stops both.

**Honest caveat:** I could only test half of `start.sh` myself. Its page half (`npx serve website`) is tested.
Its backend half needs a setting my shell wasn't allowed to use, so I haven't run it. If the page says it can't
reach the backend, the other way to start the backend is to open this folder with me (or any agent with the
`nodegx` server) and say "start the court bookings backend". I tested that way: the data was all still there
afterwards.

The backend's data lives in `.home/.noodl/backends/backend_mxjjg4e9d8omz/`. Don't delete that folder.

## Where NodeGX got in the way, and what I did about it

1. **Bookings saved by the server step belonged to nobody.** A member can't write to `Booking` directly (on purpose),
   so `book-court` first failed with "Permission denied". The fix was to let the step run "as system", the one place
   the rules step aside. After that, bookings saved but had **no owner**, so members couldn't see their own.
   That contradicts NodeGX's own notes, which say "a record a function creates while a signed-in user's call
   runs is that user's". The workaround: the step writes `owner` itself, from the signed-in member's id. That is
   safe because the member can't choose it.
2. **Errors arrived as one vague message.** The step's error route at first showed every failure as "already
   booked". I had to make it return the raw error to find the real cause (item 1). Now it checks the status code
   (409 = the slot is taken) and gives a different message for anything else.
3. **Checking messages reach the page with a technical prefix**, such as `Step "check" rejected the data: There are
   only courts 1, 2 and 3.` The page strips that prefix before showing it.
4. **The test workflow run took a different payload shape** from a real call. The values went at the top level,
   not under `body`, so my first test run failed every check.
5. **Setting who may call the steps gave false warnings.** It warned "No function called book-court is on this
   backend… this trigger fails every time it fires", although it was a workflow (not a trigger) and worked fine.
   The second warning even said the backend *does* serve `book-court`.
6. **The unique rule wasn't offered when making the project.** `create_project` and `provision_backend` take no
   indexes. I found it in `apply_backend_schema` ("schema promotion"), which isn't where you'd look. It did save to
   the project file correctly.
7. **"How to open it again" in this folder's instructions doesn't fit a backend-only app.**
   `npx @nodegx/preview` has nothing to show for an app with no NodeGX pages ("No renderable root node found").
   Started normally, it also looked for the backend in the wrong place ("the app names a backend that is not on
   this machine"). The NodeGX server here keeps its backends under `.home/` (set in `.mcp.json`), not in your user
   folder. `start.sh` works around this by pointing the preview at `.home/`. The preview still renders nothing;
   the script uses it only because it's the NodeGX command that starts an app's backend.
8. **The backend stops when the agent session ends.** It runs as part of the NodeGX server I use, so you need
   `start.sh` (or an agent) to bring it back.
9. **The back office (`http://127.0.0.1:8578/_admin`) is hard to get into.** The backend-only guide says to show
   it to you. The backend's own answer says "Do not send a person here": signing in needs an admin credential
   that only a terminal reads. Through it you'd manage members and see all bookings. For now, ask me (or an
   agent) to do those things, or use NodeGX Studio's Data → Privacy, which opens it already signed in.
10. **No bulk delete.** To clear the test bookings I wrote a throwaway workflow with one delete step per booking,
    ran it, then deleted the workflow.
11. **Small things:** I couldn't remove `website/node_modules`, `website/package.json` and
    `website/package-lock.json` without your approval. They're left over from installing the client and aren't
    needed: delete them, or let your friend do it. `tests/probe.mjs` is a scratch file you can delete too.

## For your friend

- The backend address is the `BACKEND_URL` line near the top of the script in `index.html`.
- Everything the page does is in about 150 lines of plain JavaScript in that same file, with no framework.
- The backend's rules live in `court-bookings/nodegx.security.json`.
- The two server steps live in `court-bookings/nodegx.automations.json`.
- The unique slot rule is in `court-bookings/nodegx.project.json` (under `indexes`).
- To put it online later: `npx @nodegx/backend deploy cloudflare court-bookings`. I haven't run this, as you asked.
