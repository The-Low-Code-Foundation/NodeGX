---
id: N4-TPL013DRIFT
title: The shipped Star Class edition (TPL-013) is not what its generator writes today: six files differ
status: fixed
commit: 357e83fef
regression: packages/noodl-mcp/tests/tpl013Edition.test.ts
severity: low
kit: mcp
area: packages/noodl-mcp/tests/tpl013Edition.ts and the checked-in edition it regenerates
found: overnight 2026-12-12, n4-mcp-reaches-deployed, the full noodl-mcp suite
evidence: tests/tpl013Edition.test.ts "is what the generator writes today (drift)" red at n2-kit-mcp-bugs d25621099 with every n4 source change reversed, and red on n4 HEAD
---

The drift check regenerates the edition and compares it with the checked-in copy. Six files differ:
`components/Game/Header/{connections,nodes}.json`, `components/Logic/Active profile/nodes.json`,
`components/Profiles/New player form/{connections,nodes}.json` and `components/_registry.json`.

It isn't n4's doing: the same red with all of n4's `packages/noodl-mcp/src` changes reverse-applied. CI1203-UNREACHED
recorded an earlier tpl013 drift (ef86313a2's badge width, fixed a341773d4) and a remainder that was "a peer's open
tpl013Edition.ts". This looks like the same kind of thing: the generator moved and the shipped copy didn't, or the
other way round. Whoever owns TPL-013 decides which side is right, then regenerates or reverts. Not attempted here.

**Fixed in 357e83fef (2026-12-12, landing prep).** The shipped copy was right and the committed generator was behind it.
The six files are the English-only edition (Richard, 2026-10-15). The generator edit that writes it (`englishOnly`,
the language rows in `removeNodes`, `Outputs.lang = 'en'` in Logic/Active profile) was an uncommitted edit to
`tpl013Edition.ts` and its spec in the primary checkout. Committed as it stood there: 162/162, the template untouched.
The primary still holds the same edit uncommitted, so those two files must be put back there before the branch lands
(`git diff w3-landing-prep -- <the two files>` is empty when they still match).
