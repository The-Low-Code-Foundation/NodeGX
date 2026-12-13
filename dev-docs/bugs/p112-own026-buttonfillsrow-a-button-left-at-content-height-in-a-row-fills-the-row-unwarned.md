---
id: P112-OWN026-BUTTONFILLSROW
title: "A Button set to Content Height in a row keeps Width's default 100%, so it fills what its row leaves (Watering Can's Sign out stretches beside \"My plants\"), and nothing warns"
status: fixed
commit: 6abaa5069
severity: low
area: noodl-mcp validation / Studio layouttips (P112-OWN020-FILLGROW's family: warn and teach) — runtime behaviour is as specified
kit: node-spec
regression: packages/noodl-editor/tests-unit/p112-own026-buttonfillsrow/controlFillsItsRow.test.ts
found: Richard, 2026-11-03, on Watering Can (Mistral Large 4.0): "the 'sign out' button takes up the width left by 'My plants' and has no spacing between the text and button"
evidence: ~/wc/watering-can/components/Pages/Home/nodes.json — `header` row (justifyContent space-between) holds `title` Text (contentSize) and `signout_btn` Button {sizeMode: contentHeight, no width}; node-shared-port-definitions.ts addDimensions (Width shown under contentHeight, default 100%); layout.ts Layout.size (a % on the row's axis becomes flex-grow)
---

**What happens:** the Button's own default is Content Size and would hug its label. The agent set `sizeMode:
"contentHeight"` (as on its full-width buttons) and gave no width. Content Height means "width from Width", whose default
is 100%. In a row a percentage width becomes flex-grow, so the button takes everything the title leaves, and
space-between has nothing left to space.

**Not a runtime defect:** the spec's R38 rows read this way. The gap is that nothing says so: Studio's layout tips know
two row codes (`content-row-splits-its-children`, `row-of-words-fills-its-column`) and neither covers a control at an
unwired default 100% beside a sized sibling in a row. A warning naming the element, with the fix "Content Size" (or a px
width), would have caught it, the way FILLGROW was ruled: warn and teach.

**Fixed.** 6abaa5069 (overnight n2, 2026-12-11): a live rule, `control-fills-its-row` (warning, on the Button, in `ALL_RULES`, `rules/layoutFillTraps.ts`), for a Button with no width of its own that is the only child growing in a row with a sibling. Re-measured first: Watering Can's header through the real validator at b5241e958 fired nothing. Spec: fires on Sign out; silent at the repair, at the Button's default, for a written width (px or 100%), for a lone button, and where two children grow. Studio's layout tips (nodegx-studio) not touched.
