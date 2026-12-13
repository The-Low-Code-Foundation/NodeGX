---
id: OVN1212-CALLABLEWRITESDENIED
title: A workflow marked `callable` whose steps (or pieces) create into a table no caller may create (`create: nobody`) works on its schedule and from the agent's tools, and fails every write when a person calls it; nothing warns at save
status: fixed
severity: low
kit: mcp
area: mcp / `create_backend_workflow`, `update_backend_workflow` warnings (the rule check of OVN1211-FNPERMWARNWORKFLOW, which looks the other way)
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
commit: 2f1a65ccc
regression: packages/nodegx-backend/tests/ovn1212-callable-writes-denied.test.ts "OVN1212-CALLABLEWRITESDENIED"
---

What a person sees: a "run it now" that does nothing. On the shop stranger's backend, `POST /functions/weekly-review`
as the owner → 200 `{"result":{"reviewed":51,"errors":[{"message":"…the piece \"Review one product's week\" failed at its
step \"lower\": … Permission denied for this operation on \"PriceSuggestion\". (403). The step acted as the person
who c…"}…]}}`: all 51 refused, because a called run acts as its caller and `PriceSuggestion`'s create is `nobody`.
The same workflow fired as its schedule fires it made 45 proposals for 45 candles. The engine's message is honest;
the save gave no warning.

Fix (not done): at save, a callable workflow whose create/update steps (pieces included) target a table whose rule
refuses a signed-in caller gets a warning naming `runAs: "system"`.

**Fixed in n10-stranger-top3 (2f1a65ccc, 2026-12-12), as the row proposed.** It is a warning at save and at validate, for `nobody` rules only (a role rule may admit the caller), following pieces. Not changed: the MCP tool's text. Its `create_backend_workflow` / `update_backend_workflow` answer passes the backend's `warnings` through as they come.
