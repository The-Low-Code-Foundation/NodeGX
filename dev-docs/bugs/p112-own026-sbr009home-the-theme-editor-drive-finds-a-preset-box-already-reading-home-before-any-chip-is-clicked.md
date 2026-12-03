---
id: P112-OWN026-SBR009HOME
title: "`noodl-mcp/tests/sbr009ThemeEditorDrive.test.ts` is red at cline-dev 2026-10-22: before any preset chip is clicked, one preview box already reads \"home\" (expected every box empty)"
status: fixed
severity: low
area: "test or template — SBR-009 theme editor drive (`packages/noodl-mcp/tests/sbr009ThemeEditorDrive.test.ts:263` \"the screen does not pick a preset for you\"); not yet read which"
found: P112 OWN-026 FIX-01, 2026-10-22, running the template suites beside the new Query Records rule
evidence: "1 failed / 12 passed, `before.boxes.filter(v => v !== '')` → [\"home\"]. Control: the same red with FIX-01's `checkQueryFilterShape` unregistered, so it is not that rule. Not run at an older commit; not read whether the box or the spec moved."
commit: fc2262564
---

Found while checking FIX-01 B did not break the template suites. Independent of it by the control arm above. Owner
unknown: whoever last changed the theme editor template or the router's default page should read it first.

2026-12-03 (overnight mcp attribution): still red at 2592d8cce, the same one test (`["home"]` before any chip). No
commit tonight touched the theme editor, the router or the viewer.

Fixed 2026-12-03 at fc2262564: test read too wide. The "home" box is the site card's Home page slug, not a preset box: with no backend the settings reader (`readSettings`, in-rows run on change) runs once with no rows and gives its default slug. Labels read: before any chip, Site name '', Home page slug 'home', the five theme boxes ''; after Night, the five hold Night's values. The arm now reads the five theme boxes by label and allows only the slug's default beside them. 13/13 alone. Which runtime change made the reader run with no backend was not bisected (no older viewer bundle to drive).
