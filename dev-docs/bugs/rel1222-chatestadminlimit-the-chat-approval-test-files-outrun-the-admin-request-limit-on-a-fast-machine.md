---
id: REL1222-CHATESTADMINLIMIT
title: "The two chat-approval test files outrun the backend's admin request limit on a fast machine, so 11 tests on Node and 7 on workerd fail with 429"
status: fixed
commit: 72d59f43c (branch `claude/xenodochial-diffie-3d80d9`; `git log --grep REL1222-CHATESTADMINLIMIT` finds it after a merge)
severity: low
area: "`packages/nodegx-backend/tests/p144-chat-approvals.test.ts` and `p144-workerd.test.ts` (the set-up calls in `tests/helpers/cha.ts`: `must`, `joinRole`); the admin limit of `src/ops/model.ts` (300 a minute, burst 100)"
found: the rebuild of npm 0.2.19 on 2026-12-22, second build (cline-dev at ddfd1aaf8 merged in), on a Mac at load 4
evidence: "`npx jest --runInBand tests/ncb- tests/p144- tests/community-fnfileurl tests/bos-004`: p144-chat-approvals 35 of 46, the file took 6 s; all 11 failures read `429 Rate limit exceeded for admin requests (300/min, burst 100). Retry in 1s.` from a set-up call (7 at `POST /admin/workflow-defs`, 4 at `PUT /admin/permissions/collections/…`). With `NODEGX_CHA_WORKERD=1`: p144-workerd 37 of 44 in 5 s, 7 failures, all `role support: 429` at `joinRole`. The same groups alone: `-t CHA-004` 7 of 7 and `-t CHA-006` 4 of 4 on Node, `-t CHA-004` 7 of 7 on workerd, no 429 in any log."
---

The backend limits admin requests to 300 a minute with a burst of 100, and it does so here as designed. The test
files set an app up through admin requests, and one backend serves the whole file. On a loaded machine the file
takes long enough to stay under the limit. Phase 144's README records 46 of 46 on Node and 44 of 44 on the Worker,
measured earlier the same day, when this Mac was at a load of 50 to 500. On a quiet Mac the file finishes in 6 seconds. That leaves room for about 130 admin requests, the
file sends more, and the groups that run last (CHA-006 and CHA-004) are refused in their set-up.

No product check fails: every one of the 18 tests passes when its group runs alone.

What would settle it: the test's backend with the admin limit raised for the test, or the set-up helper waiting and
trying again when it is told `Retry in 1s`. The first keeps the test about approvals and not about the limit.

Why it matters beyond this run: GitHub's runners are slow today and may pass it, so the fault shows first on the
fastest machine, and reads as eleven red security tests.

**Fixed 2026-12-22** (`72d59f43c`). The first of the two: `roomForSetUp` in `tests/helpers/cha.ts` tells the test's
own backend, through `PUT /admin/ops`, that its admin requests are not limited (`burst: 0`), and both files call it
once the backend is up. The product's default in `src/ops/model.ts` is unchanged, and so is every other budget on
the test's backend. The setting is kept with the backend's data, so it holds after the restart case.

Measured on the same Mac, the same evening. The file sends 145 admin requests. Unchanged, at a load of 13, it failed
7 of 46 (all `role support: 429 … (300/min, burst 100). Retry in 1s.`), and at a load of 17 it passed: it sits on the
edge. With the refill scaled to a machine twenty times faster (15 a minute, burst 100), unchanged: 11 failed and 35
passed on Node, 12 of 44 failed on workerd. Changed, against the same starved refill: 46 of 46. Changed, whole, three
times in a row each: Node 46 of 46 (six runs in all), workerd 44 of 44, no 429 in any log. The Mac was at a load of
11 to 30 for those runs, not the 4 of the first measurement. With the admin class unlimited on that backend, no speed
can bring an admin 429 back.
