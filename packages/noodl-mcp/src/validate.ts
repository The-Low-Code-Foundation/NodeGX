/**
 * Write-gate validation (SUB-008 policy, see docs/DESIGN.md):
 *
 *  1. Structural: Ajv schema check of the three candidate files.
 *  2. Semantic:   SUB-006 validator with `strict: true` — agents authoring
 *     fresh graphs are exactly the population for whom a typo'd node type must
 *     hard-fail (the diagnostic carries a suggestion). `allow_unknown_types`
 *     relaxes this per call for module-provided types the catalog can't know.
 *  3. Preconditions: the four checks the semantic validator cannot make —
 *     parameter values, backend requirements, navigation targets, page shape.
 *  4. Policy: `severity === 'error'`, plus the three warnings that block
 *     *authored* output (AAQ-005).
 *  5. Baseline comparison: for updates, only diagnostics this change *introduced*
 *     reject the write. A component that already carried strict-mode errors
 *     (legitimate module nodes) or a pre-existing dead navigation must stay
 *     editable — the gate is "don't make it worse".
 *
 * ⚠️ Steps 3 and 4 arrived with AAQ-005 and are the whole of that task's first
 * slice. Before it, this gate ran step 2 and stopped: `checkParameterValues`,
 * `checkBackendRequirements`, `checkNavigation` and `checkPageShape` appeared
 * nowhere in this package. The task file recorded the editor/MCP difference as
 * a *policy* one — "gates on `severity === 'error'` only" — but the filter was
 * never the problem; there was nothing for it to filter. An agent driving
 * Claude Code could write `variant: "primary"` (an error in the editor, and the
 * exact defect that silently discarded a build's styling) and this gate called
 * it clean.
 */

import * as fs from 'fs';
import * as path from 'path';

import { backendsRoot } from './backend/client';
import { catalogGeneration, catalogIndex } from './catalog';
import { KitAwareValidator } from './kitRefusal';
import {
  authoredNodes,
  authoredPreconditionDiagnostics,
  componentInterfaces,
  connectedInputs,
  declaredUrlPaths,
  dedupeDiagnostics,
  derivedPortIndices,
  DiagnosticCode,
  diagnosticKey,
  formatDiagnosticLine,
  isBlockingForAuthoredOutput,
  isComponentRef,
  portTypeShape,
  wireFormatFor,
  SCHEMA_IDS,
  SchemaValidator,
  SemanticValidator,
  settingsDiagnosticLookup,
  sortDiagnostics,
  styleWeightsOf,
  buildEffectiveTokens,
  checkFontFaces,
  checkTokenComposable,
  readStoredTokens,
  type Diagnostic,
  type FunctionSecurityPolicy,
  type CollectionWriteRules,
  type ValidationReport,
  type ComponentNodesView
} from './editor-deps';
import type { ComponentFiles } from './graph';
import type { ProjectStore } from './project/ProjectStore';
// P112-OWN019-TWOLOADERS — the preview's own read and gate, so the two cannot disagree.
import { readLegacyProject, resolveTarget as resolvePreviewTarget } from '../../noodl-preview/src/readProject';
import { validateLegacyProject, type PreviewReport } from '../../noodl-preview/src/validate';
import { drawnPortCheck } from './specPorts';
import { makeProjectVisualPredicate, type VisualTypePredicate } from './visualRoots';
import { listScriptPaths } from './tools/scriptTools';

let semanticValidator: SemanticValidator | undefined;
let validatorGeneration = -1;
function validator(): SemanticValidator {
  // Built over the *enriched* catalog index so validation and the catalog
  // tools can never disagree about a type.
  //
  // 🔴 CN-003 — re-built when the catalog changes. The project overlay is
  // installed at bind, which is *after* this module is loaded; a validator
  // memoised for the life of the process would be one built over built-ins
  // only, and its failure mode is invisible — it looks exactly like a project
  // whose kit types are unknown, which is the state the overlay exists to end.
  if (!semanticValidator || validatorGeneration !== catalogGeneration()) {
    // ISL-014 — the door's validator explains an unknown type from the kit overlay's state.
    semanticValidator = new KitAwareValidator(catalogIndex());
    validatorGeneration = catalogGeneration();
  }
  return semanticValidator;
}

export interface StructuralFailure {
  file: 'component.json' | 'nodes.json' | 'connections.json';
  errors: Array<{ path: string; message: string }>;
}

export interface WriteValidation {
  ok: boolean;
  /** Present when the structural (schema) check failed — semantic never ran. */
  structural?: StructuralFailure[];
  /** Diagnostics for the candidate component (sorted). */
  diagnostics: Diagnostic[];
  /**
   * Blocking diagnostics that did not exist before this change — these are what
   * reject a write. Named `newErrors` since SUB-008; since AAQ-005 the set is
   * "errors plus the three warnings that block authored output", which is what
   * the editor's loop has always rejected on.
   */
  newErrors: Diagnostic[];
  /** Blocking diagnostics that already existed on disk (updates only) — reported, not blocking. */
  preexistingErrors: Diagnostic[];
  summary: { errors: number; warnings: number; infos: number };
}

/**
 * Every component in the project as "name + nodes", with `overlay` (keyed by
 * legacy name) standing in for what is about to be written.
 *
 * The precondition checks need three project-wide facts the `NormProject` cannot
 * carry: which component names a navigation may resolve to, which `urlPath`
 * values exist, and (LAS-001) what each component's `Component Inputs` node
 * declares. The second needs node *parameters* and the third needs node *ports*,
 * neither of which normalization keeps.
 *
 * A component the registry lists but whose files will not read is skipped rather
 * than fatal, matching `review.ts`: a corrupt neighbour is not a reason to refuse
 * a write, it just means one fewer name resolves.
 */
