---
id: YT1212-HEADLESSHEAD
title: "drive_page and render_report render without the project's custom head code and can't switch to dark mode"
status: open
severity: medium
kit: mcp
area: mcp / headless render (`scripts/devtools/render-from-disk.js` :570-575)
found: NodeGX YouTube series ep 1 (hiveclip session, take 2 day 2), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §12
---

What a person sees: Claude reports "The headless test page leaves out custom head code". It then starts
`@nodegx/preview` and its own Playwright to check the app's dark mode, because NodeGX's own checking tools can do
neither. Anything an app sets in head code (theme tags, overrides, fonts) is missing from the render that is meant
to prove it works.

Where: `render-from-disk.js` :570-575 builds `<head>` from the title, tokens and host style only. drive_page has no
colour-scheme option.

Fix: include the project's head code in the headless page, and add a `color_scheme: light|dark` option (CDP
`Emulation.setEmulatedMedia`).
