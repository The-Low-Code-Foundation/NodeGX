---
id: OVN1203-CIRCLESIZESILENT
title: A Circle sent a Size that is not a number ("40px", a {value, unit} object) draws an empty box and says nothing
status: fixed
severity: low
area: runtime / Circle (Size port)
found: overnight housekeeping 2026-12-03, while fixing OVN1203-CIRCLESIZEOBJECT
evidence: dev-docs/bugs/ovn1203-circlesizeobject-a-unit-object-sent-to-circle-size-draws-a-300-by-150-box.md (the measured table)
commit: 266c093da
regression: packages/noodl-viewer-react/tests/ovn1203-circle-size-not-a-number.test.ts "\"40px\" keeps the previous size and raises circle/size-not-a-number, suggesting 40"
---

`Circle.size` is a plain number port. The runtime's plain-prop setter (`defineRegularInputProp`'s last branch,
`packages/noodl-viewer-react/src/react-component-node.ts`) passes whatever arrives straight to `Circle.tsx`, which puts
it on `<svg width height>` and into its path maths. Measured with `renderToStaticMarkup`:

- `"40px"`: the svg is 40px by 40px but the circle path is `M NaN NaN A NaN …`, so an EMPTY 40 px box. (The GH27
  measurement wrote that "40px" on a Circle "worked": it read the box size, not the drawing.)
- `{value: 40, unit: "px"}`: svg width `"[object Object]"`, so the browser's 300×150 SVG default, also empty.
- A Square/Triangle/Polygon/Star gets `L [object Object] 0` or `L 40px 0` in its path, also nothing drawn.

The validator now refuses both shapes at every door (OVN1203-CIRCLESIZEOBJECT), but a value can still reach the port
over a wire at run time (an Expression or Function output, a `*` Component Input fed from data), and then nothing
says why the shape vanished. Proposed fix, small: in the Circle (or a number-port guard in the setter), read a
numeric string as its number, and for anything else raise a runtime diagnostic in the `dimensions/not-a-dimension`
style and keep the previous size. Whether to also accept `{value, unit: "px"}` / `"40px"` silently is a choice; the
port's documented shape is a number of pixels.

**Fixed 2026-12-03 (266c093da).** Re-measured first, against the real compiled Size setter off the Circle's definition:
`"40px"`, `{value: 40, unit: "px"}`, `"big"`, `true` and `"var(--space-4)"` all went straight onto the prop with no
error. Now `circle.ts` declares `refuse: sizeIsNotANumber` on Size, and the plain-prop setter in
`react-component-node.ts` honours an opt-in `refuse` hook: the value is dropped, the previous size is kept (the shape
stays drawn), and the node raises `circle/size-not-a-number` ("\"Size\" was sent \"40px\", which is not a number, so
the shape would draw nothing. Size is a number of pixels: send 40. The previous size is kept."). A number or a numeric
string goes through untouched, and `undefined`/`null` still clear. No other node's number ports change (the hook is
opt-in). This covers OVN1203-CIRCLESIZEOBJECT's object at run time too; its door half was already fixed (51816656d).
The node spec models Size as look (R10, read by no output), so it gains no scenario; the catalog is unchanged
(`catalog:check` clean). noodl-viewer-react suite 174/174 suites, 2021/2021 tests.
