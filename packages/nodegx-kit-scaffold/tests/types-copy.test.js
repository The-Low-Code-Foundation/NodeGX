/**
 * The types copy, and the staleness question the handover left open.
 *
 * 🔴 **This repository's most expensive recurring failure is a stale copy that
 * reads exactly like a correct answer.** A kit carries its own
 * `types/node-kit.d.ts` because CN-005 measured that a bare specifier cannot
 * resolve without `node_modules` — so the copy is unavoidable, and the only
 * question is whether its age is *answerable*.
 *
 * These tests pin the three things that make it answerable:
 *
 * 1. the repository holds no second copy of the content — the bytes come from
 *    the installed package at scaffold time;
 * 2. the written copy is stamped with the version it came from;
 * 3. `typesCopyStatus` answers "is this copy current?" for **any** kit's copy,
 *    including ones the scaffold did not write — which is what the cashflow
 *    kit's hand-made copy needs.
 */

/* eslint-env jest */

const fs = require('fs');
const path = require('path');

const { scaffoldKitFiles, readPublishedTypes, typesCopyStatus, KIT_TYPES_RELPATH } = require('../src/index');

const plan = scaffoldKitFiles({ name: 'Weather Kit' });
const copy = plan.files.find((f) => f.path === KIT_TYPES_RELPATH).contents;
const published = readPublishedTypes();

