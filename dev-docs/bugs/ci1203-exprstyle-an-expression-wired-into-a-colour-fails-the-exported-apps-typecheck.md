---
id: CI1203-EXPRSTYLE
title: "An Expression wired into a Button's Color or Background Color exports code that fails the app's own typecheck (TS2322, null and 0 into a colour)"
status: fixed
severity: medium
area: export / Expression into a wired style sink (`packages/nodegx-export/src/emit/component.ts` `styleAttrs` → `bindingExpr`, and the Expression wrapper's load gate)
found: overnight CI fix (CI1203-UNREACHED), 2026-12-03 — `packages/nodegx-export/tests/the-templates-typecheck.test.ts` on the two Digital Bricks University templates (added 41c6e5963, 2026-11-12, never in the ledger)
evidence: 3 errors in each template's export — `src/components/FilterChip.tsx:56` ×2 (color, backgroundColor) and `src/components/InboxRow.tsx:51` (backgroundColor): "Type '0 | "var(--accent)" | "var(--surface)" | null' is not assignable to type 'BackgroundColor | undefined'"
commit: c17fd8de2
regression: packages/nodegx-export/tests/jsfun.test.ts "result into a wired colour takes String(x ?? '') at the style sink, so the export typechecks"
---

What a person sees: exporting either Digital Bricks University template to React gives an app whose `tsc` fails on three
lines, so a build that typechecks first stops.

Where: an Expression node (`selected ? 'var(--accent)' : 'var(--surface)'`) is emitted as a wrapper whose inferred
return type is `string | null | 0` — the load gate returns `null` for a NaN or a throw before an input arrives, and the
catch returns `0` after one (component.ts, the `gate?.atLoad === 'evaluate'` branch). `styleAttrs` prints the bare
call into `style={{ color: …, backgroundColor: … }}`, a `string` sink, and React's colour types take neither `null` nor
`0`. `bindingExpr` passes a `jsfun-out` through untouched (only untyped Variables, store keys, record and file fields and
a pusher's Back Result take the `String(x ?? '')` table).

Fix (small to medium): give an Expression's output at a `string` style sink the untyped table's answer, or type the
wrapper's return as the runtime's `*` (`any`) — the second moves the wrapper's signature line that
`tests/jsfun.test.ts` pins. The template ledger holds both templates at 3 until then (CI1203-UNREACHED); lower the rows
to 0 in the fix's commit.

**Fixed 2026-12-03 (c17fd8de2).** `styleAttrs` in `component.ts` now prints an Expression's unfolded `result` at a
`string` style sink (`color`, `backgroundColor`) as `String(x ?? '')`, the untyped table's answer, so React renders
exactly what it rendered before: `null` and `''` both leave the property unset, and `0` prints "0" either way. The first
try put the coercion in `bindingExpr` for every `string` sink. The export suite caught it: a placed component's typed
input (`a-logic-component-is-a-hook` E6, rocket-school's Editor `value={…Out as string | undefined}`) takes the value as
it is (EXP-021), so the coercion now sits at the style sink only. The wrapper's signature did not move. Measured: the
templates-typecheck ledger rows for both templates were red at 0 (3 errors each) before the fix and pass at 0 after.
The new jsfun test fails on the unfixed code. hls001 corpus golden unchanged, no regeneration. Full nodegx-export
suite: 186/187 files with the first try (E6 the only red), then E6, jsfun, templates-typecheck and hls001 87/87 with
the final one. Not covered: an Expression's `result` into a `string` attribute of an element (`placeholder` and its
kin) would also fail `tsc` in the same way. No template or fixture has one today (the ledger is 0 everywhere).
