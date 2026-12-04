---
id: EXT-QUOTES-RENDERSCRIPTS
title: render_report draws a blank page for a project whose Function nodes use `scripts/` files
status: fixed
commit: 1c26ab53f
severity: high
area: mcp / render_report (`scripts/devtools/render-from-disk.js` `buildHtml`: the project written into the page's inline script)
kit: mcp
regression: packages/noodl-mcp/tests/extQuotesRenderScripts.test.ts "nothing of the project spills into the page as text"
found: Quotes project session (Campus quote v3), 2026-11-30
evidence: this file, "How to reproduce" (both runs recorded below)
---

**What a person sees.** `render_report` on the project `Quotes/Quote Joss Frimond` says *blank-render: the page
rendered nothing at all*, while the same project works in the NodeGX editor and as a Self Hosting deploy (served with
its own `serve.js`, the page draws, switches language and downloads its client file). So the agent's only way to
look at the app says it is broken when it isn't, and nothing in a project that keeps its logic in `scripts/` can be
checked headlessly.

**Measured (2026-11-30, NodeGX 0.2.6 project, noodl-mcp bound with `open_project`):**

- `render_report {viewports: "desktop"}`: 0 texts, 0 images, page height 3,980 to 4,440 px,
  `consoleErrors: ["SyntaxError: Invalid or unexpected token", "SyntaxError: Unexpected token ','"]`.
- `viewportEdgeTexts` holds **the comment lines of `scripts/quote/applyEdit.js`**, with a literal backslash-n
  in them: `"item|b_audit|i_report|hours\\n//   add-item|"` and
  `"|down\\n//   ui|mode|edit   ui|mode|preview   ui|la"`. So the script source reaches the DOM as **text**, and
  looks JSON-escaped one time too many (newlines become the two characters `\` `n`). A file whose first line is a
  `//` comment then becomes one long comment line, or a stray `\` outside a string: both match the two
  SyntaxErrors.
- The same result with the project's earlier scripts (v2, unchanged since 2026-11-02) and with the new ones (v3), so
  it is not the content of one file.
- Control: the same scripts, put into that project's Self Hosting export (`index-*.js` holds them as a JSON map
  `{"quote/defaultQuote.js": "<source>"}`) and served over HTTP, run with no console error.

**How to reproduce.** Bind noodl-mcp to `vscode_projects/Quotes/Quote Joss Frimond` (`open_project`), call
`render_report` with `{"viewports":"desktop","screenshot":"none"}`. The project has four files under
`scripts/quote/` (`applyEdit.js`, `defaultQuote.js`, `reviewKit.js`, `viewModel.js`), used from Function nodes as
`Scripts.viewModel.build(...)` and so on. A smaller fixture: any v2 project with one `scripts/a.js` whose first line
is a `//` comment, called from a Function node.

**Where to look (not traced to a line).** `noodl-preview/src/readProject.ts:74` `readScriptFiles` reads the files
correctly (`{ 'quote/viewModel.js': source }`). The suspect is the step that carries `project.scripts` from the
headless loader into the page and on to `graphmodel.setScripts` (`noodl-runtime/src/models/graphmodel.ts:391`):
somewhere there the map is stringified twice, or written into the page as text instead of passed as data. The
Self Hosting export path (`nodegx-export`, `exportInPage.ts:61`) does not have the problem.

**Proposed fix.** Find the double encoding on the headless path and pass the map as data. Add a render scenario: a
project with a `scripts/` file starting with a `//` comment must render its text. Size: small once found.

**Also worth deciding while there.** `render_report`'s blank-render finding says `cause: undetermined` even though
the page logged SyntaxErrors. When `consoleErrors` is non-empty, the finding could name them as the likely cause.

**Fixed 2026-12-03 (overnight run).** The cause was not a double encoding. `render-from-disk.js` (the server
`render_report` drives) writes the whole project into the page as `<script>window.projectData = {…}</script>`,
with every Function node's code and every `scripts/` file as JSON strings. The HTML parser ends a script element
at the first `</script>`, whatever JavaScript string it sits in. This project's export Function builds a
downloadable HTML file, so its inline code holds `'<script>(' + … + ');</script>'`: the element closed there, the
first half of `projectData` was the two SyntaxErrors, the page never had a project, and the rest of the JSON
(the remaining components and the `scripts` map) landed in the body as text, `\n` escapes and all. The `//`
comment lines in `viewportEdgeTexts` were that spilled text. The Self Hosting export never had it because it
ships the project as a separate `.js` file.

Fix: `inlineScriptJson` writes every `<` in that literal as `\u003c` (and U+2028/U+2029 escaped), so the
value is the same byte for byte and the parser has nothing to close on; the `<title>` is HTML-escaped too.

Measured on HEAD before and after, read-only against the original project (it was not modified):
`--print-html` parsed with parse5 showed 14 spilled text nodes in the body before, none after;
`measure-from-disk.js --viewports desktop --screenshot none` now reads 370 texts (30 on screen), page 10,165 px,
`consoleErrors: []` (was 0 texts and the two SyntaxErrors). Synthetic fixture
`packages/noodl-mcp/tests/fixtures/script-closing-tag` (a Function node and a `scripts/kit/page.js` that starts
with a `//` comment and holds a multi-line HTML string with `<script>…</script>` and `<!--`): rendered headless,
2 texts, "Hello from the script file, Olive!" among them, no console errors. The regression test grades the
served page with a real HTML parser and runs its project script in a vm (no Chrome): 3 of 3 failed before the
fix, 3 of 3 pass after.

The "also worth deciding" point (a blank-render finding says `undetermined` while `consoleErrors` holds
SyntaxErrors) is filed on its own as `EXT-QUOTES-BLANKCAUSE`.
