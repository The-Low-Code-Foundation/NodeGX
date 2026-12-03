/**
 * CI1203-DBUTYPELABEL — a saved Property Type is the selector's VALUE, never its label.
 *
 * Set Record Properties, Create New Record, the Component Object setters and their kin draw a `type-<property>` selector
 * for every name in `properties`, with seven choices: String `string`, Boolean `boolean`, Number `number`, Date `date`,
 * Array `array`, Object `object`, Any `*` (modelcrudbase.ts, componentutils/base.ts). The two Digital Bricks University
 * templates saved twenty of them as the label ("String", "Boolean"): the runtime announced a port type no editor knows,
 * and the editor's Type dropdown showed none of its choices (the runtime now reads such a value as Any, CI1203-UNREACHED).
 *
 * This sweeps every v2 project committed in the repo (nsp-020's corpus: the export fixtures, the templates, the lessons,
 * the island's projects) and fails on any saved `type-<p>` of a listed property that is not one of the seven values. It
 * refuses an empty population: a sweep that reached no selector would pass whatever the files hold.
 *
 *   npx jest test/node-spec/ci1203-property-type-values.test.ts
 */
import * as fs from 'fs';
import * as path from 'path';

const REPO = path.resolve(__dirname, '../../../..');

/** The seven values of the Property Types selector (modelcrudbase.ts `_types`, componentutils/base.ts `_types`). */
const VALUES = new Set(['string', 'boolean', 'number', 'date', 'array', 'object', '*']);

const isV2 = (dir: string): boolean =>
  fs.existsSync(path.join(dir, 'nodegx.project.json')) && fs.existsSync(path.join(dir, 'components'));

/** The v2 projects under a folder: itself, or its children, two levels down (nsp-020-port-context.test.ts `projectsUnder`). */
function projectsUnder(dir: string, depth = 2): string[] {
  if (!fs.existsSync(dir)) return [];
  const here = isV2(dir) ? [dir] : [];
  if (depth === 0) return here;
  const kids = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name !== 'node_modules' && e.name !== 'components' && !e.name.startsWith('.'))
    .flatMap((e) => projectsUnder(path.join(dir, e.name), depth - 1));
  return [...here, ...kids];
}

function nodeFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return nodeFiles(full);
    return e.name === 'nodes.json' ? [full] : [];
  });
}

type SavedNode = { id: string; type: string; parameters?: Record<string, unknown> };

describe('CI1203-DBUTYPELABEL: every saved Property Type in the corpus is one of the selector’s seven values', () => {
  const projects = [
    'packages/nodegx-export/tests/fixtures',
    'templates',
    'project-examples/lessons',
    'dev-docs/tasks/phase-109-the-defects-the-island-found'
  ].flatMap((r) => projectsUnder(path.join(REPO, r)));

  let seen = 0;
  const wrong: string[] = [];
  for (const project of projects) {
    for (const file of nodeFiles(path.join(project, 'components'))) {
      const nodes = (JSON.parse(fs.readFileSync(file, 'utf8')) as { nodes?: SavedNode[] }).nodes ?? [];
      for (const node of nodes) {
        const params = node.parameters ?? {};
        if (typeof params.properties !== 'string') continue;
        for (const p of params.properties.split(',')) {
          const value = params['type-' + p];
          if (value === undefined) continue;
          seen++;
          if (typeof value !== 'string' || !VALUES.has(value)) {
            wrong.push(`${path.relative(REPO, file)} ${node.type} ${node.id} type-${p} = ${JSON.stringify(value)}`);
          }
        }
      }
    }
  }

  it('reaches saved Property Types (the population is not empty)', () => {
    expect(projects.length).toBeGreaterThan(0);
    expect(seen).toBeGreaterThan(0);
  });

  it('saves none as a label or an unknown value', () => {
    expect(wrong).toEqual([]);
  });
});
