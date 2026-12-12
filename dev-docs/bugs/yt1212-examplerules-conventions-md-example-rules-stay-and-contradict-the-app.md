---
id: YT1212-EXAMPLERULES
title: "CONVENTIONS.md's six \"(example)\" rules stay in a real project, and Claude reads them every build turn, even where they contradict the app"
status: open
severity: medium
area: editor / project docs templates (`noodl-editor/src/editor/src/models/ProjectDocs/templates.ts` :76-106)
found: NodeGX YouTube series ep 1 (hiveclip session, take 2 day 5), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §7
---

What a person sees: after five conversations, Claude reports "The rules file is still mostly the template's
placeholder rules", including "Do not add a Router; this app is a single page", in an app with two pages and a
router. Claude reads these rules before every build.

Where: `templates.ts` :76-106 seeds six "(example)" rules. `noodl-editor/tests/ai/project-scoping.test.ts` :715-730
asserts that they stay.

Fix: seed the rules commented out or as a short "add your rules here" note, or have scoping replace them with the
project's real conventions. Update the test.
