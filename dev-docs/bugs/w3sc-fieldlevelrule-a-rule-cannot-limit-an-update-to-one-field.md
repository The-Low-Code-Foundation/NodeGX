---
id: W3SC-FIELDLEVELRULE
title: A role that may tick `paid` on a payment may change its amount too: a table rule cannot name the fields an update may touch
status: needs-ruling
severity: low
kit: backend
area: backend / collection rules (`nodegx.security.json`)
found: w3-stranger-cut, 2026-12-12, the refunds stranger (the approval brief)
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md
commit: none
regression: none (not fixed)
---

What a person sees: nothing. The stranger gave the approver role `update` on `Payment` for the "I have paid this"
button and told the person the treasurer could change an amount over HTTP.

The way that needs no new rule is a callable workflow (`mark-paid`, `runAs: "system"`) and `update: "nobody"`. The
skill says this for creates ("something only server logic writes") and not for a one-field update. Whether rules
should name fields is a ruling.
