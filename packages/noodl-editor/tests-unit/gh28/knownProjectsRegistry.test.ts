/**
 * GH28-RECENTMERGE (GitHub #28) — a project made through the MCP server's `create_project` shows in the launcher's
 * Recent projects.
 *
 * The server records every project it binds in `~/.noodl/known-projects.json`; the launcher read only its own store,
 * so the list said "Recent projects: 0" over a valid project. `LocalProjectsModel.fetch()` now folds the registry in
 * through `mergeKnownProjects`; this grades that rule on a real temporary filesystem (real folders, a real symlink, a
 * real corrupt file), and `withKnownProjects` in the model is only the wiring.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import {
  directoryKey,
  knownProjectsRegistryFile,
  LauncherRow,
  mergeKnownProjects,
  readKnownProjectsRegistry,
  recordDismissal
} from '../../src/editor/src/utils/knownProjectsRegistry';

let root: string;
let ids = 0;
const mintId = () => `minted-${++ids}`;

function makeV2Project(name: string, fields: Record<string, unknown> = {}): string {
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, 'components'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'nodegx.project.json'), JSON.stringify({ name, version: '4', ...fields }));
  return dir;
}

function writeRegistry(rows: unknown): string {
  const file = path.join(root, 'known-projects.json');
  fs.writeFileSync(file, typeof rows === 'string' ? rows : JSON.stringify({ projects: rows }));
  return file;
}

function storedRow(dir: string, over: Partial<LauncherRow> = {}): LauncherRow {
  return { id: `stored-${path.basename(dir)}`, name: path.basename(dir), latestAccessed: 1000, thumbURI: 'x', retainedProjectDirectory: dir, ...over };
}

/** What `fetch()` then does with the merged rows: newest first. */
const newestFirst = (rows: LauncherRow[]) => [...rows].sort((a, b) => b.latestAccessed - a.latestAccessed);

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gh28-')));
  ids = 0;
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('a project an agent made', () => {
  it('appears in a launcher list that had none (the reported "Recent projects: 0")', () => {
    const dir = makeV2Project('Muddy Paws', { id: 'durable-1' });
    const registry = readKnownProjectsRegistry(
      writeRegistry([{ directory: dir, name: 'Muddy Paws', lastOpened: '2026-12-01T10:00:00.000Z' }])
    );

    const { rows, added } = mergeKnownProjects([], registry, { mintId });

    expect(added).toBe(1);
    expect(rows).toEqual([
      {
        id: 'durable-1', // the id in its file, not a fresh one (P112-S11-IDREPLACE)
        name: 'Muddy Paws',
        latestAccessed: Date.parse('2026-12-01T10:00:00.000Z'),
        thumbURI: '',
        retainedProjectDirectory: dir
      }
    ]);
  });

  it('a project file with no id gets one minted, as opening a folder does', () => {
    const dir = makeV2Project('No Id');
    const { rows } = mergeKnownProjects([], [{ directory: dir, lastOpened: '2026-12-01T10:00:00Z' }], { mintId });
    expect(rows[0].id).toBe('minted-1');
    expect(rows[0].name).toBe('No Id'); // from the file when the registry row has none
  });

  it('a file id another row already carries for a different folder is not adopted (no two cards, one identity)', () => {
    const a = makeV2Project('A', { id: 'shared' });
    const b = makeV2Project('B', { id: 'shared' });
    const { rows } = mergeKnownProjects([storedRow(a, { id: 'shared' })], [{ directory: b, lastOpened: '2026-12-01T10:00:00Z' }], {
      mintId
    });
    expect(rows.map((r) => r.id)).toEqual(['shared', 'minted-1']);
  });

  it('sits among the stored rows by the time the agent last opened it', () => {
    const old = makeV2Project('Old');
    const fresh = makeV2Project('Fresh');
    const made = makeV2Project('Made by agent');
    const stored = [storedRow(old, { latestAccessed: Date.parse('2026-11-01T00:00:00Z') }), storedRow(fresh, { latestAccessed: Date.parse('2026-12-02T00:00:00Z') })];

    const { rows } = mergeKnownProjects(stored, [{ directory: made, lastOpened: '2026-11-15T00:00:00Z' }], { mintId });

    expect(newestFirst(rows).map((r) => r.name)).toEqual(['Fresh', 'Made by agent', 'Old']);
  });
});

describe('only a folder that is still a project', () => {
  it('a folder that is gone, or holds no project file, is not shown', () => {
    const real = makeV2Project('Real');
    const empty = path.join(root, 'Empty');
    fs.mkdirSync(empty);
    const registry = [
      { directory: path.join(root, 'Gone'), lastOpened: '2026-12-01T00:00:00Z' },
      { directory: empty, lastOpened: '2026-12-01T00:00:00Z' },
      { directory: real, lastOpened: '2026-12-01T00:00:00Z' }
    ];
    const { rows, added } = mergeKnownProjects([], registry, { mintId });
    expect(added).toBe(1);
    expect(rows.map((r) => r.retainedProjectDirectory)).toEqual([real]);
  });

  it('a legacy project.json folder counts', () => {
    const dir = path.join(root, 'Legacy');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ name: 'Legacy', id: 'legacy-id' }));
    const { rows } = mergeKnownProjects([], [{ directory: dir, lastOpened: '2026-12-01T00:00:00Z' }], { mintId });
    expect(rows.map((r) => [r.name, r.id])).toEqual([['Legacy', 'legacy-id']]);
  });
});

