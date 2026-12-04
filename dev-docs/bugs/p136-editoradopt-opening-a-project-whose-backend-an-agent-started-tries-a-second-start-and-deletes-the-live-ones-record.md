---
id: P136-EDITORADOPT
title: Opening a project whose backend an agent started makes the editor start a second copy, which fails on the port and then deletes the live backend's runtime record
status: fixed
commit: 67f1d3490
severity: high
area: "noodl-editor main `local-backend/BackendManager.js` (`getStatus` 648, `startBackend` 488, its failure path 583–586) and `BackendProcessRegistry.forgetSpawn`; editor `services/ProjectBackendLifecycle.ts` (adopt-or-start, 265–287)"
found: P136, 2026-11-14, Richard opening the « Boîtier 12B — circuits » bench right after `provision_backend` + `open_in_editor` from a Claude session
evidence: "MEASURED: noodl-mcp provisioned backend_mwgwzty0al15t (pid 73350, 127.0.0.1:8589, runtime.json owner kind noodl-mcp, fresh heartbeat). open_in_editor opened the project in NodeGX.app; the editor showed « Cannot persist data: nodegx-backend for \"Boîtier 12B\" exited before becoming ready (code=1) … FATAL: listen EADDRINUSE: address already in use 127.0.0.1:8589 ». Afterwards pid 73350 still listened on 8589 and `~/.noodl/backends/backend_mwgwzty0al15t/runtime.json` was GONE (directory mtime 22:33, the second of the error)."
regression: packages/noodl-editor/tests-main/local-backend/p136-editoradopt-adopts-an-agents-backend.test.js
owner: none
---

**What happens.** `ProjectBackendLifecycle` asks `backend:status`. `BackendManager.getStatus` answers only from
`this.runningBackends`, the children THIS editor spawned, so a backend that noodl-mcp started reads as "not running".
The lifecycle calls `startBackend`, which spawns a second process and `recordSpawn`s over the agent's record
(new pid). The child dies on EADDRINUSE, and the catch calls `forgetSpawn`, which `rmSync`s the record. So the
person sees "Cannot persist data", and the backend that IS running is left with no record either spawner can
see. The next sweep can't reap it, and the next provision can't adopt it.

**Why it matters.** This is the standard agent path: `create_project` → `provision_backend` → `open_in_editor`. Every
project an agent builds with a backend hits it the moment the person opens it, whatever the person did. The
registry's header (`BackendProcessRegistry.js` ~78) describes an "editor's adopt path" that uses `/health`. `getStatus`
doesn't have one.

**Fix.**
1. `getStatus`: when there is no own child, read the shared record. If its owner's heartbeat is fresh and
   `GET /health` on the recorded port answers this backendId, report `running: true` with that endpoint and an
   `owner` saying who started it. The lifecycle then lands in `adopted`, which already exists.
2. `startBackend`: refuse to spawn over a record whose owner is alive and whose `/health` answers. That is the
   same verdict the adopt branch uses.
3. Failure path: `forgetSpawn` only a record whose pid is the child THIS call spawned, never one it overwrote.
   Better still, never overwrite it in the first place (2).

Regression: a record written the way noodl-mcp writes it (its `runtimeRecord.ts` shape), a fake `/health`, and
`getStatus` must read it as running. A start beside it must not spawn, and a failed start must leave the
record byte-for-byte.

**Fixed, 2026-12-03.** Re-measured first: the regression spec (a `runtime.json` written in noodl-mcp's shape, owner
`noodl-mcp`, fresh heartbeat, a fake `/health` answering this backendId) failed 3 of 5 on the unfixed code: `getStatus`
said `running: false`, `startBackend` spawned a second copy, and the failed start deleted the record. The fix is the
plan above, all three parts:
1. `BackendProcessRegistry.findAdoptable(id)`: no own heartbeat for the id, the record's owner alive with a fresh
   heartbeat, the recorded pid alive, and `/health` on the recorded port answering this backendId. `getStatus` returns
   `running: true` with the record's port, endpoint, pid and `owner: { kind, pid }` when it holds, so
   `ProjectBackendLifecycle` lands in `adopted` (and, never having started it, does not stop it on close).
2. `startBackend` checks the same verdict after the sweep and returns the adopted status without spawning.
3. A failed start puts back whatever record was there before it, byte-for-byte (`restoreRecordText`), and deletes
   only a record that did not exist before the call.
Not changed: the editor's proxied data calls (`requireRunning`) still need a child the editor spawned, so an adopted
backend's Data/query IPC answers "must be running". Not measured as a person-visible defect here; noted for whoever
drives the agent path next.
2026-12-03, later: measured and fixed as P136-ADOPTEDDATA (5449111c1): all 19 proxied handlers refused; they now reach
the adopted backend. The list handlers that still miss it are P136-ADOPTEDLISTS.
The `kit: editor` line was dropped: `editor` is not a kit `bugs.js check` knows, and the defect is in the editor app, not a published package.
