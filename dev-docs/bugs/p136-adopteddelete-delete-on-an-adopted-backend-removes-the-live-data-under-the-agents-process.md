---
id: P136-ADOPTEDDELETE
title: Delete on a backend the editor adopted removed its live database, admin secret and record from under the agent's running process
status: fixed
commit: 58d29884c
severity: blocker
area: "noodl-editor main `local-backend/BackendManager.js` (`deleteBackend`) and the backends panel's `useLocalBackends` hook"
found: P136, 2026-12-03, round 3 on adopted backends (P136-ADOPTEDDATA had noted it unmeasured)
evidence: packages/noodl-editor/tests-main/local-backend/p136-adopteddelete-delete-and-stop-refuse-an-adopted-backend.test.js
regression: packages/noodl-editor/tests-main/local-backend/p136-adopteddelete-delete-and-stop-refuse-an-adopted-backend.test.js
owner: none
---

**What a person sees.** An agent runs `provision_backend`, then `open_in_editor`. Since P136-EDITORADOPT the
editor adopts that backend and the backends panel shows it Running, with Delete in its menu. Delete, then
"Delete this local backend? All data will be permanently lost", removed `~/.noodl/backends/<id>` whole: the
SQLite database the agent's process had open, its `secrets.json`, its `config.json` and the shared `runtime.json`.
The process kept running with its files gone, and the panel said nothing.

**Measured, 2026-12-03 (HEAD df882d5db).** `deleteBackend` stopped a backend only when it was in
`runningBackends` (children this editor spawned), then ran `fs.rm(<backendsPath>/<id>, { recursive: true })`.
A scratch run against an adopted backend (record in noodl-mcp's shape, liveness faked, `/health` from an in-process
server): `getStatus` running: true → `deleteBackend` resolved `{ deleted: true }` → data dir, database file and
`runtime.json` all gone. The regression spec's three Delete tests: 2 red before the fix (it resolved instead of
refusing), the "still deletes once the agent has stopped it" control green.

No other path removes a backend's data: the only `fs.rm` of a backend dir in the editor's main process is this one
(`workflow-proposals.discardProposal` removes one proposal file; there is no "reset data" action).

**Fix (58d29884c).** With no own child, `deleteBackend` asks `registry.findAdoptable(id)` (live owner with a fresh
heartbeat, live pid, `/health` answering this id). When that holds it throws, code `BACKEND_IN_USE_ELSEWHERE`:
« This backend is in use by another process: an agent (noodl-mcp, process 61000) started it and is still running
it. Stop it there first, then delete it here. » The owner is the one `getStatus` reports. The panel never rendered
the hook's `error`, so `useLocalBackends` now shows a refused Delete or Stop in a toast, without Electron's
"Error invoking remote method" wrapper. A backend nothing answers for deletes as before.

**Not covered.** A backend whose process is alive but fails the adopt verdict (owner dead or heartbeat stale, so an
orphan the next sweep will reap) is still deleted under it, as before. The renderer toast was not driven in the
editor; it is two lines in the hook and was not type-checked by a full editor build.
