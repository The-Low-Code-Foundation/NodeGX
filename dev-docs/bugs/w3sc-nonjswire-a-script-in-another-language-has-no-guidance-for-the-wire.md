---
id: W3SC-NONJSWIRE
title: A script that is not JavaScript (the brief asks for Python) had no guidance: the agent read the client's source to learn the wire
status: fixed
severity: medium
kit: create-nodegx
area: create-nodegx / skill `nodegx-plain-code-beside`
found: w3-stranger-cut, 2026-12-12, the visit-dashboard stranger (BOS-005 brief 3)
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md
commit: see `git log -- packages/create-nodegx/profiles/core/skills/nodegx-plain-code-beside/SKILL.md` (w3-integration, 2026-12-12)
regression: packages/create-nodegx/test/create.test.js (W3SC-NONJSWIRE)
---

What a person sees: nothing; the script works. Their AI coder found the header, the paths and the date shape by
reading `@nodegx/client`'s source, which an agent with less patience replaces with a guess.

Why: the skill's "a script on a server" is `createClient({ url, key })`, and BOS-005's third brief is a Python script.

Fixed: one paragraph: `Authorization: Bearer <key>`, create, read (`_method: "GET"`), change, call a function, the
date envelope, what a refusal looks like. Each fact is one the stranger's script used and the round graded.

Left open: there is no Python client, and the paragraph is not a contract test. A wire change would not fail it.
