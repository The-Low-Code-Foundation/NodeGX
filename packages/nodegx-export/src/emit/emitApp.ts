/**
 * Whole-app emission: the scaffold, then the visual generator's component/page files replacing
 * the scaffold's placeholders, then the app-state modules (stores/events — step 5) and the
 * typed api stubs the pages consume. The dependency list stays computed from the output
 * (TARGET-OUTPUT §3): @nodegx/core joins package.json exactly when a generated file imports it.
 */

import { Catalog, CatalogIndex } from '../catalog';
import {
  HttpCallPlan,
  CloudCallPlan,
  HttpValuePlan,
  planProject,
  ProjectPlan,
  QueryPlan,
  SessionCallPlan,
  UserVerb,
  tsColumnType,
  RelationVerb
} from '../analyze/plan';
import { CloudServicesIR, ExportIR } from '../ir/types';
import { emitComponent } from './component';
import { DATE_LIB_PATH, dateLibSource } from './dateLib';
import { UTIL_LIB_PATH, utilLibSource } from './utilLib';
import { PARSE_DEPENDENCIES, PARSE_HELPERS_NEEDING_DEPENDENCY, PARSE_LIB_PATH, isParseHelper, parseLibSource } from './parseLib';
import { FUNCTION_RUN_LIB_PATH, functionRunLibSource } from './functionRunLib';
import { COMPONENT_SCOPE_LIB_PATH, componentScopeLibSource } from './componentScopeLib';
import { NOODL_LIB_PATH, noodlLibSource } from './noodlLib';
import { ID_LIB_PATH, idLibSource } from './idLib';
import { TIMER_LIB_PATH, timerLibSource } from './timerLib';
import { ANIMATE_LIB_PATH, animateLibSource } from './animateLib';
import { STATES_LIB_PATH, statesLibSource } from './statesLib';
import { RUN_TASKS_LIB_PATH, runTasksLibSource } from './runTasksLib';
import { SCRIPT_LIB_PATH, scriptLibSource } from './scriptLib';
import {
  PROJECT_SCRIPT_FILES_PATH,
  PROJECT_SCRIPTS_LIB_PATH,
  projectScriptFilePath,
  projectScriptFileSource,
  projectScriptFilesSource,
  projectScriptsLibSource
} from './projectScriptsLib';
import { ERRORS_LIB_PATH, errorsLibSource } from './errorsLib';
import { RECORD_FILTER_LIB_PATH, recordFilterLibSource } from './recordFilterLib';
import { STREAMING_LIB_PATH, streamingLibSource } from './streamingLib';
import { SSE_LIB_PATH, sseLibSource } from './sseLib';
import { WEBSOCKET_LIB_PATH, websocketLibSource } from './websocketLib';
import { REALTIME_LIB_PATH, realtimeLibSource } from './realtimeLib';
import { REPEAT_LIB_PATH, repeatLibSource } from './repeatLib';
import { ACTIONS_LIB_PATH, actionsLibSource } from './actionsLib';
import { HISTORY_LIB_PATH, historyLibSource } from './historyLib';
import { SIGN_IN_LIB_PATH, signInLibSource } from './signInLib';
import { CRYPTO_LIB_PATH, cryptoLibSource } from './cryptoLib';
import { PATTERN_LIB_PATH, isPatternHelper, patternLibSource } from './patternLib';
import { SCREEN_LIB_PATH, screenLibSource } from './screenLib';
import { MEDIA_LIB_PATH, mediaLibSource } from './mediaLib';
import { COMPONENT_OBJECT_LIB_PATH, componentObjectLibSource } from './componentObjectLib';
import { DRAG_LIB_PATH, dragLibSource } from './dragLib';
import { PAGE_STACK_LIB_PATH, pageStackLibSource } from './pageStackLib';
import { POPUP_DIALOG_LIB_PATH, popupDialogLibSource } from './popupDialogLib';
import { EmittedCopy, emitKits } from './kits';
import { README_PATH, renderReadme } from './readme';
import { ExportReportData, REPORT_PATH, ReportComponent, StylesReport, renderReport, stripScope } from './report';
import { emitScaffold, routerNotes } from './scaffold';
import { emitStateModules } from './state';
import { PERSIST_STORE_LIB_PATH, persistStoreLibSource } from './persistStoreLib';

const GENERATED_TS = '// @nodegx:generated (api stub — provenance markers complete in EXP-007)\n';
const GENERATED_MODULE_TS = '// @nodegx:generated (api module — provenance markers complete in EXP-007)\n';

const GENERATED_CLIENT_TS = '// @nodegx:generated (api client — provenance markers complete in EXP-007)\n';

export interface EmittedApp {
  /** Path → content, sorted by path (D-rules). */
  files: Record<string, string>;
  /**
   * Files that travel byte-for-byte rather than being generated (EXP-010 AC5) — every
   * `noodl_modules` file, sorted by destination.
   *
   * 🔴 **A separate channel because `files` is `Record<string, string>` and a font is not a
   * string.** `noodl_modules/inter/` ships four `.ttf` files and `lucide-icons/` a `.woff2`;
   * reading one into a UTF-8 string to put it in `files` would corrupt it silently, and the
   * failure would render as blank glyphs rather than as an error. Emission stays pure — this is a
   * list of paths, not a filesystem operation — and the caller that writes `files` to disk copies
   * these alongside.
   */
  copies: EmittedCopy[];
  /** EXP-004's feed: everything analysis or emission dropped or deferred, per component. */
  notes: string[];
  /**
   * The same facts, grouped by the scope the pushing code already knew (EXP-004).
   *
   * 🔴 **Built beside `notes`, never derived from it.** `notes` is a flat list of sentences and
   * three dozen suites assert on its wording; recovering "which component is this about" by
   * reading those sentences back would make every reword a re-grouping. Both channels are filled
   * at the same push site, where `plan` is in hand and scope is a fact rather than a guess.
   */
  report: ExportReportData;
}

