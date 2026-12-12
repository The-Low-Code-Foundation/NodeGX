---
id: NPMAUDIT-SCHEMAURL
title: Project files point at a schema url that does not resolve
status: open
severity: low
area: project-contract / $schema
found: NPMAUDIT stranger audit of the published packages, 2026-10-23
evidence: dev-docs/reviews/npm-stranger-audit-2026-10-23.md
kit: project-contract
---

Project files carry `$schema: https://opennoodl.dev/schemas/project-v2.json`; curl returns 000 (no host). Editors that follow `$schema` get nothing. Fix: serve the schemas at a live URL (nodegx.io) or drop the field.

2026-12-11 (n3-kit-packaging, overnight): re-measured, still 000; nodegx.io/schemas/project-v2.json is a 404. Not fixed: the ids are in about 7,000 committed files (templates 3,864, dev-docs 2,287, packages 940, project-examples 154; every file the store writes carries one), so moving them is a format change with a migration, and making opennoodl.dev serve them needs the domain. Both are a ruling (in the n3 review, Needs Richard). Done meanwhile: the published @nodegx/project-contract README says the `$schema` values are ids nothing is served at, and shows how to map them to the packaged schema files in a code editor.
