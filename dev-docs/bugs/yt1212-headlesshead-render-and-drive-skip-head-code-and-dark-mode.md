---
id: YT1212-HEADLESSHEAD
title: "drive_page and render_report render without the project's custom head code and can't switch to dark mode"
status: fixed
severity: medium
kit: mcp
area: mcp / headless render (`scripts/devtools/render-from-disk.js` :570-575)
found: NodeGX YouTube series ep 1 (hiveclip session, take 2 day 2), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §12
commit: see `git log --grep YT1212-HEADLESSHEAD` (w4-yt1212, 2026-12-12)
regression: packages/noodl-mcp/tests/yt1212HeadlessHead.test.ts "🔴 head code is in the page's head, after the design tokens and before the host stylesheet, as deployed"
---

What a person sees: Claude reports "The headless test page leaves out custom head code". It then starts
`@nodegx/preview` and its own Playwright to check the app's dark mode, because NodeGX's own checking tools can do
neither. Anything an app sets in head code (theme tags, overrides, fonts) is missing from the render that is meant
to prove it works.

Where: `render-from-disk.js` :570-575 builds `<head>` from the title, tokens and host style only. drive_page has no
colour-scheme option.

Fix: include the project's head code in the headless page, and add a `color_scheme: light|dark` option (CDP
`Emulation.setEmulatedMedia`).

**Fixed 2026-12-12 (w4-yt1212).** The page `render_report` and `drive_page` render now carries the project's head code (`settings.headCode`) where the deployed page puts it: after the design tokens, before the host stylesheet. `drive_page` has a `color_scheme` step (`"dark"` or `"light"`), held across reloads, set before the page first loads when it leads the list, and sent together with `reduced_motion` so neither undoes the other. Driven in a real headless Chrome on a project with head code of its own. Not done: `render_report` itself takes no colour scheme (a `drive_page` run with `color_scheme` and a `screenshot` step is the way to see dark mode). Measured on the way: with no `color_scheme` step the headless page follows the computer's own light or dark setting (dark on the Mac this was fixed on), so a run that cares should say which it wants.
