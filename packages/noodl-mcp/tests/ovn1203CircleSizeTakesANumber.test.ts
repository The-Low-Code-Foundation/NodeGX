/**
 * OVN1203-CIRCLESIZEOBJECT — a `{value, unit}` object sent to a Circle's Size drew a 300×150 box.
 *
 * `Circle.size` is a plain `number` port (no units, default 100), in the node (`circle.ts`) and in the catalog. The
 * Circle hands it straight to `<svg width height>` and to its path maths. Measured with `renderToStaticMarkup`:
 *
 * | size value              | svg width/height     | fill path            | in a browser                     |
 * |-------------------------|----------------------|----------------------|----------------------------------|
 * | `40` or `"40"`          | 40 / 40              | a 40 px circle       | a 40 px circle                   |
 * | `"40px"`                | "40px" / "40px"      | `M NaN NaN A NaN …`  | an empty 40 px box               |
 * | `{value: 40, unit: px}` | "[object Object]"    | `M NaN NaN A NaN …`  | an empty 300×150 box (SVG default) |
 *
 * Set on the Circle itself, the door already refused both broken shapes (`invalid-parameter-value`, "expects a
 * number"). On a component instance whose Component Input is wired to `Circle.size`, `instanceValueDiagnostics`
 * (GH27, fa8cbc004) looked only at ports that carry units, so both went through with 0 findings. It never advised the
 * object form for this port; it said nothing at all. Now it judges a plain number port by that port's rules too.
 */
import { call, connect, copyFixture, TestSession } from './helpers';

jest.setTimeout(120000);

interface Finding {
  code: string;
  severity?: string;
  location?: { nodeId?: string; port?: string };
  suggestion?: string;
  alternatives?: string[];
}

function findingsIn(data: unknown): Finding[] {
  const out: Finding[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (typeof o.code === 'string' && o.location && typeof o.location === 'object') out.push(o as unknown as Finding);
    else Object.values(o).forEach(walk);
  };
  walk(data);
  return out;
}

const ARMS: Record<string, unknown> = {
  num: 40,
  numstr: '40',
  pxstr: '40px',
  obj: { value: 40, unit: 'px' }
};

function page(urlPath: string, keys: string[]) {
  return [
    { id: `pg-${urlPath}`, type: 'Page', parameters: { title: urlPath, urlPath } },
    ...keys.map((key) => ({ id: `i-${key}`, type: '/Components/Dot', parent: `pg-${urlPath}`, parameters: { size: ARMS[key] } }))
  ];
}

const ids = (fs: Finding[]) => [...new Set(fs.map((d) => d.location!.nodeId!))].sort();

describe('OVN1203 — a value an instance sends to a Circle\'s Size is judged as the number that port takes', () => {
  let session: TestSession;

  beforeEach(async () => {
    session = await connect(copyFixture());
    const made = await call(session, 'create_component', {
      path: 'Components/Dot',
      nodes: [
        { id: 'dot', type: 'Circle', parameters: { size: 20 } },
        { id: 'in', type: 'Component Inputs', ports: [{ name: 'size', plug: 'output', type: '*' }] }
      ],
      connections: [{ fromId: 'in', fromProperty: 'size', toId: 'dot', toProperty: 'size' }],
      visual_roots: ['dot']
    });
    expect(made.isError).toBe(false);
  });

  afterEach(async () => {
    await session.close();
  });

  it('a number and a numeric string go through; "40px" and {value:40, unit:"px"} are refused, and the number is suggested', async () => {
    const ok = await call(session, 'create_component', { path: 'Pages/Ok', nodes: page('ok', ['num', 'numstr']) });
    expect(ok.isError).toBe(false);
    expect(findingsIn(ok.data).filter((d) => d.location?.nodeId?.startsWith('i-'))).toEqual([]);

    const bad = await call(session, 'create_component', { path: 'Pages/Bad', nodes: page('bad', ['pxstr', 'obj']) });
    expect(bad.isError).toBe(true);
    const hits = findingsIn(bad.data).filter((d) => d.code === 'invalid-parameter-value' && d.location?.nodeId?.startsWith('i-'));
    expect(ids(hits)).toEqual(['i-obj', 'i-pxstr']);
    for (const h of hits) {
      expect(h.severity).toBe('error');
      expect(h.location!.port).toBe('size');
      expect(h.suggestion).toBe('40');
    }
  });

  it('never advises the object form for Circle.size, on the instance or on the Circle itself', async () => {
    const bad = await call(session, 'create_component', { path: 'Pages/Bad', nodes: page('bad', ['pxstr', 'obj']) });
    const direct = await call(session, 'create_component', {
      path: 'Pages/Direct',
      nodes: [
        { id: 'pg', type: 'Page', parameters: { title: 'd', urlPath: 'd' } },
        { id: 'c-obj', type: 'Circle', parent: 'pg', parameters: { size: { value: 40, unit: 'px' } } },
        { id: 'c-px', type: 'Circle', parent: 'pg', parameters: { size: '40px' } }
      ]
    });
    expect(direct.isError).toBe(true);
    const all = [...findingsIn(bad.data), ...findingsIn(direct.data)].filter((d) => d.location?.port === 'size');
    expect(all.length).toBeGreaterThan(0);
    for (const d of all) {
      expect(d.suggestion ?? '').not.toContain('"unit"');
      for (const alt of d.alternatives ?? []) expect(alt).not.toContain('"unit"');
    }
  });

  it('the on-disk door says the same as the write door', async () => {
    const made = await call(session, 'create_component', { path: 'Pages/M', nodes: page('m', ['num', 'numstr', 'pxstr', 'obj']).map((n) => (n.id.startsWith('i-') ? { ...n, parameters: { size: 40 } } : n)) });
    expect(made.isError).toBe(false);
    const stored = session.store.readComponent('Pages/M');
    for (const node of stored.files.nodes.nodes) {
      const key = node.id.replace(/^i-/, '');
      if (node.id.startsWith('i-')) node.parameters = { size: ARMS[key] };
    }
    session.store.writeComponent(stored.key, stored.files);

    const v = await call(session, 'validate_component', { path: 'Pages/M' });
    expect(v.isError).toBe(false);
    const onDisk = findingsIn(v.data).filter((d) => d.code === 'invalid-parameter-value' && d.location?.nodeId?.startsWith('i-'));
    expect(ids(onDisk)).toEqual(['i-obj', 'i-pxstr']);
  });
});
