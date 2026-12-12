# Five Letters — report

## What I built

A NodeGX app in `./word-game`, with its own backend running on this computer. Nothing is online.

**Playing.** You guess the hidden five-letter word in six tries. You can type on the computer keyboard or tap the on-screen keyboard. After each guess the tiles turn:

- **green** for a right letter in the right place;
- **amber** for a letter that is in the word but somewhere else;
- **grey** for a letter that isn't in the word.

The keyboard keys take the same colours. Repeated letters are marked correctly. For example, SHEET against WRIST gives one amber S, a green T, and grey for both Es. A word that isn't in the list is refused without using up a try.

**Starting straight away.** The first time someone opens the game, it quietly gives them a guest account and a random leaderboard name such as "Swift Wren 49". There's no sign-up screen. Their games are saved on the backend, so if they close the browser and come back another day, the game they were in the middle of is still there.

**Keeping progress.** On the Account page, a guest can enter an email and a password. That turns the guest account into a real account. It is the same account, so every game, point and streak stays where it was. After that they can sign in with the email on any device. They can also change their leaderboard name and sign out.

**Leaderboard.** The 20 best players, ranked by points. A win scores 7 minus the number of tries (6 points on the first try, down to 1 on the sixth); a loss scores 0. Ties go to the player with more wins, and equal players share a rank. Your own row is highlighted, and the page tells you your rank.

**Fair play.** All the rules run on the backend: choosing the word, checking guesses, colouring, scoring and the leaderboard. The hidden word only reaches the browser once a game is over. Players can't read the games table or write their own scores; I checked both, and both are refused. One email can't be taken by two accounts.

**Pages:** Play (the start page), Leaderboard, Account. It works on a phone-sized screen with no sideways scrolling.

### Choices I made without asking (change any of them)

1. **Scoring:** a win is worth 7 minus the tries used, a loss 0, ties are broken by number of wins.
2. **Word:** each game picks its own random word, and you don't get the same answer twice until you've seen them all. There is no shared "word of the day".
3. **Words:** 590 common words can be answers, and 2,148 words in total are accepted as guesses. I wrote the list myself, so a few real words will be refused.
4. **Names:** guests get a random "Adjective Animal 00" name, which they can change on the Account page (2–20 characters).
5. **Passwords:** at least 8 characters. There is no "forgot password", because sending emails needs a mail server and nothing is online.
6. **Colours:** green #538d4e, amber #c9a227, grey #787c7e. They are named design tokens (`--tile-hit`, `--tile-near`, `--tile-miss`), so each can be changed in one place.
7. **Signing out** brings back this browser's guest. If the guest was turned into a real account, a new guest is created instead.

### What I tested

- **Backend, over HTTP:** `checks/backend-check.mjs`, 19 checks, all passed. They cover guest sign-up, carrying on a game, refusing non-words, finishing a game, the totals, the leaderboard, players being locked out of the tables, keeping progress on the same account, signing in with the email, and refusing a second claim on the same email.
- **A win:** solved on the second try, which gave 5 points, streak 1 and "Magnificent! +5 points".
- **In a real (headless) browser, starting from the start page,** one 52-step run with no errors: play a whole game, save the progress with an email, reload, view the leaderboard, sign out, sign back in with the email, and the game and totals are back. I also tested a bad email and a too-short name (both refused), then the retries, which worked.
- **Phone size** (390 × 844): checked in screenshots.
- **Not tested by me:** a real person's hands. I typed on the computer keyboard by sending key events from a script, because the test driver can't press letter keys. Also not tested: the launcher below, because I wasn't allowed to run it from here (see problem 1).
- **Test data:** I deleted all test players, games and accounts, so the leaderboard starts empty.

## How to open it again

In Finder, open the folder this report is in and double-click **`open-five-letters.command`**. If macOS says it can't run it, open Terminal in this folder and type:

```
zsh open-five-letters.command
```

