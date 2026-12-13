#!/usr/bin/env node
/**
 * Harvest: a NodeGX project (or some components of one) from another project, stripped and scanned, staged OUTSIDE
 * this repo until it is clean; then landed in `contrib/`.
 *
 *   # 1. stage: copy, strip what never travels, scan with a deny list built from the source, write a report
 *   node scripts/contrib/harvest.mjs --from <project folder> --slug <slug> --kind template|component
 *        [--component <path prefix>]... [--deny <file>]... [--deny-from <folder>]... [--out <folder>] [--fresh]
 *
 *   # 2. fix what the report names, in the staged copy: invent the data, cut the hosts, fill contrib.json and README.md;
 *   #    then run the same command again (without --fresh) to re-scan the edited copy
 *
 *   # 3. land: from a session in this repo, re-scan with the source's deny list and copy into contrib/<kind>s/<slug>/
 *   node scripts/contrib/harvest.mjs --from <project folder> --slug <slug> --land [--out <folder>]
 *
 * The staging folder defaults to `<tmp>/nodegx-contrib/<slug>/` (outside every repo): an agent in another project's
 * session may run steps 1 and 2 (it reads this repo and writes nowhere in it); step 3 writes here and belongs to a
 * session in this repo. Nothing is landed while the scan finds anything, or while the manifest or README is
 * unfinished. The deny list is held in memory and never written; the report masks every match.
 *
 * `--deny-from <folder>` reads more of the origin for deny terms, the way `--from` is read, and copies nothing from it:
 * the rest of a project whose NodeGX app is one folder of it (its notes, its other tools), where the real names are.
 *
 * `--component <prefix>` keeps only the components whose path in `components/` starts with the prefix (and the
 * registry rows for them); it does not follow what they use, and the project validator then names what is missing.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { NEVER_CARRIED, denyFromSource, mask, report, scan, walk } from './scrub.mjs';
import { checkEntry, readDeny } from './check.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Stripped at copy time, beyond what never travels: what a real project keeps about itself. Each is reported in the
 * staged README's "What was stripped" so the contributor decides what (invented) to put back.
 */
const STRIPPED_AT_COPY = [
  { test: (p) => /^seed(\/|$)/.test(p), why: 'seed/: the real records; write an invented seed instead' },
  { test: (p) => /(^|\/)fixtures?(\/|$)/.test(p), why: 'fixtures/: recorded data from the real app' },
  { test: (p) => /^(CLAUDE|AGENTS)\.md$/.test(p), why: "CLAUDE.md / AGENTS.md: the origin project's agent notes" },
  { test: (p) => /^docs(\/|$)/.test(p), why: "docs/: the origin project's brief, decisions and memory" },
  { test: (p) => /^\.claude(\/|$)/.test(p), why: ".claude/: the origin project's agent settings" },
  { test: (p) => /(^|\/)(screenshots?|shots)(\/|$)/.test(p), why: 'screenshots: pictures of real data' },
  { test: (p) => /^backend\/(data|backups?)(\/|$)/.test(p), why: "backend/data: a local backend's records" }
];

function parseArgs(argv) {
  const a = { components: [], deny: [], denyFrom: [] };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--from') a.from = path.resolve(argv[++i]);
    else if (k === '--slug') a.slug = argv[++i];
    else if (k === '--kind') a.kind = argv[++i];
    else if (k === '--component') a.components.push(argv[++i].replace(/^\/+/, ''));
    else if (k === '--deny') a.deny.push(path.resolve(argv[++i]));
    else if (k === '--deny-from') a.denyFrom.push(path.resolve(argv[++i]));
    else if (k === '--out') a.out = path.resolve(argv[++i]);
    else if (k === '--fresh') a.fresh = true;
    else if (k === '--land') a.land = true;
    else throw new Error(`unknown argument ${k}`);
  }
  if (!a.from || !a.slug) throw new Error('--from <project folder> and --slug <slug> are required');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.slug)) throw new Error('--slug: kebab-case');
  a.out ??= path.join(os.tmpdir(), 'nodegx-contrib', a.slug);
  return a;
}

/** The NodeGX project inside `from`: itself, or the one folder under it that holds `nodegx.project.json`. */
function projectRoot(from) {
  if (fs.existsSync(path.join(from, 'nodegx.project.json'))) return from;
  throw new Error(`${from} is not a NodeGX v2 project (no nodegx.project.json); point --from at the project folder`);
}

/**
 * The files git would commit in `src`: what the project itself already decided is shareable. Anything its
 * `.gitignore` names (local credentials, keys, data) is never copied, whatever this script's own lists say. `null`
 * when `src` is not in a git work tree, and then only the lists apply.
 */
