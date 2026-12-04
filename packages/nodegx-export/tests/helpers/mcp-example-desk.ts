import * as fs from 'fs';
import * as path from 'path';

import { Desk, Graph, RawNode, placeAll, writeDeskProject } from './root-desk';

/**
 * NPMAUDIT-EXPORTDEADCOUNTER, NPMAUDIT-EXPORTQUERYFIELD (2026-12-03). The MCP's own examples, as a stranger meets them:
 * `get_example` hands back exactly these graphs, and the 2026-10-23 npm audit exported them with `nodegx export`. Read from
 * the catalog the MCP ships (`noodl-types/src/node-catalog-enriched.json`), never retyped, so a test built on this desk
 * follows the example when the example moves.
 *
 * Each example's first component is placed on a `Pages/Home` page (the React arm mounts `HomePage`), and the project is
 * written into a temporary folder, so the corpus golden (hls001) does not move. `edit` changes the desk before it is
 * written: a variant, or a control.
 */

const ENRICHED = path.join(__dirname, '..', '..', '..', 'noodl-types', 'src', 'node-catalog-enriched.json');

interface ExampleNode {
  id: string;
  type: string;
  label?: string;
  parent?: string;
  children?: string[];
  parameters?: Record<string, unknown>;
  ports?: Array<{ name: string; plug: 'input' | 'output'; type: string }>;
}
interface Example {
  id: string;
  components: Array<{ name: string; nodes: ExampleNode[]; connections: Graph['connections'] }>;
}

/** One example from the MCP's catalog, by id. Throws when the example is gone, so the row fails by name. */
export const mcpExample = (id: string): Example => {
  const catalog = JSON.parse(fs.readFileSync(ENRICHED, 'utf8')) as { examples: Example[] };
  const example = catalog.examples.find((e) => e.id === id);
  if (example === undefined) throw new Error(`the MCP catalog has no example "${id}"`);
  return example;
};

/** The example as a desk: its components under their own paths, its first one placed on `Pages/Home`. */
export const exampleDesk = (id: string): Desk => {
  const example = mcpExample(id);
  const components: Record<string, Graph> = {};
  for (const c of example.components) {
    const nodes: RawNode[] = c.nodes.map((n) => ({ ...n, parameters: { ...(n.parameters ?? {}) } }));
    components[c.name.replace(/^\//, '')] = { nodes: placeAll(nodes), connections: c.connections.map((w) => ({ ...w })) };
  }
  const first = example.components[0].name;
  components['Pages/Home'] = {
    nodes: placeAll([
      { id: 'page', type: 'Page', label: 'Home', parameters: { title: 'Example', urlPath: 'home' }, children: ['placed'] },
      // NPMAUDIT-COUNTERLOOPS: the community examples name their components without the leading slash; an instance's
      // type is the component's path, which has one.
      { id: 'placed', type: `/${first.replace(/^\//, '')}`, label: first.replace(/^\//, ''), parent: 'page', parameters: {} }
    ]),
    connections: []
  };
  return { components };
};

/** The example written as a v2 project in a new temporary folder, after `edit`. */
export const writeExampleDesk = (id: string, edit?: (d: Desk) => void): { dir: string; desk: Desk } => {
  const desk = exampleDesk(id);
  edit?.(desk);
  const dir = writeDeskProject(desk, { name: `MCP example ${id}`, idBase: 'c1a7e000-0000-4000-8000-0000000012', prefix: `mcp-example-${id}-` });
  return { dir, desk };
};
