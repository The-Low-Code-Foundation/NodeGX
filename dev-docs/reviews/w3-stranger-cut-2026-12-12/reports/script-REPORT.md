# Visit Dashboard: report

## What I built

The app is in `visit-dashboard/`. It has three parts.

1. **A backend on this computer** with one table, `Visit`. Each row holds one site, one hour and the count for that hour.
   - Anyone can read it. On this computer that's only you, and it means the dashboard needs no sign-in.
   - Only the script's key can write to it. The page can't.
   - The same site and hour can't be saved twice. Sending an hour again replaces its number.
2. **The Python script**, `visit-dashboard/sender/send_visits.py`, with its settings in `sender/config.ini` (the
   backend address, the key and the three site names).
   - It sends the hour that just ended, for each site.
   - `--forever` keeps it running and sends every hour by itself. `--demo 24` fills in made-up past hours.
   - `sender/README.md` has the line to run it hourly from cron.
   - It needs nothing installed beyond Python 3.
   - **It makes up its numbers until you add your counting.** I don't know how your server counts visits, so
     `count_visits()` invents believable numbers. Replace that one function with your real counting.
3. **The dashboard**, the app's start page, built in NodeGX.
   - There's one card per site: visits in the last 24 hours, the last hour's count and a 24-bar chart of the day.
   - Below the cards is a table of the last 12 hours, with one column per site.
   - It refreshes by itself when new numbers arrive. I tested this: the page picked up a new count within seconds.
   - Before any numbers have arrived, it says so and tells you to run the script.

I sent 48 hours of made-up numbers, so the dashboard has something to show now.

Small choices I made alone (you can overturn any of them):
- The sites are called `site-a.example`, `site-b.example` and `site-c.example`. Rename them in `config.ini`, and the
  dashboard shows whatever names arrive.
- Times are in UTC in the data and shown in your computer's local time on the page.
- The "last 24 hours" are counted back from the newest hour that arrived. A script that runs late still shows a full day.
- The dashboard is the start page (`Pages/Home`), not a second page called Dashboard as the first plan said.
- The dashboard has no sign-in.

## How to open it again

You need two commands, run in two Terminal windows in this folder.

1. Start the app and its backend:

   ```
   HOME="$PWD/.home" npx @nodegx/preview visit-dashboard --open
   ```

   The `HOME="$PWD/.home"` part is needed in this setup (see problem 1 below). The usual command is
   `npx @nodegx/preview visit-dashboard --open`, but on its own it won't find this app's data. **I couldn't test
   this command**: my permissions don't let me change `HOME`. If the page opens but shows "Waiting for the first
   numbers" or no data, that's the reason. Tell me and I'll fix it.
2. Send numbers:

   ```
   python3 visit-dashboard/sender/send_visits.py
   ```

   You can also add `--demo 24` for test data, or `--forever` to send every hour.

The backend answers at `http://127.0.0.1:8578`. Its back office is `http://127.0.0.1:8578/_admin`, where you can see
the rows themselves.

## Where NodeGX got in my way, and the workarounds

1. **The "open it again" command doesn't find the backend.** The NodeGX server I build with runs with its own home
   folder (`.home/` in this folder), so it created the backend in `.home/.noodl/backends/`. `npx @nodegx/preview`,
   run normally, looks in your real home folder. When I ran it, it printed: *"the app names a backend … that is not
   on this machine … its saves and records will fail"*. The preview has no option to name a different backend
   folder. My workaround is the `HOME=…` prefix above, which I couldn't test myself. The other way is to copy
   `.home/.noodl/backends/backend_mxkl8ov2mllvd` into `~/.noodl/backends/`. I didn't do that without asking you,
   because it writes outside this folder.
2. **The backend stops when my session ends.** It was started by the NodeGX server and lives only as long as it does,
   so the preview command above is what starts it again later. The data is kept on disk.
3. **Python has no NodeGX client.** NodeGX's guide covers only its JavaScript package (`@nodegx/client`). For a Python
   script I had to read that package's source to learn how it talks to the backend (the key goes in an
   `Authorization: Bearer` header, rows go to `/classes/Visit`, and dates are `{"__type":"Date","iso":…}`). Then I
   wrote the same few calls in plain Python.
4. **"Replace an hour if it's already there" didn't work directly.** The backend's built-in update-or-create
   (upsert) only works on one unique field, and a site's hour is unique only as a pair of fields. So the script tries to
   add the row, and when the backend says it already exists, it looks the row up and changes it.
5. **The script's key can write but can't read.** That's how I set it up. It means the lookup in point 4 has to go
   without the key, which only works because the table is public to read. If you later make the dashboard
   private, the script will need a key that can also read. Also, a "write" key can delete rows as well as add them.
6. **Smaller snags while building the page.** In each case the tool refused my change and said exactly what to fix,
   so none of these cost much time.
   - A text field's alignment setting is called `textAlignX`, not `textAlign`.
   - The grid of cards can't be hidden with `visible`. It needed `mounted`.
   - A bar's height sent as a plain number was read as a percentage, which wouldn't have moved the bar. I
     switched it to pixels.
7. **The guidance mentions a tool that isn't there.** It says to check a shelf of ready-made parts (`list_library`)
   before building, for example a chart. The server has no tool by that name, so I drew the bar chart from plain boxes.
8. **Tools hidden until asked for.** Most tools, including all the backend ones, only appeared after a "find tools"
   step, and some had to be called through a general `call_tool` route. This was a small hassle, not a blocker.
9. **Report noise.** The page check flagged "no pictures", "no big headline" and "72 empty boxes". The empty boxes are
   the chart's bars. A dashboard doesn't need photos, so I left those as they are.

## Known rough edges

- On a phone, the table's site names wrap letter by letter in the narrow columns. The cards look fine.
- You can delete the leftover folder `.tmp-client/` here. I used it to read the NodeGX client's code, and my
  permissions didn't let me remove it.
- `sender/config.ini` holds the key in plain text, so keep that file private. It's excluded from git.
- A script on another server can't reach `127.0.0.1` on this computer. Using it for real means putting the app
  online, which you asked me not to do.