export function authoredProjectViews(
  store: ProjectStore,
  overlay: ReadonlyMap<string, ComponentFiles>
): AuthoredView[] {
  const views: AuthoredView[] = [];
  const seen = new Set<string>();
  // GH27 — each view carries its component's wires too, so a check can follow an instance's value into the
  // component and see which port it lands on. Read from the same files, staged or on disk, as the nodes.
  const viewOf = (name: string, files: ComponentFiles): AuthoredView => ({
    name,
    nodes: files.nodes.nodes,
    connections: files.connections?.connections ?? []
  });
  for (const row of store.listComponents()) {
    seen.add(row.legacyName);
    const staged = overlay.get(row.legacyName);
    if (staged) {
      views.push(viewOf(row.legacyName, staged));
      continue;
    }
    try {
      views.push(viewOf(row.legacyName, store.peekComponent(row.path).files));
    } catch {
      views.push({ name: row.legacyName, nodes: [] });
    }
  }
  // Components the plan or this call is creating do not exist on disk yet.
  for (const [name, files] of overlay) {
    if (!seen.has(name)) views.push(viewOf(name, files));
  }
  return views;
}

/** A component as the precondition checks read it: its nodes and (GH27) its wires. */
export type AuthoredView = ComponentNodesView & { connections?: readonly AuthoredWire[] };

interface AuthoredWire {
  fromId: string;
  fromProperty: string;
  toId: string;
  toProperty: string;
}

/**
 * The precondition half of the gate, bound to this client (AAQ-005).
 *
 * `backend` is deliberately not supplied: this server has no view of the
 * project's `cloudservices` configuration, and the shared check reads an omitted
 * backend as "do not check" rather than "there is no backend" — the only honest
 * answer a caller that cannot tell can give.
 */
/**
 * DEF-009 — the `functions` block of the project's `nodegx.security.json`.
 *
 * `null` when the project has no policy file (the check then reads every
 * function as having no entry, which is the truth) and also when the file will
 * not parse — a broken policy is a louder problem than a missing rate limit,
 * and refusing every component write over it would make the security file able
 * to brick authoring. Never `undefined` from this client: this server always
 * knows the project root, so "cannot see the policy" is not a state it is in.
 */
export function projectSecurity(store: ProjectStore): FunctionSecurityPolicy | null {
  try {
    const raw = fs.readFileSync(path.join(store.projectDir, 'nodegx.security.json'), 'utf8');
    const parsed = JSON.parse(raw) as { functions?: FunctionSecurityPolicy };
    return parsed && typeof parsed === 'object' && parsed.functions && typeof parsed.functions === 'object'
      ? parsed.functions
      : null;
  } catch {
    return null;
  }
}

/**
 * P112 OWN-026 FIX-05 — the `defaults` and `collections` of the same `nodegx.security.json`: who may
 * write a collection, for `function-trusts-a-field-the-caller-wrote`. `null` (no file, or one that
 * will not parse) reads as "not known", which the check treats as "a caller may write it".
 *
 * P112 OWN-026 FIX-06 — with no project file, the rules of the backend the project is bound to
 * (`metadata.cloudservices.instanceId`, its `security.json`). An agent sets
 * them with `set_collection_permissions`, which writes the backend's file and never the project's:
 * without this the checks read "not known" after the agent had locked the collection.
 */
export function projectCollectionRules(store: ProjectStore): CollectionWriteRules | null {
  const read = (file: string): CollectionWriteRules | null => {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as CollectionWriteRules;
      return parsed && typeof parsed === 'object' ? { defaults: parsed.defaults ?? null, collections: parsed.collections ?? null } : null;
    } catch {
      return null;
    }
  };
  const own = path.join(store.projectDir, 'nodegx.security.json');
  if (fs.existsSync(own)) return read(own);
  try {
    const id: unknown = store.readCloudServices().instanceId;
    if (typeof id !== 'string' || id === '' || id.includes('/') || id.includes('..')) return null;
    return read(path.join(backendsRoot(), id, 'security.json'));
  } catch {
    return null;
  }
}

/**
 * REL-002a — the project's `settings.bodyScroll`, in the three states
 * `checkPageScroll` distinguishes.
 *
 * Never `undefined` from this client, for the same reason `projectSecurity` is never undefined:
 * this server always knows the project root, so "cannot read the project file" is not a state it
 * is in. A missing or unreadable `nodegx.project.json` therefore reads as `null` — the project has
 * not set it — which is the honest answer for a directory with no project file to decide in.
 */
export function projectBodyScroll(store: ProjectStore): boolean | null {
  try {
    const raw = fs.readFileSync(path.join(store.projectDir, 'nodegx.project.json'), 'utf8');
    const parsed = JSON.parse(raw) as { settings?: Record<string, unknown> };
    const value = parsed?.settings?.bodyScroll;
    return typeof value === 'boolean' ? value : null;
  } catch {
    return null;
  }
}

/**
 * DEF-013 — component names that resolve although no component exists for them
 * yet, over and above the ones `views` carries.
 *
 * The plan door supplies its own declared operations here. They are names ONLY,
 * deliberately: a planned component has no nodes, and adding it to `views` would
 * give it an empty interface rather than no interface — turning "unknown, do not
 * check" into "this component has no ports" for every instance of it.
 *
 * GAM-021 — `options.bodyScroll` is the setting a plan's apply will leave, which
 * the plan door resolves and passes. Omitted, the disk is read, so
 * `validate_component` and `validate_project` judge the project as it is.
 */
export function preconditionDiagnostics(
  store: ProjectStore,
  legacyName: string,
  candidate: ComponentFiles,
  views: readonly ComponentNodesView[],
  alsoResolvable: readonly string[] = [],
  options: { bodyScroll?: boolean | null } = {}
): Diagnostic[] {
  return authoredPreconditionDiagnostics({
    component: legacyName,
    // DEF-009 — null means "no policy file", never undefined: see projectSecurity.
    security: projectSecurity(store),
    collectionRules: projectCollectionRules(store),
    // REL-002a — null means "the project has not set it", never undefined: see projectBodyScroll.
    bodyScroll: options.bodyScroll !== undefined ? options.bodyScroll : projectBodyScroll(store),
    nodes: authoredNodes(candidate.nodes.nodes),
    components: [...views.map((v) => v.name), legacyName, ...alsoResolvable],
    urlPaths: declaredUrlPaths(views),
    // LAS-001 — from the same views, so a component this plan is about to create
    // resolves as an interface exactly when it resolves as a navigation target.
    // `authoredProjectViews` already overlays the staged candidates, which is
    // what makes a correct multi-component plan validate instead of being
    // charged for the order its operations happened to run in.
    interfaces: componentInterfaces(views),
    // DEF-002 §1(b)/§1(c) — the same views again, read for what an editor
    // adapter would mint rather than for what a Component Inputs node declares.
    derived: derivedPortIndices(views),
    // GAM-005 — the same views, counted for how many copies of each component are drawn.
    views,
    // LAS-012 — a `template` fed by a wire is a working list, and only the
    // candidate's own connections can say so.
    connections: connectedInputs(candidate.connections.connections),
    // FIX-007 — the same connections undigested. `connectedInputs` has dropped
    // the source port by the time it arrives, and a Function node's outputs are
    // half of what this checks.
    wires: candidate.connections.connections,
    // P109 ISL-005 — a Function's `uses` against the files in scripts/, read from disk now.
    scripts: listScriptPaths(store.projectDir),
    // P123-GH-LINTWEIGHT — a text that wears a style is weighted by it; undefined (unreadable) keeps the check quiet.
    styleWeights: projectStyleWeights(store),
    catalog: catalogIndex()
  })
    .concat(detachedVisualDiagnostics(legacyName, candidate, storeVisualPredicate(store)))
    .concat(fixedListDiagnostics(store, legacyName, candidate, views))
    .concat(instanceValueDiagnostics(legacyName, candidate, views));
}

