---
id: YT1212-HOMENAME
title: "Added to an iPhone home screen, a deployed app is named after the page that was open (\"Today\") and gets a letter for an icon"
status: open
severity: medium
area: viewer / deploy index.html and page title (`packages/noodl-viewer-react/static/deploy/index.html` :1-13, `page.ts` :112)
found: NodeGX YouTube series ep 2 (hiveclip session, ep2-c1 turn 2, Richard's own iPhone), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §2
---

What a person sees: they put the habit tracker on their phone's home screen and it's called "Today" with a plain "T".
The deploy writes no `apple-mobile-web-app-title`, no manifest and no `apple-touch-icon`. The document title is the
current Page's title. In the episode, Claude fixed it by drawing an icon, writing a manifest and adding the tags in
head code with `set_project_settings`.

The manifest and icon part is already `TAROT-NOPWA` (tarot-nopwa-nodegx-deploy-cannot-make-an-installable-phone-app.md).
This row is the **name**: without an app-level title, the home-screen label is whatever page happened to be open.
The PWA/favicon settings exist (`noodl-runtime/src/config/types.ts` :38, :86; `PWASection.tsx`), but nothing found
turns them into a manifest link, a home-screen title or an apple-touch-icon.

Fix: emit `apple-mobile-web-app-title` (and the manifest's `name`/`short_name`) from the project's name or its PWA
settings in the deploy template. Fold it into TAROT-NOPWA's fix if that is picked up first.
