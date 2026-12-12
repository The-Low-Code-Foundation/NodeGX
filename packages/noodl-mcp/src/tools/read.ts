/**
 * Read tools: get_project_info, list_components, get_component,
 * search_project, explain_component. Always registered.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';


import { callHint, clientProfile } from '../clientProfile';
import { swapAll } from '../instructions';
import { describeComponent } from '../describe';
import { projectGraphText } from '../graphText';
import {
  AUTHORING_TRAPS,
  BACKEND_DOCTRINE_MD,
  DECOMPOSITION_DOCTRINE_MD,
  DESIGN_DOCTRINE_MD,
  INTERFACE_DOCTRINE_MD,
  isComponentRef,
  refToPath,
  unfoldNodeComment
} from '../editor-deps';
import { ToolError } from '../errors';
import type { ProjectBinding } from '../project/ProjectBinding';
import type { ProjectStore } from '../project/ProjectStore';
import type {
  ExplainComponentResponse,
  GetComponentResponse,
  ListComponentsResponse,
  ProjectInfoResponse,
  ProjectKitsReport,
  SearchMatch,
  SearchProjectResponse
} from './responses';
import { currentKitOverlay } from '../kitOverlay';
import { dependencyNote } from '../kitRefusal';
import type { KitHealthDiagnostic } from '@nodegx/kit-catalog';
import { userProfileForPrompt } from '../userProfile';
import { guarded, jsonResult } from './util';
import type { SectionName } from '../guidance';
import { SECTION_FIELDS, parseSection, readFirst, sectionsTail, splitSection } from '../guidance';
import { projectVisualPredicate } from './author';
import { readVisualRoots } from '../visualRoots';
import { drawnPortsFor } from '../specPorts';
import { automationsDriftOf } from '../backend/automationsDrift';
import { componentHonestyOf, componentHonestyPayload, projectHonestyOf, projectHonestyPayload } from '../honesty';
import { SURFACES_DOCTRINE_MD } from '../surfaces';
import { serverOutOfDate } from '../serverBundle';
import { resolveLibraryRoot, withoutShelfSteps } from '../libraryShelf';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { kitDiagnostics } = require('@nodegx/kit-catalog');

const SEARCH_RESULT_CAP = 200;

/**
 * LEG-006 — ceiling on the `description` carried on each `list_components` row,
 * in characters.
 *
 * The column is the point of the field: an agent choosing between fourteen
 * components should not have to read fourteen graphs. But it is also a
 * per-row cost on every listing, against a budget AWP-005 spent a session
 * cutting from 25,886 tokens/turn to 7,828, and a description is free-text —
 * nothing stops a model writing a paragraph.
 *
 * 160 characters is the ceiling because it is a round number in the unit
 * actually printed (characters, not tokens — a token count is model-specific
 * and cannot be asserted), and because it clears the field's own instruction:
 * `AUTHORED_PAYLOAD_FIELDS` asks for "one or two sentences". Measured over the
 * 72 real descriptions in the 35 projects under "NodeGX test projects/"
 * (2026-08-11): mean 99, median 84, max 274 characters. A 160 ceiling touches
 * 11 of the 72 — it bounds the pathological row and leaves the typical one
 * whole.
 *
 * Truncation is here, at the tool seam, and NOT in `ProjectStore.listComponents`
 * — `validate.ts`, `review.ts`, `pageRegistration.ts` and `nodeIds.ts` all call
 * that method, and none of them is a wire-cost site. `get_component` returns the
 * description in full: one component is not a budget question.
 */
export const LIST_COMPONENTS_DESCRIPTION_CHARS = 160;

/**
 * Cuts a description to {@link LIST_COMPONENTS_DESCRIPTION_CHARS}, marking the
 * cut so a reader can tell a truncated sentence from a terse one. The ellipsis
 * is inside the ceiling, so no row ever exceeds it.
 */
