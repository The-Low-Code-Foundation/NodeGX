---
id: YT1212-ICONIMAGE
title: "An Icon node with an image source sits about 2.5 px high, because its line box leaves room for descenders"
status: fixed
severity: low
area: runtime / Icon (`packages/noodl-viewer-react/src/components/visual/Icon/Icon.tsx` :27)
found: NodeGX YouTube series ep 1 (hiveclip session, take 1 day 6), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §14
commit: see `git log --grep YT1212-ICONIMAGE` (w4-yt1212, 2026-12-12)
regression: packages/noodl-viewer-react/tests/yt1212-icon-image-line-box.test.tsx "🔴 the image sits in a line-height: 0 box, so the node is as tall as the picture"
---

What a person sees: a tick icon drawn from an SVG file sits visibly high inside its circle. Claude measured it as
"2.5px too high, because the Icon node's text-line box leaves room for descenders" and worked round it with
`styleCss: "display: flex;"`. In a filmed demo, a shape off-centre reads as NodeGX being sloppy.

Where: `Icon.tsx` :27 returns a bare inline `<img>` for an image source. The glyph branch wraps its icon in a
`lineHeight: 0` div (:33-35), which the image branch lacks.

Fix (small): give the image branch the same wrapper, or `display: block` on the img. The node's spec
(`packages/nodegx-node-spec/scenarios/net.noodl.visual.icon.json`) wasn't run for this; it likely doesn't grade
pixel position, so add a layout check if one fits.

**Fixed 2026-12-12 (w4-yt1212).** The image branch of the Icon component draws its `<img>` inside the same `line-height: 0` box the glyph branch has. Measured in headless Chrome on the two markups side by side (a 24 px image, Helvetica 16 px, centred in a 48 px circle): before, the node was 28 px tall and the picture 2 px above centre; after, 24 px and 0 px. The jest test grades the markup (jsdom lays nothing out). The viewer bundle was not rebuilt here, so no rendered NodeGX page was measured. The node's spec is unchanged (it specifies signals and ports, not pixels); its header's line citation moved with the code. The code export draws an image icon as a bare `<img>` element of its own and never had the gap.
