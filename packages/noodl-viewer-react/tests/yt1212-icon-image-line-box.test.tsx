/**
 * YT1212-ICONIMAGE (YouTube series ep 1, 2026-12-12): a tick drawn from an SVG file sat about 2.5 px high inside its
 * circle. The Icon node drew an image source as a bare inline `<img>` in its root, so the root was a line of text
 * with the image standing on its baseline and room for descenders under it: a 24 px icon made a 28 px node, and
 * centring the node put the picture 2 px above centre (measured in headless Chrome, Helvetica 16 px; 2.5 px in the
 * episode's DM Sans). The glyph branch never had it: its icon sits in a `line-height: 0` box. The image branch now
 * has the same box (measured the same way: a 24 px node, 0 px off centre).
 *
 * jsdom lays nothing out, so this grades the markup that makes the line box, not the pixels.
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { Icon } from '../src/components/visual/Icon';

type AnyProps = Record<string, unknown>;
const draw = (props: AnyProps) => renderToStaticMarkup(React.createElement(Icon as never, { style: {}, ...props } as never));

describe('YT1212-ICONIMAGE — an image icon leaves no room for descenders', () => {
  it('🔴 the image sits in a line-height: 0 box, so the node is as tall as the picture', () => {
    const html = draw({ iconSourceType: 'image', iconImageSource: '/assets/tick.svg', iconSize: '24px' });
    expect(html).toMatch(/<div style="line-height:0"><img alt="" src="\/assets\/tick\.svg" style="width:24px;height:24px"\/><\/div>/);
    // never a bare image straight inside the node's root
    expect(html).not.toMatch(/class="[^"]*ndl-visual-icon[^"]*"[^>]*><img/);
  });

  it('the glyph branch keeps the box it always had (the known-good arm the image branch now matches)', () => {
    const html = draw({ iconSourceType: 'icon', iconIconSource: { class: 'material-icons', code: 'check' }, iconSize: '24px', iconColor: '#000' });
    expect(html).toMatch(/<div style="line-height:0">/);
    expect(html).not.toContain('<img');
  });

  it('no source draws nothing in either branch (the control: no empty box appears)', () => {
    for (const props of [{ iconSourceType: 'image' }, { iconSourceType: 'icon' }]) {
      const html = draw({ ...props, iconSize: '24px' });
      expect(html).not.toContain('line-height:0');
      expect(html).not.toContain('<img');
    }
  });
});
