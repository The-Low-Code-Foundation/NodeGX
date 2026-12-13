#!/usr/bin/env node
/**
 * OVN1211-BACKENDKITUNBUMPED / OVN1211-CLIENTUNPUBLISHED (n1-kit-stranger, 2026-12-11) — a pre-cut gate: every npm
 * package the kit's notes and skills tell an agent to install or run must resolve on the registry.
 *
 * The plain-code skill says "one package, `@nodegx/client`" and npm answered 404; the backend kit's new export shipped
 * under a version npm already had without it. Both were found by a stranger, after the cut. This asks npm before it.
 *
 *   node scripts/named-packages.js          lists the names and asks `npm view <name> version` for each; exit 1 on a miss
 *   node scripts/named-packages.js --list   only lists them (no network)
 *
 * It reads `bin/create-nodegx.js` (the folder note) and every file under `profiles/core/skills`. It does not publish,
 * install or change anything.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const NAME = /(?<![\w/.-])(@nodegx\/[a-z0-9][a-z0-9-]*|create-nodegx(?:-[a-z0-9]+)?)(?![\w/-])/g;

function filesToRead(root = ROOT) {
  const out = [path.join(root, 'bin', 'create-nodegx.js')];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.(md|txt|json)$/.test(e.name)) out.push(full);
    }
  };
  walk(path.join(root, 'profiles', 'core', 'skills'));
  return out;
}

/** The package names the kit's own text names, each with the files that name it. */
function namedPackages(root = ROOT) {
  const names = new Map();
  for (const file of filesToRead(root)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(NAME)) {
      const rel = path.relative(root, file);
      if (!names.has(m[1])) names.set(m[1], new Set());
      names.get(m[1]).add(rel);
    }
  }
  return names;
}

module.exports = { namedPackages };

if (require.main === module) {
  const names = namedPackages();
  const listOnly = process.argv.includes('--list');
  let missing = 0;
  for (const [name, files] of [...names].sort(([a], [b]) => a.localeCompare(b))) {
    if (listOnly) {
      process.stdout.write(`${name}\t${[...files].join(', ')}\n`);
      continue;
    }
    const view = spawnSync('npm', ['view', name, 'version'], { encoding: 'utf8' });
    const version = view.status === 0 ? view.stdout.trim() : '';
    if (!version) missing++;
    process.stdout.write(`${version ? '✓' : '✗'} ${name}${version ? ` ${version}` : ' — not on npm'}   (${[...files].join(', ')})\n`);
  }
  if (missing) {
    process.stdout.write(`\n${missing} package(s) the kit names do not resolve: publish them, or stop naming them, before the cut.\n`);
    process.exitCode = 1;
  }
}
