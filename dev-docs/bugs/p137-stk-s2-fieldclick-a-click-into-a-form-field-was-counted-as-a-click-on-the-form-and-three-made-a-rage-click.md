---
id: P137-STK-S2-FIELDCLICK
title: "The where script counted a click into a form field as a click on the form (its `data-step`), and three fields clicked within a second as a rage click"
status: fixed
severity: medium
area: "where script / clicks and rage clicks (`packages/nodegx-where-contract/browser/nodegx-where.js`, `onClick`, `controlOf`)"
found: P137 STK S2 s1, 2026-12-11 (the real-Chrome drive, `s2/drive-senders.mjs`)
evidence: "MEASURED: `drive-senders.mjs <node backend> --sender plain --check` failed with 34 clicks on /delivery named \"delivery\" (the form's data-step: one per field a visitor clicked before typing) and a rage click \"delivery\" on /delivery in 5 visits (the buy visits click name, phone and address within a second). The jsdom journey had passed, because it sets field values without clicking. The same failure on the React shop. After the fix: CHECK PASSED on all four arms (plain and React, Node and workerd)."
commit: 5085bdf1b
regression: packages/nodegx-where-contract/tests/where-script.test.ts "each guard alone: three clicks in one field are no rage; a field in a data-step box, or help text in the form, no click"
---

A builder would have read, on Journeys, that people click the delivery form over and over and rage at it, when they
were only filling it in. Found before the slice was merged.

Where: `CONTROL` included `[data-step]`, so `closest()` from an input found the form; and rage detection grouped
clicks by that control.

Fixed: a click into a text field (`textarea`, `select`, an `input` that is not a button) is typing: no click, no rage.
A form's own `data-step` names the form (its submits), so `[data-step]:not(form)` is the control. Each guard has its own
test, red without it (the mutant runner in the S2 session log).
