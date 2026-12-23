---
id: P108-IDCLASH
title: "Bot garden: two robots made in the same millisecond can get the same id, and the save then keeps only one (a rare red in CI)"
status: fixed
commit: the commit that adds this file
severity: low
regression: packages/noodl-mcp/tests/iw006Save.test.ts "P108-IDCLASH: copies bought in one millisecond"
area: "template bot-garden / save: `newId` in `packages/noodl-mcp/tests/cg002Scripts.ts`, generated into `templates/bot-garden`"
found: P108, 2026-12-23, from the CI run on 073306487
evidence: "CI run 51434687364, attempt 1: `packages/noodl-mcp/tests/iw006Save.test.ts` line 187, 11 robots where 12 were expected. Reproduced by repeating one id"
---

**What happens.** `newId` joins the current millisecond and one of 46,656 random values, and nothing checks that the id is free.
When two robots get the same id, `robotsOf` keeps only the first when the save is read back, so the second is lost.

**Who meets it.** The test does: "IW-008: a copy is a new row of that kind…" buys copies in a loop, within a millisecond or so. With
ten ids in one millisecond, a simulation puts a clash at about 1 run in 840. A person buying by hand would have to buy twice in
one millisecond, so losing a robot in the game this way is not a realistic case.

**How to reproduce it.** Hold `Date.now` still and make `Math.random` give `newId` the same value twice running. The test then fails
with CI's exact difference (12 to 11, 10 to 9), at each of the three positions tried. With no repeat it passes.

**Fixed 2026-12-23.** `newId` now takes the rows the id must differ from, and adds a number until the id is free. Robots, animals and
buildings all use it: animals and buildings had the same weakness. The template is regenerated, and only this code changed in it.
Two tests hold the clock and the random draw still, so every id clashes: one for robots (`iw006Save.test.ts`), one for buildings and
animals (`iw007Build.test.ts`). Both failed before the fix.