/** P123-GH-LINTWEIGHT — the project's styles that set a weight, or undefined when the styles cannot be read. */
function projectStyleWeights(store: ProjectStore) {
  try {
    const styles = store.readStyles();
    // No styles file is "cannot tell", not "no style sets a weight": a legacy project keeps its variants elsewhere.
    return styles ? styleWeightsOf(styles as Parameters<typeof styleWeightsOf>[0]) : undefined;
  } catch {
    return undefined;
  }
}

const NUMERIC_VALUE = /^\s*-?\d+(\.\d+)?\s*$/;
const PIXELS_STRING = /^\s*(-?\d+(?:\.\d+)?)\s*px\s*$/;

/** OVN1203 — the pixel count a size-shaped value meant (`{value: 40, unit: "px"}`, `"40px"`), for a plain number port. */
function pixelsMeant(value: unknown): number | undefined {
  if (typeof value === 'string') {
    const m = PIXELS_STRING.exec(value);
    return m ? Number(m[1]) : undefined;
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const { value: v, unit } = value as { value?: unknown; unit?: unknown };
    if (typeof v === 'number' && Number.isFinite(v) && (unit === undefined || unit === 'px')) return v;
  }
  return undefined;
}

/**
 * GH27 (#27) — a value set on a component instance, judged by the port its `Component Inputs` port is wired to.
 *
 * The report: a Component Input named `height`, wired to the root Group's `height`, two instances setting different
 * heights, both drawing the same box, validation 0 errors. Renaming the input to `level` seemed to fix it. Measured
 * (`tests/gh27InstanceValueReachesItsPort.test.ts`), the NAME does nothing: `height` and `level` render identically in
 * every value shape. What decides it is the shape. `{value: 40, unit: "px"}` gives 40px and 120px. A bare 40 is merged
 * into the port's `%` and, on a column parent's main axis, becomes flex-grow 40, so the box is 0px tall. A string
 * "40px" is not a size to the runtime (`dimensions/not-a-dimension`) and the port keeps its 100% default.
 *
 * Every one of those values is refused or warned about when it is written on the Group itself (`unitless-dimension`,
 * `invalid-parameter-value`). On an instance nothing looked, because an instance's parameters are not catalog ports.
 * So this follows the value: instance parameter → the component's `Component Inputs` port of that name → each node
 * port it is wired to → that port's own value rules, reported on the instance under the codes the same value would
 * get on the port itself. Only ports that carry units (sizes), which is the family where a value is accepted, merged,
 * and lands as something else. A wire into another instance, or through any node in between, is not followed.
 *
 * OVN1203-CIRCLESIZEOBJECT — and plain `number` ports, the other half of that family: a size taken as a bare number of
 * pixels, `Circle.size` the one measured (`tests/ovn1203CircleSizeTakesANumber.test.ts`). The Circle hands the value
 * to `<svg width height>` and its path maths as it comes, so `{value: 40, unit: "px"}` drew an empty 300×150 box (the
 * SVG default for a width of "[object Object]") and `"40px"` an empty 40 px box (its path all NaN). On the Circle
 * itself both were already refused ("expects a number"); on an instance nothing looked, and the object form is the
 * one this check teaches for a units port next door. When the wrong value still says how many pixels it meant, the
 * number is the suggestion.
 */
