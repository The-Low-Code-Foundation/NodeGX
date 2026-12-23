---
id: REL1222-DEF009BURSTFLAKE
title: "The public-write default test fails when its first thirty calls take longer than a second, because a token is back by the thirty-first"
status: fixed
commit: c0350f873 (branch `claude/xenodochial-diffie-3d80d9`; `git log --grep REL1222-DEF009BURSTFLAKE` finds it after a merge)
severity: low
area: "`packages/nodegx-backend/tests/def009-public-write-default.test.ts` (the `burst` helper, and the two cases P124-S1-WRITESRECORDSJS and P124-S1-WRITESHELPER)"
found: the rebuild of npm 0.2.19 on 2026-12-22, second build, in the whole backend suite on a Mac at a load of 100
evidence: "In the suite (`npx jest --runInBand`, load 100): 2 of 18 failed, both `expect(statuses[30]).toBe(429)` with `Received: 200`. Alone, twice, at the same load: 18 of 18 both times. The first build's suite and GitHub's run 51053485801 passed the file. Neither the test nor `src/ops` changed on 22 December."
---

The default for a public function that writes is 60 calls a minute with a burst of 30. The test sends 40 calls one
after another and expects the thirty-first to be refused. The bucket gives one token back every second. When the
machine is slow enough that the first thirty calls take longer than a second, the thirty-first call finds a token and
is answered 200.

The limit is working as designed. The test assumes its own speed.

What would settle it: send the burst at once (`Promise.all`), or read the refusal from the first call that is
refused and assert that it comes no later than one call per second of elapsed time allows. The same assumption is
in REL1222-SERVEAPPLIMITFLAKE (two backends kept in step), and its opposite in REL1222-CHATESTADMINLIMIT (a file too
fast for the admin limit).

**Fixed 2026-12-22** (`c0350f873`). Neither of the two proposals. Sent at once, forty calls are still answered one
after another by one process, so the limiter's checks span about the same time and the fault stays. The `burst`
helper now holds `Date.now()` still while it sends: the limiter runs in the test's process and reads that clock
(`RateLimiter.checkPolicy`), so nothing refills while the threshold is read, however long the calls take. Refill has
its own tests in `ops-rate-limit.test.ts`. The first arm (`public-writer`) had the same assumption and is covered too.

Measured: unchanged, with the calls spaced 40 ms apart (what a slow machine does), 3 of 18 failed, each
`expect(statuses[30]).toBe(429)`, `Received: 200`. Changed, same spacing: 18 of 18; with no spacing: 18 of 18 in
4.4 s. The test still fails when it should: with the limiter changed to let one call too many through
(`bucket.tokens < 0`), 4 of 18 fail (the three threshold arms and the declared budget).
