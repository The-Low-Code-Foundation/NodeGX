---
id: P123-GH-MCPBACKENDID
title: The MCP bound to a project asks which backend when the project already names its own
status: fixed
commit: eafecc030
severity: low
kit: mcp
regression: packages/noodl-mcp/tests/p123BackendFromProject.test.ts
area: noodl-mcp / backend tools backend resolution
found: STU-091 Greenhouse, a whole app built through Studio's UI over CDP, 2026-10-30
evidence: nodegx-studio docs/SCOPE.md § STU-091 (the build, the measurements); project ~/vscode_projects/NodeGX test projects/Greenhouse
---

With two backends running, `list_backend_step_kinds` on the server bound to Greenhouse answered "Multiple backends
are running (…); pass backendId to choose one", although nodegx.project.json `metadata.cloudservices.instanceId`
names backend_mvv1hrdnfftkg. Fix: default to the bound project's backend.

**Fixed.** eafecc030 (overnight n2, 2026-12-11): `requireBackend(backendId, boundId)` — no `backendId` means the bound project's `metadata.cloudservices.instanceId` when that backend is running; otherwise the old rule (the sole running one), and the "which?" now says when the project's own is down or not configured. All backend tools (read and write) and `deploy_cloud_functions` pass the binding. Spec red 3/3 at b5241e958, green after; two stand-in backends measure which one a tool reached.
