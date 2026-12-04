---
id: OVN1203-CIRCLESIZEOBJECT
title: A `{value, unit}` object sent to a Circle's Size draws a 300×150 box instead of a circle of that size
status: fixed
severity: medium
area: mcp / validate (`instanceValueDiagnostics`), Circle (Size port)
found: overnight housekeeping 2026-12-03, side observation while measuring GH27-INSTANCEVALUE (headless render, a Circle control wired to `Circle.size`)
evidence: packages/noodl-mcp/tests/ovn1203CircleSizeTakesANumber.test.ts (the measured table in its header)
commit: 51816656d
kit: mcp
regression: packages/noodl-mcp/tests/ovn1203CircleSizeTakesANumber.test.ts "a number and a numeric string go through; \"40px\" and {value:40, unit:\"px\"} are refused, and the number is suggested"
---

While measuring GitHub #27, a Circle whose Size was set to the object form the validator now teaches for dimension
ports (`{"value":40,"unit":"px"}`) rendered as a 300×150 box (the default canvas size of an unsized element), not a
40 px circle. `Circle.size` may be a plain number port rather than a dimension port, in which case the validator's
advice must not apply to it; or the Circle should read the object form. Needs a measurement: what `Circle.size`
declares (type/unit), what the runtime does with each shape (number, "40px", object), and whether
`instanceValueDiagnostics` (fa8cbc004) ever suggests the object form for a Circle's size.

**Measured 2026-12-03.**

- `Circle.size` is a plain `number` port, no units, default `'100'`, in `circle.ts` and in the enriched catalog. The
  runtime passes it as it comes (`defineRegularInputProp`'s plain branch) to `<svg width height>` and the path maths.
- `renderToStaticMarkup` of `Circle`: `40` and `"40"` draw a 40 px circle. `"40px"` gives a 40 px svg with the path
  `M NaN NaN A NaN …`, an empty 40 px box. `{value: 40, unit: "px"}` gives width `"[object Object]"`, so the browser's
  300×150 SVG default, also empty. The report was right, and "40px" is broken too: the GH27 note that it "worked" on a
  Circle read the box size, not the drawing.
- Set on the Circle itself, the plain validator already refused both (`invalid-parameter-value`, "expects a number",
  error). Through an instance wired to `Circle.size`, `instanceValueDiagnostics` skipped every port without units,
  so both went through with 0 findings. It never suggested the object form for this port; it said nothing.

**Fix (51816656d).** `instanceValueDiagnostics` also judges a plain `number` port by that port's own rule, under the
same code and severity the value gets on the port itself, with the pixel count as the suggestion when the value
still says it (`"40px"`, `{value: 40, unit: "px"}` → `40`). No suggestion or alternative for `Circle.size` mentions a
unit. The Circle's runtime reading is unchanged (the port takes a number); the silent empty drawing a wired bad value
still gives is filed as OVN1203-CIRCLESIZESILENT. The exporter is unaffected: `size` is not a dimension port.
