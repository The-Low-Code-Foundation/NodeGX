# Asteroid Dodge: report

## What I built

**A three.js game.** You fly a small ship through an asteroid field, seen from behind. Steer with the arrow keys or W A S D. Rocks come at you faster and faster. A red ring shows where each rock will cross your path, which makes the depth easier to judge. Every second you survive is worth 10 points. One hit ends the game.

**Accounts.** You make an account with a player name and a password, then log in. The game remembers you on this computer until you sign out.

**Best score and a top-ten board.** Your best score is kept on the backend. The menu and the "Hit!" screen both show the top ten, with your own row highlighted. Anyone can read the board. Nobody can write to it directly.

**Fake scores are refused.** The browser never sends a score. Here is what happens instead:

1. When you press Play, the server picks a random "seed" (it decides where every rock comes from) and notes the time. It keeps both in a hidden `Run` row that players can't read or change.
2. When you're hit, the game sends only that run's id and your key presses.
3. The server replays the whole game itself, using the same rules file the browser runs, and works out the score. It refuses the game if:
   - the key presses don't end in a crash;
   - the game kept going after a crash;
   - the run was started by someone else;
   - the run was already scored;
   - the game claims to have lasted longer than the time since Play was pressed.
4. Only then does the server write your best score. The `Score` table is locked to everyone except that server function.

I tested all of this against the real backend, signed in as two players, with 15 checks. They include sending made-up key presses, a game worked out offline and sent instantly, finishing another player's game, finishing the same game twice, and writing, changing or deleting a board row directly. Every attempt was refused, and honest games scored exactly what the server worked out. A headless Chrome drive at a Retina window size also passed. It made an account, played, got hit, and checked the server's verdict and the board. I looked at each screenshot as well.

**What it can't stop.** Someone who writes a bot that really plays the game in real time could still post a good score. A score can't be faked without actually surviving that long.

**Where things are**
- `game/`: the game, one page that opens by itself.
  - `index.html` + `game.js`: the page and its bundled code. Double-click `index.html` to open it. No web server is needed.
  - `src/sim.js`: the game's rules (draws nothing).
  - `src/main.js`: the 3D world, menus and server calls.
  - `scripts/`: the start script and the checks (`test-sim.mjs`, `test-backend.mjs`, `drive.mjs`).
- `backend/`: the NodeGX project, with no pages: tables, rules and two cloud functions.
  - `Cloud Functions/Start Run`: picks the seed and notes the time.
  - `Cloud Functions/Finish Run`: replays the game and keeps your best score.

## How to open it again

The backend is running right now at http://127.0.0.1:8579, so you can try the game straight away: double-click `game/index.html`.

The backend stops when this session ends. To start it another day:

1. Open Terminal.
2. Run this, then leave the window open while you play:
   ```
   cd "/private/tmp/claude-501/s/500822332697/scratchpad/lab-w3/lab/asteroids"
   node game/scripts/start-backend.mjs
   ```
   It starts the backend and opens the game in your browser once the backend is ready.
3. Press Ctrl+C in that window to stop it.

There is also `Start Asteroid Dodge.command`, which does the same thing on a double-click. Before it will run, it needs one command in Terminal (I wasn't allowed to run it myself): `chmod +x "Start Asteroid Dodge.command"`.

**Back office.** http://127.0.0.1:8579/_admin is where you can see accounts and scores and delete rows. You sign in there with your own account. That account has to be given back-office access once (ask me, or a future session: `set_backoffice_access`).

**Test rows on the board.** My test players are already on the board: names starting `ada_`, `bob_` and `pilot_`. NodeGX's tools have no way to delete a record, so they are still there. Delete them in the back office.

**Folder note.** The scratch folder `.vendor-install/` (where I downloaded three.js and the NodeGX client) can be deleted. I wasn't allowed to delete it myself.

## Defaults I chose without asking

- Desktop keyboard only, with no phone controls.
- Sign-in with a player name and a password. There's no email and no guest play.
- You must sign in before playing.
- Scoring is 10 points per second survived, with no power-ups and no shooting. One hit ends the game.
- A game can last at most 20 minutes.
- Each player can start or finish a game at most 30 times a minute.
- The board shows each player once (their best score), top ten.
- No sound.

## Where NodeGX got in my way, and the workarounds

1. **The unique rule was dropped at creation.** `create_project` accepted "one score row per player" (`unique: ["player"]`), but the backend skipped it with only a warning: you can't index a column that nothing has written yet. I made the index by calling `provision_backend` again after data existed.
2. **Columns listed twice.** That second `provision_backend` call wrote every Score column twice into `backend/nodegx.project.json`, once with lower-case types and once capitalised. It seems harmless. The project's instructions say not to hand-edit those files, so I left it.
3. **The function name isn't the obvious one.** The client must call `'Cloud Functions/Start Run'`, not `'Start Run'`. That is the folder path without the hidden `#__cloud__/` prefix, which the tool made me add when creating it. Nothing told me the name to call; I found it by probing the backend.
4. **New functions are locked without saying so.** The first call answered "Permission denied" until I gave signed-in players permission with `set_function_permissions`. The deploy tool reported success and didn't mention it.
5. **No server-side code in workflows.** Backend workflows (the recommended way to write server logic) have no step that can run code, so a workflow can't replay a game. I used a cloud function with a JavaScript node instead.
6. **The game's rules are copied by hand.** Cloud functions can't load script files ("Script files don't run in cloud functions yet"), so the rules are pasted into the Finish Run function. `game/scripts/cloud-script.mjs` builds that pasted script from `sim.js`, and `--check` fails if the two ever differ. Changing the rules means: edit `sim.js`, paste the new script through the NodeGX server, deploy.
7. **The backend lives under a hidden home folder.** The NodeGX server ran with its home folder set to `./.home`, so the backend and all its data live under `.home/.noodl/backends`. The documented reopen command (`npx @nodegx/preview backend`) can't find them from a normal Terminal. `start-backend.mjs` points it at the right place. I tested this by stopping the session's backend and starting it this way: same address, data intact, all checks pass.
8. **Tool calls had to be routed by hand.** Many tools appeared only after `find_tools`, and some had to go through `call_tool`. `deploy_cloud_functions` refused to run through `call_tool` and had to be loaded and called directly.
9. **Unchecked settings.** The settings I used to make the function's inputs required and typed weren't checked by the validator (it said "unverified"). I tested the function's real behaviour over HTTP instead.
10. **No record deletion.** The backend tools can't delete records, so test rows can only be removed in the back office (see above).
11. **No screens for the menus.** NodeGX doesn't host this game's menus. The rules say a moving 3D world is plain code in its own folder, so the sign-in, menu and board are plain HTML in `game/`. They talk to the NodeGX backend through `@nodegx/client`. They could be moved into NodeGX later and exported into the game folder, if you want to edit them visually.
