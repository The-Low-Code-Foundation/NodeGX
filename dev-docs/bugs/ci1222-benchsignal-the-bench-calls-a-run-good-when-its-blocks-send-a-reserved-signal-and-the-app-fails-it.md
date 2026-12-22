---
id: CI1222-BENCHSIGNAL
title: The Visual Function test bench calls a run good when its blocks send a signal named like one of the node's own, and the app fails that run
status: fixed
commit: ee67d46d3
severity: low
area: editor / Visual Function bench (`BenchRunner.ts`)
found: CI run 51123031668, 2026-12-22; red in `test:main` since 2026-10-09 (P112-OWN008-TESTMAINRED, "not read further")
evidence: tests-unit/vfn-011/drift-gate.spec.ts "a signal — one that lands, and one the node owns and must refuse"
regression: packages/noodl-editor/tests-unit/vfn-011/drift-gate.spec.ts
---

P107-C149 (dde400937) made the runtime fail a run whose blocks send `done`, `success` and the like. The bench still copied the
older behaviour, so pressing Run in the editor said the program worked and the app then answered Failure. The bench now fails
the run with the runtime's own sentence, the signal's refusal before the output's, as the runtime orders them.
