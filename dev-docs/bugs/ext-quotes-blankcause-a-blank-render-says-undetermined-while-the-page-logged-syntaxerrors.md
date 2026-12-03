---
id: EXT-QUOTES-BLANKCAUSE
title: render_report's blank-render finding says the cause is undetermined while the page has logged SyntaxErrors
status: fixed
severity: low
area: mcp / render_report (`scripts/devtools/render-report.js` `blankDiagnosis` and `summarise`: the blank-render message)
kit: mcp
commit: ca7f01795
regression: packages/noodl-mcp/tests/extQuotesBlankCause.test.ts "an undetermined graph walk plus SyntaxErrors names the errors, on every blank viewport"
found: Quotes project session, 2026-11-30; split out of EXT-QUOTES-RENDERSCRIPTS when that was fixed, 2026-12-03
evidence: dev-docs/bugs/ext-quotes-renderscripts-render-report-draws-nothing-when-a-project-has-script-files.md (the first measurement)
---

**What a person sees.** When a page renders nothing, `render_report` walks the graph (`blankDiagnosis`); when the
graph looks right it returns `cause: undetermined` with a sentence that says the cause is "downstream of it — a
runtime error, or content that reached the DOM and is not visible". In EXT-QUOTES-RENDERSCRIPTS the same report's
`consoleErrors` held `SyntaxError: Invalid or unexpected token` and `SyntaxError: Unexpected token ','`, which
were the cause, and the finding did not point at them. An agent reading the finding goes looking at the graph.

**Where.** `blankDiagnosis(projectDir)` (render-report.js, the `BlankCause.Undetermined` return near line 780)
only reads the project on disk; the page's `consoleErrors` are collected separately (`attachTab`, ~line 1606) and
reported beside the finding, never in it.

**Proposed fix.** When the diagnosis is `undetermined` and the viewport's `consoleErrors` is not empty, name the
first one or two in the finding's message and evidence as the likely cause ("the page logged a SyntaxError
before it drew; a page that cannot parse its script draws nothing"). Small. A unit test on `summarise` with a
recorded blank measurement plus console errors would grade it.

**Fixed 2026-12-03 (ca7f01795).** Re-measured first: `summarise` on a recorded blank (`phase55-s8-deepseek-v4-pro`)
with the Quotes SyntaxErrors in its console and an `undetermined` diagnosis gave a blank-render message with no word of
them, and a blank viewport `continue`s past the `console-error` finding, so no finding mentioned them at all. Now
`summarise` (`packages/nodegx-render-measure/src/index.js`) leads the blank-render message with "The page logged N
errors (…), and they are the likely cause" and puts them in `evidence.consoleErrors`, whenever the walk is
`undetermined` or absent. It reads the errors across every viewport (the boot's land in the first window). A determined
graph cause keeps its message. render-report.js's two routed-page rewrites keep the sentence.
