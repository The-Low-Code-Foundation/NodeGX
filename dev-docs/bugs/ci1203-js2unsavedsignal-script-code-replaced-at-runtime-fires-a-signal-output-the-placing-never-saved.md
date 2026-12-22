---
id: CI1203-JS2UNSAVEDSIGNAL
title: "Script (Javascript2): code replaced while the app runs fires a signal output the placing never saved on the runtime; the spec says nothing is sent"
status: open
severity: low
area: runtime / Script (`packages/noodl-viewer-react/src/nodes/std-library/javascript.ts`) against its spec (`packages/nodegx-node-spec/src/nodes/script.ts` v2)
found: overnight CI fix (CI1203-UNREACHED), 2026-12-03 — the runtime conformance run on seed 20789 (one generated divergence, sequence seed 2671530217); conforms on the runtime on 20790 (2026-12-03)
evidence: shrunk by hand and played on both sides (interpreter adapter vs `withViewerNodes(runtimeTarget())`), outputs wired got, done. Placing = the `signals` fixture (define, outputs got/done); steps — set code to the `node` fixture (Node object API, `Script.Outputs.tick()` in `Script.Signals.go`), settle, signal go, settle. Interpreter trace ends at the settle; runtime adds `{"t":"signal","port":"tick"}`
kit: node-spec
---

What a person sees: nothing. A saved Script cannot have its Code replaced while the app runs (Code is edit-only), and
nothing can be wired to an output the saved project does not have. The only cost is the conformance run: on a day whose
seed generates this shape, `Javascript2 conforms on the runtime` is red (2026-12-02, seed 20789).

The disagreement: spec v2 (`changes`, NSP-020 §6.6) says a write to an output the placing never saved sends nothing,
because the runtime registers the saved ports alone at each read (javascript.ts :431-433). A
signal output the new code declares still fires on the runtime (the path inside javascript.ts not traced), and the
interpreter fires only signals the placing saved (script.ts :383).

Fix, either side (small): the spec fires a signal the code declares even when the placing did not save it (a version
bump with its changes entry and a golden rewrite), or the runtime's output proxy fires only registered outputs. Which one
is the runtime owner's call; the spec is the cheaper change because no app can reach the case. A hand scenario pinning
the chosen behaviour then stops the day seed deciding the run's colour.

**2026-12-22:** the hand scenario that names this case was in the spec, and `conformance.test.ts` accepts it, but
`script-contract.test.ts`'s control did not, so `test:packages` was red in the last full CI run (4 December, run 47353832599).
The control now expects exactly this one scenario. The disagreement itself is still open.