export function emitApp(ir: ExportIR, catalog: Catalog): EmittedApp {
  const index = new CatalogIndex(catalog);
  const project = planProject(ir, index);
  // EXP-011 §54. The router shell kept as a file for the boundary beside its Router: App.tsx renders it inside the router.
  const shell = project.plans.find((p) => p.shell === true && p.file !== null);
  const files = emitScaffold(ir, shell?.file ? { symbol: shell.file.symbol, fileBase: shell.file.fileBase } : undefined);
  const notes: string[] = [];

  // EXP-010. The kit bridge is built from the node types the plans actually render, so a project
  // with five kits and one node used ships one wrapper — but every module's *files* travel
  // regardless, because an icon set contributes no node and is still what makes the page look
  // right.
  const usedCustomTypes = new Set<string>();
  for (const plan of project.plans) {
    for (const custom of Object.values(plan.customNodes)) usedCustomTypes.add(custom.def.type);
  }
  const kits = emitKits(ir, usedCustomTypes);
  Object.assign(files, kits.files);
  const moduleFailures = [...kits.notes, ...moduleNotes(ir, project)];
  notes.push(...moduleFailures);

  /**
   * EXP-004's second channel. Every `push` below is paired with the `notes.push` on the line
   * beside it — same fact, once as a sentence and once with the scope the caller already knows.
   * Nothing here reads `notes` back.
   */
  const projectNotes: string[] = [];

  /*
   * HLS-003 — the export says what the files did not.
   *
   * 🔴 This is the half that keeps the settle from being a silent improvement. The exporter now
   * reads the graph an editor load produces rather than the one the files spell out, and an author
   * comparing the export against the file has to be able to find out why they differ. Reported
   * whenever it is non-empty; **silence here means the project has no node that exercises the
   * seam**, never that the seam is closed.
   */
  if (ir.project.cloudComponents.length > 0) {
    const cloud = `${ir.project.cloudComponents.length} cloud function component(s) skipped — they run on the backend's interpreter, not in the frontend export: ${ir.project.cloudComponents.join(', ')}`;
    notes.push(cloud);
    projectNotes.push(cloud);
  }

  // P18-S110-STORENOTES. A Global Store declarer's notes are about the store, which is app-wide, and a declarer
  // in a component with no file has no component notes to carry them — so they are routed here, both channels.
  for (const store of project.stores) {
    for (const n of store.notes) {
      const line = `${n.componentPath}: node ${n.nodeId} (net.noodl.GlobalStore, store "${store.name}"): ${n.text}`;
      notes.push(line);
      projectNotes.push(line);
    }
  }

  // P18-S110-ROUTERSELF. The Router's own ports the export does not carry: it has no Router element. App-wide, both channels.
  for (const line of routerNotes(ir)) {
    notes.push(line);
    projectNotes.push(line);
  }

  // Reachability is reported, never acted on: an unreachable component is still emitted, because
  // the author may be mid-build and the export is not the place to decide their project has dead
  // code. What it changes is how the rest of this list reads — a deferral in a component no route
  // reaches is not a gap in the export's reach (reach.ts, RECORD-VERBS §20).
  const unreachable = new Set<string>();
  for (const legacy of project.reachability.unreachable) {
    const path = legacy.replace(/^\//, '');
    unreachable.add(path);
    notes.push(
      `${path}: no route reaches this component, so nothing in the running app renders it — its notes below describe code the app never runs`
    );
  }

  /** Date helpers any component imports — the gate on emitting `src/lib/date.ts` at all. */
  const dateHelpersUsed = new Set<string>();
  /** The same gate for `src/lib/util.ts` (EXP-011 Tier 2.7). */
  const utilHelpersUsed = new Set<string>();
  /** The same gate for `src/lib/id.ts` (EXP-011 §37). */
  const idHelpersUsed = new Set<string>();
  /** The same gate for `src/lib/timer.ts` (EXP-011 §39). */
  const timerHelpersUsed = new Set<string>();
  /** EXP-011 §86. `src/lib/functionRun.ts`, earned by a component that prints a Function's pulses. */
  let functionRunLibUsed = false;
  /** EXP-020. `src/lib/noodl.ts`, earned by a printed Function that reads a backend member of the Noodl API. */
  let noodlLibUsed = false;
  let componentScopeLibUsed = false;
  // EXP-011 §49. The animation pair's modules — earned by a component whose plan kept a node.
  let animateLibUsed = false;
  let statesLibUsed = false;
  // EXP-011 §52. The Script host — earned by a component whose plan kept a Script node.
  let scriptLibUsed = false;
  // P109 ISL-005. The project's script files — earned by a re-hosted Function that lists one under Uses.
  let projectScriptsUsed = false;
  let runTasksLibUsed = false;
  // EXP-011 §54. The error channel — earned by a boundary or a raising failure arm; script.ts and runTasks.ts import it too.
  let errorsLibUsed = false;
  let recordFilterLibUsed = false;
  // EXP-011 §58. The streaming trio's host — earned by a component whose plan kept one of the three; it raises on errors.ts.
  let streamingLibUsed = false;
  // EXP-011 §64. The transport's host — earned by a component whose plan kept a Server-Sent Events node; it imports streaming.ts and errors.ts.
  let sseLibUsed = false;
  // EXP-011 §65. The socket's host — earned by a component whose plan kept a WebSocket node; it imports errors.ts only.
  let websocketLibUsed = false;
  // EXP-011 §66. The subscription's host — earned by a component whose plan kept a Subscribe To Changes node; it imports errors.ts and the client.
  let realtimeLibUsed = false;
  // GAM-013. Repeat's host — earned by a component whose plan kept a Repeat node; it imports errors.ts only.
  let repeatLibUsed = false;
  // EXP-011 §77. The action bus's host — earned by a component whose plan kept a Dispatcher or a Handler; it imports errors.ts only.
  let actionsLibUsed = false;
  // EXP-011 §78. The history's host — earned by a component whose plan kept a State History, an Undo / Redo, a State Snapshot or an Optimistic Update.
  let historyLibUsed = false;
  // EXP-011 §79. Sign In With's host — earned by a component whose plan kept one; it imports the client and errors.ts.
  let signInLibUsed = false;
  // EXP-011 §59.
  let cryptoLibUsed = false;
  let screenLibUsed = false;
  // EXP-011 §76. The extractor's verb — the crypto family's third member, its own module.
  let patternLibUsed = false;
  // EXP-014 §14.5. The media URL helpers — earned where a component printed a wired src/srcSet/poster.
  const mediaHelpersUsed = new Set<string>();
  // EXP-011 §60. The component-object record, its context and the parent hook; the lib raises on errors.ts.
  let componentObjectLibUsed = false;
  // EXP-011 §63.
  let dragLibUsed = false;
  // EXP-011 §61.
  let pageStackLibUsed = false;
  let popupDialogLibUsed = false;
  const reportComponents: ReportComponent[] = [];
  for (const plan of project.plans) {
    if (plan.skipReason) {
      if (plan.rootId === null && !plan.file) {
        notes.push(`${plan.path}: ${plan.skipReason}`);
        reportComponents.push({
          path: plan.path,
          role: plan.role,
          file: null,
          notes: [],
          unreachable: unreachable.has(plan.path),
          // ⚠️ `skipKind` decides which side of "lead with what worked" this lands on, and it is
          // set at the two sites in `plan.ts` that know. Defaulting it here would put a
          // logic-only component under "handled by the app shell" the day a third skip appears.
          skipped: { kind: plan.skipKind ?? 'deferred', reason: plan.skipReason },
          // EXP-013. A component with no file still names the nodes it refused: a logic-only
          // component is exactly where an `On App Error` or a `Run Tasks` tends to live.
          refusals: plan.refusals,
          // EXP-011 §27.6 — this component has no module, so the report is the only place its
          // authored scripts can survive. The emitting branch below deliberately does not set
          // this: there, `refusedScriptLines` has already written them into the file.
          ...(plan.refusedScripts.length > 0 ? { preservedScripts: plan.refusedScripts } : {})
        });
      }
      continue;
    }
    const emitted = emitComponent(plan, project, ir, index, kits.bindings);
    if (!emitted) continue;
    Object.assign(files, emitted.files);
    notes.push(...emitted.notes);
    notes.push(...plan.notes.map((note) => `${plan.path}: ${note}`));
    reportComponents.push({
      path: plan.path,
      role: plan.role,
      // Read off what was actually emitted rather than rebuilt from `plan.file`'s parts. The
      // naming rule (`src/<dir>/<fileBase>.tsx`, deduplicated per directory) lives in one place,
      // and a second copy here would be right until the day it was not.
      file: Object.keys(emitted.files).find((f) => f.endsWith('.tsx')) ?? Object.keys(emitted.files)[0] ?? null,
      notes: [...emitted.notes.map((note) => stripScope(plan.path, note)), ...plan.notes],
      unreachable: unreachable.has(plan.path),
      // EXP-013. Plan-layer refusals only: an emit-layer refusal is a parameter or a wire on a
      // node that *was* emitted, and it stays a note. The rows are about nodes that are not there.
      refusals: plan.refusals
    });
    for (const helper of emitted.dateHelpers) dateHelpersUsed.add(helper);
    for (const helper of emitted.utilHelpers) utilHelpersUsed.add(helper);
    for (const helper of emitted.idHelpers) idHelpersUsed.add(helper);
    if (emitted.functionRunLib) functionRunLibUsed = true;
    if (emitted.noodlLib) noodlLibUsed = true;
    if (emitted.componentScopeLib) componentScopeLibUsed = true;
    for (const helper of emitted.timerHelpers) timerHelpersUsed.add(helper);
    if (emitted.animateLib) animateLibUsed = true;
    if (emitted.statesLib) statesLibUsed = true;
    if (emitted.scriptLib) scriptLibUsed = true;
    if (emitted.projectScripts) projectScriptsUsed = true;
    if (emitted.runTasksLib) runTasksLibUsed = true;
    if (emitted.errorsLib) errorsLibUsed = true;
    if (emitted.recordFilterLib) recordFilterLibUsed = true;
    if (emitted.streamingLib) streamingLibUsed = true;
    if (emitted.sseLib) sseLibUsed = true;
    if (emitted.websocketLib) websocketLibUsed = true;
    if (emitted.realtimeLib) realtimeLibUsed = true;
    if (emitted.repeatLib) repeatLibUsed = true;
    if (emitted.actionsLib) actionsLibUsed = true;
    if (emitted.historyLib) historyLibUsed = true;
    if (emitted.signInLib) signInLibUsed = true;
    if ([...emitted.cryptoHelpers].some((fn) => !isPatternHelper(fn))) cryptoLibUsed = true;
    if ([...emitted.cryptoHelpers].some(isPatternHelper)) patternLibUsed = true;
    if (emitted.screenLib) screenLibUsed = true;
    for (const helper of emitted.mediaHelpers) mediaHelpersUsed.add(helper);
    if (emitted.componentObjectLib) componentObjectLibUsed = true;
    if (emitted.dragLib) dragLibUsed = true;
    if (emitted.pageStackLib) pageStackLibUsed = true;
    if (emitted.popupDialogLib) popupDialogLibUsed = true;
  }

  /**
   * `src/lib/date.ts` (EXP-011 Tier 1.3) — emitted exactly when a component imports it.
   *
   * The whole module ships whenever any one helper is called: they share `toDate`, `addToDate`
   * and `truncateTo`, and a per-helper subset would have to slice a dependency graph to save a
   * few hundred bytes a bundler already tree-shakes.
   */
  if (dateHelpersUsed.size > 0) {
    files[DATE_LIB_PATH] = GENERATED_MODULE_TS + dateLibSource();
  }

  /**
   * `src/lib/util.ts` (EXP-011 Tier 2.7) — the same rule one library over, and a **separate**
   * module rather than a section of `date.ts`: a project that formats a date should not ship the
   * string utilities, and neither module imports the other.
   */
  // EXP-011 §75. The parse helpers ride `utilHelpers` (one `util-call` kind) but live in their own module, on
  // the same rule: a project that formats a string should not ship a CSV tokeniser and an XML parser.
  if ([...utilHelpersUsed].some((fn) => !isParseHelper(fn))) {
    files[UTIL_LIB_PATH] = GENERATED_MODULE_TS + utilLibSource();
  }
  if ([...utilHelpersUsed].some(isParseHelper)) {
    files[PARSE_LIB_PATH] = GENERATED_MODULE_TS + parseLibSource();
  }
  /**
   * `src/lib/id.ts` (EXP-011 §37) — the same rule one library over, and a third module rather
   * than a section of either of the other two: an app that formats a date should not ship a
   * CSPRNG, and neither of the three imports another.
   */
  if (idHelpersUsed.size > 0) {
    files[ID_LIB_PATH] = GENERATED_MODULE_TS + idLibSource();
  }
  /** EXP-011 §86. `src/lib/functionRun.ts`, on the same rule as the modules above. */
  if (functionRunLibUsed) {
    files[FUNCTION_RUN_LIB_PATH] = GENERATED_MODULE_TS + functionRunLibSource();
  }
  /**
   * EXP-020 (session 134). `src/lib/noodl.ts`, on the same rule: beside the real client (which then carries `noodlRequest`)
   * where the project declares a backend, and failing as the running app fails without one where it does not.
   */
  if (noodlLibUsed) {
    files[NOODL_LIB_PATH] = GENERATED_MODULE_TS + noodlLibSource(ir.project.collections, ir.project.cloudservices !== undefined);
  }
  /** EXP-020 slice 2 (session 135). `src/lib/componentScope.ts`, on the same rule: earned by a Function that reads `Component.Object`. */
  if (componentScopeLibUsed) {
    files[COMPONENT_SCOPE_LIB_PATH] = GENERATED_MODULE_TS + componentScopeLibSource();
  }
  /** `src/lib/timer.ts` (EXP-011 §39) — the fourth module, on the same rule as the other three. */
  if (timerHelpersUsed.size > 0) {
    files[TIMER_LIB_PATH] = GENERATED_MODULE_TS + timerLibSource();
  }
  /**
   * `src/lib/animate.ts` and `src/lib/states.ts` (EXP-011 §49) — the fifth and sixth modules, on
   * the same rule. `states.ts` imports `animate.ts`, so a States alone ships both; an Animate To
   * Value alone ships only the first.
   */
  // EXP-011 §63. drag.ts runs its snap tween on animate.ts's scheduler transcription, so a Drag earns the module too.
  if (animateLibUsed || dragLibUsed) {
    files[ANIMATE_LIB_PATH] = GENERATED_MODULE_TS + animateLibSource();
  }
  if (statesLibUsed) {
    files[STATES_LIB_PATH] = GENERATED_MODULE_TS + statesLibSource();
  }
  /** `src/lib/script.ts` (EXP-011 §52) — the Script node's host, the seventh module, on the same rule. */
  if (scriptLibUsed) {
    files[SCRIPT_LIB_PATH] = GENERATED_MODULE_TS + scriptLibSource();
  }
  /**
   * P109 ISL-005 AC7 — the project's script files, each **once**, with the loader and the one registry
   * every wrapper reaches them through. Every file in the project, not only the listed ones: a file
   * may reach another by a `use()` no text scan can follow, and the runtime would resolve it.
   */
  if (projectScriptsUsed) {
    const scripts = ir.project.scripts ?? [];
    files[PROJECT_SCRIPTS_LIB_PATH] = GENERATED_MODULE_TS + projectScriptsLibSource();
    files[PROJECT_SCRIPT_FILES_PATH] = GENERATED_MODULE_TS + projectScriptFilesSource(scripts);
    for (const script of scripts) files[projectScriptFilePath(script.path)] = projectScriptFileSource(script);
  }
  // EXP-011 §53.
  if (runTasksLibUsed) {
    files[RUN_TASKS_LIB_PATH] = GENERATED_MODULE_TS + runTasksLibSource();
  }
  // EXP-011 §54. `src/lib/errors.ts` — the channel. script.ts and runTasks.ts raise on it, so either earns it too.
  // EXP-011 §60 + §63. componentObject.ts raises parent-component-object/no-ancestor and drag.ts raises
  // `drag/snap-position-not-a-number` on the channel, so either earns errors.ts too.
  // EXP-011 §64. sse.ts raises `sse/connect-failed` on the channel, so it earns errors.ts too. §65: websocket.ts raises its own codes.
  // EXP-011 §66. realtime.ts raises subscribe-to-changes/realtime-failed on the channel.
  // GAM-013. repeat.ts raises repeat/interval-not-positive on the channel.
  // EXP-011 §77. actions.ts raises action-dispatcher/nothing-admitted and action-handler/operation-failed on the channel.
  // EXP-011 §78. history.ts raises undo/operation-failed, state-snapshot/operation-failed and optimistic-update/operation-failed on the channel.
  // EXP-011 §79. signIn.ts raises user/sign-in-with-failed on the channel.
  if (errorsLibUsed || scriptLibUsed || runTasksLibUsed || streamingLibUsed || sseLibUsed || websocketLibUsed || realtimeLibUsed || repeatLibUsed || actionsLibUsed || historyLibUsed || signInLibUsed || componentObjectLibUsed || dragLibUsed) {
    files[ERRORS_LIB_PATH] = GENERATED_MODULE_TS + errorsLibSource();
  }
  // EXP-011 §58. `src/lib/streaming.ts` — the trio's host; it raises on the channel, so it earns errors.ts above.
  // EXP-011 §64. sse.ts imports describeError / tryParseJson / StreamSource from streaming.ts, so a transport alone ships the trio's module too.
  if (streamingLibUsed || sseLibUsed) {
    files[STREAMING_LIB_PATH] = GENERATED_MODULE_TS + streamingLibSource();
  }
  // EXP-011 §64. `src/lib/sse.ts` — the Server-Sent Events hook, where a component printed one.
  if (sseLibUsed) {
    files[SSE_LIB_PATH] = GENERATED_MODULE_TS + sseLibSource();
  }
  // EXP-011 §65. `src/lib/websocket.ts` — the WebSocket hook, where a component printed one; it imports errors.ts only, never streaming.ts.
  if (websocketLibUsed) {
    files[WEBSOCKET_LIB_PATH] = GENERATED_MODULE_TS + websocketLibSource();
  }
  // EXP-011 §66. `src/lib/realtime.ts` — the Subscribe To Changes hook, where a component printed one; it imports errors.ts and ../api/client
  // (the endpoint and the session), which apiModules ships because a subscription counts as a backend use.
  if (realtimeLibUsed) {
    files[REALTIME_LIB_PATH] = GENERATED_MODULE_TS + realtimeLibSource();
  }
  // GAM-013. `src/lib/repeat.ts` — the Repeat hook, where a component printed one; it imports errors.ts only.
  if (repeatLibUsed) {
    files[REPEAT_LIB_PATH] = GENERATED_MODULE_TS + repeatLibSource();
  }
  // EXP-011 §77. `src/lib/actions.ts` — the action bus (one registry for the app), where a component printed a Dispatcher or a Handler.
  if (actionsLibUsed) {
    files[ACTIONS_LIB_PATH] = GENERATED_MODULE_TS + actionsLibSource();
  }
  // EXP-011 §78. `src/lib/history.ts` — the history manager, the named checkpoints and the patches, where a component printed one of the four.
  if (historyLibUsed) {
    files[HISTORY_LIB_PATH] = GENERATED_MODULE_TS + historyLibSource();
  }
  // EXP-011 §79. `src/lib/signIn.ts` — the launcher and the receiver, where a component printed a Sign In With.
  if (signInLibUsed) {
    files[SIGN_IN_LIB_PATH] = GENERATED_MODULE_TS + signInLibSource();
  }
  // EXP-011 §56. `src/lib/filterRecords.ts` — the Filter Records matcher, when a component printed one.
  // EXP-011 §59. The crypto verbs and the viewport hook, each only where a component calls into it.
  if (cryptoLibUsed) {
    files[CRYPTO_LIB_PATH] = GENERATED_MODULE_TS + cryptoLibSource();
  }
  // EXP-011 §76. `src/lib/pattern.ts` — the extractor's verb, where a component calls it.
  if (patternLibUsed) {
    files[PATTERN_LIB_PATH] = GENERATED_MODULE_TS + patternLibSource();
  }
  // EXP-011 §61. Owed by a rendered stack, a push, a pop, or a component the stack pushes (its reserved prop's type).
  if (pageStackLibUsed) {
    files[PAGE_STACK_LIB_PATH] = GENERATED_MODULE_TS + pageStackLibSource();
  }
  // HLT-014. Owed by any component that renders a popup slot.
  if (popupDialogLibUsed) {
    files[POPUP_DIALOG_LIB_PATH] = GENERATED_MODULE_TS + popupDialogLibSource();
  }
  if (screenLibUsed) {
    files[SCREEN_LIB_PATH] = GENERATED_MODULE_TS + screenLibSource();
  }
  // EXP-014 §14.5. `src/lib/media.ts` — the media URL helpers, where a component printed a wired src/srcSet/poster.
  if (mediaHelpersUsed.size > 0) {
    files[MEDIA_LIB_PATH] = GENERATED_MODULE_TS + mediaLibSource();
  }
  // EXP-011 §60. `src/lib/componentObject.ts` — the record hook, the context and the parent hook, where a component printed one.
  if (componentObjectLibUsed) {
    files[COMPONENT_OBJECT_LIB_PATH] = GENERATED_MODULE_TS + componentObjectLibSource();
  }
  // EXP-011 §63. `src/lib/drag.ts` — the Drag hook, where a component rendered one.
  if (dragLibUsed) {
    files[DRAG_LIB_PATH] = GENERATED_MODULE_TS + dragLibSource();
  }
  if (recordFilterLibUsed) {
    files[RECORD_FILTER_LIB_PATH] = GENERATED_MODULE_TS + recordFilterLibSource();
  }

  const api = apiModules(ir, project, noodlLibUsed);
  for (const [path, content] of api.files) {
    files[path] = content;
  }
  notes.push(...api.notes);
  // ⚠️ Deliberately NOT added to `projectNotes`. These two lines say which *mode* the api modules
  // are in — connected, or stubs because the project declares no backend — and the report states
  // that up front, under what was generated. Pushing them here as well would both duplicate the
  // fact and file a working backend under "what needs your attention", which is the exact failure
  // EXP-004's risk table calls "a good export looking bad".
  Object.assign(files, emitStateModules(project));
  // EXP-021 AC4 (session 139). `src/lib/persistStore.ts` — browser storage under a store whose declarer authors Persist.
  if (project.stores.some((s) => s.deferred === undefined && s.persist !== undefined)) {
    files[PERSIST_STORE_LIB_PATH] = GENERATED_MODULE_TS + persistStoreLibSource();
  }

  // Dependencies are computed from the output (TARGET-OUTPUT §3): the library is earned by an
  // import, never declared up front.
  const usesCore = Object.entries(files).some(
    ([path, content]) => path !== 'package.json' && content.includes("from '@nodegx/core")
  );
  if (usesCore) {
    files['package.json'] = withDependencies(files['package.json'], { '@nodegx/core': '^0.1.0' });
  }
  // EXP-011 §75. `fast-xml-parser` at the interpreter's pin, earned by a call into parseXml / parseFeed — the
  // same rule: a dependency is computed from the output, never declared up front.
  if ([...utilHelpersUsed].some((fn) => PARSE_HELPERS_NEEDING_DEPENDENCY.has(fn))) {
    files['package.json'] = withDependencies(files['package.json'], PARSE_DEPENDENCIES);
  }

  /*
   * EXP-004 — the report is written into the app, and it counts itself.
   *
   * ⚠️ **Emitted last, and its own path is in the count.** The number an author reads has to be
   * the number of files they can see in the folder; leaving the report out of its own total would
   * be off by one against `ls`, which is the first thing anyone checks.
   */
  /*
   * HLS-003 — provenance, not attention.
   *
   * 🔴 **Deliberately NOT in `projectNotes`.** That channel is "what needs your attention", and it
   * flips the report's `nothingToReport` verdict and earns a numbered next step. The settle needs
   * neither: the export did the right thing without being asked, and telling an author to go and
   * fix it would be the report inventing work. It belongs with the other statements about how this
   * export read the project — see the claims section of `renderReport`.
   */
  const settledWrites = ir.project.settledRunOnValueChange;
  const settled =
    settledWrites.length === 0
      ? undefined
      : {
          parameters: settledWrites.length,
          nodes: new Set(settledWrites.map((w) => `${w.component}/${w.nodeId}`)).size,
          components: [...new Set(settledWrites.map((w) => stripScope(w.component, w.component)))].sort()
        };

  const styles = stylesReport(ir);

  const report: ExportReportData = {
    projectName: ir.project.name,
    // ⚠️ Both generated files are in their own count. Neither exists as a key yet — they are
    // written from this record two statements below — and an author reading "34 files" has to see
    // 34 in `ls`, the README and the report included.
    files: [...Object.keys(files), REPORT_PATH, README_PATH].sort(),
    components: reportComponents,
    modules: moduleFailures,
    project: projectNotes,
    ...(settled ? { settled } : {}),
    ...(styles ? { styles } : {}),
    backendEndpoint: ir.project.cloudservices?.endpoint ?? null,
    usesBackend: api.usesBackend,
    httpModule: api.files.some(([path]) => path === 'src/api/http.ts'),
    functionsModule: api.files.some(([path]) => path === 'src/api/functions.ts')
  };
  files[REPORT_PATH] = renderReport(report);
  files[README_PATH] = renderReadme(report, ir.project.cloudservices ?? null);

  return {
    files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))),
    copies: [...kits.copies].sort((a, b) => (a.to < b.to ? -1 : a.to > b.to ? 1 : 0)),
    notes,
    report
  };
}

