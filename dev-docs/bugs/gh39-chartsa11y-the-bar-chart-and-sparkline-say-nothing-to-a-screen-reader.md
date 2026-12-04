---
id: GH39-CHARTSA11Y
title: The Charts kit's Bar Chart and Sparkline say nothing to a screen reader — no role, no accessible name
status: fixed
commit: 786b947c7
regression: packages/nodegx-export/tests/gh39-line-chart-and-gauge.test.ts "Bar Chart and Sparkline — what a screen reader hears (GH39-CHARTSA11Y)"
severity: low
area: library / Charts kit (`library/modules/nodegx-charts/project/noodl_modules/nodegx-charts/index.js` `BarChartComponent`, `SparklineComponent`)
found: GH39-LINEARC, 2026-12-03, while giving the two new chart nodes accessible text "as the Bar Chart does"
evidence: index.js at 3cd0114cb — neither component sets `role`, `aria-label` or `aria-*` on any element (grep `aria-` / `role:` in the two functions: 0 hits)
---

A person using a screen reader meets a Bar Chart as a run of unnamed `div`s (the bars, with no text) followed by the
month labels, and a Sparkline as an unnamed `svg` with nothing at all. Nothing says it is a chart or what it shows.

The Line Chart and Gauge added by GH39-LINEARC do this already: the Line Chart's `svg` is `role="img"` whose name reads
the numbers out with their labels unless an **Accessible Label** port says otherwise, and the Gauge is a `role="meter"`.
The same for the first two is small: an `ariaLabel` port on each, `role="img"` plus the generated name on the Bar
Chart's row container and on the Sparkline's `svg`, and two rows in `packages/nodegx-export/tests/fld015-charts-that-export.test.ts`
(or the GH39 test's render describe). It changes the emitted `NodegxCharts.tsx` wrapper (one more prop each), so the
hls001 corpus golden moves for `charts` only.

**2026-12-03, fixed at 786b947c7.** Re-measured first: `grep -n "aria-\|role:"` in `BarChartComponent` / `SparklineComponent`
still 0 hits. The Bar Chart's row container is now `role="img"` named "Bar chart, 4 bars: Jan 32, Feb 48, Mar 41, Apr 67"
(a gap reads "no value"; one bar is "1 bar"); the Sparkline's `svg` is `role="img"` named "Sparkline, 4 points: 32, 48,
41, 67". Each has an **Accessible Label** port (`ariaLabel`, group Labels) that replaces the generated name, by the Line
Chart's rule (whitespace alone is no label). Kit 1.1.0 → 1.2.0; the kit README's "What a screen reader hears" covers all
four; the export fixture's copy is byte-identical. Tests: 5 new rows in `gh39-line-chart-and-gauge.test.ts` (5 red / 24
green before, 29/29 after); hls001 golden moved exactly the predicted key, charts `src/kits/NodegxCharts.tsx`; the whole
nodegx-export suite 187/187 suites, 5701 passed; the viewer parity test `gh39-line-chart-and-gauge-runtime.test.tsx` 6/6.
No `kit:` line: the Charts kit is a library module, not one of the packages `bugs.js` accepts.
