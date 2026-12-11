// OVN1211-BACKENDKITUNBUMPED / OVN1211-CLIENTUNPUBLISHED (n1-kit-stranger, 2026-12-11): the pre-cut gate
// (`npm run precut:packages`) reads every package the kit's note and skills name. This checks the reading, offline;
// the gate itself asks npm.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { namedPackages } = require('../scripts/named-packages');

test('OVN1211: the pre-cut gate reads every package the note and skills name', () => {
  const names = namedPackages();
  for (const n of ['@nodegx/client', '@nodegx/backend', '@nodegx/backend-kit', '@nodegx/preview', '@nodegx/mcp', 'create-nodegx']) {
    assert.ok(names.has(n), n);
  }
  // A path or a file name is not a package: `@nodegx/backend-kit/words.js` names the kit, `.claude/skills/...` nothing.
  assert.ok(![...names.keys()].some((n) => /[./]$|\.js$/.test(n)), [...names.keys()].join(', '));
  assert.ok(names.get('@nodegx/client').has(require('path').join('profiles', 'core', 'skills', 'nodegx-plain-code-beside', 'SKILL.md')));
});
