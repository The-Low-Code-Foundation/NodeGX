---
id: YT1212-NOCLOCK
title: "drive_page can't move the clock, so behaviour across midnight (a habit tracker's day change) can't be tested"
status: open
severity: low
kit: mcp
area: mcp / drive_page verbs (`packages/noodl-mcp/src/tools/renderTools.ts` :205-226)
found: NodeGX YouTube series ep 1 (hiveclip session, take 1 day 5; the published app's NEXT.md :72-73), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §10
---

What a person sees: the habit tracker's day chips worked out their dates once, at mount. That was Claude's build; the
Now node's anti-pattern note does warn about it. The fixed app re-reads the date on `visibilitychange`, but its notes
still say "Not tested across a real midnight", because no tool Claude has can make a page's clock jump.

Where: `renderTools.ts` :205-226 lists the drive_page steps, and none sets or advances the time.

Fix: a `clock` step (set or advance the page's `Date`, for example with CDP `Emulation.setVirtualTimePolicy` or an
injected fake clock).
