---
id: GH39-LINEARC
title: The Charts kit had no Line Chart and no Gauge, so #39's line and its meter (a Circle with a wired arc) still could not be built in a way that exports
status: fixed
severity: medium
area: library / Charts kit (`library/modules/nodegx-charts/project/noodl_modules/nodegx-charts/index.js`), export / kit nodes
found: GitHub issue #39 (The-Low-Code-Foundation/NodeGX), external report; P84 FLD-015 shipped Bar Chart and Sparkline on 2026-09-11 and left the issue open for these two; re-measured on cline-dev 2026-12-03
evidence: packages/nodegx-export/tests/gh39-line-chart-and-gauge.test.ts (24 of 24 red against the kit at HEAD, 24 green after); packages/noodl-viewer-react/tests/gh39-line-chart-and-gauge-runtime.test.tsx (6 of 6 red at HEAD, 6 green after)
regression: packages/nodegx-export/tests/gh39-line-chart-and-gauge.test.ts
commit: c61d72410
---

**What the reporter asked for.** Four chart nodes: bar, sparkline, line, and an arc or gauge. Their dashboard's charts
were built from core nodes, and those were the parts that did not survive a React export. Their meter was a `Circle`
with a wired arc, which the export refused: `renderCircle` works the arc's path out when the app is generated, from the
numbers typed into the node, so a value that arrives later has nowhere to go.

**What FLD-015 did, and what it left.** It answered "a kit" (R2, 2026-09-11) and shipped `library/modules/nodegx-charts`
with **Bar Chart** and **Sparkline**. A kit node is `role: 'custom'` in the exporter, its wired inputs become React
props, and its own script is copied into the exported app, so the editor preview, a deploy and an export run the same
code. Line and Arc/Gauge were not built, and the reply on #39 said so.

**Re-measured 2026-12-03.** The kit at HEAD registers two nodes (`nodegx.charts.BarChart`, `nodegx.charts.Sparkline`).
Placed on the `charts` fixture, a `nodegx.charts.LineChart` wired from the same Static Data was reported
`wire revenue:items->line:series has no deterministic translation in step 5` (no such kit node), and a Gauge did not exist.

**The fix.** Two nodes in the same kit, the same file, by the same rules:

- **Line Chart**: `Series`, `Value Key`, `Label Key`, the Bar Chart's `Auto Scale` / `Baseline` / `Ceiling` (the same
  `extentOf`), line, fill and dot colours on tokens, labels under the points, and the Bar Chart's selection outputs
  (Selected Index / Value / Label, then a Point Selected signal). Points sit at the centres of equal columns, so the
  labels line up with nothing measured. A gap breaks the line (the Sparkline joins across one; a labelled chart must not).
- **Gauge**: `Value`, `Minimum` / `Maximum`, `Start Angle` / `End Angle` (degrees clockwise from twelve), `Thickness` (a
  percentage of the width), `Round Ends`, arc and track colours on tokens, `Label`, `Value Text`. The arc is worked out
  when the gauge draws. Above the maximum the arc is full and the real number is shown; below the minimum there is no
  arc; a value that is not a number draws no arc and shows `—`; minimum equal to maximum uses the Bar Chart's rule (span
  1: empty at that value, full above it). Arcs are drawn in pieces of at most 90°, so a full ring is drawn rather than
  dropped. The box is cropped to the angles, so a half dial is half as tall.
- **Accessible text**: the Line Chart's SVG is `role="img"` with the numbers read out by default; the Gauge is a
  `role="meter"` with its scale, a clamped `aria-valuenow` and the shown text as `aria-valuetext`. Both take an
  Accessible Label. (The Bar Chart and Sparkline have none: GH39-CHARTSA11Y.)

The `charts` export fixture places one of each, the Gauge's value wired from the Line Chart's Selected Value, so the
emitted page hands it page state rather than a literal. The hls001 corpus golden moved by exactly the two files that
fixture change predicts (`charts/src/kits/NodegxCharts.tsx`, `charts/src/pages/Home.tsx`). Kit version 1.0.0 → 1.1.0.

**Still true:** a kit is not in the node picker until somebody installs it (FLD-015's stated cost).
