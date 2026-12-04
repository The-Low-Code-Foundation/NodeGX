---
id: NPMAUDIT-COUNTERLOOPS
title: The MCP's canonical click counter loops in the runtime when its Value box reads ticked ("Cyclic loop detected"), so the latch its description promises is not the graph it hands out
status: fixed
commit: 5f965fc53
kit: mcp
regression: packages/noodl-mcp/tests/npmauditCounterLoops.test.ts "no example feeds a node its own output behind a wired control signal with the box unanswered (the loop)"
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

## Fixed (2026-12-03, overnight)

Re-measured first, on HEAD 1c1f29742, with the runtime arm over the example exactly as `get_example` hands it out
(`packages/nodegx-export/tests/the-mcp-latch-examples-run.test.ts`): "Expression (/Click Counter): Cyclic loop detected",
the same for the Number, "the page did not settle".

The examples are authored in `docs/node-catalog/examples/<id>.json`; `node-catalog-enriched.json` is generated from them
by `scripts/node-catalog/merge.js`. The sources were fixed and the catalog and node pages regenerated (`merge.js`,
`generate-node-docs.js`). Every box is written `false` first in its node's parameter bag (queued inputs drain in key
order), and the descriptions that explained the latch by the old "Set connected makes Value passive" rule now name the box.

**The sweep.** The editor's own planner (`planRunOnValueChangeMigration`) over all 116 examples lists every box left
unanswered behind a wired control signal (Set, Run, Evaluate, Fetch, Filter). Each was judged against its graph and words.
Stated `false` in 11 examples:

| example | node(s) | what a person got with the box unset |
|---|---|---|
| var-click-counter | counter, has_clicked | the cyclic loop; the hint shown before any press |
| var-remember-name-across-screens | draft | the name never reached the other screen: typing stored it, Save's Set reported Unchanged, Done never fired (measured in the arm) |
| var-avatar-picker-responsive | has_picked | the "picked" row shown before any pick |
| function-compute-on-run | format_price | the price formatted while typed, before the press (measured) |
| validate-before-submit | gate | the sign-up sent while a valid entry was being typed |
| community-dropzone | condition | the file picker asked to open on load, without a gesture |
| community-email-signup-validat | email-input-not-empty, check-email-is-valid, check-if-user-exists (5 boxes) | the database asked on every keystroke, against the debounce the description teaches |
| community-tinymce-text-editor | load-module | the loader run before the element mounted |
| community-tiptap-text-editor-r | run-the-editor-function-with-that-name | "Invalid Editor" thrown on load (measured in the arm) |
| community-tiptap-text-editor | create-text-editor (3), model2 (2) | the editor created more than once |
| comp-placement-contract-avatar | name_pressed | the name shown before any face was pressed |

Left unset on purpose (ticked is what they teach, or the box governs nothing), each named with its reason in the MCP
test's `MEANS_TICKED`: four Conditions nothing feeds; the cloud queries and User nodes that load on open and refresh;
the audio recorder's blob check, the quantity stepper's readout, and the Tiptap editor's HTML read and draft save.

**Regressions.** `packages/noodl-mcp/tests/npmauditCounterLoops.test.ts` (14 rows, 14 fail on HEAD's catalog): no
self-fed node with its box unanswered, each latch states its boxes, and every other unanswered box is one the sweep
named — a new example cannot leave the question open. `packages/nodegx-export/tests/the-mcp-latch-examples-run.test.ts`
(14 rows; 5 failed before): every example the runtime arm carries (7 of 116; the rest need a backend, a module or a
page router) mounts and settles as shipped, the three latch examples do what their words say press by press, and a
control section puts the boxes back to unset and reads the loop, the early price and the lost name.

