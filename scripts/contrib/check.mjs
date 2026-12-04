#!/usr/bin/env node
/**
 * The contribution gate: every entry in `contrib/` carries the method, not the content, and says where it came from.
 *
 *   node scripts/contrib/check.mjs                      # every entry in contrib/templates and contrib/components
 *   node scripts/contrib/check.mjs --entry <dir> ...    # one entry folder anywhere (a harvest's staging folder)
 *   node scripts/contrib/check.mjs --deny <file> ...    # also refuse these terms (one per line; never committed)
 *   node scripts/contrib/check.mjs --no-validate        # skip the project validator (the scrub and manifest only)
 *   node scripts/contrib/check.mjs --self-test          # prove each rule fires, on entries it builds in a temp folder
 *
 * An entry is `contrib/<kind>s/<slug>/` holding `contrib.json` (the manifest, `contrib/CONTRIBUTING.md` §3), a
 * `README.md` with a Provenance section, and `project/`, a NodeGX v2 project folder. For each it checks:
 *   1. the manifest: every field, its vocabulary, the slug equal to the folder, readiness, licence, `stripped` named;
 *   2. the README: present, a `## Provenance` section naming the manifest's origin, a `## What was stripped` section;
 *   3. the scrub (`scrub.mjs`): no path that never travels, no secret, email, IP, server host, home path, deny term,
 *      or person-shaped name in data the manifest does not declare invented;
 *   4. the project: `npm run validate:project -- <project> --quiet` (SUB-006's semantic validator), exit 0.
 *
 * Exit 0 when every entry passes (none is a pass: the pipeline is wired before the first harvest lands), 1 otherwise.
 * Wired into `.github/workflows/pr.yml`, job Lint, beside `canon:check`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { NEVER_CARRIED, report, scan } from './scrub.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const KINDS = ['template', 'component'];
/** The template shelf's categories (`ProjectTemplate.ts`, nodegx-community migration 0028), so a template promotes as is. */
export const CATEGORIES = ['starter', 'data-app', 'dashboard', 'site', 'form', 'integration', 'game'];
/** `_library`'s maturity words: how far the thing has been used, not how good it is. */
export const READINESS = ['prototype', 'used-once', 'production'];
/** Licences a contribution may carry so that NodeGX can redistribute it; the contributor attests. */
/** Richard's ruling, 2026-12-04 (lic-contrib): a contribution is MIT or CC0, nothing else, so anyone can build on it. */
export const LICENCES = ['MIT', 'CC0-1.0'];
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SEMVER = /^\d+\.\d+\.\d+([-+].+)?$/;

/** Every problem with a manifest, as sentences; `[]` when it is whole. */
export function manifestProblems(m, folderSlug) {
  const p = [];
  const str = (v, min, max) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max;
  if (!m || typeof m !== 'object') return ['contrib.json is not a JSON object'];
  if (!str(m.slug, 3, 80) || !SLUG.test(m.slug)) p.push('slug: kebab-case, 3–80 characters');
  else if (folderSlug && m.slug !== folderSlug) p.push(`slug "${m.slug}" is not the folder's name "${folderSlug}"`);
  if (!KINDS.includes(m.kind)) p.push(`kind: one of ${KINDS.join(', ')}`);
  if (!str(m.title, 2, 120)) p.push('title: 2–120 characters');
  if (!str(m.summary, 10, 400)) p.push('summary: 10–400 characters');
  if (!CATEGORIES.includes(m.category)) p.push(`category: one of ${CATEGORIES.join(', ')}`);
  if (!m.origin || !str(m.origin.project, 2, 80) || !str(m.origin.path ?? '.', 1, 200))
    p.push('origin: { project, path } — the project it was harvested from, and the folder inside it');
  if (!LICENCES.includes(m.licence)) p.push(`licence: one of ${LICENCES.join(', ')}`);
  if (!READINESS.includes(m.readiness)) p.push(`readiness: one of ${READINESS.join(', ')}`);
  if (!Array.isArray(m.stripped) || m.stripped.length === 0 || !m.stripped.every((s) => str(s, 3, 300)))
    p.push('stripped: what was removed or replaced, one sentence each (at least one)');
  if (!m.seed || !['invented', 'none'].includes(m.seed.data))
    p.push('seed.data: "invented" (every record made up for this entry) or "none"');
  else if (!Array.isArray(m.seed.inventedNames ?? []) || !(m.seed.inventedNames ?? []).every((n) => str(n, 2, 80)))
    p.push('seed.inventedNames: the made-up people in the seed data, as written there');
  if (!m.testedOn || !SEMVER.test(m.testedOn.nodegx ?? '') || !DATE.test(m.testedOn.date ?? ''))
    p.push('testedOn: { nodegx: "<version>", date: "YYYY-MM-DD" } — the NodeGX version it was last opened and run on');
  for (const h of m.allowedHosts ?? []) {
    if (!h || !str(h.host, 3, 200) || !str(h.why, 5, 300)) p.push('allowedHosts: each { host, why }');
  }
  if (m.scrub !== undefined && (typeof m.scrub !== 'object' || !Number.isInteger(m.scrub.denyTerms)))
    p.push('scrub: written by the harvest ({ by, denyTerms, at }); leave it as written');
  const placeholder = JSON.stringify(m).match(/\bTODO\b|<fill in>/);
  if (placeholder) p.push(`a field still says "${placeholder[0]}"`);
  return p;
}

