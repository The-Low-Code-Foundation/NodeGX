#!/usr/bin/env node
/**
 * P112 OWN-011 — can npm install this package outside the checkout? (P112-S9-NPXDEPS)
 *
 *   node scripts/own/publishable.js                     the kit's packages
 *   node scripts/own/publishable.js packages/noodl-mcp  one or more package folders
 *
 * Inside the checkout every workspace package is linked, so a `dependencies` entry naming a PRIVATE workspace package
 * works there and nowhere else: npm asks the registry for it and gets a 404 (`@nodegx/mcp` named three, all inlined in its
 * bundle and never loaded). A package that bundles a workspace package lists it under `devDependencies`.
 *
 * And what a FIRST publish meets (P112-S10-UNLICENSED): a scoped name publishes as restricted unless
 * `publishConfig.access` is "public"; a package with no `license` field tells nobody what they may do with it; and a
 * GPL package must carry the licence's text (GPL-3.0 §4), so its folder holds a LICENSE file npm packs. Exit 1 on a
 * problem. Plain Node, no dependencies.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
/**
 * The packages R2 publishes at 0.x: OWN-011's one install, then what a home-made editor builds on (ruled 2026-10-11).
 * `@nodegx/project-contract` is published from the folder its `build:publish` writes; its own manifest stays private.
 */
const KIT = [
  'packages/noodl-mcp',
  'packages/noodl-preview',
  'packages/create-nodegx',
  'packages/nodegx-node-spec',
  'packages/nodegx-canvas-look',
  'packages/nodegx-project-contract/dist/publish',
  // The Beta cut (2026-11-07): the off-ramp and the Cloudflare deploy are published too (BETA-CUT-EXPORTLICENCE).
  'packages/nodegx-export',
  'packages/nodegx-backend-npm'
];

/**
 * A workspace package published from the folder its build writes (a KIT entry ending in `dist/publish`) is on npm though
 * its own manifest is private, so depending on it is fine (P124-S3-PUBLISHABLECONTRACT).
 */
const PUBLISHED_FROM_BUILD = new Set(KIT.filter((d) => d.endsWith('/dist/publish')).map((d) => d.slice(0, -'/dist/publish'.length)));

const workspace = new Map();
for (const dir of fs.readdirSync(path.join(ROOT, 'packages'))) {
  const file = path.join(ROOT, 'packages', dir, 'package.json');
  if (!fs.existsSync(file)) continue;
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (pkg.name) workspace.set(pkg.name, { dir: `packages/${dir}`, private: !!pkg.private });
}

const problems = [];
const dirs = process.argv.slice(2).length ? process.argv.slice(2) : KIT;
for (const dir of dirs) {
  if (!fs.existsSync(path.join(ROOT, dir, 'package.json'))) {
    problems.push(`${dir} has no package.json${dir.includes('dist/publish') ? ': run its build:publish first' : ''}`);
    continue;
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, dir, 'package.json'), 'utf8'));
  if (pkg.private) problems.push(`${pkg.name} (${dir}) is private: npm will not publish it`);
  if (pkg.name.startsWith('@') && (pkg.publishConfig || {}).access !== 'public') {
    problems.push(`${pkg.name} is scoped and has no publishConfig.access "public": npm would publish it as restricted`);
  }
  if (!pkg.license) problems.push(`${pkg.name} has no license field`);
  else if (/GPL/.test(pkg.license) && !fs.readdirSync(path.join(ROOT, dir)).some((f) => /^LICEN[CS]E/i.test(f))) {
    problems.push(`${pkg.name} is ${pkg.license} and its folder has no LICENSE file: the licence text must ship with it`);
  }
  // NPMAUDIT-LICENCE (ruled 2026-10-23): every package states the split where it ships — the tools are GPL-3.0, the
  // runtime an app runs on is MIT, the app is its builder's. The README's Licence section names the runtime's MIT.
  const readmeFile = path.join(ROOT, dir, 'README.md');
  const readme = fs.existsSync(readmeFile) ? fs.readFileSync(readmeFile, 'utf8') : '';
  const licence = /^##+\s*Licen[cs]e\b[^\n]*\n([\s\S]*?)(?=^##?\s|(?![\s\S]))/im.exec(readme);
  if (!readme) problems.push(`${pkg.name} has no README.md`);
  else if (!licence) problems.push(`${pkg.name}'s README has no Licence section`);
  else if (!/runtime/i.test(licence[1]) || !/\bMIT\b/.test(licence[1])) {
    problems.push(`${pkg.name}'s README Licence section doesn't say an app's runtime is MIT (NPMAUDIT-LICENCE)`);
  }
  // N3-PACKDESCRIPTION: the description is the first thing npm shows a stranger; an internal task id there
  // ("Phase 112 (OWN-005)") means nothing to them. And npm always packs a LICENSE beside package.json, so every kit
  // package keeps one there: the licence field alone is a word, not the text.
  const taskId = /\b(?:[A-Z]{2,5}-\d{3}|[Pp]hase \d{2,3})\b|§\s?\d/.exec(pkg.description || '');
  if (taskId) problems.push(`${pkg.name}'s description cites "${taskId[0]}", an internal task id (N3-PACKDESCRIPTION)`);
  if (!fs.readdirSync(path.join(ROOT, dir)).some((f) => /^LICEN[CS]E(\.|$)/i.test(f))) {
    problems.push(`${pkg.name} has no LICENSE file beside its package.json (N3-PACKDESCRIPTION)`);
  }
  // NPMAUDIT-COUNTS: a count of node types, specs or tools written into a README goes stale with the next node or tool
  // (the audit found five different node counts across the kit). Say where the number comes from instead, or date
  // it as a measurement ("Measured 2026-10-03, 86 specs").
  for (const line of [...readme.split('\n'), pkg.description || '']) {
    const count = /\b\d{2,3}\s+(?:node types|nodes|node specs|specs|tools|so far)\b/.exec(line);
    if (count && !/\bmeasured\b/i.test(line)) problems.push(`${pkg.name}'s README or description states "${count[0]}", a count that drifts: derive it or date it (NPMAUDIT-COUNTS)`);
  }
  for (const dep of Object.keys(pkg.dependencies || {})) {
    const w = workspace.get(dep);
    if (w && w.private && !PUBLISHED_FROM_BUILD.has(w.dir)) {
      problems.push(`${pkg.name} depends on ${dep} (${w.dir}), a private workspace package npm cannot fetch — bundle it and list it under devDependencies`);
    }
  }
}
for (const p of problems) console.log(p);
console.log(`${dirs.length} package(s), ${problems.length} problem(s)`);
if (problems.length) process.exit(1);
