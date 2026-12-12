---
id: YT1212-STALESUMMARY
title: "After a change of scope, the app summary copied into CLAUDE.md/AGENTS.md stays stale, and decision 000 has no link to the decision that reverses it"
status: needs-ruling
severity: low
area: editor / agent config and project docs (`noodl-editor/src/editor/src/models/template/agentConfig.ts` :259-260, :484-490, :508-515; `noodl-mcp` docsTools)
found: NodeGX YouTube series ep 1 (hiveclip session, take 2 days 4–5) and ep 2 (ep2-c2), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §9
---

What a person sees: they change their mind ("tick each habit for today (or yesterday)"). Claude has to find the old
summary in `CLAUDE.md` with grep and fix it with a hand-written Python edit. A later conversation notes that
"nothing in the old record points to that change".

Where: `agentConfig.ts` :259-260 copies the summary once, and :484-490 and :508-515 never re-render an edited
`CLAUDE.md`. The docs tools have no "supersedes" link between decisions.

Ruling needed: this is by design today (the file is the person's once written). Should a scope change refresh the
summary, and should a decision be able to name the one it replaces?
