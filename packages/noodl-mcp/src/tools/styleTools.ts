/**
 * AIX-006 — Style vocabulary tools for external agents (SUB-010's path).
 *
 * `get_style_vocabulary` is the style twin of the catalog tools: it enumerates
 * the project's design tokens (by category) and the legal variants/sizes per
 * element, so an external agent styles on-system exactly like the in-editor
 * loop. `set_project_tokens` and `set_style_preset` are write tools (gated on
 * --allow-writes) that persist token overrides into
 * `nodegx.project.json → metadata.designTokens`, which the editor reads back
 * verbatim.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import {
  buildEffectiveTokens,
  buildStyleVocabulary,
  getPreset,
  listVocabularyPresets,
  readStoredTokens,
  renderStyleVocabulary,
  type StyleTokenRecord,
  type StyleTokensData,
  type TokenCategory,
  type VocabProjectLook
} from '../editor-deps';
import { ToolError } from '../errors';
import { glyphPages, readIconSets, renderIconSets } from '../iconSets';
import { readImagery, renderImagery } from '../imagery';
import { readElementStyles } from './elementStyles';
import { applyPresetFonts } from '../presetFontFiles';
import { primaryContrastFindings } from '../tokenContrast';
import type { ProjectBinding } from '../project/ProjectBinding';
import type { ProjectStore } from '../project/ProjectStore';
import { guarded, jsonResult } from './util';

const TOKEN_METADATA_KEY = 'designTokens';
const TOKEN_VERSION = 1;

/** Infer a token category from its name prefix — only affects panel grouping. */
function inferCategory(name: string): TokenCategory {
  if (name.startsWith('--space')) return 'spacing';
  if (name.startsWith('--text')) return 'typography-size';
  if (name.startsWith('--font')) return 'typography-weight';
  if (name.startsWith('--leading')) return 'typography-leading';
  if (name.startsWith('--tracking')) return 'typography-tracking';
  if (name.startsWith('--radius')) return 'border-radius';
  if (name.startsWith('--border')) return 'border-width';
  if (name.startsWith('--shadow')) return 'shadow';
  // P103 CMG-002 §5: a token this tool adds lands in the Styles panel section its category names.
  // Before this, a `--gradient-*`, `--ease-*` or `--duration-*` the agent minted was filed as a
  // COLOUR and drawn under Colours with a swatch.
  if (name.startsWith('--gradient')) return 'gradient';
  if (name.startsWith('--ease')) return 'animation-easing';
  if (name.startsWith('--duration')) return 'animation-duration';
  return 'color-semantic';
}

/** Merge token overrides into the stored custom-token block and persist. */
/**
 * P112-OWN030-PRIMARYCONTRAST — the primary pairs after a token write, as warnings the answer carries (an empty object
 * when both pass, so a passing write reads as it did).
 */
function contrastWarnings(store: ProjectStore): { warnings?: string[] } {
  const findings = primaryContrastFindings(buildEffectiveTokens(readStoredTokens(store.designTokenMetaSource())));
  return findings.length ? { warnings: findings.map((f) => f.message) } : {};
}

function upsertTokens(store: ProjectStore, entries: Array<{ name: string; value: string }>): StyleTokenRecord[] {
  for (const e of entries) {
    if (!e.name.startsWith('--')) {
      throw new ToolError(
        'invalid-argument',
        `Token name "${e.name}" must be a CSS custom property beginning with "--" (e.g. "--primary"). ` +
          'Reference it in a node parameter as "var(--primary)".'
      );
    }
    if (!e.value || !e.value.trim()) {
      throw new ToolError('invalid-argument', `Token "${e.name}" has an empty value.`);
    }
  }

  const source = store.designTokenMetaSource();
  const effective = buildEffectiveTokens(readStoredTokens(source));
  const stored = readStoredTokens(source);
  const byName = new Map<string, StyleTokenRecord>((stored?.customTokens ?? []).map((t) => [t.name, t]));

  for (const e of entries) {
    const base = effective.get(e.name);
    byName.set(e.name, {
      name: e.name,
      value: e.value,
      category: base?.category ?? inferCategory(e.name),
      isCustom: true,
      ...(base?.description ? { description: base.description } : {})
    });
  }

  const customTokens = [...byName.values()];
  const data: StyleTokensData = { version: TOKEN_VERSION, customTokens };
  store.writeDesignTokens(TOKEN_METADATA_KEY, data);
  return customTokens;
}

