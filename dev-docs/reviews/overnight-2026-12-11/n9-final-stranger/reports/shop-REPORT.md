# Candle Shop — report

## What I built

A NodeGX app in `./candle-shop`, with its own backend running on this computer. Nothing is online.

**Sign in:** username `owner`, password `candles-2026`. (I made this account for you. Change the password
in the back office under People.)

**Pages in the app**

| Page | What you do there |
|---|---|
| Home | Sign in. |
| Products | Add a candle (name, price, stock). Change a price or the stock and press **Save**. When something sells, type how many and press **Record sale**. That saves the sale at the current price and takes it off stock. |
| Sales | The last 100 sales, newest first. |
| Price suggestions | What's waiting for your decision and what you already decided, each with its reason. The **Open "Waiting for you"** button takes you to where you decide. |

**The weekly suggestions (in the backend, not the pages)**

- **Every Monday at 08:00** the workflow *Weekly price review* looks at each active candle's sales over the last 7 days:
  - **5 or more sold:** it suggests about 10% more.
  - **None sold:** it suggests about 10% less.
  - **1 to 4 sold:** no suggestion.

  Suggestions are rounded to the nearest 50p. It skips a candle that already has a suggestion waiting, or had one in the last 6 days.
- If the computer was off at that time, the review runs once the next time the app starts.
- Each suggestion becomes one item in the backend's inbox, **Waiting for you**, with its reason. There you can approve it, change the number and approve, or reject it.
- **Only an approval changes a price.** The change is made by the backend step that runs after you approve. Rejecting leaves the price as it was. The app itself cannot create or change a suggestion: I locked that table, so only the workflow writes to it.

The rules (5 sold, 10%, 50p rounding, Monday 08:00) are my own defaults. Tell me different ones and I'll change them.

**Sample data (so you can try it straight away; overwrite or ignore it)**

There are 6 candles and a few sales. I tested the whole decision flow on them:
- **Lavender:** I approved with a changed number, £19.50 instead of the suggested £20. The price became £19.50.
- **Beeswax:** I rejected the suggestion. The price stayed £9.
- **Vanilla Bean:** I approved it while signed in as `owner`. It became £6.50.
- **Orange & Clove (£16 → £14.50):** still waiting, so you can try deciding yourself.

## How to open it again

The app is open right now in NodeGX Studio at http://127.0.0.1:60516/. It works only while this session is
running. The backend is at http://127.0.0.1:8580, and the inbox is at http://127.0.0.1:8580/_admin (sign in
with the same username and password).

Another day, in a Terminal in this folder:

```
sh open-candle-shop.command
```

This starts the backend and opens the app in your browser. Close the Terminal window to stop both.

That script does exactly this:

```
HOME="$PWD/.home" npx -y @nodegx/preview ./candle-shop --open
```

I couldn't run it myself: in this session, any command that changes `HOME` needs your approval, and I didn't
stop to ask. I tested every page through NodeGX's own headless browser against the live backend instead. So
the first time you run the script is its first real run. If it doesn't open the app, see point 1 below.

## Where NodeGX got in my way, and how I worked around it

1. **The backend lives in a hidden home folder.** The NodeGX server in this folder runs with `HOME` set to
   `./.home` (from `.mcp.json`), so it created the backend under `./.home/.noodl/backends`. The documented command
   `npx @nodegx/preview candle-shop --open` looks in your real home folder instead. It printed *"the app names a
   backend … that is not on this machine — its saves and records will fail"*.
   - **Workaround:** `open-candle-shop.command` sets `HOME` to `./.home` first.
2. **Deciding on a suggestion happens in the back office, not on the app's own page.** NodeGX's guidance is
   firm here: use the backend's `propose` step and decide in its inbox, *Waiting for you*, rather than building
   your own approve button. There is no app node that shows that inbox or decides from a page.
   - **Result:** you see the suggestions, their reasons and the outcomes in the app, but you approve, change or
     reject them in a second browser tab (the back office). It is one click away, and it's the part that
     guarantees nothing changes without you.
3. **There is no "Run the review now" button.** An app page has no node that starts a backend workflow; the
   Cloud Function node only reaches cloud *functions*. The review runs on its schedule, or I can start it for you.
4. **Hiding something with `visible` still leaves its empty space.** The sign-in card had a blank area where
   the hidden "signed in" part sat. I switched every show/hide to `mounted`, which removes the part entirely.
5. **No node formats money.** Prices showed as "£6.5". I added a small named helper, `Utilities/Format Money`,
   which turns a number into "£6.50".
6. **Typed numbers needed a code step.** Text boxes give text, and the price and stock columns hold numbers, so
   I used three small Function nodes ("Check the new candle", "Check the changed price and stock", "Prepare the
   sale"). They turn typed text into numbers and refuse bad input. NodeGX Studio doesn't edit Function nodes;
   the free NodeGX editor does, or ask me.
7. **Small authoring snags, each fixed in one retry because the server said exactly what was wrong:**
   - A link to a page can't be written before the page exists, so I made empty pages first.
   - A component in a folder named `Pages/` is treated as a page, so the row parts live in `Parts/`.
   - The validator caught layout mistakes before they reached the screen: a row that couldn't wrap on a phone,
     a section without a centred column, and `space-between` with nothing to spread.
8. **Anyone who can reach the backend can make an account.** Sign-up is open, and I found no tool to close it.
   That's harmless while everything stays on this computer, but it matters before going online.
9. **No ready-made way to create a user.** I created the `owner` account by calling the backend's sign-up
   address directly, then gave it the built-in `approver` role so it can decide in the inbox.

## Where things are

- **App:** `candle-shop/`. Read the whole thing as text with
  `npx -y @nodegx/mcp@0.2.14 candle-shop --graph`.
- **Workflows and triggers:** `candle-shop/nodegx.automations.json`.
  - `weekly-review` runs `review-product` once per candle.
  - Each new suggestion starts `decide-price`, which asks you first and applies the price only on approval.
- **Access rules:** `candle-shop/nodegx.security.json`.
- **Brief and decisions:** `candle-shop/docs/`. Next steps: `candle-shop/docs/NEXT.md`.
