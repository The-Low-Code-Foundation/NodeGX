---
id: P137-DAYSEEDREACH
title: "23 of the 29 day seeds from 2026-12-22 to 2027-01-19 turn the runtime's conformance run red, in 19 specs: mutants only generated sequences kill"
status: open
severity: medium
kit: node-spec
area: "`packages/noodl-runtime/test/node-spec/conformance.test.ts` (every spec, 200 sequences on the UTC day's seed, every mutant); hand scenarios in `packages/nodegx-node-spec/scenarios/`"
found: P137, 2026-12-22, checking every spec after P137-DAYSEED
evidence: "Interpreter, all 125 specs, seeds 20809 to 20837, scenarios as of bae2f686b. On the runtime, all nine predicted spec-and-day pairs tried were red, mutant survivors only, no divergence: SSE and Button 20813; SSE, Dropdown (`net.noodl.controls.options`) and JavaScriptFunction 20814; Drag 20816; String 20817; Timer and Boolean To String 20824"
---

The test takes its seed from the UTC day and wants every mutant killed. A mutant no hand scenario kills depends on that
day's 200 sequences. When they reach its branch and don't show the difference, CI is red though no code changed.

**How wide:** 54 of the 125 specs have no such mutant in these 29 days. 71 have at least one. Most are never red in the
window: States has by far the most (about 26,000, from combinations of its fields) and no red day.

**The red days** (none on 20809 to 20812, 20822 and 20832):

| Seed | Day | Specs |
|---|---|---|
| 20813 | 12-26 | Button, SSE |
| 20814 | 12-27 | Checkbox, Dropdown, SSE, JavaScriptFunction |
| 20815 | 12-28 | Radio Button |
| 20816 | 12-29 | Drag, Radio Button |
| 20817 | 12-30 | String, Text Input, Text, FilterDBModels |
| 20818 | 12-31 | Text Input, Drag, SSE, noodl.cloud.removeuserfromrole |
| 20819 | 01-01 | Button, WebSocket |
| 20820 | 01-02 | Dropdown |
| 20821 | 01-03 | Button, WebSocket, SSE |
| 20823 | 01-05 | Dropdown, SSE |
| 20824 | 01-06 | Boolean To String, Timer, WebSocket, SSE |
| 20825 | 01-07 | Checkbox |
| 20826 | 01-08 | Page Stack, DbCollection2, FilterDBModels |
| 20827 | 01-09 | WebSocket, noodl.cloud.removeuserfromrole |
| 20828 | 01-10 | Range, Radio Button, SSE |
| 20829 | 01-11 | WebSocket |
| 20830 | 01-12 | Text Input |
| 20831 | 01-13 | Button |
| 20833 | 01-15 | Text Input |
| 20834 | 01-16 | Drag |
| 20835 | 01-17 | Text Input, StreamBuffer |
| 20836 | 01-18 | Text Input |
| 20837 | 01-19 | Button, WebSocket |

**More sequences is not the fix.** Each of the 58 survivors was tried on up to 4,800 more sequences of its own day's seed,
20 seconds a day at most:

- 26 were killed, so they are real holes a hand scenario can close.
- 29 sit in branches those sequences never entered again. Most are one family: a person's act (hover, press, leave, blur,
  key) on a form control in the frame where the control leaves the page.
- 3 were entered again and not told apart (two WebSocket `afterInputs` swaps, one of them entered 67 times, and a Text
  Input `person.leave` swap). They may be equivalent. Not checked yet.

Giving an unlucky day more sequences would clear three of the 23 days.

**What would close it:** hand scenarios for the 19 specs, as P137-DAYSEED did for Record. That clears the days above. A day
after 01-19 can still draw a rare branch of another spec, so the check needs running again before then.
