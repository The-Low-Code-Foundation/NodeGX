---
id: YT1212-NOCLOCK
title: "drive_page can't move the clock, so behaviour across midnight (a habit tracker's day change) can't be tested"
status: fixed
severity: low
kit: mcp
area: mcp / drive_page verbs (`packages/noodl-mcp/src/tools/renderTools.ts` :205-226)
found: NodeGX YouTube series ep 1 (hiveclip session, take 1 day 5; the published app's NEXT.md :72-73), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §10
commit: see `git log --grep YT1212-NOCLOCK` (w4-yt1212, 2026-12-12)
regression: packages/noodl-mcp/tests/yt1212DriveClock.test.ts "🔴 it runs on across midnight, moves on by advance_ms, and a reload keeps it"
---

What a person sees: the habit tracker's day chips worked out their dates once, at mount. That was Claude's build; the
Now node's anti-pattern note does warn about it. The fixed app re-reads the date on `visibilitychange`, but its notes
still say "Not tested across a real midnight", because no tool Claude has can make a page's clock jump.

Where: `renderTools.ts` :205-226 lists the drive_page steps, and none sets or advances the time.

Fix: a `clock` step (set or advance the page's `Date`, for example with CDP `Emulation.setVirtualTimePolicy` or an
injected fake clock).

**Fixed 2026-12-12 (w4-yt1212).** `drive_page` has a `clock` step: `{clock: "2026-12-31T23:59:50"}` sets the page's `Date` (local time unless the text names a zone) and it runs on from there; `{clock: {advance_ms: n}}` moves it on. It holds across reloads and navigations, and at the start of the list it is set before the page first loads, so an app that works out "today" as it mounts meets it. `new Date()`, `Date()` and `Date.now()` read it; timers still take the real time they ask for, and `performance.now()` is not moved. Driven in a real headless Chrome: 23:59:58 became the next day two seconds later.