/** Always-registered read tool. */

/**
 * P112-OWN019-LAPTOPGAPS (R39, Richard 2026-10-14) — what the look leaves to layout, said where an agent picks the look.
 * Richard on RL1's laptop page ("funny justification choices and spacing"): a feature number given a fifth of the page
 * by a Columns "1 4" row; L1's price ~256 px off its centred heading. render_report now names both (`row-gap`,
 * `alignment-drift`, at desktop width); this is the sentence that heads them off. A result field: no tool-surface cost.
 */
export const LAYOUT_RULES =
  'Design every page at three widths — phone 390, tablet 768, laptop 1280 (render_report shows all three). On a ' +
  'laptop: a label or number beside text is a row Group (the label at its own width, the text growing), not Columns — ' +
  "Columns widths are shares of the page, so a two-character number gets a fifth of it. Keep a wide row's parts " +
  'together with a max width and a gap; space-between across the whole page leaves a hole in the middle. One ' +
  'section, one alignment: a centred heading means its eyebrow, line, toggle and price are centred too — or ' +
  'everything shares one left edge. Centring a Group does not centre the letters of a Text inside it: the Text ' +
  'stretches to the Group\'s width and sets its words left, so a letter in a chip, a badge or a button sits hard ' +
  'against the left edge — set textAlignX: center on the Text itself.';
/** The compact form's line — the prompt form has a 4,400-token wire budget (AIX-006), ~40 tokens of it free. */
export const LAYOUT_RULES_SHORT =
  'check 390/768/1280; a label beside text is a row Group at its own width, not a Columns share; one alignment per section.';

export function registerStyleReadTools(server: McpServer, binding: ProjectBinding): void {
  server.registerTool(
    'get_style_vocabulary',
    {
      title: 'Get style vocabulary',
      description:
        "This project's design system: design tokens by category (semantic colours, spacing, typography, " +
        // P94 STY-002 AC6. 🔴 Says the new thing in FEWER characters than the old line, because the
        // resident surface has 5 tokens of headroom: naming Looks at the old length read 8,285 of the
        // 8,280 budget (`toolDisclosure`), and a budget is not answered by raising it.
        // P112-OWN018-LISTCHANGED — shortened again, same content, for `call_tool`'s resident slot.
        'radius, borders, shadows), its Looks and the Look library, and named COMPOSITIONS — ready-made ' +
        'parameter sets for a card, shell, section head, buttons and type ramp, each naming its recipe — plus ' +
        'installed icon sets (with a copyable iconIconSource value) and bundled stock photos. Use a token in a ' +
        'node parameter as "var(--token-name)", never raw hex or px. detail: "prompt" (text) or "full" (JSON, ' +
        'default); glyphs_page N: page N of all icon names. Built-in presets are listed too.',
      inputSchema: {
        // P112 OWN-028 AC6 — the describe() strings went into the description above, which said them already: the
        // resident surface (`toolDisclosure`, 8,280) had no room for the two paging inputs otherwise.
        detail: z.enum(['full', 'prompt']).optional(),
        // P112 OWN-028 AC6 (R2) — every glyph name, a page at a time (wrapping), for a client that picks from a list.
        // Bare numbers on purpose (each schema keyword is resident-surface tokens); `glyphPages` floors and clamps them.
        glyphs_page: z.number().optional(),
        glyphs_per_page: z.number().optional()
      }
    },
    guarded((args: { detail?: 'full' | 'prompt'; glyphs_page?: number; glyphs_per_page?: number }) => {
      const store = binding.require();
      if (args.glyphs_page !== undefined) {
        return jsonResult({ glyphPages: glyphPages(store.projectDir, args.glyphs_page, args.glyphs_per_page) });
      }
      const vocab = buildStyleVocabulary(store.designTokenMetaSource(), readProjectLooks(store));

      // VIB-003. Read here rather than inside `buildStyleVocabulary`: that function is pure and
      // takes a token source, while the installed sets are a fact about a directory on disk. The
      // editor's own AI loop reaches the same fact through the doctrine (`prompts/design.ts` §5),
      // which is where a shared function would have had to put it anyway.
      const icons = readIconSets(store.projectDir);
      // VIB-011, and the same argument one asset class along: a model cannot use what it cannot
      // enumerate. 44 photographs on disk that this response never mentions are 44 photographs an
      // authoring model will not reach for. Read from the project for the same reason as `icons` —
      // what is installed is a fact about a directory, not about the product.
      const imagery = readImagery(store.projectDir);

      // P112-OWN020-OFFSYSTEM — the project's element styles: the look every node of a type wears unless it sets the
      // parameter itself. Reported here so an agent sees the layer before it styles a node by hand.
      const elementStyles = readElementStyles(store);
      if (args.detail === 'prompt') {
        return jsonResult({
          vocabulary: `${renderStyleVocabulary(vocab)}\n\n${renderElementStyles(elementStyles)}\n\n${renderIconSets(icons)}\n\n${renderImagery(imagery)}\n\nLAYOUT: ${LAYOUT_RULES_SHORT}`
        });
      }
      return jsonResult({ ...vocab, elementStyles, elementStylesNote: ELEMENT_STYLES_NOTE, icons, imagery, layout: LAYOUT_RULES });
    })
  );
}

