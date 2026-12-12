---
id: OVN1212-SIGNUPRULENOTOOL
title: No MCP tool sets the backend's `signup` rule (who may make an account); it is written once by `create_project` into `nodegx.security.json`, so an agent says it found no way to close sign-up
status: fixed
severity: low
kit: mcp
area: mcp / backend tools (`configure_backend_auth_policy` has no `signup`); `packages/noodl-mcp/src/tools/createProject.ts` writes `signup: 'public'`
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
commit: d5ef98007
regression: packages/noodl-mcp/tests/ovn1212SignupRule.test.ts "OVN1212-SIGNUPRULENOTOOL"
---

What a person sees: an app anyone can sign up to, with a REPORT line saying so. The shop stranger (REPORT point 8):
"Sign-up is open, and I found no tool to close it." Guests (audit item 9) depend on the same rule.

Measured (2026-12-12, overnight-1211): `grep signup` over the MCP's tools finds only `createProject.ts`'s default and
an email flag. Fix (not done): `signup` in `configure_backend_auth_policy` (or `set_backend_enforcement`), named in the
guest bullet of the plain-code skill.

**Fixed in n10-stranger-top3 (d5ef98007, 2026-12-12).** `set_backend_enforcement` takes `signup: "public" | "nobody"`, on the backend and in `nodegx.security.json`. Two skills name it in their guest lines. Not offered: a role-shaped signup rule (`role:…`), which means nothing for a stranger.