export function truncateRowDescription(description: string): string {
  if (description.length <= LIST_COMPONENTS_DESCRIPTION_CHARS) return description;
  return description.slice(0, LIST_COMPONENTS_DESCRIPTION_CHARS - 1).trimEnd() + '…';
}

/**
 * CN-003 — the session's kit overlay, as `get_project_info` reports it, or
 * `undefined` when there is nothing to say.
 *
 * "Nothing to say" is exactly one case: the project has no `noodl_modules`
 * directory, so no kit could have contributed anything and none failed. A
 * project that *has* the directory always gets a report, even an empty one —
 * `noodl_modules` present with zero node types is a fact worth seeing, and it is
 * the shape a broken kit produces.
 */
export function kitsReport(): ProjectKitsReport | undefined {
  const overlay = currentKitOverlay();
  if (!overlay) return undefined;
  if (overlay.skipped === 'no-modules-directory') return undefined;

  const typesByModule = new Map<string, string[]>();
  for (const node of overlay.nodes) {
    const list = typesByModule.get(node.kitModule) ?? [];
    list.push(node.typeName);
    typesByModule.set(node.kitModule, list);
  }

  // GAM-018 AC6. `assumeLoaded` holds here, unlike in the editor's Kits section: the extractor
  // requires every kit's `main` before it reports, so "registered nothing" cannot mean "not loaded
  // yet". `kitDiagnostics` already leaves out a kit that failed or whose only node collided.
  const registeredNothing = (kitDiagnostics(overlay) as KitHealthDiagnostic[])
    .filter((d) => d.code === 'kit-registered-nothing')
    .map((d) => ({ kitModule: d.kitModule, message: d.message }));

  return {
    modules: overlay.kits.map((k) => ({
      name: k.kitModule,
      dirPath: k.dirPath,
      nodeTypes: typesByModule.get(k.kitModule) ?? []
    })),
    ...(overlay.collisions.length > 0 ? { collisions: overlay.collisions } : {}),
    ...(overlay.failures.length > 0
      ? {
          failures: overlay.failures.map((f) => {
            const note = dependencyNote(overlay.projectDir, f.dirPath);
            return { kitModule: f.kitModule, message: f.message, ...(note ? { note } : {}) };
          })
        }
      : {}),
    ...(registeredNothing.length > 0 ? { registeredNothing } : {}),
    ...(overlay.warnings.length > 0 ? { warnings: overlay.warnings } : {}),
    ...(overlay.unavailable ? { unavailable: overlay.unavailable.reason } : {}),
    ...(overlay.readerBuilt ? { readerBuilt: overlay.readerBuilt } : {})
  };
}

/**
 * P109 ISL-016 — the project's home, read from `rootNodeId` ONLY: that is the field the editor opens on
 * (`projectmodel.ts`, `json.rootNodeId`; the v2 importer carries nothing else, `ProjectImporter.ts`)
 * and the one "Make home" and `set_project_settings` write. The registry row typed `root` used to be
 * the whole answer, and it was wrong both ways: the shipped garden has `rootNodeId` and no such row
 * (answered "no home" for a project that has one), and the `demo-app` fixture has the row and no
 * `rootNodeId` (answered "App" for a project the editor opens with "No HOME component selected"). The
 * row is only an ordering hint for the search.
 */
/**
 * OWN-019 census #45–47 — the doctrine is the editor's (its own agent reads the same bytes), so a client profile
 * rewords it here, at the MCP edge. Each swap throws if its sentence is gone (`swapAll`), so an edit to the doctrine
 * fails a test instead of silently dropping the variant.
 */
/**
 * BETA-S8-PORTTYPEOBJECT — a port type the editor saved as `{ name: "*" }` is handed back as `"*"`, the shape the write
 * tools take, so a component read here can be written again ("make another one like this"). A type carrying more than
 * its name (an enum's options, a number's units) is kept whole: dropping the rest would lose it.
 */
