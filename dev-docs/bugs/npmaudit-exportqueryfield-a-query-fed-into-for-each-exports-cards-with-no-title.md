---
id: NPMAUDIT-EXPORTQUERYFIELD
title: A query fed into for each exports cards with no title
status: fixed
commit: f5fbf6300
fixed: 2026-12-03, overnight: a query feeding a For Each from an undeclared collection hands each card the fields its template maps
severity: high
area: export / For Each + Query Records
found: NPMAUDIT stranger audit of the published packages, 2026-10-23
evidence: dev-docs/reviews/npm-stranger-audit-2026-10-23.md
regression: packages/nodegx-export/tests/the-mcp-examples-export.test.ts "§C NPMAUDIT-EXPORTQUERYFIELD" C1–C4
---

Exporting the MCP's `repeater-query-records` example: the field mapping (`title`) from the queried record into the repeated card is dropped, so the cards render empty. Also: Array Map has 'no rule yet', Global Store with persist is refused, a Receive Event → refetch handler exports with an empty body, a Static Data → Filter → Map For Each is deferred to 'EXP-003'.

**Fixed 2026-12-03 (f5fbf6300).** Before, on the current source, the card's `title` was dropped and `src/api/tasks.ts`
held only `id`. Now:
- The repeater renders `<TaskCard key={task.id} title={task.title} />`.
- The record type carries `title?: unknown`, or the template prop's type where it has one.
- A collection the project declares without the column still drops the field, by name (C4).

The "Also:" line above lists four other refusals from the audit, which this fix does not touch. They are filed as
NPMAUDIT-EXPORTEXAMPLEREFUSALS.