export function instanceValueDiagnostics(
  legacyName: string,
  candidate: ComponentFiles,
  views: readonly ComponentNodesView[]
): Diagnostic[] {
  const byName = new Map(views.map((v) => [v.name, v as AuthoredView]));
  const catalog = catalogIndex();
  const out: Diagnostic[] = [];
  for (const node of candidate.nodes.nodes ?? []) {
    if (!isComponentRef(node.type) || !node.parameters) continue;
    const target = byName.get(node.type);
    if (!target?.connections?.length) continue;
    const inputIds = new Set(target.nodes.filter((n) => n.type === 'Component Inputs' && n.id).map((n) => n.id as string));
    if (inputIds.size === 0) continue;
    const where = node.label ? `"${node.label}"` : node.id;

    for (const [name, value] of Object.entries(node.parameters)) {
      if (value === undefined || value === null) continue;
      if (typeof value === 'string' && value.startsWith('var(')) continue;
      if (typeof value === 'object' && (value as { mode?: unknown }).mode === 'expression') continue;

      for (const wire of target.connections) {
        if (!inputIds.has(wire.fromId) || wire.fromProperty !== name) continue;
        const into = target.nodes.find((n) => n.id === wire.toId);
        if (!into || isComponentRef(into.type)) continue;
        const port = catalog.getPort(into.type, 'input', wire.toProperty);
        const shape = portTypeShape(port);
        if (!shape) continue;
        const plainNumber = shape.name === 'number' && !shape.units?.length;
        if (!shape.units?.length && !plainNumber) continue;

        const intoName = `${into.type} "${into.label ?? into.id}"`;
        const via =
          `"${name}" on instance ${where} is wired, inside ${node.type}, to ${intoName}'s "${wire.toProperty}"` +
          ' through its Component Inputs, so it gets that port\'s rules';
        const location = {
          component: legacyName,
          nodeId: node.id,
          nodeType: node.type,
          ...(node.label ? { nodeLabel: node.label } : {}),
          port: name,
          plug: 'input' as const
        };
        if (plainNumber) {
          const problem = wireFormatFor(port)?.check(value, shape);
          if (!problem) continue;
          const pixels = pixelsMeant(value);
          out.push({
            code: DiagnosticCode.InvalidParameterValue,
            severity: problem.severity,
            message:
              `${via}: ${problem.message}` +
              (pixels !== undefined ? ` That port takes a plain number, not a size with a unit: write ${pixels}.` : ''),
            location,
            ...(pixels !== undefined ? { suggestion: JSON.stringify(pixels) } : {})
          });
          break;
        }
        // The unit a bare number merges into: the one the port is holding (an authored value), else its default.
        const held = into.parameters?.[wire.toProperty] as { unit?: unknown } | undefined;
        const unit = typeof held?.unit === 'string' ? held.unit : shape.defaultUnit || (shape.units ?? [])[0];
        const bare = (typeof value === 'number' && Number.isFinite(value)) || (typeof value === 'string' && NUMERIC_VALUE.test(value));
        if (bare) {
          if (unit !== '%') continue;
          out.push({
            code: DiagnosticCode.UnitlessDimension,
            severity: 'warning',
            message:
              `${via}. ${JSON.stringify(value)} is a bare number, so it arrives as ${JSON.stringify(`${value}%`)}: ` +
              'that port is read as a percentage, and on its parent\'s main axis a percentage becomes flex-grow, not a ' +
              'size. Write the object form to say which unit you mean.',
            location,
            alternatives: [JSON.stringify({ value: Number(value), unit: 'px' }), JSON.stringify({ value: Number(value), unit: '%' })]
          });
          break;
        }
        const problem = wireFormatFor(port)?.check(value, shape);
        if (!problem) continue;
        out.push({
          code: DiagnosticCode.InvalidParameterValue,
          severity: problem.severity,
          message: `${via}: ${problem.message}`,
          location,
          ...(problem.suggestion !== undefined ? { suggestion: problem.suggestion } : {}),
          ...(problem.alternatives ? { alternatives: problem.alternatives } : {})
        });
        break;
      }
    }
  }
  return out;
}

/** The OWN-027 suggestion, as the P128 plan words it. */
export const FIXED_LIST_SUGGESTION = "a fixed list is an option set, see get_example('option-set')";

type StepNode = { id?: string; type: string; label?: string; parameters?: Record<string, unknown> | null };

/** A `Set Variable` that types a string into a named variable: its Value is a parameter and nothing is wired into it. */
function typedLiteral(node: StepNode, wiredValue: (id: string) => boolean): { variable: string; value: string } | null {
  if (node.type !== 'Set Variable') return null;
  const p = node.parameters ?? {};
  const setWith = p.setWith;
  if (setWith !== undefined && setWith !== 'string') return null;
  if (typeof p.name !== 'string' || p.name === '' || typeof p.value !== 'string' || p.value === '') return null;
  if (node.id !== undefined && wiredValue(node.id)) return null;
  return { variable: p.name, value: p.value };
}

/**
 * P128 S2 (OWN-027) — two `Set Variable` steps typing literals into one variable are a fixed list, written as strings.
 *
 * Muddy Paws Shelter (audit §1.3): `Set language to English` and `Set language to French` in `/Components/Header`,
 * `"en"` and `"fr"` typed into `language`, read back by a `/Components/T` Expression per text. Canon rule 5 says what it
 * is instead: a `Static Data` node in its own component under `Option sets/<Name>`, the choice taken from the list.
 *
 * Counted over the whole project (a second step typing into the same variable may be on another page), reported on
 * the component being judged, once per variable, at its first such step. `info` with the suggestion, never an error
 * or a blocking warning: the graph works, and a person may want two buttons that each say one word. A Value wired from
 * somewhere is not a literal and is not counted; another component's wires are read from disk, so a component this
 * same plan creates is read as having none.
 */
export function fixedListDiagnostics(
  store: ProjectStore,
  legacyName: string,
  candidate: ComponentFiles,
  views: readonly ComponentNodesView[]
): Diagnostic[] {
  const wiredIn = (connections: readonly { toId: string; toProperty: string }[] | undefined) => {
    const ids = new Set((connections ?? []).filter((c) => c.toProperty === 'value').map((c) => c.toId));
    return (id: string) => ids.has(id);
  };
  const own = new Map<string, Array<{ node: StepNode; value: string }>>();
  const ownWired = wiredIn(candidate.connections.connections);
  for (const node of (candidate.nodes.nodes ?? []) as StepNode[]) {
    const lit = typedLiteral(node, ownWired);
    if (!lit) continue;
    if (!own.has(lit.variable)) own.set(lit.variable, []);
    own.get(lit.variable)!.push({ node, value: lit.value });
  }
  if (own.size === 0) return [];

  const elsewhere = new Map<string, Array<{ component: string; label?: string; value: string }>>();
  for (const view of views) {
    if (view.name === legacyName) continue;
    if (!view.nodes.some((n) => n.type === 'Set Variable')) continue;
    let wired = (_id: string) => false;
    try {
      if (store.resolve(view.name)) wired = wiredIn(store.peekComponent(view.name).files.connections.connections);
    } catch {
      /* unreadable on disk: read as having no wires */
    }
    for (const node of view.nodes as readonly StepNode[]) {
      const lit = typedLiteral(node, wired);
      if (!lit || !own.has(lit.variable)) continue;
      if (!elsewhere.has(lit.variable)) elsewhere.set(lit.variable, []);
      elsewhere.get(lit.variable)!.push({ component: view.name, label: node.label, value: lit.value });
    }
  }

  const out: Diagnostic[] = [];
  for (const [variable, steps] of own) {
    const others = elsewhere.get(variable) ?? [];
    const count = steps.length + others.length;
    if (count < 2) continue;
    const values = [...new Set([...steps.map((s) => s.value), ...others.map((o) => o.value)])];
    const named = [
      ...steps.map((s) => `"${s.node.label ?? s.node.id}"`),
      ...others.map((o) => `"${o.label ?? 'a step'}" in ${o.component}`)
    ];
    const first = steps[0].node;
    out.push({
      code: DiagnosticCode.FixedListAsLiterals,
      severity: 'info',
      message:
        `${count} Set Variable steps type ${values.map((v) => `"${v}"`).join(', ')} into the variable "${variable}" ` +
        `(${named.join(', ')}): a fixed list written as strings, so the next value means another step and another ` +
        'literal, and NodeGX Studio has no list to show the person.',
      location: { component: legacyName, nodeId: first.id, nodeType: first.type, nodeLabel: first.label },
      suggestion: FIXED_LIST_SUGGESTION
    });
  }
  return out;
}