/**
 * P94 STY-002 AC6 — the Looks this project holds.
 *
 * Read here rather than inside `buildStyleVocabulary` for the reason `icons` and `imagery` are:
 * that function is pure and takes a token source, while what a project holds is a fact about a
 * directory on disk.
 *
 * 🔴 **Both spellings of the second key are accepted, and this phase has three scars that say why.**
 * The sidecar's keys are `colors` / `textStyles` / `variants`; the legacy `metadata.styles` shape
 * spells the second one `text`, and `VariantModel.toJSON` spells state parameters `stateParamaters`
 * (sic). STY-001 read a wrong key twice in one session and reported a populated project as empty
 * both times. An absence here must mean an absence.
 *
 * Returns `undefined` — not `[]` — when the project has no styles file at all, so that
 * "nothing to report" and "no Looks" stay different readings on the wire.
 */
function readProjectLooks(store: ProjectStore): VocabProjectLook[] | undefined {
  const styles = store.readStyles();
  if (styles === undefined) return undefined;

  const variants = Array.isArray(styles.variants) ? styles.variants : [];
  return variants
    // A Look is a NAMED variant; a nameless one is an element style (`readElementStyles`), reported on its own.
    .filter((v): v is typeof v & { name: string } => typeof v?.name === 'string' && typeof v?.typename === 'string')
    .map((v) => {
      const states = Object.keys(
        (v.stateParameters as Record<string, unknown> | undefined) ??
          ((v as Record<string, unknown>).stateParamaters as Record<string, unknown> | undefined) ??
          {}
      );
      return {
        name: v.name,
        typename: v.typename,
        parameters: (v.parameters ?? {}) as Record<string, unknown>,
        ...(states.length > 0 ? { states } : {})
      };
    });
}

/** A result field, so it costs no resident tokens (see the budget gate in tests/toolDisclosure.test.ts). */
export const ELEMENT_STYLES_NOTE =
  'Element styles dress every node of a type that does not set the parameter itself, so leave a control\'s look ' +
  'to its element style and set only what is particular to one node. Change a type\'s look for the whole app with ' +
  'set_element_style (find_tools({ group: "theme" })).';

