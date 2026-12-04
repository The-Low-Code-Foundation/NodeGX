/**
 * P123-STU-FNRUNVALUES — what went into and came out of each node a cloud function ran, made safe
 * to keep in the execution record.
 *
 * A workflow's step has always carried `inputData` / `outputData` (WorkflowEngine startNode /
 * completeNode). A function's step carried only `{ outcome, detail? }`: the node's port values
 * existed in the live trace and nowhere else, and a run from last night has no live trace. The
 * runtime now hands the sink each acting node's port values (`NodeRunContext.recordValues`), and
 * this module is what turns those live references into something the record may hold.
 *
 * ## The pipeline, per port, in this order
 *
 *  1. **Detach.** `JSON.parse(JSON.stringify(v))`: the runtime hands LIVE references (a `Model`, an
 *     array the graph keeps mutating), so the copy is taken now, inside the sink. A value that
 *     cannot be serialised becomes the substrate's own `__error` marker, for that port only —
 *     one circular `Model` must not cost the other ports their values.
 *  2. **Redact by name** — the service's ONE key rule (`SENSITIVE_KEY_PATTERN`, through
 *     `ops/redact.ts`): a port, or a key at any depth inside a port's value, named like `password`,
 *     `secret`, `token`, `apiKey`, `authorization`… becomes `[REDACTED]`. Dynamic ports carry their
 *     prefix (`pm-password`, `prop-sessionToken`) and the pattern is a substring match, so they are
 *     caught. ONE exemption, measured on `Model Request` (fed-003): a key ending `Tokens` holding a
 *     NUMBER is a token COUNT (`maxTokens`, `usage.inputTokens`), and redacting it hid what a run
 *     cost while protecting nothing — a credential is never a number named in the plural.
 *  3. **Redact by value** — the `SecretValueScrubber` the log line and the step's old `inputData`
 *     already went through: every function secret the backend holds (secrets.json, the project's
 *     `.env`, `NODEGX_SECRET_*`), wherever it turns up, under whatever name.
 *  4. **Bound** — `boundValue` at `maxValueBytes`, AFTER the scrub (record-bounds.ts: a cut made
 *     first could split a secret and defeat the match). Then the whole map is fitted under the
 *     same bound by cutting its largest ports to markers, so one huge port does not get the whole
 *     step replaced by a single marker when `BoundedExecutionLogger.take` measures it.
 *
 * The node's OWN context — what it hands `beginOutcome` (`Log`'s line, `Model Request`'s provider,
 * model and secret NAME) — is laid over the ports and keeps the treatment it always had: by value,
 * not by name. It is the node's deliberate account of the invocation; `Model Request` passes
 * `apiKeySecret: 'MODEL_KEY'` precisely so the record says WHICH secret, and FED-003 AC3 asserts
 * that name is there.
 *
 * The run budget (`maxRunBytes`) and the run's `recordCapped` stamp stay where they were:
 * `BoundedExecutionLogger`, which every value written here still passes through (it now counts a
 * port cut one level down, too).
 *
 * ## 🔴 A node whose output IS a secret
 *
 * `Secret`'s `Value` port is a credential by construction, and value scrubbing alone misses one
 * shorter than `MIN_SCRUBBABLE_LENGTH`. Its outputs are therefore redacted by node TYPE, whole
 * ({@link redactAllPorts}). Its input (`name`) is the secret's NAME, which the graph already
 * carries in plain text.
 *
 * @module nodegx-backend/workflow/stepValues
 */

import { boundValue } from '../execution/record-bounds';
import { isSensitiveKey, REDACTED } from '../ops/redact';

/** Node types every one of whose outputs is a credential. */
export const SECRET_OUTPUT_NODE_TYPES: ReadonlySet<string> = new Set(['noodl.cloud.secret']);

/** The marker a cut value becomes is about this size; cutting anything smaller would grow it. */
const MARKER_FLOOR_BYTES = 1200;

/** Same depth as the shared scrubbers: past it a value is kept as it is. */
const MAX_DEPTH = 6;

