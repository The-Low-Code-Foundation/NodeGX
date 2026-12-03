/**
 * TAROT-AGENTSPATHS — `AGENTS.md` travels with the project (it is committed, unlike `.mcp.json`), so the run line it
 * gives other agents must not name this machine. Found in the Tarot Table game: the line read
 * `NODEGX_USER_PREFERENCES="/Users/<name>/Library/…/PREFERENCES.md" /Users/<name>/…/Electron …/noodl-mcp.cjs`, and the
 * file had to be deleted before the public commit. The folder was already `<this folder>`; every other absolute
 * path now becomes `<path to <its file name>>`, and the file says where the filled-in command is.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import type { AgentConfigHost, AgentServerRegistration } from '../src/editor-deps';
import { AGENT_CONFIG_PATHS, installAgentConfig, renderAgentsMd } from '../src/editor-deps';
import { writeAgentConfig } from '../src/project/agentConfig';

function memoryHost(): AgentConfigHost & { files: Record<string, string> } {
  const files: Record<string, string> = {};
  return {
    files,
    exists: (p) => p in files,
    read: (p) => files[p],
    write: (p, c) => {
      files[p] = c;
    }
  };
}

/** The Tarot Table's registration, as `create_project` wrote it from a checkout's Electron. */
const CHECKOUT: AgentServerRegistration = {
  type: 'stdio',
  command: '/Users/someone/dev/OpenNoodl/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron',
  args: ['/Users/someone/dev/OpenNoodl/packages/noodl-mcp/dist/noodl-mcp.cjs', '/Users/someone/games/tarot-table/project', '--allow-writes'],
  env: {
    ELECTRON_RUN_AS_NODE: '1',
    NODEGX_USER_PREFERENCES: '/Users/someone/Library/Application Support/NodeGX/PREFERENCES.md'
  }
};

const WINDOWS: AgentServerRegistration = {
  type: 'stdio',
  command: 'C:\\Program Files\\NodeGX\\NodeGX.exe',
  args: ['C:\\Program Files\\NodeGX\\resources\\noodl-mcp\\noodl-mcp.cjs', 'C:\\Users\\someone\\Tarot', '--allow-writes'],
  env: { ELECTRON_RUN_AS_NODE: '1', NODEGX_USER_PREFERENCES: 'C:\\Users\\someone\\AppData\\Roaming\\NodeGX\\PREFERENCES.md' }
};

const OPTIONS = { projectName: 'Tarot Table', serverName: 'nodegx-project', hasDocs: false };

describe('TAROT-AGENTSPATHS AGENTS.md names no path on this machine', () => {
  it('writes the run line with every absolute path as a placeholder', async () => {
    const host = memoryHost();
    await installAgentConfig(host, { ...OPTIONS, registration: CHECKOUT });
    const agents = host.files[AGENT_CONFIG_PATHS.agents];

    expect(agents).not.toContain('/Users/someone');
    expect(agents).toContain(
      'ELECTRON_RUN_AS_NODE=1 NODEGX_USER_PREFERENCES=<path to PREFERENCES.md> <path to Electron> ' +
        '<path to noodl-mcp.cjs> <this folder> --allow-writes'
    );
    // A placeholder nobody can fill is a command nobody can run: the file says where the filled-in one is.
    expect(agents).toContain('“Connect an AI agent”');
    // .mcp.json is git-ignored and stays this machine's: only AGENTS.md is rewritten.
    expect(host.files[AGENT_CONFIG_PATHS.mcp]).toContain('/Users/someone/dev/OpenNoodl');
  });

  it('does the same for Windows paths', () => {
    const agents = renderAgentsMd({ ...OPTIONS, registration: WINDOWS });
    expect(agents).not.toMatch(/someone|Program Files/);
    expect(agents).toContain('<path to NodeGX.exe> <path to noodl-mcp.cjs> <this folder> --allow-writes');
  });

  it('leaves a registration with no machine path as it is, with no note about placeholders', () => {
    const npx: AgentServerRegistration = { type: 'stdio', command: 'npx', args: ['-y', '@nodegx/mcp@1.2.3', '/Users/someone/Tarot', '--allow-writes'], env: {} };
    const agents = renderAgentsMd({ ...OPTIONS, registration: npx });
    expect(agents).toContain('npx -y @nodegx/mcp@1.2.3 <this folder> --allow-writes');
    expect(agents).not.toContain('<path to');
    expect(agents).not.toContain('“Connect an AI agent”');
  });

  it('create_project, as this very process registers itself, writes an AGENTS.md with none of its paths', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tarot-agentspaths-'));
    const prefs = path.join(dir, 'prefs', 'PREFERENCES.md');
    const before = process.env.NODEGX_USER_PREFERENCES;
    process.env.NODEGX_USER_PREFERENCES = prefs;
    try {
      // `registration` left out: selfRegistration reproduces this jest process's own launch, absolute paths and all.
      await writeAgentConfig({ projectDir: dir, projectName: 'Tarot Table', hasDocs: false });
      const agents = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
      const mcp = JSON.parse(fs.readFileSync(path.join(dir, '.mcp.json'), 'utf8'));
      const entry = Object.values(mcp.mcpServers)[0] as AgentServerRegistration;

      // Control: the registration really does carry this machine's paths, so their absence below means something.
      expect(path.isAbsolute(entry.command)).toBe(true);
      expect(entry.env.NODEGX_USER_PREFERENCES).toBe(prefs);

      for (const machinePath of [entry.command, entry.args[0], prefs, dir]) expect(agents).not.toContain(machinePath);
      expect(agents).toContain('<this folder> --allow-writes');
    } finally {
      if (before === undefined) delete process.env.NODEGX_USER_PREFERENCES;
      else process.env.NODEGX_USER_PREFERENCES = before;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