/**
 * One line per `noodl_modules` folder that could not contribute its nodes — EXP-010 AC4.
 *
 * 🔴 **Every failing module gets a line, and a working one gets none.** A report that listed all
 * five modules would bury the one that broke; a report that listed none would reproduce the defect
 * this task closed. `status` is the discriminator and it already carries the distinction between
 * "nothing to load" (an icon set, a font) and "something went wrong", which is why an asset module
 * cannot appear here by construction rather than by a filter someone has to remember.
 */
function moduleNotes(ir: ExportIR, project: ProjectPlan): string[] {
  const notes: string[] = [];
  for (const module of ir.project.modules) {
    if (module.status === 'loaded' || module.status === 'no-nodes-declared') continue;
    notes.push(
      `noodl_modules/${module.dirName}: ${module.message ?? `could not be loaded (${module.status})`} Its files still ship with the app.`
    );
  }
  for (const duplicate of project.kitDuplicates) {
    notes.push(
      `two kits register the node type ${duplicate} — the first registration wins, here and in the running app, so this one's definition is ignored`
    );
  }
  return notes;
}

/** The manifest with `deps` added to its dependencies, the list kept sorted (EXP-011 §75 generalised `withCoreDependency`). */
function withDependencies(packageJson: string, deps: Readonly<Record<string, string>>): string {
  const parsed = JSON.parse(packageJson);
  parsed.dependencies = Object.fromEntries(
    [...Object.entries(deps), ...Object.entries(parsed.dependencies ?? {})].sort(([a], [b]) => (a < b ? -1 : 1))
  );
  return JSON.stringify(parsed, null, 2) + '\n';
}

/**
 * One typed api module per collection the generated pages consume, plus the session module and —
 * when the project declares a backend — the client that talks to it (EXP-009).
 *
 * Two forms per module, decided once for the whole project:
 *
 * - **Connected** (metadata.cloudservices present): bodies call `src/api/client.ts`, which
 *   speaks the same Parse wire the running app does, and `.env.example` arrives with it.
 *   ⚠️ `README.md` used to as well; since EXP-004 it is emitted for every export, from the report
 *   data, and this branch only decides whether it carries an environment-variable section.
 * - **Stub** (no backend, AC7): byte-identical to what this emitted before EXP-009 — reads
 *   answer empty, writes throw — with the reason named in the report. A half-declared backend
 *   parses to none (parseCloudServices), so it lands here too.
 */
function apiModules(
  ir: ExportIR,
  project: ProjectPlan,
  noodlLibUsed = false
): {
  files: Array<[string, string]>;
  notes: string[];
  /**
   * Whether this project asks anything of a *backend* — a collection query, a mutation, or a
   * session call.
   *
   * 🔴 **Returned rather than re-derived, and the difference was a wrong sentence in the report.**
   * "Are there api files?" and "does this project use a backend?" are two predicates, and
   * `src/api/http.ts` is exactly where they part: an `HTTP Request` talks to whatever address the
   * author typed, so it is real code in a project with no backend at all. EXP-004's report asked
   * the first question and printed the second question's answer — telling a `quote-desk` author
   * their working fetch was "emitted as a stub: reads answer empty and writes throw". The
   * predicate this function already computes is the only one that means it.
   */
  usesBackend: boolean;
} {
  type Site = { componentPath: string; nodeId: string };
  type Module = {
    typeName: string;
    moduleBase: string;
    fetchName?: string;
    querySites: Site[];
    /** P18-S115-QUERYFILTER. Some site asks with a `where` / `order` / `limit` / `skip`, so the fetch takes them. */
    queryParams: boolean;
    /** EXP-011 §43. `fetch<Type>ById` and the Record nodes that read through it. */
    fetchOneName?: string;
    readSites: Site[];
    /** Mutation function name → its call sites, first-use order (RECORD-VERBS-TARGET §4d). */
    mutations: Map<string, { verb: 'create' | 'update' | 'delete' | RelationVerb; sites: Site[] }>;
    /** Column → type, from the graph's writes; first-use order, first writer wins. */
    writes: Map<string, string>;
    /** Column → type, from a Record's reads the snapshot does not declare (EXP-011 §43). */
    reads: Map<string, string>;
  };
  const byCollection = new Map<string, Module>();
  const moduleFor = (collectionName: string, typeName: string, moduleBase: string): Module => {
    let entry = byCollection.get(collectionName);
    if (entry === undefined) {
      byCollection.set(
        collectionName,
        (entry = { typeName, moduleBase, querySites: [], queryParams: false, readSites: [], mutations: new Map(), writes: new Map(), reads: new Map() })
      );
    }
    return entry;
  };
  for (const plan of project.plans) {
    for (const query of plan.queries) {
      const entry = moduleFor(query.collectionName, query.typeName, query.moduleBase);
      entry.fetchName = query.fetchName;
      entry.querySites.push({ componentPath: plan.path, nodeId: query.nodeId });
      if (query.params !== undefined) entry.queryParams = true;
      // NPMAUDIT-EXPORTQUERYFIELD. The fields a repeater maps off this query's rows, where no schema declares them.
      for (const field of query.rowFields ?? []) {
        if (!entry.reads.has(field.name)) entry.reads.set(field.name, field.tsType);
      }
    }
    // EXP-011 §43. A Record's read joins its class's module — one module per class, the query's rule.
    for (const read of plan.recordReads) {
      const entry = moduleFor(read.collectionName, read.typeName, read.moduleBase);
      // P18-S113-IDBINDREAD. A Record whose Id only binds reads nothing: it owes its module no read, and is no site of one.
      if (!read.binds) {
        entry.fetchOneName = read.fnName;
        entry.readSites.push({ componentPath: plan.path, nodeId: read.nodeId });
      }
      for (const column of read.reads) {
        if (!entry.reads.has(column.name)) entry.reads.set(column.name, column.tsType);
      }
    }
    for (const mutation of plan.mutations) {
      const entry = moduleFor(mutation.collectionName, mutation.typeName, mutation.moduleBase);
      let fn = entry.mutations.get(mutation.fnName);
      if (fn === undefined) entry.mutations.set(mutation.fnName, (fn = { verb: mutation.verb, sites: [] }));
      fn.sites.push({ componentPath: plan.path, nodeId: mutation.nodeId });
      for (const write of mutation.writes) {
        if (!entry.writes.has(write.name)) entry.writes.set(write.name, write.tsType);
      }
    }
  }

  const hasSessionCalls = project.plans.some((plan) => plan.sessionCalls.length > 0);
  // EXP-011 §41. A Cloud Function call goes through the client too — it is the one api module
  // whose *only* form is the connected one, because the function lives on the backend.
  const hasCloudCalls = project.plans.some((plan) => plan.cloudCalls.length > 0);
  // EXP-011 §45. An upload or a sign is a request to the backend; a picker alone is not.
  const hasFileOps = project.plans.some((plan) => plan.fileOps.some((op) => op.family !== 'pick'));
  // EXP-011 §66. A Subscribe To Changes rides the client too — its stream is the backend's `/realtime`, its token the session's;
  // the plan keeps one only where the project declares a backend (streamPlanOf refuses it otherwise), so this never lands in the stub arm.
  const hasSubscriptions = project.plans.some((plan) => plan.streams.some((stream) => stream.kind === 'subscription'));
  // EXP-011 §79. A Sign In With hands over to the backend and hears its return through the client; streamPlanOf keeps one
  // only where the project declares a backend, as it does a subscription.
  const hasSignIns = project.plans.some((plan) => plan.streams.some((stream) => stream.kind === 'signin'));
  // EXP-011 §79. The return leg ships where the app can START a sign-in that comes back to it: a Sign In With, or a Request
  // Magic Link (whose link returns the same `?nodegx_auth=` code). Every other app's client is byte-identical.
  const hasReturnLeg = hasSignIns || project.plans.some((plan) => plan.sessionCalls.some((call) => call.verb === 'magic-link'));
  // P18-S111-RECORDLIVE. The client holds one copy of each record only where a Record shows it live; every other app's
  // client is byte-identical.
  // P18-S113-IDBINDREAD. A Record bound by its Id shows the held copy whatever its box says, so it needs them too.
  const liveRecords = project.plans.some((plan) => plan.recordReads.some((read) => read.live || read.binds));
  // P18-S115-QUERYPARAMS. Some page builds a query's `where` from wired values, through `filterValue`.
  const wiredFilters = project.plans.some((plan) => plan.queries.some((query) => query.params?.wired !== undefined && query.wiredClient === true));
  // EXP-020 (session 134): a script's Noodl API rides the client too.
  const hasApi = byCollection.size > 0 || hasSessionCalls || hasCloudCalls || hasFileOps || hasSubscriptions || hasSignIns || noodlLibUsed;
  const notes: string[] = [];
  // No collection module can collide with `client.ts` (or `session.ts`): moduleBase is the
  // pluralized class name and every pluralize() result ends in "s"/"es"/"ies", while neither
  // "client" nor "session" does. Unreachable by construction, so there is no guard — a guard
  // here would be covered by a test that cannot fail (the s29 rule).
  const backend: CloudServicesIR | undefined = ir.project.cloudservices;
  if (hasApi && backend !== undefined) {
    notes.push(
      `api modules connect to the project's NodeGX backend at ${backend.endpoint} (src/api/client.ts; .env.example overrides the endpoint)`
    );
  } else if (hasApi && ir.project.cloudservices === undefined) {
    notes.push(
      'api modules emitted as stubs — the project declares no backend (metadata.cloudservices is absent)'
    );
  }

  const nodeLabel = (site: Site): string => {
    const node = ir.components.find((c) => c.path === site.componentPath)?.nodes.find((n) => n.id === site.nodeId);
    return node?.authoredLabel ? `"${node.authoredLabel}" ` : '';
  };
  // A connected call is provenance, not a TODO — the marker says which one this export is.
  const marker = backend !== undefined ? 'Source: ' : 'TODO(export): ';
  const siteLine = (site: Site, type: string): string =>
    ` * ${marker}${nodeLabel(site)}(${type} \`${site.nodeId}\` on /${site.componentPath})`;

  const stubs: Array<[string, string]> = [];
  // EXP-011 §46. Any api module that names `CloudFile` needs `src/api/files.ts` to exist — even a
  // project with no files node at all, whose schema snapshot declares a File column.
  let anyFileColumn = false;
  for (const [collectionName, module] of byCollection) {
    const schema = ir.project.collections.find((c) => c.name === collectionName);
    const { typeName, moduleBase, fetchName, querySites, queryParams, fetchOneName, readSites, mutations, writes, reads } = module;

    // The schema snapshot is the authority on a column's declared type, and the graph's writes
    // are evidence of columns the snapshot does not carry — most of the corpus has no snapshot
    // at all (MutationPlan.writes). Schema order first, then graph-written extras in first-use
    // order; `id` is emitted above and never repeated.
    const columns = new Map<string, string>();
    for (const col of schema?.columns ?? []) columns.set(col.name, tsColumnType(col.type));
    for (const [name, tsType] of writes) if (!columns.has(name)) columns.set(name, tsType);
    for (const [name, tsType] of reads) if (!columns.has(name)) columns.set(name, tsType);
    columns.delete('id');
    const usesCloudFile = [...columns.values()].includes('CloudFile');
    if (usesCloudFile) anyFileColumn = true;
    const filesImport = usesCloudFile ? "import type { CloudFile } from './files';\n" : '';
    const fields = [...columns].map(([name, tsType]) => `  ${tsFieldKey(name)}?: ${tsType};`);
    const parts: string[] = [
      `export interface ${typeName} {\n  id: string;\n${fields.join('\n')}${fields.length > 0 ? '\n' : ''}}\n`
    ];

    if (fetchName !== undefined) {
      parts.push(
        backend !== undefined
          ? `/**\n${querySites.map((s) => siteLine(s, 'DbCollection2')).join('\n')}\n` +
              ` * Fetches the \`${collectionName}\` collection from the project's NodeGX backend\n` +
              ` * (src/api/client.ts); the export report lists every call site.\n` +
              (queryParams ? ` * Each site passes its own filter, order and limit, as the running app sends them.\n` : '') +
              ` */\n` +
              (queryParams
                ? `export async function ${fetchName}(params?: QueryParams): Promise<${typeName}[]> {\n  return query<${typeName}>(${tsStringLiteral(collectionName)}, params);\n}\n`
                : `export async function ${fetchName}(): Promise<${typeName}[]> {\n  return query<${typeName}>(${tsStringLiteral(collectionName)});\n}\n`)
          : `/**\n${querySites.map((s) => siteLine(s, 'DbCollection2')).join('\n')}\n` +
              ` * fetched the \`${collectionName}\` collection from the project's NodeGX backend. Connect this to your\n` +
              ` * own data source; the export report lists every call site.\n */\n` +
              `export async function ${fetchName}(${queryParams ? '_params?: unknown' : ''}): Promise<${typeName}[]> {\n  return [];\n}\n`
      );
    }

    // EXP-011 §43. A Record's read by Id. Connected: the client's `fetchOne` — the runtime's own
    // `GET /classes/<class>/<id>`. The stub **throws**, unlike the query's: an empty list is a
    // plausible state of a collection, but a record that does not exist is a Failure in the
    // interpreter too ("Failed to fetch."), and the graph's Failure path is already drawn for it.
    if (fetchOneName !== undefined) {
      parts.push(
        backend !== undefined
          ? `/**\n${readSites.map((s) => siteLine(s, 'DbModel2')).join('\n')}\n` +
              ` * Reads one \`${collectionName}\` record by Id from the project's NodeGX backend\n` +
              ` * (src/api/client.ts); the export report lists every call site.\n */\n` +
              `export async function ${fetchOneName}(id: string): Promise<${typeName}> {\n  return fetchOne<${typeName}>(${tsStringLiteral(collectionName)}, id);\n}\n`
          : `/**\n${readSites.map((s) => siteLine(s, 'DbModel2')).join('\n')}\n` +
              ` * read one \`${collectionName}\` record by Id from the project's NodeGX backend. Connect this to your\n` +
              ` * own data source; until you do it throws, which is what the graph's Failure path already handles.\n */\n` +
              `export async function ${fetchOneName}(id: string): Promise<${typeName}> {\n  throw new Error('${fetchOneName} is not connected to a backend yet');\n}\n`
      );
    }

    // A read stub answers empty so the export builds and runs; a **write** stub throws
    // (RECORD-VERBS-TARGET §4d). An empty list is a plausible state of a real collection; a
    // fabricated successful write is a plausible state of nothing, and reporting success for a
    // record that was never stored is the one failure this whole slice exists to make visible.
    // The connected form has no such asymmetry: every body calls the client, and a failed
    // request throws the backend's own message into the graph's Failure path.
    for (const [fnName, { verb, sites }] of mutations) {
      // EXP-011 §62. The relation pair: the runtime's own `PUT /classes/<class>/<id>` with one
      // `AddRelation` / `RemoveRelation` op whose Pointer names the target's class (ParseWireAdapter).
      // Connected: the client's `addRelation` / `removeRelation`. Stub: throws, the write stubs' rule.
      if (verb === 'add-relation' || verb === 'remove-relation') {
        const add = verb === 'add-relation';
        const nodeType = add ? 'AddDbModelRelation' : 'RemoveDbModelRelation';
        const signature = `(id: string, relation: string, targetId: string, targetClass: string): Promise<void>`;
        const clientFn = add ? 'addRelation' : 'removeRelation';
        parts.push(
          backend !== undefined
            ? `/**\n${sites.map((s) => siteLine(s, nodeType)).join('\n')}\n` +
                ` * ${add ? 'Adds' : 'Removes'} the record \`targetId\` (of class \`targetClass\`) ${add ? 'to' : 'from'} the \`relation\` column of one \`${collectionName}\` record\n` +
                ` * on the project's NodeGX backend — the runtime's own PUT with ${add ? 'an AddRelation' : 'a RemoveRelation'} op (src/api/client.ts).\n` +
                ` * A failed request throws, which is what the graph's Failure path already handles.\n */\n` +
                `export async function ${fnName}${signature} {\n  return ${clientFn}(${tsStringLiteral(collectionName)}, id, relation, targetId, targetClass);\n}\n`
            : `/**\n${sites.map((s) => siteLine(s, nodeType)).join('\n')}\n` +
                ` * ${add ? 'added' : 'removed'} a related record ${add ? 'to' : 'from'} a relation column of the \`${collectionName}\` collection in the project's NodeGX backend. Connect this to your\n` +
                ` * own data source; until you do it throws, which is what the graph's Failure path already handles.\n */\n` +
                `export async function ${fnName}${signature} {\n` +
                `  throw new Error('${fnName} is not connected to a backend yet');\n}\n`
        );
        continue;
      }
      const nodeType =
        verb === 'create' ? 'NewDbModelProperties' : verb === 'update' ? 'SetDbModelProperties' : 'DeleteDbModelProperties';
      const past = verb === 'create' ? 'created a record in' : verb === 'update' ? 'updated a record in' : 'deleted a record from';
      const present = verb === 'create' ? 'Creates a record in' : verb === 'update' ? 'Updates a record in' : 'Deletes a record from';
      const signature =
        verb === 'create'
          ? `(data: Partial<${typeName}>): Promise<${typeName}>`
          : verb === 'update'
            ? `(id: string, data: Partial<${typeName}>): Promise<${typeName}>`
            : `(id: string): Promise<void>`;
      const connectedBody =
        verb === 'create'
          ? `  return create<${typeName}>(${tsStringLiteral(collectionName)}, data);`
          : verb === 'update'
            ? `  return update<${typeName}>(${tsStringLiteral(collectionName)}, id, data);`
            : `  return remove(${tsStringLiteral(collectionName)}, id);`;
      parts.push(
        backend !== undefined
          ? `/**\n${sites.map((s) => siteLine(s, nodeType)).join('\n')}\n` +
              ` * ${present} the \`${collectionName}\` collection on the project's NodeGX backend.\n` +
              ` * A failed request throws, which is what the graph's Failure path already handles.\n */\n` +
              `export async function ${fnName}${signature} {\n${connectedBody}\n}\n`
          : `/**\n${sites.map((s) => siteLine(s, nodeType)).join('\n')}\n` +
              ` * ${past} the \`${collectionName}\` collection in the project's NodeGX backend. Connect this to your\n` +
              ` * own data source; until you do it throws, which is what the graph's Failure path already handles.\n */\n` +
              `export async function ${fnName}${signature} {\n` +
              `  throw new Error('${fnName} is not connected to a backend yet');\n}\n`
      );
    }

    if (backend !== undefined) {
      const clientImports = new Set<string>();
      if (fetchName !== undefined) clientImports.add('query');
      if (fetchOneName !== undefined) clientImports.add('fetchOne');
      for (const { verb } of mutations.values()) {
        clientImports.add(
          verb === 'create'
            ? 'create'
            : verb === 'update'
              ? 'update'
              : verb === 'add-relation'
                ? 'addRelation'
                : verb === 'remove-relation'
                  ? 'removeRelation'
                  : 'remove'
        );
      }
      // P18-S113-IDBINDREAD. A class whose only Record binds by its Id imports nothing from the client: its module is the interface.
      // P18-S115-QUERYFILTER. The fetch's parameter type rides the same import, after the values.
      const clientNames = [...[...clientImports].sort(), ...(fetchName !== undefined && queryParams ? ['type QueryParams'] : [])];
      const importLine = clientNames.length === 0 ? '' : `import { ${clientNames.join(', ')} } from './client';\n`;
      const imports = importLine + filesImport;
      stubs.push([`src/api/${moduleBase}.ts`, GENERATED_MODULE_TS + (imports === '' ? '' : imports + '\n') + parts.join('\n')]);
    } else {
      stubs.push([`src/api/${moduleBase}.ts`, GENERATED_TS + (filesImport === '' ? '' : filesImport + '\n') + parts.join('\n')]);
    }
  }

  const session = sessionModule(ir, project, backend);
  if (session !== null) stubs.push(session);
  if (project.plans.some((plan) => plan.sessionCalls.some((call) => (call.writes ?? []).some((w) => w.tsType === 'CloudFile')))) {
    anyFileColumn = true;
  }

  // EXP-011 Tier 1.2. Not a stub and not keyed on the backend: an HTTP Request talks to whatever
  // address the author typed, so this module is real code whether or not the project declares a
  // NodeGX backend of its own.
  const http = httpModule(project);
  if (http !== null) stubs.push(http);
  // EXP-011 §41. One function per Cloud Function node — through the client where the project
  // declares a backend, and a stub that answers the interpreter's own failure where it does not.
  const functions = functionsModule(project, backend, siteLine);
  if (functions !== null) stubs.push(functions);
  // EXP-011 §45. One module for every Upload File / Sign File URL that attached.
  const files = filesModule(project, backend, siteLine, anyFileColumn);
  if (files !== null) stubs.push(files);

  if (backend !== undefined && hasApi) {
    stubs.push(['src/api/client.ts', clientModule(backend, hasReturnLeg, liveRecords, wiredFilters, noodlLibUsed)]);
    stubs.push(['.env.example', envExample(backend)]);
    // ⚠️ `README.md` used to be pushed here too, and that was the defect EXP-004 closed: it made
    // the repository's front door conditional on the project having a backend to query. It is now
    // emitted unconditionally in `emitApp`, from the report data, and knows about far more than
    // the two environment variables this branch could tell it.

  }
  return { files: stubs, notes, usesBackend: hasApi };
}

