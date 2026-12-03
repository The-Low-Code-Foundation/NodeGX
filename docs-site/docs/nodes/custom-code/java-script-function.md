---
title: "Function"
---
Function: runs multi-line JavaScript; `Inputs.x` mints the port `in-x`, `Outputs.y` the port `out-y` — wire the prefixed name.

The Function node executes the JavaScript in `functionScript`. The script's surface *is* its port list, but the connectable port **name** is prefixed and the script name is not: reading `Inputs.name` creates an input port called **`in-name`**, assigning `Outputs.name = value` creates a value output called **`out-name`**, and calling `Outputs.name()` creates and fires a signal output called **`out-name`** (conventionally `Outputs.Success()` / `Outputs.Failure()`). The property panel labels each of these with its unprefixed display name, so what you read on the node (`name`) is not what a connection must be written to (`in-name`) — wire to the prefixed name. A Function can also carry a written list of its ports, `scriptInputs` and `scriptOutputs`, with a type for each. Ports on the list come first. The code still adds a port for each name it uses. A wire to a name that is on neither is refused, because the editor leaves that wire out of the app it builds. The node's own static ports (`run`, `done`, `success`, `failure`, `completed`, `unchanged`, `error`) are never prefixed, which is exactly why the prefix exists: a script calling `Outputs.done()` gets `out-done`, distinct from the built-in `done`. The script runs whenever a ticked input changes, and additionally when the `run` signal fires — connecting `run` does not stop the inputs; untick an input under Run On Value Change to stop that one triggering a run. Connecting `run` takes away only the run the script makes of its own accord: once when the app loads, and again when its code or a file it uses changes. A `run` you triggered reports `done` once the script has finished (awaiting an async body first), `failure` if it threw or would not compile, and `unchanged` when there is no script written yet. Scripts may be async and use `await` — fire a signal output when done to sequence downstream work. To share code between Functions, put it in a script file in the project (`scripts/<name>.js`) and list the file under **Uses** on each Function that needs it. The file gives what it assigns to `exports` (`exports.canStep = function (tile) { … }`), and a Function calls it as `Scripts.<file name>.canStep(tile)`. Fix the file once and every Function that uses it runs the new code.

## When to use it

Anything beyond a one-liner: data transformation, calling browser APIs or fetch, orchestrating async steps. Prefer Expression for simple pure computations and dedicated nodes (Query Records, REST2) where they exist — graphs stay more inspectable than scripts.

## At a glance

