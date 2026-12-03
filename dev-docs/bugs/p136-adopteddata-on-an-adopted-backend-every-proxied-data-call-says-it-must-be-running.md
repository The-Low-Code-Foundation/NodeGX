---
id: P136-ADOPTEDDATA
title: On a backend the editor adopted, every proxied data call says "Backend must be running" while the status says it is running
status: fixed
commit: 5449111c1
severity: high
area: "noodl-editor main `local-backend/BackendManager.js` (`requireRunning` and its 19 proxied IPC handlers)"
found: P136, 2026-12-03, follow-up to P136-EDITORADOPT (67f1d3490), whose bug file noted it unmeasured
evidence: packages/noodl-editor/tests-main/local-backend/p136-adopteddata-data-calls-reach-an-adopted-backend.test.js
regression: packages/noodl-editor/tests-main/local-backend/p136-adopteddata-data-calls-reach-an-adopted-backend.test.js
owner: none
---

**What a person sees.** An agent runs `provision_backend` then `open_in_editor`. Since P136-EDITORADOPT the editor
adopts that backend: `backend:status` says running, and the project lifecycle lands in `adopted`. But every handler
that proxies to the backend went through `requireRunning`, which looked only at `runningBackends`, the children THIS
editor spawned. So on the adopted backend:
- the property panel's schema read (`schemahandler.ts` → `backend:getSchema`) failed, so a Record node got no column ports;
- the backend card's "Open backend manager" showed « Could not open the backend manager: Backend must be running to open the backend manager »;
- the lesson grader's row count (`backend:queryRecords`) failed;
- the workflow canvas and trigger toggles (step kinds, read / save / delete / validate / run / cancel a workflow, list / toggle / delete a trigger) failed the same way.

**Measured, 2026-12-03.** The regression spec writes a `runtime.json` in noodl-mcp's shape (owner `noodl-mcp`, fresh
heartbeat), serves the "agent's backend" from an in-process HTTP server, fakes liveness through the registry's
probes, and calls each IPC handler as registered by `setupIPC`. On the unfixed code (HEAD 92c05ad65) all 19 refused
with "Backend must be running to …": `listTriggers`, `open-dashboard`, `export-schema`, `getSchema`,
`getTableSchema`, `createTable`, `addColumn`, `changeColumnType`, `queryRecords`, `update-workflow`,
`setTriggerEnabled`, `deleteTrigger`, `run-workflow-def`, `cancel-workflow-run`, `workflow-step-kinds`,
`get-workflow-def`, `save-workflow-def`, `delete-workflow-def`, `validate-workflow-def` (20 of 24 tests red).

**Fix (5449111c1).** `requireRunning` is async. With no own child, it asks `registry.findAdoptable(id)` (the
P136-EDITORADOPT verdict: owner alive with a fresh heartbeat, pid alive, `/health` answering this backendId). When that
holds, it returns a `ServiceSupervisor` that is never started and never put in `runningBackends`, pointed at
`http://127.0.0.1:<the port /health answered on>` (not the record's `endpoint` text) with the data dir
`<backendsPath>/<id>`, so the admin token comes from that backend's own `secrets.json`. After the fix: 23 of 23 green;
`tests-main/local-backend` 9 suites, 108 tests green.

**Lifecycle safety, measured.** `backend:stop` on an adopted backend finds no own child and returns
`{ running: false }` without signalling anything (the spec's registry `kill` throws) or touching the record; the next
`backend:status` still says running. So Stop on the card is a silent no-op: the badge stays Running and nothing says
why. Safe; the wording is not addressed here.

**Not changed.**
- The list handlers do not go through `requireRunning` and still miss an adopted backend: filed as P136-ADOPTEDLISTS.
- The adopted handle carries no `projectDir`, so a workflow or trigger saved on an adopted backend is not mirrored
  into the project's `nodegx.automations.json`; `writeBoth` answers `written: false`, "this backend was started
  without a project". `owner.projectDir` was not used for it because the editor's own records write the backend's data
  dir there (`recordSpawn({ projectDir: backendPath })`), not a project.
- Unmeasured: `deleteBackend` only stops a backend in `runningBackends`, then removes the whole data dir, so a Delete on
  an adopted backend would remove the files under the agent's live process. Measured and fixed 2026-12-03: P136-ADOPTEDDELETE;
  the silent Stop: P136-ADOPTEDSTOP (both 58d29884c).