/**
 * `src/api/http.ts` — one function per translated `HTTP Request` (EXP-011 Tier 1.2).
 *
 * The module is a transcription of `httpnode.ts`'s four builders, and every guard in it is one
 * the interpreter makes:
 *
 * - **A path placeholder with no value stays in the URL, literally.** `buildUrl` only replaces
 *   what it has a value for, and a URL segment has no way to be empty.
 * - **`undefined` and `null` are the same omission** for a path segment, a query parameter, a
 *   header and a form/urlencoded field, and **different** for a JSON body, which has a native
 *   `null` — the one site the runtime tests `!== undefined` alone, and it says why in its own
 *   comment.
 * - **A half-filled credential sends nothing at all** — `authConfigurators` returns `{}` for a
 *   Bearer with no token and for a Basic missing either half.
 * - **The auth headers are applied after the visual ones**, so on a collision the credential
 *   wins, and the Content-Type default runs last and only where nothing has set one.
 *
 * 🔴 **The function throws only where no answer arrived** — no URL, a network error, a timeout —
 * and returns `ok: false` for an answer that was not 2xx. That split is not stylistic: the node
 * publishes `Response` and `Status Code` for a 404 (`processResponse` runs before the failure is
 * reported) and leaves them holding the *previous* request's values when nothing came back at
 * all. A single throwing shape could reproduce one of those or the other, never both.
 */
function httpModule(project: ProjectPlan): [string, string] | null {
  const calls: Array<{ componentPath: string; call: HttpCallPlan }> = [];
  for (const plan of project.plans) {
    for (const call of plan.httpCalls) calls.push({ componentPath: plan.path, call });
  }
  if (calls.length === 0) return null;

  const parts = calls.map(({ componentPath, call }) => httpFunction(componentPath, call));
  return [
    'src/api/http.ts',
    GENERATED_MODULE_TS +
      '//\n// Requests the graph makes to addresses outside this app. Each function is one\n' +
      "// HTTP Request node's configuration, with the values it was wired for as parameters.\n" +
      '//\n// Where nothing usable came back — no URL, a timeout, a network error, or an answer whose JSON\n' +
      "// could not be read — the function throws an HttpError whose `code` is the node's own (http/no-url,\n" +
      '// http/timeout, http/network-error, http/bad-body), for the failure arm to report on the error\n' +
      '// channel; a non-2xx answer is `ok: false`, reported there as\n' +
      '// http/error-status.\n\n' +
      'export class HttpError extends Error {\n' +
      '  constructor(\n' +
      '    message: string,\n' +
      "    /** The node's stable code for what went wrong (httpnode.ts HTTP_ERROR_CODES). */\n" +
      '    readonly code: string\n' +
      '  ) {\n' +
      '    super(message);\n' +
      '  }\n' +
      '}\n\n' +
      parts.join('\n')
  ];
}

/** A JS string literal for an emitted constant. */
const lit = (value: string | number | boolean): string => JSON.stringify(value);

/**
 * `src/api/functions.ts` — one function per translated `Cloud Function` node (EXP-011 §41).
 *
 * Connected: `callFunction(name, params)` on the client, which POSTs `/functions/<name>` with the
 * app id and the session token exactly as `cloudfunction2.ts`'s `_makeRequest` does, and throws
 * the backend's own `error` (or the runtime's unreachable/failed sentences) where the node reports
 * Failure. Stub: throws *"No cloud services defined in this project."* — the sentence the
 * interpreter answers Failure with when the project declares no backend, so the exported app fails
 * the same way the app it came from does rather than pretending a function ran.
 */
function functionsModule(
  project: ProjectPlan,
  backend: CloudServicesIR | undefined,
  siteLine: (site: { componentPath: string; nodeId: string }, type: string) => string
): [string, string] | null {
  const calls: Array<{ componentPath: string; call: CloudCallPlan }> = [];
  for (const plan of project.plans) {
    for (const call of plan.cloudCalls) calls.push({ componentPath: plan.path, call });
  }
  if (calls.length === 0) return null;
  const parts = calls.map(({ componentPath, call }) => {
    const paramRows = call.params
      .filter((v) => v.from.kind === 'param')
      .map((v) => `${(v.from as { param: string }).param}?: ${(v.from as { tsType: string }).tsType}`);
    const paramsType = paramRows.length > 0 ? `{ ${paramRows.join('; ')} }` : null;
    // `any`, the port's own type: every result port is declared `*`, and a value bound to a sink
    // has to compile whatever the function answered.
    const resultRows = call.results.map((r) => `${tsKey(r)}: any`);
    const bodyEntries = call.params.map((v) => {
      const key = tsKey(v.name);
      const code = v.from.kind === 'literal' ? lit(v.from.value) : `params.${v.from.param}`;
      return key === code ? code : `${key}: ${code}`;
    });
    const body = bodyEntries.length > 0 ? `{ ${bodyEntries.join(', ')} }` : '{}';
    const header = [
      '/**',
      ` * ${call.functionName} — from the Cloud Function node ${call.nodeId} in ${componentPath}.`,
      siteLine({ componentPath, nodeId: call.nodeId }, 'CloudFunction2'),
      ' */'
    ];
    const results = `export interface ${call.typeName} {${resultRows.length > 0 ? `\n  ${resultRows.join(';\n  ')};\n` : ''}}`;
    const signature = `export async function ${call.fnName}(${paramsType === null ? '' : `params: ${paramsType}`}): Promise<${call.typeName}>`;
    return backend !== undefined
      ? `${header.join('\n')}\n${results}\n${signature} {\n  return callFunction<${call.typeName}>(${lit(call.functionName)}, ${body});\n}\n`
      : `${header.join('\n')}\n${results}\n${signature} {\n  // The interpreter answers Failure with exactly this sentence when the project declares no backend.\n  throw new Error('No cloud services defined in this project.');\n}\n`;
  });
  return [
    'src/api/functions.ts',
    (backend !== undefined ? GENERATED_MODULE_TS + "import { callFunction } from './client';\n\n" : GENERATED_TS) +
      '//\n// The cloud functions the graph calls. Each function is one Cloud Function node, with the\n' +
      '// parameters it was wired for as arguments and the results it declares as the answer.\n\n' +
      parts.join('\n')
  ];
}

/**
 * `src/api/files.ts` — the stored-file vocabulary (EXP-011 §45): the `CloudFile` the runtime's
 * `cloudfile.ts` holds (`name` is the STORED name, `<random8>_<original>`, and the handle a sign
 * is addressed by), the `SignedFileUrl` a Sign publishes, `uploadFile` / `signFileUrl` over the
 * client's two requests, and `cloudFileName`, the Cloud File node's prefix-stripping `Name`.
 *
 * `kind` is `signed` unconditionally and `isShareable` therefore true: the NodeGX wire mints
 * `?exp=&sig=` and nothing else reaches this success path (ParseWireAdapter.signFileUrl,
 * measured). The type still names the runtime's three kinds so a reader of the exported app
 * sees the vocabulary the node has, not a narrowing this exporter invented.
 *
 * Stub (no backend): both **throw**, the collection module's rule for a write — a fabricated
 * stored file would be a success report for bytes nobody stored.
 */
function filesModule(
  project: ProjectPlan,
  backend: CloudServicesIR | undefined,
  siteLine: (site: { componentPath: string; nodeId: string }, type: string) => string,
  /** EXP-011 §46 — an api module names `CloudFile` (a File column), so the types must exist with or without a files node. */
  fileColumns: boolean
): [string, string] | null {
  const uploads: Array<{ componentPath: string; nodeId: string }> = [];
  const signs: Array<{ componentPath: string; nodeId: string }> = [];
  for (const plan of project.plans) {
    for (const op of plan.fileOps) {
      if (op.family === 'upload') uploads.push({ componentPath: plan.path, nodeId: op.nodeId });
      if (op.family === 'sign') signs.push({ componentPath: plan.path, nodeId: op.nodeId });
    }
  }
  if (uploads.length === 0 && signs.length === 0 && !fileColumns) return null;
  const parts: string[] = [
    `/**
 * A file stored in the project's backend, as \`POST /files/<name>\` answers it and as the running
 * app holds it (noodl-runtime's CloudFile): \`name\` is the STORED name — the wire's
 * \`<random8>_<original>\` — and the handle a later sign is addressed by; \`url\` serves the bytes;
 * \`contentType\` and \`size\` are what the backend reported, and absent on a wire that reports neither.
 */
export interface CloudFile {
  name: string;
  url: string;
  contentType?: string;
  size?: number;
  /** The wire's tag on a file read back from a record column, and what \`fileRef()\` writes. */
  __type?: 'File';
}
`,
    `/**
 * A link a Sign File URL minted. \`kind\` says how it is protected — "signed" carries its own proof
 * and stops working at \`expiresAt\`; "token" carries the caller's own credential; "public" needs
 * nothing — and \`isShareable\` is false only for a token link. On the NodeGX backend every link is
 * signed.
 */
export interface SignedFileUrl {
  url: string;
  kind: 'signed' | 'token' | 'public';
  isShareable: boolean;
  expiresAt?: string;
  ttlSeconds?: number;
}
`,
    `/** The original file name, the storage prefix stripped — the Cloud File node's Name (cloudfilenode.ts). */
export function cloudFileName(file: CloudFile): string {
  const parts = file.name.split('_');
  return parts.length === 1 ? parts[0] : parts.slice(1).join('_');
}
`,
    `/**
 * A stored file as a record column carries it — the wire's File envelope (cloudstore.js
 * \`_serializeObject\`: \`{ __type: 'File', url, name }\`), which is what makes the column a File on
 * the backend and a stored file again when the interpreter reads it back. Undefined stays undefined.
 */
export function fileRef(file: CloudFile | undefined): CloudFile | undefined {
  return file === undefined ? undefined : { __type: 'File', name: file.name, url: file.url };
}
`
  ];
  if (uploads.length > 0) {
    parts.push(
      backend !== undefined
        ? `/**\n${uploads.map((s) => siteLine(s, 'Upload File')).join('\n')}\n` +
            ` * Stores a file on the project's NodeGX backend (src/api/client.ts) — private where asked,\n` +
            ` * so that reading it back needs a signed link. Readers names the roles that may read it as\n` +
            ` * well as its uploader (role:member, separated by commas), and setting it makes the file\n` +
            ` * private. A failed upload throws, which is what the graph's Failure path already handles.\n */\n` +
            `export async function uploadFile(file: File, options: { private?: unknown; readers?: unknown } = {}): Promise<CloudFile> {\n` +
            `  // Readers go as written, trimmed; a blank one sends nothing, so it never makes an upload private by itself.\n` +
            `  const readers = typeof options.readers === 'string' ? options.readers.trim() : '';\n` +
            `  return uploadFileRequest(file, Boolean(options.private), readers);\n}\n`
        : `/**\n${uploads.map((s) => siteLine(s, 'Upload File')).join('\n')}\n` +
            ` * stored a file on the project's NodeGX backend. Connect this to your own storage; until you\n` +
            ` * do it throws, which is what the graph's Failure path already handles.\n */\n` +
            `export async function uploadFile(file: File, options: { private?: unknown; readers?: unknown } = {}): Promise<CloudFile> {\n` +
            `  throw new Error('uploadFile is not connected to a backend yet');\n}\n`
    );
  }
  if (signs.length > 0) {
    parts.push(
      backend !== undefined
        ? `/**\n${signs.map((s) => siteLine(s, 'Sign File URL')).join('\n')}\n` +
            ` * Mints a fresh, time-limited link to a stored file from the project's NodeGX backend\n` +
            ` * (src/api/client.ts); refused for a caller who could not read the file directly.\n */\n` +
            `export async function signFileUrl(file: CloudFile): Promise<SignedFileUrl> {\n` +
            `  const signed = await signFileUrlRequest(file.name);\n` +
            `  // Every link the NodeGX backend mints is a real signature (?exp=&sig=), so it is safe to hand on.\n` +
            `  return { ...signed, kind: 'signed', isShareable: true };\n}\n`
        : `/**\n${signs.map((s) => siteLine(s, 'Sign File URL')).join('\n')}\n` +
            ` * minted a time-limited link to a stored file on the project's NodeGX backend. Connect this to\n` +
            ` * your own storage; until you do it throws, which is what the graph's Failure path already handles.\n */\n` +
            `export async function signFileUrl(file: CloudFile): Promise<SignedFileUrl> {\n` +
            `  throw new Error('signFileUrl is not connected to a backend yet');\n}\n`
    );
  }
  const imports = [...(signs.length > 0 ? ['signFileUrlRequest'] : []), ...(uploads.length > 0 ? ['uploadFileRequest'] : [])];
  return [
    'src/api/files.ts',
    (backend !== undefined && imports.length > 0 ? GENERATED_MODULE_TS + `import { ${imports.join(', ')} } from './client';\n\n` : backend !== undefined ? GENERATED_MODULE_TS : GENERATED_TS) +
      '//\n// The files the graph stores and signs. A stored file is a name and a url; the Upload File and\n' +
      '// Sign File URL nodes are one function each, Cloud File is a read of the upload\'s answer or of a\n' +
      '// record\'s File column, and a record column takes a stored file as the wire\'s File envelope.\n\n' +
      parts.join('\n')
  ];
}

