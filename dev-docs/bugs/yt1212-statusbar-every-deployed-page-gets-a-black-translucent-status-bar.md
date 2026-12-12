---
id: YT1212-STATUSBAR
title: "The deploy template gives every app `apple-mobile-web-app-status-bar-style: black-translucent`, which no project chose"
status: fixed
severity: low
area: viewer / deploy and viewer index.html templates (`packages/noodl-viewer-react/static/deploy/index.html` :7-10)
found: NodeGX YouTube series ep 3 (hiveclip session, ep3-c1 turn 3), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §6
commit: see `git log --grep YT1212-STATUSBAR` (w4-yt1212, 2026-12-12)
regression: packages/noodl-viewer-react/tests/yt1212-statusbar-template.test.ts "🔴 deploy/index.html carries no apple-mobile-web-app-status-bar-style"
---

What a person sees: the live app's page carries a translucent iPhone status bar, without `viewport-fit=cover`.
The project never set it, and Claude's notes about it flipped twice across conversations, because nothing in the
project explains where it comes from.

Where: the same meta tag sits in `noodl-viewer-react/static/deploy/index.html` :7-10,
`noodl-viewer-react/static/viewer/index.html` :7-9, `noodl-editor/src/external/deploy/index.html`,
`nodegx-backend/deploy/artifact/app/index.html` and `noodl-editor/src/external/viewer/index.html`.

Fix: drop it from the templates, or make it a project setting (PWA section) with no tag by default.

**Fixed 2026-12-12 (w4-yt1212).** The tag is gone from the two page templates that are in git (`static/deploy/index.html`, `static/viewer/index.html`); `apple-mobile-web-app-capable` stays, so an app still opens full screen from a home screen with the phone's default status bar. A project that wants a translucent bar sets the tag in its head code. The other three copies the row names are build output copied from these two (`noodl-editor/src/external/…`, `nodegx-backend/deploy/artifact/app/`), so they change at the next viewer build, and `@nodegx/preview` carries the template in its packed viewer. The test grades the two source templates only; no deployed page was rebuilt here. One reader to know about: `dev-docs/tasks/phase-78-the-templates/*-digitalbricks/pwa/apply-pwa.js` rewrites this tag by regex in a deployed page and will find nothing to rewrite.
