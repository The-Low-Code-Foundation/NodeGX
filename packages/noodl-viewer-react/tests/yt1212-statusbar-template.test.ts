/**
 * YT1212-STATUSBAR (YouTube series ep 3, 2026-12-12): every deployed app carried
 * `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">`, which no project had chosen, with
 * no `viewport-fit=cover` beside it. On an iPhone home screen that draws the page under the status bar. An agent's
 * notes about where the tag came from flipped twice, because nothing in the project explains it.
 *
 * The page templates no longer choose a status bar. A project that wants one sets the tag in its head code, which
 * both templates still place in the head.
 */
import * as fs from 'fs';
import * as path from 'path';

const STATIC = path.join(__dirname, '..', 'static');
const TEMPLATES = ['deploy/index.html', 'viewer/index.html'];

describe('YT1212-STATUSBAR — the page templates choose no iPhone status bar', () => {
  for (const name of TEMPLATES) {
    const html = fs.readFileSync(path.join(STATIC, name), 'utf8');
    const head = html.slice(0, html.indexOf('</head>'));

    it(`🔴 ${name} carries no apple-mobile-web-app-status-bar-style`, () => {
      expect(html).not.toMatch(/apple-mobile-web-app-status-bar-style/);
      expect(html).not.toMatch(/black-translucent/);
    });

    it(`${name} still places the project's own head code in the head, where a project can set one (the control)`, () => {
      expect(head).toContain('{{#customHeadCode#}}');
      expect(head).toContain('<meta name="viewport" content="width=device-width, initial-scale=1.0" />');
      // the app still opens full screen from a home screen; only the bar's style is no longer chosen for it
      expect(head).toContain('<meta name="apple-mobile-web-app-capable" content="yes" />');
    });
  }
});