describe('no duplicates', () => {
  it('the same folder already in the list, written with a trailing slash or through a symlink, is one row', () => {
    const dir = makeV2Project('Twice');
    const link = path.join(root, 'link-to-twice');
    fs.symlinkSync(dir, link);

    const { rows, added } = mergeKnownProjects(
      [storedRow(dir, { latestAccessed: Date.parse('2026-11-01T00:00:00Z') })],
      [
        { directory: `${dir}/`, lastOpened: '2026-10-01T00:00:00Z' },
        { directory: link, lastOpened: '2026-12-01T00:00:00Z' }
      ],
      { mintId }
    );

    expect(added).toBe(0);
    expect(rows).toHaveLength(1);
    // An agent opening it is a use of it: the row takes the later time, and keeps its own id, name and thumbnail.
    expect(rows[0]).toEqual(storedRow(dir, { latestAccessed: Date.parse('2026-12-01T00:00:00Z') }));
  });

  it('two registry rows naming one folder add one row, at the newer time', () => {
    const dir = makeV2Project('Once');
    const link = path.join(root, 'link-to-once');
    fs.symlinkSync(dir, link);
    const { rows } = mergeKnownProjects(
      [],
      [
        { directory: dir, lastOpened: '2026-10-01T00:00:00Z' },
        { directory: link, lastOpened: '2026-12-01T00:00:00Z' }
      ],
      { mintId }
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].latestAccessed).toBe(Date.parse('2026-12-01T00:00:00Z'));
  });

  it('never mutates the stored rows it was given', () => {
    const dir = makeV2Project('Kept');
    const stored = [storedRow(dir)];
    const before = JSON.stringify(stored);
    mergeKnownProjects(stored, [{ directory: dir, lastOpened: '2026-12-01T00:00:00Z' }], { mintId });
    expect(JSON.stringify(stored)).toBe(before);
  });
});

describe('a missing or corrupt registry is ignored', () => {
  it.each([
    ['missing', null],
    ['not JSON', '{ this is not json'],
    ['the wrong shape', JSON.stringify({ projects: 'nope' })],
    ['null', 'null'],
    ['rows without a directory', JSON.stringify({ projects: [{ name: 'x' }, null, 7, { directory: '' }] })]
  ])('%s: no rows, no throw', (_label, content) => {
    const file = content === null ? path.join(root, 'absent.json') : writeRegistry(content);
    expect(readKnownProjectsRegistry(file)).toEqual([]);
  });

  it('a row with no usable time is still shown, last', () => {
    const dir = makeV2Project('Undated');
    const { rows } = mergeKnownProjects([], [{ directory: dir, lastOpened: 'yesterday-ish' }], { mintId });
    expect(rows[0].latestAccessed).toBe(0);
  });
});

describe('"Remove from list" holds', () => {
  it('a removed project does not come back on the next start', () => {
    const dir = makeV2Project('Removed');
    const registry = [{ directory: dir, lastOpened: '2026-12-01T10:00:00Z' }];
    const dismissed = recordDismissal({}, dir, Date.parse('2026-12-02T09:00:00Z'));

    const { rows, added } = mergeKnownProjects([], registry, { dismissed, mintId });

    expect(added).toBe(0);
    expect(rows).toEqual([]);
  });

  it('it comes back once an agent opens it again after the removal', () => {
    const dir = makeV2Project('Reopened');
    const dismissed = recordDismissal({}, dir, Date.parse('2026-12-02T09:00:00Z'));
    const { added } = mergeKnownProjects([], [{ directory: dir, lastOpened: '2026-12-02T09:00:01Z' }], { dismissed, mintId });
    expect(added).toBe(1);
  });

  it('removing through a symlinked path dismisses the real folder', () => {
    const dir = makeV2Project('Linked');
    const link = path.join(root, 'link-to-linked');
    fs.symlinkSync(dir, link);
    const dismissed = recordDismissal(undefined, link, 5000);
    expect(dismissed).toEqual({ [directoryKey(dir)]: 5000 });
    const { added } = mergeKnownProjects([], [{ directory: dir, lastOpened: new Date(4000).toISOString() }], { dismissed, mintId });
    expect(added).toBe(0);
  });

  it('an undated registry row never undoes a removal', () => {
    const dir = makeV2Project('Undated removed');
    const dismissed = recordDismissal({}, dir, 1);
    const { added } = mergeKnownProjects([], [{ directory: dir }], { dismissed, mintId });
    expect(added).toBe(0);
  });
});

describe('the file the launcher reads is the one the MCP server writes', () => {
  it('~/.noodl/known-projects.json, or NODEGX_KNOWN_PROJECTS', () => {
    expect(knownProjectsRegistryFile({}, '/home/someone')).toBe(path.join('/home/someone', '.noodl', 'known-projects.json'));
    expect(knownProjectsRegistryFile({ NODEGX_KNOWN_PROJECTS: '/x/k.json' }, '/home/someone')).toBe('/x/k.json');
  });

  it('reads a file the MCP server itself wrote', () => {
    // The writer, not a copy of its format: `rememberProject` into a file named for this run.
    const file = path.join(root, 'from-mcp.json');
    const dir = makeV2Project('From MCP', { id: 'mcp-id' });
    const prev = process.env.NODEGX_KNOWN_PROJECTS;
    process.env.NODEGX_KNOWN_PROJECTS = file;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { rememberProject } = require('../../../noodl-mcp/src/project/knownProjects');
      rememberProject(dir, new Date('2026-12-03T08:00:00Z'));
    } finally {
      if (prev === undefined) delete process.env.NODEGX_KNOWN_PROJECTS;
      else process.env.NODEGX_KNOWN_PROJECTS = prev;
    }

    const { rows } = mergeKnownProjects([], readKnownProjectsRegistry(file), { mintId });
    expect(rows.map((r) => [r.name, r.id, r.latestAccessed])).toEqual([['From MCP', 'mcp-id', Date.parse('2026-12-03T08:00:00Z')]]);
  });
});
