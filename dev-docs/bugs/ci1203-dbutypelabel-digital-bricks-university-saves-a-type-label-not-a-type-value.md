---
id: CI1203-DBUTYPELABEL
title: "The Digital Bricks University templates save a Set Record Properties property type as its label (\"String\", \"Boolean\"), not its value"
status: fixed
severity: low
area: templates / digital-bricks-university and digital-bricks-university-demo — SetModelProperties `type-<property>` parameters
found: overnight CI fix (CI1203-UNREACHED), 2026-12-03 — `packages/noodl-runtime/test/node-spec/nsp-020-port-context.test.ts` red on the two templates
evidence: 18 `"type-value": "String"` and 2 `"Boolean"` on SetModelProperties nodes across the two templates (Library/Checklist row, Library/Resource row, Templates/Template item row, Checkin/Question), added in 41c6e5963 (2026-11-12). The selector's values are `string`, `boolean`, `number`, `date`, `array`, `object`, `*`; "String" and "Boolean" are its labels
commit: 84959b4de
regression: packages/noodl-runtime/test/node-spec/ci1203-property-type-values.test.ts
---

What a person sees: nothing today. The property's port is read as Any either way. Before the runtime fix in
CI1203-UNREACHED, the runtime announced the port's type as "String", a type no editor knows. Not measured: what the
editor's Type dropdown shows for such a property (likely none of its seven choices selected).

Where: the template files were written by hand (or by a tool) with the label where the value belongs. The runtime now
reads any saved value that is not one of the seven as Any (`modelcrudbase.ts` `_updatePorts`), as the spec draws it.

Fix (small): rewrite the 20 values in the two templates to the lower-case values (`string`, `boolean`), or drop them so
the port stays Any. Then re-run `npx jest test/node-spec/nsp-020-port-context.test.ts` in packages/noodl-runtime and the
templates' own checks. Not done in the overnight run: the templates are another lane's work.

**Fixed 2026-12-03 (84959b4de).** The 20 values are now `string` (18) and `boolean` (2), the same in both templates (the
demo's four page graphs stay byte copies of the template's). Runtime behaviour does not change. Only `array` and
`object` change what `_pushInputValues` writes, and a `string` port changes a value only for an object or array from an
object/array-declared output (`_setValueFromConnection`). Every wire into these ports comes from a Text Input's text, a
Checkbox's `checked` or an Options `value`. The ports are now announced as `string`/`boolean` where they read as Any.

Regression: `packages/noodl-runtime/test/node-spec/ci1203-property-type-values.test.ts` sweeps every committed v2 project
(nsp-020's corpus) for a saved `type-<p>` of a listed property that is not one of the seven values, and refuses an empty
population. It failed on the unfixed demo file (2 rows) and passes after.

Shared source? No. The mistake came with the port from the separate digital-bricks-university repository (41c6e5963),
which is not on this machine and may still carry the labels. Nothing in this repo writes these parameters: no noodl-mcp
tool or template generator does, and the noodl-mcp validator checks no enum parameter values at all. A repo-wide search
found no other project with a label-valued `type-*`. The new sweep guards every template from here on.

Tests: the new test and nsp-020 10/10; noodl-runtime suite 219/219 files (1 skipped), 3896 passed; noodl-mcp
`tests/tpl0 tests/own031 tests/def038`: 1249 passed, 4 failed (the known untracked `templates/nightbook` reds); the
nodegx-export templates-typecheck holds 0 for both. The template's own `tools/check-demo.mjs` cannot run in this repo
(OVN1203-DBUCHECKDEMO); `diff -rq` of the two `components/` folders differs only in `_registry.json`, as built.

