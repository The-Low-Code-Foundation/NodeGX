---
id: W3SC-OBJECTIDVSID
title: A record's id is `id` in `@nodegx/client` and `objectId` in a workflow step, over HTTP and in the back office, and nothing said so
status: fixed
severity: low
kit: create-nodegx
area: create-nodegx / skill `nodegx-plain-code-beside`
found: w3-stranger-cut, 2026-12-12, the refunds stranger (the approval brief)
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md
commit: see `git log -- packages/create-nodegx/profiles/core/skills/nodegx-plain-code-beside/SKILL.md` (w3-integration, 2026-12-12)
regression: packages/create-nodegx/test/create.test.js (W3SC-OBJECTIDVSID)
---

What a person sees: the treasurer presses "I have paid this" and nothing happens. The stranger's own phone drive
caught it before the person did.

Why: the client renames `objectId` to `id` on every record. A workflow step, the wire and `/_admin` say `objectId`.

Fixed: one sentence in the skill.