/*
 * ## 🔴 A model's prompt and answer stay off the record (P115-S9-MODELPROMPT)
 *
 * ISL-010 AC5 promised that a function's run record keeps a model call's counts and model id and
 * never its prompt or its answer. Recording every acting node's values (above) broke that promise:
 * a prompt is neither a sensitive key NAME nor a stored secret VALUE, so it passed both
 * redactions. Two rules restore it, both here and both switched by {@link MODEL_TEXT_ON_RECORD}:
 *
 *  1. **The model node records an allow-list.** For a node in {@link MODEL_NODE_TYPES}, only the
 *     ports in {@link MODEL_RECORDABLE_PORTS} (provider, model, the secret's NAME, base URL,
 *     effort, the limits, usage, stop reason, attempts, status, error code) are kept. Every other
 *     port — the prompt, the instructions, the conversation, the schema, the answer, the parsed
 *     answer, and the `error` sentence that can quote the provider's echo — becomes a marker
 *     carrying its length only ({@link withheldMarker}).
 *  2. **Model text is tainted for the rest of the run.** The text the model node was given and
 *     gave back ({@link MODEL_TEXT_PORTS}) is remembered per run ({@link ModelTextTaint}), and every
 *     later step's values, failure message and detail are scrubbed of it: a value EQUAL to a
 *     tainted string becomes the marker, and a tainted string of {@link MIN_TAINT_SUBSTRING}
 *     characters or more is cut out of any longer text that contains it. That is what keeps the
 *     Response node's `pm-text`, a `Log` of the answer, or a String Format that quotes it off the
 *     record.
 *
 * ⚠️ **What this does NOT cover** (by value tainting's nature):
 *  - a node that ran BEFORE the model node — the Request's `pm-input` when the page sends the
 *    prompt, a String Format that composed it — and the trigger's own body (`triggerData.body`),
 *    which the record has always kept. The record is already written when the prompt is known.
 *  - text DERIVED from the answer that no longer contains it verbatim: upper-cased, translated,
 *    split into pieces shorter than {@link MIN_TAINT_SUBSTRING}, a number parsed out of it, a
 *    JSON answer's numbers and booleans (only its strings are tainted).
 *  - the process log: a `Log` node's line still goes to the service log as the author wrote it.
 *
 * 🔁 **To reverse this choice** (Richard's ruling, if Studio's values should win for model nodes):
 * set {@link MODEL_TEXT_ON_RECORD} to `true`. Both rules switch off together; nothing else changes.
 */

/**
 * P115-S9-MODELPROMPT — `false` (the default): a model node's prompt and answer, and any later
 * value carrying them, are withheld from the run record. `true`: a model node is recorded like
 * every other node (the P123-STU-FNRUNVALUES behaviour). See the note above.
 */
export const MODEL_TEXT_ON_RECORD = false;

/** Node types that send text to a model and get text back. */
export const MODEL_NODE_TYPES: ReadonlySet<string> = new Set(['noodl.cloud.modelrequest']);

/** A model node's ports the record may keep: counts, ids, settings. Everything else is withheld. */
export const MODEL_RECORDABLE_PORTS: ReadonlySet<string> = new Set([
  'provider',
  'model',
  'apiKeySecret',
  'baseUrl',
  'effort',
  'maxTokens',
  'timeoutMs',
  'hasOutputSchema',
  'usage',
  'stopReason',
  'attempts',
  'status',
  'errorCode'
]);

/** A model node's ports whose text is the prompt or the answer, and so tainted for the run. */
export const MODEL_TEXT_PORTS: ReadonlySet<string> = new Set([
  'instructions',
  'callInstructions',
  'input',
  'messages',
  'text',
  'json',
  'error'
]);

/** Below this length a tainted string is matched only as a whole value, never inside other text. */
export const MIN_TAINT_SUBSTRING = 8;

/** What model text becomes on the record. */
export const MODEL_TEXT_MARKER = '[MODEL TEXT WITHHELD]';

/** A withheld port's marker: its length is a count, and a count is what the record keeps. */
export function withheldMarker(value: unknown): string {
  let length = 0;
  if (typeof value === 'string') length = value.length;
  else {
    try {
      length = (JSON.stringify(value) || '').length;
    } catch {
      length = 0;
    }
  }
  return `${MODEL_TEXT_MARKER} (${length} characters)`;
}

