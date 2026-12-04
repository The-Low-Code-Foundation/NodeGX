/**
 * P112-OWN026-MCPJSONABSPATH — a project's `.mcp.json` named the absolute folder it was made in, so a moved, renamed,
 * copied or cloned project started its agent's server against the old place (or, worse, the old copy).
 *
 * The rule now, for every writer of a project's `.mcp.json` (create_project's self-registration, the editor's
 * create/backfill registration, and the two `claude mcp add --scope project` commands handed out by open_project and
 * the editor's "Connect an AI agent"): the project argument is `.`, and the server resolves it when it starts —
 * against `CLAUDE_PROJECT_DIR`, which Claude Code sets in a spawned server's environment to the project root, or the
 * working directory without it. A `.mcp.json` from before (absolute, now missing) falls back to that same folder.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import type { AgentConfigHost } from '../src/editor-deps';
import { AGENT_CONFIG_PATHS, backfillAgentConfig } from '../src/editor-deps';
import { selfRegistration, writeAgentConfig } from '../src/project/agentConfig';
import { projectDirFromArgument } from '../src/project/projectArgument';
import { ProjectStore } from '../src/project/ProjectStore';
import { registrationCommandFor } from '../src/tools/openProject';
import {
  buildMcpCommands,
  buildProjectRegistration,
  type McpFrontDoor
} from '../../noodl-editor/src/editor/src/views/panels/SettingsPanel/sections/mcpCommands';
import { copyFixture } from './helpers';

const DIR = '/Users/someone/Documents/Rocket Tables';

function frontDoor(): McpFrontDoor {
  return {
    servers: {
      'noodl-mcp': { name: 'noodl-mcp', label: 'Authoring', what: '…', entry: '/Applications/NodeGX.app/Contents/Resources/noodl-mcp/noodl-mcp.cjs', probed: [] },
      'nodegx-observe': { name: 'nodegx-observe', label: 'Observe', what: '…', entry: '/Applications/NodeGX.app/Contents/Resources/nodegx-observe/nodegx-observe.cjs', probed: [] }
    },
    project: { dir: DIR, format: 'v2' },
    runtime: { hasNode: true, nodePath: null, electron: '/Applications/NodeGX.app/Contents/MacOS/NodeGX', detection: 'path', probed: [] },
    isPackaged: true
  } as McpFrontDoor;
}

let tmp: string;
const realHome = process.env.HOME;

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'own026-mcpjson-')));
  // Nothing here should touch a home folder; if something does, it touches this one.
  process.env.HOME = path.join(tmp, 'home');
  fs.mkdirSync(process.env.HOME);
});

afterEach(() => {
  process.env.HOME = realHome;
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('P112-OWN026-MCPJSONABSPATH every writer names the project as `.`', () => {
  it('create_project writes a .mcp.json that does not name the folder it was made in', async () => {
    const dir = path.join(tmp, 'rocket-tables');
    fs.mkdirSync(dir);
    await writeAgentConfig({ projectDir: dir, projectName: 'Rocket Tables', hasDocs: false });
    const entry = Object.values(JSON.parse(fs.readFileSync(path.join(dir, '.mcp.json'), 'utf8')).mcpServers)[0] as { args: string[] };

    expect(entry.args).not.toContain(dir);
    expect(entry.args.slice(-2)).toEqual(['.', '--allow-writes']);
  });

  it('under npx too', () => {
    const registration = selfRegistration(DIR, '/Users/someone/.npm/_npx/aabc33aa1e2306c2/node_modules/.bin/noodl-mcp')!;
    expect(registration.args).not.toContain(DIR);
    expect(registration.args.slice(-2)).toEqual(['.', '--allow-writes']);
  });

  it('the editor, creating or opening a project, writes the same', () => {
    const { serverName, registration } = buildProjectRegistration(frontDoor(), DIR);
    expect(serverName).toBe('nodegx-rocket-tables');
    expect(registration!.args).toEqual(['/Applications/NodeGX.app/Contents/Resources/noodl-mcp/noodl-mcp.cjs', '.', '--allow-writes']);
  });

  it('so do the two `claude mcp add --scope project` commands a person pastes in the project folder', () => {
    const settings = buildMcpCommands(frontDoor())[0].command!;
    expect(settings).toMatch(/noodl-mcp\.cjs \. --allow-writes$/);
    expect(settings).not.toContain('Rocket Tables"');
    const openProject = registrationCommandFor(DIR);
    expect(openProject).toMatch(/ \. --allow-writes$/);
    expect(openProject).not.toContain('Rocket Tables"');
  });

  it('opening a project never rewrites a `.` back to an absolute path', async () => {
    const files: Record<string, string> = {
      'nodegx.project.json': '{}',
      '.mcp.json': JSON.stringify({ mcpServers: { 'nodegx-rocket-tables': { type: 'stdio', command: 'node', args: ['x.cjs', '.', '--allow-writes'], env: {} } } })
    };
    const before = files['.mcp.json'];
    const host: AgentConfigHost = { exists: (p) => p in files, read: (p) => files[p], write: (p, c) => void (files[p] = c) };
    const { registration } = buildProjectRegistration(frontDoor(), DIR);
    const report = await backfillAgentConfig(host, { projectName: 'Rocket Tables', serverName: 'nodegx-rocket-tables', registration });
    expect(report.files.find((f) => f.path === AGENT_CONFIG_PATHS.mcp)?.outcome).toBe('kept-existing');
    expect(files['.mcp.json']).toBe(before);
  });
});

describe('P112-OWN026-MCPJSONABSPATH the server binds the folder the client started in', () => {
  it('a moved project: `.` is resolved against CLAUDE_PROJECT_DIR, wherever the server was started', () => {
    const made = copyFixture();
    const moved = path.join(tmp, 'moved here');
    fs.renameSync(made, moved);
    const elsewhere = path.join(tmp, 'home');

    const { dir } = projectDirFromArgument('.', { CLAUDE_PROJECT_DIR: moved }, elsewhere);
    expect(dir).toBe(moved);
    expect(new ProjectStore(dir!).projectDir).toBe(moved);
  });

  it('a copied project serves the copy, not the original that is still there', () => {
    const original = copyFixture();
    const copy = path.join(tmp, 'copy');
    fs.cpSync(original, copy, { recursive: true });
    try {
      expect(projectDirFromArgument('.', { CLAUDE_PROJECT_DIR: copy }, original).dir).toBe(copy);
    } finally {
      fs.rmSync(original, { recursive: true, force: true });
    }
  });

  it('without CLAUDE_PROJECT_DIR, `.` is the working directory, as a shell user expects', () => {
    expect(projectDirFromArgument('.', {}, tmp).dir).toBe(tmp);
    expect(projectDirFromArgument('sub/app', {}, tmp).dir).toBe(path.join(tmp, 'sub', 'app'));
    expect(projectDirFromArgument(undefined, { CLAUDE_PROJECT_DIR: tmp }, tmp).dir).toBeUndefined();
  });

  it('an old .mcp.json whose absolute folder is gone falls back to the project the client started in, and says so', () => {
    const moved = copyFixture();
    const gone = path.join(tmp, 'the old place');
    try {
      const result = projectDirFromArgument(gone, { CLAUDE_PROJECT_DIR: moved }, tmp);
      expect(result.dir).toBe(moved);
      expect(result.note).toContain(gone);
      expect(result.note).toContain(moved);
      // Control: a folder that exists is served as named, and a missing one with no project to fall back to is
      // left for ProjectStore's own "does not exist" refusal.
      expect(projectDirFromArgument(moved, { CLAUDE_PROJECT_DIR: tmp }, tmp)).toEqual({ dir: moved });
      expect(projectDirFromArgument(gone, { CLAUDE_PROJECT_DIR: tmp }, tmp)).toEqual({ dir: gone });
    } finally {
      fs.rmSync(moved, { recursive: true, force: true });
    }
  });
});
