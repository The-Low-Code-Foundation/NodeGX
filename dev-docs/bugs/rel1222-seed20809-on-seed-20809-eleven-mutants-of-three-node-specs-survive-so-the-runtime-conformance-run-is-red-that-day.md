---
id: REL1222-SEED20809
title: "On seed 20809 (2026-12-22's), eleven mutants of three node specs survive (DbModel2 nine, WebSocket one, Logic Builder one), so the runtime's conformance run is red that day"
status: duplicate
of: P137-DAYSEED
severity: low
kit: node-spec
area: "`packages/noodl-runtime/test/node-spec/conformance.test.ts` (NSP-004 / NSP-011, every registered spec, 200 sequences on the UTC day's seed, every mutant); the DbModel2, net.noodl.WebSocket and Logic Builder specs"
found: the rebuild of npm 0.2.19 on 2026-12-22, reading GitHub's run 51053485801 on cline-dev at c621421fd
evidence: "GitHub, `Test (packages)`: `@noodl/runtime` 1 failed file, 3 failed tests, 3806 passed, seed 20809. Here, at 95f612cd2 (the same runtime and spec source): `NSP_ONLY=\"DbModel2,Logic Builder,net.noodl.WebSocket\" NSP_SEED=20809 npx jest test/node-spec/conformance.test.ts -t \"conforms on the runtime\"` 3 failed; the same line with `NSP_SEED=20800` (13 December's seed) 3 passed. On both seeds all three specs report `generated: 200 / 200 ran, 0 divergence(s)` and every scenario passed."
---

The day-seed class again (N11-SEED20799, P107-S95-SEED20738): a draw, not a change. The runtime and the node-spec
source are the same at the tarballs of 13 December (`00df45d0f`) and today.

**The runtime does not disagree with any specification here.** On seed 20809 each of the three specs passes every
hand scenario and all 200 generated sequences with 0 divergences. What is red is the test of the test: some mutants
(copies of the specification broken on purpose) are not told apart from the real one by today's 200 sequences.

- **DbModel2 v5:** 451 of 464 mutants killed. Nine survive, all in the `afterInputs` reducer: eight `swap-branch`
  between branches whose `set` differs by `bound` or `fetchScheduled`, and one `drop-set` on the branch
  `{"set":["bound","fetchScheduled","jobs"]}`. Four more are listed as equivalent.
- **net.noodl.WebSocket v2:** 969 of 990 killed. One survives: `world.socket` `swap-branch` between the branch that
  sets nothing and the branch that sets `conn`. Twenty are listed as equivalent.
- **Logic Builder v2:** 117 of 118 killed. The survivor is the same `derived.signal` `drop-set` on the branch
  `{"set":["error","inputs"],"emit":["ping"],"outcome":"failure"}` that N11-SEED20799 names. That row is still open
  and says what kills it on every day: a hand scenario that reaches the failure branch with `inputs` set and reads
  `error`.

What would settle it, as for the earlier rows: one hand scenario per surviving branch pair, so the kill does not
depend on the day. For DbModel2 that is a scenario that tells a bound model with a fetch scheduled from one without.

Not in anything that ships: the test's strength, not the runtime's behaviour. Tomorrow's seed is 20810 and may be
green without any change.

**Duplicate, found the same afternoon.** Another session filed the same eleven survivors on `cline-dev` as P137-DAYSEED
(DbModel2, nine), P137-DAYSEEDWS (the WebSocket node, one) and N11-SEED20799 (Logic Builder, one), and killed them with
hand scenarios in `383bbe277`, after the commit this release was built from. This row is kept because the release report
of 22 December names it. The control pair above (the same three tests on the seed of 13 December) is the only thing it
adds.
