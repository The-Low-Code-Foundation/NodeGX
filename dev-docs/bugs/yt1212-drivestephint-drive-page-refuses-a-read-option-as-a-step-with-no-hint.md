---
id: YT1212-DRIVESTEPHINT
title: "drive_page refuses `{console_errors: true, expect: []}` as a step with no hint that it belongs under `read`; Claude made the mistake five times"
status: fixed
severity: low
kit: mcp
area: mcp / drive_page step validation (`scripts/devtools/drive-steps.js` :176-181, description `packages/noodl-mcp/src/tools/renderTools.ts` :212-216)
found: NodeGX YouTube series ep 1 (hiveclip session, take 1 days 3, 4, 6 and take 2 days 3, 4), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §16
commit: see `git log --grep YT1212-DRIVESTEPHINT` (w4-yt1212, 2026-12-12)
regression: packages/noodl-mcp/tests/yt1212DriveStepHint.test.ts "🔴 the measured step: `console_errors` belongs under `read`, and the refusal writes the step out"
---

What a person sees: Claude's drive fails with "Step 32 must name exactly one of tap, … watch; it names none
({"console_errors":true,"expect":[]})". It happened five times across two builds. Each time Claude had to work out
that console errors are a `read` option, not a step.

Where: `drive-steps.js` :176-181 refuses the step with no did-you-mean. The tool description's wording at
`renderTools.ts` :212-216 reads as if `console_errors` were a step.

Fix (small): when a step's keys are `read` options, say so ("`console_errors` goes under `read`"), and reword the
description.

**Fixed 2026-12-12 (w4-yt1212).** A step with no verb whose key is one only `read` takes (`console_errors`, `network_errors`, `other_origins`, `look`, `variable`, `storage`, `stub`) is refused with where it goes and the step written out: "Write it as {\"read\":{\"console_errors\":true},\"expect\":[]}". The `drive_page` description now lists the three run reads inside `read`, before its `expect`, instead of after it as if they were steps.
