# Candle Shop: report

## What I built

A back office for your candle shop, built as a NodeGX app with its own backend (its database and server). It runs only on this computer; nothing is online. It's in the folder `candle-shop/`.

**Sign in page.** You sign in with your email and password. The first time, type an email and a password and press **Create my shop account**.

**Products.** Add a candle with its name, price and how many you have. Every candle has a card where you can change the name, the price, the stock count and whether it's for sale, then press **Save changes**.

**Sales.** Record what sold: pick the candle, say how many and the day (today is filled in). Recording a sale takes that many off the candle's stock. Below the form is a list of your 50 most recent sales.

**Price suggestions.**
- **Every Monday at 8:00** the backend looks at the last 7 days of sales and writes suggestions. If the computer is off at that time, the review runs once the next time the app is started.
- Each suggestion shows the candle, the current price, the suggested price and the reason, for example: "Sold 12 in the last 7 days, which is strong demand. A 10% rise is suggested."
- For each one you can:
  - **Approve this price** as suggested;
  - **change the number first**, then approve;
  - **Reject** it.
- **Only an approval changes a price.** The weekly review itself can't change prices. Only the server's "Decide Suggestion" function writes a price, and only when you approve. A suggestion that's already been decided is refused, so a double click can't apply it twice.
- **Run this week's review now** runs the review whenever you like.
- **Decided** lists your past decisions, for example: "Approved: 12.00 → 13.50 (suggested 13.00)".

**The pricing rules I chose** (you didn't specify any, so you can change them):
- 10 or more sold in 7 days: suggest **+10%**.
- 3 or fewer left and 5 or more sold: suggest **+5%**.
- No sales in 7 days with 5 or more in stock: suggest **−10%**. Candles added in the last 7 days are skipped for this rule.
- Prices are rounded to the nearest 0.50 and never go below 1.00.
- A candle that already had a suggestion in the last 6 days is left alone, so running the review twice never asks the same question twice.

The rules are numbers at the top of the "Weekly Price Review" function. Ask me to change them.

**What I tested by driving the app like a person would** (on desktop and phone size): creating an account, a wrong password, adding and editing candles, recording sales (stock went down correctly), running the review, rejecting one suggestion, changing the price on another and approving it, and running the review again. After all that, the prices were correct: the rejected candle kept 18.00, and the approved one became 13.50, the number I typed rather than the suggested 13.00. I also checked:
- signing out;
- that someone who isn't signed in can't read your products or call the decision function;
- that a page can't edit a suggestion directly;
- that the Monday schedule really runs the review.

**There's a demo account with sample data:** `demo@candleshop.local`, password `demo-candles-2026`. It has 3 candles, 2 sales and 2 decided suggestions. Your own account starts empty.

## How to open it again

In a terminal, in this folder (`shop`), run:

```
npx @nodegx/preview candle-shop --open
```

That starts the app's backend and opens the app in your browser. Run the same command any other day to open it again. To try it on your phone on the same Wi‑Fi, add `--host 0.0.0.0` and open the address it prints on the phone.

**Keep it running for Monday's review.** The weekly review only happens while the app is running. If it was off on Monday at 8:00, the review runs once as soon as you start it again.

## Not finished: please read

1. **Use one account for the shop.** The review runs on the server and looks at every account's candles. Suggestions can be seen by every signed-in account. That's fine with one account, which is how the app is meant to be used, but if you make your own account next to the demo one, you'll also see the demo account's suggestions and could decide them. I'd planned the fix (each suggestion visible only to the owner of its candle, and decisions refused for anyone else), but my session was interrupted before I could apply it. The NodeGX tools weren't available afterwards, and the project's rules say not to hand-edit the app's files. Until it's fixed: either use only the demo account, or use only your own account and ask me to remove the demo data. It's the first thing to do next time.
2. **Anyone on this computer can create an account.** I left this open so you can make yours. It only matters if the app is ever put online, and NodeGX refuses to put it online like this anyway.
3. **I couldn't start the app for you.** Starting it needs your approval in this session and wasn't approved, so please run the command above.
4. **My test screenshots are in `candle-shop/.shots/`.** You can delete that folder.

## Where NodeGX got in my way, and what I did about it

- **The tools disappeared mid-build.** After the session was interrupted, the NodeGX server's tools were no longer available. That's why item 1 above isn't fixed. The project's rules forbid editing the component files by hand, so I couldn't work around it.
- **Pages can't point at each other before they exist.** The top bar's links to Products, Sales and Suggestions were refused because those pages didn't exist yet. I built everything as one plan and wrote it all at once.
- **Small parameter refusals that cost a round each:**
  - `runOnChange-run` doesn't exist;
  - `textAlign` is called `textAlignX`;
  - `alignItems: baseline` isn't allowed;
  - the icon node is `net.noodl.visual.icon`, not `Icon`.

  Each refusal said exactly what to fix, but every retry meant re-sending the whole page.
- **The docs and the validator disagree.** The official example for calling a server function says the result arrives on `success`. The validator says that output was renamed `done` in August 2026.
- **Hiding something didn't remove its space.** "Visible" leaves an empty gap where the hidden part was. I switched the empty-state boxes and the sign-in/signed-in panels to "mounted", which removes them properly.
- **The preview's own test render pointed at the wrong backend port.** It reported connection errors there, so I used the real backend through `drive_page` instead.
- **The test driver can't pick from a dropdown, and many fields were hard to target.** I selected candles with a small script, and added placeholders to the product card's fields so they could be found.
- **Two quick taps on Add count as one.** NodeGX ignores a second press on a save button for half a second. It's a sensible guard, but it made one of my fast automated tests look like a bug. A person won't run into it.
- **One step needed a built-in feature I couldn't find in the guidance.** Saving several suggestions at once from the server needed the `Noodl.Records` script functions. I found how to use them by reading the installed package's type file.
- **The required "propose / approve" workflow step didn't fit.** NodeGX has a built-in approval step with its own inbox. It can't run once per item in a list, and its inbox isn't a page in your app. So I built the approvals as the app's own Suggestions page instead, which keeps the reason and the history where you look after your candles.
- **The colour preset clashed.** The "soft" preset made the panels lavender, which I changed to a warm cream to suit candles.
