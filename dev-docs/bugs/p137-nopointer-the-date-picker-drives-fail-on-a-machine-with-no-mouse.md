---
id: P137-NOPOINTER
title: "Every drive that picks a day in the Date Picker's calendar fails on CI: the runner has no mouse, so the picker keeps the browser's own date control and the calendar never exists"
status: fixed
severity: low
commit: see `git log --grep P137-NOPOINTER` (cline-dev, 2026-12-22)
area: test / `scripts/devtools/render-report.js` (the headless Chrome every drive shares)
found: 2026-12-22, CI run 51088066698, the first in which these files could start (P137-BACKENDDIST)
evidence: "`calendar open: gave up after 5000ms; last reading false` or `calendarOpened: false` in tpl008-projects-drive, tpl008-todo-drive, tpl008-recurring-demo-drive, isl046-d81-routine-dates-drive and two-005-kinds-drive. Here, isl046 with Chrome told it has no pointer: the same 7 cases red with the same message"
regression: "the five files themselves, in CI"
---

The Date Picker prefab draws its own calendar only where `matchMedia('(pointer: fine)')` holds; elsewhere it leaves the
browser's own date control, which is right for a phone. Headless Chrome on a runner with no input device reports
`(pointer: none)`. A Mac reports a mouse, so the files pass there.

Not a product fault: a person with no mouse still gets a date control that works.

Fixed in the shared harness: Chrome is started with `--blink-settings` saying it has a mouse, because the harness clicks
as one. It applies to `render_report` too, so a report made on a server draws what a desktop visitor sees.
`Emulation.setTouchEmulationEnabled` still makes a page a touch screen.
