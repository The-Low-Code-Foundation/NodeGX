---
id: OVN1211-ADMINFORAPERSON
title: The plain-code skill says "open `<address>/_admin` and show the person their back office"; `get_backend_admin_dashboard` answers "Do not send a person here: signing in needs the admin credential, which only a terminal reads", and neither names P140's way in (a role given back-office pages)
status: fixed
severity: high
kit: mcp
area: mcp / `get_backend_admin_dashboard` `forAPerson` (`packages/noodl-mcp/src/tools/backendTools.ts` ~388, from P127-BKO006-ADMINTERMINAL); `nodegx-plain-code-beside` §1
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
commit: f4c3c5a64
regression: packages/noodl-mcp/tests/backendTools.test.ts "OVN1211-ADMINFORAPERSON"
---

What a person sees: a backend-only app whose only screen for their own data (members, bookings, the inbox) is the
back office, and no way into it. The club stranger's REPORT: "The back office is hard to get into. The backend-only
guide says to show it to you. The backend's own answer says 'Do not send a person here' ... For now, ask me (or an
agent) to do those things."

The `forAPerson` text was right on 2026-10-31 (ADMINTERMINAL). Since P140 (`set_backoffice_access`, `/_admin` sign-in
by a staff account with a role) and P139 (the inbox is a back-office page an `approver` signs into), it is stale, and
the P138 skill contradicts it. Neither stranger called `set_backoffice_access`.

Reproduce: a backend-only project, `provision_backend`, `get_backend_admin_dashboard`: read `forAPerson`. Then the
skill's §1 last line.

Fix (small): `forAPerson` says how the person gets in: make their account, give a role the pages
(`set_backoffice_access`; the inbox for `approver`), and they sign in at `/_admin` with their own email and password;
the operator credential stays the terminal's. The skill's §1 line names the same step. Grade it with a stranger who is
asked "and how do I see the bookings myself?".

**Fixed in n5-stranger-fixes (f4c3c5a64, 2026-12-11).** `forAPerson` now sends a person in with their own account: `set_backoffice_access` gives a role the pages (and `addMembers` names them), they sign in at `/_admin` with their email and password, and an approver is put in the `approver` role and sees *Waiting for you*. The tool description says the same; the skill's §1 agrees.