describe('the copy', () => {
  test('the body is byte-identical to the published types', () => {
    // Everything after the stamp. If this ever fails, the scaffold has started
    // rewriting the types, which is the drift the copy exists in spite of.
    expect(copy.endsWith(published.body)).toBe(true);
  });

  test('and the published types were actually read, not defaulted to empty', () => {
    // The two-sided half: `''.endsWith('')` is true, so the assertion above
    // passes vacuously against a missing file.
    expect(published.body.length).toBeGreaterThan(5000);
    expect(published.body).toContain('ReactNodeDefinition');
  });

  test('it is stamped with the version it came from', () => {
    expect(copy).toContain(`// Copied from @nodegx/node-kit-types@${published.version}`);
    expect(plan.kit.typesVersion).toBe(published.version);
  });

  test('the stamp says the thing an author would otherwise get wrong', () => {
    // That editing it changes nothing. Without this line the obvious reading of
    // a .d.ts sitting in your kit is that it is enforcing something.
    expect(copy).toContain('Editing this file changes nothing the runtime enforces');
  });

  test('there is no second copy of the types checked into this package', () => {
    // The whole containment argument rests on this. A committed duplicate would
    // be a copy nobody stamps and nothing compares.
    const files = fs.readdirSync(path.join(__dirname, '..', 'src'));
    expect(files.sort()).toEqual(['index.d.ts', 'index.js']);
    expect(fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8')).not.toContain('ReactNodeDefinition {');
  });
});

describe('typesCopyStatus', () => {
  test('a freshly scaffolded copy is current', () => {
    const status = typesCopyStatus(copy);
    expect({ current: status.current, stamped: status.stampedVersion }).toEqual({
      current: true,
      stamped: published.version
    });
  });

  test('a copy whose body was edited is not current, even with an intact stamp', () => {
    const tampered = copy.replace('ReactNodeDefinition', 'ReactNodeDefinitionX');
    // The mutation has to have happened, or this test grades nothing.
    expect(tampered).not.toBe(copy);

    const status = typesCopyStatus(tampered);
    expect(status.current).toBe(false);
    expect(status.stampedVersion).toBe(published.version);
  });

  test('a lying stamp does not change the verdict, and is still reported', () => {
    // ⚠️ Written the other way round first, and the code was right: `current`
    // answers "is this body the one we publish today", which a stamp cannot
    // affect. The stamp is evidence, not the verdict — so it is *reported*
    // beside a `current: true`, and a caller that cares about the disagreement
    // can see it. Deciding staleness from the stamp would be exactly the frozen
    // figure this whole mechanism exists to avoid.
    const status = typesCopyStatus(copy.replace(/@nodegx\/node-kit-types@[\d.]+/, '@nodegx/node-kit-types@0.0.1'));
    expect({ current: status.current, stamped: status.stampedVersion }).toEqual({ current: true, stamped: '0.0.1' });
  });

  test('an unstamped hand-made copy of the current types still reads as current', () => {
    // ⚠️ Deliberate, and worth stating: the question is "are these the types we
    // publish today", not "did the scaffold write this". The cashflow kit's
    // copy is hand-made and unstamped, and answering "not current" for a file
    // that is byte-for-byte correct would make the check useless there.
    const status = typesCopyStatus(published.body);
    expect({ current: status.current, stamped: status.stampedVersion }).toEqual({ current: true, stamped: null });
  });

  test('an unstamped copy of something else is not current, and says why', () => {
    const status = typesCopyStatus('export interface Nope {}\n');
    expect(status.current).toBe(false);
    expect(status.reason).toContain('no scaffold stamp');
  });

  test('empty input is not current', () => {
    expect(typesCopyStatus('').current).toBe(false);
    expect(typesCopyStatus(undefined).current).toBe(false);
  });
});

describe('the cashflow kit — the copy this phase already owes', () => {
  const cashflowCopy = path.join(
    process.env.HOME || '',
    'vscode_projects/NodeGX test projects/cashflow-command-centre/noodl_modules/cashflow-kit/types/node-kit.d.ts'
  );

  // ⚠️ Not a repository file — it lives in a test-projects checkout beside this
  // one, so it may legitimately be absent. Reported rather than asserted, and
  // NOT silently skipped: the console line is the point, because the alternative
  // is a hole nothing ever mentions again.
  test('its status is reported when it is present', () => {
    if (!fs.existsSync(cashflowCopy)) {
      // eslint-disable-next-line no-console
      console.warn(`[cn-006] cashflow kit types copy not present at ${cashflowCopy} — not graded here.`);
      return;
    }
    const status = typesCopyStatus(fs.readFileSync(cashflowCopy, 'utf8'));
    // eslint-disable-next-line no-console
    console.warn(`[cn-006] cashflow kit types copy: current=${status.current} ${status.reason || ''}`);
    expect(typeof status.current).toBe('boolean');
  });
});

describe('GAM-015 — the kits this repository ships carry the published types', () => {
  // 🔴 All seven checked-in copies were stale when GAM-015 read them (2026-09-17). Nothing failed,
  // because `typesCopyStatus` was only ever asked about a copy outside the repository. The copies
  // under `library/modules` are what an author opens, so a type documented after they were written
  // (a size prop arriving as "40px", for one) never reached them.
  //
  //
  // 🔴 P109-S6-TPL007 (2026-10-10): the list used to be built from one folder layout plus one named template, and it
  // missed four stale copies — `templates/rocket-school`'s two (left out by hand while a peer owned that tree),
  // `templates/digital-bricks-training`'s, and `library/modules/dbt-lesson`'s, which sits at `<kit>/types/` and not
  // `<kit>/project/noodl_modules/<kit>/types/`. Rocket School's byte gate (tpl007Template) found its two; nothing found
  // the DBT pair. Now every COMMITTED copy under `library/modules` and `templates` is graded, whatever its layout:
  // `git ls-files`, because a walk of the disk would grade a peer's untracked template too (one working tree, not the
  // repository — the `external` lesson in the HLS-006 gate).
  const repo = path.join(__dirname, '..', '..', '..');
  const copies = require('child_process')
    .execFileSync('git', ['ls-files', '--', `library/modules/*${KIT_TYPES_RELPATH}`, `templates/*${KIT_TYPES_RELPATH}`], { cwd: repo, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
    .map((rel) => rel.split('/').join(path.sep))
    .sort();

  test('there are copies to grade (known-firing: every committed copy, named)', () => {
    // P109 s2: named, not counted — the literal 5 was outgrown twice (garden-kit in P105, garden-3d-kit in P106) and
    // read red for two weeks while saying nothing about which kit it had not expected.
    expect(copies.map((rel) => rel.split(path.sep).join('/'))).toEqual([
      'library/modules/dbt-lesson/types/node-kit.d.ts',
      'library/modules/example-node-kit/project/noodl_modules/example-node-kit/types/node-kit.d.ts',
      'library/modules/game-kit/project/noodl_modules/game-kit/types/node-kit.d.ts',
      'library/modules/garden-3d-kit/project/noodl_modules/garden-3d-kit/types/node-kit.d.ts',
      'library/modules/garden-kit/project/noodl_modules/garden-kit/types/node-kit.d.ts',
      'library/modules/keyboard-shortcuts/project/noodl_modules/keyboard-shortcuts/types/node-kit.d.ts',
      'library/modules/nodegx-charts/project/noodl_modules/nodegx-charts/types/node-kit.d.ts',
      'templates/digital-bricks-training/noodl_modules/dbt-lesson/types/node-kit.d.ts',
      'templates/pixel-game/noodl_modules/keyboard-shortcuts/types/node-kit.d.ts',
      'templates/rocket-school/noodl_modules/game-kit/types/node-kit.d.ts',
      'templates/rocket-school/noodl_modules/keyboard-shortcuts/types/node-kit.d.ts',
      // afcd44cb3: Star Class carries the same two kits as Rocket School
      'templates/star-class/noodl_modules/game-kit/types/node-kit.d.ts',
      'templates/star-class/noodl_modules/keyboard-shortcuts/types/node-kit.d.ts'
    ]);
  });

  test.each(copies)('%s is current', (rel) => {
    const status = typesCopyStatus(fs.readFileSync(path.join(repo, rel), 'utf8'));
    expect({ rel, current: status.current, reason: status.reason }).toEqual({ rel, current: true, reason: undefined });
  });
});
