---
id: YT1212-HOMENAME
title: "Added to an iPhone home screen, a deployed app is named after the page that was open (\"Today\") and gets a letter for an icon"
status: fixed
severity: medium
kit: preview
area: viewer / deploy index.html and page title (`packages/noodl-viewer-react/static/deploy/index.html` :1-13, `page.ts` :112)
found: NodeGX YouTube series ep 2 (hiveclip session, ep2-c1 turn 2, Richard's own iPhone), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §2
commit: see `git log --grep YT1212-HOMENAME` (w4-yt1212, 2026-12-12)
regression: packages/noodl-preview/tests/yt1212-homename-home-screen-title.test.ts "🔴 the page carries the app's own title as its home-screen name"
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

**Fixed 2026-12-12 (w4-yt1212).** The deploy's HTML processor writes `<meta name="apple-mobile-web-app-title">` into the page's head from the app's own title (`htmlTitle`, else the project's name), escaped for the attribute. iOS uses it for the home-screen label whatever page is open. A project that sets the tag in its own head code keeps its own and gets no second one. Graded through `@nodegx/preview`'s built deploy (`dist/nodegx-deploy.cjs`), four arms. Not checked on a phone. Not in this fix: the icon and the manifest (TAROT-NOPWA, still open), and Android, which reads a manifest's name.
