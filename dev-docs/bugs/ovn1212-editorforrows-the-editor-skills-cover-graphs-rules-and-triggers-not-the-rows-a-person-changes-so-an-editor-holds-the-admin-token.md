---
id: OVN1212-EDITORFORROWS
title: Asked for "a little editor for the one thing I change" (the word list), the agent found the editor skills cover the graph (`@nodegx/project-contract`) and the backend's rules and triggers (`@nodegx/backend-kit`), not the app's own rows; it built a server that reads the admin token from the backend's `secrets.json`, where a one-table key (`classes:Word:*`, audit item 10) would do
status: fixed
severity: medium
kit: create-nodegx
area: create-nodegx / skills `nodegx-your-own-editor`, `nodegx-your-own-backend-editor` ("The admin credential stays in your server")
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
commit: 936202ecb
regression: packages/create-nodegx/test/create.test.js "P127 BKO-009: the folder gets the backend editor brief"
---

What a person sees: an editor that works (add, remove, the game beside it). Its server holds the key that opens
every row and rule of the backend, read from `.home/.noodl/backends/<id>/secrets.json`. Its REPORT (point 15): "There's
no table editor to build on. NodeGX's kit for backend editors covers rules, triggers and 'who can see what', not adding
or removing rows. The editor therefore uses the backend's own row endpoints (`/api/Word`) with the admin key".

Measured (2026-12-12, the game round's second sitting; graded in headless Chrome: add two words (one mixed case), a
bad word and a duplicate skipped with reasons, remove one, the game in a frame: 4/4). It read both editor skills and
never the made-editor example: right for a list of words, which is data, not a graph. The back office already edits
rows (`/_admin`), and n6's one-collection key is the least credential for this job; neither skill names either.

Fix (not done): one paragraph in `nodegx-your-own-backend-editor`, "an editor for the rows of one table: a key for
that table only (`create_backend_api_key` with `classes:<Table>:*`), never the admin credential; or send the person
to the back office's table". Graded with the editor's own add/remove against such a key.

**Fixed in part in n9-final-stranger (936202ecb, 2026-12-12), the one-line skill fix the task allowed.** The backend-editor
skill now says an editor of one table's rows holds a `classes:<Table>:*` key. Not done: sending the person to the back
office's own table, and a stranger re-run to see an editor take the key.
