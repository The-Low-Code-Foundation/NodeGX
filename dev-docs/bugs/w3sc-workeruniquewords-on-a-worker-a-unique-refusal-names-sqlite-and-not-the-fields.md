---
id: W3SC-WORKERUNIQUEWORDS
title: On a Worker, the refusal of a second row for a unique pair reads `"site, hour: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_UNIQUE)" is unique in "Visit" and ["site-a.example",null] is already used`
status: open
severity: low
kit: backend
area: backend / Cloudflare storage (`packages/nodegx-backend/cloudflare/durableObjectSql.ts`), the unique-violation message
found: w3-stranger-cut, 2026-12-12, the Worker arm of the Python-script brief on workerd `--local`
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md (the script brief, the 409's words)
---

What a person sees: the 409 a page shows its user carries SQLite's error name inside the field list, and the Date
value of the pair is printed as `null`. On the Node backend the same refusal names the fields and both values.

Where: the Durable Object's SQLite error text has a different shape from node:sqlite's (`UNIQUE constraint failed:
Visit.site, Visit.hour: SQLITE_CONSTRAINT …`), and the parser that lifts the field names takes the tail with them. The
status (409) and the refusal itself are right. Fix: strip the `: SQLITE_…` tail before splitting the names, and print
a Date as its ISO string. Small; not done in this session.
