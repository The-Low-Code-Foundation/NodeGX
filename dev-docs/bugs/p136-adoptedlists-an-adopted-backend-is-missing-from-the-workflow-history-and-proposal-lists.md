---
id: P136-ADOPTEDLISTS
title: A backend the editor adopted is missing from the Workflows list, the workflow status, the proposals queue and Execution History
status: fixed
commit: 13e93e946
severity: medium
area: "noodl-editor main `local-backend/BackendManager.js` (`getRunningEndpoints`, `getWorkflowStatus`, `listAllWorkflowDefs`, `listAllWorkflowProposals`) and `execution-history/ExecutionHistoryManager.ts` (`setRemoteSources`)"
found: P136, 2026-12-03, measuring P136-ADOPTEDDATA
evidence: "MEASURED in the P136-ADOPTEDDATA spec's setup (an adopted backend, `backend:status` running: true): `backend:list-workflow-defs` → [], `backend:workflow-status` → { initialized: false, workflowCount: 0 }, `backend:list-workflow-proposals` → [], `getRunningEndpoints()` → []"
regression: packages/noodl-editor/tests-main/local-backend/p136-adoptedlists-the-lists-include-an-adopted-backend.test.js
owner: none
---

**What a person sees.** After an agent's `provision_backend` + `open_in_editor`, the editor adopts the agent's
backend (P136-EDITORADOPT) and its data calls now reach it (P136-ADOPTEDDATA). But the panels that list backends
before they call one still find nothing: the Workflows panel lists no workflows for it, the workflow status says not
initialised, an agent's staged proposal does not appear in the review queue, and Execution History shows none of its
runs. The backend is running and healthy.

**Where.** All four read `getRunningEndpoints()` or `runningBackends` directly, which hold only children this editor
spawned. `getRunningEndpoints` is synchronous, and `ExecutionHistoryManager.setRemoteSources` takes a synchronous
provider (`main.js:1199`, `ExecutionHistoryManager.ts:149/291/353`).

**Proposed fix (small-medium).** Let the lists include adopted backends: walk `registry.listRecords()` for records
`findAdoptable` accepts (async, one `/health` per record), and hand back the same never-started `ServiceSupervisor`
handle `requireRunning` now builds. That means making `getRunningEndpoints` async and changing the remote-sources
provider in `ExecutionHistoryManager` to await it. Regression: extend the P136-ADOPTEDDATA spec with the three list
channels.

**Fixed, 2026-12-03 (13e93e946).** Done as proposed, and smaller than feared. `runningHandles()` returns the own
running children plus every `registry.listRecords()` entry `findAdoptable` verifies, each as the never-started
`ServiceSupervisor` handle `requireRunning` builds (now `adoptedHandle`). `getRunningEndpoints` is async;
`listAllWorkflowDefs` and `listAllWorkflowProposals` await it; `getWorkflowStatus` goes through `requireRunning`.
`ExecutionHistoryManager` takes a provider that may return a promise and awaits it in `listMerged` and `getMerged`,
so `main.js:1199` is unchanged. Regression spec: 5 of 6 red before (list-workflow-defs → [], workflow-status →
initialized: false, proposals → [], getRunningEndpoints → [], Execution History → no runs), 6 of 6 after, the
"agent gone, not listed" control green both times. `tests-main/local-backend` 11 suites, 120 tests green;
`tests-main/execution-history` green.
