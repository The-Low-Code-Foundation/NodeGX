---
id: YT1212-STATUSBAR
title: "The deploy template gives every app `apple-mobile-web-app-status-bar-style: black-translucent`, which no project chose"
status: open
severity: low
area: viewer / deploy and viewer index.html templates (`packages/noodl-viewer-react/static/deploy/index.html` :7-10)
found: NodeGX YouTube series ep 3 (hiveclip session, ep3-c1 turn 3), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §6
---

What a person sees: the live app's page carries a translucent iPhone status bar, without `viewport-fit=cover`.
The project never set it, and Claude's notes about it flipped twice across conversations, because nothing in the
project explains where it comes from.

Where: the same meta tag sits in `noodl-viewer-react/static/deploy/index.html` :7-10,
`noodl-viewer-react/static/viewer/index.html` :7-9, `noodl-editor/src/external/deploy/index.html`,
`nodegx-backend/deploy/artifact/app/index.html` and `noodl-editor/src/external/viewer/index.html`.

Fix: drop it from the templates, or make it a project setting (PWA section) with no tag by default.
