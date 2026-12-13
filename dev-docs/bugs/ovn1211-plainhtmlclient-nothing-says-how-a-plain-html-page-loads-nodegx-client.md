---
id: OVN1211-PLAINHTMLCLIENT
title: The kit says "a plain HTML site" can use `@nodegx/client` but shows only `import … from '@nodegx/client'`, which a page with no bundler cannot resolve; the stranger npm-installed it and copied `dist/index.js` beside its page
status: fixed
severity: medium
kit: client
area: client README (`packages/nodegx-client/README.md`), `nodegx-plain-code-beside` §4
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
commit: 21a12cec6
regression: packages/nodegx-client/test/plain-page.test.mjs "OVN1211"
---

What a person sees: a `website/` folder with `node_modules/`, `package.json` and a lockfile the page does not
use, which the agent could not delete (club REPORT item 11), and a copied library file nobody will update.

Measured: club tool calls #17–#20 (install, read the package, "a single dependency-free file; I'll copy it next to
the page"), then `<script type="module">import { createClient } from './nodegx-client.js'`. It works (graded 9/9),
but every stranger will rediscover it.

Fix (small): the README and the skill's §4 get the plain-page form, either "copy `node_modules/@nodegx/client/dist/
index.js` next to the page and import `./nodegx-client.js`", or (better) the backend serves the client at
`<address>/_client.js` (one fewer copy to drift, the version always matches the backend).

**Fixed in n5-stranger-fixes (21a12cec6, 2026-12-11).** The client README and the skill's §4 have the plain-page form: copy `dist/index.js` beside the page and import `./nodegx-client.js`. The spec holds the built file to importing nothing, and imports a copy. Not done: the backend serving the client itself (`/_client.js`).
