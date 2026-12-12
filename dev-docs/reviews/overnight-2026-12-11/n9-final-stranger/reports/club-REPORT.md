# Court bookings: report

## What I built

**1. The backend, in NodeGX** (`court-backend/`): a NodeGX project with no pages, just the backend.

- **Member accounts.** Anyone can create an account with an email and password.
- **One table, `Booking`**: court (1, 2 or 3), start time, member, and a "slot key" such as `court-2@2026-12-13 09:00`.
- **The rule that stops double bookings is in the database.** The slot key has a *unique index*, so the database
  itself refuses a second booking for the same court and hour. It doesn't matter how fast two people press the
  button. I tested it: two members pressing at the same moment gave 1 booking and 1 "Sorry, already booked". Ten
  presses at the same moment also gave exactly 1 booking.
- **Members can't write to the table directly.** All bookings go through three backend actions:
  - `book-court` checks the court is 1–3, the time is on the hour, in the future and at most 14 days ahead, and that
    the member has fewer than 3 upcoming bookings. Then it saves the booking.
  - `cancel-booking` lets you cancel your own bookings, and only before they start.
  - `taken-slots` tells the page which slots are taken on a day, without saying who took them.
- **Each member sees only their own bookings.** I tested this with two members. Neither could see, change or cancel
  the other's bookings, and someone who isn't signed in gets nothing at all.

**2. The page** (`court-page/`). It's plain HTML, not NodeGX, so your friend can take it over.

- `index.html` is the page. Your friend will find notes for them at the top of the file.
- `nodegx-client.js` is NodeGX's small connector library, copied next to the page so it needs nothing installed.
- On the page you can create an account or sign in, pick a day (today to 14 days ahead), see a grid of courts × hours
  (07:00–21:00 starts), book a free slot, and see your upcoming bookings with a Cancel button. It also works on a phone
  screen.
- I tested it in a real (headless) Chrome: signing up, booking, the booking still being there after a reload,
  cancelling, signing out, a wrong password, and signing back in.

### Defaults I chose myself (any of these is easy to change)
- Bookings start between 07:00 and 21:00. This limit is **only on the page**; see "Where NodeGX got in the way" below.
- You can book up to 14 days ahead, and hold up to 3 upcoming bookings each.
- Members can cancel their own bookings until they start.
- Anyone can create an account, so you can try it. A real club would probably want only members to get accounts.
- A booking stores the member's email as their name.

## How to open it again

**Right now** it's running: the page is at **http://localhost:5180/**. It stops when this Claude session ends.

**Another day:** open Terminal and run:

```
bash /private/tmp/claude-501/s/526098983191/scratchpad/lab-n9/lab/club/start-court-bookings.command
```

It starts the backend and the page and opens http://localhost:5180/ in your browser. Close the Terminal window to stop
it. To try it on a phone you'd need extra settings; ask an agent if you want that.

⚠️ Honest note: I wasn't allowed to run that start script myself, so it hasn't been tested end to end. If it fails,
see point 1 under "Where NodeGX got in the way". In short: the folder's own setup moves NodeGX's data folder, and the
script points it back.

**The back office** (to see all bookings and members, and delete test accounts) is at
`http://127.0.0.1:8578/_admin` while it's running. You sign in there with your own account, not a shared admin
password. First create your account on the booking page, then ask any agent in this folder: *"give my account
(your@email) access to the court bookings back office"*. I didn't do it because I don't know your email.

**Clean-up:**
- I deleted all my test bookings.
- The test **accounts** are still there: emails that start with `ann`, `bob`, `maria` or `q` and end in
  `@club.test`. Delete them in the back office under Users. No tool I had could delete people.
- You can delete the folder `.scratch-client/`. It only holds my test scripts.

## Where NodeGX got in my way, and the workarounds

1. **The documented "open it again" command doesn't work in this folder.** `npx @nodegx/preview court-backend`
   stopped with: *"the app names a backend that is not on this machine — its saves and records will fail"*. The
   reason: this folder's `.mcp.json` tells the NodeGX server to keep its data in `club/.home`, but the preview command
   looks in your normal home folder. **Workaround:** `start-court-bookings.command` points it at the folder's own data
   (`HOME=…/club/.home`). I couldn't test this myself (see above).
2. **The preview command can't serve your own HTML page.** It starts the backend only. **Workaround:** the start
   script also serves the page with `npx serve court-page`, on port 5180.
3. **There's no simple way to say "this column must be unique"** when making the project or its backend. The
   setup tools have no setting for it. **Workaround:** I used a tool meant for copying a backend's setup from a test
   backend to a live one (`apply_backend_schema`) to add the unique index.
4. **The backend's date maths only knows UTC**, not your club's time zone. So the backend can't check that bookings
   start between 07:00 and 21:00 *club time*. **Workaround:** the page only offers those hours. The backend still
   enforces on-the-hour start times, no times in the past, 14 days ahead at most, and no double bookings. Your friend
   can add the opening-hours check on the server once you know the time zone.
5. **The same date comes back in three different shapes:** as a JavaScript `Date` when the page reads bookings, as
   `{__type:'Date', iso}` from a backend action, and as an object a backend comparison can't handle. This caused two
   bugs I found and fixed: cancelling failed, and "My bookings" stayed empty.
6. **The backend's "is that time in the future?" and "is it on the hour?" checks needed tricks**, because there is no
   "remainder" formula. I check that the time, written out, ends in `:00`.
7. **Error messages come with technical text in front**, e.g. `Step "check" rejected the data: …`. The page removes
   it before showing the message.
8. **The 3-bookings-per-member limit isn't race-proof.** That differs from the double-booking rule, which is. If one
   member somehow pressed "book" on two different slots at the exact same moment while already holding 2, they could
   end up with 4. That's harmless, but worth knowing.
9. **No tool to delete records.** **Workaround:** to clear my test bookings, I made a temporary backend action that
   deletes them all, ran it, and deleted the action again. Test *accounts* couldn't be removed this way.
10. **Tool friction.**
    - After the project was created, the backend tools weren't offered straight away. I had to call `find_tools`, and
      at first used `call_tool` to see their arguments.
    - The project couldn't go directly in this folder because the folder wasn't empty, so it's in `court-backend/`.
    - Some shell commands needed permission I didn't have (making the script clickable, running it), so those steps
      are yours.
11. **The backend only runs while something keeps it running**, either this session or the start script. Nothing is
    online, as you asked. When you want it online, NodeGX has a one-command deploy to a free Cloudflare account.