function renderElementStyles(styles: Record<string, { parameters: Record<string, unknown> }>): string {
  const types = Object.keys(styles);
  if (types.length === 0) {
    return 'ELEMENT STYLES: none — every control you place draws the runtime\'s own look until its type has one: call set_element_style for each control type you use.';
  }
  const lines = types.map((t) => {
    const params = Object.entries(styles[t].parameters)
      .map(([k, v]) => `${k} ${String(v)}`)
      .join(', ');
    return `  ${t.replace('net.noodl.controls.', '')}: ${params}`;
  });
  return `ELEMENT STYLES (every node of the type wears these unless it sets the parameter itself):\n${lines.join('\n')}\n${ELEMENT_STYLES_NOTE}`;
}

/** Write tools — only when --allow-writes. */
export function registerStyleWriteTools(server: McpServer, binding: ProjectBinding): void {
  server.registerTool(
    'set_project_tokens',
    {
      title: 'Set project design tokens',
      description:
        'Override design token values for this project (e.g. change --primary to a brand colour). Only the ' +
        'overrides are stored; unlisted tokens keep their defaults. Token names must be CSS custom properties ' +
        '("--primary"). A value may be a literal ("#7c3aed", "12px") or a reference to another token ' +
        '("var(--blue-700)"). Nodes reference the token by name as "var(--primary)". Spell shadows, gradients, ' +
        "easing, durations and font families as get_style_vocabulary's COMPOSABLE SPELLINGS line says, or the " +
        'Styles panel opens them as raw text (validate_project warns).',
      inputSchema: {
        tokens: z
          .array(z.object({ name: z.string(), value: z.string() }))
          .min(1)
          .describe('Token overrides, e.g. [{ "name": "--primary", "value": "#7c3aed" }]')
      }
    },
    guarded((args: { tokens: Array<{ name: string; value: string }> }) => {
      const store = binding.require();
      const customTokens = upsertTokens(store, args.tokens);
      return jsonResult({
        ok: true,
        updated: args.tokens.map((t) => t.name),
        customTokenCount: customTokens.length,
        ...contrastWarnings(store)
      });
    })
  );

  server.registerTool(
    'set_style_preset',
    {
      title: 'Apply a style preset',
      description:
        'Adopt a built-in style preset for this project — a curated set of token overrides that gives a ' +
        'coherent look from the start. Applied as token overrides on top of the defaults (like ' +
        'set_project_tokens). A preset that names a typeface also copies its font files into noodl_modules ' +
        "(and removes a previous preset's font folder if nobody changed it). List available presets via " +
        'get_style_vocabulary (presets field).',
      inputSchema: {
        preset_id: z.string().describe(
          `One of: ${listVocabularyPresets()
            .map((p) => p.id)
            .join(', ')}`
        )
      }
    },
    guarded((args: { preset_id: string }) => {
      const store = binding.require();
      const preset = getPreset(args.preset_id);
      if (!preset) {
        throw new ToolError('not-found', `No style preset "${args.preset_id}".`, {
          availablePresets: listVocabularyPresets().map((p) => p.id)
        });
      }
      const entries = Object.entries(preset.tokens).map(([name, value]) => ({ name, value }));
      // P88 GAM-016 — the typeface travels with the tokens that name it. Reported, never fatal: the
      // tokens are the preset, and a font that could not be copied is named in `fonts.failed`, which
      // `validate_project`'s `font-face-not-shipped` repeats until it is fixed.
      const fonts = applyPresetFonts(store.projectDir, preset.id);
      // Modern = the defaults, so its override map is empty; clear overrides to
      // return to defaults rather than write an empty block.
      if (entries.length === 0) {
        store.writeDesignTokens(TOKEN_METADATA_KEY, null);
        return jsonResult({ ok: true, preset: preset.id, customTokenCount: 0, fonts });
      }
      const customTokens = upsertTokens(store, entries);
      return jsonResult({
        ok: true,
        preset: preset.id,
        updated: entries.map((e) => e.name),
        customTokenCount: customTokens.length,
        fonts,
        ...contrastWarnings(store)
      });
    })
  );
}
