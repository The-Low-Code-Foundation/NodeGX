---
id: GH27-INSTANCEVALUE
title: A size set on a component instance was checked by nothing, so a bare number or "40px" drew the wrong box with 0 errors (and the input's name was blamed)
status: fixed
severity: medium
area: mcp / validate (`packages/noodl-mcp/src/validate.ts` `instanceValueDiagnostics`)
found: GitHub issue #27 (The-Low-Code-Foundation/NodeGX), external report; measured on cline-dev 2026-12-03
evidence: packages/noodl-mcp/tests/gh27InstanceValueReachesItsPort.test.ts (both arms red with the check unhooked; the render arm prints the table below)
commit: fa8cbc004
kit: mcp
regression: packages/noodl-mcp/tests/gh27InstanceValueReachesItsPort.test.ts "the door accepts the object form, and refuses a bare number and \"40px\" for `height` and `level` alike"
---

**What the reporter saw.** A component rooted in a Group, a Component Inputs port `height` wired to the Group's
`height`, two instances setting different heights: both drew the same box, and validation said 0 errors. Renaming
the input to `level` seemed to fix it, so the report blamed the name: an input named like a root port is "swallowed".

**Measured 2026-12-03 (headless render, 1280x900, instance in a column wrapper).** The name does nothing. There is no
shadowing rule anywhere (the runtime's `componentinstance.ts` routes instance inputs only to its `Component Inputs`
nodes; nothing matches root ports by name).

| instance value          | input `height`              | input `level`               |
|-------------------------|-----------------------------|-----------------------------|
| `{value: 40, unit: px}` / 120 | **40px / 120px**      | **40px / 120px**            |
| `40` / `120` (bare)     | 0px tall, flex-grow 40 / 120 | 0px tall, flex-grow 40 / 120 |
| `"40px"` / `"120px"`    | 0px, the 100% default kept  | 0px, the 100% default kept  |
| unwired `height` input  | default box, value never reaches the root | n/a           |

A Circle-rooted control (`size` vs `dia` wired to `Circle.size`, a plain number port) also rendered identically by
name: 40/120 numbers and "40px" strings all worked under both names.

**Mechanism.** The value shape, not the name. A bare number is merged into the port's `%` and on the parent's main
axis becomes flex-grow (#26's mechanism, FLD-004). `"40px"` is not a size to the runtime
(`dimensions/not-a-dimension`, `react-component-node.ts`) and the port keeps its default. The same values written on
the Group itself are refused at the door (`unitless-dimension`, `invalid-parameter-value` with the `{value, unit}`
suggestion). On an instance nothing looked: instance parameters are not catalog ports, and FLD-004's
`wired-dimension-becomes-grow` deliberately abstains at component instances.

**Fix.** `instanceValueDiagnostics` follows an instance's parameter into its component (Component Inputs port of that
name, then each node port it is wired to) and judges it by that port's own rules, for ports that carry units, under
the codes the same value gets on the port itself. So `height: 40` on an instance now gets `unitless-dimension`
(blocking for authored output, alternatives `{value:40, unit:"px"}` / `%`) and `"40px"` gets
`invalid-parameter-value` with the suggestion `{"value":40,"unit":"px"}`, whatever the input is called. The views
the precondition checks read now carry each component's wires, from the same staged or on-disk files as its nodes,
so the plan door, `validate_component` and `validate_project` all see it.

**Not done, on purpose.** The proposed `input-shadows-root-port` diagnostic: the measurement says it would be a false
error (the colliding name renders exactly like the renamed one). A wire through a node in between, or into a nested
instance, is not followed.
