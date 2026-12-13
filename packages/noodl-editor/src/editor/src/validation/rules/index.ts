/**
 * SUB-006 — Semantic Validator: rule registry
 *
 * The canonical, ordered list of rules. Order is "value order" (the order a
 * reader most wants to see problems in): duplicate id → legacy placeholder →
 * unknown type → missing port → dangling connection → unresolved component ref
 * → orphaned node → type mismatch → mis-sequenced control signal.
 *
 * `legacyImportPlaceholder` (LIB-006) sits second because it is the most
 * definite statement in the set — the importer looked at that construct and
 * could not convert it — and because it *supersedes* the unknown-type warning
 * on the same node, so a reader should meet it first.
 *
 * `duplicateNodeId` leads because a colliding id undermines every rule after
 * it: the others resolve nodes by id, so if the primary key is not unique their
 * findings are reported against whichever node won the collision.
 *
 * @module noodl-editor/validation/rules
 */

import { Rule } from './types';
import { duplicateNodeId } from './duplicateNodeId';
import { malformedNode } from './malformedNode';
import { legacyImportPlaceholder } from './legacyImportPlaceholder';
import { unknownNodeType } from './unknownNodeType';
import { nonexistentPort } from './nonexistentPort';
import { parameterValue } from './parameterValue';
import { danglingConnection } from './danglingConnection';
import { unresolvedComponentRef } from './unresolvedComponentRef';
import { orphanedNode } from './orphanedNode';
import { detachedPageContent } from './detachedPageContent';
import { invalidHierarchy } from './invalidHierarchy';
import { deprecatedNode } from './deprecatedNode';
import { duplicateSingleton } from './duplicateSingleton';
import { typeIncompatibleConnection } from './typeIncompatibleConnection';
import { signalDrivenStaleInput } from './signalDrivenStaleInput';
import { signalIntoValuePort } from './signalIntoValuePort';
import { unwiredOutcome } from './unwiredOutcome';
import { failureReachesNothing } from './failureReachesNothing';
import { completedCommitsUnchecked } from './completedCommitsUnchecked';
import { repeatedSiblingSubtree } from './repeatedSiblingSubtree';
import { labelNotAClickTarget } from './labelNotAClickTarget';
import { dialogWithoutName } from './dialogWithoutName';
import { oversizedPage } from './oversizedPage';
import { unlabelledNode } from './unlabelledNode';
import { settingsDiagnostic } from './settingsDiagnostic';
import { functionScriptNotCompiled } from './functionScriptNotCompiled';
import { functionNeverReruns } from './functionNeverReruns';
import { functionRunOnChangeUnknown } from './functionRunOnChangeUnknown';
import { conditionReadsASiblingsChange } from './conditionReadsASiblingsChange';
import { contentRowSplitsItsChildren, controlFillsItsRow, rowOfWordsFillsItsColumn } from './layoutFillTraps';
import { bandWithoutShell } from './bandWithoutShell';
import { clickAreaHoldsAControl } from './clickAreaHoldsAControl';

