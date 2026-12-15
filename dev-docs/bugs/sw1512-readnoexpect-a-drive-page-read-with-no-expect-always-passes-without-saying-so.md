---
id: SW1512-READNOEXPECT
title: "A drive_page `read` with no `expect` always passes and nothing says it checked nothing, so a proof run can't fail"
status: open
severity: medium
kit: mcp
area: mcp / drive_page (`scripts/devtools/drive-steps.js` :60-75)
found: NodeGX YouTube Shorts week (hiveclip session, real `claude -p` builds on a copy of the habit tracker, @nodegx/mcp 0.2.15, @nodegx/studio 0.2.1), filed 2026-12-15
evidence: hiveclip/tutorials/clients/nodegx/build/wk-a/turn4.json
---
What a person sees: Claude's first proof that the best-streak figure works "read each row's text but didn't compare
it with anything, so the 'passed' only meant the steps ran". Claude caught it itself when asked whether the check could
fail; nothing in the result told it. This is the lesson of the guide's "Break it on purpose", and the tool hides it.

Why: by design a `read` without `expect` returns the value and passes (`drive-steps.js` :62). The run's summary counts
it as a passed step like any other.

Fix: report reads with no `expect` apart from checks ("3 checks passed, 4 reads checked nothing"), or warn when a run
has no `expect` at all. Not the same as YT1212-DRIVESTEPHINT (a misplaced read option).
