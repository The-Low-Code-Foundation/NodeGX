---
id: P121-KINDSTZ
title: "The event-date spec sets its clock to Lagos inside jest's copy of the environment, so it ran on the machine's own zone and could never pass on CI, which is on UTC"
status: fixed
severity: low
commit: see `git log --grep P121-KINDSTZ` (cline-dev, 2026-12-22)
area: test / `packages/noodl-mcp/tests/two005Kinds.test.ts`
found: 2026-12-22, reading the last full CI run (47353832599, 2026-12-04) after P137-LOCKFILE
evidence: "`expect(MIDNIGHT.getUTCDate()).not.toBe(MIDNIGHT.getDate())` red on CI; `TZ=UTC npx jest tests/two005Kinds.test.ts` here: 1 failed, 45 passed"
regression: "packages/noodl-mcp/tests/two005Kinds.test.ts, run with TZ=UTC, Europe/Paris and America/New_York: 46 passed in each"
---

The spec's fixture is an event at half past midnight, which a script reading the day in UTC shows on the wrong day. That
only tells the two apart where the clock is not on UTC, so the spec set `process.env.TZ = 'Africa/Lagos'`. Inside a spec
`process.env` is jest's copy and Node never reads it. On a Mac in Paris it passed by luck.

**Fixed** with a jest environment, `tests/lagosTime.js`, which runs outside the sandbox and sets the real variable for
that one file, then puts it back. `nodegx-node-spec` does the same for `batch-time.test.ts`. The mutant that reads the
day in UTC is red in every zone now, so the check has not been weakened. The template itself was never wrong.
