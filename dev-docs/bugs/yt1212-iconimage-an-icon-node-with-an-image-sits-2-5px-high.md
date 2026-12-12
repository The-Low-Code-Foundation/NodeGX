---
id: YT1212-ICONIMAGE
title: "An Icon node with an image source sits about 2.5 px high, because its line box leaves room for descenders"
status: open
severity: low
area: runtime / Icon (`packages/noodl-viewer-react/src/components/visual/Icon/Icon.tsx` :27)
found: NodeGX YouTube series ep 1 (hiveclip session, take 1 day 6), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §14
---

What a person sees: a tick icon drawn from an SVG file sits visibly high inside its circle. Claude measured it as
"2.5px too high, because the Icon node's text-line box leaves room for descenders" and worked round it with
`styleCss: "display: flex;"`. In a filmed demo, a shape off-centre reads as NodeGX being sloppy.

Where: `Icon.tsx` :27 returns a bare inline `<img>` for an image source. The glyph branch wraps its icon in a
`lineHeight: 0` div (:33-35), which the image branch lacks.

Fix (small): give the image branch the same wrapper, or `display: block` on the img. The node's spec
(`packages/nodegx-node-spec/scenarios/net.noodl.visual.icon.json`) wasn't run for this; it likely doesn't grade
pixel position, so add a layout check if one fits.
