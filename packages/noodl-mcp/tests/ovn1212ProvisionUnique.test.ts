/**
 * OVN1212-UNIQUEONLYVIAAPPLY (n9-final-stranger, 2026-12-12): "never twice" declared when the backend is made.
 *
 * Both club strangers (n1, n9) kept "one booking per court per hour" with a unique index, and both reached it through
 * `apply_backend_schema`, the tool for copying a backend's setup from test to live. `provision_backend` took columns and
 * nothing else, so an agent that did not find that tool checked "is it free?" and then wrote, and two presses at the
 * same moment both won. A collection now names what may never repeat: `unique: ["email", ["court", "date", "hour"]]`.
 *
 * Driven against the built `dist/cli.js` (as own026ProvisionEnforces does); the reading is the consequence on the
 * wire: the second identical booking is refused, a different hour is not, and a reused backend keeps the indexes it had.
 * Control: on HEAD's provision.ts the first case's second booking is 201.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { BackendClient, listBackends } from '../src/backend/client';
import { provisionBackend, stopOwnedBackends } from '../src/backend/provision';
import { createServer } from '../src/server';
import { call, connect, reveal } from './helpers';

const BACKEND_CLI = path.join(__dirname, '..', '..', 'nodegx-backend', 'dist', 'cli.js');
const describeOrSkip = fs.existsSync(BACKEND_CLI) ? describe : describe.skip;

jest.setTimeout(120000);

const temps: string[] = [];
function tmp(label: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ovn1212-unique-${label}-`));
  temps.push(dir);
  return dir;
}
function makeProject(label: string): string {
  const dir = tmp(label);
  fs.writeFileSync(path.join(dir, 'nodegx.project.json'), JSON.stringify({ name: label, components: [] }, null, 2));
  return dir;
}

async function wire(endpoint: string, method: string, p: string, body?: unknown, session?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-parse-application-id': 'ovn1212' };
  if (session) headers['x-parse-session-token'] = session;
  const res = await fetch(endpoint + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    /* not JSON */
  }
  return { status: res.status, json };
}

const BOOKING = {
  name: 'Booking',
  columns: [
    { name: 'court', type: 'Number' },
    { name: 'date', type: 'String' },
    { name: 'hour', type: 'Number' },
    { name: 'code', type: 'String' }
  ],
  unique: ['code', ['court', 'date', 'hour']]
};

/** An unbound server, the way an agent meets `create_project` (as bos003BackendOnly does). */
async function unbound() {
  const { server } = createServer({ allowWrites: true });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'ovn1212', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  const create = async (args: Record<string, unknown>) => (await client.callTool({ name: 'create_project', arguments: args })) as { isError?: boolean };
  return { create, close: async () => (await client.close(), await server.close()) };
}

