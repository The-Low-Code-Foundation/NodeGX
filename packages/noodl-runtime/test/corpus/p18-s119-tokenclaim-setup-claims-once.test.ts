/**
 * P18-S119-TOKENCLAIM — the Site Builder's Setup page claims the site once, when the account exists.
 *
 * `/Pages/Setup`'s Function "Hold the token until the account exists" is fed by the Setup token field and run by
 * Sign Up's Done; its `go` calls the `claimSite` cloud function, the one door that mints an admin. The shipped template
 * ticked the token input's Run On Value Change box, and since NDA-017 a ticked box re-runs a Function whether or not
 * Run is wired. So every keystroke called `claimSite` with the token typed so far, before the account existed:
 * "s", "se", "set", then "set" again at Done.
 *
 * This row runs the SHIPPED template's own Function node — its parameters and ports as committed in
 * `site-builder.content.json`, its wires as the template states them — on the runtime's own Function. Only the three
 * neighbours are stand-ins: the field (a value producer on the wire's own output name), Sign Up (a `done` pulse) and
 * the cloud call (which logs each `call` with the token it holds). It reads the template rather than a copy, so a
 * regeneration that re-ticks the box reddens here.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

import type { NodeInstance, NodeModule } from '@noodl/types';

import { createCorpusGraph } from './graph-harness';

import FunctionNode = require('../../src/nodes/std-library/simplejavascript');

const TEMPLATE = join(
  __dirname,
  '..',
  '..',
  '..',
  'noodl-editor',
  'src',
  'editor',
  'src',
  'models',
  'template',
  'templates',
  'site-builder.content.json'
);

interface TemplateNode {
  id: string;
  type: string;
  label?: string;
  parameters?: Record<string, unknown>;
  ports?: unknown[];
  children?: TemplateNode[];
}
interface TemplateConnection {
  fromId: string;
  fromProperty: string;
  toId: string;
  toProperty: string;
}

function setupPage() {
  const content = JSON.parse(readFileSync(TEMPLATE, 'utf8')) as {
    components: Array<{ name: string; graph: { roots: TemplateNode[]; connections: TemplateConnection[] } }>;
  };
  const setup = content.components.find((c) => c.name === '/Pages/Setup');
  if (!setup) throw new Error('The Site Builder template has no /Pages/Setup');
  const nodes: TemplateNode[] = [];
  (function walk(list: TemplateNode[]) {
    for (const n of list) {
      nodes.push(n);
      walk(n.children || []);
    }
  })(setup.graph.roots);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const hold = nodes.find((n) => n.label === 'Hold the token until the account exists');
  if (!hold) throw new Error('/Pages/Setup has no "Hold the token until the account exists" Function');
  const wires = setup.graph.connections;
  const into = (port: string) => wires.filter((w) => w.toId === hold.id && w.toProperty === port);
  const outOf = (port: string) => wires.filter((w) => w.fromId === hold.id && w.fromProperty === port);
  return { hold, byId, into, outOf };
}

const log: string[] = [];

describe('P18-S119-TOKENCLAIM — the Setup page claims the site on Sign Up, not on a keystroke', () => {
  test('the template wires the token from a field, Run from Sign Up, and token + go into the cloud call', () => {
    // The shape the row below stands on. If the template rewires the page, this says so before the count goes vacuous.
    const { hold, byId, into, outOf } = setupPage();
    expect(hold.type).toBe('JavaScriptFunction');
    expect(into('in-token').map((w) => byId.get(w.fromId)?.type)).toEqual(['net.noodl.controls.textinput']);
    expect(into('run').map((w) => [byId.get(w.fromId)?.type, w.fromProperty])).toEqual([
      ['net.noodl.user.SignUp', 'done']
    ]);
    expect(outOf('out-go').map((w) => byId.get(w.toId)?.type)).toEqual(['CloudFunction2']);
    expect(outOf('out-token').map((w) => byId.get(w.toId)?.type)).toEqual(['CloudFunction2']);
  });

  test('🔴 typing "s", "se", "set" then Sign Up\'s Done calls claimSite exactly once, with "set"', async () => {
    const { hold, into, outOf } = setupPage();
    const tokenWire = into('in-token')[0];
    const runWire = into('run')[0];
    const goWire = outOf('out-go')[0];
    const tokenOut = outOf('out-token')[0];

    const Field: NodeModule = {
      node: {
        name: 'corpus.Field',
        category: 'Corpus',
        outputs: {
          [tokenWire.fromProperty]: {
            type: '*',
            getter(this: NodeInstance) {
              return this._internal.text;
            }
          }
        },
        methods: {
          type(this: NodeInstance, text: string) {
            this._internal.text = text;
            this.flagOutputDirty(tokenWire.fromProperty);
          }
        }
      }
    };
    const SignUp: NodeModule = {
      node: {
        name: 'corpus.SignUp',
        category: 'Corpus',
        outputs: { [runWire.fromProperty]: { type: 'signal' } },
        methods: {
          finish(this: NodeInstance) {
            this.sendSignalOnOutput(runWire.fromProperty);
          }
        }
      }
    };
    const Claim: NodeModule = {
      node: {
        name: 'corpus.Claim',
        category: 'Corpus',
        inputs: {
          [tokenOut.toProperty]: {
            type: '*',
            set(this: NodeInstance, value: unknown) {
              this._internal.token = value;
            }
          },
          [goWire.toProperty]: {
            type: 'signal',
            valueChangedToTrue(this: NodeInstance) {
              this.scheduleAfterInputsHaveUpdated(() => log.push(`claimSite(${JSON.stringify(this._internal.token)})`));
            }
          }
        }
      }
    };

    log.length = 0;
    const graph = await createCorpusGraph({
      modules: [FunctionNode as unknown as NodeModule, Field, SignUp, Claim],
      rootComponent: '/root',
      data: {
        components: [
          {
            name: '/root',
            nodes: [
              { id: 'field', type: 'corpus.Field' },
              { id: 'signup', type: 'corpus.SignUp' },
              { id: 'hold', type: hold.type, parameters: hold.parameters, ports: hold.ports },
              { id: 'claim', type: 'corpus.Claim' }
            ],
            connections: [
              { sourceId: 'field', sourcePort: tokenWire.fromProperty, targetId: 'hold', targetPort: 'in-token' },
              { sourceId: 'signup', sourcePort: runWire.fromProperty, targetId: 'hold', targetPort: 'run' },
              { sourceId: 'hold', sourcePort: 'out-token', targetId: 'claim', targetPort: tokenOut.toProperty },
              { sourceId: 'hold', sourcePort: 'out-go', targetId: 'claim', targetPort: goWire.toProperty }
            ]
          }
        ]
      } as never
    });
    await graph.settle();

    for (const text of ['s', 'se', 'set']) {
      (graph.node('field') as unknown as { type(t: string): void }).type(text);
      await graph.settle();
    }
    expect(log).toEqual([]); // nothing is claimed while the token is being typed

    (graph.node('signup') as unknown as { finish(): void }).finish();
    await graph.settle();
    expect(log).toEqual(['claimSite("set")']);
  });
});
