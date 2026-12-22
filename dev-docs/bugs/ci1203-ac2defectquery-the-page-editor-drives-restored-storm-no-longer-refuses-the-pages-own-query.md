---
id: CI1203-AC2DEFECTQUERY
title: "The page editor drive's restored write storm (D31 MUTANT) no longer refuses the page's own section query, so the spec that pairs the shipped arm's 0 with it is red"
status: fixed
commit: see `git log --grep CI1203-AC2DEFECTQUERY` (cline-dev, 2026-12-22)
regression: "the file itself, 28 of 28 on 2026-12-22; the new arm reads `DbCollection2 (/Pages/PageEditor) [query-records/query-failed]: 1`"
severity: low
area: tests / site builder page editor (SBR-007 AC2) — `packages/nodegx-backend/tests/ac2-page-editor-drag-drive.test.ts` "and the page’s own section query is never refused — the consequence a person reported"
found: overnight backend reds (P116-S13-AC2STALL re-measured), 2026-12-03
evidence: three runs alone on cline-dev 2026-12-03 (`ac2-page-editor-drag-drive.test.ts`, 441–478 s each); the WATCH lines' `by kind` histogram added in 8cc2ec762
---

The spec reads `queryFailed:0 defectQueryFailed:true`. The shipped half holds (the shipped page editor raises nothing:
`by kind: {}`). The MUTANT half is false: with D31's nine `runOnChange` keys put back to `true`, the storm comes back
(about 84,000 `SetDbModelProperties (/Admin/SectionRow) [record/storage-op-failed]` and 2,500
`JavaScriptFunction (/Admin/SectionRow) [runtime/cyclic-loop]` per arm) but the page's `DbCollection2` raises **no**
`query-records/query-failed` at all, and the three cards stay drawn (`cardsAtEnd: 3`).

The arm with the editor's refetch wire also removed (`itemOutputSignal-Changed → storageFetch`) reads the same counts
(79,780–84,152 writes, ~2,500 cycles, 0 query raises), so in today's storm that refetch edge contributes nothing inside
the window: the page never re-runs its query, so the limiter has nothing of the page's to refuse. In s31 (2026-08-30)
it did. Not measured: why. Candidates, none checked: nearly every write now fails (most raise "Rate limit exceeded",
others "Failed to save." with no reason, which looks like the browser refusing requests itself), so `save.done` and
the row's `Changed` rarely fire; C34's put-back on a refused save; and a renderer at 100% CPU and ~5.5 GB starving the
query's debounce timer.

What a person sees: nothing. This is a reading of a MUTANT, not of the shipped template; the shipped page editor is
quiet. The red is the known-firing half of the spec: nothing in the drive now shows that `queryFailed` CAN count.

Fix options, for whoever picks this up (not done, because each changes what the spec claims): (a) find a mutant in
which the page's query is refused again, and pair with that; (b) pair the shipped `queryFailed:0` with a different
known-firing reading of the same counter (for example a query the drive makes fail on purpose), and say in the spec that
the storm no longer reaches the page's query. Not (c) dropping the defect half: that makes the shipped 0 unfalsifiable.

**Fixed 2026-12-22 by option (b).** A new arm is the shipped page editor with its section query pointed at a collection
nobody may read, so the backend refuses it (`Permission denied`) and `queryFailed` counts 1. The shipped 0 is paired with
that. The storm arm still proves that the writes come back. Why the storm no longer reaches the page's query is still not
measured.
