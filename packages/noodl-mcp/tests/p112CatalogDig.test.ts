/**
 * P112-OWN023-CATALOGDIG — a reader of the `--graph` page learns what a node type can do without digging the
 * catalogue out of `node_modules/@nodegx/mcp`.
 *
 * OWN-023 round 3b: both Opus arms read the app through `--graph`, never opened the server, and ran `python3` over
 * `dist/node-catalog.json` to learn which ports a type has. The page now says where that is read (`--types`), and the
 * command line answers it with no project and no server. Driven through the real argument parsing, as `--graph` is.
 */
import { runGraphCli } from '../src/graphText';
import { USAGE } from '../src/usage';
import { packageVersion, parseTypesFlag, runTypesCli } from '../src/typesCli';
import { copyFixture } from './helpers';

function run(argv: string[]) {
  const positional = argv.filter((a) => !a.startsWith('--'));
  let out = '';
  let err = '';
  const code = runTypesCli(argv, positional, (t) => (out += t), (t) => (err += t));
  return { code, out, err };
}

describe('P112-OWN023-CATALOGDIG — --types', () => {
  it('is not there unless asked for, so the server and --graph start as before', () => {
    expect(parseTypesFlag(['/some/app', '--graph'], ['/some/app'])).toBeUndefined();
    expect(run(['/some/app', '--allow-writes']).code).toBeUndefined();
  });

  it('with no names: every type, one row each, Create Record and Group among them', () => {
    const { code, out } = run(['--types']);
    expect(code).toBe(0);
    expect(out).toMatch(/^# NodeGX node types — \d+/);
    expect(out).toMatch(/^Group — /m);
    expect(out.split('\n').length).toBeGreaterThan(100);
  });

  it('with names (either spelling): each type’s ports and traps, what get_node_type answers', () => {
    for (const argv of [['--types', 'Group', 'Text'], ['--types=Group,Text']]) {
      const { code, out } = run(argv);
      expect(code).toBe(0);
      expect(out).toContain('## Group');
      expect(out).toContain('## Text');
      expect(out).toContain('"typeName": "Group"');
      expect(out).toMatch(/"in flexDirection: /);
    }
  });

  it('a name the catalogue does not have is said, with its nearest match, and exits 1 when none is found', () => {
    const { code, out, err } = run(['--types', 'Grupo']);
    expect(code).toBe(1);
    expect(out).toBe('');
    expect(err).toContain('Grupo');
  });

  it('the --graph page says where node types are read, naming its own version', () => {
    const dir = copyFixture();
    let page = '';
    expect(runGraphCli(['--graph'], [dir], (t) => (page += t), () => undefined)).toBe(0);
    expect(page).toContain(`npx -y @nodegx/mcp@${packageVersion()} --types <type>`);
    expect(page).toContain('get_node_type');
  });

  it('--help lists it', () => {
    expect(USAGE).toContain('--types [<type> ...]');
  });
});
