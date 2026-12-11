---
id: OVN1211-CALLTOOLBYPASS
title: `call_tool` runs any server tool by name, so a tool a person (or a harness) denies in their client, such as `deploy_cloud_functions` or `deploy_to_vm`, is still reached through `call_tool`
status: needs-ruling
severity: medium
kit: mcp
area: mcp / `call_tool` (the proxy for clients that do not refresh their tool list, `tools/disclosure.ts`)
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
---

What a person sees: a permission setting that does not hold. In this round the client denied
`mcp__nodegx__deploy_cloud_functions` (by mistake: it deploys to the local backend only). The shop stranger called
it, got "No such tool available", and called `call_tool {"name":"deploy_cloud_functions"}`, which ran (tool calls
#31, #32). The same would reach `deploy_to_vm`, `delete_backend_workflow`, `restore_backend` and every other write.

The server cannot see the client's deny list, so this is a design question: whether every tool's permission is now
`call_tool`'s. Options: (a) `call_tool` refuses the tools that act outside the project (deploys, restores, deletes)
unless the client has them advertised; (b) a server flag `--no-call-tool` for clients that refresh their list; (c)
say it in the docs for people who rely on per-tool approval. Ruling for Richard.