/**
 * One value the request sends, as the expression that reads it — a folded literal, or the
 * parameter the call site fills.
 */
const httpValueCode = (value: HttpValuePlan): string =>
  value.from.kind === 'literal' ? lit(value.from.value) : `params.${value.from.param}`;

/** Every parameter this request takes, as the emitted argument's inline type. */
function httpParamsType(call: HttpCallPlan): string | null {
  const all: HttpValuePlan[] = [
    ...(call.urlParam !== undefined ? [call.urlParam] : []),
    ...call.pathParams,
    ...call.queryParams,
    ...call.headers,
    ...(call.body === null ? [] : 'fields' in call.body ? call.body.fields : [call.body.raw]),
    ...(call.auth === null
      ? []
      : call.auth.kind === 'bearer'
        ? [call.auth.token]
        : call.auth.kind === 'basic'
          ? [call.auth.username, call.auth.password]
          : [call.auth.name, call.auth.value])
  ];
  const rows = all
    .filter((v) => v.from.kind === 'param')
    // Optional, every one of them. A wire can carry `undefined` — every emitted component prop
    // is optional, and the runtime's own guards are written for exactly that arrival — so a
    // required parameter would make the emitted app fail to compile at the call site rather
    // than omit the header the way the interpreter does.
    .map((v) => `${(v.from as { param: string; tsType: string }).param}?: ${(v.from as { tsType: string }).tsType}`);
  return rows.length > 0 ? `{ ${rows.join('; ')} }` : null;
}

/** P18-S104-RESPONSETYPE — the result type's line about `response`, per Response Type. */
const HTTP_BODY_DOC: Record<HttpCallPlan['responseType'], string> = {
  auto: 'The body, parsed as JSON when the server said so and as text otherwise.',
  text: 'The body as text, whatever the server said it was (Response Type: Text).',
  json: 'The body parsed as JSON, whatever the server said it was (Response Type: JSON).'
};

/**
 * How the emitted request reads the body — `httpnode.ts`'s three arms (FED-001 §3.2), one per Response Type.
 *
 * P18-S104-RESPONSETYPE: the export used to print Auto whatever was set, so a Text request handed over an object
 * for an `application/json` answer and a JSON request handed over a string for JSON served as `text/plain`. JSON
 * reads the text and parses it itself, as the runtime does, so a body that is not JSON fails under `http/bad-body`
 * with the runtime's own sentence. In every arm only the JSON parse is marked (P107-D11): a text read that fails
 * stays a network error.
 */
function httpBodyReadLines(responseType: HttpCallPlan['responseType']): string[] {
  if (responseType === 'text') {
    return ['  // Response Type: Text — the text, whatever the server called it.', '  const parsed: unknown = await response.text();'];
  }
  if (responseType === 'json') {
    return [
      '  // Response Type: JSON — parsed whatever the server called it; a body that is not JSON is http/bad-body.',
      '  const bodyText = await response.text();',
      '  let parsed: unknown;',
      '  try {',
      '    parsed = JSON.parse(bodyText);',
      '  } catch (error) {',
      '    throw new HttpError(',
      "      'Response Type is JSON but the body is not JSON: ' + (error instanceof Error && error.message ? error.message : String(error)),",
      "      'http/bad-body'",
      '    );',
      '  }'
    ];
  }
  return [
    "  const contentType = response.headers.get('content-type') ?? '';",
    '  // P107-D11 (P109-S24-EXPORTBADBODY): the server answered and its JSON could not be read. That is',
    "  // http/bad-body, the runtime's own code, not the network error a request that never arrived gets. Only",
    '  // the JSON read is marked, as `httpnode.ts` marks only that one; a text read that fails stays a network error.',
    '  let parsed: unknown;',
    "  if (contentType.includes('application/json')) {",
    '    try {',
    '      parsed = await response.json();',
    '    } catch (error) {',
    "      throw new HttpError(error instanceof Error && error.message ? error.message : 'Network error', 'http/bad-body');",
    '    }',
    '  } else {',
    '    parsed = await response.text();',
    '  }'
  ];
}

function httpFunction(componentPath: string, call: HttpCallPlan): string {
  const out: string[] = [];
  const paramsType = httpParamsType(call);
  // `any`, deliberately, and it is the port's own type: `response` is declared `*` on the node
  // and a mapping reads wherever its path points. `unknown` would be the tidier word and it
  // would make every emitted sink fail to compile — a body bound to an `<img src>` or read by
  // the author's own code — for a shape neither the interpreter nor the export ever knew.
  const fieldRows = call.fields.map((f) => `${tsKey(f.name)}: any`);

  out.push(
    '/**',
    ` * ${call.method} ${call.urlParam !== undefined ? '— the URL arrives on a wire and is read when the request is sent' : call.url}`,
    ` *`,
    ` * From the HTTP Request node ${call.nodeId} in ${componentPath}.`,
    ' */',
    `export interface ${call.typeName} {`,
    '  /** True when the server answered 2xx — the node\'s Done outcome; false is its Failure. */',
    '  ok: boolean;',
    `  /** ${HTTP_BODY_DOC[call.responseType]} */`,
    '  response: any;',
    '  statusCode: number;',
    '  /** Every header the server returned, keyed by lower-cased name. */',
    '  responseHeaders: Record<string, string>;',
    `  /** The node's Output Fields, read out of the body at their configured paths. */`,
    `  fields: ${fieldRows.length > 0 ? `{ ${fieldRows.join('; ')} }` : 'Record<string, never>'};`,
    '  /** One sentence about the failure, present only when `ok` is false. */',
    '  error?: string;',
    '}',
    '',
    `export async function ${call.fnName}(${paramsType === null ? '' : `params: ${paramsType}`}): Promise<${call.typeName}> {`
  );

  // ---- the URL: the authored address, its placeholders, then the query string ----------------
  const buildsUrl = call.pathParams.length > 0 || call.queryParams.length > 0 || call.auth?.kind === 'apiKey';
  if (call.urlParam === undefined) {
    out.push(`  ${buildsUrl ? 'let' : 'const'} url = ${lit(call.url)};`);
  } else {
    // P134-S14-URLWIRED. `doFetch`'s order: a URL that is not text fails first (`inputNotText`), then `buildUrl`
    // reads `this._internal.url || ''`, and a blank one fails as "URL is required".
    const code = httpValueCode(call.urlParam);
    const tsType = call.urlParam.from.kind === 'param' ? call.urlParam.from.tsType : 'string';
    if (tsType !== 'string') {
      out.push(
        `  if (${code} && typeof ${code} !== 'string') throw new HttpError('URL is not text, so no request could be sent', 'http/input-not-text');`
      );
    }
    out.push(`  ${buildsUrl ? 'let' : 'const'} url = ${tsType === 'string' ? `${code} || ""` : `String(${code} || "")`};`);
  }
  for (const param of call.pathParams) {
    const code = httpValueCode(param);
    // `split`/`join` rather than `replace`: `buildUrl` iterates every match of the placeholder
    // and replaces the first remaining one each time, so all occurrences are replaced.
    const replace = `url = url.split(${lit(`{${param.name}}`)}).join(encodeURIComponent(String(${code})));`;
    out.push(
      param.from.kind === 'literal'
        ? `  ${replace}`
        : `  // An absent value leaves {${param.name}} in the URL literally, as the interpreter does.\n  if (${code} !== undefined && ${code} !== null) ${replace}`
    );
  }
  if (call.queryParams.length > 0 || call.auth?.kind === 'apiKey') {
    out.push('  const query: Record<string, unknown> = {};');
    for (const param of call.queryParams) {
      const code = httpValueCode(param);
      const assign = `query[${lit(param.name)}] = ${code};`;
      out.push(
        param.from.kind === 'literal'
          ? param.from.value === ''
            ? `  // ${param.name} is authored empty, which the interpreter omits.`
            : `  ${assign}`
          : `  if (${code} !== undefined && ${code} !== null && ${code} !== '') ${assign}`
      );
    }
    if (call.auth?.kind === 'apiKey' && call.auth.location === 'query') {
      const name = httpValueCode(call.auth.name);
      const value = httpValueCode(call.auth.value);
      out.push(`  if (${name} && ${value}) query[String(${name})] = ${value};`);
    }
    out.push(
      '  const queryString = Object.entries(query)',
      '    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)',
      "    .join('&');",
      "  if (queryString) url += (url.includes('?') ? '&' : '?') + queryString;"
    );
  }
  // Only reachable with an authored-empty URL or a wired one: nothing below can empty a URL that had text in it.
  if (call.url === '' || call.urlParam !== undefined) {
    out.push("  if (!url) throw new HttpError('URL is required, so no request could be sent', 'http/no-url');");
  }

  // ---- headers, then the credential, which wins on a collision --------------------------------
  out.push('  const headers: Record<string, string> = {};');
  for (const header of call.headers) {
    const code = httpValueCode(header);
    const assign = `headers[${lit(header.name)}] = String(${code});`;
    out.push(header.from.kind === 'literal' ? `  ${assign}` : `  if (${code} !== undefined && ${code} !== null) ${assign}`);
  }
  if (call.auth?.kind === 'bearer') {
    const token = httpValueCode(call.auth.token);
    out.push(`  if (${token}) headers['Authorization'] = \`Bearer \${${token}}\`;`);
  } else if (call.auth?.kind === 'basic') {
    const user = httpValueCode(call.auth.username);
    const pass = httpValueCode(call.auth.password);
    out.push(`  if (${user} && ${pass}) headers['Authorization'] = 'Basic ' + btoa(String(${user}) + ':' + String(${pass}));`);
  } else if (call.auth?.kind === 'apiKey' && call.auth.location === 'header') {
    const name = httpValueCode(call.auth.name);
    const value = httpValueCode(call.auth.value);
    out.push(`  if (${name} && ${value}) headers[String(${name})] = String(${value});`);
  }

  // ---- the body, then the Content-Type the encoding implies ----------------------------------
  out.push(...httpBodyLines(call));
  // `doFetch` defaults the header only for a body that exists and only where nothing has set
  // one — truthiness on both, so an empty urlencoded body (`''`) gets no Content-Type, and a
  // header the author configured is never overwritten. Raw sends none at all, by design.
  if (call.body !== null && (call.body.type === 'json' || call.body.type === 'urlencoded')) {
    const value = call.body.type === 'json' ? 'application/json' : 'application/x-www-form-urlencoded';
    out.push(`  if (payload && !headers['Content-Type']) headers['Content-Type'] = '${value}';`);
  }

  // ---- the request itself ---------------------------------------------------------------------
  out.push(
    '  // The abort controller is the timeout, and nothing else — a Cancel input would need one',
    '  // that outlives this function, which is why a wired Cancel defers (EXP-011 §8).',
    '  const controller = new AbortController();',
    '  let timedOut = false;',
    `  const timer = setTimeout(() => {`,
    '    timedOut = true;',
    '    controller.abort();',
    `  }, ${call.timeout});`,
    '  let response: Response;',
    '  try {',
    `    response = await fetch(url, {`,
    `      method: ${lit(call.method)},`,
    '      headers,',
    '      body: payload,',
    '      signal: controller.signal',
    '    });',
    '  } catch (error) {',
    '    throw new HttpError(',
    `      timedOut ? \`Request timed out after ${call.timeout} ms\` : error instanceof Error && error.message ? error.message : 'Network error',`,
    "      timedOut ? 'http/timeout' : 'http/network-error'",
    '    );',
    '  } finally {',
    '    clearTimeout(timer);',
    '  }',
    ...httpBodyReadLines(call.responseType),
    '  const responseHeaders: Record<string, string> = {};',
    '  response.headers.forEach((value, key) => {',
    '    responseHeaders[key] = value;',
    '  });'
  );
  if (call.fields.length > 0) {
    out.push(
      '  // `extractByPath` walks a body of unknown shape and answers undefined for anything it',
      '  // does not find, which is what optional chaining over `any` says here.',
      '  const source = parsed as any;'
    );
  }
  const fieldEntries = call.fields.map((f) => `${tsKey(f.name)}: ${f.steps === null ? 'undefined' : jsonPathCode('source', f.steps)}`);
  out.push(
    `  const fields = ${fieldEntries.length > 0 ? `{ ${fieldEntries.join(', ')} }` : '{}'};`,
    '  if (!response.ok) {',
    '    return {',
    '      ok: false,',
    '      // The node puts exactly this sentence on its Error output for a non-2xx answer.',
    '      error: `HTTP ${response.status}: ${response.statusText}`,',
    '      response: parsed,',
    '      statusCode: response.status,',
    '      responseHeaders,',
    '      fields',
    '    };',
    '  }',
    '  return { ok: true, response: parsed, statusCode: response.status, responseHeaders, fields };',
    '}',
    ''
  );
  return out.join('\n');
}

