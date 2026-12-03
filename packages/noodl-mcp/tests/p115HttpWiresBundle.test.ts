/**
 * P115-HST004-BUNDLEDROPS — a cloud function's bundle keeps every wire into its HTTP Request's made ports.
 *
 * Found on a Worker (P115 HST-004 §7): an HTTP Request in a cloud function, its email wired into `body-email_address`
 * and a Secret wired into `auth-authToken`. The bundle `deploy_cloud_functions` builds held 8 of the 10 wires, with
 * `failures: []`, and the function POSTed with no body field and no Authorization header and answered success. The
 * HTTP Request makes those ports from its parameters in its runtime `setup()`, which only a viewer runs; a cloud
 * function has none, so the health check called the wires broken and `exportComponent` dropped them.
 *
 * Graded on the door's own bundler, built from source into a temp directory (as `own015CloudBundleCwd.test.ts` does),
 * over a one-function project with each prefix the node makes wired: `body-`, `auth-`, `header-`, `query-`, `path-`,
 * and the response mapping's `out-`. The control keeps the check honest: a wire into a body field the node does not
 * list is still not shipped.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.setTimeout(180000);

const PKG = path.join(__dirname, '..');
const COMPONENT_ID = 'c_http_wires';

const NODES = [
  { id: 'req', type: 'noodl.cloud.request', parameters: { allowNoAuth: true, params: 'email,id,q,trace' } },
  { id: 'key', type: 'noodl.cloud.secret', parameters: { name: 'LIST_KEY' } },
  {
    id: 'http',
    type: 'net.noodl.HTTP',
    parameters: {
      url: 'https://api.example.test/lists/{id}/members',
      method: 'POST',
      headers: 'X-Trace',
      queryParams: 'q',
      bodyType: 'json',
      bodyFields: 'email_address,status',
      'body-type-email_address': 'string',
      'body-status': 'subscribed',
      authType: 'bearer',
      responseMapping: 'memberId',
      'mapping-path-memberId': '$.id'
    }
  },
  { id: 'ok', type: 'noodl.cloud.response', parameters: { params: 'member' } }
];

const wire = (fromId: string, fromProperty: string, toId: string, toProperty: string) => ({ fromId, fromProperty, toId, toProperty });

/** The wires into (and out of) ports only the HTTP Request's own parameters make — the six the bug is about. */
const MADE_PORT_WIRES = [
  wire('req', 'pm-email', 'http', 'body-email_address'),
  wire('key', 'value', 'http', 'auth-authToken'),
  wire('req', 'pm-trace', 'http', 'header-X-Trace'),
  wire('req', 'pm-q', 'http', 'query-q'),
  wire('req', 'pm-id', 'http', 'path-id'),
  wire('http', 'out-memberId', 'ok', 'pm-member')
];

/** Static ports on every node: these shipped before the fix too. */
const STATIC_WIRES = [
  wire('req', 'receive', 'key', 'fetch'),
  wire('key', 'done', 'http', 'fetch'),
  wire('http', 'done', 'ok', 'send')
];

/** Control: `bodyFields` does not list `nickname`, so the node has no such port and the wire must still be dropped. */
const UNLISTED_FIELD_WIRE = wire('req', 'pm-email', 'http', 'body-nickname');

function writeProject(dir: string) {
  fs.cpSync(path.join(__dirname, 'fixtures', 'demo-app'), dir, { recursive: true });
  const compDir = path.join(dir, 'components', '__cloud__', 'subscribe');
  fs.mkdirSync(compDir, { recursive: true });
  const write = (file: string, json: unknown) => fs.writeFileSync(path.join(compDir, file), JSON.stringify(json, null, 2));
  write('component.json', {
    $schema: 'https://opennoodl.dev/schemas/component-v2.json',
    id: COMPONENT_ID,
    name: 'subscribe',
    path: '/#__cloud__/subscribe',
    type: 'cloud'
  });
  write('nodes.json', { $schema: 'https://opennoodl.dev/schemas/nodes-v2.json', componentId: COMPONENT_ID, version: 1, nodes: NODES });
  const connections = [...STATIC_WIRES, ...MADE_PORT_WIRES, UNLISTED_FIELD_WIRE];
  write('connections.json', {
    $schema: 'https://opennoodl.dev/schemas/connections-v2.json',
    componentId: COMPONENT_ID,
    version: 1,
    connections
  });
  const registryPath = path.join(dir, 'components', '_registry.json');
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  registry.components['__cloud__/subscribe'] = {
    path: '__cloud__/subscribe',
    type: 'cloud',
    nodeCount: NODES.length,
    connectionCount: connections.length
  };
  fs.writeFileSync(registryPath, JSON.stringify(registry, null, 2));
}

describe('P115-HST004-BUNDLEDROPS — the cloud bundle keeps the wires into an HTTP Request’s made ports', () => {
  let tmp: string;
  let shipped: Array<{ sourceId: string; sourcePort: string; targetId: string; targetPort: string }>;
  let failures: unknown[];

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p115-http-wires-'));
    const out = path.join(tmp, 'dist');
    fs.mkdirSync(out);
    const bundle = path.join(out, 'cloud-bundle.cjs');
    const built = spawnSync(process.execPath, [path.join(PKG, 'build-cloud-bundle.mjs'), bundle], { encoding: 'utf8' });
    if (built.status !== 0) throw new Error('build-cloud-bundle.mjs failed: ' + built.stderr);

    const project = path.join(tmp, 'project');
    writeProject(project);
    const r = spawnSync(process.execPath, [bundle, project], { encoding: 'utf8', cwd: PKG, maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) throw new Error('cloud-bundle.cjs failed: ' + r.stderr);
    const parts = JSON.parse(r.stdout).parts;
    failures = parts.failures;
    const component = parts.bundle.components.find((c: { name: string }) => c.name === '/#__cloud__/subscribe');
    shipped = component.connections;
  });
  afterAll(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const has = (w: ReturnType<typeof wire>) =>
    shipped.some((c) => c.sourceId === w.fromId && c.sourcePort === w.fromProperty && c.targetId === w.toId && c.targetPort === w.toProperty);

  it('reports no failed function', () => {
    expect(failures).toEqual([]);
  });

  it('ships the wires into static ports (unchanged)', () => {
    expect(STATIC_WIRES.filter((w) => !has(w))).toEqual([]);
  });

  it.each(MADE_PORT_WIRES.map((w) => [`${w.fromId}.${w.fromProperty} → ${w.toId}.${w.toProperty}`, w]))(
    '🔴 ships %s',
    (_label, w) => {
      expect(has(w as ReturnType<typeof wire>)).toBe(true);
    }
  );

  it('control: a wire into a body field the node does not list is still not shipped', () => {
    expect(has(UNLISTED_FIELD_WIRE)).toBe(false);
  });

  it('ships every wire on disk except the control, by count', () => {
    expect(shipped.length).toBe(STATIC_WIRES.length + MADE_PORT_WIRES.length);
  });
});