| | |
|---|---|
| Category | CustomCode |
| Type name | `JavaScriptFunction` |
| Available in | browser, cloud |
| SSR compatibility | partial — Runs user code server-side; code touching window/document fails there (error logged, outputs unchanged). |
| Provided by | `noodl-runtime` |
| Behaviour spec | version 3 ([under the hood](#under-the-hood)) |

## Inputs

### Values

| Name | Type | Default | Description |
|---|---|---|---|
| `functionScript` | String | — | JavaScript run when Run fires, reading Inputs.name and writing Outputs.name |
| `scriptInputs` | Proplist | — | Names of the values the script reads from Inputs, each becoming an input port |
| `scriptOutputs` | Proplist | — | Names of the values the script writes to Outputs, each becoming an output port |
| `uses` | Stringlist | — | The project's script files this Function uses. Each one is ready in the code as Scripts.&lt;file name>, so engine/world.js is Scripts.world |

### Signals

| Name | Type | Default | Description |
|---|---|---|---|
| `run` | Signal | — | Runs the script now. This is additional to the inputs that re-run it; untick an input under Run On Value Change to stop that one triggering a run |

### What each input does

**Script** (`functionScript`)

- no code: nothing to run, and a later Run is answered Unchanged (a message on Error is cleared)
- new code, with Run wired: compiled, and nothing runs until Run or a changed ticked input — a message on Error is cleared
- new code, with Run not wired: compiled and run at the end of the frame — Success, or Error and Failure if it does not compile or throws

**Run** (`run`)

- always: one run at the end of the frame, however many Runs arrived — Success, and Done for each Run; Error, and Failure for each Run, if the code does not compile or throws; Unchanged for each Run when there is no code

## Outputs

### Signals

| Name | Type | Default | Description |
|---|---|---|---|
| `completed` | Signal | — | Fires after every invocation, whatever the outcome — wire this to carry on regardless. Failure still fires and still carries its reason, so this cannot hide an error |
| `done` | Signal | — | Fires once a Run you triggered has finished, waiting for an async script to resolve first |
| `success` | Signal | — | Fires once the script has finished, waiting for an async script to resolve first |
| `unchanged` | Signal | — | Fires when there is no script to run yet, which is what a freshly dropped Function looks like |

### Failure outputs

| Name | Type | Default | Description |
|---|---|---|---|
| `error` | String | — | What the script went wrong with, in JavaScript's own words |
| `failure` | Signal | — | Fires when the script threw while running, or could not be compiled at all |

## Dynamic ports

_This node's port list changes at runtime (runtime-discovered); the tables above may be incomplete for a given instance._

This is the Function node. Input and output ports are discovered from the user script in the "functionScript" parameter, and the connectable port NAME carries a prefix the script does not: reading "Inputs.xyz" creates the input port "in-xyz", assigning "Outputs.xyz" creates the output port "out-xyz", and calling "Outputs.xyz()" creates the signal output "out-xyz". The property panel and the port list show the unprefixed display name ("xyz"), so connect to "in-xyz"/"out-xyz" — a connection written to the bare script name silently targets a port that does not exist. The node's own static ports ("run", "done", "success", "failure", "completed", "unchanged", "error") are never prefixed, so "Outputs.done()" is the separate port "out-done". The Script node ("Javascript2") does NOT prefix; that convention belongs to this node alone.

## Ports at runtime

Data and signal ports come from two places: the written lists (`scriptInputs` / `scriptOutputs`, typed by the `intype-<name>` / `outtype-<name>` parameters) and the script source. A name on a list keeps the list's type. For the script source, the Function's reader (`@nodegx/project-contract/function-ports`) skips comments, so a name in a comment makes no port. It mines `Inputs.x` / `Outputs.y` references and registers a port whose `name` is `in-x` / `out-y` and whose `displayName` is the bare `x` / `y`. An authoring tool must write the script first and then wire to the **prefixed** names — `toProperty: "in-x"`, `fromProperty: "out-y"` — never to the bare name the script uses, which is a display label only. Signal outputs follow the same rule and are the calls (`Outputs.y()`), not the assignments. A connection written to the bare name is refused at the door (`unprefixed-function-port`). Drawn any other way, it fails on the canvas as "Target port doesn't exist". A prefixed name that is on neither list and nowhere in the script is refused too (`unknown-function-port`). The canvas paints that wire as missing. The editor leaves it out of the build. The node's own static ports — `run`, `done`, `success`, `failure`, `completed`, `unchanged`, `error` — are declared, not mined, and are wired unprefixed. The Script node (`Javascript2`) declares its ports and does not prefix them; the two conventions differ. Script files: each file in `uses` is compiled once per app run, however many Functions use it. The body is given a fifth argument, `Scripts`. Inside a file, `use('engine/words')` reaches another file. A file gives values out through CommonJS's `exports` or `module.exports`. `Noodl`, `window` and `document` are `undefined` inside a file, so it runs the same in the browser, in a server render and in an export. Work that touches the app stays in the Function. A file never mints a port. If a used file is missing or fails, the Function stops before any of its body runs. The error is raised once, naming the file and every Function that uses it. In a cloud function a Function with Uses is refused: "Script files don't run in cloud functions yet". Editing a file re-runs the Functions that use it in the open preview.

## Patterns

- Async action: `run` from a click → `await fetch(...)` → set value outputs → `Outputs.Success()`; wire Success onward for sequencing.
- Transform between nodes: array in, reshaped array out, feeding a Repeater.
- Shared helper: `exports.canStep = …` in `scripts/engine/rules.js`, `engine/rules.js` under Uses on each Function that needs it, and `Scripts.rules.canStep(tile)` in each body.
- Records from a script, in a cloud function: `await Noodl.Records.query('Note', { owner: id }, { plain: true })` (rows as stored, ids as strings), `await Noodl.Records.create('Note', { title, owner }, { acl })`, `await Noodl.Records.save(id, { title }, { className: 'Note', acl })`, `await Noodl.Records.delete(id, { className: 'Note' })` and `Noodl.Records.increment`. A cloud function runs as the system: it reads every record, may name `owner`, and creates where the collection's create rule is "nobody". `acl` is the record's whole ACL: `{ "<userId>": { read: true, write: true }, "role:<name>": { … }, "*": { … } }` (example `cloud-members-can-edit-my-records`).

## Watch out for

- Wiring to the bare script name — `toProperty: "amount"` for a script reading `Inputs.amount`. The port is `in-amount`; the bare name is only its display label. The door refuses it, and drawn by hand it fails on the canvas.
- Rebuilding what a dedicated node already does (querying cloud data, navigation) — you lose live updates and editor insight.
- Connecting `run` to stop the inputs re-running the script. They still re-run it; untick each one under Run On Value Change. Connecting `run` only stops the run at load and on a code change.
- Pasting the same helper into several Functions. The copies drift apart; put the helper in a script file and list it under Uses.
- Reading `Noodl`, `window` or `document` inside a script file. They're `undefined` there, so do that work in the Function and pass the values in.
- Setting an output to the value it already holds and expecting it to arrive again. An output is sent only when its value changes, so `Outputs.error = "Type an item first"` on a second empty Add sends nothing — and if something cleared the message in between (a Set Variable on typing), it never comes back. When a reaction must happen every run, send a signal beside the value (`Outputs.refused()`) and drive it from that.

## Examples

**Function node: custom JavaScript with discovered ports**

The Function node (JavaScriptFunction) runs the JavaScript in `functionScript`. Its data ports do not exist until the script mentions them, and they are named with a prefix the script does not use: reading `Inputs.amount` creates the port `in-amount`, assigning `Outputs.formatted = …` creates the port `out-formatted`, and calling `Outputs.done()` creates the signal output `out-done` — this is why the catalog marks them runtime-determined. Note the connections below: they use `in-amount` and `out-formatted`, not the bare names in the script, which are display labels only. The node's own `run` signal is a declared port and stays unprefixed. The script runs when `run` is triggered, and also whenever a connected input changes unless that input's Run On Value Change box is unticked: here `runOnChange-in-amount` is false, so typing does not run it and only the press does (an unset box reads ticked). Here a button converts a text amount to a formatted price.

**Turn rows into a file the browser downloads**

Two `JavaScriptFunction` nodes in series and no backend anywhere: the first folds an array of objects into CSV text, the second wraps that text in a `Blob` and hands `URL.createObjectURL` the result, and `External Link` opens it. That URL is the whole trick — it is a real, fetchable address that exists only inside this tab, so the download never leaves the browser and nothing has to be uploaded first. ⚠️ Compare it with `net.noodl.ToCSV` before reusing the conversion half: the built-in node handles quoting and embedded delimiters, which hand-rolled CSV usually does not. The half worth copying is the object-URL download.

**Set the meta tags a link preview reads**

Seventeen nodes that exist because the runtime writes no `<meta>` tags for you: a `JavaScriptFunction` reaches `document.head` and sets title, description, canonical URL, robots, the Open Graph set and the Twitter card, each fed from its own `String` or `States` node so a page can override one without restating the rest. The `Expression` defaulting the URL to `location.href` is what stops a forgotten `og:url` pointing at the wrong page. ⚠️ Nothing here needs a node that does not exist — but nothing here is done for you either, so budget the seventeen nodes.

**Invite people who can change my records too: a role per owner, joined only through an invitation its owner made**

A second person, or several, who can change everything you can: people who may all read AND change the same records (a partner, a co-organiser, a colleague, anyone you invite to edit with you). The group belongs to one person, its owner, and its role is named from that person's id ("members-of-&lt;id>"). The owner's page creates an Invite holding only the invited address; the backend writes who made it into `owner`. Join Group, a cloud function the invited person's page calls, finds the invitations naming the caller's own address (from their session, not the request) and puts them in the role of the invitation's OWNER, never a group id the invitation carries: anyone signed in can create an Invite naming any group, and only `owner` is the server's word, so an invitation can only ever let someone into its creator's own group. Every record of the group is created by Add To Group, which runs as the system: it refuses a caller who is neither the owner nor in the role (the User node's `roles`, read from the caller's session), writes the GROUP owner into `owner` (a page could never name it), and stores access rules for the owner and the role ({"&lt;ownerId>": read+write, "role:members-of-&lt;ownerId>": read+write}). So members change a record straight from the page with Update Record (the role's write rule lets them), and the group's list is a Query Records filtered on `owner` = the group, which a record somebody else made and opened to the role can never match. Remove Member takes back the caller's own invitation and takes the member out of the caller's own group, whatever the invitation says. `createRole` is on in Join Group because the role name is built in code, one per owner, never typed. Declare Invite (withEmail, memberId) and Note (title) in provision_backend, both creator-owned (the default), and set Note's create rule to "nobody" (set_collection_permissions): a cloud function runs as the system and still creates, and a Note posted straight to the collection from a page is refused, so a check in Add To Group is not one a caller can walk around.

## Related nodes

[Expression](./expression.md), [Script](./javascript2.md), [REST](../data/rest2.md), [Run Tasks](../data/run-tasks.md)

## Code export

Exports to React. A project that uses it exports this node as React code.

[How export works](../../how-export-works.md) shows what an export writes, with a worked example.

## Under the hood

This node's behaviour is written down as an executable spec in `@nodegx/node-spec`, version 3. The spec is the reference the conformance tests grade the runtime against. Every rule in it cites the line of the runtime it was read from. The full spec is at the bottom of this page.

### What it depends on outside the node

Nothing. Its outputs depend only on its inputs and its own state.

### Starting state

```json
{
  "compiled": false,
  "inputs": {},
  "outputs": {},
  "self": {},
  "unticked": {},
  "scheduled": false,
  "tokens": 0,
  "signals": []
}
```

### How actions report back

Each time Run is triggered, the node reports exactly one of **Done**, **Unchanged** or **Failure**.

### Version history

- **Version 3**: Code that fires a signal as `Outputs.done.send()` now makes `done` a signal port, and the call fires it (before, `done` was a value port, the call threw "Cannot read properties of undefined (reading 'send')", and the run reported Error and Failure every time). Existing projects are not migrated: each before was a throw at every run: no value ever reached a `done` read as a value, so a wire from it carried nothing, and the same wire now carries the signal the code meant.

## The full spec {#spec-source}

The spec's source, as the docs were generated. Helpers it imports live beside it in `packages/nodegx-node-spec/src`.

```ts title="packages/nodegx-node-spec/src/nodes/function.ts"
/**
 * Function (`JavaScriptFunction`) — read from `packages/noodl-runtime/src/nodes/std-library/simplejavascript.ts` on 2026-10-09
 * (NSP-017, s65), with `javascriptnodeparser.js` (`getCodePrefix`, `createNoodlAPI`), node.ts `shouldRunOnValueChanged` /
 * `registerRunOnValueChangeInput` and nodedefinition.ts's `registerInputIfNeeded` wrapper beside it.
 *
 * R3 (a): the runtime wins by default. Every rule below cites the line it was read from.
 *
 * A CONTRACT, NOT A BEHAVIOUR (NSP-017 AC3). The person writes the code, so what the node does is whatever their JavaScript does.
 * This spec runs the same text the same way — the same parameters (`Inputs`, `Outputs`, `Noodl`, `Component`, `Scripts`), the same
 * prefix, the same receiver — and writes down everything AROUND it: which names become ports, when the code runs, what reaches it,
 * how what it writes comes out, what a signal call does, what a compile failure and a throw do, and what Run owes. It is graded with
 * the FIXTURES below — one script per rule — and the ledger counts it as a contract (`spec-ledger.js`), never as a behaviour spec.
 *
 * THE RULES:
 *   - PORTS (:946-962, `function-ports.ts`): `Inputs.x` makes the input `in-x` (and its `runOnChange-in-x` checkbox, ticked unless a
 *     `false` is written — run-on-value-change.ts); `Outputs.y = …` makes the output `out-y`; `Outputs.z()` makes the SIGNAL output
 *     `out-z`. The written lists add `in-<label>` with its `intype-<label>`, and `out-<label>` with its `outtype-<label>` (:1013-1073).
 *     The reader is the project's one (`@nodegx/project-contract/function-ports`), carried here as a byte-identical copy
 *     (`./function-ports.ts`, held by tests/function-ports-parity.test.ts).
 *   - ANY `in-<x>` is accepted on first write (`registerInputIfNeeded` :847-868) — its value is `Inputs.x` from then on — and any
 *     `runOnChange-<port>` as the checkbox for that port (nodedefinition.ts). `intype-` / `outtype-` are accepted and do nothing at
 *     run time (:870-892 — the type setter misses the hyphen, so it has never applied a type).
 *   - WHEN IT RUNS — once per frame at most (:493-511 `runScheduled`), at the frame's end: the Script being set to text (:386 — only
 *     while `Run` is NOT wired: a scenario wires it under `wired`, P107-C155, and the code then waits for Run or an input); Run, always (:425-430); a value that CHANGED (`valueDidChange`, so `undefined` and every object
 *     count as changed) on a ticked `in-` port (:784-799). A Script set to nothing forgets the code and asks for no run (:369-375).
 *   - WHAT THE CODE SEES (:597-640): `Inputs` is the node's own object of input values — the SAME object every run, so a write the
 *     code makes to it is what the next arrival is compared with; `this` is one object kept across runs (:310); `Noodl` is the page's
 *     `window.Noodl` or a fresh `{}` with `Inputs` and `Outputs` on it (javascriptnodeparser.js :497-501); `Component` and `Scripts`
 *     (not in v1 — no fixture reads them).
 *   - WHAT COMES OUT (:275-308): `Outputs.y = v` sends `out-y` only when `v !==` the value it last wrote — the same value written again
 *     is HELD (sent after all if the same run fires a signal, GAM-011 :237-244 — invisible to a lone node, whose trace never repeats an
 *     unchanged value; graded through the graph). A CHANGED value is held too and sent once, with the latest write, before the next
 *     signal the code fires or when the synchronous part returns (P18-S119-FIRSTWRITE, ruled "The last value"; graded through the
 *     graph by noodl-runtime `test/p18-s119-firstwrite.test.ts` — a lone node's trace, which this model plays, already showed one send). A signal output is a function on `Outputs` (`Outputs.z()` or `Outputs.z.send()`),
 *     prepared before the code runs for every signal port the node has (:600-618); calling it fires at once.
 *   - WHEN IT FINISHES (:633-652): the code is an `async` function, awaited — Success fires when it has finished, then Done answers
 *     each Run that asked. Both co-fire on a Run; a run nobody asked for (the Script, an input) fires Success alone.
 *   - A THROW (:653-721), synchronous or after an `await`: Error is the throw's message in JavaScript's own words (`String(e)` for a
 *     throw that is not an Error), and every waiting Run is answered `failure` (`function/script-threw`) — or, with none waiting,
 *     Failure pulses. Success does not fire.
 *   - A SCRIPT THAT WILL NOT COMPILE (:534-561, :818-842): Error is the engine's message, every waiting Run is answered `failure`
 *     (`function/script-not-compiled`), or Failure pulses. A Run with NO script answers Unchanged (:563-567).
 *   - ERROR IS CLEARED ON THE WIRE (v2, row C146 — the D25 / C47 / C144 family, ruled "Clear it to blank text"): a run that works
 *     after a failure, or a new Script (:771-775, clearRunDiagnostics), writes Error as blank text and sends it, once; with Error
 *     already blank nothing is sent. v1 left a working run's Error as it was, and a new Script emptied it to `undefined`, which is
 *     never sent — so a wire on Error kept the old message.
 *   - A THROW OF NOTHING (row C147, fixed in P109 ISL-051): `throw null` / `throw undefined` is a throw like any other — Error "null"
 *     or "undefined". The runtime's logger read the value's prototype inside the catch and threw, so the node reported nothing.
 *
 * THE SPEC'S AWAIT. A fixture awaits only a value that has already settled (`await null`), which resumes inside the settle's own
 * yield (the runtime target's settle: frame, yield, drain) — what comes before and after it lands in the same settle. So the spec
 * runs the body with its `await`s removed, synchronously: the same effects in the same order. A fixture must not await a timer.
 *
 * THE PLAY'S PORTS (NSP-020 §6.6, s83). At play a node has its params and its wires, never the project. The ports the project saved
 * for the instance are what the editor drew for the PLACING's params — `derived.outputs(params)` — and the headless runtime reads
 * them, never re-drawn, off `model.outputPorts`: the signal ports the code may call are the placing's (:600-618), so a Script set
 * mid-play that calls a signal the placing's Script never named throws, as it does in a loaded project. A signal is SENT only when
 * a wire asks for it (`hasOutput`, :609 — `onWire`); a value output is brought into being by a wire or by the code's own write
 * (`registerOutputIfNeeded`, :298 — `discoverOutput`). What a play wires is the scenario's `wiredOutputs`, and a generated
 * sequence draws them from `outputCandidates`. FUNCTION_FIXTURES are the Scripts a play may set (`examples`), never the ports.
 *
 * Not in v1: Uses (the project's script files — a graph seam, ISL-005), Component (the component's state objects), Noodl's globals
 * (`Noodl.Variables` …), a write to an output no fixture names (`Outputs[key]`), and the editor's warnings (not on the wire).
 */

import { defineNode, type InputDecl, type OutputDecl, type ValueType } from '../spec';
import { valueDidChange } from './condition';
import { functionScriptPortNames } from './function-ports';

/** javascriptnodeparser.js :492-495 — in front of every body. */
const CODE_PREFIX = "const Script = (typeof Node !== 'undefined')?Node:undefined;\n";
/** :822-829 — the parameters, in order. */
const PARAMETERS = ['Inputs', 'Outputs', 'Noodl', 'Component', 'Scripts'] as const;

const RUN_ON_CHANGE = 'runOnChange-';

/**
 * THE FIXTURES (NSP-017 §3, AC2) — one script per rule of the contract, each the Script a play may set. A planted break of the rule
 * it names turns its scenario red (tests/batch-escape.test.ts, "each contract rule has a fixture").
 */
export const FUNCTION_FIXTURES = {
  /** inputs arrive by name and re-run the code when they change */
  sum: 'Outputs.sum = Inputs.a + Inputs.b',
  /** `this` is kept across runs — and counts them: one per frame, one per changed input, none for the same value */
  count: 'this.n = (this.n || 0) + 1;\nOutputs.count = this.n',
  /** a signal output is a function the code calls; it fires at once, before Success */
  signal: 'Outputs.count = Inputs.a;\nOutputs.ping()',
  /** a synchronous throw: Error, Failure (or a Run's failure), no Success */
  throws: 'throw new Error("boom " + Inputs.a)',
  /** a throw after an await, and a write before it: the write lands, then the failure — the same settle */
  late: 'await null;\nOutputs.late = Inputs.a;\nif (Inputs.b) throw new Error("late")',
  /** a throw that is not an Error: Error is its text (`throw null` too — row C147, fixed in P109 ISL-051) */
  bare: 'throw "bare " + Inputs.a',
  /** a script that will not compile */
  broken: 'Outputs.sum = (',
  /** an empty script compiles and runs: Success, and nothing else */
  empty: '',
  /** a fresh object every run: on the wire only when its content moves (the lone node's trace); every run downstream (the graph) */
  fresh: 'Outputs.o = { a: Inputs.a }',
  /** the code writes to Inputs: the next arrival is compared with what the code wrote */
  rewrite: 'Inputs.a = "seen";\nthis.n = (this.n || 0) + 1;\nOutputs.count = this.n'
} as const;

const FIXTURE_TEXTS: readonly string[] = Object.values(FUNCTION_FIXTURES);

/** :978-1009 `inputTypeEnums`, and Signal for an output (:1013-1018). */
const INPUT_TYPES = ['string', 'boolean', 'number', 'object', 'date', 'array', 'color'] as const;
// P109-S20-LISTDEFAULTTYPE: an output's select starts on Any (`*`), what its port is until a type is picked
const OUTPUT_TYPES = ['*', ...INPUT_TYPES, 'signal'] as const;

type Row = { label?: unknown };
const labelsOf = (list: unknown): string[] =>
  Array.isArray(list) ? list.map((r: Row) => r && r.label).filter((l): l is string => typeof l === 'string' && l.length > 0) : [];

export type FunctionState = {
  /** :361-387 — the text set last, or `undefined` (no script). */
  script: string | undefined;
  /** :88 `func` — whether the text compiled. */
  compiled: boolean;
  /** :98 `parseError` — the engine's message for a text that did not compile. */
  parseError: string | undefined;
  /** :64 `inputValues` — `Inputs`, by script name (no `in-`), as the code last left it. */
  inputs: Readonly<Record<string, unknown>>;
  /** :65 `outputValues` — what each value output last wrote, by script name. */
  outputs: Readonly<Record<string, unknown>>;
  /** :87 `_this` — the code's receiver, kept across runs. */
  self: Readonly<Record<string, unknown>>;
  /** node.ts `_runOnValueChange` — a checkbox's answer by the port it governs (`in-a`); absent is ticked. */
  unticked: Readonly<Record<string, true>>;
  /** :90 `lastError` — what the Error getter reads. */
  lastError: string | undefined;
  /** :109 `runScheduled` */
  scheduled: boolean;
  /** :106 `pendingRunOutcomes` — Runs waiting for the frame's run. */
  tokens: number;
  /** :600-618 — the signal ports the node has (`model.outputPorts`), the placing's for the whole play: THE PLAY'S PORTS. */
  signals: readonly string[];
};

/** :818-842 `parseScript` — compiled by the same constructor, so a failure carries the engine's own words. */
function parse(text: string): string | undefined {
  try {
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (...args: string[]) => unknown;
    new AsyncFunction(...PARAMETERS, CODE_PREFIX + text);
    return undefined;
  } catch (e) {
    return e && (e as Error).message ? String((e as Error).message) : String(e);
  }
}

/** THE SPEC'S AWAIT (header): the body with its `await`s removed, compiled as a plain function over the same parameters. */
function bodyOf(text: string): (...args: unknown[]) => unknown {
  return new Function(...PARAMETERS, CODE_PREFIX + text.replace(/\bawait\b/g, '')) as (...args: unknown[]) => unknown;
}

/** A value port the code reads (:855-868) — no conversion. */
const valuePort = (): InputDecl => ({ type: '*', coerce: 'none' });
/** :1062-1068, :961-968 — a value port as the editor draws it: a written row typed by its picker (`string` unset), a name in the code `*`. */
const drawnValuePort = (label: string, type: ValueType): InputDecl => ({ type, coerce: 'none', displayName: label, group: 'Inputs' });
/** run-on-value-change.ts — `default: true`, and only an explicit `false` unticks. */
const checkboxPort = (): InputDecl => ({ type: 'boolean', default: true, coerce: 'not-false', editOnly: true });
/** run-on-value-change.ts `runOnChangeDynamicPorts` — drawn under the port's label, in its own group. */
const drawnCheckboxPort = (label: string): InputDecl => ({ ...checkboxPort(), displayName: label, group: 'Run On Value Change' });
/** :1049-1062, :1019-1031 — a written row's type picker; nothing reads it at run time (:870-892). */
const typePort = (): InputDecl => ({ type: 'string', default: 'string', coerce: 'none', editOnly: true });
/** The picker as the editor draws it: an enum named Type, Signal among an output's choices. */
/** simplejavascript.ts — the words the Type dropdowns show */
const TYPE_LABELS: Readonly<Record<string, string>> = { '*': 'Any', string: 'String', boolean: 'Boolean', number: 'Number', object: 'Object', date: 'Date', array: 'Array', color: 'Color', signal: 'Signal' };
const drawnTypePort = (enums: readonly string[], drawnDefault = 'string'): InputDecl => ({ type: 'enum', enums, labels: TYPE_LABELS, default: drawnDefault, coerce: 'none', editOnly: true, displayName: 'Type' });
/** :903-920 — a value output the code's write (or a wire) brings into being; it reads what the code last wrote. */
const valueOutput = (name: string): OutputDecl<FunctionState> => ({ type: '*', from: (s: Readonly<FunctionState>) => s.outputs[name] });

/** The signal and value outputs `params` give the node — the written list's rows, then the script's names (:1013-1042, :953-962). */
function outputNames(params: Readonly<Record<string, unknown>>, script: unknown): { signals: string[]; values: string[] } {
  const signals: string[] = [];
  const values: string[] = [];
  for (const label of labelsOf(params.scriptOutputs)) {
    if (params['outtype-' + label] === 'signal') signals.push(label);
    else values.push(label);
  }
  const named = functionScriptPortNames(script);
  for (const n of named.signals) if (!signals.includes(n) && !values.includes(n)) signals.push(n);
  for (const n of named.outputs) if (!signals.includes(n) && !values.includes(n)) values.push(n);
  return { signals, values };
}


type RunResult = {
  inputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
  self: Record<string, unknown>;
  /** derived value outputs sent, as `out-<name>` */
  sent: string[];
  /** derived signals fired, in order, as `out-<name>` */
  fired: string[];
  /** the throw's message, when the code threw */
  threw?: string;
};

/** :597-652 — one run of compiled code: what it wrote, what it fired, and whether it threw. */
function runCode(s: Readonly<FunctionState>, signals: readonly string[]): RunResult {
  const inputs: Record<string, unknown> = { ...s.inputs };
  const outputs: Record<string, unknown> = { ...s.outputs };
  const self: Record<string, unknown> = { ...s.self };
  const sent: string[] = [];
  const fired: string[] = [];
  // :600-618 — every signal port the node has is a function the code may call (or `.send`)
  for (const name of signals) {
    const fire = () => {
      fired.push('out-' + name);
    };
    (fire as typeof fire & { send: () => void }).send = fire;
    outputs[name] = fire;
  }
  // :275-308 — a write sends only when the value is not the one last written
  const proxy = new Proxy(outputs, {
    set: (obj, prop: string, value) => {
      if (value !== obj[prop]) {
        obj[prop] = value;
        if (!sent.includes('out-' + prop)) sent.push('out-' + prop);
      }
      return true;
    }
  });
  // :623-625 — no page Noodl here: a fresh `{}`, with the two objects on it
  const noodl = { Inputs: inputs, Outputs: proxy };
  try {
    bodyOf(s.script as string).apply(self, [inputs, proxy, noodl, {}, {}]);
  } catch (e) {
    // :656
    const threw = e && (e as Error).message ? String((e as Error).message) : String(e);
    return { inputs, outputs, self, sent, fired, threw };
  }
  return { inputs, outputs, self, sent, fired };
}

/** :493-511 — schedule the frame's run (one per frame, however many asked). */
const schedule = { scheduled: true } as const;

export const JavaScriptFunction = defineNode({
  type: 'JavaScriptFunction',
  // v2 (P109 ISL-051, s33): Error cleared to blank text and sent by a run that works and by a new Script (row C146)
  // v3 (P107-S83-SENDFORM): `Outputs.x.send()` names a signal port, as `Outputs.x()` does
  version: 3,
  changes: [
    {
      version: 3,
      says:
        'Code that fires a signal as `Outputs.done.send()` now makes `done` a signal port, and the call fires it (before, `done` was a value port, the call threw "Cannot read properties of undefined (reading \'send\')", and the run reported Error and Failure every time)',
      row: 'P107-S83-SENDFORM',
      migration: {
        none: 'Each before was a throw at every run: no value ever reached a `done` read as a value, so a wire from it carried nothing, and the same wire now carries the signal the code meant'
      }
    }
  ],
  source: 'packages/noodl-runtime/src/nodes/std-library/simplejavascript.ts',
  contract:
    'ports from the code and the written lists; when the code runs (the Script — only while Run is not wired, P107-C155 —, Run, a changed ticked input; once a frame); Inputs, this and Noodl as the code sees them; publish on change; signal outputs; Success and Done after an await; a throw, sync or async; a compile failure; no script — FUNCTION_FIXTURES, one per rule',

  state: {
    script: undefined,
    compiled: false,
    parseError: undefined,
    inputs: {},
    outputs: {},
    self: {},
    unticked: {},
    lastError: undefined,
    scheduled: false,
    tokens: 0,
    signals: []
  } as FunctionState,
  // THE PLAY'S PORTS (header) — the signal ports the model carries: the placing's, wired or not (:600-618)
  init: (_w, params) => ({ signals: outputNames(params, params.functionScript).signals }),
  // :312-322
  inspect: (s) => JSON.stringify({ inputs: s.inputs, outputs: s.outputs }),
  // :468-471 (outcomeOutputs: done, unchanged) and :449-454 (Failure, pulsed on its own too)
  outcomes: ['done', 'unchanged', 'failure'],

  inputs: {
    // :324-334 — panel only; each row is an input port (derived, below)
    scriptInputs: {
      type: 'proplist',
      coerce: 'none',
      editOnly: true,
      group: 'Script Inputs',
      description: 'Names of the values the script reads from Inputs, each becoming an input port'
    },
    // :335-345
    scriptOutputs: {
      type: 'proplist',
      coerce: 'none',
      editOnly: true,
      group: 'Script Outputs',
      description: 'Names of the values the script writes to Outputs, each becoming an output port'
    },
    // :346-388
    functionScript: {
      type: 'string',
      coerce: 'none',
      editOnly: true,
      displayName: 'Script',
      group: 'General',
      description: 'JavaScript run when Run fires, reading Inputs.name and writing Outputs.name',
      examples: [...FIXTURE_TEXTS]
    },
    // :389-416
    uses: {
      type: 'stringlist',
      coerce: 'none',
      editOnly: true,
      displayName: 'Uses',
      group: 'General',
      description:
        "The project's script files this Function uses. Each one is ready in the code as Scripts.<file name>, so engine/world.js is Scripts.world",
      undriven: "v2: the project's script files are a graph seam (ISL-005) — a lone node has no files, so every run with Uses set fails as missing"
    },
    // :417-431
    run: {
      type: 'signal',
      outcome: true,
      displayName: 'Run',
      group: 'Actions',
      description:
        'Runs the script now. This is additional to the inputs that re-run it; untick an input under Run On Value Change to stop that one triggering a run'
    }
  },

  outputs: {
    // :443-448
    success: { type: 'signal', displayName: 'Success', group: 'Events', description: 'Fires once the script has finished, waiting for an async script to resolve first' },
    // :472-482
    error: { type: 'string', from: (s) => s.lastError, displayName: 'Error', group: 'Error', description: "What the script went wrong with, in JavaScript's own words" }
  }
}).on(
  {
    // :361-388 — the text: the diagnostics cleared, the code compiled (or its failure kept), a run asked for
    functionScript: (s, v, _i, w) => {
      // :771-775 clearRunDiagnostics — a message cleared to blank text and sent (v2, row C146); blank already: nothing
      const cleared: Partial<FunctionState> = s.lastError ? { lastError: '' } : {};
      if (v === undefined)
        return {
          says: 'no code: nothing to run, and a later Run is answered Unchanged (a message on Error is cleared)',
          set: { ...cleared, script: undefined, compiled: false, parseError: undefined },
          send: s.lastError ? ['error'] : []
        };
      const text = v as string;
      const parseError = parse(text);
      // :386 `if (!this.isInputConnected('run')) this.scheduleRun()` — NDA-017 §2's one surviving guard: the code is compiled either
      // way, and asked to run only while Run is not wired (P107-C155: `w.wired`, the port a scenario names under `wired`)
      if (w.wired('run'))
        return {
          says: 'new code, with Run wired: compiled, and nothing runs until Run or a changed ticked input — a message on Error is cleared',
          set: { ...cleared, script: text, compiled: parseError === undefined, parseError },
          send: s.lastError ? ['error'] : []
        };
      return {
        says: 'new code, with Run not wired: compiled and run at the end of the frame — Success, or Error and Failure if it does not compile or throws',
        set: {
          ...cleared,
          script: text,
          compiled: parseError === undefined,
          parseError,
          ...schedule
        },
        send: s.lastError ? ['error'] : []
      };
    },
    // :425-430, :493-498 — a token, and the frame's run
    run: (s) => ({
      says: 'always: one run at the end of the frame, however many Runs arrived — Success, and Done for each Run; Error, and Failure for each Run, if the code does not compile or throws; Unchanged for each Run when there is no code',
      set: { tokens: s.tokens + 1, ...schedule },
      outcome: 'deferred',
      send: []
    })
  },
  {
    // :504-722 — the one run of the frame
    afterInputs: (s, _i, w) => {
      if (!s.scheduled) return { set: {}, send: [] };
      const n = s.tokens;
      const done = { scheduled: false, tokens: 0 } as const;
      if (!s.compiled) {
        // :534-561 — a text that did not compile: Error, each Run answered `failure`, or Failure (the editor's report, once per
        // message — `lastReportedError` :100, :542-547, :833 — is not on the wire, so the spec keeps no state for it)
        if (s.parseError !== undefined) {
          return {
            set: { ...done, lastError: s.parseError },
            send: ['error'],
            emit: n === 0 ? ['failure'] : [],
            outcomes: Array.from({ length: n }, () => ({ port: 'run' as const, outcome: 'failure' as const, error: 'function/script-not-compiled' }))
          };
        }
        // :563-567 — no script: Unchanged for each Run, nothing otherwise
        return { set: done, send: [], outcomes: Array.from({ length: n }, () => ({ port: 'run' as const, outcome: 'unchanged' as const })) };
      }
      // :609 — a signal the code calls is SENT only when a wire asks for it; the call itself always happens
      const r = runCode(s, s.signals);
      const set: Partial<FunctionState> = { ...done, inputs: r.inputs, outputs: r.outputs, self: r.self };
      if (r.threw !== undefined) {
        // :653-721 — Error in JavaScript's words; each Run answered `failure`, or Failure
        return {
          set: { ...set, lastError: r.threw },
          send: ['error'],
          sendDerived: r.sent,
          emitDerived: r.fired.filter((name) => w.hasOutput(name)),
          emit: n === 0 ? ['failure'] : [],
          outcomes: Array.from({ length: n }, () => ({ port: 'run' as const, outcome: 'failure' as const, error: 'function/script-threw' }))
        };
      }
      // :645-652 — a message on Error cleared to blank text and sent (v2, row C146), then Success, then Done for each Run
      return {
        set: s.lastError ? { ...set, lastError: '' } : set,
        send: s.lastError ? ['error'] : [],
        sendDerived: r.sent,
        emitDerived: r.fired.filter((name) => w.hasOutput(name)),
        emit: ['success'],
        outcomes: Array.from({ length: n }, () => ({ port: 'run' as const, outcome: 'done' as const }))
      };
    },

    derived: {
      // :1013-1073, :946-962 — what the editor draws: the written rows with their type pickers, then each name the code reads
      inputs: (params) => {
        const ports: Record<string, InputDecl> = {};
        for (const label of labelsOf(params.scriptOutputs)) ports['outtype-' + label] = drawnTypePort(OUTPUT_TYPES, '*');
        for (const label of labelsOf(params.scriptInputs)) {
          ports['intype-' + label] = drawnTypePort(INPUT_TYPES);
          ports['in-' + label] = drawnValuePort(label, ((params['intype-' + label] as string) || 'string') as ValueType);
        }
        for (const name of functionScriptPortNames(params.functionScript).inputs) if (!ports['in-' + name]) ports['in-' + name] = drawnValuePort(name, '*');
        // :1091-1109 — a checkbox for every value input, however it was named
        for (const name of Object.keys(ports)) if (name.startsWith('in-')) ports[RUN_ON_CHANGE + name] = drawnCheckboxPort(name.slice('in-'.length));
        return ports;
      },
      // THE PLAY'S PORTS (header) — what the editor draws for the placing's params (:1033-1041, :961-968); at play each exists only
      // when wired (`onWire`), or, for a value, once the code writes it (`discoverOutput`)
      outputs: (params) => {
        const typed = new Set(labelsOf(params.scriptOutputs));
        const { signals, values } = outputNames(params, params.functionScript);
        const out: Record<string, OutputDecl<FunctionState>> = {};
        for (const name of values) {
          const type = (typed.has(name) && (params['outtype-' + name] as OutputDecl<FunctionState>['type'])) || '*';
          out['out-' + name] = { ...valueOutput(name), type, displayName: name, group: 'Outputs', onWire: true } as OutputDecl<FunctionState>;
        }
        for (const name of signals) out['out-' + name] = { type: 'signal', displayName: name, group: 'Outputs', onWire: true };
        return out;
      },
      // :298, :903-920 — any `out-<name>`, as a value: a wire to it, or the code writing it
      discoverOutput: (port) => (port.startsWith('out-') ? valueOutput(port.slice('out-'.length)) : undefined),
      // the fixtures' outputs a generated sequence may wire: the signal (wired and unwired, :609), and two values
      outputCandidates: ['out-ping', 'out-sum', 'out-count'],
      on: (s, port, value) => {
        // nodedefinition.ts — a checkbox, whether or not its port exists yet
        if (port.startsWith(RUN_ON_CHANGE)) {
          const governed = port.slice(RUN_ON_CHANGE.length);
          const unticked: Record<string, true> = { ...s.unticked };
          if (value === false) unticked[governed] = true;
          else delete unticked[governed];
          return { set: { unticked }, send: [] };
        }
        // :870-892 — a type picker: nothing at run time
        if (!port.startsWith('in-')) return { set: {}, send: [] };
        // :784-799 — read before write; a change on a ticked port runs the code
        const name = port.slice('in-'.length);
        const previous = s.inputs[name];
        const inputs = { ...s.inputs, [name]: value };
        const runs = valueDidChange(previous, value) && !s.unticked[port];
        return { set: runs ? { inputs, ...schedule } : { inputs }, send: [] };
      },
      // :847-892 — the runtime takes any `in-`, `intype-` or `outtype-` name on first write, and any checkbox
      discover: (port) =>
        port.startsWith(RUN_ON_CHANGE) ? checkboxPort() : port.startsWith('in-') ? valuePort() : port.startsWith('intype-') || port.startsWith('outtype-') ? typePort() : undefined,
      candidates: ['in-a', 'in-b', 'runOnChange-in-a', 'runOnChange-in-b', 'in-z']
    }
  }
);
```


:::info Generated
This page is generated from `node-catalog-enriched.json`, the node's spec in `packages/nodegx-node-spec` and the export ledger. Do not edit it by hand — run `npm run docs:nodes` to regenerate, and fix the source instead.
:::