/** Keys inside a conversation or answer that name a structure, not text a person wrote. */
const STRUCTURAL_KEYS = new Set(['role', 'type']);

/**
 * The model text one function run has seen, and the scrub every later step's values go through.
 * One per run, never shared: two runs in this process must not redact each other.
 */
export class ModelTextTaint {
  private readonly exact = new Set<string>();
  private substrings: string[] = [];
  private pattern: RegExp | null = null;

  /** How many distinct strings are tainted. Diagnostics — never the strings. */
  get size(): number {
    return this.exact.size;
  }

  private addString(value: string): void {
    const text = value.trim();
    if (!text || this.exact.has(value)) return;
    this.exact.add(value);
    if (text !== value) this.exact.add(text);
    if (text.length >= MIN_TAINT_SUBSTRING) {
      this.substrings.push(text);
      // Longest first, so a tainted string that contains another is replaced whole.
      this.substrings.sort((a, b) => b.length - a.length);
      this.pattern = new RegExp(
        this.substrings.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
        'g'
      );
    }
  }

  private collect(value: unknown, depth: number): void {
    if (depth > MAX_DEPTH || value === null || value === undefined) return;
    if (typeof value === 'string') return this.addString(value);
    if (Array.isArray(value)) {
      for (const v of value) this.collect(v, depth + 1);
      return;
    }
    if (typeof value === 'object') {
      for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
        if (!STRUCTURAL_KEYS.has(key)) this.collect(v, depth + 1);
      }
    }
  }

  /** Taint the text ports of a model node's port map (or its own context). */
  addFrom(values: Record<string, unknown> | undefined): void {
    if (!values || typeof values !== 'object') return;
    for (const name of Object.keys(values)) {
      if (MODEL_TEXT_PORTS.has(name)) this.collect(values[name], 0);
    }
  }

  /** `text` with every tainted string cut out, or the whole marker when it IS one. */
  scrub(text: string): string {
    if (!text || this.exact.size === 0) return text;
    if (this.exact.has(text) || this.exact.has(text.trim())) return MODEL_TEXT_MARKER;
    if (!this.pattern) return text;
    this.pattern.lastIndex = 0;
    return text.replace(this.pattern, MODEL_TEXT_MARKER);
  }

  /** The same over a structured value. */
  scrubValue(value: unknown, depth = 0): unknown {
    if (this.exact.size === 0 || depth > MAX_DEPTH || value === null || value === undefined) return value;
    if (typeof value === 'string') return this.scrub(value);
    if (Array.isArray(value)) return value.map((v) => this.scrubValue(v, depth + 1));
    if (typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, v] of Object.entries(value as Record<string, unknown>)) out[key] = this.scrubValue(v, depth + 1);
      return out;
    }
    return value;
  }
}

export interface StepValueOptions {
  /** The value scrubber over the backend's secrets, when there is one. */
  scrub?: { scrubValue(value: unknown): unknown };
  /** P115-S9-MODELPROMPT — the run's model-text scrub, applied after {@link scrub}. */
  modelText?: { scrubValue(value: unknown): unknown };
  /** `executions.maxValueBytes` for this run. */
  maxValueBytes: number;
}

function jsonLength(value: unknown): number {
  try {
    const json = JSON.stringify(value);
    return json === undefined ? 0 : json.length;
  } catch {
    return 0;
  }
}

/** A key that names a credential, unless it is a token COUNT (see the module note, step 2). */
function redactsByName(key: string, value: unknown): boolean {
  if (!isSensitiveKey(key)) return false;
  return !(typeof value === 'number' && /tokens$/i.test(key));
}

/** Step 2, over a detached (plain JSON) value. */
function redactByName(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => redactByName(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    out[key] = redactsByName(key, v) ? REDACTED : redactByName(v, depth + 1);
  }
  return out;
}

/** Step 1, port by port. */
function detach(values: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of Object.keys(values)) {
    let json: string | undefined;
    try {
      json = JSON.stringify(values[name]);
    } catch (e) {
      out[name] = { __error: 'Failed to serialize data', __message: e instanceof Error ? e.message : 'Unknown error' };
      continue;
    }
    if (json === undefined) continue;
    out[name] = JSON.parse(json);
  }
  return out;
}

