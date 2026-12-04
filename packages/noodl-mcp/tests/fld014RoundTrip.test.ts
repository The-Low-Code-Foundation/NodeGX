/**
 * P84 FLD-014 / GitHub #43 — the MCP surface stops costing a round trip.
 *
 * A client writing against the server reported four papercuts, each a failed call: `create_plan` answers `planId`
 * while the arguments say `plan_id`; operation ids do not follow the returned order; a plan's update had to re-send the
 * whole graph; `update_node` keeps `parameters` beside `set`, not inside it. Underneath, the same field was spelled two
 * ways across one call (`visual_roots` in, `visualRoots` out), so a response fed back into a request broke.
 *
 * Every spec here goes through a real client (the SDK's `validateToolInput` and `call_tool` are the two doors an
 * argument enters by), except the enumerated alias walk, which drives the server's own `validateToolInput` directly
 * for every declared key of every tool — not a spot check.
 */
import * as fs from 'fs';
import * as path from 'path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { createServer } from '../src/server';
import { NESTED_ALIASES, normalizeArguments } from '../src/tools/argumentAliases';
import { declaredKeys } from '../src/tools/unknownArguments';
import { call, connect, copyFixture, exists, readJson, TestSession } from './helpers';

interface PlanOp {
  id: string;
  kind: string;
  target: string;
  submittedIndex: number;
}
interface CreatePlanResponse {
  planId: string;
  plan_id: string;
  operations: PlanOp[];
  note: string;
}
interface ErrorPayload {
  error: { code: string; message: string; details?: Record<string, unknown> };
}
interface NodesFile {
  nodes: Array<{ id: string; parameters?: Record<string, unknown>; label?: string }>;
}

const HOME_NODES = 'components/Pages/Home/nodes.json';

/** The fixture's Home page as a full graph, the way a client re-sends it: every node, every wire, one value changed. */
function homeFullGraph(dir: string, title: string) {
  const nodes = readJson<NodesFile>(dir, HOME_NODES).nodes.map(({ children: _children, ...n }: Record<string, unknown>) =>
    n.id === 'title' ? { ...n, parameters: { ...(n.parameters as object), text: title } } : n
  );
  const connections = readJson<{ connections: unknown[] }>(dir, 'components/Pages/Home/connections.json').connections;
  return { nodes, connections };
}

function homeTitle(dir: string): unknown {
  return readJson<NodesFile>(dir, HOME_NODES).nodes.find((n) => n.id === 'title')?.parameters?.text;
}

