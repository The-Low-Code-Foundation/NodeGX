---
id: NPMAUDIT-COUNTERLOOPS
title: The MCP's canonical click counter loops in the runtime when its Value box reads ticked ("Cyclic loop detected"), so the latch its description promises is not the graph it hands out
status: open
severity: high
area: mcp / examples (`packages/noodl-types/src/node-catalog-enriched.json` example `var-click-counter`)
found: 2026-12-03, overnight, fixing NPMAUDIT-EXPORTDEADCOUNTER — grading the example in the runtime before grading the export
evidence: `packages/nodegx-export/tests/helpers/runtime-mounted-arm.js` over the example written as a v2 project (`tests/helpers/mcp-example-desk.ts`) with the Number's `runOnChange-value` unset or true — re-measured 2026-12-03, as shipped and with the box `true`: the runtime logs "[noodl] Expression (/Click Counter): Cyclic loop detected [runtime/cyclic-loop]", the same for the Number, and the arm stops with "the page did not settle"; with the box `false` the same arm reads 0, 1, 2, 3 over three presses
---

The example's description says Set "is connected, [so] the incremented value is only committed when the Button's
onClick fires — the latch is what makes the feedback loop safe". That holds only when the Number's **Value** box
(Run On Value Change) is unticked. The example leaves `runOnChange-value` unset on `counter` and `has_clicked`, and an
unset box means ticked to the runtime and to the MCP door (P109 ISL-018 pins it ticked when it writes; a format-5
project reads it ticked). Ticked, Set is additive (NDA-017): Value writes every arrival through, the Expression feeds
the Number its own `count + 1`, and the runtime stops the loop. Only an editor load of a format-4 project unticks it
(the NDA-017 migration), which is why the example looks right when opened there.

So an agent that builds the canonical counter by copying `get_example` into a new project gets a counter that loops.

Fix (the MCP's, not the export's): state `"runOnChange-value": false` on `counter` and `has_clicked` in the example, and
grade it with the runtime arm (press three times, read 0, 1, 2, 3). The export now translates the unticked reading as
the latch and refuses the ticked one by name (NPMAUDIT-EXPORTDEADCOUNTER); its test states the box `false` on its own
desk for this reason (`packages/nodegx-export/tests/the-mcp-examples-export.test.ts`, `latched`).