export const ALL_RULES: Rule[] = [
  duplicateNodeId,
  // FIX-023 — second, for the same reason `legacyImportPlaceholder` is third:
  // it makes the most definite statement about the nodes it covers ("this
  // object is not a node") and it supersedes the unknown-type warning on them.
  // It cannot lead, because it reports *by id* and a colliding id would send
  // the reader to the wrong node.
  malformedNode,
  legacyImportPlaceholder,
  unknownNodeType,
  nonexistentPort,
  // ✅ D13 — beside `nonexistentPort` because they are the same question asked
  // of the two halves of a node's surface: that one checks the ports a
  // *connection* names, this one the ports a *parameter* names, and it also
  // checks the value. Until this rule existed the second half was unchecked by
  // the CLI gate entirely.
  parameterValue,
  danglingConnection,
  unresolvedComponentRef,
  orphanedNode,
  detachedPageContent,
  // P107 R23 — beside the other two tree rules: `orphanedNode` asks whether a parent exists, this one whether the
  // node may sit in it
  invalidHierarchy,
  // P107 R25 — the editor refuses to create these; the checker warns on them
  deprecatedNode,
  // P107 R34 — a second Page (or cloud Request) in one component, as the editor marks it
  duplicateSingleton,
  // P107 R40 — what a node's saved settings make it tell the editor once the app runs, read from its spec
  settingsDiagnostic,
  typeIncompatibleConnection,
  signalDrivenStaleInput,
  // DEF-002 §3 — beside `typeIncompatibleConnection`'s neighbours because it is
  // the question that rule deliberately does not ask: it treats "a signal is
  // involved" as compatible, which is right for a signal into a signal and is
  // exactly why nothing looked at the direction.
  signalIntoValuePort,
  unwiredOutcome,
  // DEF-002 §2 — beside `unwiredOutcome` because they are the same author
  // mistake at two altitudes: that one is an outcome the author enumerated and
  // missed, this one is the outcome that, inside a cloud function, decides
  // whether the caller is answered at all.
  failureReachesNothing,
  // DEF-004 §4c — immediately after `failureReachesNothing` because they are the
  // two halves of one question, and the second only makes sense having read the
  // first. That one asks whether the caller is answered at all; this one asks
  // whether what it is told is true. Measured: on the pre-SBR-015 `publishPage`
  // the first fires on `prep` and never on the `RunTasks` carrying the defect,
  // so this covers a hole in it rather than repeating it.
  completedCommitsUnchecked,
  // P121 bugs SCRIPTCOMPILE / NEVERRUNS — a Function that can never run, and one that never
  // re-runs: breakage of the graph's behaviour, so beside the outcome rules and before the
  // arrangement ones.
  functionScriptNotCompiled,
  functionNeverReruns,
  functionRunOnChangeUnknown,
  // P112-OWN018-FANOUT (ruled 2026-10-27 "Teach it and warn") — beside the Function rules: what a graph's signals do in
  // what order, read from the wires. Two gates off one signal, one changing what the other reads.
  conditionReadsASiblingsChange,
  repeatedSiblingSubtree,
  // DEF-025 — beside `repeatedSiblingSubtree` because both read the visual
  // tree's arrangement rather than wires: that one asks whether siblings
  // should have been one component, this one whether the Text sibling of a
  // toggle control was meant to be the control's own label.
  labelNotAClickTarget,
  // P99 HLT-014 §3.1 — beside `labelNotAClickTarget` because they are the same
  // question at two scales: that one asks whether a control's words can be
  // tapped, this one whether a whole dialog can be named out loud. Both are
  // warnings on graphs that are otherwise correct, and both were calibrated
  // against the shipped corpus before they were written — this one is 0 hits
  // on all ten templates.
  dialogWithoutName,
  // P121-TWO003-NESTEDBUTTON (ruled 2026-10-27) — beside the two above: what a keyboard and a screen reader reach, read
  // from the arrangement. An info, live, so the Problems panel and an agent's write both say it.
  clickAreaHoldsAControl,
  // P112-OWN020-PILLWRAP / FILLGROW (ruled 2026-10-26: warn and teach) — a node with no size setting fills its parent,
  // read from the arrangement like the two above, and live so a person sees it while editing.
  contentRowSplitsItsChildren,
  rowOfWordsFillsItsColumn,
  controlFillsItsRow,
  // P112 OWN-028 AC3 — beside the two above: a band's content outside a shell, read from the arrangement, live.
  bandWithoutShell,
  oversizedPage,
  // LEG-002 — last, and deliberately: it is the only rule in the set that
  // reports a matter of legibility rather than of correctness, and a reader
  // should meet everything that describes breakage first.
  unlabelledNode
];

export {
  duplicateNodeId,
  malformedNode,
  legacyImportPlaceholder,
  unknownNodeType,
  nonexistentPort,
  parameterValue,
  danglingConnection,
  unresolvedComponentRef,
  orphanedNode,
  detachedPageContent,
  invalidHierarchy,
  deprecatedNode,
  duplicateSingleton,
  settingsDiagnostic,
  typeIncompatibleConnection,
  signalDrivenStaleInput,
  signalIntoValuePort,
  unwiredOutcome,
  completedCommitsUnchecked,
  functionScriptNotCompiled,
  functionNeverReruns,
  functionRunOnChangeUnknown,
  conditionReadsASiblingsChange,
  repeatedSiblingSubtree,
  labelNotAClickTarget,
  clickAreaHoldsAControl,
  oversizedPage,
  unlabelledNode
};

export * from './types';
