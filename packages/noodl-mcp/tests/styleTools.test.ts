/**
 * AIX-006 — style vocabulary MCP tools, end-to-end over a real client/server pair.
 *
 * get_style_vocabulary enumerates tokens/variants/presets; set_project_tokens
 * and set_style_preset persist overrides into nodegx.project.json → metadata,
 * which is exactly where the editor's importer reads them back.
 */

import * as fs from 'fs';
import * as path from 'path';

import type { StyleVocabulary } from '../src/editor-deps';
import { call, connect, copyFixture, readJson, reveal, TestSession } from './helpers';

/** Where the starter imagery lives in the app tree, and where a real project gets it from. */
const STARTER_IMAGERY = path.join(
  __dirname,
  '../../noodl-editor/src/assets/starter-project/noodl_modules/starter-imagery'
);

/**
 * Put the starter imagery into a fixture copy, the way `installStarterAssets` puts it into every
 * project the editor creates.
 *
 * 🔴 **This exists because the budget spec was measuring a project nobody has.** `copyFixture()` is
 * bare JSON — no Inter, no Lucide, no pictures — so `get_style_vocabulary`'s icon block rendered its
 * "none installed" sentence and its imagery block would have too. Both are the CHEAP arm. Measured
 * either way: the imagery block costs **+225 prompt / +515 full** installed, against **+45 / +31**
 * empty, so the gate was reading about an eighth of the real number and calling it the cost. It is
 * V19's shape exactly, one instrument along — the Judge photographing a project state that has never
 * existed — and it is why the ceilings below moved even though nothing about the *product* got more
 * expensive between two readings.
 */
function installStarterImagery(projectDir: string): void {
  const dest = path.join(projectDir, 'noodl_modules', 'starter-imagery');
  fs.mkdirSync(dest, { recursive: true });
  for (const file of fs.readdirSync(STARTER_IMAGERY)) {
    fs.copyFileSync(path.join(STARTER_IMAGERY, file), path.join(dest, file));
  }
}

interface ProjectFile {
  metadata?: { designTokens?: { version: number; customTokens: Array<{ name: string; value: string }> } };
}