function writablePorts<P extends { type?: unknown }>(ports: P[] | undefined): P[] | undefined {
  if (!Array.isArray(ports)) return ports;
  return ports.map((port) => {
    const t = port.type as { name?: unknown } | null | undefined;
    return t && typeof t === 'object' && typeof t.name === 'string' && Object.keys(t).length === 1 ? { ...port, type: t.name } : port;
  });
}

function forClient(text: string, which: 'traps' | 'design'): string {
  const { staticToolList, imagesCostly } = clientProfile();
  const swaps: Array<readonly [string, string]> = [];
  if (which === 'traps' && imagesCostly) {
    swaps.push([
      'Verify by looking. Call `render_report` when you have written anything visual: it renders the\n' +
        '   project headless and returns the numbers and the screenshots.',
      'Verify, then prove. Call `render_report` when you have written anything visual and read its\n' +
        '   verdict and numbers; then prove what was asked with `drive_page` read steps (the text, a variable,\n' +
        '   a computed style). Open a screenshot file only at the end: each one costs every later request.'
    ]);
  }
  if (which === 'design' && staticToolList) {
    swaps.push([
      'Both sit in the deferred\n   `theme` group: call `find_tools({group:"theme"})` and they arrive in your next tool list.',
      'Call both\n   through `call_tool({ name, arguments })`, like every tool not in your list.'
    ]);
  }
  if (which === 'design' && imagesCostly) {
    swaps.push([
      'Render the project, screenshot it, and measure the DOM\nbefore saying it is done.',
      'Render the project, then measure the DOM with\n`drive_page` read steps (`{ read: { expression } }`) before saying it is done — no screenshot needed.'
    ]);
  }
  return swaps.length ? swapAll(text, swaps) : text;
}

function setHome(): string {
  // OWN-019 census #37.
  return clientProfile().staticToolList
    ? `call ${callHint('set_project_settings', '{ home: "App" }')} (the component holding the Router).`
    : 'find_tools "home" reveals set_project_settings; call it with { home: "App" } (the component holding the Router).';
}

function homeOf(
  store: ProjectStore,
  rootNodeId: string | undefined,
  registryRoot: string | undefined
): ProjectInfoResponse['rootComponent'] {
  if (rootNodeId) {
    const registry = store.readRegistry();
    // The registry's root first, then everything else: the home is almost always there.
    const keys = Object.keys(registry.components).sort((a, b) => Number(b === registryRoot) - Number(a === registryRoot));
    for (const key of keys) {
      const nodes = store.peekComponent(key).files.nodes.nodes ?? [];
      if (nodes.some((n) => n.id === rootNodeId)) return { path: key, nodeId: rootNodeId };
    }
    return { nodeId: rootNodeId, missing: true, fix: setHome() };
  }
  return { missing: true, fix: setHome() };
}

/** The guidance sections as this client receives them (`forClient`'s rewording included). */
function guidanceTexts(): Record<SectionName, string> {
  return {
    traps: forClient(AUTHORING_TRAPS, 'traps'),
    authoring: DECOMPOSITION_DOCTRINE_MD,
    interface: INTERFACE_DOCTRINE_MD,
    // W3SC-SHELFNAMEDNOTSHIPPED: a server with no library has no shelf tools, so its guidance names none.
    design: forClient(resolveLibraryRoot().ok ? DESIGN_DOCTRINE_MD : withoutShelfSteps(DESIGN_DOCTRINE_MD), 'design'),
    backend: BACKEND_DOCTRINE_MD,
    surfaces: SURFACES_DOCTRINE_MD
  };
}