/** The four body encodings (`buildBody`), including the one place `null` survives. */
function httpBodyLines(call: HttpCallPlan): string[] {
  const body = call.body;
  if (body === null) {
    return [
      `  // ${call.method} sends no body — \`buildBody\` returns before it reads a field.`,
      '  const payload: BodyInit | undefined = undefined;'
    ];
  }
  if (body.type === 'raw') {
    return [`  const payload = ${httpValueCode(body.raw)} as BodyInit;`];
  }
  const lines: string[] = [];
  if (body.type === 'json') {
    lines.push('  const json: Record<string, unknown> = {};');
    for (const field of body.fields) {
      const code = httpValueCode(field);
      const assign = `json[${lit(field.name)}] = ${code};`;
      lines.push(
        field.from.kind === 'literal'
          ? `  ${assign}`
          : // The one site where null is kept: JSON has a native null, so "clear it" and "omit
            // it" are different outcomes here and identical everywhere else (httpnode.ts).
            `  if (${code} !== undefined) ${assign}`
      );
    }
    lines.push('  const payload = Object.keys(json).length > 0 ? JSON.stringify(json) : undefined;');
    return lines;
  }
  if (body.type === 'form') {
    lines.push('  const form = new FormData();');
    for (const field of body.fields) {
      const code = httpValueCode(field);
      const assign = `form.append(${lit(field.name)}, ${code} as string);`;
      lines.push(field.from.kind === 'literal' ? `  ${assign}` : `  if (${code} !== undefined && ${code} !== null) ${assign}`);
    }
    lines.push('  const payload: BodyInit = form;');
    return lines;
  }
  lines.push('  const search = new URLSearchParams();');
  for (const field of body.fields) {
    const code = httpValueCode(field);
    const assign = `search.append(${lit(field.name)}, String(${code}));`;
    lines.push(field.from.kind === 'literal' ? `  ${assign}` : `  if (${code} !== undefined && ${code} !== null) ${assign}`);
  }
  lines.push('  const payload = search.toString();');
  return lines;
}

/** `['items', 0, 'name']` → `source?.items?.[0]?.name` — `extractByPath`'s walk, statically. */
function jsonPathCode(base: string, steps: Array<string | number>): string {
  return steps.reduce<string>((code, step) => {
    if (typeof step === 'number') return `${code}?.[${step}]`;
    return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(step) ? `${code}?.${step}` : `${code}?.[${JSON.stringify(step)}]`;
  }, base);
}

/** An authored name printed as an object key — quoted unless it is already an identifier. */
const tsKey = (name: string): string => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : JSON.stringify(name));

/**
 * `src/api/session.ts` — the user family's one module (USER-FAMILY-TARGET §4d).
 *
 * Unlike the collection stubs there is nothing to key on: a project has one session, so the
 * three writes and the read share a file whichever of them translated.
 *
 * Connected (EXP-009), the read becomes a real hook: `useSyncExternalStore` over the stored
 * session, snapshot = the raw stored string (stable, so no render loop), parsed in a `useMemo`
 * keyed on it. The emit side was already shaped for this — `effectDeps` treats session fields
 * as reactive reads.
 */
function sessionModule(ir: ExportIR, project: ProjectPlan, backend: CloudServicesIR | undefined): [string, string] | null {
  type Site = { componentPath: string; nodeId: string };
  const byFn = new Map<string, { verb: SessionCallPlan['verb']; sites: Site[] }>();
  for (const plan of project.plans) {
    for (const call of plan.sessionCalls) {
      let entry = byFn.get(call.fnName);
      if (entry === undefined) byFn.set(call.fnName, (entry = { verb: call.verb, sites: [] }));
      entry.sites.push({ componentPath: plan.path, nodeId: call.nodeId });
    }
  }
  if (byFn.size === 0) return null;

  const nodeLabel = (site: Site): string => {
    const node = ir.components.find((c) => c.path === site.componentPath)?.nodes.find((n) => n.id === site.nodeId);
    return node?.authoredLabel ? `"${node.authoredLabel}" ` : '';
  };
  const marker = backend !== undefined ? 'Source: ' : 'TODO(export): ';
  const siteLine = (site: Site, type: string): string =>
    ` * ${marker}${nodeLabel(site)}(${type} \`${site.nodeId}\` on /${site.componentPath})`;

  const SPEC: Record<
    SessionCallPlan['verb'],
    { nodeType: string; past: string; signature: string }
  > = {
    login: {
      nodeType: 'net.noodl.user.LogIn',
      past: 'signed in against',
      signature: '(username: string, password: string): Promise<SessionUser>'
    },
    logout: { nodeType: 'net.noodl.user.LogOut', past: 'ended the session on', signature: '(): Promise<void>' },
    signup: {
      nodeType: 'net.noodl.user.SignUp',
      past: 'created an account on',
      signature:
        '(data: { username?: string; password?: string; email?: string }): Promise<SessionUser>'
    },
    read: { nodeType: 'net.noodl.user.User', past: '', signature: '' },
    // EXP-011 §44.
    'update-user': {
      nodeType: 'net.noodl.user.SetUserProperties',
      past: 'wrote the signed-in user on',
      signature: '(data: UserProperties): Promise<void>'
    },
    'magic-link': {
      nodeType: 'net.noodl.user.RequestMagicLink',
      past: 'requested a sign-in link from',
      signature: '(email: string, redirect?: string): Promise<void>'
    }
  };

  const verbs = new Set([...byFn.values()].map((entry) => entry.verb));
  const needsUserMapping = verbs.has('login') || verbs.has('signup') || verbs.has('read');

  const parts: string[] = ['export interface SessionUser {\n  id: string;\n  username?: string;\n  email?: string;\n}\n'];
  let sessionFilesImport = '';
  if (verbs.has('update-user')) {
    // EXP-011 §44 — what a `Set User Properties` may send: the two static ports, then the `_User`
    // columns any site writes, each typed by its wire (the record verbs' rule). One interface for
    // the project, as there is one `_User` class; a column two sites write with different types
    // is `unknown`, which both satisfy.
    const columns = new Map<string, string>();
    for (const plan of project.plans) {
      for (const call of plan.sessionCalls) {
        for (const write of call.writes ?? []) {
          const seen = columns.get(write.name);
          columns.set(write.name, seen === undefined || seen === write.tsType ? write.tsType : 'unknown');
        }
      }
    }
    const lines = ['  username?: string;', '  email?: string;'];
    for (const [name, tsType] of columns) {
      if (name === 'username' || name === 'email') continue;
      lines.push(`  ${/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : JSON.stringify(name)}?: ${tsType};`);
    }
    // EXP-011 §46. An avatar: the column's type is the files module's.
    if ([...columns.values()].includes('CloudFile')) sessionFilesImport = "import type { CloudFile } from './files';\n\n";
    // A `type`, not an `interface`: the client's `updateUserRequest` takes `Record<string,
    // unknown>`, and an interface has no implicit index signature (TS2345 — the fixture's
    // typecheck found it), while an object type literal is assignable to one.
    parts.push(
      '/** The fields a Set User Properties writes to the signed-in user (EXP-011 §44). */\n' +
        `export type UserProperties = {\n${lines.join('\n')}\n};\n`
    );
  }
  if (backend !== undefined && needsUserMapping) {
    parts.push(
      'function toSessionUser(session: WireSession): SessionUser {\n' +
        '  return { id: session.objectId, username: session.username, email: session.email };\n}\n'
    );
  }
  for (const [fnName, { verb, sites }] of byFn) {
    const spec = SPEC[verb];
    if (verb === 'read') {
      // Stub: the one non-throwing export, and §4c is the whole argument for it: logged-out is
      // a plausible state of a real session — the runtime says a server render always sees one —
      // and it is the only state reachable through this module while `logIn` throws.
      // Connected: a real hook over the stored session (EXP-009 ruling 3).
      parts.push(
        backend !== undefined
          ? `/**\n${sites.map((s) => siteLine(s, spec.nodeType)).join('\n')}\n` +
              ` * Reads the signed-in user from the stored session — the same store a login\n` +
              ` * writes — and re-renders when it changes. A server render sees "nobody is\n` +
              ` * signed in", which is what the runtime's own session store answers there.\n */\n` +
              `export function ${fnName}(): { authenticated: boolean; user: SessionUser | null } {\n` +
              `  const raw = useSyncExternalStore(subscribeSession, readSessionRaw, readNoSession);\n` +
              `  return useMemo(() => {\n` +
              `    if (raw === undefined) return { authenticated: false, user: null };\n` +
              `    const session = readSession();\n` +
              `    return session === undefined\n` +
              `      ? { authenticated: false, user: null }\n` +
              `      : { authenticated: true, user: toSessionUser(session) };\n` +
              `  }, [raw]);\n}\n` +
              `\nfunction readNoSession(): string | undefined {\n  return undefined;\n}\n`
          : `/**\n${sites.map((s) => siteLine(s, spec.nodeType)).join('\n')}\n` +
              ` * read the signed-in user from the project's NodeGX backend. Connect this to your own auth; until\n` +
              ` * you do it answers "nobody is signed in", which is also what a server render sees.\n */\n` +
              `export function ${fnName}(): { authenticated: boolean; user: SessionUser | null } {\n` +
              `  return { authenticated: false, user: null };\n}\n`
      );
      continue;
    }
    if (backend !== undefined) {
      const connected: Record<UserVerb, { comment: string; body: string }> = {
        login: {
          comment: ' * Signs in against the project\'s NodeGX backend and stores the session.',
          body: '  return toSessionUser(await logInRequest(username, password));'
        },
        logout: {
          comment: " * Ends the session on the project's NodeGX backend.",
          body: '  await logOutRequest();'
        },
        signup: {
          comment: " * Creates an account on the project's NodeGX backend and stores the session.",
          body: '  return toSessionUser(await signUpRequest(data));'
        },
        'update-user': {
          comment:
            " * Writes the fields to the signed-in user on the project's NodeGX backend and rewrites the\n" +
            ' * stored session with them, so a User read re-renders. Refuses when nobody is signed in.',
          body: '  await updateUserRequest(data);'
        },
        'magic-link': {
          comment:
            " * Asks the project's NodeGX backend to email a one-click sign-in link. Resolving never means\n" +
            ' * an account exists for the address — the backend answers alike for every address.',
          body: '  await requestMagicLinkRequest(email, redirect);'
        }
      };
      const { comment, body } = connected[verb];
      parts.push(
        `/**\n${sites.map((s) => siteLine(s, spec.nodeType)).join('\n')}\n` +
          `${comment}\n` +
          ` * A failed request throws, which is what the graph's Failure path already handles.\n */\n` +
          `export async function ${fnName}${spec.signature} {\n${body}\n}\n`
      );
      continue;
    }
    parts.push(
      `/**\n${sites.map((s) => siteLine(s, spec.nodeType)).join('\n')}\n` +
        ` * ${spec.past} the project's NodeGX backend. Connect this to your own auth; until you do it throws,\n` +
        ` * which is what the graph's Failure path already handles.\n */\n` +
        `export async function ${fnName}${spec.signature} {\n` +
        `  throw new Error('${fnName} is not connected to a backend yet');\n}\n`
    );
  }

  if (backend === undefined) {
    return ['src/api/session.ts', GENERATED_TS + sessionFilesImport + parts.join('\n')];
  }
  const reactImport = verbs.has('read') ? "import { useMemo, useSyncExternalStore } from 'react';\n\n" : '';
  const clientNames: string[] = [];
  if (verbs.has('login')) clientNames.push('logInRequest');
  if (verbs.has('logout')) clientNames.push('logOutRequest');
  if (verbs.has('read')) clientNames.push('readSession', 'readSessionRaw', 'subscribeSession');
  if (verbs.has('signup')) clientNames.push('signUpRequest');
  if (verbs.has('update-user')) clientNames.push('updateUserRequest');
  if (verbs.has('magic-link')) clientNames.push('requestMagicLinkRequest');
  clientNames.sort();
  const importNames = needsUserMapping ? [...clientNames, 'type WireSession'] : clientNames;
  const clientImport = `import { ${importNames.join(', ')} } from './client';\n\n`;
  return ['src/api/session.ts', GENERATED_MODULE_TS + reactImport + clientImport + sessionFilesImport + parts.join('\n')];
}

/** A column name is user text; only an identifier can be a bare interface key. */
function tsFieldKey(name: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : JSON.stringify(name);
}

