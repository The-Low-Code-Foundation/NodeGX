---
id: P136-ADOPTEDSTOP
title: Stop on a backend the editor adopted did nothing and said nothing; the badge stayed on Running
status: fixed
commit: 58d29884c
severity: medium
area: "noodl-editor main `local-backend/BackendManager.js` (`stopBackend`) and the backends panel's `useLocalBackends` hook"
found: P136, 2026-12-03, measured in P136-ADOPTEDDATA's spec ("Lifecycle safety")
evidence: packages/noodl-editor/tests-main/local-backend/p136-adopteddelete-delete-and-stop-refuse-an-adopted-backend.test.js
regression: packages/noodl-editor/tests-main/local-backend/p136-adopteddelete-delete-and-stop-refuse-an-adopted-backend.test.js
owner: none
---

**What a person sees.** On a backend an agent started and the editor adopted, Stop on the card answered
`{ running: false }` without signalling anything (correct: the editor must never signal the agent's process), but
the next status still said running, so the badge stayed on Running and nothing said why.

**Measured, 2026-12-03.** P136-ADOPTEDDATA's spec: `backend:stop` resolves `{ running: false }`, record untouched,
`backend:status` still running. The new spec's "refuses with words the card can show" test was red before the fix
(resolved instead of rejecting).

**Fix (58d29884c).** With no own child, `stopBackend` asks `registry.findAdoptable(id)`; when it holds it throws
« This backend is in use by another process: an agent (noodl-mcp, process 61000) started it, so this editor cannot
stop it. Stop it there first. » Nothing is signalled and the record is untouched. The backends panel shows it in a
toast (it never rendered the hook's `error`). `ProjectBackendLifecycle` only stops what it started, and catches and
logs a failed stop, so a project switch is unaffected. A Stop on a backend nothing runs still answers
`{ running: false }`.
