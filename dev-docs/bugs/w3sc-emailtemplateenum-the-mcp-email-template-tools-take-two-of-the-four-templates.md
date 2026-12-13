---
id: W3SC-EMAILTEMPLATEENUM
title: `set_backend_email_template`, `preview_…` and `reset_…` took only `passwordReset` and `verifyEmail`, so the sign-in link's email (`magicLink`) and the code's (`emailCode`) could be listed and never changed
status: fixed
severity: medium
kit: mcp
area: mcp / backend email tools (`packages/noodl-mcp/src/tools/backendTools.ts`)
found: w3-stranger-cut, 2026-12-12, the recipe-site stranger (BOS-005 brief 1: "sign in with an email link")
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md (the site brief)
commit: see `git log -- packages/noodl-mcp/src/tools/backendTools.ts` (w3-integration, 2026-12-12)
regression: packages/noodl-mcp/tests/backendTools.test.ts "every template the list names can be set, previewed and reset"
---

What a person sees: the email that signs a reader in to their recipe blog says "Sign in to App backend". Their AI
coder tried to give it the blog's name and was refused: `templateId` must be `passwordReset` or `verifyEmail`, though
`list_backend_email_templates` had just named `magicLink`.

Why: the three tools' `templateId` was a hand-written list of two, from before BAK-004 added `magicLink` and P119
added `emailCode`. The spec's own comment recorded that the list "went stale", and fixed only its expectation.

Fixed: the tools take the backend's own `TEMPLATE_IDS` (imported, not copied), and the description names each
template's variables. The spec sets, previews and resets every template the list names.

Left open: the backend's display name is "App backend" unless `provision_backend` is given a `name`, and that name is
what the sign-in page and every email show (`{{appName}}`). No tool renames a backend. Not filed apart: it is the
same sentence the person reads.
