---
id: P112-OWN008-PREVIEWPAGE
title: "The in-page preview can show an app only from its start page, so an editor can't show the page or component being edited, and on an app with sign-in it shows the sign-in page"
status: fixed
commit: 90548e12c
phase: P112
task: OWN-008
severity: low
area: "`@nodegx/preview` `src/inPage/index.ts` (`update` renders the project from its router's start)"
found: P112 OWN-008, 2026-10-18 (the strangers' reports)
evidence: dev-docs/tasks/phase-112-your-own-nodegx/own-008/blocks/REPORT.md (question 10)
kit: preview
regression: packages/noodl-preview/tests/p112-own008-previewpage.test.ts
---

The blocks stranger's children edit `Todo/Header`, but the app beside the blocks shows the todo template's start page,
which redirects to Sign in when there's no backend. All three OWN-008 screenshots show the sign-in card. The
`nodegx` server's `render_report` and `drive_page` take a page, but the in-page preview doesn't.

**Fix shape:** `update(files, { page })` to start at a page, or `mountComponent(name)` to render one component on its
own, as the visual editor's preview does.

## Fixed 2026-12-12 (overnight n7, 90548e12c)

`update(files, { component })`: the page or component becomes the export's `rootComponent`, the only thing the runtime reads to choose what to start. A page opens without its Router (no sign-in redirect); a component is drawn on its own. Named as its folder (`__page__/About`) or as the export names it (`/#__page__/About`); an unknown name answers `status: 'error'` with the names the project has, and the last good render stays. The row's other shape, `mountComponent(name)`, is the same call.