describe('FLD-014 — a response round-trips into the next request', () => {
  let dir: string;
  let session: TestSession;

  beforeEach(async () => {
    dir = copyFixture();
    session = await connect(dir);
  });
  afterEach(async () => {
    await session.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('AC1 (person): create_plan → stage one changed parameter → apply, sending the response fields back as they came', async () => {
    const plan = await call<CreatePlanResponse>(session, 'create_plan', {
      request: 'Retitle Home',
      operations: [{ kind: 'update', target: 'Pages/Home', intent: 'Change the title text.' }]
    });
    expect(plan.isError).toBe(false);
    // #43 point 1: the argument spelling is in the response, beside the response spelling.
    expect(plan.data.plan_id).toBe(plan.data.planId);

    // The response's own keys, unrenamed: `planId`, and no node list — one update_node.
    const staged = await call<{ staged: string; applied?: string[] }>(session, 'stage_plan_operation', {
      planId: plan.data.planId,
      operation_id: plan.data.operations[0].id,
      operations: [{ op: 'update_node', id: 'title', parameters: { text: 'Hello' } }]
    });
    expect(staged.isError).toBe(false);
    expect(staged.data.staged).toBe(plan.data.operations[0].id);
    expect(homeTitle(dir)).toBe('Welcome home'); // staged, not written

    const applied = await call<{ applied: unknown[] }>(session, 'apply_plan', { planId: plan.data.planId });
    expect(applied.isError).toBe(false);
    expect(homeTitle(dir)).toBe('Hello');
  });

  it('the snake spelling from the response works the same way', async () => {
    const plan = await call<CreatePlanResponse>(session, 'create_plan', {
      request: 'Retitle Home',
      operations: [{ kind: 'update', target: 'Pages/Home', intent: 'Change the title text.' }]
    });
    const { plan_id } = plan.data;
    expect((await call(session, 'stage_plan_operation', { plan_id, operation_id: 'op-1', operations: [{ op: 'update_node', id: 'title', parameters: { text: 'Hi' } }] })).isError).toBe(false);
    expect((await call(session, 'apply_plan', { plan_id })).isError).toBe(false);
    expect(homeTitle(dir)).toBe('Hi');
  });

  it('create_component takes visualRoots / allowUnknownTypes — the response spellings — as visual_roots / allow_unknown_types', async () => {
    // Node ids are project-wide, so each component gets its own pair.
    const nodes = (p: string) => [
      { id: `${p}a`, type: 'Group' },
      { id: `${p}b`, type: 'Group' }
    ];
    const camel = await call<{ created: string }>(session, 'create_component', { path: 'Widgets/Camel', nodes: nodes('c'), visualRoots: ['cb'], allowUnknownTypes: false });
    const snake = await call<{ created: string }>(session, 'create_component', { path: 'Widgets/Snake', nodes: nodes('s'), visual_roots: ['sb'], allow_unknown_types: false });
    expect([camel.isError, snake.isError]).toEqual([false, false]);
    const roots = (p: string) => readJson<{ visualRoots?: string[] }>(dir, `components/Widgets/${p}/nodes.json`).visualRoots;
    // An explicit subset, so derivation (which would root both) cannot be what made them agree.
    expect(roots('Camel')).toEqual(['cb']);
    expect(roots('Snake')).toEqual(['sb']);
  });

  it("update_component's set takes visualRoots too", async () => {
    const graph = homeFullGraph(dir, 'Welcome home');
    const res = await call(session, 'update_component', { path: 'Pages/Home', set: { ...graph, visualRoots: ['page', 'nav'] } });
    expect(res.isError).toBe(false);
    expect(readJson<{ visualRoots?: string[] }>(dir, HOME_NODES).visualRoots).toEqual(['page', 'nav']);
  });

  it('a call that sends both spellings is still refused for the extra key — nothing guesses which one is meant', async () => {
    const res = await call<ErrorPayload>(session, 'create_component', {
      path: 'Widgets/Both',
      nodes: [{ id: 'a', type: 'Group' }],
      visual_roots: ['a'],
      visualRoots: ['a']
    });
    expect(res.isError).toBe(true);
    expect(res.data.error.message).toContain('create_component has no argument "visualRoots"');
    expect(exists(dir, 'components/Widgets/Both/nodes.json')).toBe(false);
  });
});

describe('FLD-014 — operation ids say where they were sent (#43 point 2)', () => {
  let dir: string;
  let session: TestSession;

  beforeEach(async () => {
    dir = copyFixture();
    session = await connect(dir);
  });
  afterEach(async () => {
    await session.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('AC3: a submission that mixes kinds with an update first — every returned id and submittedIndex point at what was sent', async () => {
    const sent = [
      { kind: 'update', target: 'Pages/Home', intent: 'Place the badge.' },
      { kind: 'create', target: 'Widgets/Badge', intent: 'A badge.' },
      { kind: 'update', target: 'Card', intent: 'Tidy the card.' },
      { kind: 'create', target: 'Widgets/Chip', intent: 'A chip.' }
    ];
    const plan = await call<CreatePlanResponse>(session, 'create_plan', { request: 'Mixed', operations: sent });
    expect(plan.isError).toBe(false);
    const ops = plan.data.operations;

    // The returned order is by kind (creates first) — the reorder the reporter met is real and stays.
    expect(ops.map((op) => op.kind)).toEqual(['create', 'create', 'update', 'update']);
    // And every operation says which one it was: by index and by id.
    for (const op of ops) {
      expect(sent[op.submittedIndex].target).toBe(op.target);
      expect(op.id).toBe(`op-${op.submittedIndex + 1}`);
    }
    expect(ops.map((op) => op.submittedIndex)).toEqual([1, 3, 0, 2]);
    // The note says so in words, so a client that reads it does not stage by position.
    expect(plan.data.note).toContain('That order is not the order you sent');
    expect(plan.data.note).toContain('`submittedIndex`');
  });
});

describe('FLD-014 — an update inside a plan is the change, not the graph (#43 point 3)', () => {
  const dirs: string[] = [];
  const sessions: TestSession[] = [];
  afterEach(async () => {
    for (const s of sessions.splice(0)) await s.close();
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  async function fresh(): Promise<TestSession> {
    const dir = copyFixture();
    dirs.push(dir);
    const s = await connect(dir);
    sessions.push(s);
    return s;
  }

  async function stageAndApply(s: TestSession, content: Record<string, unknown>) {
    const plan = await call<CreatePlanResponse>(s, 'create_plan', {
      request: 'Retitle Home',
      operations: [{ kind: 'update', target: 'Pages/Home', intent: 'Change the title.' }]
    });
    const staged = await call<ErrorPayload>(s, 'stage_plan_operation', { plan_id: plan.data.plan_id, operation_id: 'op-1', ...content });
    expect(staged.isError ? staged.data.error.message : 'staged').toBe('staged');
    const applied = await call<ErrorPayload>(s, 'apply_plan', { plan_id: plan.data.plan_id });
    expect(applied.isError ? applied.data.error.message : 'applied').toBe('applied');
  }

  /** The component as written: its three files, with the one field that is a clock reading taken out. */
  function onDisk(dir: string) {
    const component = readJson<Record<string, unknown>>(dir, 'components/Pages/Home/component.json');
    delete component.modified;
    return {
      component,
      nodes: readJson(dir, HOME_NODES),
      connections: readJson(dir, 'components/Pages/Home/connections.json')
    };
  }

  it('AC4: `operations` and the full graph write an identical component from the same baseline', async () => {
    const a = await fresh();
    const b = await fresh();
    await stageAndApply(a, { operations: [{ op: 'update_node', id: 'title', parameters: { text: 'Same door' } }] });
    await stageAndApply(b, homeFullGraph(b.projectDir, 'Same door'));

    expect(homeTitle(a.projectDir)).toBe('Same door');
    expect(onDisk(a.projectDir)).toEqual(onDisk(b.projectDir));
  });

  it('AC5: a create staged with `operations` and no graph is refused with the reason, and nothing is staged', async () => {
    const s = await fresh();
    const plan = await call<CreatePlanResponse>(s, 'create_plan', {
      request: 'A badge',
      operations: [{ kind: 'create', target: 'Widgets/Badge', intent: 'A badge.' }]
    });
    const res = await call<ErrorPayload>(s, 'stage_plan_operation', {
      plan_id: plan.data.plan_id,
      operation_id: 'op-1',
      operations: [{ op: 'add_node', node: { id: 'b', type: 'Group' } }]
    });
    expect(res.isError).toBe(true);
    expect(res.data.error.message).toContain('does not exist yet, so there is no graph for `operations` to change');
    expect(res.data.error.message).toContain('full graph');
    const apply = await call<ErrorPayload>(s, 'apply_plan', { plan_id: plan.data.plan_id });
    expect(apply.isError).toBe(true); // still unstaged
  });

  it('refuses `nodes` and `operations` together, and a malformed operation in update_component\'s words', async () => {
    const s = await fresh();
    const plan = await call<CreatePlanResponse>(s, 'create_plan', {
      request: 'x',
      operations: [{ kind: 'update', target: 'Pages/Home', intent: 'x' }]
    });
    const both = await call<ErrorPayload>(s, 'stage_plan_operation', {
      plan_id: plan.data.plan_id,
      operation_id: 'op-1',
      ...homeFullGraph(s.projectDir, 'x'),
      operations: [{ op: 'update_node', id: 'title', parameters: { text: 'y' } }]
    });
    expect(both.data.error.message).toContain('not both');
    const bad = await call<ErrorPayload>(s, 'stage_plan_operation', { plan_id: plan.data.plan_id, operation_id: 'op-1', operations: [{ op: 'paint_it' }] });
    expect(bad.data.error.message).toContain("update_component's `operations`");
  });
});

describe('FLD-014 — `parameters` inside `set` (#43 point 4)', () => {
  let dir: string;
  let session: TestSession;

  beforeEach(async () => {
    dir = copyFixture();
    session = await connect(dir);
  });
  afterEach(async () => {
    await session.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('update_node takes set.parameters as it takes parameters beside set', async () => {
    const res = await call(session, 'update_component', {
      path: 'Pages/Home',
      operations: [{ op: 'update_node', id: 'title', set: { label: 'Headline', parameters: { text: 'Inside set' } } }]
    });
    expect(res.isError).toBe(false);
    const title = readJson<NodesFile>(dir, HOME_NODES).nodes.find((n) => n.id === 'title')!;
    expect(title.label).toBe('Headline');
    expect(title.parameters?.text).toBe('Inside set');
  });

  it('beside set still works (nothing removed)', async () => {
    const res = await call(session, 'update_component', {
      path: 'Pages/Home',
      operations: [{ op: 'update_node', id: 'title', parameters: { text: 'Beside set' } }]
    });
    expect(res.isError).toBe(false);
    expect(homeTitle(dir)).toBe('Beside set');
  });

  it('refuses a parameter named in both places, by name, and writes nothing — direct and through call_tool', async () => {
    const before = fs.readFileSync(path.join(dir, HOME_NODES), 'utf8');
    const args = {
      path: 'Pages/Home',
      operations: [{ op: 'update_node', id: 'title', set: { parameters: { text: 'A' } }, parameters: { text: 'B' } }]
    };
    const direct = await call<ErrorPayload>(session, 'update_component', args);
    expect(direct.isError).toBe(true);
    expect(direct.data.error.code).toBe('invalid-argument');
    expect(direct.data.error.message).toContain('names "text" both in `set.parameters` and in `parameters` beside `set`');

    const viaCallTool = await call<ErrorPayload & { ok: boolean }>(session, 'call_tool', { name: 'update_component', arguments: args });
    expect(viaCallTool.data.ok).toBe(false);
    expect(viaCallTool.data.error.message).toContain('names "text" both in');
    expect(fs.readFileSync(path.join(dir, HOME_NODES), 'utf8')).toBe(before);
  });
});

describe('FLD-014 AC2 — every alias, enumerated: the other dialect of every declared key resolves to the key', () => {
  type Validating = { validateToolInput(tool: unknown, args: unknown, name: string): Promise<unknown> };
  type Registered = Record<string, { inputSchema?: unknown }>;

  const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
  const camel = (k: string) => k.replace(/_([a-z0-9])/g, (_m, c: string) => c.toUpperCase());

  let dir: string;
  let server: ReturnType<typeof createServer>['server'];
  let client: Client;

  beforeAll(async () => {
    dir = copyFixture();
    ({ server } = createServer({ projectDir: dir, allowWrites: true, deferTools: false }));
    const [c, s] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: 'fld014', version: '0' });
    await Promise.all([server.connect(s), client.connect(c)]);
  });
  afterAll(async () => {
    await client.close();
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** What the door does with `args`: the parsed arguments the handler would get, or the refusal's words. */
  async function outcome(name: string, args: Record<string, unknown>): Promise<unknown> {
    const tool = (server as unknown as { _registeredTools: Registered })._registeredTools[name];
    try {
      return { parsed: await (server as unknown as Validating).validateToolInput(tool, args, name) };
    } catch (error) {
      return { refused: (error as Error).message };
    }
  }

  it('walks every tool and every key: alias and original reach the handler identically, and the original is untouched', async () => {
    const registered = (server as unknown as { _registeredTools: Registered })._registeredTools;
    const rows: Array<{ tool: string; key: string; alias: string }> = [];
    for (const [tool, { inputSchema }] of Object.entries(registered)) {
      const declared = declaredKeys(inputSchema) ?? [];
      for (const key of declared) {
        const alias = /[A-Z]/.test(key) ? snake(key) : key.includes('_') ? camel(key) : undefined;
        if (!alias || alias === key || declared.includes(alias)) continue;
        rows.push({ tool, key, alias });
      }
    }
    // The table the issue is about is big, not three entries: the backend's camelCase inputs alone are most of it.
    // eslint-disable-next-line no-console
    console.log(`[aliases] ${rows.length} dialect aliases walked across ${new Set(rows.map((r) => r.tool)).size} tools (${rows.filter((r) => /[A-Z]/.test(r.key)).length} snake_case spellings of camelCase keys)`);
    expect(rows.filter((r) => /[A-Z]/.test(r.key)).length).toBeGreaterThan(90);
    expect(rows.length).toBeGreaterThan(120);

    const mismatched: string[] = [];
    for (const { tool, key, alias } of rows) {
      const declared = declaredKeys(registered[tool].inputSchema) ?? [];
      const value = `v-${key}`;
      // 1. The rename itself, and the original spelling left exactly as it was (AC6: nothing removed).
      const renamed = normalizeArguments(tool, { [alias]: value }, declared) as Record<string, unknown>;
      const kept = normalizeArguments(tool, { [key]: value }, declared) as Record<string, unknown>;
      // (`get_node_type` also splits a string `type_names` into a list — on both spellings alike.)
      if (JSON.stringify(renamed) !== JSON.stringify(kept) || alias in renamed) mismatched.push(`${tool}.${alias} did not become ${key}`);
      if (!(key in kept) || Object.keys(kept).length !== 1) mismatched.push(`${tool}.${key} was not kept`);
      // 2. The door: whatever the handler would receive (or the refusal it would get) is the same either way.
      const [a, b] = [await outcome(tool, { [alias]: value }), await outcome(tool, { [key]: value })];
      if (JSON.stringify(a) !== JSON.stringify(b)) mismatched.push(`${tool}: ${alias} → ${JSON.stringify(a).slice(0, 120)} ≠ ${key} → ${JSON.stringify(b).slice(0, 120)}`);
    }
    expect(mismatched).toEqual([]);
  });

  it('walks every nested alias in the table', () => {
    const results = NESTED_ALIASES.map((row) => {
      if (row.alias === 'visualRoots') {
        const out = normalizeArguments(row.tool, { path: 'P', set: { nodes: [], visualRoots: ['r'] } }) as { set: Record<string, unknown> };
        return { ...row, out: out.set, want: { nodes: [], visual_roots: ['r'] } };
      }
      const out = normalizeArguments(row.tool, {
        operations: [{ op: 'update_node', id: 'n', set: { label: 'L', parameters: { a: 1 } }, parameters: { b: 2 } }]
      }) as { operations: Array<Record<string, unknown>> };
      return { ...row, out: out.operations[0], want: { op: 'update_node', id: 'n', set: { label: 'L' }, parameters: { b: 2, a: 1 } } };
    });
    for (const r of results) expect({ row: `${r.tool} ${r.path}.${r.alias}`, got: r.out }).toEqual({ row: `${r.tool} ${r.path}.${r.alias}`, got: r.want });
    expect(results.length).toBe(NESTED_ALIASES.length);
  });
});