/** "Does a node of this type draw?", with the project's components resolved — `projectVisualPredicate`'s answer. */
function storeVisualPredicate(store: ProjectStore): VisualTypePredicate {
  return makeProjectVisualPredicate((legacyName) => {
    if (!store.resolve(legacyName)) return undefined;
    try {
      return store.peekComponent(legacyName).files.nodes.nodes ?? [];
    } catch {
      return undefined;
    }
  });
}

/**
 * P112-S14-DETACHEDVISUAL — a visual node the runtime never mounts.
 *
 * The runtime draws a component from its `visualRoots` and what hangs under them (`componentinstance.ts`). An explicit
 * `visual_roots` is kept verbatim (AWP-001), so a visual node with no parent that the list leaves out is never mounted:
 * OWN-015's stranger round used a hidden `Video` as an audio player beside `visualRoots: ["row"]`, wired `src` and
 * `play`, validated 0 errors, and the tap played nothing. Moved under the row, the same tap played the WAV to the end.
 *
 * Only when the list is non-empty: a component with no `visualRoots` at all draws nothing, which is F43's check, and a
 * file the editor saved can't hold this state (it re-derives the list). One warning per detached subtree, on its top
 * node. A warning, not an error: the write is legal and a person may keep a spare node on the canvas.
 */
export function detachedVisualDiagnostics(
  legacyName: string,
  candidate: ComponentFiles,
  isVisual: VisualTypePredicate
): Diagnostic[] {
  const roots = candidate.nodes.visualRoots;
  const nodes = candidate.nodes.nodes ?? [];
  if (!roots || roots.length === 0) return [];
  const listed = new Set(roots);
  const isChild = new Set<string>();
  for (const node of nodes) for (const child of node.children ?? []) isChild.add(child);
  const rootNames = nodes
    .filter((n) => listed.has(n.id))
    .map((n) => `"${n.label ?? n.id}"`)
    .join(', ');

  const out: Diagnostic[] = [];
  for (const node of nodes) {
    if (listed.has(node.id) || node.parent !== undefined || isChild.has(node.id)) continue;
    if (!isVisual(node.type)) continue;
    const name = node.label ? `"${node.label}"` : node.id;
    out.push({
      code: DiagnosticCode.DetachedVisualNode,
      severity: 'warning',
      message:
        `${node.type} ${name} is outside the visual tree: it has no parent and visualRoots lists only ${rootNames}, ` +
        'so it is never drawn and anything wired into it (play, src, text…) does nothing.',
      location: { component: legacyName, nodeId: node.id, nodeType: node.type, nodeLabel: node.label },
      suggestion: `Put ${name} under ${rootNames.split(', ')[0]} (a hidden player can sit there with opacity 0), or add "${node.id}" to visual_roots.`
    });
  }
  return out;
}

function structuralCheck(files: ComponentFiles): StructuralFailure[] {
  const schemaValidator = new SchemaValidator();
  const failures: StructuralFailure[] = [];
  const checks: Array<[StructuralFailure['file'], string, unknown]> = [
    ['component.json', SCHEMA_IDS.COMPONENT, files.component],
    ['nodes.json', SCHEMA_IDS.NODES, files.nodes],
    ['connections.json', SCHEMA_IDS.CONNECTIONS, files.connections]
  ];
  for (const [file, schemaId, data] of checks) {
    const result = schemaValidator.validate(schemaId as Parameters<SchemaValidator['validate']>[0], data);
    if (!result.valid) {
      failures.push({
        file,
        errors: result.errors.map((e) => ({ path: e.path, message: e.message }))
      });
    }
  }
  return failures;
}

/** A component's legacy name, as `listComponents` and the port builder spell it. */
export function legacyNameOf(key: string, files: ComponentFiles): string {
  return files.component.path ?? '/' + key;
}

/**
 * Validate a candidate create/update for `key`. `baseline` is the on-disk
 * files before the change (undefined for creates).
 */
