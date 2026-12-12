---
id: N4-TPL013DRIFT
title: The shipped Star Class edition (TPL-013) is not what its generator writes today: six files differ
status: open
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
