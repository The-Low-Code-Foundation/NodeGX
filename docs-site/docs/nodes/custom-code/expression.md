---
title: "Expression"
---
Evaluates a one-line JavaScript expression whose free variables become input ports; outputs the result as value, boolean, string and events.

Expression compiles the JavaScript expression in its `expression` parameter and re-evaluates it whenever any referenced input changes. The `run` signal is additive — it evaluates the expression now and reports `done`, or `failure` if the expression will not compile or throws; untick an input under Run On Value Change to stop that one triggering a run. Every free variable name in the expression text becomes an input port of that name — write `price * quantity` and the node grows `price` and `quantity` inputs. The result is exposed simultaneously as `result` (untyped), `asNumber`, `asString`, `asBoolean`, plus level booleans `isTrue`/`isFalse` and edge signals `isTrueEv`/`isFalseEv` that fire when the truthiness changes.

## When to use it

Small computations and predicates inline in a graph: arithmetic, comparisons, string interpolation via template syntax, ternaries. For multi-statement logic, side effects, or async work use the Function node; for combining two booleans And/Or are clearer.

## At a glance

| | |
|---|---|
| Category | CustomCode |
| Type name | `Expression` |
| Available in | browser, cloud |
| SSR compatibility | safe |
| Provided by | `noodl-runtime` |
| Behaviour spec | version 5 ([under the hood](#under-the-hood)) |

## Inputs

### Values

| Name | Type | Default | Description |
|---|---|---|---|
| `evaluateAtLoad` | Boolean | `true` | Whether the expression runs when the page loads even though an input it reads has not arrived yet. Those inputs read as undefined, so `m !== false` is true and `m === true` is false. An expression that throws or gives NaN over them waits for its inputs instead. Untick to wait for an input to arrive |
| `expression` | String | — | JavaScript expression whose value becomes Result. Every name it reads becomes an input port, except JavaScript's own (String, Number, JSON, Date, parseInt, Math and the rest), the Math shortcuts (round, min, pi…) and keywords such as typeof; a port can never be called one of those, nor run, expression or evaluateAtLoad, which are this node's own inputs |

### Signals

| Name | Type | Default | Description |
|---|---|---|---|
| `run` | Signal | — | Evaluates the expression now. This is additional to the inputs that re-run it; untick an input under Run On Value Change to stop that one triggering a run |

### What each input does

**Expression** (`expression`)

- new text, with Run wired: its inputs become the names it reads, and nothing is evaluated until Run or a changed ticked input
- new text, with Run not wired: its inputs become the names it reads, and it is evaluated at the end of the frame — On True or On False; before any input has arrived, only if Evaluate At Load is ticked

**Run** (`run`)

- always: evaluated once at the end of the frame, however many Runs arrived — On True or On False, and Done for each Run; Error, and Failure for each Run, if it does not compile or throws

**Evaluate At Load** (`evaluateAtLoad`)

- always: whether an evaluation before any input has arrived goes ahead

## Outputs

### Values

| Name | Type | Default | Description |
|---|---|---|---|
| `asBoolean` | Boolean | — | Whether Result is truthy, for wiring straight to a boolean input |
| `asNumber` | Number | — | Result read as a number, falling back to 0 when it is not one |
| `asString` | String | — | Result rendered as text, and blank when it is null or undefined |
| `isFalse` | Boolean | — | Whether Result is falsy; null until the expression has been evaluated at least once |
| `isTrue` | Boolean | — | Whether Result is truthy; null until the expression has been evaluated at least once |
| `result` | * | — | What the expression evaluated to; null until it has been evaluated at least once |

### Signals

| Name | Type | Default | Description |
|---|---|---|---|
| `completed` | Signal | — | Fires after every invocation, whatever the outcome — wire this to carry on regardless. Failure still fires and still carries its reason, so this cannot hide an error |
| `done` | Signal | — | Fires once a Run you triggered has evaluated the expression, after On True or On False |
| `isFalseEv` | Signal | — | Fires after an evaluation whose Result is falsy |
| `isTrueEv` | Signal | — | Fires after an evaluation whose Result is truthy |

### Failure outputs

| Name | Type | Default | Description |
|---|---|---|---|
| `error` | String | — | The compile or evaluation error, in JavaScript's own words |
| `failure` | Signal | — | Fires when the expression could not be compiled, or threw while being evaluated |

## Dynamic ports

_This node's port list changes at runtime (runtime-discovered); the tables above may be incomplete for a given instance._

Input ports are created for each free variable referenced in the "expression" parameter (e.g. the expression "a + b" yields number inputs named "a" and "b"). The "result" output and its type follow the expression.

## Ports at runtime

Inputs are runtime-discovered by parsing the expression text: each identifier that is not a built-in becomes an input port registered on demand. The port set therefore changes whenever the expression is edited, and cannot be known without the expression. Reads of Noodl.Variables/Objects inside the expression additionally subscribe the node to those stores. At load the expression runs even if an input it reads has not arrived: that input reads as undefined, so a guard like `m !== false` on an optional component input is true and the part shows. If it throws or gives NaN over those unset inputs, the node waits for an input instead and Result stays null. Untick Evaluate At Load to always wait.

## Patterns

- Input validation: text ports feed an Expression predicate; its `result` drives a Condition's `condition`.
- Derived display values: `asString` → a Text's `text` for computed captions.

## Watch out for

- Chaining many Expression nodes to build a program — one Function node with readable JavaScript beats a lattice of expressions.
- Side effects in the expression; it may evaluate more often than you expect. Expressions must stay pure.
- Naming an input after something JavaScript already has. String, Number, Boolean, Object, Array, JSON, Date, Math, parseInt, parseFloat, isNaN, isFinite, NaN, Infinity, undefined, window, document, the Math shortcuts (round, min, max, abs, pi…) and keywords such as typeof are never ports, so a wire into one delivers nothing. Call the value `count` or `label` instead.
- Writing an object literal: a key is read as a name, so `{ size: n }` grows a `size` input beside `n`. Build objects in a Function node.

## Examples

**Validate an input before acting on a click**

The idiomatic gate shape: a Button click does not act directly — it evaluates a Condition. The Condition's boolean comes from an Expression that checks the text input's current value, so the same click either proceeds (ontrue) or reveals an error message (isfalse drives the error Text's visibility as a level, not a pulse). The Condition's Run On Value Change box is unticked (`runOnChange-condition: false`), so only the click evaluates it: ticked (or unset), a valid entry would send the sign-up while it is being typed. Note the two kinds of flow: text/booleans are values, onClick/eval/ontrue are momentary signals.

## Related nodes

[Function](./java-script-function.md), [Condition](../logic/condition.md), [And](../logic/and.md), [Or](../logic/or.md), [String Format](../string-manipulation/string-format.md), [Number Remapper](../math/number-remapper.md)

## Code export

Exports to React. A project that uses it exports this node as React code.

[How export works](../../how-export-works.md) shows what an export writes, with a worked example.

## Under the hood

This node's behaviour is written down as an executable spec in `@nodegx/node-spec`, version 5. The spec is the reference the conformance tests grade the runtime against. Every rule in it cites the line of the runtime it was read from. The full spec is at the bottom of this page.

### What it depends on outside the node

- the shared store of Objects and Arrays, looked up by id (`registry`)

### Starting state

```json
{
  "body": "",
  "referenced": [],
  "reserved": [],
  "scope": {},
  "names": [],
  "unticked": {},
  "arrived": false,
  "pendingLoad": false,
  "evaluateAtLoad": true,
  "scheduled": false,
  "tokens": 0,
  "cached": null,
  "evaluated": false,
  "deps": {
    "variables": [],
    "objects": [],
    "arrays": []
  }
}
```

### How inputs are converted

Inputs not listed arrive as sent.

| Input | Conversion | What it does |
|---|---|---|
| Evaluate At Load (`evaluateAtLoad`) | `not-false` | only an explicit `false` turns it off; no value, `0` and `""` leave it on |

### How actions report back

Each time Run is triggered, the node reports exactly one of **Done** or **Failure**.

## The full spec {#spec-source}

The spec's source, as the docs were generated. Helpers it imports live beside it in `packages/nodegx-node-spec/src`.

```ts title="packages/nodegx-node-spec/src/nodes/expression.ts"
/**
 * Expression — read from `packages/noodl-runtime/src/nodes/std-library/expression.ts` on 2026-10-09 (NSP-017, s64), with
 * `expression-ports.ts` (which names become ports), node.ts `shouldRunOnValueChanged` / `registerRunOnValueChangeInput` and
 * nodedefinition.ts's `registerInputIfNeeded` wrapper beside it. Every rule below was measured on the runtime target before it
 * was written (the s64 probe, 29 cases).
 *
 * R3 (a): the runtime wins by default. Every rule below cites the line it was read from.
 *
 * NOT A GRAMMAR OF OURS. NSP-017 §3 expected "the grammar and the coercions" — measured, there is none: the node compiles the
 * author's text as JAVASCRIPT, `new Function(<ports>…, 'Noodl', preamble + 'return (' + text + ');')` (:504, :455-477, :783-791).
 * `expression-evaluator.ts` and `expression-type-coercion.ts` belong to a different feature — an expression typed into ANY node's
 * port (node.ts :340-343) — not to this node. So this spec does what the Repeater's Script and Array Map do: it compiles and runs
 * the same text with the same `Function` in the same engine, and writes down everything AROUND it — which names become ports, when
 * the text runs, what each output says before and after, what a compile failure and a throw do, and what Run owes.
 *
 * THE RULES:
 *   - PORTS (:502-535, expression-ports.ts): every name the text reads as a variable, once, in order, except JavaScript's own
 *     globals, the Math shortcuts the preamble declares (`min`, `pi`, `round` …), the Noodl names and keywords — the runtime's
 *     lexer, carried here as a byte-identical copy (`./expression-ports.ts`, held by tests/expression-ports-parity.test.ts). Each
 *     port has a `runOnChange-<name>` checkbox, ticked unless a `false` is written (run-on-value-change.ts :121-139). A name the
 *     text stops reading loses its port, its value and its checkbox's answer (:514-518, node.ts :235-239) — it comes back ticked.
 *   - ANY OTHER NAME is accepted on first write (`registerInputIfNeeded` :186-214): a reserved one as a port that does nothing, a
 *     `runOnChange-<x>` one as the checkbox for `x` (nodedefinition.ts :519-527), any other as an input the text does not read
 *     (a STRAY) — its value is kept, an arrival re-runs the node like any other, and it joins the compiled function's parameters
 *     the next time the text is set.
 *   - WHEN IT RUNS — once per frame at most (:255-258), at the frame's end: a value that CHANGED (run-on-value-change.ts
 *     `valueDidChange`) on a ticked port (:215-228); Run, always (:599-603); the text being set (:611 — only while `Run` is NOT
 *     wired: a scenario wires it under `wired`, P107-C155, and the text then waits for Run or an input). The text being set while no port it reads has ever had a value is the LOAD evaluation (:234-244): it runs over
 *     the unset ports (they read `undefined`) unless Evaluate At Load is unticked, and an answer it cannot give — a compile
 *     failure, a throw, `NaN` — is no answer: nothing is sent, nothing fires, nothing is reported (:437-454, :269-277).
 *   - WHAT IT SENDS (:278-307): Result, Is True, Is False and the three typed results when the answer is not the same JavaScript
 *     value as the last one (`!==`, so `NaN` and every new object count as new) or this is the first answer; then On True or On
 *     False, every evaluation. Before the first answer Result / Is True / Is False read `null`; the typed results read the cached
 *     `null` (`''`, `0`, `false`).
 *   - FAILURE (:346-424): a text that will not compile (`expression/compile-failed`, "The expression could not be compiled: " +
 *     the engine's message) or that throws (`expression/threw`, "The expression threw: " + the message) answers `0`, writes
 *     Error, and — per distinct message until an evaluation works — pulses Failure, unless Run asked: then every waiting Run is
 *     answered `failure` with the code and Failure is not pulsed separately. Done answers every other Run, after On True / On False.
 *   - A RESERVED NAME (v3, row C145, ruled "Block the three names"): a text that reads `run`, `expression` or `evaluateAtLoad` — the
 *     node's own inputs — gets no port for it (expression-ports.ts reserves them) and fails every evaluation with
 *     `expression/reserved-name`, before anything is compiled; a load evaluation over unset ports stays silent, as for any failure.
 *   - ERROR IS CLEARED ON THE WIRE (v2, row C144, as ruled for D25 "Clear it to blank text"): a working evaluation after a failure
 *     writes Error as blank text and sends it, once; a later one finds it blank and sends nothing (v1 emptied it without sending it,
 *     so a wire on Error kept the last failure).
 *
 *   - THE NOODL GLOBALS (v4, s68 — the world's REGISTRY): the text reads `Variables`, `Objects` and `Arrays` through the API
 *     handed as the last argument (:449-452 — `window.Noodl`, the viewer's noodl-js-api.ts :26-28, :54-74): Variables is the
 *     `--ndl--global-variables` record, `Objects.x` the record `x`, `Arrays.x` the array `x`, each made on first read. Setting
 *     the text subscribes to what `detectDependencies` finds in it (:555-579 — expression-evaluator.ts, carried verbatim in
 *     `./expression-dependencies.ts`), dropping what the last text subscribed to, and a change it hears re-runs the node as an
 *     always-ticked arrival (`_scheduleAutomaticEvaluation` :232-236 — nothing while a port the text reads has never had a value):
 *     a Variable it names (or a change that names no key), any key of an Object it names, and any change of an Array it names
 *     — an item added or removed, the list replaced (v5, row C150: v4 subscribed to a RECORD named like the array, so the array's
 *     own changes were not heard). A member's own key moving is not heard: the array does not re-notify it; a Run reads it.
 *   - THE ARGUMENTS (v5, row C151): the values of the names the function was COMPILED with, then the API — so `Noodl` is always
 *     the parameter after them. v4 wrote the values over one argument array in the order the text last set (never shortened) and
 *     appended the API after all of it: a stray input, or a text that once read more names, handed `Noodl` nothing or a stale value.
 *
 * Not in v5: a node deleted (:178-184 — the
 * subscription dropped; no play deletes a node).
 */

import { defineNode, type ChangeEvent, type InputDecl, type WatchTarget, type WorldView } from '../spec';
import { valueDidChange } from './condition';
import { detectDependencies, type ExpressionDependencies } from './expression-dependencies';
import { expressionNodeInputsRead, expressionPorts, isReservedExpressionName } from './expression-ports';

/** :753-778 — declared in front of every expression. */
const PREAMBLE = [
  'var min = Math.min,' +
    '    max = Math.max,' +
    '    cos = Math.cos,' +
    '    sin = Math.sin,' +
    '    tan = Math.tan,' +
    '    sqrt = Math.sqrt,' +
    '    pi = Math.PI,' +
    '    round = Math.round,' +
    '    floor = Math.floor,' +
    '    ceil = Math.ceil,' +
    '    abs = Math.abs,' +
    '    random = Math.random,' +
    '    pow = Math.pow,' +
    '    log = Math.log,' +
    '    exp = Math.exp;' +
    'try {' +
    '  var NoodlContext = (typeof Noodl !== "undefined") ? Noodl : (typeof global !== "undefined" && global.Noodl) || {};' +
    '  var Variables = NoodlContext.Variables || {};' +
    '  var Objects = NoodlContext.Objects || {};' +
    '  var Arrays = NoodlContext.Arrays || {};' +
    '} catch (e) {' +
    '  var Variables = {}, Objects = {}, Arrays = {};' +
    '}'
].join('');

const RUN_ON_CHANGE = 'runOnChange-';

/** expression-evaluator.ts :250 — the record the Variables are kept on. */
const VARIABLES = '--ndl--global-variables';

/**
 * :449-452 — the Noodl API handed as the last argument: `window.Noodl` as the viewer fills it (noodl-js-api.ts :26-28, :54-74),
 * over the play's registry. Variables read at each use; the proxies over two functions, every property a name, as the viewer's.
 */
function noodlApi(w: WorldView): unknown {
  return {
    get Variables() {
      return w.registry.model(VARIABLES);
    },
    Objects: new Proxy(function () {}, { get: (_t, prop) => w.registry.model(prop) }),
    Arrays: new Proxy(function () {}, { get: (_t, prop) => w.registry.collection(prop) })
  };
}

const NO_DEPENDENCIES: ExpressionDependencies = { variables: [], objects: [], arrays: [] };

/**
 * expression-evaluator.ts :241-286 `subscribeToChanges` — what one text listens to: the Variables record when it names a Variable,
 * each Object's record, and each Array (v5, row C150 — v4 listened to a RECORD named like it).
 */
function watched(d: ExpressionDependencies): WatchTarget[] {
  const models = [...(d.variables.length > 0 ? [VARIABLES] : []), ...d.objects].filter((id, i, all) => all.indexOf(id) === i);
  const arrays = d.arrays.filter((id, i, all) => all.indexOf(id) === i);
  return [...models.map((model) => ({ model })), ...arrays.map((collection) => ({ collection }))];
}

type Failure = { code: 'expression/compile-failed' | 'expression/threw' | 'expression/reserved-name'; message: string };

export type ExpressionState = {
  /** :504 — the function body: the preamble and `return (<text>);`. `''` until the text is set (:163), which compiles to a function returning `undefined`. */
  body: string;
  /** :508 `referencedPorts` — the names the CURRENT text reads. */
  referenced: readonly string[];
  /** `reservedReads` (v3, row C145) — the node's own input names the CURRENT text reads as variables. */
  reserved: readonly string[];
  /** :46 `scope` — every input's value by name, in registration order: the text's ports, then strays. */
  scope: Readonly<Record<string, unknown>>;
  /** :565 `inputNames` — `Object.keys(scope)` as it stood when the text was last set (v5: no longer the order values are handed in — `compiledWith` is). */
  names: readonly string[];
  /** The parameter names the function was compiled with (`Object.keys(scope)` then, :457), or `undefined` until it compiles. */
  compiledWith: readonly string[] | undefined;
  /** node.ts `_runOnValueChange` — a checkbox's answer; absent is ticked. */
  unticked: Readonly<Record<string, true>>;
  /** :72 `anyInputArrived` — never reset. */
  arrived: boolean;
  /** :110 `pendingLoadEvaluation`. */
  pendingLoad: boolean;
  /** :108 */
  evaluateAtLoad: boolean;
  scheduled: boolean;
  /** :106 — Runs waiting for the frame's evaluation. */
  tokens: number;
  /** :48 `cachedValue` — `null` until the first answer (:157). */
  cached: unknown;
  /** :54 `hasEvaluated` */
  evaluated: boolean;
  /** :98 `lastError` — what the Error getter reads. */
  lastError: string | undefined;
  /** :100 `lastReportedError` */
  lastReported: string | undefined;
  /** :76 `noodlDependencies` (v4) — what the current text subscribed to. */
  deps: ExpressionDependencies;
};

/** :455-477 `_compileFunction` — the function, or the engine's message. */
function compile(names: readonly string[], body: string): { fn?: (...args: unknown[]) => unknown; error?: string } {
  try {
    return { fn: new Function(...names, 'Noodl', body) as (...args: unknown[]) => unknown };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * :448-457 `_argumentsForEvaluation` — the value of each name the function was compiled with, then the API, so `Noodl` is the
 * parameter after them (v5, row C151).
 */
const argumentsFor = (compiledWith: readonly string[], s: Readonly<ExpressionState>, w: WorldView): unknown[] => [...compiledWith.map((n) => s.scope[n]), noodlApi(w)];

/** The compiled function (compiling with the scope's names now when it has not compiled since the text was set) and the names it took. */
function compiled(s: Readonly<ExpressionState>): { fn?: (...args: unknown[]) => unknown; error?: string; compiledWith: readonly string[] | undefined } {
  const names = s.compiledWith ?? Object.keys(s.scope);
  const c = compile(names, s.body);
  return { ...c, compiledWith: c.fn ? names : undefined };
}

const NOT_EVALUATED = Symbol('not evaluated');

/** :437-454 `_evaluateOverUnsetInputs` — the answer over ports that have not arrived, or none. */
function overUnset(s: Readonly<ExpressionState>, w: WorldView): { value: unknown; compiledWith: readonly string[] | undefined } {
  const c = compiled(s);
  if (!c.fn) return { value: NOT_EVALUATED, compiledWith: undefined };
  let value: unknown;
  try {
    value = c.fn(...argumentsFor(c.compiledWith ?? [], s, w));
  } catch {
    return { value: NOT_EVALUATED, compiledWith: c.compiledWith };
  }
  return { value: value !== value ? NOT_EVALUATED : value, compiledWith: c.compiledWith };
}

/** `reservedNameMessage` (v3, row C145) — what the node says about a text that reads one of its own input names. */
function reservedNameMessage(names: readonly string[]): string {
  const list = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names.join('');
  return names.length === 1
    ? `${list} is the name of one of this Expression's own inputs (Expression, Run, Evaluate At Load), so the expression cannot read a variable called that — rename it, for example to ${list}Value`
    : `${list} are names of this Expression's own inputs (Expression, Run, Evaluate At Load), so the expression cannot read variables called those — rename them`;
}

/** :379-424 `_calculateExpression` — the answer (`0` on a failure) and the failure. */
function calculate(s: Readonly<ExpressionState>, w: WorldView): { value: unknown; failure?: Failure; compiledWith: readonly string[] | undefined } {
  // v3, row C145: a text that reads the node's own input names fails before anything is compiled
  if (s.reserved.length > 0) return { value: 0, failure: { code: 'expression/reserved-name', message: reservedNameMessage(s.reserved) }, compiledWith: s.compiledWith };
  const c = compiled(s);
  if (!c.fn) return { value: 0, failure: { code: 'expression/compile-failed', message: 'The expression could not be compiled: ' + (c.error || 'syntax error') }, compiledWith: undefined };
  try {
    return { value: c.fn(...argumentsFor(c.compiledWith ?? [], s, w)), compiledWith: c.compiledWith };
  } catch (e) {
    return { value: 0, failure: { code: 'expression/threw', message: 'The expression threw: ' + (e as Error).message }, compiledWith: c.compiledWith };
  }
}

const VALUES = ['result', 'isTrue', 'isFalse', 'asString', 'asNumber', 'asBoolean'] as const;

/** A port the text reads, as `registerInput` makes it (:525-530) — no type, no conversion. */
const valuePort = (): InputDecl => ({ type: '*', coerce: 'none' });
/** run-on-value-change.ts :121-139 — `default: true`, and only an explicit `false` unticks. */
const checkboxPort = (): InputDecl => ({ type: 'boolean', default: true, coerce: 'not-false', editOnly: true });

/** :255-258 — schedule the frame's evaluation (one per frame, however many asked). */
const schedule = { scheduled: true } as const;

export const Expression = defineNode({
  type: 'Expression',
  // v3 (P109 ISL-051, s33): a text that reads run, expression or evaluateAtLoad gets no port for it and fails, every evaluation, with
  // `expression/reserved-name` (row C145, ruled "Block the three names"); in v2 the editor drew the port and the text threw "run is not defined"
  // v2 (P109 ISL-051, s32): a working evaluation after a failure sends Error as blank text, once (row C144)
  // v4 (s68): the Noodl globals — Variables, Objects, Arrays read from the world's registry, and the changes the node subscribes to
  // re-run it (an Array's own changes are not heard: row C150); v3 handed the text an empty API
  // v5 (P109 ISL-051, s35): an Array's own changes are heard — an item added or removed, the list replaced (row C150; v4 listened to a
  // RECORD named like it); the arguments are the compiled names' values, then the API (row C151; v4 handed Noodl a stray's slot)
  version: 5,
  source: 'packages/noodl-runtime/src/nodes/std-library/expression.ts',
  needs: ['registry'],
  worldPool: {
    registries: [
      {},
      {
        models: { [VARIABLES]: { v: 1, w: 'x' }, o: { k: 'a' }, a: { k: 1 }, b: { k: 2 } },
        collections: { list: ['a'] },
        writes: [
          { at: 1, record: VARIABLES, key: 'v', value: 2 },
          { at: 1, array: 'list', add: 'b' },
          { at: 10, record: 'o', key: 'k', value: 'b' },
          { at: 10, record: VARIABLES, key: 'w', value: 'y' },
          { at: 100, record: 'a', key: 'k', value: 3 },
          { at: 100, record: 'list', key: 'k', value: 1 },
          { at: 1000, array: 'list', set: [] },
          { at: 1000, record: VARIABLES, key: 'v' }
        ]
      }
    ],
    advances: [1, 10, 100, 1000]
  },

  state: {
    body: '',
    referenced: [],
    reserved: [],
    scope: {},
    names: [],
    compiledWith: undefined,
    unticked: {},
    arrived: false,
    pendingLoad: false,
    evaluateAtLoad: true,
    scheduled: false,
    tokens: 0,
    cached: null,
    evaluated: false,
    lastError: undefined,
    lastReported: undefined,
    deps: NO_DEPENDENCIES
  } as ExpressionState,
  // :479-482
  inspect: (s) => String(s.cached),
  // :698-703, :710 — Done for a Run, Failure both a Run's answer and a plain pulse
  outcomes: ['done', 'failure'],

  inputs: {
    // :484-589 — panel only: a value reaches it from the property panel, never a wire
    expression: {
      type: 'string',
      coerce: 'none',
      editOnly: true,
      displayName: 'Expression',
      group: 'General',
      description:
        "JavaScript expression whose value becomes Result. Every name it reads becomes an input port, except JavaScript's own (String, Number, JSON, Date, parseInt, Math and the rest), the Math shortcuts (round, min, pi…) and keywords such as typeof; a port can never be called one of those, nor run, expression or evaluateAtLoad, which are this node's own inputs",
      examples: [
        'a + b',
        'a * 2',
        'a !== false',
        '2 + 2',
        'a.b.c',
        'a +',
        '',
        'max(a, b) + pi',
        "a + ''",
        'String(a) + typeof b',
        '`${a}!`',
        'a ? b : null',
        '({ v: a })',
        'b',
        // the node's own input name: no port, and every evaluation fails as a reserved name (v3, row C145)
        'run',
        // v4 — the Noodl globals: a Variable, an Object, an Array (heard since v5: row C150), a port beside a global, one the lexer misses
        'Variables.v',
        'Variables.w + a',
        'Objects.o.k',
        'Arrays.list.size()',
        'Arrays.list.get(0).k',
        'Noodl.Variables.v + Noodl.Objects.o.k',
        "Variables['v'] > 1"
      ]
    },
    // :590-604
    run: {
      type: 'signal',
      outcome: true,
      displayName: 'Run',
      group: 'Actions',
      description:
        'Evaluates the expression now. This is additional to the inputs that re-run it; untick an input under Run On Value Change to stop that one triggering a run'
    },
    // :611-621 — `value !== false`
    evaluateAtLoad: {
      type: 'boolean',
      default: true,
      coerce: 'not-false',
      editOnly: true,
      displayName: 'Evaluate At Load',
      group: 'Run On Value Change',
      description:
        'Whether the expression runs when the page loads even though an input it reads has not arrived yet. Those inputs read as undefined, so `m !== false` is true and `m === true` is false. An expression that throws or gives NaN over them waits for its inputs instead. Untick to wait for an input to arrive'
    }
  },

  outputs: {
    // :639-651
    result: { type: '*', from: (s) => (s.evaluated ? s.cached : null), displayName: 'Result', group: 'Result', description: 'What the expression evaluated to; null until it has been evaluated at least once' },
    // :652-664
    isTrue: { type: 'boolean', from: (s) => (s.evaluated ? !!s.cached : null), displayName: 'Is True', group: 'Result', description: 'Whether Result is truthy; null until the expression has been evaluated at least once' },
    // :665-677
    isFalse: { type: 'boolean', from: (s) => (s.evaluated ? !s.cached : null), displayName: 'Is False', group: 'Result', description: 'Whether Result is falsy; null until the expression has been evaluated at least once' },
    isTrueEv: { type: 'signal', displayName: 'On True', group: 'Events', description: 'Fires after an evaluation whose Result is truthy' },
    isFalseEv: { type: 'signal', displayName: 'On False', group: 'Events', description: 'Fires after an evaluation whose Result is falsy' },
    // :711-719 — the getter; sent by a failure, and by the evaluation that works after one (v2, row C144)
    error: { type: 'string', from: (s) => s.lastError, displayName: 'Error', group: 'Error', description: "The compile or evaluation error, in JavaScript's own words" },
    // :721-749 — the cached value, read before the first answer too
    asString: { type: 'string', from: (s) => (s.cached !== undefined && s.cached !== null ? String(s.cached) : ''), displayName: 'As String', group: 'Typed Results', description: 'Result rendered as text, and blank when it is null or undefined' },
    asNumber: { type: 'number', from: (s) => (typeof s.cached === 'number' ? s.cached : Number(s.cached) || 0), displayName: 'As Number', group: 'Typed Results', description: 'Result read as a number, falling back to 0 when it is not one' },
    asBoolean: { type: 'boolean', from: (s) => !!s.cached, displayName: 'As Boolean', group: 'Typed Results', description: 'Whether Result is truthy, for wiring straight to a boolean input' }
  }
}).on(
  {
    // :502-588 — the text: ports re-derived, the function forgotten, the load evaluation asked for
    expression: (s, v, _i, w) => {
      const text = v as string;
      const ports = expressionPorts(text);
      const scope: Record<string, unknown> = { ...s.scope };
      const unticked: Record<string, true> = { ...s.unticked };
      // :514-518 — a port the last text's names held and this one does not read: gone, with its checkbox's answer
      for (const name of s.names) {
        if (ports.includes(name)) continue;
        delete scope[name];
        delete unticked[name];
      }
      // :520-535 — a new port, unless one by that name is already there (a stray; the declared inputs' names are reserved, row C145)
      for (const name of ports) if (!(name in scope)) scope[name] = undefined;
      const referenced = ports;
      // :555-579 (v4) — the last text's subscription dropped, this one's made
      const deps = detectDependencies(text);
      for (const target of watched(s.deps)) w.unwatch(target);
      for (const target of watched(deps)) w.watch(target);
      const compiled = { body: PREAMBLE + 'return (' + text + ');', referenced, reserved: expressionNodeInputsRead(text), scope, names: Object.keys(scope), compiledWith: undefined, unticked, deps };
      // :611 `if (!this.isInputConnected('run')) this._scheduleLoadEvaluation()` — NDA-017 §2's one surviving guard: the ports and the
      // text are taken either way, and the load's evaluation asked for only while Run is not wired (P107-C155: `w.wired`)
      if (w.wired('run'))
        return {
          says: 'new text, with Run wired: its inputs become the names it reads, and nothing is evaluated until Run or a changed ticked input',
          set: compiled,
          send: []
        };
      // :234-244 `_scheduleLoadEvaluation`
      const pendingLoad = referenced.length > 0 && !s.arrived ? true : s.pendingLoad;
      return {
        says: 'new text, with Run not wired: its inputs become the names it reads, and it is evaluated at the end of the frame — On True or On False; before any input has arrived, only if Evaluate At Load is ticked',
        set: { ...compiled, pendingLoad, ...schedule },
        send: []
      };
    },
    // :599-603 — a token, and the frame's evaluation
    run: (s) => ({
      says: 'always: evaluated once at the end of the frame, however many Runs arrived — On True or On False, and Done for each Run; Error, and Failure for each Run, if it does not compile or throws',
      set: { tokens: s.tokens + 1, ...schedule },
      outcome: 'deferred',
      send: []
    }),
    // :618-620
    evaluateAtLoad: (_s, v) => ({ says: 'always: whether an evaluation before any input has arrived goes ahead', set: { evaluateAtLoad: v }, send: [] })
  },
  {
    // :258-320 — the one evaluation of the frame
    afterInputs: (s, _i, w) => {
      if (!s.scheduled) return { set: {}, send: [] };
      const n = s.tokens;
      const last = s.cached;
      const had = s.evaluated;
      // :269-277 — the load's evaluation over ports that never arrived
      if (s.pendingLoad && n === 0 && !s.arrived) {
        const answer = s.evaluateAtLoad ? overUnset(s, w) : { value: NOT_EVALUATED, compiledWith: s.compiledWith };
        if (answer.value === NOT_EVALUATED) return { set: { scheduled: false, pendingLoad: false, compiledWith: answer.compiledWith }, send: [] };
        const value = answer.value;
        return {
          set: { scheduled: false, pendingLoad: false, compiledWith: answer.compiledWith, cached: value, evaluated: true },
          send: !had || last !== value ? [...VALUES] : [],
          emit: [value ? 'isTrueEv' : 'isFalseEv']
        };
      }
      const r = calculate(s, w);
      const changed = !had || last !== r.value;
      const send: Array<(typeof VALUES)[number] | 'error'> = changed ? [...VALUES] : [];
      if (r.failure) {
        // :346-378 `_reportFailure` — Error written, the report once per message, every Run answered `failure`
        const repeat = s.lastReported === r.failure.message;
        const set: Partial<ExpressionState> = { scheduled: false, pendingLoad: false, compiledWith: r.compiledWith, cached: r.value, evaluated: true, tokens: 0, lastError: r.failure.message };
        if (!repeat) set.lastReported = r.failure.message;
        const verdict = r.value ? 'isTrueEv' : 'isFalseEv';
        const failure = r.failure;
        return {
          set,
          send: [...send, 'error'],
          emit: n === 0 && !repeat ? ['failure', verdict] : [verdict],
          outcomes: Array.from({ length: n }, () => ({ port: 'run' as const, outcome: 'failure' as const, error: failure.code }))
        };
      }
      // :411-420 — a working evaluation re-arms the report; an error it finds is cleared to blank text and sent, once (v2, row C144)
      return {
        set: { scheduled: false, pendingLoad: false, compiledWith: r.compiledWith, cached: r.value, evaluated: true, tokens: 0, lastError: s.lastError ? '' : s.lastError, lastReported: undefined },
        send: s.lastError ? [...send, 'error'] : send,
        emit: [r.value ? 'isTrueEv' : 'isFalseEv'],
        outcomes: Array.from({ length: n }, () => ({ port: 'run' as const, outcome: 'done' as const }))
      };
    },

    world: {
      // expression-evaluator.ts :250-285 — a change a subscription hears: an always-ticked arrival (:572-578 →
      // `_scheduleAutomaticEvaluation` :232-236, nothing while a port the text reads has never had a value). v5: an Array is heard
      // on the array (row C150)
      change: (s, _i, e: ChangeEvent) => {
        const d = s.deps;
        const heard =
          e.kind === 'model'
            ? (e.id === VARIABLES && d.variables.some((v) => e.name === v || !e.name)) || d.objects.includes(e.id as string)
            : d.arrays.includes(e.id as string);
        if (!heard || (s.referenced.length > 0 && !s.arrived)) return { send: [] };
        return { set: schedule, send: [] };
      }
    },

    derived: {
      // updatePorts :827-847 — what the editor draws: each port the text reads, in group Parameters (:831-840), and its
      // checkbox, labelled with the port's name in group Run On Value Change (run-on-value-change.ts `runOnChangeDynamicPorts`
      // :160-178). NSP-020 (s80, oracle (a)): the group and the label were missing.
      inputs: (params) => {
        const ports: Record<string, InputDecl> = {};
        if (typeof params.expression !== 'string') return ports;
        for (const name of expressionPorts(params.expression)) {
          ports[name] = { ...valuePort(), group: 'Parameters' };
          ports[RUN_ON_CHANGE + name] = { ...checkboxPort(), displayName: name, group: 'Run On Value Change' };
        }
        return ports;
      },
      on: (s, port, value) => {
        // nodedefinition.ts :519-527 — a checkbox, whether or not its port exists yet
        if (port.startsWith(RUN_ON_CHANGE)) {
          const governed = port.slice(RUN_ON_CHANGE.length);
          const unticked: Record<string, true> = { ...s.unticked };
          if (value === false) unticked[governed] = true;
          else delete unticked[governed];
          return { set: { unticked }, send: [] };
        }
        // :194-197 — a reserved name: a port that does nothing
        if (isReservedExpressionName(port)) return { set: {}, send: [] };
        // :215-228 — read before write; a change on a ticked port runs the node (a stray's first write is registered at :205-213)
        const previous = s.scope[port];
        const scope = { ...s.scope, [port]: value };
        const runs = valueDidChange(previous, value) && !s.unticked[port];
        return { set: runs ? { scope, arrived: true, ...schedule } : { scope, arrived: true }, send: [] };
      },
      // :186-214 — the runtime takes any name on first write
      discover: (port) => (port.startsWith(RUN_ON_CHANGE) ? checkboxPort() : valuePort()),
      candidates: ['a', 'b', 'z', 'String', 'runOnChange-z']
    }
  }
);

```


:::info Generated
This page is generated from `node-catalog-enriched.json`, the node's spec in `packages/nodegx-node-spec` and the export ledger. Do not edit it by hand — run `npm run docs:nodes` to regenerate, and fix the source instead.
:::
