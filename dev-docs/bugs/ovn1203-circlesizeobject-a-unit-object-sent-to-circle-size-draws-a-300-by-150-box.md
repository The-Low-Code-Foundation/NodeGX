---
id: OVN1203-CIRCLESIZEOBJECT
title: A `{value, unit}` object sent to a Circle's Size draws a 300×150 box instead of a circle of that size
status: open
severity: medium
area: runtime / Circle (Size port)
found: overnight housekeeping 2026-12-03, side observation while measuring GH27-INSTANCEVALUE (headless render, a Circle control wired to `Circle.size`)
evidence: reported by the GH27 measuring run, not re-measured on its own; see dev-docs/bugs/gh27-instancevalue-a-size-set-on-an-instance-was-checked-by-nothing-and-the-name-was-blamed.md for the harness
---

While measuring GitHub #27, a Circle whose Size was set to the object form the validator now teaches for dimension
ports (`{"value":40,"unit":"px"}`) rendered as a 300×150 box (the default canvas size of an unsized element), not a
40 px circle. `Circle.size` may be a plain number port rather than a dimension port, in which case the validator's
advice must not apply to it; or the Circle should read the object form. Needs a measurement: what `Circle.size`
declares (type/unit), what the runtime does with each shape (number, "40px", object), and whether
`instanceValueDiagnostics` (fa8cbc004) ever suggests the object form for a Circle's size.
