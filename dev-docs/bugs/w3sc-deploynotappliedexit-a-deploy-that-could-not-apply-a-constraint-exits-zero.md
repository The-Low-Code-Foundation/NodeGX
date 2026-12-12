---
id: W3SC-DEPLOYNOTAPPLIEDEXIT
title: `deploy cloudflare` exits 0 and says "Running" when a table's unique index or check was not applied; the one "Not applied:" line is easy to miss
status: needs-ruling
severity: medium
kit: backend
area: backend / Cloudflare deploy (`packages/nodegx-backend/cloudflare/applyProject.ts`, the `result.skipped` lines)
found: w3-stranger-cut, 2026-12-12, reading the deploy that W3SC-FIRSTDEPLOYNOUNIQUE went through
evidence: dev-docs/bugs/w3sc-firstdeploynounique-a-first-cloudflare-deploy-makes-a-table-without-its-unique-rule.md
---

What a person sees: nothing. Their AI coder ran the deploy, read "Running on …", and reported the app online. A rule
the app depends on (two people never book one court) was not on the deployed backend.

Where: `applyTables` copies `result.skipped` into the report as "Not applied: …" lines and returns. The deploy's exit
code and last line do not change.

The question for Richard: should a skipped index or check make the deploy exit non-zero (or end with a sentence that
names it as unfinished)? A skipped type change is routine and should not. Recommendation: exit non-zero for a skipped
unique index or check, with the line repeated last; leave type changes as they are. Small.
