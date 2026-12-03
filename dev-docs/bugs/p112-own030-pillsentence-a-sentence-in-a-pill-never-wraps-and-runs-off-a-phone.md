---
id: P112-OWN030-PILLSENTENCE
title: A sentence put in a pill never wraps (pill and Text both content-sized), so the phone lays the WHOLE page out wider than the screen and shows a shrunken desktop page; nothing warns
status: fixed
commit: ef86313a2
regression: packages/noodl-editor/tests-unit/p112-own030-pillsentence/pillSentence.test.ts "🔴 a sentence pill, in a column and in a row, wraps inside the screen and the page is laid out at 390 px"
severity: high
area: style vocabulary (`badge` composition, StyleCompositions.ts) + runtime Text contentSize; validate / render_report (no warning)
found: P112 OWN-030 lanes, 2026-10-29 (the graph lane's look checks, phone 390 px)
evidence: dev-docs/tasks/phase-112-your-own-nodegx/own-030/runs/graph-plumber/look/phone.png and checks.json (overflowX 402), runs/graph-puppy/look (overflowX 295); the trees own-029/runs/G-plumber/r4/tree.json and G-puppy/r4/tree.json (section testimonials, look `badge`)
kit: core
phase: P112 OWN-030
---

What a person sees: the whole phone page is a shrunken desktop page. Richard, blind, on puppy (2026-10-29): "D fucked up
the responsive mobile version, it's a squeezed desktop view, vs the other NodeGX one where the responsive looked good"
(D was the graph lane; the other was emit, the same tree as plain HTML).

Why the whole page: one pill, "Over 500 happy families have found their perfect furry friend at Puppy Haven. See why.",
is one line 685 px wide. The phone's layout viewport grows to hold it (overflowX 295 on a 390 px screen) and the page is
drawn at that width and scaled down: in `runs/graph-puppy/look/phone.png` every section is ~222 of 390 px wide, the pill
alone reaches the edge. plumber does the same (402 px, "Serving the community with decades of proven e…").

What the agent wrote (sensible, and what the kit teaches): a Group with the `badge` composition (`sizeMode:
contentSize`) holding one Text with `sizeMode: contentSize`, exactly as the composition's description says ("the
Texts inside contentSize too, or they split it in equal halves" — the P112-OWN020-PILLWRAP teaching). The words it
put in the pill were a 15-word sentence, not "the few words" the role asked for.

Why it breaks: content-sized Text does not wrap, and nothing caps the pill at its parent's width, so a long label is as
wide as its words. PILLWRAP's fix made short labels right and long ones overflow.

Not seen by: the validator, render_report. The emit lane of OWN-030 (the same tree as plain HTML, `width:auto`) wraps
the same pill inside the phone, so this is the runtime's content sizing, not the tree.

Fix candidates: a `maxWidth: 100%` on the `badge` composition, so the pill can hug short words but wraps a long one
inside its parent; or a render_report finding for any element past the window's right edge at phone width.

**Fixed 2026-12-03 (ef86313a2): candidate (a), with the half it needed; (b) already existed.**

Re-measured first, headless at 390×844 mobile (`render-report.js` `withRenderedPage`, the runtime as built, a synthetic
page with body scroll on: the sentence pill in a column, the same pill inside a row, PILLWRAP's two-Text pair, a short
lone label):

| badge maxWidth | sentence Text | layout viewport | the sentence |
|---|---|---|---|
| none (before) | contentSize (the old teaching) | 682 | 1 line, 631 px, pill 665 |
| 100% | contentSize | 664 | pill capped at 358, the line still 631 px and spills out of it |
| none | contentHeight | 682 | wraps in the column pill; the pill in the row is 665 px |
| 100% (shipped) | contentHeight (the new teaching) | **390** | 3 lines inside both pills |

- **A contentSize Text cannot wrap, whatever caps its parent**: `Text.tsx` renders contentSize as `white-space: pre`,
  so the cap alone (the ledger's (a) as written) only moves the overflow inside the pill. That rule is deliberate
  (RKT-001 §2: a label sized to its words), the rulings around it are "warn and teach" (GAM-020 R18, PILLWRAP), and
  the export mirrors it (P18-S110-NOWRAP), so the runtime was not changed. Measured but not shipped: `pre-wrap` plus
  `max-width: 100%` on an in-flow contentSize Text also lays the page out at 390; it would be a default change across
  every project and the export, which is Richard's call, not a bug fix.
- **Shipped:** `badge` gets `maxWidth: {value: 100, unit: "%"}` (a pill never runs past its parent; in a row nothing
  else stops it), and its description now says a sentence is `contentHeight`, which is also the exit GAM-020's
  `text-cannot-wrap` warning names. PILLWRAP is not undone: "Texts of a few words: contentSize each" stays. A short
  label hugs at contentHeight exactly as at contentSize (139 px both; 176 px both beside a 14 px glyph), and the pair
  is unchanged (195 px, one line each).
- **(b) was already there.** render_report's `minimum-layout-width` (since LAS-005, 2026-08) fires on the before
  page: "The page cannot lay out below 682px: asked for 390px, the browser widened the layout viewport…". The
  OWN-030 lanes' `checks.json` came from their own look script, not render_report. And `validate` does warn
  (`text-cannot-wrap`) on a contentSize Text holding a sentence of 26+ characters written as a literal; the
  regression asserts it fires on both sentence pills at contentSize and on neither at contentHeight.
- **Graded:** `tests-unit/p112-own030-pillsentence` 3/5 red on the old composition (the cap row, the teaching row,
  the render row at 682), 5/5 after; the render builds its page from the composition's own parameters and carries a
  contentSize control arm that must lay out wider than 390. The MCP style-vocabulary prompt budget moved 4,400 →
  4,450 (read 4,395 before, 4,405 after; the +10 is the maxWidth parameter), recorded in `styleTools.test.ts`.

