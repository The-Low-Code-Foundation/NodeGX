---
id: W4YT-DOLLARHEAD
title: "A `$` in an app's title or head code is rewritten by the deploy: \"Cash $$ and $& Co\" goes online as \"Cash $ and {{#title#}} Co\", and head code holding \"$$5\" holds \"$5\""
status: fixed
severity: medium
kit: preview
area: deploy / the page's HTML (`packages/noodl-editor/src/editor/src/utils/compilation/build/processors/html-processor.ts`, the four `injected.replace` lines); the same two lines in the editor's own preview server (`packages/noodl-editor/src/main/src/web-server.js` :124, :133) are NOT fixed
found: w4-yt1212, 2026-12-12, grading YT1212-HOMENAME (the home-screen name goes through the same line)
evidence: dev-docs/reviews/w4-yt1212-2026-12-12.md §4; `npx jest --runInBand tests/w4yt-dollarhead` in `packages/noodl-preview`
commit: see `git log --grep W4YT-DOLLARHEAD` (w4-yt1212, 2026-12-12)
regression: packages/noodl-preview/tests/w4yt-dollarhead-dollar-in-title-and-head-code.test.ts "🔴 head code keeps every replacement pattern: `$$`, `$&`, `` $` `` and `$'`"
---

What a person sees: they name their app "Cash $$ and $& Co", or put a script with a price, a jQuery `$`, a regular
expression or a template literal in the project's head code. Online, the tab reads "Cash $ and {{#title#}} Co", and
the script is not the one they wrote: `"$$5"` is `"$5"`, `"$&"` is the placeholder's own text, and `` $` `` or `$'`
pastes the page template before or after the placeholder into the middle of their script. The project file is right;
only the deployed page is wrong, so nothing in the editor shows it.

Measured on `w3-integration` 0b825cd39 with `@nodegx/preview`'s deploy (`dist/nodegx-deploy.cjs`) on the hello-world
fixture: `htmlTitle: 'Cash $$ and $& Co'` gave `<title>Cash $ and {{#title#}} Co</title>`; head code
`<script>var price = "$$5";</script>` gave `var price = "$5";`.

Where: `HtmlProcessor.process` filled the template with `injected.replace('{{#title#}}', title)` and
`injected.replace('{{#customHeadCode#}}', headCode)`. The second argument is a replacement *string*, in which `$$`,
`$&`, `` $` `` and `$'` are patterns. The index script (`<%index_js%>`, which carries `Noodl.Env` values) and
`%baseUrl%` were filled the same way.

**Fixed 2026-12-12 (w4-yt1212).** The four replacements are functions, whose answer goes in as written. Graded through
`@nodegx/preview`'s built deploy, three arms: a title with `$$` and `$&` (tab title and home-screen name), head code
with all four patterns, and a control that both placeholders were filled.

Not in this fix: the editor's preview server fills the same two placeholders the same way (`web-server.js` :124,
:133), so the app in the editor's preview still shows the rewritten title and head code. Not measured there (the
Electron suite does not run from a worktree); the change is the same two lines. Also not in this fix: the title is
written into `<title>` unescaped (a `<` in a title is markup there), which was so before.
