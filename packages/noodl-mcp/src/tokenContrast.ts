/**
 * P112-OWN030-PRIMARYCONTRAST — the primary pair, measured where the tokens are set.
 *
 * A green or warm primary at its 600 shade puts the kit's white `--primary-foreground` at 3.2–3.3:1 (green-600 3.30,
 * amber-600 3.19), under WCAG AA's 4.5 for body-size text, on every filled button; the same colour as text on a white
 * page measures the same. blue-600, the example set_project_tokens taught, passes (5.17), so an agent following the
 * example with another hue got a failing pair and no tool said so. This measures `--primary-foreground` on `--primary`
 * and `--primary` on `--background`, and when `--primary` is a palette step (`var(--green-600)`) names the nearest
 * darker step of the same hue that passes.
 *
 * Pure: the caller hands the effective tokens (defaults plus overrides).
 *
 * @module noodl-mcp/tokenContrast
 */

/** WCAG 1.4.3 AA for body-size text. */
export const AA_TEXT = 4.5;

type Tokens = ReadonlyMap<string, { value: string }>;

/** A token's value with every whole-value `var(--x)` followed (a cycle or an unknown name gives undefined). */
export function resolveToken(tokens: Tokens, name: string): string | undefined {
  let value = tokens.get(name)?.value;
  for (let depth = 0; value !== undefined && depth < 12; depth++) {
    const m = /^\s*var\(\s*(--[\w-]+)\s*(?:,[^)]*)?\)\s*$/.exec(value);
    if (!m) return value.trim();
    value = tokens.get(m[1])?.value;
  }
  return undefined;
}

/** `#rgb`, `#rrggbb` (alpha ignored) or `rgb(r, g, b)` as [r, g, b] 0–255; anything else is undefined. */
export function parseColor(value: string | undefined): [number, number, number] | undefined {
  if (!value) return undefined;
  const v = value.trim().toLowerCase();
  let m = /^#([0-9a-f]{3,4})$/.exec(v);
  if (m) return [0, 1, 2].map((i) => parseInt(m![1][i] + m![1][i], 16)) as [number, number, number];
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(v);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)) as [number, number, number];
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(v);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  if (v === 'white') return [255, 255, 255];
  if (v === 'black') return [0, 0, 0];
  return undefined;
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** The WCAG contrast ratio of two colours, rounded to two places. */
export function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

export interface PrimaryContrastFinding {
  pair: string;
  ratio: number;
  message: string;
}

/**
 * The primary pairs under {@link AA_TEXT}. Empty when both pass, or when a colour is not one this can read (a
 * gradient, a `color-mix()`): it does not guess.
 */
export function primaryContrastFindings(tokens: Tokens): PrimaryContrastFinding[] {
  const primary = parseColor(resolveToken(tokens, '--primary'));
  if (!primary) return [];
  const out: PrimaryContrastFinding[] = [];
  const darker = darkerStepThatPasses(tokens);
  const repair = darker
    ? ` ${darker.step} passes (${darker.label}); set --primary to "var(${darker.step})", or give --primary-foreground a dark colour.`
    : ' Use a darker --primary, or give --primary-foreground a dark colour.';

  const fg = parseColor(resolveToken(tokens, '--primary-foreground'));
  if (fg) {
    const ratio = contrastRatio(primary, fg);
    if (ratio < AA_TEXT) {
      out.push({
        pair: '--primary-foreground on --primary',
        ratio,
        message:
          `--primary-foreground on --primary measures ${ratio}:1, under the ${AA_TEXT}:1 a button's label needs, so ` +
          `every filled button's words are hard to read.` + repair
      });
    }
  }
  const bg = parseColor(resolveToken(tokens, '--background'));
  if (bg) {
    const ratio = contrastRatio(primary, bg);
    if (ratio < AA_TEXT) {
      out.push({
        pair: '--primary on --background',
        ratio,
        message: `--primary as text on --background measures ${ratio}:1, under ${AA_TEXT}:1: a link or accent word in it is hard to read.`
      });
    }
  }
  return out;
}

/**
 * When `--primary` is a palette step (`var(--green-600)`), the next darker step of its hue that puts both pairs at
 * {@link AA_TEXT} or over. Undefined for a literal colour, or when no step passes.
 */
function darkerStepThatPasses(tokens: Tokens): { step: string; label: string } | undefined {
  const m = /^\s*var\(\s*--([a-z]+)-(\d{2,3})\s*\)\s*$/.exec(tokens.get('--primary')?.value ?? '');
  if (!m) return undefined;
  const fg = parseColor(resolveToken(tokens, '--primary-foreground'));
  const bg = parseColor(resolveToken(tokens, '--background'));
  for (let n = Number(m[2]) + 100; n <= 950; n += 100) {
    const step = `--${m[1]}-${n}`;
    const colour = parseColor(resolveToken(tokens, step));
    if (!colour) continue;
    const ratios = [fg && contrastRatio(colour, fg), bg && contrastRatio(colour, bg)].filter((r): r is number => typeof r === 'number');
    if (ratios.every((r) => r >= AA_TEXT)) return { step, label: ratios.map((r) => `${r}:1`).join(', ') };
  }
  return undefined;
}
