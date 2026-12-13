#!/usr/bin/env node
/**
 * Writes src/whereScript.ts from browser/nodegx-where.js, so the backend can serve the script at /analytics.js from
 * its bundle on Node and on a Worker (neither has the file on disk at run time). `tests/where-script.test.ts` fails
 * when the two differ, and says to run this.
 *
 *     node scripts/gen-where-script.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'browser', 'nodegx-where.js'), 'utf8');
const out =
  '/**\n' +
  ' * GENERATED from browser/nodegx-where.js by scripts/gen-where-script.js. Do not edit: edit the script and run\n' +
  ' * `node scripts/gen-where-script.js`. tests/where-script.test.ts fails when they differ.\n' +
  ' *\n' +
  ' * The browser script as text, for the backend to serve at /analytics.js (MIT, like the script).\n' +
  ' */\n' +
  `export const WHERE_SCRIPT: string = ${JSON.stringify(source)};\n`;
fs.writeFileSync(path.join(root, 'src', 'whereScript.ts'), out);
console.log(`wrote src/whereScript.ts (${source.length} characters)`);
