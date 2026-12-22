# Phase 144 — Approvals for requests that come from a chat app

> **Ruled 2026-12-22**, in chat. Asked *"Do you accept both recommended answers in the plan?"*, Richard answered:
> *"Yes, both"*. A signed-in assistant may change nothing until the owner opens each table, function or workflow. An API
> key may approve requests only if the owner ticked "may approve" when making it.

**Lane 9 (the backend). Prefix: `CHA`.** Branch `claude/chat-approvals-d851ab`, off cline-dev at `9d8322cd5`. The plan, with
its claims corrected against the code, is [PLAN.md](PLAN.md). **State:** being built.

| Step | What it is | State |
|---|---|---|
| **CHA-001** | A signed-in assistant changes nothing until the owner opens it | to build |
| **CHA-002** | Workflows are offered to the chat app, with three clear answers | to build |
| **CHA-003** | A request remembers who asked; `check_request` | to build |
| **CHA-004** | The approved run finishes, as the person who asked | to build |
| **CHA-005** | The approval page works for the owner; a key needs "may approve" | to build |
| **CHA-006** | Tools described the way Claude and ChatGPT ask | to build |
