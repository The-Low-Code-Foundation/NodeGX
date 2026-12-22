---
id: P137-DAYSEED
title: "On seed 20809 (2026-12-22's), nine mutants of the Record's frame end survive, so the runtime's conformance run is red that day"
status: fixed
severity: low
kit: node-spec
commit: 383bbe277
regression: packages/nodegx-node-spec/scenarios/DbModel2.json "v5 — a read on bind refused with the Error already shown, then From repeater in the same frame: the record is unbound, Error keeps its sentence, and a later Fetch is served"
area: "`packages/nodegx-node-spec/src/nodes/record.ts` `afterInputs` (DbModel2), graded by `packages/noodl-runtime/test/node-spec/conformance.test.ts` on the UTC day's seed"
found: P137, 2026-12-22, CI run 51053485801 (the first full test run after the lock file and skipped-packages fixes)
evidence: "`NSP_SEED=20809 NSP_ONLY=DbModel2 npx jest test/node-spec/conformance.test.ts -t \"conforms on the runtime\"` before the fix: 53 / 53 scenarios, 200 / 200 sequences, no divergence, 451 / 464 mutants killed, 9 survivors (4 more listed equivalent)"
---

The day-seed class (P107-S95-SEED20738, N11-SEED20799): a draw, not a change. No behaviour of the Record is wrong.

Every survivor was about one frame end: a read on bind that is refused while Error already shows that sentence, in the
same frame as a From repeater bind that unbinds the record. It moves `bound`, the Fetch key and the job list and says
nothing. No hand scenario reached it, and that day's sequences reached it without showing the difference.

- **Seven were real holes.** Three hand scenarios kill them: the silent frame end, its control without From repeater
  (the record stays bound and is heard), and the first refusal, which also sets Error.
- **Two are equivalent**, and are listed in `equivalent-mutants.ts` with the reason: a frame end whose only jobs were From
  repeater binds, handed that branch's patch. It writes `bound: undefined, fetchScheduled: false` where both already hold.
  Checked over 11,750 generated plays on the interpreter: the two frame ends were reached 1,719 times and never told
  apart, and the Fetch key was never set without a fetch or read queued.

**2026-12-22, the rest of the Record:** the same could still happen on another day. 162 more mutants were killed by
generated sequences only: ten branches no hand scenario reached (one of them 4 times in 48,000 sequences), and six mutants
in branches one did reach. Eleven more hand scenarios cover them: what an answer pulses for each wiring of the two fields'
Changed, From repeater beside a pressed Fetch, a second refused Fetch, and four single holes. Interpreter only: the hand
scenarios alone now kill all 694 mutants not listed equivalent, and 50,200 fresh sequences reached no branch they miss.