describe('AIX-006 style MCP tools', () => {
  let session: TestSession;
  let projectDir: string;

  beforeEach(async () => {
    projectDir = copyFixture();
    session = await connect(projectDir, true);
    await reveal(session, 'theme'); // AWP-006 — the style writes are deferred; the read is not
  });

  afterEach(async () => {
    await session.close();
  });

  it('P112-OWN019-LAPTOPGAPS (R39): the vocabulary says what the look leaves to layout, in both forms', async () => {
    const full = await call<StyleVocabulary & { layout?: string }>(session, 'get_style_vocabulary', {});
    expect(full.data.layout).toMatch(/three widths — phone 390, tablet 768, laptop 1280/);
    expect(full.data.layout).toMatch(/a label or number beside text is a row Group/);
    expect(full.data.layout).toMatch(/One section, one alignment/);
    // P112-OWN019-LETTEREDGE (s7): TL2's chip letters, centred by their Group and set left by their stretched Text.
    expect(full.data.layout).toMatch(/set textAlignX: center on the Text itself/);
    const prompt = await call<{ vocabulary: string }>(session, 'get_style_vocabulary', { detail: 'prompt' });
    expect(prompt.data.vocabulary).toMatch(/LAYOUT: check 390\/768\/1280; a label beside text is a row Group/);
  });

  it('get_style_vocabulary enumerates tokens, elements and presets', async () => {
    const { isError, data } = await call<StyleVocabulary>(session, 'get_style_vocabulary', {});
    expect(isError).toBe(false);
    const tokenNames = data.categories.flatMap((c) => c.tokens.map((t) => t.name));
    expect(tokenNames).toContain('--primary');
    expect(tokenNames).toContain('--space-4');
    const button = data.elements.find((e) => e.nodeType === 'net.noodl.controls.button');
    expect(button).toBeDefined();
    // P94 STY-002 AC6: the shipped library is Looks now — named as a person reads them, and each
    // one self-contained (the config `defaults` are in it, not only the variant's own properties).
    expect(button!.looks.map((l) => l.id)).toContain('primary');
    const primary = button!.looks.find((l) => l.id === 'primary')!;
    expect(primary.name).toBe('Primary');
    // A Look lists what it CHANGES…
    expect(primary.parameters.backgroundColor).toBe('var(--primary)');
    // …and the type's floor is reported once, beside it, rather than 6 times over the library.
    expect(primary.parameters.borderRadius).toBeUndefined();
    expect(button!.defaults.borderRadius).toBe('var(--radius-md)');
    expect(data.presets.map((p) => p.id)).toContain('minimal');
  });

  /**
   * P94 STY-002 AC6 — what this tool teaches about the one surviving style concept.
   *
   * 🔴 The sentence this replaces was **false of the concept that survives**: it said variants "are
   * stamped into concrete params at author time (the viewer does not expand them)", which is true of
   * the `_variant` preset marker and false of a Look, which the viewer merges on every render. An
   * agent reading the old text had no reason to believe a project's Looks meant anything.
   */
  it('reports the Looks the project itself holds, both key spellings of their states', async () => {
    fs.writeFileSync(
      path.join(projectDir, 'nodegx.styles.json'),
      JSON.stringify({
        $schema: 'https://opennoodl.dev/schemas/styles-v2.json',
        version: 1,
        colors: { Brand: '#7c3aed' },
        variants: [
          {
            name: 'Card',
            typename: 'Group',
            parameters: { backgroundColor: 'var(--card)', borderRadius: 'var(--radius-lg)' },
            stateParameters: { hover: { backgroundColor: 'var(--accent)' } }
          },
          // the legacy spelling `VariantModel.toJSON` writes — an absence here must mean an absence
          {
            name: 'Pressable',
            typename: 'net.noodl.controls.button',
            parameters: { backgroundColor: 'var(--primary)' },
            stateParamaters: { pressed: { transform: 'scale(0.98)' } }
          }
        ]
      })
    );
    const fresh = await connect(projectDir, true);
    await reveal(fresh, 'theme');
    try {
      const { data } = await call<StyleVocabulary>(fresh, 'get_style_vocabulary', {});
      expect(data.projectLooks?.map((l) => `${l.name}/${l.typename}`)).toEqual([
        'Card/Group',
        'Pressable/net.noodl.controls.button'
      ]);
      const card = data.projectLooks!.find((l) => l.name === 'Card')!;
      expect(card.parameters.borderRadius).toBe('var(--radius-lg)');
      expect(card.states).toEqual(['hover']);
      // read through the legacy key, which is the one the editor actually writes
      expect(data.projectLooks!.find((l) => l.name === 'Pressable')!.states).toEqual(['pressed']);

      const { data: prompt } = await call<{ vocabulary: string }>(fresh, 'get_style_vocabulary', {
        detail: 'prompt'
      });
      expect(prompt.vocabulary).toContain("THIS PROJECT'S LOOKS");
      expect(prompt.vocabulary).toContain('Card · Group');
      // and the shipped library is no longer taught as "variants & sizes"
      expect(prompt.vocabulary).toContain('SHIPPED LOOKS');
      expect(prompt.vocabulary).not.toContain('ELEMENT VARIANTS & SIZES');
    } finally {
      await fresh.close();
    }
  });

  it('a project with no styles file reports no Looks field at all, rather than an empty one', async () => {
    // "nothing to report" and "this project has no Looks" are different readings, and this phase
    // has already reported a populated project as empty twice from a wrong key.
    expect(fs.existsSync(path.join(projectDir, 'nodegx.styles.json'))).toBe(false);
    const { data } = await call<StyleVocabulary>(session, 'get_style_vocabulary', {});
    expect('projectLooks' in data).toBe(false);
  });

  it('get_style_vocabulary detail=prompt returns the compact block', async () => {
    const { data } = await call<{ vocabulary: string }>(session, 'get_style_vocabulary', { detail: 'prompt' });
    expect(data.vocabulary).toContain('var(--name)');
    expect(data.vocabulary).toContain('--primary');
  });

  /**
   * DSG-005 — the external client gets the arrangements, not only the atoms.
   *
   * This is the "one substrate, two clients" half of the acceptance: the field
   * was added to `buildStyleVocabulary`/`renderStyleVocabulary` and reaches the
   * MCP surface with no second wiring. If a future change routes compositions
   * through a tool description or a second dialect instead, this fails.
   */
  it('get_style_vocabulary hands over the named compositions, each naming its recipe', async () => {
    const { data } = await call<StyleVocabulary>(session, 'get_style_vocabulary', {});
    const ids = data.compositions.map((c) => c.id);
    for (const required of ['card', 'shell', 'sectionHead', 'primaryButton', 'outlineButton']) {
      expect(ids).toContain(required);
    }

    const card = data.compositions.find((c) => c.id === 'card');
    expect(card).toBeDefined();
    expect(card!.nodeType).toBe('Group');
    expect(card!.parameters.borderRadius).toBe('var(--radius-xl)');
    expect(card!.recipe).toBe('ui-card-grid-repeater');

    // A dimension arrives as { value, unit } — a "100%" string is dropped by the
    // runtime, so the wire format has to be the one that survives.
    expect(card!.parameters.width).toEqual({ value: 100, unit: '%' });

    for (const c of data.compositions) {
      // Connection-only ports: setting either as a parameter is discarded AND rejected.
      expect(Object.keys(c.parameters)).not.toContain('variant');
      expect(Object.keys(c.parameters)).not.toContain('size');
    }

    // Ids, never an inlined graph — the recipes stay the single copy.
    const serialized = JSON.stringify(data.compositions);
    expect(serialized).not.toContain('"nodes"');
    expect(serialized).not.toContain('"connections"');
  });

  /**
   * P112-OWN029-IMAGEGROUNDNOTOP — a photo band taller than its floor keeps room above its copy.
   *
   * OWN-028 made `imageGround` a floor (`contentHeight` + `minHeight 520`) packed to its foot. Once its content was
   * taller than 520 px the band was its content plus the bottom padding, and the first line touched the band above
   * (OWN-029 A2-puppy r3). The floor and the foot stay; the band gets a top padding.
   */
  it('imageGround keeps room above its copy once it is taller than its floor', async () => {
    const { data } = await call<StyleVocabulary>(session, 'get_style_vocabulary', {});
    const band = data.compositions.find((c) => c.id === 'imageGround');
    expect(band).toBeDefined();
    expect(band!.parameters).toMatchObject({ sizeMode: 'contentHeight', justifyContent: 'flex-end', paddingTop: 'var(--space-16)' });
  });

  /**
   * DSG-005 — the wire size, measured where it is billed.
   *
   * MCP responses go out pretty-printed, so the cost of this tool is the cost of
   * `JSON.stringify(payload, null, 2)` and not of the object. Measured at the
   * point compositions landed: detail "prompt" 9.5k chars (~2.4k tokens),
   * detail "full" 36.8k chars (~9.2k tokens) — up from 5.1k/26.8k. The ceilings
   * are round numbers in the printed unit and exist to catch the next thing that
   * doubles the block, not to pin the current byte count.
   *
   * ═════════════════════════════════════════════════════════════════════════
   * 🔴 **RAISED 2026-08-31 (VIB-003), and the first of the two reasons is that
   * THIS GATE WAS ALREADY RED ON `main`.**
   *
   * Measured with VIB-003's own icon block removed entirely: prompt **3,161**
   * against 3,000, full **11,720** against 11,000. The cause is VIB-002, which
   * added ten decorative tokens (five gradients, two glass, three fluid display
   * sizes) and three compositions to the vocabulary this tool renders — a
   * legitimate growth, of exactly the kind this comment says to move the number
   * for. What went wrong is that nobody moved it: VIB-002's gate table
   * (`VIB-002-THE-CEILING.md` §8) ran the catalog gates, both typechecks, the
   * viewer suite and its own look file, and **never ran the noodl-mcp suite** —
   * so a red gate in another package shipped unnoticed. Filed as **V24**.
   *
   * ⚠️ The lesson is not "raise ceilings sooner". It is that a change to the
   * design-token model is a change to an MCP response, and the two live in
   * different packages with different suites. The vocabulary is rendered from
   * `DEFAULT_TOKENS` and `STYLE_COMPOSITIONS`; anything that adds to either is
   * billed here, on every turn, in a package its author may never run.
   *
   * VIB-003's own contribution is small by comparison — the `icons` block costs
   * ~3 tokens on `full` and ~40 on `prompt` for a project with **no** icon set
   * (the "none installed" sentence), and roughly 150 more for one that has
   * Lucide, because the glyph list is capped at 36 with the remainder counted
   * rather than listed (`iconSets.ts`, `GLYPH_SAMPLE`).
   *
   * New ceilings carry headroom for a project that actually has an icon set,
   * which the fixture here does not.
   *
   * ─────────────────────────────────────────────────────────────────────────
   * **RAISED AGAIN 2026-08-31 (VIB-004), this time measured BEFORE the change
   * and with the suite run — which is the whole of V24's lesson applied.**
   *
   * Baseline read on `main` immediately before the marketing kit landed: prompt
   * **3,201** of 3,500, full **11,749** of 12,500. After VIB-004's seven
   * compositions (`ctaBand`, `footerBand`, `statTile`, `testimonialCard`,
   * `badge`, `featureItem`, `actionRow`): prompt **3,762**, full **13,323** —
   * so the kit costs **+561** and **+1,574**, about 80 and 225 tokens each.
   *
   * ⚠️ **The cost is structural, not prose.** The `full` payload pretty-prints
   * every parameter, and a dimension is a three-line `{value, unit}` object, so
   * a composition's parameters outweigh its description several times over.
   * Shortening the teaching to fit the budget would pay almost nothing and cost
   * the thing the vocabulary exists to carry — phase 81's diagnosis is that a
   * model copies the corpus and the instruction, and this block is both. If this
   * ever has to come down, the lever is the SHAPE of the payload (eliding
   * parameters at detail "prompt", say), not the sentences.
   *
   * 🔴 The trend is the part to watch: `full` has grown 26.8k chars → 11,749 →
   * 13,323 tokens across three tasks in two weeks. The next task that adds to
   * `DEFAULT_TOKENS` or `STYLE_COMPOSITIONS` should read this comment as "the
   * per-call cost of the vocabulary is now the largest single MCP response in
   * the server" and price its addition against that, rather than against the
   * headroom the number below happens to leave.
   *
   * ─────────────────────────────────────────────────────────────────────────
   * **RAISED AGAIN 2026-08-31 (VIB-011) — and the interesting half is not the
   * new block, it is that THIS GATE COULD NOT SEE ITS OWN SUBJECT.**
   *
   * VIB-011's imagery block reports the 44 bundled photographs by subject.
   * Measured on the bare fixture it costs **+45 prompt / +31 full**; measured on
   * a project that actually has the library — which is every project the editor
   * creates, since `STARTER_ASSETS` installs it — it costs **+225 / +515**. The
   * gate was reading the "none installed" sentence and billing the product for
   * it. The icon block has the same two arms and the note above says so in
   * passing (*"a project that actually has an icon set, which the fixture here
   * does not"*), which means this instrument has been measuring the cheap arm
   * since VIB-003 and nobody priced the real one.
   *
   * 🔴 So the spec now INSTALLS the starter imagery before measuring, and the
   * ceilings are set against that reading: prompt **4,032** of 4,400, full
   * **13,869** of 14,400. Two of the three tokens in this raise are the
   * instrument getting honest, not the payload getting bigger.
   *
   * ⚠️ The general shape, which outlives this number: **a budget measured on a
   * fixture is a budget on the fixture.** Anything whose cost depends on what is
   * installed in the project has to be measured with it installed, or the gate
   * bounds a payload no user receives.
   * ═════════════════════════════════════════════════════════════════════════
   */
  it('stays inside its wire budget, in the shape the model is billed for', async () => {
    // 🔴 Measured on a project that HAS the starter assets, which is every project a person makes.
    // See the note above: the plain fixture is a state no user is ever in.
    const withLibrary = copyFixture();
    installStarterImagery(withLibrary);
    const loaded = await connect(withLibrary, true);
    await reveal(loaded, 'theme');
    try {
      const promptResult = await loaded.client.callTool({
        name: 'get_style_vocabulary',
        arguments: { detail: 'prompt' }
      });
      const fullResult = await loaded.client.callTool({ name: 'get_style_vocabulary', arguments: {} });
      const wireChars = (r: unknown) =>
        ((r as { content: Array<{ text: string }> }).content ?? []).reduce((n, c) => n + (c.text?.length ?? 0), 0);
      // /4 to match `toolDisclosure`'s convention, so the two budgets are comparable.
      const promptTokens = Math.round(wireChars(promptResult) / 4);
      const fullTokens = Math.round(wireChars(fullResult) / 4);
      // 🔴 FLD-005: printed, not just asserted. V24's lesson is that this number moves under
      // tasks whose authors never run this package, and a gate that only says "within budget"
      // hides the trend the comment above says to watch. Read 2026-09-11, before FLD-005's
      // thirteen `sizeMode` lines: 4,032 / 13,869. After: 4,110 / 13,989.
      // P94 STY-002 AC6 (2026-09-18): **4,224 / 14,253**, from 4,110 / 13,989. The block became the
      // shipped **Look** library, gained "this project's Looks", lost the sizes half, and stopped
      // teaching three properties no node has a port for (`cursor`, `flexGrow`, `flexShrink` — see
      // `NO_SUCH_PORT`), which is the -14 / -28 between this reading and the one before that fix.
      //
      // 🔴 **The first shape of that change did NOT fit, and the gate is the only reason it was
      // rewritten rather than the ceiling raised.** Emitting each Look complete — the element type's
      // `defaults` merged into all 22 of them — read **5,023 / 15,741**, over both ceilings, because
      // it repeats a Button's padding and radius six times and a Text's twelve. Reporting `defaults`
      // once per element type and each Look as the delta it actually is costs the readings above.
      // A red count gate is answered by counting the artefact, never by bumping the literal.
      //
      // P112-OWN030-PILLSENTENCE (2026-12-03): read **4,395 / 9,819** on HEAD (5 tokens of headroom left on `prompt`),
      // **4,405 / 9,901** after. Counted: the whole +10 on `prompt` is one parameter, the `badge` composition's
      // `maxWidth={"value":100,"unit":"%"}`, which IS the fix (without it a pill in a row runs off a phone and the phone
      // draws the whole page wider and shrunk). The description's new sentences are `full`-only. Nothing to trim that
      // is not doing work, so the `prompt` ceiling moves 4,400 → 4,450, and the trend note above still stands.
      // eslint-disable-next-line no-console
      console.log('        BUDGET READING prompt=' + promptTokens + ' full=' + fullTokens);
      expect({
        prompt: promptTokens <= 4_450 ? 'within budget' : promptTokens,
        full: fullTokens <= 14_400 ? 'within budget' : fullTokens
      }).toEqual({ prompt: 'within budget', full: 'within budget' });
    } finally {
      await loaded.close();
    }
  });

  /**
   * The control for the budget spec above: the block must actually be IN the payload it is bounding.
   *
   * 🔴 Without this, a `readImagery` that returned nothing would make the budget spec greener, and
   * "we are inside budget" and "the imagery block is missing" would print identically. A ceiling is
   * only evidence about a thing that is present.
   */
  it('reports the installed stock imagery, by subject, with a copyable src', async () => {
    const withLibrary = copyFixture();
    installStarterImagery(withLibrary);
    const loaded = await connect(withLibrary, true);
    await reveal(loaded, 'theme');
    try {
      const { data } = await call<{
        imagery: { total: number; subjects: Array<{ subject: string; files: string[] }> };
      }>(loaded, 'get_style_vocabulary', {});
      expect(data.imagery.total).toBeGreaterThanOrEqual(40);
      expect(data.imagery.subjects.map((s) => s.subject)).toEqual(
        expect.arrayContaining(['hero', 'work', 'people', 'food', 'animals', 'texture', 'avatar'])
      );
      const { data: promptData } = await call<{ vocabulary: string }>(loaded, 'get_style_vocabulary', {
        detail: 'prompt'
      });
      expect(promptData.vocabulary).toContain('STOCK IMAGERY');
      expect(promptData.vocabulary).toContain('noodl_modules/starter-imagery/<name>.webp');
      expect(promptData.vocabulary).toContain('avatar-1');
    } finally {
      await loaded.close();
    }
  });

  /**
   * P112 OWN-028 AC5 (`P112-OWN027-ONEDOG`, R1 "Keep one dog, add a sentence") and AC6 (`P112-OWN027-GLYPHSAMPLE`,
   * R2: the useful 36 by default, and every name a page at a time, wrapping). On a project with the starter imagery
   * AND the Lucide set, as `create_project` makes it.
   */
  it('says one photo per page, offers the icons a page uses, and pages through every icon name', async () => {
    const withLibrary = copyFixture();
    installStarterImagery(withLibrary);
    const lucide = path.join(path.dirname(STARTER_IMAGERY), 'lucide-icons');
    fs.mkdirSync(path.join(withLibrary, 'noodl_modules', 'lucide-icons'), { recursive: true });
    for (const file of fs.readdirSync(lucide)) fs.copyFileSync(path.join(lucide, file), path.join(withLibrary, 'noodl_modules', 'lucide-icons', file));
    const loaded = await connect(withLibrary, true);
    await reveal(loaded, 'theme');
    try {
      const { data } = await call<{
        imagery: { rule?: string };
        icons: Array<{ moduleName: string; glyphs: string[]; glyphsTotal: number }>;
      }>(loaded, 'get_style_vocabulary', {});
      expect(data.imagery.rule).toContain('Never repeat a file across a row of cards');
      const set = data.icons.find((s) => s.moduleName === 'lucide-icons')!;
      expect(set.glyphs).toHaveLength(36);
      // The ones OWN-027's puppy page had no way to pick, first; not the alphabet's first 36.
      expect(set.glyphs.slice(0, 3)).toEqual(['icon-heart', 'icon-home', 'icon-star']);
      expect(set.glyphs).not.toContain('icon-alarm-clock');

      const { data: promptData } = await call<{ vocabulary: string }>(loaded, 'get_style_vocabulary', { detail: 'prompt' });
      expect(promptData.vocabulary).toContain('Never repeat a file across a row of cards');
      expect(promptData.vocabulary).toContain('glyphs_page: 1, 2, …');

      type Pages = { glyphPages: Array<{ moduleName: string; page: number; pages: number; glyphs: string[]; next: number; valueShape: unknown }> };
      const page = async (n: number, per?: number) =>
        (await call<Pages>(loaded, 'get_style_vocabulary', { glyphs_page: n, ...(per ? { glyphs_per_page: per } : {}) })).data.glyphPages.find(
          (p) => p.moduleName === 'lucide-icons'
        )!;
      const first = await page(1, 20);
      expect(first).toMatchObject({ page: 1, pages: Math.ceil(set.glyphsTotal / 20), next: 2 });
      expect(first.glyphs).toHaveLength(20);
      expect(first.glyphs[0]).toBe('icon-activity');
      expect(first.valueShape).toBeTruthy();
      // Every name is reachable: the pages together are the whole set, once each.
      const all: string[] = [];
      for (let n = 1; n <= first.pages; n++) all.push(...(await page(n, 20)).glyphs);
      expect(new Set(all).size).toBe(set.glyphsTotal);
      expect(all).toContain('icon-heart');
      // Past the last page it loops round, and the last page says so.
      const last = await page(first.pages, 20);
      expect(last.next).toBe(1);
      expect((await page(first.pages + 1, 20)).glyphs).toEqual(first.glyphs);
    } finally {
      await loaded.close();
    }
  });

  /**
   * And the other arm: a project WITHOUT the module must be told so in as many words.
   *
   * ⚠️ This is the arm that matters for correctness rather than cost. A model that invents an image
   * `src` renders an empty box, and "there are no photographs here" is the only thing that stops it
   * — the same failure the `material-icons` hint used to produce (register V20).
   */
  it('says so plainly when a project has no imagery, rather than implying some', async () => {
    const { data } = await call<{ vocabulary: string }>(session, 'get_style_vocabulary', { detail: 'prompt' });
    expect(data.vocabulary).toContain('STOCK IMAGERY — none installed');
    expect(data.vocabulary).toContain('Do not invent an image src');
  });

  it('set_project_tokens persists overrides into nodegx.project.json metadata', async () => {
    const { isError, data } = await call<{ ok: boolean; updated: string[] }>(session, 'set_project_tokens', {
      tokens: [{ name: '--primary', value: '#7c3aed' }]
    });
    expect(isError).toBe(false);
    expect(data.updated).toContain('--primary');

    const project = readJson<ProjectFile>(projectDir, 'nodegx.project.json');
    const custom = project.metadata?.designTokens?.customTokens ?? [];
    expect(custom.find((t) => t.name === '--primary')?.value).toBe('#7c3aed');

    // The override is reflected on the next vocabulary read (same project source).
    const { data: vocab } = await call<StyleVocabulary>(session, 'get_style_vocabulary', {});
    const primary = vocab.categories.flatMap((c) => c.tokens).find((t) => t.name === '--primary');
    expect(primary?.isCustom).toBe(true);
  });

  it('set_project_tokens rejects a non-custom-property token name', async () => {
    const { isError, data } = await call<{ error?: { code: string } }>(session, 'set_project_tokens', {
      tokens: [{ name: 'primary', value: '#000' }]
    });
    expect(isError).toBe(true);
    expect(data.error?.code).toBe('invalid-argument');
  });

  it('set_style_preset applies a preset as token overrides', async () => {
    const { isError, data } = await call<{ ok: boolean; preset: string; customTokenCount: number }>(
      session,
      'set_style_preset',
      { preset_id: 'minimal' }
    );
    expect(isError).toBe(false);
    expect(data.preset).toBe('minimal');
    expect(data.customTokenCount).toBeGreaterThan(0);

    const project = readJson<ProjectFile>(projectDir, 'nodegx.project.json');
    expect((project.metadata?.designTokens?.customTokens ?? []).length).toBeGreaterThan(0);
  });

  it('set_style_preset rejects an unknown preset', async () => {
    const { isError, data } = await call<{ error?: { code: string } }>(session, 'set_style_preset', {
      preset_id: 'nope'
    });
    expect(isError).toBe(true);
    expect(data.error?.code).toBe('not-found');
  });

  it('style write tools are absent in read-only mode', async () => {
    await session.close();
    session = await connect(projectDir, false);
    const tools = await session.client.listTools();
    const names = tools.tools.map((t) => t.name);
    expect(names).toContain('get_style_vocabulary'); // read tool always present
    expect(names).not.toContain('set_project_tokens');
    expect(names).not.toContain('set_style_preset');
  });
});