export function validateCandidate(
  store: ProjectStore,
  key: string,
  candidate: ComponentFiles,
  baseline: ComponentFiles | undefined,
  options: { allowUnknownTypes?: boolean } = {}
): WriteValidation {
  const structural = structuralCheck(candidate);
  if (structural.length > 0) {
    return {
      ok: false,
      structural,
      diagnostics: [],
      newErrors: [],
      preexistingErrors: [],
      summary: { errors: structural.reduce((n, f) => n + f.errors.length, 0), warnings: 0, infos: 0 }
    };
  }

  const strict = !options.allowUnknownTypes;
  const name = candidate.component.path ?? key;
  const candidateProject = store.buildNormProject({ replace: { key, files: candidate } });
  // NSP-020 R19 — a wire to a port the node's spec does not draw is refused, judged on the project this write leaves
  const report = validator().validateComponent(candidateProject, name, { strict, drawnPorts: drawnPortCheck(store, new Map([[legacyNameOf(key, candidate), candidate]])), settingsDiagnostics: settingsDiagnosticLookup });

  const views = authoredProjectViews(store, new Map([[name, candidate]]));
  const diagnostics = dedupeDiagnostics([
    ...report.diagnostics,
    ...preconditionDiagnostics(store, name, candidate, views)
  ]);

  let preexistingKeys = new Set<string>();
  if (baseline) {
    const baselineName = baseline.component.path ?? key;
    const baselineProject = store.buildNormProject({ replace: { key, files: baseline } });
    const baselineReport = validator().validateComponent(baselineProject, baselineName, { strict, drawnPorts: drawnPortCheck(store, new Map([[legacyNameOf(key, baseline), baseline]])), settingsDiagnostics: settingsDiagnosticLookup });
    // Exempted on **blocking** identity, not on `severity === 'error'`, and
    // over the same four preconditions the candidate is judged by — the editor's
    // rule, and the correction AAQ-005 made to it after this package's own
    // fixture proved the cost. `/Pages/Home` there carries a `RouterNavigate`
    // with no target; adding one unrelated Text node to that component was
    // rejected for a dead button the agent had never touched, and its only
    // available repair would have been to delete the node.
    //
    // Baselining the project-relative checks is safe because the baseline is
    // validated against *today's* project: a link broken by someone else's
    // deletion is already in this set and forgiven, while one the candidate
    // breaks itself is not and still blocks.
    const baselineViews = authoredProjectViews(store, new Map([[baselineName, baseline]]));
    const baselineDiagnostics = dedupeDiagnostics([
      ...baselineReport.diagnostics,
      ...preconditionDiagnostics(store, baselineName, baseline, baselineViews)
    ]);
    preexistingKeys = new Set(baselineDiagnostics.filter(isBlockingForAuthoredOutput).map(diagnosticKey));
  }

  const blocking = diagnostics.filter(isBlockingForAuthoredOutput);
  const newErrors = blocking.filter((d) => !preexistingKeys.has(diagnosticKey(d)));
  const preexistingErrors = blocking.filter((d) => preexistingKeys.has(diagnosticKey(d)));

  return {
    ok: newErrors.length === 0,
    diagnostics: sortDiagnostics(diagnostics),
    newErrors,
    preexistingErrors,
    summary: {
      errors: diagnostics.filter((d) => d.severity === 'error').length,
      warnings: diagnostics.filter((d) => d.severity === 'warning').length,
      infos: diagnostics.filter((d) => d.severity === 'info').length
    }
  };
}

/**
 * Validate the effect of deleting `key`: diagnostics that would appear in
 * *other* components (unresolved component refs).
 */
export function validateDeletion(store: ProjectStore, key: string): Diagnostic[] {
  const before = validator().validate(store.buildNormProject(), {});
  const beforeKeys = new Set(before.diagnostics.map(diagnosticKey));
  const after = validator().validate(store.buildNormProject({ remove: key }), {});
  return after.diagnostics.filter((d) => !beforeKeys.has(diagnosticKey(d)));
}

/**
 * Info diagnostics that report **that a check did not run**, rather than that
 * something is wrong.
 *
 * Both are emitted unconditionally by their checkers, deliberately (CN-010), and
 * the sibling pipeline has always filtered them: `rules/parameterValue` drops
 * `severity === 'info'` unless `emitDynamicPortInfo`, and `--info` on
 * `scripts/validate-project.ts` is the flag that turns them back on. Composing
 * the preconditions here without the same filter would add **1,355** notes to a
 * single `validate_project` over the 94-project corpus — 93% of everything the
 * preconditions produce — and bury the 24 errors underneath them.
 *
 * ⚠️ Filtered by **code, not by severity**. `MonotoneTypography` is also an
 * `info` and it is a finding, not a skip note: it says a page renders every word
 * at one weight, which is true and worth reading. A severity filter — the shape
 * `rules/parameterValue` uses, correct there because `checkParameterValues`
 * emits no other info — would silently drop it here.
 */
const SKIP_NOTE_CODES: ReadonlySet<string> = new Set<string>([
  DiagnosticCode.DynamicPortSkipped,
  DiagnosticCode.UnknownTypeCheckSkipped
]);

/** A skip note standing for several: `count` of them, in one line. */
export type FoldedDiagnostic = Diagnostic & { count?: number };

const FOLD_LIST_MAX = 40;

const FOLD_LEAD: Record<string, (n: number) => string> = {
  [DiagnosticCode.DynamicPortSkipped]: (n) =>
    `${n} nodes set parameters the catalog sees no port for, because their type makes those ports at run time, so ` +
    'those parameters were not checked (a misspelt name is not caught here; get_node_type on the type says how it ' +
    'makes them):',
  [DiagnosticCode.UnknownTypeCheckSkipped]: (n) =>
    `${n} nodes were not checked because their type is not in the node catalog (a module's or a kit's own type):`
};

