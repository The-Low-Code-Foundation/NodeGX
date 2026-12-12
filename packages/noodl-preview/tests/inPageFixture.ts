/**
 * The project the in-page specs edit and show: `fixtures/hello-world` (a Router starting at Home, "Hello World!"),
 * plus what an editor needs to be graded on:
 *  - `__page__/About`, routed but not the start page, drawing "About this app" and a placed `Widgets/Badge`;
 *  - `Widgets/Badge`, a component drawing "Badge text";
 *  - on Home, a Switch `lamp` that is on from the start with nothing wired to it (P117-S1-UNWIREDOUT).
 */
import * as path from 'path';

import { filesOf } from './inPageChrome';

const json = (v: unknown) => JSON.stringify(v, null, 2) + '\n';

function component(id: string, name: string, p: string, type: string, nodes: unknown[], visualRoots: string[]): Record<string, string> {
  return {
    'component.json': json({ $schema: 'https://opennoodl.dev/schemas/component-v2.json', id, name, path: p, type }),
    'nodes.json': json({ $schema: 'https://opennoodl.dev/schemas/nodes-v2.json', componentId: id, version: 1, nodes, visualRoots }),
    'connections.json': json({ $schema: 'https://opennoodl.dev/schemas/connections-v2.json', componentId: id, version: 1, connections: [] })
  };
}

export function editorFixture(): Record<string, string> {
  const files = filesOf(path.join(__dirname, 'fixtures', 'hello-world'));

  const app = JSON.parse(files['components/App/nodes.json']);
  app.nodes[0].parameters.pages.routes.push('/#__page__/About');
  files['components/App/nodes.json'] = json(app);

  const home = JSON.parse(files['components/__page__/Home/nodes.json']);
  home.nodes.push({ id: 'lamp', type: 'Switch', label: 'Lamp', x: 400, y: 100, parameters: { onFromStart: true } });
  files['components/__page__/Home/nodes.json'] = json(home);

  const add = (folder: string, parts: Record<string, string>) => {
    for (const [file, text] of Object.entries(parts)) files[`components/${folder}/${file}`] = text;
  };
  add(
    '__page__/About',
    component(
      'c_about',
      'About',
      '/#__page__/About',
      'page',
      [
        { id: 'about_page', type: 'Page', label: 'About', x: 100, y: 100, parameters: { title: 'About', urlPath: 'about' }, children: ['about_text', 'about_badge'] },
        { id: 'about_text', type: 'Text', label: 'About text', parent: 'about_page', parameters: { text: 'About this app' } },
        { id: 'about_badge', type: '/Widgets/Badge', label: 'Badge', parent: 'about_page', parameters: {} }
      ],
      ['about_page']
    )
  );
  add('Widgets/Badge', component('c_badge', 'Badge', '/Widgets/Badge', 'visual', [{ id: 'badge_text', type: 'Text', label: 'Badge text', parameters: { text: 'Badge text' } }], ['badge_text']));

  const registry = JSON.parse(files['components/_registry.json']);
  registry.components['__page__/About'] = { path: '__page__/About', type: 'page', nodeCount: 3, connectionCount: 0 };
  registry.components['Widgets/Badge'] = { path: 'Widgets/Badge', type: 'visual', nodeCount: 1, connectionCount: 0 };
  registry.components['__page__/Home'].nodeCount = 3;
  registry.stats = { totalComponents: 4, totalNodes: 8, totalConnections: 0 };
  files['components/_registry.json'] = json(registry);
  return files;
}