function committable(src) {
  const run = spawnSync('git', ['-C', src, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.'], {
    encoding: 'utf8'
  });
  if (run.status !== 0) return null;
  return new Set(run.stdout.split('\0').filter(Boolean));
}

/** NodeGX's own starter assets: the editor adds them back to every project (`starterAssetList.ts`). */
function starterAssetDirs() {
  try {
    const list = fs.readFileSync(path.join(repo, 'packages/noodl-editor/src/editor/src/models/template/starterAssetList.ts'), 'utf8');
    return [...new Set([...list.matchAll(/to: [`'](noodl_modules\/[^/`']+)\//g)].map((m) => m[1]))];
  } catch {
    return [];
  }
}

function copyStripped(src, dest, components) {
  const stripped = new Map();
  const note = (why, rel) => stripped.set(why, [...(stripped.get(why) ?? []), rel]);
  const tracked = committable(src);
  const starters = starterAssetDirs();
  for (const { rel, link } of walk(src)) {
    if (tracked && !tracked.has(rel)) {
      note("gitignored in the origin project: never copied", rel);
      continue;
    }
    const starter = starters.find((d) => rel === d || rel.startsWith(`${d}/`));
    if (starter) {
      note("NodeGX's own starter assets: the editor adds them back", rel);
      continue;
    }
    if (link) {
      note('symlinks: not followed', rel);
      continue;
    }
    const rule = NEVER_CARRIED.find((r) => r.test(rel)) ?? STRIPPED_AT_COPY.find((r) => r.test(rel));
    if (rule) {
      note(rule.why, rel);
      continue;
    }
    if (components.length && rel.startsWith('components/') && rel !== 'components/_registry.json') {
      const inside = rel.slice('components/'.length);
      if (!components.some((c) => inside.startsWith(c))) {
        note(`components outside ${components.join(', ')}: not part of this component`, rel);
        continue;
      }
    }
    const to = path.join(dest, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(src, rel), to);
  }
  if (components.length) {
    const regPath = path.join(dest, 'components', '_registry.json');
    if (fs.existsSync(regPath)) {
      const reg = JSON.parse(fs.readFileSync(regPath, 'utf8'));
      const keep = (row, key) => components.some((c) => String(row?.path ?? key ?? '').replace(/^components\//, '').startsWith(c));
      const rows = reg.components ?? reg;
      const kept = Array.isArray(rows)
        ? rows.filter((r) => keep(r))
        : Object.fromEntries(Object.entries(rows).filter(([k, r]) => keep(r, k)));
      fs.writeFileSync(regPath, JSON.stringify(reg.components ? { ...reg, components: kept } : kept, null, 2));
    }
  }
  return stripped;
}

function draftManifest(a, stripped, denyCount) {
  const project = JSON.parse(fs.readFileSync(path.join(a.from, 'nodegx.project.json'), 'utf8'));
  return {
    slug: a.slug,
    kind: a.kind ?? 'template',
    title: '<fill in>',
    summary: '<fill in>: what it is for, in a sentence a stranger would follow.',
    category: 'dashboard',
    origin: { project: '<fill in>: the origin project, never a client or a person', path: '.' },
    licence: 'MIT',
    // Nothing has been run yet: the contributor says how far it was used, and on which version, once it has been.
    readiness: 'prototype',
    stripped: [...stripped.keys()],
    seed: { data: 'none', inventedNames: [] },
    testedOn: { nodegx: `<fill in>: the NodeGX version you ran it on (the origin says ${String(project.nodegxVersion ?? 'nothing')})`, date: new Date().toISOString().slice(0, 10) },
    allowedHosts: [],
    scrub: { by: 'scripts/contrib/harvest.mjs', denyTerms: denyCount, at: new Date().toISOString() }
  };
}

function draftReadme(a, stripped) {
  const lines = [
    `# <fill in: the title>`,
    '',
    '<fill in: what it does, who it is for, and how to start it. Name the collections and the pages.>',
    '',
    '## Use it',
    '',
    '<fill in: the steps from a fresh folder, with the invented seed.>',
    '',
    '## Provenance',
    '',
    `Origin: <fill in: the same words as contrib.json origin.project>, \`${path.basename(a.from)}\`, harvested ${new Date()
      .toISOString()
      .slice(0, 10)} with \`scripts/contrib/harvest.mjs\`. The origin project is the live version; this is a snapshot.`,
    '',
    '## What was stripped',
    ''
  ];
  for (const [why, list] of stripped) lines.push(`- ${why} (${list.length} file${list.length === 1 ? '' : 's'})`);
  lines.push('', '<fill in: what you replaced with invented data, and what you cut by hand after the report.>', '');
  return lines.join('\n');
}

/** Every deny term for this harvest: from the source project, from each `--deny-from` folder, from each `--deny` file. */
function denyList(a, src) {
  return [...new Set([...denyFromSource(src), ...a.denyFrom.flatMap(denyFromSource), ...a.deny.flatMap(readDeny)])];
}

function stage(a) {
  const src = projectRoot(a.from);
  const projectDir = path.join(a.out, 'project');
  const deny = denyList(a, src);
  let stripped = new Map();
  if (a.fresh || !fs.existsSync(projectDir)) {
    fs.rmSync(a.out, { recursive: true, force: true });
    fs.mkdirSync(projectDir, { recursive: true });
    stripped = copyStripped(src, projectDir, a.components);
    fs.writeFileSync(path.join(a.out, 'contrib.json'), JSON.stringify(draftManifest(a, stripped, deny.length), null, 2) + '\n');
    fs.writeFileSync(path.join(a.out, 'README.md'), draftReadme(a, stripped));
    console.log(`staged ${path.relative(process.cwd(), src) || src} → ${a.out}`);
    for (const [why, list] of stripped) console.log(`  stripped  ${list.length.toString().padStart(4)}  ${why}`);
  } else {
    console.log(`re-scanning the edited copy in ${a.out} (pass --fresh to copy again)`);
  }

  // The last scan's report is not part of the contribution: scanned, it would be found by the terms it lists.
  fs.rmSync(path.join(a.out, 'HARVEST-REPORT.md'), { force: true });
  const result = checkEntry(a.out, { deny, validate: false });
  const rep = [
    `# Harvest report: ${a.slug}`,
    '',
    `Source: \`${path.basename(src)}\`. Scanned ${new Date().toISOString()} with ${deny.length} deny terms built from the source`,
    '(its `.env` values, the emails, hosts and home folders in it, the names in its data). Matches are masked.',
    '',
    '## The manifest and README',
    '',
    ...(result.problems.length ? result.problems.map((p) => `- ${p}`) : ['- complete']),
    '',
    '## The scrub',
    '',
    '```',
    report(result.scrub, { limit: 50 }),
    '```',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(a.out, 'HARVEST-REPORT.md'), rep);
  console.log(`\n${report(result.scrub)}`);
  if (result.problems.length) console.log(`\nunfinished: ${result.problems.length} manifest/README item(s); see HARVEST-REPORT.md`);
  console.log(`\nreport: ${path.join(a.out, 'HARVEST-REPORT.md')}`);
  console.log(`deny terms from the source: ${deny.length} (held in memory; e.g. ${deny.slice(0, 3).map(mask).join(', ') || 'none'})`);
  return result;
}

function land(a) {
  const src = projectRoot(a.from);
  if (!fs.existsSync(path.join(a.out, 'contrib.json'))) throw new Error(`nothing staged at ${a.out}; run without --land first`);
  const deny = denyList(a, src);
  const result = checkEntry(a.out, { deny, validate: true });
  if (result.problems.length || result.scrub.length) {
    console.error(`not landed: the staged copy is not clean.\n${result.problems.map((p) => `- ${p}`).join('\n')}\n${report(result.scrub)}`);
    process.exit(1);
  }
  const m = JSON.parse(fs.readFileSync(path.join(a.out, 'contrib.json'), 'utf8'));
  const dest = path.join(repo, 'contrib', `${m.kind}s`, m.slug);
  if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true });
  fs.mkdirSync(dest, { recursive: true });
  // The manifest records the scan that admitted it, not the first one of the staging (W3RW-SCRUBSTAMPSTALE).
  m.scrub = { by: 'scripts/contrib/harvest.mjs', denyTerms: deny.length, at: new Date().toISOString() };
  fs.writeFileSync(path.join(dest, 'contrib.json'), JSON.stringify(m, null, 2) + '\n');
  fs.copyFileSync(path.join(a.out, 'README.md'), path.join(dest, 'README.md'));
  fs.cpSync(path.join(a.out, 'project'), path.join(dest, 'project'), { recursive: true });
  console.log(`landed → ${path.relative(repo, dest)}. Commit it, then \`npm run contrib:check\`; to reach every user, \`npm run contrib:promote -- ${m.slug}\`.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  let a;
  try {
    a = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`harvest: ${e.message}\n\nusage: node scripts/contrib/harvest.mjs --from <project> --slug <slug> [--kind template|component] [--component <prefix>] [--deny <file>] [--deny-from <folder>] [--out <folder>] [--fresh] [--land]`);
    process.exit(2);
  }
  if (a.out.startsWith(repo + path.sep)) {
    console.error(`harvest: --out ${a.out} is inside this repo; a harvest is staged outside it until it is clean.`);
    process.exit(2);
  }
  if (a.land) land(a);
  else {
    const r = stage(a);
    process.exit(r.problems.length || r.scrub.length ? 1 : 0);
  }
}