That runs `NODEGX_BACKENDS_DIR="$PWD/.home/.noodl/backends" npx @nodegx/preview word-game --open`. It starts the game's backend and opens the game in your browser. Close the Terminal window to stop it. Your players and games are kept between runs in `.home/.noodl/backends/`.

To try it on a phone on the same Wi-Fi, add `--host 0.0.0.0` to that line and open the address it prints on the phone.

## Your word editor

A page of your own where you see the words the game hides, add some, remove some, and play the game right beside them. You don't need me to change the list.

**To open it:** in Finder, double-click **`open-word-editor.command`** (or type `zsh open-word-editor.command` in Terminal, in this folder). It starts the game and its backend too, so you don't need the other launcher at the same time. It opens at http://127.0.0.1:4590 in your browser. Close the Terminal window to stop the editor and the game.

**What you can do on the page:**
- **Add words:** type one or several (for example `lemon bagel crisp`) and press Add. A word must be five letters a–z; anything else, or a word already on the list, is skipped and the page says why.
- **Remove a word:** press the × beside it. There's a search box for long lists.
- **Start from the built-in words:** while your list is empty, the game uses its own 590 words. The button "Start from the game's built-in words" copies them in, so you can trim from there.
- **See the game:** it runs on the right. A game already started keeps its word, so finish it (or press Play again) to get a word from your list.

Words on your list can always be guessed, even unusual ones. Players can also guess the game's 2,148 everyday words. Your list is kept on the backend in a table called `Word`, which players can neither read nor change (I tested both: refused).

**⚠️ One step is still missing before the game uses your list.** The game's rules run on its backend. I changed the rules to pick from your list, and checked the change offline, but the backend still runs the version I deployed earlier. Partway through this session, the NodeGX tools stopped being available to me. Without them I can't push the change: I checked, and the running game still refuses a word that is only on your list. Until it's pushed, the editor saves your list but the game keeps using its built-in words. **To finish it:** type `/mcp` in Claude Code and reconnect the `nodegx` server (or start a new session in this folder), then ask me to "deploy the word editor change". It's one step, and I'll test it afterwards.

What I tested on the editor:
- Adding words, including mixed case, a duplicate and bad words.
- Removing a word.
- The built-in copy being refused while the list has words.
- A player being refused when reading or adding to the list.

All passed, and the list was left empty. I couldn't take screenshots this time: running Chrome needs your approval, so the page's look is unchecked by eye. I did check that its script parses, that every element it uses exists, and that the game is allowed inside its frame.

## Where NodeGX got in my way, and the workarounds

1. **The everyday "open it" command didn't find the backend.** This folder's NodeGX server keeps its backends in `./.home/` (set in `.mcp.json`), but `npx @nodegx/preview word-game --open` in a normal terminal looks in your own home folder. It said "the app names a backend that is not on this machine — its saves and records will fail". The preview has an undocumented setting, `NODEGX_BACKENDS_DIR`, which I found in its code. Both launchers use it. The word editor starts the game this same way, and that worked here: "started the app's backend". `--no-backend` doesn't help, because the page still calls its own `/__backend` address and nothing answers there.
2. **No guest sign-in is built in.** NodeGX has sign-up, log-in, magic link and Google/GitHub sign-in, but no "play now, account later" option. I built it myself. A guest is an ordinary account with a random name and password, kept in the browser's storage.
3. **The browser can't set a password.** The "Set User Properties" node deliberately leaves the password out. Turning a guest into a real account therefore needs a server function using the "Update User" node. That function checks that the caller is changing only their own account.
4. **Changing the password signed the player out in a way the app couldn't recover from.** The backend ends every session when the password changes. The browser kept the dead session and sent it with every request, so the Log In node failed with "Invalid session token" — and so did the Log Out node. The workaround is a small script that removes the stale session from the browser's storage, then signs in again. On top of that, the browser call `Noodl.Users.logIn(email, password)` fails as "Invalid username/password" unless it's written as `logIn({ username, password })`. This took the most time.
5. **Server functions can't use shared script files**, so the 2,148-word list lives inside the Play function. It can only be edited as code. (Your own list of answers now lives in the backend instead; see "Your word editor".)
6. **Naming surprises in nodes:**
   - the Cloud Function node's success signal is `done` (renamed from `success` in August 2026);
   - the Log Out node's trigger input is called `login`;
   - Text has `textAlignX`, not `textAlign`, and no padding;
   - Group has no `cursor` setting (I used its style text);
   - the server's parameter lists must be one comma-separated piece of text, not a list.

   Each refusal said exactly what to fix, which helped. But a refusal rejects the whole write, so on large pages I had to resend everything (three times on the Play page).