/** Every problem with a README, given its manifest. */
export function readmeProblems(text, m) {
  const p = [];
  if (!text || text.trim().length < 40) return ['README.md is missing or empty'];
  const at = text.search(/^## Provenance\s*$/m);
  const prov = at < 0 ? undefined : text.slice(at + '## Provenance'.length).split(/\n## /)[0];
  if (prov === undefined) p.push('README.md has no "## Provenance" section');
  else if (m?.origin?.project && !prov.includes(m.origin.project))
    p.push(`README.md's Provenance does not name the origin project "${m.origin.project}"`);
  if (!/^## What was stripped\s*$/m.test(text)) p.push('README.md has no "## What was stripped" section');
  if (/\bTODO\b|<fill in>/.test(text)) p.push('README.md still has a TODO or <fill in>');
  return p;
}

/** Read a deny file: one term per line, `#` comments. */
export function readDeny(file) {
  return fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.replace(/#.*/, '').trim())
    .filter(Boolean);
}

/** Check one entry folder. Returns `{ entry, problems: string[], scrub: findings[] }`. */
export function checkEntry(dir, { deny = [], validate = true } = {}) {
  const problems = [];
  const name = path.basename(dir);
  let m;
  try {
    m = JSON.parse(fs.readFileSync(path.join(dir, 'contrib.json'), 'utf8'));
  } catch (e) {
    problems.push(`contrib.json: ${e.code === 'ENOENT' ? 'missing' : `not JSON (${e.message})`}`);
  }
  if (m) problems.push(...manifestProblems(m, name).map((s) => `contrib.json: ${s}`));
  const readme = fs.existsSync(path.join(dir, 'README.md')) ? fs.readFileSync(path.join(dir, 'README.md'), 'utf8') : '';
  problems.push(...readmeProblems(readme, m));

  const project = path.join(dir, 'project');
  const hasProject = fs.existsSync(path.join(project, 'nodegx.project.json'));
  if (!hasProject) problems.push('project/ is not a NodeGX v2 project (no project/nodegx.project.json)');

  const result = scan(dir, {
    deny,
    inventedNames: m?.seed?.inventedNames ?? [],
    allowedHosts: (m?.allowedHosts ?? []).map((h) => String(h.host).toLowerCase())
  });
  // The manifest names its own origin project and inventedNames; they are not leaks of themselves.
  const scrub = result.findings.filter((f) => !(f.file === 'contrib.json' && f.rule.startsWith('a person-shaped')));

  if (validate && hasProject && problems.length === 0 && scrub.length === 0) {
    const run = spawnSync('npm', ['run', '-s', 'validate:project', '--', project, '--quiet'], {
      cwd: repo,
      encoding: 'utf8'
    });
    if (run.status !== 0)
      problems.push(`validate:project exited ${run.status}:\n${`${run.stdout}${run.stderr}`.trim().split('\n').slice(0, 15).join('\n')}`);
  }
  return { entry: dir, problems, scrub };
}

/** Every entry folder under `contrib/`. */
export function entries(root = path.join(repo, 'contrib')) {
  const out = [];
  for (const kind of KINDS) {
    const d = path.join(root, `${kind}s`);
    if (!fs.existsSync(d)) continue;
    for (const e of fs.readdirSync(d).sort()) {
      if (e.startsWith('.') || !fs.statSync(path.join(d, e)).isDirectory()) continue;
      out.push(path.join(d, e));
    }
  }
  return out;
}

function print({ entry, problems, scrub }) {
  const rel = path.relative(process.cwd(), entry) || entry;
  if (!problems.length && !scrub.length) {
    console.log(`  ok  ${rel}`);
    return true;
  }
  console.error(`FAIL  ${rel}`);
  for (const p of problems) console.error(`      ${p.replace(/\n/g, '\n      ')}`);
  if (scrub.length) console.error(`      ${report(scrub).replace(/\n/g, '\n      ')}`);
  return false;
}

// ── self-test: build entries in a temp folder and prove each rule fires ─────────────────────────────────────────────

function writeEntry(root, slug, { manifest = {}, readme, files = {} } = {}) {
  const dir = path.join(root, 'templates', slug);
  fs.mkdirSync(path.join(dir, 'project', 'components'), { recursive: true });
  const m = {
    slug,
    kind: 'template',
    title: 'A clean example',
    summary: 'A made-up entry the gate must pass.',
    category: 'dashboard',
    origin: { project: 'self-test-origin', path: 'app/' },
    licence: 'MIT',
    readiness: 'used-once',
    stripped: ['The real records, replaced by three invented ones.'],
    seed: { data: 'invented', inventedNames: ['Ada Example'] },
    testedOn: { nodegx: '0.4.7', date: '2026-12-03' },
    ...manifest
  };
  fs.writeFileSync(path.join(dir, 'contrib.json'), JSON.stringify(m, null, 2));
  fs.writeFileSync(
    path.join(dir, 'README.md'),
    readme ??
      `# ${m.title}\n\nAn example entry for the gate's own test.\n\n## Provenance\n\nOrigin: ${m.origin.project}, \`${m.origin.path}\`.\n\n## What was stripped\n\n- The real records.\n`
  );
  fs.writeFileSync(path.join(dir, 'project', 'nodegx.project.json'), JSON.stringify({ name: slug, version: '2' }));
  fs.writeFileSync(
    path.join(dir, 'project', 'components', 'seed.json'),
    JSON.stringify([{ name: 'Ada Example', email: 'ada@example.com', url: 'https://app.example.com' }])
  );
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

function selfTest() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-contrib-self-test-'));
  const failures = [];
  const expect = (label, ok) => (ok ? console.log(`  ok  ${label}`) : failures.push(label));
  // Secret-shaped values are assembled here, at run time, so this file never holds one a scanner would flag.
  const fake = (prefix, n, ch = 'X') => prefix + ch.repeat(n);
  try {
    const clean = checkEntry(writeEntry(tmp, 'clean-entry'), { validate: false });
    expect('a clean entry passes', clean.problems.length === 0 && clean.scrub.length === 0);

    const rules = (dir, opts) => {
      const r = checkEntry(dir, { validate: false, ...opts });
      return new Set([...r.problems, ...r.scrub.map((f) => f.rule)]);
    };
    const leaky = rules(
      writeEntry(tmp, 'leaky-entry', {
        files: {
          'project/.env': 'API_KEY=whatever\n',
          'project/backend/secrets.json': '{}',
          'project/data.sqlite': 'x',
          'project/functions/send.js': [
            `const key = "${fake('sk-', 24)}";`,
            `const aws = "${fake('AKIA', 16)}";`,
            `const bot = "${fake('123456789:', 35, 'A')}";`,
            `const password = "${fake('hunter', 10, '2')}";`,
            '// mail jo.bloggs@real-company.co.uk at https://box.real-company.co.uk or 81.2.69.160',
            '// copied from /Users/somebody/projects/thing',
            '// for Dorothea Client, the real one'
          ].join('\n'),
          'project/components/people.json': JSON.stringify([{ learner: 'Real Person' }])
        }
      }),
      { deny: ['Dorothea Client'] }
    );
    for (const want of [
      'never carried',
      'secret: model provider key',
      'secret: AWS access key',
      'secret: Telegram bot token',
      'secret: a secret assigned a value',
      'email address',
      'host',
      'IP address',
      'home folder path',
      'deny term',
      'a person-shaped name not declared invented'
    ])
      expect(`the scrub finds: ${want}`, leaky.has(want));

    const bad = rules(
      writeEntry(tmp, 'bad-manifest', {
        manifest: { slug: 'Not A Slug', licence: 'proprietary', readiness: 'great', stripped: [], seed: { data: 'real' } },
        readme: '# Bad\n\nA README with no provenance at all, and nothing about what was stripped.\n'
      })
    );
    const has = (frag) => [...bad].some((s) => s.includes(frag));
    for (const frag of ['slug:', 'licence:', 'readiness:', 'stripped:', 'seed.data:', '"## Provenance"', '"## What was stripped"'])
      expect(`the gate refuses a manifest/README missing ${frag}`, has(frag));

    const gpl = rules(writeEntry(tmp, 'gpl-entry', { manifest: { licence: 'GPL-3.0-only' } }));
    expect('the gate refuses a licence other than MIT or CC0-1.0 (GPL-3.0-only)', [...gpl].some((r) => r.includes('licence:')));

    const host = rules(
      writeEntry(tmp, 'allowed-host', {
        manifest: { allowedHosts: [{ host: 'api.openai.com', why: 'the public API the function calls' }] },
        files: { 'project/functions/ask.js': 'fetch("https://api.openai.com/v1/responses")' }
      })
    );
    expect('a host the manifest allows, with its reason, passes', !host.has('host'));

    // The editor's NEVER_SHARED list must not gain a path this gate would carry.
    const share = fs.readFileSync(
      path.join(repo, 'packages/noodl-editor/src/editor/src/models/template/shareAsTemplate.ts'),
      'utf8'
    );
    const block = /export const NEVER_SHARED[\s\S]*?\n\];/.exec(share)?.[0] ?? '';
    const shared = [...block.matchAll(/path: '([^']+)'/g)].map((x) => x[1]);
    expect(
      `NEVER_SHARED (${shared.join(', ')}) is all refused here too`,
      shared.length >= 6 && shared.every((p) => NEVER_CARRIED.some((r) => r.test(p) || r.test(`${p}/x`)))
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  if (failures.length) {
    for (const f of failures) console.error(`FAIL  ${f}`);
    console.error(`\ncontrib:check --self-test: ${failures.length} rule(s) did not fire.`);
    process.exit(1);
  }
  console.log('\ncontrib:check --self-test: every rule fires, and a clean entry passes.');
}

// ── main ─────────────────────────────────────────────────────────────────────────────────────────────────────────

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) selfTest();
  else {
    const deny = [];
    const dirs = [];
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--deny') deny.push(...readDeny(args[++i]));
      else if (args[i] === '--entry') dirs.push(path.resolve(args[++i]));
    }
    const list = dirs.length ? dirs : entries();
    const validate = !args.includes('--no-validate');
    if (!list.length) {
      console.log('contrib:check: no entries in contrib/ yet; the gate is wired and waits for the first.');
      process.exit(0);
    }
    const ok = list.map((d) => print(checkEntry(d, { deny, validate }))).every(Boolean);
    console.log(ok ? `\ncontrib:check: ${list.length} entr${list.length === 1 ? 'y' : 'ies'}, every one clean.` : '');
    if (!ok) {
      console.error('contrib:check: an entry carries content, or does not say where it came from. contrib/CONTRIBUTING.md says how to fix each.');
      process.exit(1);
    }
  }
}
