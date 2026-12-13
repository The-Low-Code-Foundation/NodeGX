/**
 * P112-OWN030-PRIMARYCONTRAST — a primary whose white label fails AA is said where the tokens are set.
 *
 * OWN-030: `--primary: var(--green-600)` with the kit's white `--primary-foreground` put every button label at 3.30:1
 * (amber-600 3.19), and set_project_tokens' own example ("var(--blue-600)", 5.17) taught the 600. Measured here:
 * the ratios the bug names, the warning through the tool beside a passing control, every preset, and every hue's 700
 * (what the description now teaches).
 */
import { buildEffectiveTokens, getPreset, listVocabularyPresets } from '../src/editor-deps';
import { AA_TEXT, contrastRatio, parseColor, primaryContrastFindings, resolveToken } from '../src/tokenContrast';
import { call, connect, copyFixture, reveal } from './helpers';
import type { TestSession } from './helpers';

const withOverrides = (o: Record<string, string>) =>
  buildEffectiveTokens({ customTokens: Object.entries(o).map(([name, value]) => ({ name, value, category: 'color-semantic', isCustom: true })) } as never);

describe('P112-OWN030-PRIMARYCONTRAST — the primary pairs', () => {
  it('the ratios the bug measured', () => {
    const white = parseColor('#ffffff')!;
    const ratio = (step: string) => contrastRatio(parseColor(resolveToken(withOverrides({}), step))!, white);
    expect(ratio('--green-600')).toBe(3.3);
    expect(ratio('--amber-600')).toBe(3.19);
    expect(ratio('--blue-600')).toBe(5.17);
    expect(ratio('--green-700')).toBe(5.02);
    expect(ratio('--amber-700')).toBe(5.02);
  });

  it('green-600 and amber-600 are said, with the step that passes; the defaults and blue-600 are not', () => {
    const green = primaryContrastFindings(withOverrides({ '--primary': 'var(--green-600)' }));
    expect(green.map((f) => f.pair)).toEqual(['--primary-foreground on --primary', '--primary on --background']);
    expect(green[0].message).toContain('3.3:1');
    expect(green[0].message).toContain('"var(--green-700)"');
    expect(primaryContrastFindings(withOverrides({ '--primary': 'var(--amber-600)' }))[0].message).toContain('"var(--amber-700)"');
    expect(primaryContrastFindings(withOverrides({}))).toEqual([]);
    expect(primaryContrastFindings(withOverrides({ '--primary': 'var(--blue-600)' }))).toEqual([]);
  });

  it('a literal colour is measured too, and a colour it cannot read is not guessed at', () => {
    expect(primaryContrastFindings(withOverrides({ '--primary': '#16a34a' }))[0].message).toMatch(/Use a darker --primary/);
    expect(primaryContrastFindings(withOverrides({ '--primary': 'color-mix(in srgb, red, blue)' }))).toEqual([]);
  });

  it('a dark label on a light primary passes, so the repair the message offers is real', () => {
    // The label pair passes with a dark label; green-600 as text on the white page still does not.
    expect(primaryContrastFindings(withOverrides({ '--primary': 'var(--green-600)', '--primary-foreground': '#000000' })).map((f) => f.pair)).toEqual([
      '--primary on --background'
    ]);
  });

  it('every preset ships a primary pair that passes', () => {
    const failing = listVocabularyPresets()
      .map((p) => getPreset(p.id)!)
      .map((p) => ({ id: p.id, f: primaryContrastFindings(withOverrides(p.tokens as Record<string, string>)) }))
      .filter((x) => x.f.length);
    expect(failing).toEqual([]);
  });

  it('the description’s example step (700) passes on white for the warm and green hues that failed at 600', () => {
    for (const hue of ['blue', 'green', 'amber', 'orange', 'red', 'purple', 'teal']) {
      const found = primaryContrastFindings(withOverrides({ '--primary': `var(--${hue}-700)` }));
      expect({ hue, found }).toEqual({ hue, found: [] });
    }
  });
});

describe('P112-OWN030-PRIMARYCONTRAST — set_project_tokens says it', () => {
  let session: TestSession;
  beforeAll(async () => {
    session = await connect(copyFixture(), true);
    await reveal(session, 'theme');
  });
  afterAll(async () => session?.close());

  it('green-600 answers with the warning and the step that passes; green-700 answers clean', async () => {
    const bad = await call<{ ok: boolean; warnings?: string[] }>(session, 'set_project_tokens', { tokens: [{ name: '--primary', value: 'var(--green-600)' }] });
    expect(bad.data.ok).toBe(true);
    expect(bad.data.warnings?.[0]).toContain('3.3:1');
    expect(bad.data.warnings?.[0]).toContain('"var(--green-700)"');
    const good = await call<{ ok: boolean; warnings?: string[] }>(session, 'set_project_tokens', { tokens: [{ name: '--primary', value: 'var(--green-700)' }] });
    expect(good.data.ok).toBe(true);
    expect(good.data.warnings).toBeUndefined();
  });

  it('the description teaches a step that passes', async () => {
    const { tools } = await session.client.listTools();
    const d = tools.find((t) => t.name === 'set_project_tokens')?.description ?? '';
    expect(d).toContain('var(--blue-700)');
    expect(d).not.toContain('600');
    expect(AA_TEXT).toBe(4.5);
  });
});