/**
 * DEF-006 (b) — AC1's sentence, as a test.
 *
 * > *"when I ask the thing I am building for the tools that change how my app
 * > looks, using the words I would actually use, it shows me them."*
 *
 * The style writes are deferred behind `find_tools`, and `find_tools` searched
 * tool *names* only — so the group titled "Design tokens", whose purpose is
 * "change the design system", was reachable by `group: "theme"` and by nothing a
 * person would type. An agent instructed to style on-system asked for a theme
 * and was told there was nothing there, which is a named contributing cause of
 * phase 78's D10 (*the template generators bypass the design system*).
 *
 * ⚠️ This connects **without** `reveal(session, 'theme')` — the whole point is
 * the door, so pre-opening it would test nothing.
 */
describe('DEF-006 (b) — finding the tools that change how the app looks', () => {
  let session: TestSession;

  beforeEach(async () => {
    session = await connect(copyFixture(), true);
  });

  afterEach(async () => {
    await session.close();
  });

  it('reveals both style writes for every word somebody would search with', async () => {
    // AC3. Each in its own call on a fresh needle — a reveal is sticky, so
    // asserting the second query after the first has already opened the group
    // would pass on a server where only the first works.
    for (const query of ['theme', 'design', 'colour', 'color', 'palette', 'style', 'style guide', 'branding']) {
      const s = await connect(copyFixture(), true);
      try {
        const found = await call<{ revealed: string[] }>(s, 'find_tools', { query });
        expect({ query, revealed: found.data.revealed.sort() }).toEqual({
          query,
          revealed: expect.arrayContaining(['set_project_tokens', 'set_style_preset'])
        });
        // And advertised for real, not merely named in a payload.
        const names = (await s.client.listTools()).tools.map((t) => t.name);
        expect({ query, has: names.includes('set_project_tokens') }).toEqual({ query, has: true });
      } finally {
        await s.close();
      }
    }
  });

  it('⚠️ CONTROL — the same door stays shut for a query that means nothing here', async () => {
    // AC4. Without this the test above passes on a `find_tools` that reveals
    // everything for any input, which is the deferral deleted rather than fixed.
    for (const query of ['zzzznotathing', 'spreadsheet formulas', 'book a flight']) {
      const found = await call<{ revealed: string[] }>(session, 'find_tools', { query });
      expect({ query, revealed: found.data.revealed }).toEqual({ query, revealed: [] });
    }
  });

  it('⚠️ CONTROL — a query about roles still reveals four backend tools, not sixty', async () => {
    // The reason group matching reads ids, titles and keywords and NOT the
    // `purpose` prose. `backend`'s purpose contains the word "roles"; searching
    // it would turn this partial reveal into the whole group and report it
    // advertised, breaking the written contract that a partial reveal must leave
    // a model a reason to ask for the rest.
    const found = await call<{ revealed: string[]; groups: Array<{ group: string; advertised: boolean }> }>(
      session,
      'find_tools',
      { query: 'role' }
    );
    expect(found.data.revealed).toContain('create_backend_role');
    expect(found.data.revealed).not.toContain('provision_backend');
    expect(found.data.groups.find((g) => g.group === 'backend')).toMatchObject({ advertised: false });
  });
});
