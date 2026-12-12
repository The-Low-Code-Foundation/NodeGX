// OVN1211-PLAINHTMLCLIENT (n1-kit-stranger, 2026-12-11): a plain HTML page with no bundler can't resolve
// '@nodegx/client'. The README and the plain-code skill tell it to copy `dist/index.js` beside the page: that only
// works while the built file imports nothing, so this holds it to that, and to the README saying so.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('OVN1211: dist/index.js is one file a plain page can copy and import', async () => {
  const built = fs.readFileSync(path.join(root, 'dist', 'index.js'), 'utf8');
  assert.doesNotMatch(built, /^\s*import\s[^(]/m, 'the built module imports something');
  assert.doesNotMatch(built, /\brequire\(/, 'the built module requires something');
  const copy = path.join(fs.mkdtempSync(path.join((await import('node:os')).tmpdir(), 'plain-page-')), 'nodegx-client.js');
  fs.copyFileSync(path.join(root, 'dist', 'index.js'), copy);
  const mod = await import(copy);
  assert.equal(typeof mod.createClient, 'function');
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.match(readme, /copy `node_modules\/@nodegx\/client\/dist\/index\.js` next to the page/);
});