describeOrSkip('OVN1212-UNIQUEONLYVIAAPPLY: provision_backend declares what may never repeat', () => {
  const prevBackends = process.env.NODEGX_BACKENDS_DIR;
  afterAll(() => {
    process.env.NODEGX_BACKENDS_DIR = prevBackends;
  });

  it('create_project (backend only) keeps it in the project, and provision_backend makes it on the backend', async () => {
    const directory = path.join(tmp('create'), 'court-club');
    const s = await unbound();
    try {
      const made = await s.create({
        name: 'Court Club',
        request: 'a backend for booking tennis courts; I write the page myself',
        summary: 'Members book a court for an hour.',
        agreed: true,
        backendOnly: true,
        backend: {
          kind: 'nodegx',
          description: 'Bookings.',
          collections: [{ name: 'Booking', fields: [{ name: 'court', type: 'Number' }, { name: 'date' }, { name: 'hour', type: 'Number' }], unique: [['court', 'date', 'hour']] }]
        },
        directory
      });
      expect(made.isError).toBeFalsy();
    } finally {
      await s.close();
    }
    const declared = JSON.parse(fs.readFileSync(path.join(directory, 'nodegx.project.json'), 'utf-8')).metadata.dbCollections;
    expect(declared.find((t: any) => t.name === 'Booking').indexes).toEqual([{ fields: ['court', 'date', 'hour'], unique: true }]);

    process.env.NODEGX_BACKENDS_DIR = tmp('backends');
    const session = await connect(directory, true);
    let res;
    try {
      await reveal(session, 'backend');
      res = await call<any>(session, 'provision_backend', { name: 'Court Club backend' });
    } finally {
      await session.close();
    }
    expect(res.isError).toBe(false);
    const client = new BackendClient(listBackends().find((b) => b.id === res.data.backendId)!);
    const { json } = await client.request('GET', '/admin/schema');
    const booking = (json as any).tables.find((t: any) => t.name === 'Booking');
    expect(booking.indexes.filter((i: any) => i.unique).map((i: any) => i.fields)).toEqual([['court', 'date', 'hour']]);
    // And it is still in the project after the write-back, as the backend reports it.
    const after = JSON.parse(fs.readFileSync(path.join(directory, 'nodegx.project.json'), 'utf-8')).metadata.dbCollections;
    expect(after.find((t: any) => t.name === 'Booking').indexes.filter((i: any) => i.unique).map((i: any) => i.fields)).toEqual([['court', 'date', 'hour']]);
  });

  afterEach(async () => {
    await stopOwnedBackends();
  });
  afterAll(() => {
    for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a court at an hour is booked once: the second identical booking is refused, another hour is not', async () => {
    const root = tmp('root');
    const result = await provisionBackend({ name: 'OVN1212 unique', projectDir: makeProject('club'), projectId: 'ovn1212-club', collections: [BOOKING], root });
    expect(result.warnings.filter((w) => /unique|index/i.test(w))).toEqual([]);

    const e = result.endpoint;
    const ada = (await wire(e, 'POST', '/users', { username: 'ada', password: 'pw-ada-123' })).json.sessionToken;
    const bea = (await wire(e, 'POST', '/users', { username: 'bea', password: 'pw-bea-123' })).json.sessionToken;
    expect((await wire(e, 'POST', '/classes/Booking', { court: 1, date: '2026-12-14', hour: 9, code: 'A' }, ada)).status).toBe(201);
    const twice = await wire(e, 'POST', '/classes/Booking', { court: 1, date: '2026-12-14', hour: 9, code: 'B' }, bea);
    expect(twice.status).toBeGreaterThanOrEqual(400);
    expect((await wire(e, 'POST', '/classes/Booking', { court: 1, date: '2026-12-14', hour: 10, code: 'C' }, bea)).status).toBe(201);
    // A single column too.
    expect((await wire(e, 'POST', '/classes/Booking', { court: 2, date: '2026-12-14', hour: 9, code: 'A' }, bea)).status).toBeGreaterThanOrEqual(400);
  });

  it('a reused backend keeps the indexes it already had, and gains the new one', async () => {
    const root = tmp('reuse-root');
    const projectDir = makeProject('reuse');
    const first = await provisionBackend({ name: 'OVN1212 reuse', projectDir, projectId: 'ovn1212-reuse', collections: [{ ...BOOKING, unique: ['code'] }], root });
    await stopOwnedBackends();
    const second = await provisionBackend({ name: 'OVN1212 reuse', projectDir, projectId: 'ovn1212-reuse', collections: [{ ...BOOKING, unique: [['court', 'date', 'hour']] }], root });
    expect(second.backendId).toBe(first.backendId);
    const schema = JSON.parse(fs.readFileSync(path.join(root, first.backendId, 'secrets.json'), 'utf-8'));
    const tables = (await fetch(second.endpoint + '/admin/schema', { headers: { authorization: `Bearer ${schema.adminToken}` } }).then((r) => r.json())) as any;
    const booking = tables.tables.find((t: any) => t.name === 'Booking');
    const uniques = booking.indexes.filter((i: any) => i.unique).map((i: any) => i.fields.join('+')).sort();
    expect(uniques).toEqual(['code', 'court+date+hour']);
  });
});
