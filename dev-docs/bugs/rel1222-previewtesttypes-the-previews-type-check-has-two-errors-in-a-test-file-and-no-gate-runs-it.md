---
id: REL1222-PREVIEWTESTTYPES
title: "`npm run typecheck:preview` reports two errors, both in one test file, and neither GitHub's Typecheck job nor the test run notices"
status: fixed
commit: 4cd708417 (branch `claude/xenodochial-diffie-3d80d9`; `git log --grep REL1222-PREVIEWTESTTYPES` finds it after a merge)
severity: low
area: "`packages/noodl-preview/tests/dep-002-full-stack-deploy.test.ts` lines 191 and 228; `.github/workflows/pr.yml` (the Typecheck job does not run `typecheck:preview`)"
found: the rebuild of npm 0.2.19 on 2026-12-22, in the quick gates of both builds
evidence: "`npm run typecheck:preview` exits 2: `error TS2339: Property 'automations' does not exist on type '{ uses: …; functions: … }'`, twice. The same two errors on both builds of 22 December (before and after phase 144). The lines came in with `8494038c5` on 2026-10-26. The preview's suite passes 165 of 165, because jest does not type-check."
---

The test reads `automations` from the deploy's result, and the type it is given has no such field. The shipped code is
not involved: every error is in the test file.

What would settle it: add the field to the type the test uses (or read it through the type that has it), then add
`typecheck:preview` to the Typecheck job in `pr.yml`, so the next one is seen the day it lands.

**Fixed 2026-12-22** (`4cd708417`). The test now reads the report through the deploy's own type (`FullStackReading`
of `src/fullStack.ts`, a type-only import) in place of a copy written out by hand, so the next field the deploy
gains is one the test may read. `typecheck:preview` is in the Typecheck job of `pr.yml`, after `typecheck:contract`.
The only gitignored build output the preview's program reads is `noodl-runtime/dist-types`, which the job's first
step has built by then.

Measured: `npm run typecheck:preview` exit 2 before (the two TS2339 lines), exit 0 after. The test file: 9 of 9.
Not measured: the new step on a GitHub runner, since nothing is pushed.