/** `"value"`, `"a", "b"` — the parameters a dynamic-port note names, read off its one sentence (`parameterValues.ts`). */
function namedParameters(message: string): string {
  const m = /^Parameters? ((?:"[^"]*"(?:, )?)+) on /.exec(message);
  return m ? ` ${m[1]}` : '';
}

/**
 * P112 OWN-028 AC1 (`P112-OWN027-WARNBLOCKS`) — a refusal's line says what the diagnostic DID, not the severity it
 * was written with.
 *
 * `AUTHORED_BLOCKING_WARNINGS` refuses a write on a handful of warnings (`repeated-sibling-subtree` among them), and
 * the refusal printed them as `WARN [code] …` — so its only reason read as advice. OWN-027's harness triaged
 * rejections by severity, found no `error`, and skipped three runs' list sections and with them the whole apply. A
 * model reading the same text gets the same mixed message. A warning that refused the write is printed `BLOCKS`; an
 * error keeps `ERROR`, which already means "refused".
 */
export function formatRefusalLine(diagnostic: Diagnostic): string {
  const line = formatDiagnosticLine(diagnostic);
  return diagnostic.severity === 'error' ? line : line.replace(/^[A-Z]+ /, 'BLOCKS ');
}

/**
 * P112 OWN-026 FIX-04 D — a write's answer says once that some checks did not run, not once per node.
 *
 * The skip notes above say that a check did not run, and `validate_project` has always left them out. A write's
 * answer carried every one, every time: in t2-nodegx-c03, 19 `dynamic-port-skipped` notes on one page (a Set
 * Variable's `value` port follows its variable, so each one draws one) were 12k of a 13.5k answer, sent back
 * unchanged on six writes in a row, and they were 212 of the round's ~240 write diagnostics. Two or more notes of a
 * code become one line that names each node and the parameters left unchecked (so a misspelt name on a dynamic-port
 * node is still in the answer). A single note stays as it was. Findings keep their place, before the folded lines.
 * Measured on c01–c03's write answers: 71–73% fewer characters.
 */
export function foldSkipNotes(diagnostics: readonly Diagnostic[]): FoldedDiagnostic[] {
  const notes = new Map<string, Diagnostic[]>();
  for (const d of diagnostics) {
    if (!SKIP_NOTE_CODES.has(d.code)) continue;
    notes.set(d.code, [...(notes.get(d.code) ?? []), d]);
  }
  const folded = [...notes.entries()].filter(([, list]) => list.length >= 2);
  if (folded.length === 0) return [...diagnostics];
  const foldedCodes = new Set(folded.map(([code]) => code));
  const out: FoldedDiagnostic[] = diagnostics.filter((d) => !foldedCodes.has(d.code));
  for (const [code, list] of folded) {
    const byType = new Map<string, string[]>();
    for (const d of list.slice(0, FOLD_LIST_MAX)) {
      const type = d.location.nodeType ?? '?';
      const where = d.location.nodeId ?? d.location.nodeLabel ?? '?';
      const at = code === DiagnosticCode.DynamicPortSkipped ? `${where}${namedParameters(d.message)}` : where;
      byType.set(type, [...(byType.get(type) ?? []), at]);
    }
    const listed = [...byType.entries()].map(([type, ats]) => `${type}: ${ats.join(', ')}`).join('; ');
    const more = list.length > FOLD_LIST_MAX ? `; +${list.length - FOLD_LIST_MAX} more` : '';
    const lead = FOLD_LEAD[code]?.(list.length) ?? `${list.length} nodes were not checked by one check:`;
    const components = [...new Set(list.map((d) => d.location.component))];
    out.push({
      code: code as Diagnostic['code'],
      severity: 'info',
      message: `${lead} ${listed}${more}.`,
      location: { component: components.length === 1 ? components[0] : components.join(', ') },
      count: list.length
    });
  }
  return out;
}

/**
 * The precondition half, for components already on disk.
 *
 * A component whose files will not read is skipped rather than fatal — the same
 * convention `authoredProjectViews` follows directly above, for the same reason:
 * a corrupt neighbour means one fewer name resolves, not that the project cannot
 * be reported on.
 */
function onDiskPreconditions(
  store: ProjectStore,
  views: readonly ComponentNodesView[],
  targets: readonly { key: string; name: string }[],
  emitSkipNotes: boolean
): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const target of targets) {
    let files: ComponentFiles;
    try {
      files = store.readComponent(target.key).files;
    } catch {
      continue;
    }
    for (const diagnostic of preconditionDiagnostics(store, target.name, files, views)) {
      if (!emitSkipNotes && SKIP_NOTE_CODES.has(diagnostic.code)) continue;
      out.push(diagnostic);
    }
  }
  return out;
}

/**
 * On-demand validation of the current on-disk project or one component.
 *
 * 🔴 **DEF-002 AC6 — this ran the `SemanticValidator` and stopped**, so all
 * thirteen precondition checks were invisible to `validate_component` and
 * `validate_project` while `validateCandidate`, the door that lets a write in,
 * composed every one of them. **An agent calling `validate_project` to check its
 * own work got a strictly weaker answer than the gate that accepted it**, and no
 * amount of new `rules/` could have changed that: a precondition is precisely the
 * question `NormNode` cannot carry the data to ask.
 *
 * The measured consequence, on the project this server was bound to while the
 * fix was written: `Puppy test 3`'s `/Pages/Admin` wires `query.items` into the
 * Function node port `items`, and a Function node's ports are prefixed
 * (`in-items`, `out-text` — `simplejavascript.ts` registers them that way). The
 * wire reaches nothing and the canvas says "Target port doesn't exist".
 * `nonexistentPort` is right to skip it, because those ports are mined from the
 * script rather than declared; `checkFunctionNodePorts` is the check that can see
 * it, and it did not run here. `validate_project` called that project clean.
 *
 * ## Calibrated before switching on, because the population is not the write
 * gate's
 *
 * Several of these checks were calibrated against graphs an agent had just
 * written, and this door also runs over hand-authored and imported projects, so
 * the cost was measured rather than assumed —
 * `scripts/def-002-corpus-preconditions.ts`, one pass, all thirteen at once,
 * counting only diagnostics the semantic validator does not **already** report
 * (`rules/parameterValue` has run `checkParameterValues` here since D13, so the
 * naive count double-counts it badly):
 *
 * | population | errors | warnings | skip notes |
 * |---|---|---|---|
 * | 94-project corpus | **24** | 69 | 1,355 → filtered |
 * | the 3 shipped examples | **0** | **0** | 12 → filtered |
 *
 * All 24 errors were read: 16 `unprefixed-function-port` (verified against the
 * runtime's `in-`/`out-` registration and against the wires on disk), 5
 * `repeater-without-template`, 3 `repeater-with-visual-children`. Every one is a
 * true positive on a graph that does not do what its author wrote. D13's
 * precedent applies exactly — *"expect this to go red on real projects; that is
 * the point, and it must not be softened"* — and it costs nothing to be red
 * here: this door **reports**, it does not reject, so a backlog surfaces without
 * blocking anybody's edit. The write gate's policy set
 * (`AUTHORED_BLOCKING_WARNINGS`) is untouched and still applies only where a
 * write is being accepted.
 *
 * `backend` stays unsupplied, as in {@link preconditionDiagnostics}: this server
 * cannot see `cloudservices`, and an omitted backend reads as "do not check"
 * rather than "there is no backend".
 */
export function validateOnDisk(
  store: ProjectStore,
  options: { component?: string; strict?: boolean; emitSkipNotes?: boolean }
): { report: ValidationReport; target?: string } {
  const project = store.buildNormProject();
  // NSP-020 R19 — the same wire check a write meets, so a check before a write says what the write will
  // P107 R40 — a node's settings-only warnings, from its spec (settingsDiagnosticLookup.ts)
  const validatorOptions = { strict: options.strict ?? false, drawnPorts: drawnPortCheck(store), settingsDiagnostics: settingsDiagnosticLookup };
  const views = authoredProjectViews(store, new Map());
  const emitSkipNotes = options.emitSkipNotes === true;

  if (options.component !== undefined) {
    const stored = store.readComponent(options.component);
    const name = stored.files.component.path ?? stored.key;
    const report = validator().validateComponent(project, name, validatorOptions);
    return {
      report: withPreconditions(report, onDiskPreconditions(store, views, [{ key: stored.key, name }], emitSkipNotes)),
      target: stored.key
    };
  }

  const report = validator().validate(project, validatorOptions);
  const rows = store.listComponents();
  const targets = rows.map((row) => ({ key: row.path, name: row.legacyName }));
  const root = rows.find((row) => row.type === 'root') ?? rows[0];
  return {
    report: withPreconditions(report, [
      ...onDiskPreconditions(store, views, targets, emitSkipNotes),
      ...fontFaceDiagnostics(store, root ? root.legacyName : ''),
      ...tokenComposableDiagnostics(store, root ? root.legacyName : ''),
      ...previewGateDiagnostics(store, report.diagnostics)
    ])
  };
}