/** P112-OWN026-GUIDANCECUT — `get_project_info({ section })`: one guidance section, or one part of a long one. */
function guidanceSection(section: string, allowWrites: boolean): Record<string, unknown> {
  const names = Object.keys(SECTION_FIELDS).join(', ');
  if (!allowWrites) throw new ToolError('invalid-argument', 'This server is read-only, and the guidance sections are for authoring.');
  const parsed = parseSection(section);
  if (!parsed) throw new ToolError('invalid-argument', `There is no guidance section "${section}". The sections: ${names} (a long one in parts: "design/2").`);
  const parts = splitSection(guidanceTexts()[parsed.name]);
  if (parsed.part < 1 || parsed.part > parts.length) {
    throw new ToolError('invalid-argument', `"${parsed.name}" has ${parts.length} part${parts.length === 1 ? '' : 's'}; ask for 1 to ${parts.length}.`);
  }
  return {
    section: parsed.name,
    field: SECTION_FIELDS[parsed.name],
    ...(parts.length > 1 ? { part: parsed.part, of: parts.length } : {}),
    text: parts[parsed.part - 1],
    ...(parsed.part < parts.length ? { next: `${parsed.name}/${parsed.part + 1}` } : {})
  };
}

export function registerReadTools(server: McpServer, binding: ProjectBinding, options: { allowWrites: boolean }): void {
  server.registerTool(
    'get_project_info',
    {
      title: 'Get project info',
      description:
        // P112-OWN018-LISTCHANGED — shortened (same fields) for `call_tool`'s resident slot.
        // P112-OWN026-GUIDANCECUT — `section` paid for by this sentence's own words (resident surface unchanged).
        'Project metadata (name, directory, settings, home, routes, styles, stats, mode) and, read-write, ' +
        'the guidance, led by `readFirst`. `section` returns one guidance section alone. Call this first.',
      inputSchema: { section: z.string().optional() }
    },
    guarded(async (args: { section?: string } = {}) => {
      const store = binding.require();
      if (args.section !== undefined) return jsonResult(guidanceSection(args.section, options.allowWrites));
      // P127 BKO-001 AC6 — absent unless there is a file or a backend to compare.
      const automations = await automationsDriftOf(binding);
      const project = store.readProjectFile();
      const registry = store.readRegistry();
      const routes = store.readRoutes();
      const styles = store.readStyles();
      const rootEntry = Object.entries(registry.components).find(([, e]) => e.type === 'root');
      const kits = kitsReport();
      const userPreferences = userProfileForPrompt();
      const guidance = guidanceTexts();
      const outOfDate = serverOutOfDate();
      const payload: ProjectInfoResponse = {
        // P109-S36-STALEMCPDIST — first, and absent unless this checkout's bundle is older than its source.
        ...(outOfDate ? { serverOutOfDate: outOfDate } : {}),
        name: project?.name,
        // FIX-008 E — from the store the other tools use, not from the binding, so this is the
        // directory that was actually read rather than the one that was asked for.
        projectDirectory: store.projectDir,
        id: project?.id,
        version: project?.version,
        runtimeVersion: project?.runtimeVersion,
        settings: project?.settings,
        rootComponent: homeOf(store, (project as { rootNodeId?: string } | undefined)?.rootNodeId, rootEntry?.[0]),
        routes: routes?.routes,
        styles: styles
          ? {
              colors: styles.colors,
              textStyles: styles.textStyles ? Object.keys(styles.textStyles) : undefined,
              variantCount: styles.variants?.length
            }
          : undefined,
        stats: registry.stats ?? { totalComponents: Object.keys(registry.components).length },
        mode: options.allowWrites ? 'read-write' : 'read-only',
        note:
          'Component identifiers: tools accept the path form ("Pages/Home") or the legacy name ("/Pages/Home"). ' +
          'A node that instantiates a project component uses the component\'s legacyName as its node type.',
        // AAQ-008: an external agent gets no system prompt, so this response is
        // the only orientation surface that reaches it before it authors. Sent
        // only when writes are allowed — see ProjectInfoResponse.
        ...(options.allowWrites
          ? {
              // LAS-007 §3 — the traps FIRST. This response is the only
              // orientation an external agent gets before it authors, and the
              // audit measured that what arrives here gets read while what has
              // to be fetched does not. Seven lines, every one a silent failure
              // this project has measured.
              authoringTraps: guidance.traps,
              authoringDoctrine: guidance.authoring,
              // CMP-001 AC2 — the other half of the sentence above. The
              // decomposition doctrine says what becomes a component; this says
              // what goes on it, and phase 85 measured the population that
              // learns only the first half (`CORPUS_PUBLISH_RATE` of the corpus's
              // components publish anything, against `SHELF_PUBLISH_RATE`). It
              // sits directly after `authoringDoctrine` on purpose: the two are
              // one decision, and the second half is the one that gets skipped.
              interfaceDoctrine: guidance.interface,
              designDoctrine: guidance.design,
              // SB-002 — the backend idiom, in the same channel and for the
              // same measured reason. The instructions cannot carry it (surface
              // budget) and it corrects a claim the two doctrines above make
              // that is false on a cloud graph.
              backendDoctrine: guidance.backend,
              // P128 S1 (CCN-009) — the canon: which surface the person sees, what Studio does not edit, a
              // fixed list as an option set. Nothing the agent read named Studio or the NodeGX editor (audit §1.4).
              surfacesDoctrine: guidance.surfaces
            }
          : {}),
        // CN-003 — absent unless there is something to report; see `kitsReport`.
        ...(kits ? { kits } : {}),
        // FIX-021 slice B — absent unless the user has actually written something.
        // The precedence sentence travels WITH the text: this response is the
        // only place an external agent meets these preferences, so a field that
        // arrived without its ranking would read as outranking the project docs
        // by virtue of being about the user. It does not.
        ...(userPreferences
          ? {
              userPreferences: {
                note:
                  "Standing preferences this user wrote about themselves. They hold in every project, and they " +
                  "outrank your own habits and defaults. This project's own conventions (docs/CONVENTIONS.md) " +
                  "outrank them in turn: where the two disagree, follow the project and say that you did.",
                preferences: userPreferences
              }
            }
          : {}),
        // P111 SEE-001 — the honesty number, always (R2). A result field: no resident-surface cost.
        honesty: projectHonestyPayload(projectHonestyOf(store)),
        ...(automations ? { automations } : {}),
        ...(options.allowWrites ? { moreGuidance: sectionsTail() } : {})
      };
      if (!options.allowWrites) return jsonResult(payload);
      // P112-OWN026-GUIDANCECUT — `readFirst` FIRST, ahead of the project's own fields: a client that keeps only the
      // start and the end of a long result keeps this. Its `note` names the answer's length, so it is measured on the
      // answer it leads (the length the note itself adds is counted in, to the nearest few characters).
      const sizes = Object.fromEntries(Object.entries(guidance).map(([k, v]) => [k, v.length]));
      const draft = JSON.stringify({ readFirst: readFirst(sizes, 0), ...payload });
      return jsonResult({ readFirst: readFirst(sizes, draft.length + 8), ...payload });
    })
  );

  server.registerTool(
    'list_components',
    {
      title: 'List components',
      description:
        'List the project\'s components from the registry: path, legacyName, type (root/page/visual/logic/cloud), ' +
        'node/connection counts, and `description` — what the component is for, in the author\'s own words, for ' +
        'the components that have one (cut at ' +
        LIST_COMPONENTS_DESCRIPTION_CHARS +
        ' characters; get_component has it in full). Read the descriptions before rebuilding ' +
        'something the project already has. Filter with `type` or `path_prefix`.',
      inputSchema: {
        type: z.enum(['root', 'page', 'visual', 'logic', 'cloud']).optional().describe('Only components of this type'),
        path_prefix: z.string().optional().describe('Only components whose path starts with this prefix, e.g. "Pages/"')
      }
    },
    guarded((args: { type?: string; path_prefix?: string }) => {
      const store = binding.require();
      const all = store.listComponents();
      let rows = all;
      if (args.type) rows = rows.filter((r) => r.type === args.type);
      if (args.path_prefix) rows = rows.filter((r) => r.path.startsWith(args.path_prefix!));
      // LEG-006 — the ceiling is applied on the way out, not in the store: this
      // is the only caller of `listComponents()` whose output crosses the wire.
      rows = rows.map((row) =>
        row.description ? { ...row, description: truncateRowDescription(row.description) } : row
      );
      const result: ListComponentsResponse = { components: rows };
      if (rows.length === 0 && all.length > 0 && args.type) {
        // Legacy-exported projects often type everything "visual" and mark
        // pages only by naming convention — say so instead of a bare [].
        const counts: Record<string, number> = {};
        for (const r of all) counts[r.type] = (counts[r.type] ?? 0) + 1;
        result.note =
          `No components of type "${args.type}" — this project's ${all.length} components are typed: ` +
          Object.entries(counts)
            .map(([t, n]) => `${t} (${n})`)
            .join(', ') +
          '. Pages may be identifiable by naming convention instead (try path_prefix or search).';
      }
      return jsonResult(result);
    })
  );

  server.registerTool(
    'get_component',
    {
      title: 'Get component',
      description:
        'Read one component\'s full graph: metadata, ports, nodes, connections, visualRoots — plus a `revision` ' +
        'token to pass as `if_revision` when updating. Set `include_usages` to also list the components that ' +
        'instantiate this one.',
      inputSchema: {
        path: z.string().describe('Component path ("Pages/Home") or legacy name ("/Pages/Home")'),
        include_usages: z.boolean().optional().describe('Also return where this component is instantiated')
      }
    },
    guarded((args: { path: string; include_usages?: boolean }) => {
      const store = binding.require();
      const stored = store.readComponent(args.path);
      const c = stored.files.component;
      // AWP-001 §3 — an agent inspecting a project written before the derivation
      // landed must see what will actually render, not the absent field. Reading
      // the raw value here is how F43 stayed invisible: the file said nothing and
      // so did we.
      const visualRoots = readVisualRoots(stored.files.nodes, projectVisualPredicate(store));
      const derived = stored.files.nodes.visualRoots === undefined;
      const payload: GetComponentResponse = {
        path: stored.key,
        legacyName: stored.legacyName,
        type: c.type,
        description: c.description,
        displayName: c.displayName,
        ports: c.ports && { ...c.ports, inputs: writablePorts(c.ports.inputs), outputs: writablePorts(c.ports.outputs) },
        revision: stored.revision,
        // LEG-001 — the other direction of the one mapping. A comment is stored
        // in the metadata bag and authored flat, so it is surfaced flat: an agent
        // about to revise this component must see the field under the name the
        // write schema gives it, and must not have to learn that a bag exists to
        // find the sentence explaining a node. `unfoldNodeComment` takes it *out*
        // of the returned bag, so a read-modify-write hands back one comment
        // rather than two copies of it, and the fold on the way in puts it back
        // exactly where it was.
        nodes: stored.files.nodes.nodes.map((n) => {
          const node = unfoldNodeComment(n);
          return Array.isArray(node.ports) ? { ...node, ports: writablePorts(node.ports) } : node;
        }),
        visualRoots,
        ...(derived && visualRoots.length > 0 ? { visualRootsDerived: true } : {}),
        comments: stored.files.nodes.comments,
        connections: stored.files.connections.connections,
        ...(args.include_usages ? { usages: store.findUsages(stored.key) } : {})
      };
      // NSP-020 R19 — the ports the specs draw now, beside the saved lists (a result field: no tool-surface cost)
      const drawn = drawnPortsFor(store, stored.files.component.path ?? '/' + stored.key, stored.files.nodes.nodes);
      if (Object.keys(drawn).length) payload.drawnPorts = drawn;
      // P111 SEE-001 — this component's number and its script nodes by id (a result field)
      payload.honesty = componentHonestyPayload(componentHonestyOf(stored.legacyName, stored.files.nodes.nodes));
      return jsonResult(payload);
    })
  );

  server.registerTool(
    'search_project',
    {
      title: 'Search project',
      description:
        'Find node instances across all components without reading whole graphs. Search by `node_type` ' +
        '(catalog typeName, or a component path to find its instantiations) and/or free `text` ' +
        '(matched against node labels and string parameter values). Returns locations, capped at ' +
        SEARCH_RESULT_CAP +
        ' matches.',
      inputSchema: {
        node_type: z.string().optional().describe('Exact node type, e.g. "net.noodl.controls.button", or component path'),
        text: z.string().optional().describe('Case-insensitive substring over labels and string parameters'),
        path_prefix: z.string().optional().describe('Restrict the search to components under this path prefix')
      }
    },
    guarded((args: { node_type?: string; text?: string; path_prefix?: string }) => {
      const store = binding.require();
      if (!args.node_type && !args.text) {
        throw new ToolError('invalid-argument', 'Provide node_type and/or text.');
      }
      const text = args.text?.toLowerCase();
      const wantedType = args.node_type;
      const matches: SearchMatch[] = [];
      let truncated = false;

      for (const row of store.listComponents()) {
        if (args.path_prefix && !row.path.startsWith(args.path_prefix)) continue;
        const stored = store.peekComponent(row.path);
        for (const node of stored.files.nodes.nodes) {
          if (matches.length >= SEARCH_RESULT_CAP) {
            truncated = true;
            break;
          }
          let matchedOn: string | undefined;
          if (wantedType) {
            const typeHit =
              node.type === wantedType ||
              (isComponentRef(node.type) && refToPath(node.type) === refToPath(wantedType));
            if (!typeHit) continue;
            matchedOn = 'type';
          }
          if (text) {
            let textHit: string | undefined;
            if (node.label?.toLowerCase().includes(text)) textHit = 'label';
            else if (node.parameters) {
              for (const [k, v] of Object.entries(node.parameters)) {
                if (typeof v === 'string' && v.toLowerCase().includes(text)) {
                  textHit = `parameter:${k}`;
                  break;
                }
              }
            }
            if (!textHit) continue;
            matchedOn = matchedOn ? `${matchedOn}+${textHit}` : textHit;
          }
          matches.push({
            component: row.path,
            nodeId: node.id,
            nodeType: node.type,
            ...(node.label ? { label: node.label } : {}),
            matchedOn
          });
        }
        if (truncated) break;
      }
      const payload: SearchProjectResponse = { matches, ...(truncated ? { truncated: true } : {}) };
      return jsonResult(payload);
    })
  );

  server.registerTool(
    'explain_component',
    {
      title: 'Explain component',
      description:
        'A structured, summarisation-ready description of a component: visual tree with display names and key ' +
        'parameters, logic nodes, data flow in readable endpoint notation, and which project components it uses. ' +
        'Prefer this over get_component when you need to understand rather than edit.',
      inputSchema: {
        path: z.string().describe('Component path or legacy name')
      }
    },
    guarded((args: { path: string }) => {
      const store = binding.require();
      const stored = store.readComponent(args.path);
      const payload: ExplainComponentResponse = describeComponent(stored.key, stored.files);
      return jsonResult(payload);
    })
  );

  // P112 OWN-023 round 3 — the stranger that opened the project got `get_project_info` (53k characters) and read
  // less of the app than the one that wrote Python over the JSON. This is the page both were missing: the same
  // text `noodl-mcp --graph` prints, so a reader with the server and a reader with a shell read the same thing.
  server.registerTool(
    'read_graph',
    {
      title: 'Read the graph as text',
      description:
        'The whole app on one page, as text rather than JSON: a map of every component (type, counts, description, ' +
        'what it places), then each component\'s nodes with every parameter, function code as code, and every wire. ' +
        'Pass `prefix` ("Pages/" or "Pages/Home") to limit the sections; the map is always the whole app. ' +
        'The same page as `noodl-mcp <project> --graph` on the command line. Prefer it to reading component files.',
      inputSchema: {
        prefix: z.string().optional().describe('Only the sections of components whose path starts with this')
      }
    },
    guarded((args: { prefix?: string }) => {
      const store = binding.require();
      return { content: [{ type: 'text', text: projectGraphText(store, args.prefix ? { prefix: args.prefix } : {}) }] };
    })
  );
}
