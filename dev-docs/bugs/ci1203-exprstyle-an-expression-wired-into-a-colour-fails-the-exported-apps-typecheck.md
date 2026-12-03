---
id: CI1203-EXPRSTYLE
title: "An Expression wired into a Button's Color or Background Color exports code that fails the app's own typecheck (TS2322, null and 0 into a colour)"
status: open
severity: medium
area: export / Expression into a wired style sink (`packages/nodegx-export/src/emit/component.ts` `styleAttrs` → `bindingExpr`, and the Expression wrapper's load gate)
found: overnight CI fix (CI1203-UNREACHED), 2026-12-03 — `packages/nodegx-export/tests/the-templates-typecheck.test.ts` on the two Digital Bricks University templates (added 41c6e5963, 2026-11-12, never in the ledger)
evidence: 3 errors in each template's export — `src/components/FilterChip.tsx:56` ×2 (color, backgroundColor) and `src/components/InboxRow.tsx:51` (backgroundColor): "Type '0 | "var(--accent)" | "var(--surface)" | null' is not assignable to type 'BackgroundColor | undefined'"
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
