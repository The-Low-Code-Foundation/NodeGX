---
id: P116-S13-REL002B
title: The members' area with no backend bound says "Nobody has set this up yet" instead of "This members' area is not connected yet" — REL-002b's fail-closed drive is red
status: fixed
commit: 1f1533f3a
regression: packages/nodegx-backend/tests/rel002b-fail-closed.test.ts "says what is wrong, in a sentence"
severity: medium
area: templates / members' area (TPL-001) first-run states — `packages/noodl-mcp/tests/tpl001Components.ts`; graded by `packages/nodegx-backend/tests/rel002b-fail-closed.test.ts:500`
found: P116 s13, 2026-10-09 (a whole nodegx-backend run, taken for bug P116-ONT-003-pairs)
evidence: packages/nodegx-backend/tests/rel002b-fail-closed.test.ts "§4 V4 — with nothing bound, the first run is a screen and not a shrug › 🔴 says what is wrong, in a sentence"
---

A person opens a members' area whose backend is not connected. The page should say it is not connected (the
fail-closed state REL-002b built). Instead it shows the first-run state for a backend that answered and has no
moderator yet: "Nobody has set this up yet … Set it up". A person who cannot connect is told to set something up.

Measured 2026-10-09 ~22:50 CEST, the whole `nodegx-backend` jest run with `-w 2` on HEAD `0859bbbde` plus P116 s13's
uncommitted delete-path edit: `expect(at['unbound./'].visit.text).toContain('This members’ area is not connected yet')`
fails. The received text opens "Nobody has set this up yet". P82's last recorded reading of this spec was 38/38.

Not P116's: the spec never deletes (no `DELETE`, no `rawDelete`), and the failing visit is the `unbound` one, where no
backend answers. P116 s13 changed only `AdapterFacade.rawDelete`'s plan. Not measured: which commit since P82 turned
it red, or whether the template's state choice or the drive's "unbound" set-up moved. Re-run the spec alone before
building on this.

2026-12-03 fixed at 1f1533f3a — the TEMPLATE was wrong, not the drive. Re-measured alone first: 1 failed / 37 passed, the
same "Nobody has set this up yet". Cause: P107-C33's fix (5286345e8, 2026-10-06, three days before this row) made a
query in a project with no backend FAIL with "This project has no backend configured", where it used to hear nothing
(the JSON.parse throw the template's `waitingCard` comment names). Query Records publishes an empty list on a FIRST
failure (REL-011b, deliberate), and the landing page's `read` Function re-ran on `items` changing, so that empty list
read as "answered, no association": `needsSetup` true, `unanswered` false. Fix in `tpl001Components.ts`: `read` takes
`runOnChange-in-rows: false`, so it runs on `fetched` (a success) only — the claim its own `unanswered = false`
comment always made. Regenerated with `npm run template:members` (one parameter in `Pages/Landing/nodes.json`).
After: rel002b-fail-closed 38/38 (the CONTROL that the card goes once a backend answers included);
tpl001-members-drive + tpl001-empty-states 78/78; noodl-mcp tpl001Template/def038/templateAppearance/headingOrder
185/186, the one red the untracked templates/nightbook.