/** A collection name / endpoint / appId is user text; it lands in generated code only escaped. */
function tsStringLiteral(text: string): string {
  return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

/** An env value is one line by definition; anything else in the metadata is not one. */
function envLine(name: string, value: string): string {
  return `${name}=${value.replace(/[\r\n]/g, '')}\n`;
}

/** The record update every client without a live Record ships. */
const PLAIN_UPDATE_SOURCE = `export async function update<T extends { id: string }>(collection: string, id: string, data: Partial<T>): Promise<T> {
  // The wire answers a PUT with the changed fields only (\`updatedAt\`), so the
  // caller's own data is the record the graph continues with.
  const response = await request<Record<string, unknown>>(\`/classes/\${collection}/\${encodeURIComponent(id)}\`, {
    method: 'PUT',
    body: data
  });
  const { objectId: _objectId, ...fields } = response;
  return { ...data, ...fields, id } as unknown as T;
}
`;

/**
 * P18-S111-RECORDLIVE. The running app holds one copy of each record: `Model.get(id)`, keyed by the id alone. Every read
 * merges its answer into that copy (`CloudStore._fromJSON`: the Record's fetch, Query Records' rows, Create Record's
 * answer), Set Record Properties writes it, and a Record with "Record properties" ticked (the default) re-flags its
 * outputs on every change to it (dbmodelnode2.ts `onModelChangedCallback`). Before this the exported Record's row was
 * component state written only by its own read, so a page kept showing the old values after a form elsewhere saved new
 * ones. Shipped only where a live Record is, so every other client is byte-identical.
 */
const HELD_RECORDS_SOURCE = `
/**
 * The app's one copy of each record, keyed by its id alone as the running app keys them
 * (\`Model.get(id)\`). Every read merges into it field by field, as the running app's
 * \`_fromJSON\` does, and nothing removes a field. A Record shows this copy, so a write
 * anywhere in the app reaches it at once.
 */
type HeldRecord = { id: string } & Record<string, unknown>;
const heldRecords = new Map<string, HeldRecord>();
const recordListeners = new Map<string, Set<(row: HeldRecord) => void>>();

function holdRecord<T extends { id: string }>(fields: T): T {
  const row = { ...heldRecords.get(fields.id), ...fields } as HeldRecord;
  heldRecords.set(fields.id, row);
  recordListeners.get(fields.id)?.forEach((listener) => listener(row));
  return row as unknown as T;
}

/** Hands \`listener\` the record's copy now, and again after every write to it, until the returned function is called. */
export function subscribeRecord<T extends { id: string }>(id: string, listener: (row: T) => void): () => void {
  const call = listener as unknown as (row: HeldRecord) => void;
  const listeners = recordListeners.get(id) ?? new Set<(row: HeldRecord) => void>();
  recordListeners.set(id, listeners);
  listeners.add(call);
  const held = heldRecords.get(id);
  if (held !== undefined) call(held);
  return () => {
    listeners.delete(call);
  };
}
`;

/**
 * P18-S111-RECORDLIVE. Set Record Properties in the running app (setdbmodelpropertiesnode.ts): the values are written
 * into the record BEFORE the save, the answer's fields after it, and a failed save puts back what the record held
 * (P107-C34, "Put the old values back"), so a Record showing it moves at the press and never keeps a refused value.
 */
const HELD_UPDATE_SOURCE = `export async function update<T extends { id: string }>(collection: string, id: string, data: Partial<T>): Promise<T> {
  // The running app writes the record before the save and puts back what it held if the
  // save fails, so a Record showing it moves at the press. The wire answers a PUT with
  // the changed fields only (\`updatedAt\`), so the caller's own data is the record the
  // graph continues with.
  const held: Record<string, unknown> = heldRecords.get(id) ?? {};
  const before: Record<string, unknown> = {};
  for (const key of Object.keys(data)) before[key] = held[key];
  holdRecord({ ...data, id });
  let response: Record<string, unknown>;
  try {
    response = await request<Record<string, unknown>>(\`/classes/\${collection}/\${encodeURIComponent(id)}\`, {
      method: 'PUT',
      body: data
    });
  } catch (error) {
    holdRecord({ ...before, id });
    throw error;
  }
  const { objectId: _objectId, ...fields } = response;
  holdRecord({ ...fields, id });
  return { ...data, ...fields, id } as unknown as T;
}
`;

/**
 * `src/api/client.ts` — the Parse wire protocol the running app speaks (noodl-runtime's
 * `ParseWireAdapter` / `ParseAuthAdapter` / `SessionStore`), reduced to what the generated
 * calls need. Hand-written first and typechecked in the harness (EXP-009-CLIENT-TARGET-OUTPUT);
 * the only project-specific bytes are the two env-var defaults.
 *
 * Protocol facts with named sources — do not "fix" them here:
 * - the query is a POST-tunnelled GET (`_method: 'GET'`): a real GET truncates large filters
 *   at the URL length limit (`ParseWireAdapter.query`).
 * - the session key `Parse/<appId>/currentUser` is the runtime's own and unchangeable — a
 *   different key is a silent mass logout (`SessionStore.parseSessionKey`).
 * - `POST /users` answers objectId + createdAt + sessionToken only; the caller's identity is
 *   merged into the stored session (`ParseAuthAdapter.signUp` — its absence was a live defect).
 * - no master key, ever: it is a server credential, and this file ships in a browser bundle.
 */
/**
 * P18-S115-QUERYPARAMS. A wired filter value on its way to the wire: the runtime translator's `parseValue`
 * (`@noodl/backend-contract` translators/parse.ts), the one step it takes between a value and a plain comparison.
 * Graded against the translator itself (tests/the-query-reads-its-wires.test.ts).
 */
const FILTER_VALUE_SOURCE = `
/**
 * A filter value as the running app puts it on the wire: a Date goes as the backend's date envelope, and so does a
 * date written as text when its column is a Date. Anything else goes as it is.
 */
export function filterValue(value: unknown, dateColumn = false): unknown {
  if (value instanceof Date) return { __type: 'Date', iso: value.toISOString() };
  if (dateColumn && value !== null && value !== undefined) {
    const asDate = new Date(String(value));
    if (!Number.isNaN(asDate.getTime())) return { __type: 'Date', iso: asDate.toISOString() };
  }
  return value;
}
`;

/**
 * EXP-020 (session 134). One request as the running app's Noodl API makes it (`ParseWireAdapter._makeRequest`, the viewer's
 * `cloudfunctions.ts`), for `src/lib/noodl.ts`, which answers each member's outcome as the running app does — so this never
 * throws: it hands back the status (0 where the backend could not be reached), the body when it is JSON, and its text.
 */
const NOODL_REQUEST_SOURCE = `
/**
 * One request as a script's Noodl API makes it: the app id, the session token when someone is signed in, the body as
 * JSON. Never throws: the status (0 where the backend could not be reached), the body when it is JSON, and its text.
 */
export async function noodlRequest(path: string, method: string, body?: unknown): Promise<{ status: number; json: unknown; text: string }> {
  const headers: Record<string, string> = { 'X-Parse-Application-Id': APP_ID, 'Content-Type': 'application/json' };
  const sessionToken = readSession()?.sessionToken;
  if (sessionToken !== undefined) headers['X-Parse-Session-Token'] = sessionToken;
  let response: Response;
  try {
    response = await fetch(ENDPOINT + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    return { status: 0, json: undefined, text: '' };
  }
  const text = await response.text();
  let json: unknown;
  try {
    json = text.length > 0 ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  return { status: response.status, json, text };
}
`;

function clientModule(backend: CloudServicesIR, returnLeg: boolean, liveRecords: boolean, wiredFilters = false, noodl = false): string {
  return (
    GENERATED_CLIENT_TS +
    `/**
 * The NodeGX backend client — the Parse wire protocol the running app speaks
 * (noodl-runtime's ParseWireAdapter), reduced to what this app's calls need:
 * fetch, the header pair, the \`/classes\` path shapes and the session token.
 *
 * The endpoint and application id are environment variables whose defaults are
 * the project's own backend (see .env.example), so the exported repo runs
 * against it out of the box and a deploy points elsewhere without editing
 * generated code. No privileged credential appears here: the application id is
 * the non-secret identifier that ships with every deployed app, and the
 * master key is a server credential that never belongs in a browser bundle.
 */

export const ENDPOINT: string = import.meta.env.VITE_NODEGX_ENDPOINT ?? ${tsStringLiteral(backend.endpoint)};
const APP_ID: string = import.meta.env.VITE_NODEGX_APP_ID ?? ${tsStringLiteral(backend.appId)};

/**
 * The session lives where every deployed NodeGX app keeps it — localStorage
 * under \`Parse/<appId>/currentUser\`, the runtime's own key — so the exported
 * app and the app it was exported from agree about who is signed in.
 */
const SESSION_KEY = \`Parse/\${APP_ID}/currentUser\`;

/** The wire's session record, stored verbatim. Its user fields are the backend's. */
export interface WireSession {
  objectId: string;
  sessionToken?: string;
  username?: string;
  email?: string;
  [field: string]: unknown;
}

function sessionStorageArea(): Storage | undefined {
  // Absent during a server render; a store with no storage reads "signed out".
  return typeof localStorage === 'undefined' ? undefined : localStorage;
}

/** The stored text, or undefined — the stable snapshot \`useSession\` keys on. */
export function readSessionRaw(): string | undefined {
  const raw = sessionStorageArea()?.[SESSION_KEY];
  return typeof raw === 'string' ? raw : undefined;
}

/** The stored session, or undefined when there is none or it will not parse. */
export function readSession(): WireSession | undefined {
  const raw = readSessionRaw();
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw) as WireSession;
  } catch {
    return undefined;
  }
}

const sessionListeners = new Set<() => void>();

function notifySessionChanged(): void {
  for (const listener of [...sessionListeners]) listener();
}

/**
 * Hear about session changes — this tab's through the listener set, other
 * tabs' through the \`storage\` event (which fires only in tabs that did not
 * make the change). Returns an unsubscribe function.
 */
export function subscribeSession(listener: () => void): () => void {
  sessionListeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    // A null key is \`storage.clear()\` — everything changed, including this.
    if (event.key === null || event.key === SESSION_KEY) listener();
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    sessionListeners.delete(listener);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

function writeSession(session: WireSession): void {
  const storage = sessionStorageArea();
  if (storage !== undefined) storage[SESSION_KEY] = JSON.stringify(session);
  notifySessionChanged();
}

function clearSession(): void {
  const storage = sessionStorageArea();
  if (storage !== undefined) delete storage[SESSION_KEY];
  notifySessionChanged();
}

/**
 * One request on the wire. A failed request throws an Error carrying the
 * backend's own message, which is what every generated Failure path handles.
 *
 * A \`file\` is sent as the body itself, with no JSON content type — the upload
 * route reads raw bytes and sniffs the type (the runtime's own \`xhr.send(file)\`).
 */
async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; file?: Blob; headers?: Record<string, string> } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'X-Parse-Application-Id': APP_ID,
    ...(options.file === undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers ?? {})
  };
  const sessionToken = readSession()?.sessionToken;
  if (sessionToken !== undefined) headers['X-Parse-Session-Token'] = sessionToken;

  let response: Response;
  try {
    response = await fetch(ENDPOINT + path, {
      method: options.method ?? 'GET',
      headers,
      body: options.file !== undefined ? options.file : options.body === undefined ? undefined : JSON.stringify(options.body)
    });
  } catch {
    // A backend that cannot be reached is one sentence, the same one callFunction() throws — not
    // the browser's own (Chrome says "Failed to fetch", Firefox "NetworkError when attempting to
    // fetch resource"). The §43 drive read the browser's through a Record's Error (D8).
    throw new Error(\`Could not reach the backend at \${ENDPOINT}\`);
  }
  const text = await response.text();
  let json: { error?: unknown } | undefined;
  try {
    json = text.length > 0 ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  if (!response.ok) {
    throw new Error(typeof json?.error === 'string' ? json.error : \`Request failed (\${response.status})\`);
  }
  return json as T;
}

/** The wire's Date envelope (\`{ __type: 'Date', iso }\`) on any field, as the interpreter reads it: a Date. */
function fromWireValue(value: unknown): unknown {
  if (value !== null && typeof value === 'object' && (value as { __type?: unknown }).__type === 'Date') {
    const iso = (value as { iso?: unknown }).iso;
    if (typeof iso === 'string') return new Date(iso);
  }
  return value;
}

/** The wire calls a record's identity \`objectId\`; the generated interfaces say \`id\`. */
function fromWire<T extends { id: string }>(record: Record<string, unknown>): T {
  const { objectId, ...fields } = record;
  const row: Record<string, unknown> = { id: String(objectId) };
  for (const [key, value] of Object.entries(fields)) row[key] = fromWireValue(value);
  return row as unknown as T;
}
${liveRecords ? HELD_RECORDS_SOURCE : ''}${wiredFilters ? FILTER_VALUE_SOURCE : ''}
export interface QueryParams {
  where?: unknown;
  sort?: string[];
  limit?: number;
  skip?: number;
}

export async function query<T extends { id: string }>(collection: string, params: QueryParams = {}): Promise<T[]> {
  // A POST that tunnels a GET — the runtime's own shape: a query has to carry
  // a body, and a real GET truncates large filters at the URL length limit.
  const response = await request<{ results: Record<string, unknown>[] }>(\`/classes/\${collection}\`, {
    method: 'POST',
    body: {
      _method: 'GET',
      where: params.where,
      order: params.sort?.join(','),
      limit: params.limit,
      skip: params.skip
    }
  });
  return response.results.map((record) => ${liveRecords ? 'holdRecord(fromWire<T>(record))' : 'fromWire<T>(record)'});
}

/** One record by Id — the runtime's own \`GET /classes/<collection>/<id>\` (ParseWireAdapter.fetch). */
export async function fetchOne<T extends { id: string }>(collection: string, id: string): Promise<T> {
  const response = await request<Record<string, unknown>>(\`/classes/\${collection}/\${encodeURIComponent(id)}\`);
  return ${liveRecords ? 'holdRecord(fromWire<T>(response))' : 'fromWire<T>(response)'};
}

export async function create<T extends { id: string }>(collection: string, data: Partial<T>): Promise<T> {
  const response = await request<Record<string, unknown>>(\`/classes/\${collection}\`, {
    method: 'POST',
    body: data
  });
  return ${liveRecords ? 'holdRecord(fromWire<T>({ ...data, ...response }))' : 'fromWire<T>({ ...data, ...response })'};
}

${liveRecords ? HELD_UPDATE_SOURCE : PLAIN_UPDATE_SOURCE}
export async function remove(collection: string, id: string): Promise<void> {
  await request<unknown>(\`/classes/\${collection}/\${encodeURIComponent(id)}\`, { method: 'DELETE' });
}

/**
 * The runtime's own relation write (ParseWireAdapter.addRelation): a PUT carrying one
 * \`AddRelation\` op whose Pointer names the target record AND its class. The class is not
 * decoration — a Pointer without one makes Parse write \`Relation<undefined>\` into the class
 * schema and refuse every correct write after it, which is why the exporter only translates a
 * Target Record Id that comes from a Record or Query Records of a known class.
 * The wire answers \`{ updatedAt }\`; the running app merges that into its in-process record,
 * which this app does not hold — so nothing is returned.
 */
export async function addRelation(collection: string, id: string, relation: string, targetId: string, targetClass: string): Promise<void> {
  await request<unknown>(\`/classes/\${collection}/\${encodeURIComponent(id)}\`, {
    method: 'PUT',
    body: { [relation]: { __op: 'AddRelation', objects: [{ __type: 'Pointer', objectId: targetId, className: targetClass }] } }
  });
}

/** The same PUT with a \`RemoveRelation\` op (ParseWireAdapter.removeRelation); removing a relation that was never there succeeds identically. */
export async function removeRelation(collection: string, id: string, relation: string, targetId: string, targetClass: string): Promise<void> {
  await request<unknown>(\`/classes/\${collection}/\${encodeURIComponent(id)}\`, {
    method: 'PUT',
    body: { [relation]: { __op: 'RemoveRelation', objects: [{ __type: 'Pointer', objectId: targetId, className: targetClass }] } }
  });
}

export async function logInRequest(username: string, password: string): Promise<WireSession> {
  // \`_method: 'GET'\` is the login tunnel the wire has always used.
  const session = await request<WireSession>('/login', {
    method: 'POST',
    body: { username, password, _method: 'GET' }
  });
  writeSession(session);
  return session;
}

export async function logOutRequest(): Promise<void> {
  await request<unknown>('/logout', { method: 'POST', body: {} });
  clearSession();
}

export async function signUpRequest(data: {
  username?: string;
  password?: string;
  email?: string;
}): Promise<WireSession> {
  const response = await request<WireSession>('/users', { method: 'POST', body: data });
  // \`POST /users\` answers objectId + createdAt + sessionToken and nothing
  // else; the identity the caller just supplied is merged so the session shows
  // it immediately (the runtime client's own hard-won lesson).
  const session: WireSession = { ...response };
  if (data.username !== undefined) session.username = data.username;
  if (data.email !== undefined) session.email = data.email;
  writeSession(session);
  return session;
}

/**
 * \`PUT /users/<objectId>\` — the Set User Properties node's own request (EXP-011 §44), which is
 * \`ParseAuthAdapter.setUserProperties\`: refused with this sentence before any request when
 * nobody is signed in, the fields written to the signed-in user's own row (the backend accepts
 * no other id), and the stored session rewritten with them so a User read re-renders. Email and
 * Username left blank keep their current value — the node's own contract — and a column is
 * sent as given.
 */
export async function updateUserRequest(data: Record<string, unknown>): Promise<WireSession> {
  const session = readSession();
  if (session === undefined) throw new Error('Nobody is signed in.');
  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if ((key === 'username' || key === 'email') && value === '') continue;
    body[key] = value;
  }
  await request<{ updatedAt?: string }>(\`/users/\${encodeURIComponent(session.objectId)}\`, {
    method: 'PUT',
    body
  });
  const next: WireSession = { ...session, ...body };
  writeSession(next);
  return next;
}

/**
 * \`POST /auth/magic-link\` — the Request Magic Link node's own request (EXP-011 §44). The
 * backend answers 200 for a known and an unknown address alike, deliberately, so resolving
 * never means an account exists. A blank redirect is the current page minus the sign-in
 * return parameters, exactly as the runtime fills it (\`_currentUrlWithoutAuthParams\`).
 */
export async function requestMagicLinkRequest(email: string, redirect?: string): Promise<void> {
  await request<unknown>('/auth/magic-link', {
    method: 'POST',
    body: { email, redirect: redirect || currentUrlWithoutAuthParams() }
  });
}

function currentUrlWithoutAuthParams(): string {
  const url = new URL(window.location.href);
  url.searchParams.delete('nodegx_auth');
  url.searchParams.delete('nodegx_auth_error');
  return url.toString();
}

/**
 * \`POST /files/<name>\` — the Upload File node's own request (EXP-011 §45), which is
 * \`ParseWireAdapter.uploadFile\`: the bytes as the body (the backend sniffs the type itself
 * and ignores any declared one), the app id and the session token, and
 * \`X-NodeGX-File-Private: true\` where the node's Private is on — the header the backend reads
 * to restrict the stored file to its uploader — and \`X-NodeGX-File-Readers\` where its Readers
 * is set: the roles that may read the file too, which makes it private on its own. The 201 body
 * is the stored file: its STORED name, its url, and the size and type the backend recorded.
 */
export async function uploadFileRequest(
  file: File,
  isPrivate: boolean,
  readers = ''
): Promise<{ name: string; url: string; contentType?: string; size?: number }> {
  const headers: Record<string, string> = {};
  if (isPrivate) headers['X-NodeGX-File-Private'] = 'true';
  if (readers) headers['X-NodeGX-File-Readers'] = readers;
  return request(\`/files/\${encodeURIComponent(file.name)}\`, {
    method: 'POST',
    file,
    headers: Object.keys(headers).length > 0 ? headers : undefined
  });
}

/**
 * \`GET /files/<name>/sign\` — the Sign File URL node's own request (EXP-011 §45): a fresh
 * \`?exp=&sig=\` link, minted only for a caller who could read the file directly (a private file
 * answers 403 "This file is private." to anyone else, exactly as reading it would).
 */
export async function signFileUrlRequest(name: string): Promise<{ url: string; expiresAt: string; ttlSeconds: number }> {
  return request(\`/files/\${encodeURIComponent(name)}/sign\`);
}

/**
 * \`POST /functions/<name>\` — the Cloud Function node's own request (EXP-011 §41), which is
 * \`cloudfunction2.ts\`'s \`_makeRequest\`: the app id, the session token when someone is signed
 * in, the params as the JSON body. 200/201 carries \`result\`; anything else is a failure whose
 * message is the backend's \`error\` or the runtime's own sentence for it.
 */
export async function callFunction<T>(name: string, params: Record<string, unknown>): Promise<T> {
  sendPlanLimitReport();
  const headers: Record<string, string> = {
    'X-Parse-Application-Id': APP_ID,
    'Content-Type': 'application/json'
  };
  const sessionToken = readSession()?.sessionToken;
  if (sessionToken !== undefined) headers['X-Parse-Session-Token'] = sessionToken;
  let response: Response;
  try {
    response = await fetch(\`\${ENDPOINT}/functions/\${encodeURIComponent(name)}\`, {
      method: 'POST',
      headers,
      body: JSON.stringify(params)
    });
  } catch {
    throw new Error(\`Could not reach the backend at \${ENDPOINT}\`);
  }
  const text = await response.text();
  let json: { result?: T; error?: unknown } | undefined;
  try {
    json = text.length > 0 ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  if (response.status !== 200 && response.status !== 201) {
    // A Cloudflare Worker over its plan's limit answers with Cloudflare's page, not the function's JSON: 503 with
    // 1102 (computing time) or 1027 (the free plan's requests a day), as the text "error code: 1102" or as an HTML page
    // whose code sits in \`<span class="cf-error-code">\` (which one depends on the request's headers; Node's fetch got
    // the page). The visitor gets a sentence, and the site's Worker is told so that it can email its builder
    // (P115 HST-004 §10).
    const limit = /^error code: (1102|1027)\\b|class="cf-error-code">(1102|1027)</.exec(text.trim());
    const limitCode = limit ? (limit[1] ?? limit[2]) : undefined;
    if (limitCode !== undefined) {
      reportPlanLimit(name, limitCode);
      throw new Error(limitCode === '1027' ? PLAN_LIMIT_TODAY : PLAN_LIMIT_NOW);
    }
    throw new Error(typeof json?.error === 'string' ? json.error : 'Failed running cloud function.');
  }
  // No result is still success: the node keeps its previous results and fires Done.
  return (json?.result ?? {}) as T;
}

const PLAN_LIMIT_NOW = "This site has gone over its hosting plan's limit. Please try again in a moment.";
const PLAN_LIMIT_TODAY = "This site has reached its hosting plan's limit for today. Please try again tomorrow.";
const PLAN_LIMIT_KEY = \`nodegx/\${APP_ID}/planLimitReport\`;
/** A report not yet delivered is dropped after three days, so a host that never answers is not asked for ever. */
const PLAN_LIMIT_KEEP_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Tell the site's own Worker that Cloudflare refused a call. Kept in localStorage until the Worker answers: over the
 * daily limit the report is refused too, so the next call after the reset delivers it.
 */
function reportPlanLimit(fn: string, code: string): void {
  const report = JSON.stringify({ code, fn, at: new Date().toISOString() });
  try {
    sessionStorageArea()?.setItem(PLAN_LIMIT_KEY, report);
  } catch {
    // No storage: the one attempt below is all there is.
  }
  postPlanLimitReport(report);
}

/** Deliver a report a refused call left behind; every call tries first, at no cost when there is none. */
function sendPlanLimitReport(): void {
  let report: string | null | undefined;
  try {
    report = sessionStorageArea()?.getItem(PLAN_LIMIT_KEY);
  } catch {
    return;
  }
  if (!report) return;
  let at = NaN;
  try {
    at = Date.parse(JSON.parse(report).at);
  } catch {
    // An unreadable report is dropped below.
  }
  if (!(Date.now() - at < PLAN_LIMIT_KEEP_MS)) {
    try {
      sessionStorageArea()?.removeItem(PLAN_LIMIT_KEY);
    } catch {
      // Nothing to drop.
    }
    return;
  }
  postPlanLimitReport(report);
}

function postPlanLimitReport(report: string): void {
  fetch(\`\${ENDPOINT}/__nodegx/plan-limit\`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: report,
    keepalive: true
  })
    .then((answer) => {
      if (!answer.ok) return;
      try {
        sessionStorageArea()?.removeItem(PLAN_LIMIT_KEY);
      } catch {
        // Delivered; a copy left behind is sent again and the Worker ignores it.
      }
    })
    .catch(() => {
      // Kept for the next call.
    });
}
` +
    (returnLeg ? authReturnLegSource() : '') +
    (noodl ? NOODL_REQUEST_SOURCE : '')
  );
}

/**
 * EXP-011 §79 — the sign-in return leg, appended to `src/api/client.ts` where the app can START a sign-in that comes back
 * to it: a `Sign In With` (the provider's redirect) or a `Request Magic Link` (the link in the inbox). Both come back as
 * `?nodegx_auth=<one-time code>` or `?nodegx_auth_error=<sentence>` on the page they named, and the runtime's UserService
 * picks either up in its constructor (`_consumeAuthReturn` → `ParseAuthAdapter.consumeAuthReturn`). Before this the
 * exported client had no return leg at all, so a magic link signed nobody in (P18-S109-MAGICRETURN).
 *
 * Transcribed: the strip before anything else, the error deferred a tick so a node mounting in the same tick hears it,
 * `POST /oauth/exchange { code }` read as `_makeRequest` reads it (its own request, not `request()`, whose sentences
 * differ: the differential found a 500 with no `error` reading "Request failed (500)"), the whole answer stored as the
 * session (as Log In stores its own), then the announcement. Run once, when the module is first evaluated — at app start, where the runtime runs it at the first
 * user-family node; see §79.4.
 */
function authReturnLegSource(): string {
  return [
    '',
    '// ── The sign-in return leg (EXP-011 §79) ─────────────────────────────────────',
    '',
    '/** A sign-in coming back to this page load, as the runtime keeps it (ParseAuthAdapter\'s OAuthReturnState). */',
    'export interface AuthReturnState {',
    '  inProgress: boolean;',
    '  /** Set once the exchange resolves. */',
    '  succeeded?: boolean;',
    '  error?: string;',
    '  /** `created` | `signed-in` | `linked` | `linked-credentials-revoked`. */',
    '  outcome?: string;',
    '  /** A message worth showing the user — set when the linking rule revoked an old password. */',
    '  notice?: string;',
    '}',
    '',
    'let authReturn: AuthReturnState = { inProgress: false };',
    'const authReturnListeners = new Set<(state: AuthReturnState) => void>();',
    '',
    '/** The state of this page load\'s sign-in return: not one, in progress, or settled. */',
    'export function readAuthReturn(): AuthReturnState {',
    '  return authReturn;',
    '}',
    '',
    '/** Hear the return settle (and an exchange start). Returns an unsubscribe function. */',
    'export function subscribeAuthReturn(listener: (state: AuthReturnState) => void): () => void {',
    '  authReturnListeners.add(listener);',
    '  return () => {',
    '    authReturnListeners.delete(listener);',
    '  };',
    '}',
    '',
    'function announceAuthReturn(): void {',
    '  for (const listener of [...authReturnListeners]) listener(authReturn);',
    '}',
    '',
    '/**',
    ' * The Sign In With node\'s handover (ParseAuthAdapter.signInWithProvider). This NAVIGATES AWAY: nothing after it runs,',
    ' * and the result arrives on a later page load, below. A blank Redirect comes back to this page, minus any leftover',
    ' * sign-in parameters; the backend refuses a target that is neither same-origin nor on its redirect allow-list.',
    ' * Refused, in the call and before anything navigates, when no provider is set.',
    ' */',
    'export function signInWithProviderRequest(provider: unknown, redirect: unknown): void {',
    '  if (!provider) throw new Error(\'Sign In With: no provider was set.\');',
    '  const target = redirect || currentUrlWithoutAuthParams();',
    '  window.location.href =',
    '    ENDPOINT + \'/oauth/\' + encodeURIComponent(String(provider)) + \'/start?redirect=\' + encodeURIComponent(String(target));',
    '}',
    '',
    '/** Rewrite the address bar without the sign-in parameters, keeping everything else. */',
    'function stripAuthParamsFromUrl(remaining: URLSearchParams): void {',
    '  if (!window.history || typeof window.history.replaceState !== \'function\') return;',
    '  const query = remaining.toString();',
    '  const cleaned = window.location.pathname + (query ? \'?\' + query : \'\') + window.location.hash;',
    '  try {',
    '    window.history.replaceState(window.history.state, \'\', cleaned);',
    '  } catch {',
    '    // A sandboxed iframe can refuse replaceState. Not fatal: the exchange still runs and the code is still single-use.',
    '  }',
    '}',
    '',
    '/**',
    ' * Look for a sign-in result in this page\'s URL and act on it (ParseAuthAdapter.consumeAuthReturn). The parameters are',
    ' * stripped BEFORE anything else: a one-time code left in the address bar survives into history and into anything the',
    ' * user copies, and a refresh would re-attempt a code that is already spent.',
    ' */',
    'function consumeAuthReturn(): boolean {',
    '  if (typeof window === \'undefined\' || !window.location) return false;',
    '  let params: URLSearchParams;',
    '  try {',
    '    params = new URLSearchParams(window.location.search);',
    '  } catch {',
    '    return false;',
    '  }',
    '  const code = params.get(\'nodegx_auth\');',
    '  const error = params.get(\'nodegx_auth_error\');',
    '  if (!code && !error) return false;',
    '',
    '  params.delete(\'nodegx_auth\');',
    '  params.delete(\'nodegx_auth_error\');',
    '  stripAuthParamsFromUrl(params);',
    '',
    '  if (error) {',
    '    authReturn = { inProgress: false, succeeded: false, error };',
    '    // Deferred so a listener attached during this same tick still hears it.',
    '    setTimeout(announceAuthReturn, 0);',
    '    return true;',
    '  }',
    '',
    '  authReturn = { inProgress: true };',
    '  void exchangeAuthCode(code as string);',
    '  return true;',
    '}',
    '',
    '/**',
    ' * `POST /oauth/exchange { code }` — the one-time code traded for the session, read as the runtime\'s own auth request',
    ' * reads its answer (ParseAuthAdapter._makeRequest), not as request() does: 200 or 201 is the session, stored whole as',
    ' * Log In stores its own; anything else is the body\'s `error`, else its raw text, else the node\'s own sentence — which',
    ' * is also what an unreachable backend reads (the browser reports status 0 and no text).',
    ' */',
    'async function exchangeAuthCode(code: string): Promise<void> {',
    '  const headers: Record<string, string> = {',
    '    \'X-Parse-Application-Id\': APP_ID,',
    '    \'Content-Type\': \'application/json\'',
    '  };',
    '  const sessionToken = readSession()?.sessionToken;',
    '  if (sessionToken !== undefined) headers[\'X-Parse-Session-Token\'] = sessionToken;',
    '  let status = 0;',
    '  let text = \'\';',
    '  try {',
    '    const response = await fetch(ENDPOINT + \'/oauth/exchange\', { method: \'POST\', headers, body: JSON.stringify({ code }) });',
    '    status = response.status;',
    '    text = await response.text();',
    '  } catch {',
    '    // status 0 and no text, as the runtime\'s request reads a network failure',
    '  }',
    '  let json: (WireSession & { authOutcome?: string; authNotice?: string | null; error?: unknown }) | undefined;',
    '  try {',
    '    json = JSON.parse(text);',
    '  } catch {',
    '    json = undefined;',
    '  }',
    '  if (status === 200 || status === 201) {',
    '    const response = (json || text) as WireSession & { authOutcome?: string; authNotice?: string | null };',
    '    writeSession(response);',
    '    authReturn = { inProgress: false, succeeded: true, outcome: response.authOutcome, notice: response.authNotice || undefined };',
    '  } else {',
    '    authReturn = { inProgress: false, succeeded: false, error: ((json ? json.error : text) as string) || \'Sign-in could not be completed.\' };',
    '  }',
    '  announceAuthReturn();',
    '}',
    '',
    'consumeAuthReturn();',
    ''
  ].join('\n');
}

function envExample(backend: CloudServicesIR): string {
  return (
    "# The exported app's backend — defaults are the project's own (src/api/client.ts).\n" +
    envLine('VITE_NODEGX_ENDPOINT', backend.endpoint) +
    envLine('VITE_NODEGX_APP_ID', backend.appId)
  );
}


/**
 * STY-004 AC6 — what the export resolved out of the project's style dictionary.
 *
 * 🔴 **Counted off the IR, not off the emitted CSS, and the difference is deliberate.** Counting
 * occurrences of a Look's declarations in the output would report a Look as carried whenever its
 * values happened to match something else — the `a-css-property-whose-default-equals-the-test-value`
 * shape. This counts the nodes that *point at* each style, which is the claim the paragraph makes.
 *
 * A node wearing a Look no node's type matches is not counted, because no such node exists: the
 * pair (`name`, `typename`) is how a `variant` resolves at parse, in the runtime, and here.
 */
function stylesReport(ir: ExportIR): StylesReport | undefined {
  const styles = ir.project.styles;
  if (styles === undefined) return undefined;

  const nodes = ir.components.flatMap((component) => component.nodes);

  const looks = styles.variants
    .map((variant) => ({
      name: variant.name,
      typename: variant.typename,
      nodes: nodes.filter((node) => node.variant === variant.name && node.type === variant.typename).length
    }))
    .filter((look) => look.nodes > 0)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  // A text style is reached through any `<prefix>textStyle` parameter, on the node itself or lent
  // to it by its Look — the same two sources the parser expands, so the count matches the CSS.
  const textStyleNamesOf = (node: (typeof nodes)[number]): string[] =>
    [...node.parameters, ...(node.inheritedParameters ?? [])]
      .filter((p) => p.name.endsWith('textStyle') && p.value.kind === 'literal' && typeof p.value.value === 'string')
      .map((p) => String((p.value as { value: unknown }).value));

  const textStyles = Object.keys(styles.textStyles)
    .map((name) => ({ name, nodes: nodes.filter((node) => textStyleNamesOf(node).includes(name)).length }))
    .filter((style) => style.nodes > 0)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  const looksWithUnemittedStates = styles.variants
    .filter((variant) => Object.keys(variant.stateParameters).length > 0)
    .filter((variant) => looks.some((look) => look.name === variant.name && look.typename === variant.typename))
    .map((variant) => variant.name)
    .sort();

  return {
    looks,
    textStyles,
    colors: Object.keys(styles.colors).sort(),
    looksWithUnemittedStates
  };
}