/**
 * P112-OWN019-TWOLOADERS — what the preview and `nodegx deploy` would refuse, read the way they read it.
 *
 * This validator reads each `nodes.json` flat. The preview and the deploy rebuild the project through the editor's
 * io engine, which walks `children`, and gate on the result (`@nodegx/preview`'s `readLegacyProject` +
 * `validateLegacyProject`, imported here rather than restated). A graph one reader tolerates and the other refuses
 * read as "done" to the agent and as a blank page to the person (a child listed twice: 0 errors here, 38
 * `duplicate-node-id` there). So the gate runs here too, and every ERROR it raises that this pass did not is
 * reported, worded as what it is. Warnings are not gates there, so they are not repeated. A project the io engine
 * cannot read at all is left to this pass's own read diagnostics.
 */
function previewGateDiagnostics(store: ProjectStore, flat: readonly Diagnostic[]): Diagnostic[] {
  let gate: PreviewReport;
  try {
    const { format } = resolvePreviewTarget(store.projectDir);
    const { legacy } = readLegacyProject(store.projectDir, format);
    gate = validateLegacyProject(legacy as unknown as Parameters<typeof validateLegacyProject>[0]);
  } catch {
    return [];
  }
  const key = (code: string, component: string, nodeId?: string) => `${code}|${component}|${nodeId ?? ''}`;
  const seen = new Set(flat.filter((d) => d.severity === 'error').map((d) => key(d.code, d.location.component, d.location.nodeId)));
  return gate.diagnostics
    .filter((d) => d.severity === 'error' && !seen.has(key(d.code, d.component, d.nodeId)))
    .map((d) => ({
      code: d.code as DiagnosticCode,
      severity: 'error' as const,
      message: `The preview and \`nodegx deploy\` refuse this (they read the component as a tree, through children): ${d.message}`,
      location: {
        component: d.component,
        ...(d.nodeId ? { nodeId: d.nodeId } : {}),
        ...(d.nodeType ? { nodeType: d.nodeType } : {}),
        ...(d.nodeLabel ? { nodeLabel: d.nodeLabel } : {}),
        ...(d.port ? { port: d.port } : {})
      },
      ...(d.suggestion ? { suggestion: d.suggestion } : {})
    }));
}

/**
 * P102 CMP-009 — a custom shadow, gradient, easing, duration or font token the Styles panel's
 * composer cannot open. Project-wide, once per token, against the root component, through the
 * same codec the composer reads with.
 */
function tokenComposableDiagnostics(store: ProjectStore, component: string): Diagnostic[] {
  const tokens = [...buildEffectiveTokens(readStoredTokens(store.designTokenMetaSource())).values()];
  return checkTokenComposable({ tokens, component });
}

/**
 * P88 GAM-016 (R16 (c)) — a family token naming a face no module stylesheet declares.
 *
 * Project-wide, so only `validate_project` asks it, once, against the root component. The
 * stylesheets are the ones each `noodl_modules/<dir>/manifest.json` lists under
 * `browser.stylesheets`, which is exactly the set the viewer links into the page.
 */
function fontFaceDiagnostics(store: ProjectStore, component: string): Diagnostic[] {
  const tokens = [...buildEffectiveTokens(readStoredTokens(store.designTokenMetaSource())).values()];
  return checkFontFaces({ tokens, stylesheets: moduleStylesheets(store.projectDir), component });
}

function moduleStylesheets(projectDir: string): string[] {
  const modulesDir = path.join(projectDir, 'noodl_modules');
  let dirs: string[];
  try {
    dirs = fs.readdirSync(modulesDir);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const dir of dirs) {
    let manifest: { browser?: { stylesheets?: unknown } };
    try {
      manifest = JSON.parse(fs.readFileSync(path.join(modulesDir, dir, 'manifest.json'), 'utf8'));
    } catch {
      continue;
    }
    const sheets = manifest?.browser?.stylesheets;
    if (!Array.isArray(sheets)) continue;
    for (const sheet of sheets) {
      if (typeof sheet !== 'string') continue;
      try {
        out.push(fs.readFileSync(path.join(projectDir, sheet), 'utf8'));
      } catch {
        // A stylesheet the manifest names but the folder lacks declares nothing, which is the finding.
      }
    }
  }
  return out;
}

/**
 * Merge the precondition findings into a semantic report and re-count.
 *
 * 🔴 Deduped, and that is load-bearing rather than tidy. The two sources overlap
 * on purpose since D13 — `rules/parameterValue` runs the same
 * `checkParameterValues` the precondition set does — so a naive concatenation
 * reports **every parameter-value finding twice**, in the readable list and in
 * `summary.errors` alike. A rejection naming one mistake twice reads as two
 * mistakes. `diagnosticKey` is what makes the two copies collapse.
 *
 * `nodesChecked` and `endpointsChecked` are carried through untouched: the
 * preconditions examined the same nodes, so adding to those counters would
 * report the project as twice its size.
 */
function withPreconditions(report: ValidationReport, preconditions: readonly Diagnostic[]): ValidationReport {
  if (preconditions.length === 0) return report;
  const diagnostics = dedupeDiagnostics([...report.diagnostics, ...preconditions]);
  return {
    diagnostics,
    summary: {
      ...report.summary,
      errors: diagnostics.filter((d) => d.severity === 'error').length,
      warnings: diagnostics.filter((d) => d.severity === 'warning').length,
      infos: diagnostics.filter((d) => d.severity === 'info').length
    }
  };
}
