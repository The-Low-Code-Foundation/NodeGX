---
id: GH39-CHARTSA11Y
title: The Charts kit's Bar Chart and Sparkline say nothing to a screen reader — no role, no accessible name
status: open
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
