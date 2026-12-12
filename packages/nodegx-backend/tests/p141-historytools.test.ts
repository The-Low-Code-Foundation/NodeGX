/**
 * P141-HISTORYTOOLS on Node, and the pure halves of both P141 follow-ups (the gate and the Worker's router).
 *
 * 1. The gate (`checkClp`, which every data door and the `/mcp` tool surface consult): the execution history's
 *    table names are system collections, refused to a key, a session and anonymous, open to the admin credential.
 * 2. Over HTTP on a real `BackendService`: the cases in `helpers/p141-history.ts`, which also run on workerd
 *    (`p141-history-wellknown-workerd.test.ts`). On Node the history is its own file, so before the fix a key read an
 *    empty `/classes/workflow_executions` (200) and a `classes:*` key could make a collection by that name, which is
 *    the history itself once the app is deployed to a Worker.
 * 3. The Worker's router: `/.well-known/*` is the site's, except the documents the backend itself routes there.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';
import { checkClp, defaultSecurityConfig, HISTORY_TABLES, isSystemCollection, type Principal } from '../src/security/model';
import { buildToolSurface } from '../src/server/mcp/toolSurface';
import { routeFamilies, routeOf } from '../cloudflare/routing';
import { createdTables, DatabaseSync as ShimDatabase, setStorage } from '../cloudflare/nodeSqlite';
import { describeHistoryAccess, HISTORY_NAMES, HISTORY_POLICY } from './helpers/p141-history';
import type { Target } from './helpers/p140-staff';

jest.setTimeout(120000);

const KEY: Principal = { kind: 'apiKey', name: 'task-reader', scopes: ['classes:*'] };

describe('the gate: the history\'s tables are system collections', () => {
  it('isSystemCollection names them, and still not an app\'s own collection', () => {
    for (const h of HISTORY_NAMES) expect([h, isSystemCollection(h)]).toEqual([h, true]);
    expect(isSystemCollection('Task')).toBe(false);
    expect(isSystemCollection('executions')).toBe(false);
  });

  it('checkClp refuses a key every op on them and allows it Task; the admin credential still reads them', () => {
    const config = defaultSecurityConfig();
    for (const h of HISTORY_NAMES) {
      for (const op of ['find', 'get', 'create', 'update'] as const) {
        expect([h, op, checkClp(config, KEY, h, op).allowed]).toEqual([h, op, false]);
      }
      expect(checkClp(config, { kind: 'admin' } as Principal, h, 'find').allowed).toBe(true);
    }
    expect(checkClp(config, KEY, 'Task', 'find').allowed).toBe(true);
  });

  it('every table the history creates is in the list, read from its own DDL with the Worker shim\'s expression', () => {
    // What reaches the Durable Object's one database through `node:sqlite` on a Worker: the history store (bundled from
    // noodl-viewer-cloud) and the operational store. The shim reserves what it sees at run time too; this catches a
    // new table at review time, before any Worker runs.
    const sources = [
      path.resolve(__dirname, '../../noodl-viewer-cloud/src/execution-history/store.ts'),
      path.resolve(__dirname, '../src/persistence/SqliteOperationalStore.ts'),
      // P142: the runs' checkpoints, beside the history (ruled 2026-12-12).
      path.resolve(__dirname, '../src/workflow/RunCheckpointStore.ts')
    ];
    const created = sources.flatMap((f) => createdTables(fs.readFileSync(f, 'utf8')));
    expect(created).toEqual(expect.arrayContaining(['workflow_executions', 'execution_steps', 'operational_records', 'run_checkpoints']));
    expect(created.filter((name) => !name.startsWith('_') && !HISTORY_TABLES.includes(name))).toEqual([]);
  });

  it('on a Worker, a table the history creates later is reserved when the shim runs its DDL (no list to edit)', () => {
    // The Durable Object's `sql`, played by a real SQLite: the shim (`node:sqlite` on a Worker) runs the history's DDL
    // through it, and reserves the table as it goes.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(':memory:');
    const run = (q: string, ...b: unknown[]) => {
      const rows = /^\s*(SELECT|PRAGMA)/i.test(q) ? db.prepare(q).all(...b) : (db.exec(q), []);
      return { toArray: () => rows, rowsRead: 0, rowsWritten: 0 };
    };
    setStorage({ sql: { exec: run } as never, transactionSync: (fn) => fn() });
    expect(isSystemCollection('history_added_later')).toBe(false);
    new ShimDatabase('executions.sqlite').exec('CREATE TABLE IF NOT EXISTS history_added_later (id TEXT PRIMARY KEY)');
    expect(isSystemCollection('history_added_later')).toBe(true);
    expect(isSystemCollection('Task')).toBe(false);
  });

  it('buildToolSurface, handed the history\'s names in its table list (as a Worker\'s listTables does), offers none', () => {
    const surface = buildToolSurface({
      config: defaultSecurityConfig(),
      principal: KEY,
      collections: ['Task', ...HISTORY_NAMES],
      columnsOf: () => [],
      functions: []
    });
    const names = surface.tools.map((x) => x.name);
    expect(names).toContain('Task_find');
    expect(names.filter((n) => HISTORY_NAMES.some((h) => n.startsWith(h + '_')))).toEqual([]);
  });
});

describe('the Worker\'s router: /.well-known/* is the site\'s but for the backend\'s own documents', () => {
  const TABLE = [
    { pattern: 'classes/:className' },
    { pattern: 'mcp' },
    { pattern: '.well-known/oauth-protected-resource' },
    { pattern: '.well-known/oauth-protected-resource/mcp' },
    { pattern: '.well-known/oauth-authorization-server' }
  ];
  const known = new Set(routeFamilies(TABLE));

  it('the three sign-in documents go to the backend', () => {
    for (const p of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-authorization-server']) {
      expect([p, routeOf('GET', p, known)]).toEqual([p, 'backend']);
    }
  });

  it('an app\'s own security.txt, assetlinks.json and apple-app-site-association are the site\'s', () => {
    for (const p of ['/.well-known/security.txt', '/.well-known/assetlinks.json', '/.well-known/apple-app-site-association', '/.well-known/oauth-authorization-server/extra']) {
      expect([p, routeOf('GET', p, known)]).toEqual([p, 'asset']);
      expect([p, routeOf('HEAD', p, known)]).toEqual([p, 'asset']);
    }
  });

  it('the other families are unchanged: /classes/… and /mcp stay the backend\'s, below them too', () => {
    expect(routeOf('GET', '/classes/Task', known)).toBe('backend');
    expect(routeOf('GET', '/mcp', known)).toBe('backend');
    expect(routeOf('GET', '/home', known)).toBe('asset');
    expect(known.has('.well-known')).toBe(false);
  });
});

describe('over HTTP on Node', () => {
  let dataDir = '';
  let service: BackendService;
  let target: Target;

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p141-history-'));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(HISTORY_POLICY));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    service = new BackendService({ dataDir, port: 0, backendId: 'p141history', backendName: 'P141 history' });
    const started = await service.start();
    const adminToken = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf-8')).adminToken;
    target = { base: started.listen.url, adminToken };
  });

  afterAll(async () => {
    await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  describeHistoryAccess('Node', () => target);
});

describe('/.well-known/* on Node with --serve-app (DEP-002): the site\'s files, and the backend\'s sign-in documents', () => {
  let dataDir = '';
  let appDir = '';
  let service: BackendService;
  let base = '';
  const SECURITY_TXT = 'Contact: mailto:security@example.test\n';

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p141-wk-'));
    appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p141-wk-app-'));
    fs.writeFileSync(path.join(appDir, 'index.html'), '<!doctype html><title>APP</title>');
    fs.writeFileSync(path.join(appDir, '.env'), 'NOT-FOR-THE-WEB');
    fs.mkdirSync(path.join(appDir, '.well-known'));
    fs.writeFileSync(path.join(appDir, '.well-known', 'security.txt'), SECURITY_TXT);
    service = new BackendService({ dataDir, port: 0, backendId: 'p141wk', backendName: 'P141 wk', serveApp: appDir });
    base = (await service.start()).listen.url;
  });

  afterAll(async () => {
    await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(appDir, { recursive: true, force: true });
  });

  it('the app\'s security.txt is its own file', async () => {
    const r = await fetch(`${base}/.well-known/security.txt`);
    expect([r.status, await r.text()]).toEqual([200, SECURITY_TXT]);
  });

  it('the sign-in documents are the backend\'s, and a hidden file is still not served', async () => {
    const as = await fetch(`${base}/.well-known/oauth-authorization-server`);
    expect([as.status, ((await as.json()) as { issuer?: string }).issuer]).toEqual([200, base]);
    const env = await fetch(`${base}/.env`);
    expect(env.status).toBe(404);
    expect(await env.text()).not.toContain('NOT-FOR-THE-WEB');
  });
});
