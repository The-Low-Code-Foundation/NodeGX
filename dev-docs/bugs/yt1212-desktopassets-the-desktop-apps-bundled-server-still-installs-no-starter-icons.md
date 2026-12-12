---
id: YT1212-DESKTOPASSETS
title: "A project made through the desktop app's bundled server gets no starter icon set, and ✓ isn't in the bundled DM Sans"
status: open
severity: medium
area: editor / bundled noodl-mcp starter assets (`packages/noodl-mcp/src/starterAssetFiles.ts` :13-14, `noodl-editor/package.json` :151-152)
found: NodeGX YouTube series ep 1 (hiveclip session, take 1 day 1 and day 6, desktop app 0.4.5), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §4
---

What a person sees: in a project made through the NodeGX desktop app's own server, `create_project` reports "starter
set (Inter, Lucide icons, starter imagery) was not found beside this server" (installed 0). Asked later for a tick
icon, Claude claimed the project had an icon set, then found it didn't and had to draw `assets/tick.svg`. The tick
glyph ✓ also falls back to a system font, because the bundled DM Sans ranges (`preset-fonts/dm-sans/styles.css`
:15, :24) exclude U+2713.

The npm kit's case is filed and fixed (`p112-own018-nostarterassets-…`, `p112-own018-nolibrary-…`). Take 2 installed
62 assets. This row is the desktop app's bundled server, which still ships only `preset-fonts`. The source comment
says so: "The editor app's own bundled server has neither yet". The 11 px offset in the episode was Claude's own
left-aligned text box, not a product default.

Fix: bundle the starter set with the desktop app's server (as the npm kit does), or have `create_project` say clearly
that icons aren't available.
