---
id: N11-SEED20799
title: "On seed 20799 (2026-12-12's), a Logic Builder `drop-set` mutant survives and Javascript2 diverges, so the runtime's conformance run is red that day"
status: fixed
severity: low
kit: node-spec
commit: 383bbe277
regression: packages/nodegx-node-spec/scenarios/Logic Builder.json "a throw in a run a signal input started, after the code sent a signal and wrote to Inputs: the signal has fired, Error is the message, that run answered failure, and the next run reads what was written"
area: "`packages/noodl-runtime/test/node-spec/conformance.test.ts` (NSP-004 / NSP-011, every registered spec, 200 sequences on the UTC day's seed, every mutant); the Logic Builder and Javascript2 specs"
found: overnight n11 (2026-12-12), gating n10-stranger-top3 merged with overnight-1211
evidence: "The whole noodl-runtime suite on n11-gate-n10: `conformance` 2 red, the rest green. Alone, `NSP_ONLY=\"Javascript2,Logic Builder\" npx jest test/node-spec/conformance.test.ts -t \"conforms on the runtime\"`: 2 red on n11-gate-n10, 2 red on n8-final-gates (overnight-1211, before n10), 2 red with `NSP_SEED=20799`, 3/3 green with `NSP_SEED=20731` and with `NSP_SEED=20800`."
---

The day-seed class (P107-S95-SEED20738, CI1203-UNREACHED's "survive on some UTC day seeds"): not a change, a draw.

- **Logic Builder:** a `drop-set` mutant on the branch `{"set":["error","inputs"],"emit":["ping"],"outcome":"failure",
  "outcomes":[],"request":false}` (reducer `derived.signal`) is not killed by any of today's 200 sequences. A hand
  scenario that reaches the failure branch with `inputs` set and reads `error` would kill it on every day, as Text's
  `person.grab` scenarios did (7cc69ef70).
- **Javascript2:** the divergence on today's seed is a run that replaces the script's code at runtime (`set code` to a
  `define({ … outputs: { done: 'signal' } })`), and the reference then expects `set z` where the runtime fires `done`:
  the shape of CI1203-JS2UNSAVEDSIGNAL (open), drawn again.

Not caused by any overnight branch: the same two arms are red at overnight-1211 before n10, on the same seed.

**2026-12-12, landing prep (backend-first plus origin/cline-dev, seed 20799 again):** Javascript2 conforms now. The
0.4.7 cut's 22b9749be made it a narrow known row with a hand scenario (CI1203-JS2UNSAVEDSIGNAL). Logic Builder is
still red on this seed, the same `drop-set` mutant; 131 of 132 arms pass. It still needs its hand scenario.

**2026-12-22 (seed 20809, CI run 51053485801):** the same Logic Builder `drop-set` mutant again. It now has its hand
scenario: a signal input starts code that sends `ping`, writes to Inputs, then throws, twice. Error reads `boom 1`, then
`boom 2`, so dropping either half of the set shows. Interpreter only, every reducer of the node: no survivor on any of the
62 seeds 20799 to 20860.
