---
id: SW1512-ICONPNG
title: "Claude can change an app's icon.svg but no NodeGX tool makes the PNG icons a phone uses from it"
status: open
severity: low
kit: mcp
area: mcp / project assets and PWA icons
found: NodeGX YouTube Shorts week (hiveclip session, real `claude -p` builds on a copy of the habit tracker, @nodegx/mcp 0.2.15, @nodegx/studio 0.2.1), filed 2026-12-15
evidence: hiveclip/tutorials/clients/nodegx/build/wk-e/turn1.json ("I can't redraw those from here")
---
What a person sees: after a colour change Claude updates `assets/icon.svg` and says the PNG icons (used by a phone's
home screen) still show the old colour, because it can't redraw them.

Fix: a tool (or a step of deploy) that renders the project's icon.svg to the PNG sizes the manifest names. Related to
YT1212-HOMENAME (the home-screen name and icon).
