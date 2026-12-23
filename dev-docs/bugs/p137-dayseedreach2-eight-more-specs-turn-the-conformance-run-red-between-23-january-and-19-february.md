---
id: P137-DAYSEEDREACH2
title: "Eight more specs turn the runtime's conformance run red on 11 days between 2027-01-23 and 2027-02-19: mutants only generated sequences kill"
status: fixed
severity: medium
kit: node-spec
regression: "`packages/nodegx-node-spec/scenarios/`: the scenarios of these eight specs whose `because` starts P137-DAYSEEDREACH2"
area: "`packages/noodl-runtime/test/node-spec/conformance.test.ts` (every spec, 200 sequences on the UTC day's seed, every mutant); hand scenarios in `packages/nodegx-node-spec/scenarios/`"
found: P137, 2026-12-23, forecasting the 106 specs P137-DAYSEEDREACH did not change
evidence: "Interpreter, those 106 specs, seeds 20838 to 20868 (2027-01-20 to 2027-02-19), as of b2d6d8ec6. On the runtime, all 16 spec-and-day pairs below were run and were red (`NSP_SEED=<seed> NSP_ONLY=<type>`): mutant survivors only, no divergence"
---

The same cause as P137-DAYSEEDREACH, later in the calendar. The test takes its seed from the UTC day and wants every mutant
killed. A mutant no hand scenario kills depends on that day's 200 sequences, so CI goes red though no code changed.

| Seed | Day | Specs |
|---|---|---|
| 20841 | 01-23 | Aggregate Records |
| 20843 | 01-25 | Aggregate Records, Get User Roles |
| 20846 | 01-28 | Circle |
| 20847 | 01-29 | Radio Button Group |
| 20848 | 01-30 | Radio Button Group, Aggregate Records |
| 20853 | 02-04 | Router, Aggregate Records |
| 20858 | 02-09 | List Users In Role, Aggregate Records |
| 20864 | 02-15 | States |
| 20866 | 02-17 | Aggregate Records, Get User Roles |
| 20867 | 02-18 | Show Popup |
| 20868 | 02-19 | Aggregate Records |

**The ten surviving mutants:**

- **Aggregate Records** (`noodl.cloud.aggregate`), two: `derived` swap of `{scheduled}` with `{scheduled, visualFilter}`, and with `{qp, scheduled}`.
- **Circle**, two: `person.lift` drop-set of `{input, phase}`, and its swap with the empty branch.
- **Radio Button Group**, one: `world.place` swap of `{grow, onPage}` (sends `didMount`) with `{grow}`.
- **Get User Roles**, one: `world.host` drop-set of `{error, roles}` on `read:failure`.
- **List Users In Role**, one: `world.host` drop-set of `{error, total, userIds, users}` on `read:failure`.
- **Router**, one: `afterInputs` drop-resume on a `reset:done` that asks for a page again.
- **Show Popup** (`NavigationShowPopup`), one: `afterInputs` drop-set on `show:done`.
- **States**, one: `states` swap of `{queue, scheduled, states, warnings}` with the same without `warnings`.

**Fixed 2026-12-23** with 16 hand scenarios: Router 3, Show Popup 3, two each for Aggregate Records, Get User Roles, List Users In
Role and States, one each for Circle and Radio Button Group. All ten mutants above are killed, so all ten were real gaps and none
is declared equivalent. No runtime file changed, and neither did the 200 sequences or the day's seed.

- **Forecast again** (interpreter): seeds 20809 to 20868 (2026-12-22 to 2027-02-19) have no red day in the eight. In seven of them
  no mutant is left that only sequences kill.
- **States keeps about 41,000 such mutants over those 60 days, and they are harmless.** Every one is on its frame end, whose
  branches differ only in the pulses and outcomes they send. A play that reaches one shows the difference in that same frame. The
  four that could hide (its States list and its Toggle) are now killed by hand.
- **On the runtime:** all 11 days in the table are green for the specs that were red, and so is 20810 (2026-12-23) for the eight but Circle.

**What is not covered:** nothing is checked for any spec after 2027-02-19. 46 other specs have mutants only sequences kill, with
no red day up to then. Run the forecast again before 2027-02-19.