/**
 * A record-safe copy of a node's port map: detached, redacted by name and by value, bounded.
 *
 * @param ports the node's port values (`RuntimeStepStart.inputs` / `RuntimeStepEnd.outputs`)
 * @param own   the node's own context (`RuntimeStepStart.inputData`), laid over the ports and
 *              redacted by value only, as it always was
 * @returns `undefined` when there is nothing to record, so a step with no values carries no `{}`
 */
export function recordablePortValues(
  ports: Record<string, unknown> | undefined,
  options: StepValueOptions,
  own?: Record<string, unknown>
): Record<string, unknown> | undefined {
  const fromPorts =
    ports && typeof ports === 'object' ? (redactByName(detach(ports), 0) as Record<string, unknown>) : {};
  const fromNode = own && typeof own === 'object' ? detach(own) : {};
  const merged = { ...fromPorts, ...fromNode };
  if (Object.keys(merged).length === 0) return undefined;

  // Step 3.
  const secretFree = options.scrub ? options.scrub.scrubValue(merged) : merged;
  // P115-S9-MODELPROMPT — after the secrets, before the bound (a cut could split a tainted string).
  const scrubbed = (options.modelText ? options.modelText.scrubValue(secretFree) : secretFree) as Record<
    string,
    unknown
  >;

  // Step 4 — per port, then the map as a whole.
  const max = options.maxValueBytes;
  const out: Record<string, unknown> = {};
  const sizes: Record<string, number> = {};
  for (const name of Object.keys(scrubbed)) {
    const bounded = boundValue(scrubbed[name], max);
    out[name] = bounded.value;
    sizes[name] = bounded.truncated ? 0 : bounded.bytes;
  }
  while (jsonLength(out) > max) {
    let largest: string | undefined;
    for (const name of Object.keys(sizes)) {
      if (sizes[name] > MARKER_FLOOR_BYTES && (largest === undefined || sizes[name] > sizes[largest])) largest = name;
    }
    // Nothing left worth cutting: the logger's own whole-value bound has the last word.
    if (largest === undefined) break;
    out[largest] = boundValue(out[largest], MARKER_FLOOR_BYTES).value;
    sizes[largest] = 0;
  }
  return out;
}

/**
 * P115-S9-MODELPROMPT — a model node's record: {@link recordablePortValues} over the
 * {@link MODEL_RECORDABLE_PORTS} only, and every other port present replaced by its
 * {@link withheldMarker}. An empty string stays empty: "there was no answer" is not model text.
 */
export function recordableModelValues(
  ports: Record<string, unknown> | undefined,
  options: StepValueOptions,
  own?: Record<string, unknown>
): Record<string, unknown> | undefined {
  const keep = (values: Record<string, unknown> | undefined) => {
    const kept: Record<string, unknown> = {};
    const withheld: Record<string, string> = {};
    if (values && typeof values === 'object') {
      for (const name of Object.keys(values)) {
        const value = values[name];
        if (value === undefined || typeof value === 'function') continue;
        if (MODEL_RECORDABLE_PORTS.has(name) || value === '' || value === null) kept[name] = value;
        else withheld[name] = withheldMarker(value);
      }
    }
    return { kept, withheld };
  };
  const fromPorts = keep(ports);
  const fromNode = keep(own);
  // The allow-list is the protection here; the run's taint is not applied to the kept ports, so
  // a model id that happens to equal a prompt still reads as the model id.
  const recorded = recordablePortValues(fromPorts.kept, { ...options, modelText: undefined }, fromNode.kept) || {};
  const out = { ...fromPorts.withheld, ...fromNode.withheld, ...recorded };
  return Object.keys(out).length ? out : undefined;
}

/** Every port of a node whose outputs are credentials, replaced whole. */
export function redactAllPorts(values: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!values) return undefined;
  const out: Record<string, unknown> = {};
  for (const name of Object.keys(values)) if (values[name] !== undefined) out[name] = REDACTED;
  return Object.keys(out).length ? out : undefined;
}
