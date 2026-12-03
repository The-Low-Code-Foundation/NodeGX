#!/usr/bin/env node
/**
 * Promote a contribution to the routes that already reach every NodeGX user. Nothing new is invented here:
 *
 *  - a **component** becomes a library prefab: `library/prefabs/<slug>/` with `library.json` (`library/README.md`),
 *    its `project/` and its README. From there the existing pipeline carries it: `npm run library:check`,
 *    `library:build`, `library:verify-dist`, then the manual `publish-library.yml`, and the editor's Library panel
 *    lists it;
 *  - a **template** goes to the template shelf on nodegx-community, which the editor's New Project picker reads
 *    (`community://<slug>`, `PlatformTemplateProvider.ts`) with no editor release. That shelf lives in another repo,
 *    so this prints the command to run there (it writes a draft; `--publish` there is the human's act).
 *
 *   node scripts/contrib/promote.mjs <slug> [--force]
 *
 * Refuses an entry that does not pass `contrib:check`, and one whose readiness is `prototype` (a part used nowhere yet
 * does not go to every user) unless `--force`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkEntry, entries } from './check.mjs';
import { report } from './scrub.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [slug, ...rest] = process.argv.slice(2);
const force = rest.includes('--force');

if (!slug) {
  console.error('usage: node scripts/contrib/promote.mjs <slug> [--force]');
  process.exit(2);
}
const dir = entries().find((d) => path.basename(d) === slug);
if (!dir) {
  console.error(`promote: no contrib/templates/${slug} or contrib/components/${slug}`);
  process.exit(2);
}
const result = checkEntry(dir, { validate: true });
if (result.problems.length || result.scrub.length) {
  console.error(`promote: ${slug} does not pass contrib:check.\n${result.problems.join('\n')}\n${report(result.scrub)}`);
  process.exit(1);
}
const m = JSON.parse(fs.readFileSync(path.join(dir, 'contrib.json'), 'utf8'));
if (m.readiness === 'prototype' && !force) {
  console.error(`promote: ${slug} is a prototype; promote what has been used at least once (or pass --force).`);
  process.exit(1);
}

if (m.kind === 'component') {
  const dest = path.join(repo, 'library', 'prefabs', slug);
  if (fs.existsSync(dest) && !force) {
    console.error(`promote: library/prefabs/${slug} exists; bump its version by hand, or pass --force to replace it.`);
    process.exit(1);
  }
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(path.join(dir, 'project'), path.join(dest, 'project'), { recursive: true });
  fs.copyFileSync(path.join(dir, 'README.md'), path.join(dest, 'README.md'));
  const library = {
    label: m.title,
    description: m.summary,
    type: 'prefab',
    tags: [m.category, 'contributed'],
    version: '0.1.0',
    ...(/^\d+\.\d+\.\d+$/.test(m.testedOn.nodegx) ? { minEditorVersion: m.testedOn.nodegx } : {}),
    provenance: { sourceUrl: `contrib/components/${slug} (origin: ${m.origin.project})`, importedAt: new Date().toISOString().slice(0, 10) }
  };
  fs.writeFileSync(path.join(dest, 'library.json'), JSON.stringify(library, null, 2) + '\n');
  console.log(`promoted → library/prefabs/${slug}. Next: npm run library:check && npm run library:build && npm run library:verify-dist; commit; then run the publish-library workflow.`);
} else {
  const project = path.join(dir, 'project');
  console.log(
    [
      `${slug} is a template. The template shelf is nodegx-community's; from a session in that repo, write the draft:`,
      '',
      `  DATABASE_URL=… npx tsx scripts/publish-project-template.ts ${slug} ${project} ${m.category} ${JSON.stringify(m.summary)} --title ${JSON.stringify(m.title)}`,
      '',
      'It lands as a draft. Publishing it (--publish) puts it in every editor\'s New Project picker, and is Richard\'s call.'
    ].join('\n')
  );
}