7. **Colours that animate fooled my checks.** The tile colour switcher fades between colours, so reading a tile right after a guess still showed the old colour. I spent a while chasing a bug that wasn't there.
8. **The built-in double-tap guard swallowed a quick retry.** A second press within half a second of a failed save is ignored. A person won't hit this, but my automated retry did.
9. **The test driver's limits:** it can't press letter keys, it matches text by what's on screen (so "ENTER", not "Enter"), and its "wait" accepted a pending promise as true, so my first pause didn't actually pause.
10. **No tool to delete records or accounts.** The backend tools can add or change rows but not delete them, and they refuse to show accounts. To clear my test data I wrote a temporary server function, ran it once, then deleted it and redeployed.
11. **Much of the logic isn't editable in NodeGX Studio.** The game rules, the board builder, the typing and the guest sign-in are Function (code) nodes, and the colours use States nodes. Studio shows what these produce but doesn't edit them; NodeGX rates the project about 82% "explained without code". If you want to tweak something (the word list, the scoring, the colours), I could build you a small editor for it. Or you can download the NodeGX editor to get full access and connect me as an MCP so I can guide you — it's easy and I'll walk you through every step.
12. **While I was connected, the backend was run by my NodeGX session** and stops when the session ends. That's fine, because the launcher starts it again from the same saved data.

### While building the word editor

13. **The NodeGX tools disappeared mid-session.** After the game was done, the `nodegx` server's tools were no longer available to me. Without them there's no way to deploy server functions. The backend only runs a deployed bundle and doesn't read the project folder when it starts, and NodeGX's editor guides say an editor of your own has no deploy. So the game change is saved and checked offline, but it isn't live (see the warning above). I didn't build my own deploy from NodeGX's internals, because the server's instructions say not to run its tools outside the AI coder.
14. **Its backend stopped along with the tools,** because it belonged to that session. The word editor now starts the game and backend itself, so it doesn't depend on me.
15. **There's no table editor to build on.** NodeGX's kit for backend editors covers rules, triggers and "who can see what", not adding or removing rows. The editor therefore uses the backend's own row endpoints (`/api/Word`) with the admin key, which stays inside the editor's server and never reaches the page, as the kit advises. The kit's pass/fail suite grades rules and triggers, which this editor doesn't change, so it doesn't apply here.
16. **Words had to move out of the code.** Your list used to be text inside the Play function, which only an agent could change and redeploy. Now it's rows in a `Word` table that the game reads at the start of each new game. That's why the editor needs no deploy, once the one-time change above is live.
17. **Approvals:** commands that set a setting before running (like the launchers) and starting Chrome both need your approval, which I can't get while working unattended. The two launchers are written for you to run. The editor itself starts the game the same way, and I ran that.

The test runs left two unused test accounts on the backend. Neither finished a game, so neither appears on the leaderboard.

## Files

- `word-game/` — the app (pages, components, server functions). `word-game/docs/` has the brief, `LEARNINGS.md` (each surprise in one line) and `NEXT.md` (where to pick up).
- `open-five-letters.command` — opens the game with its backend.
- `open-word-editor.command` and `word-editor/` — your word editor (a small server and one page; nothing to install).
- `checks/` — my test scripts (`backend-check.mjs` creates test players when run).
