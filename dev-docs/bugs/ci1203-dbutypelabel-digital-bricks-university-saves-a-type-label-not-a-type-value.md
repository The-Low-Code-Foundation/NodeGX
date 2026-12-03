---
id: CI1203-DBUTYPELABEL
title: "The Digital Bricks University templates save a Set Record Properties property type as its label (\"String\", \"Boolean\"), not its value"
status: open
severity: low
area: templates / digital-bricks-university and digital-bricks-university-demo — SetModelProperties `type-<property>` parameters
found: overnight CI fix (CI1203-UNREACHED), 2026-12-03 — `packages/noodl-runtime/test/node-spec/nsp-020-port-context.test.ts` red on the two templates
evidence: 18 `"type-value": "String"` and 2 `"Boolean"` on SetModelProperties nodes across the two templates (Library/Checklist row, Library/Resource row, Templates/Template item row, Checkin/Question), added in 41c6e5963 (2026-11-12). The selector's values are `string`, `boolean`, `number`, `date`, `array`, `object`, `*`; "String" and "Boolean" are its labels
---

What a person sees: nothing today. The property's port is read as Any either way. Before the runtime fix in
CI1203-UNREACHED, the runtime announced the port's type as "String", a type no editor knows. Not measured: what the
editor's Type dropdown shows for such a property (likely none of its seven choices selected).

Where: the template files were written by hand (or by a tool) with the label where the value belongs. The runtime now
reads any saved value that is not one of the seven as Any (`modelcrudbase.ts` `_updatePorts`), as the spec draws it.

Fix (small): rewrite the 20 values in the two templates to the lower-case values (`string`, `boolean`), or drop them so
the port stays Any. Then re-run `npx jest test/node-spec/nsp-020-port-context.test.ts` in packages/noodl-runtime and the
templates' own checks. Not done in the overnight run: the templates are another lane's work.
