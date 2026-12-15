---
id: SW1512-DARKTOKENS
title: "A design token has no dark-mode value, so an app's dark colours sit as fixed colours in head code and a change to the main colour must be made twice"
status: open
severity: medium
area: tokens / style vocabulary (`packages/noodl-mcp/src/tools/styleTools.ts` has no colour-scheme notion)
found: NodeGX YouTube Shorts week (hiveclip session, real `claude -p` builds on a copy of the habit tracker, @nodegx/mcp 0.2.15, @nodegx/studio 0.2.1), filed 2026-12-15
evidence: hiveclip/tutorials/clients/nodegx/build/wk-e/turn1.json
---
What a person sees: asked to change the app's main colour "using the style names", Claude finds the dark versions
written as fixed colours in the project's head code and says "This is the one second place: if you change the main
colour, change that line too".

Why: the habit tracker's dark mode was built the only way the tools allow, a `prefers-color-scheme: dark` block in
head code that overrides the token variables. Tokens have one value each; `grep dark styleTools.ts` finds nothing.

Fix: a token can carry a dark value (written to the same CSS variable under `prefers-color-scheme: dark`), settable
through set_project_tokens and shown by get_style_vocabulary. YT1212-HEADLESSHEAD's `color_scheme` step can then
prove both.
