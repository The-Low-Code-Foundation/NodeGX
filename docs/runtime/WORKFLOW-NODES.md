# Workflow Step Kinds (NodeGX Backend)

A **workflow** is the WF-001 engine's artifact: a multi-step, ordered,
error-routed, cancellable server execution, stored as
`<dataDir>/workflow-defs/<id>.workflow-def.json` and run by the `nodegx-backend`
service. This page documents the **step kinds** — the vocabulary you assemble a
workflow out of.

If you have not read [WF-001's semantics](../../dev-docs/tasks-archive/phase-19-cloud-workflows/WF-001-SEMANTICS.md),
read the two paragraphs under "Ordering" first. The one thing to internalise:

> **On the server, only the steps you wire an edge to run, and they run in DAG
> order, once each.** There are no frames and no dirty-flag propagation. A step
> runs because a predecessor's edge selected it — not because a value it reads
> changed.

- **Discover them live:** `GET /admin/workflow-step-kinds` on a running backend,
  or the MCP tool `list_backend_step_kinds`.
- **Author them:** the **Workflows panel** in the editor, which draws a workflow
  as a graph on the canvas — or the MCP tools `create_backend_workflow` /
  `update_backend_workflow`.
- **Watch them run:** every step produces an event in the Execution History
  panel and, because a canvas node id *is* a step id, a badge on the step that
  produced it in the canvas Execution Overlay.

---

## Authoring one on the canvas

Open the **Workflows** panel (the sidebar rail). It lists the workflows of every
running backend, grouped by backend — and with none running it says so, because
a workflow lives in a backend's data directory and there is nothing to list and
nothing to author against until one is up.

Click a workflow to draw it:

- **A step is a node.** Its title is the step's name (or its id), and its second
  line is the kind, the function it invokes for `call-function` and `for-each`, and
  `entry step` on the one the run starts at.
- **An edge is a connection.** `next` is the plain wire; a route carries its
  name on the wire, because an unlabelled branch is unreadable; `onError` is red
  and dashed.
- **Params are edited in the property editor.** A condition is three controls —
  left value, operator, right value — with `all`/`any` groups that nest. Any
  value can be a literal or a reference to data the run produced, chosen from a
  picker over the steps that can actually have run before this one.
- **The canvas will not let you draw a loop.** A workflow is a DAG; the engine
  rejects a cyclic definition and would refuse to load one, so the connection is
  refused at the moment you draw it rather than at the moment you save.
- **Save writes to the backend**, and a definition the backend's validator
  rejects comes back with that validator's own message. Nothing is written until
  it is accepted.
- **Run & pin** runs the workflow and pins the execution to this canvas, so the
  badges land on the steps you just authored.

### What a workflow is *not*

A workflow is **not** a project component, and the canvas is the only place the
two look alike. It is not in your project, does not arrive with a `git clone`,
is not in an export, and **is not deployed with your app** — a deploy carries
the project artifact, and workflow definitions are state on whichever backend
holds them. Moving a workflow to a production backend is done against that
backend's admin API (or its own editor session), not by deploying the app.

Step positions are the one editor-owned thing stored in the definition, as an
optional `ui: { x, y }` per step, and the engine ignores them. They live there
rather than in editor-local storage because the definition is the *only*
artefact a workflow has: no repository carries a layout beside it, so
editor-local positions would mean every collaborator opened a workflow that had
never been arranged. A workflow with no positions — one written by an agent, say
— is laid out deterministically on first open.

### When an AI writes one

An agent can author a workflow through MCP's `create_backend_workflow` /
`update_backend_workflow`. Both take **`propose: true`**, and that is the mode to
ask for when you have the editor open:

- the candidate is validated against your backend first, and one that would not
  save is refused with that backend's own errors instead of becoming a suggestion
  you cannot take;
- nothing is written. The proposal waits under **Workflows → Proposed for
  \<backend\>**, and **Review on the canvas** draws it as a diff — added,
  removed and changed steps and edges, in place, on the same canvas you author
  on. Clicking an entry centres it; **Before / Changes / After** switch what the
  canvas is showing.
- you can accept the whole thing or exclude individual changes. An exclusion
  takes what depends on it with it: dropping a step drops the edges into it, and
  drops any step whose params read `{"$path": "upstream.<that step>…"}`. Whatever
  you keep is validated again before it is written, so a selection that would not
  add up to a saveable workflow is refused with the reason and nothing is
  written.
- **Discard** throws the proposal away and changes nothing.

A failed run in the **Execution History** panel offers **Copy a fix request** — a
ready-made request carrying the run, its failing step and the error, asking for
the answer as a proposal rather than as a write.

**The honest limit:** `propose` is opt-in. An agent that calls these tools
*without* it still writes straight to a running backend, and the editor learns
about that the next time the Workflows panel refreshes. This makes a reviewable
path exist; it does not remove the direct one, and a workflow appearing in your
list that you did not author is what the direct path looks like.

---

## Why these are not in the node catalog

A workflow step is **not a canvas node**. The node catalog
(`packages/noodl-types/src/node-catalog.json`) is generated by *running* the
browser and cloud node registers and serialising what registered; a step kind
registers in neither, because it is a `kind` field in a step DAG rather than a
node with ports on a canvas.

The step-kind catalog above is the equivalent contract in the form the artifact
actually has, and it is served **by the running backend**, so it can never drift
from what that backend executes. See `WF-002-NOTES.md` for the full argument.

---

## Edges: `next`, `routes`, `onError`

Every step has up to three kinds of outgoing edge.

| Edge | Taken when | Meaning |
|---|---|---|
| `next` | the step **succeeds**, whatever it decided | "always continue here" |
| `routes.<name>` | the step succeeds **and selects that route** | "continue here conditionally" |
| `onError` | the step **fails** | the catch branch |

`next` and `routes` compose: a `branch` with both will take its selected route
**and** its `next` edges. Use `next` for work that must happen either way.

A step reached by no taken edge is recorded **`skipped`** — visible in the
execution record, not silently absent.

### Error routing is try/catch

There is no Try/Catch step kind, because `onError` edges already are one:

| CF11-002's Try/Catch node | The WF-001 equivalent |
|---|---|
| `try` output | the step's own `next` edges |
| `catch` output | the step's `onError` edges |
| `error` object | `previous.error` on the handler step |
| `finally` output | a `merge` step (`mode: "any"`) fed by both paths |
| `success` boolean | which edge was taken (also in the step record) |

A step that fails **with** `onError` edges is *routed*: execution continues and
the workflow can still finish successfully — though the failed step is still
recorded `error`, loudly. A step that fails with **no** `onError` edge is
*unrouted*: the run halts and is recorded failed.

The handler receives:

```jsonc
{ "previous": { "error": { "message": "...", "name": "StepExecutionError", "statusCode": 502, "step": "charge" } } }
```

---

## Passing data between steps

A step's input is:

```
{ ...runPayload, ...step.params, previous }
```

`previous` is the output of the predecessor whose edge reached this step (or its
`{ error }` when that predecessor failed).

The interesting part is that a **param can be a reference, not just a literal**.
That is what makes "take the order id from the save step and pass it to the
charge step" expressible:

```jsonc
{
  "id": "charge",
  "kind": "call-function",
  "ref": "chargeCard",
  "params": {
    "amount":   { "$path": "previous.result.total" },
    "orderId":  { "$path": "upstream.save.result.orderId" },
    "currency": "GBP",
    "note":     { "$literal": { "$path": "not a path" } }
  }
}
```

References are resolved **before** the step runs, so the function receives
`{ amount: 4200, orderId: "ord_9", currency: "GBP", note: {"$path": "not a path"} }`
and the execution record shows those values rather than the references. It is the
same value language conditions use — one dialect, not two.

### What a `$path` can address

| Root | What it is |
|---|---|
| `body` | **The caller's own data.** The webhook body, the manual-fire body, the admin run's `payload`. Always present; `{}` when there was none. |
| `trigger` | How this run started: `{ type, id?, firedAt, slug?, cron?, collection?, action?, recordId? }`. |
| `triggerType` | The trigger type as a bare string — `switch` on this to branch by entry point. |
| `headers`, `query` | Webhook runs only. |
| `previous` | The output of the predecessor whose edge reached this step, or its `{ error }`. |
| `upstream.<stepId>` | The output of an **earlier step, by id**. |
| *a param name* | This step's own params, which are merged into the input. |

Rules worth knowing before you debug something:

- Segments walk objects and arrays alike: `body.items.0.id`. A **negative index
  counts from the end**, so `previous.items.-1` is the last item.
- A missing segment resolves to `undefined` rather than failing, which is what
  keeps an optional param possible. A *dangling step reference* is different —
  see [Validation](#validation).
- A param **cannot reference another param of the same step**. Resolution happens
  before params are merged, so there is no order to rely on.
- `{ "$literal": … }` is the escape: the wrapped value is used verbatim and is
  not looked inside. Use it when a param genuinely needs a `$path` key.
- References resolve through nested objects and arrays, to a depth of 32. Deeper
  than that is rejected when you save.

### Authoring the mapping on the canvas

Select a Call Function step and its property panel has a **Params** section: one
row per name, each with the same value control the rest of the panel uses — a
fixed value, or **from** a reference with a picker over the steps that can have
run before this one.

This is what the step passes the function, and the names are yours. Pick them to
suit the *function*, not the step that happens to feed it: a function whose
Request node declares `amount` can then be called from anywhere, and each caller
says where its `amount` comes from. Naming them after wherever the data happens to
sit today (`result`, `total`, `previous`) welds the function to one position in
one workflow.

One name is refused when you save: **`previous`**. The engine writes it into the
step input *after* your params, so a param called `previous` would be silently
discarded — not shadowed, lost.

`body`, `trigger`, `triggerType`, `headers` and `query` are allowed, because
params merge *after* the run payload and so yours wins. That is an override, and
sometimes it is exactly what you want; the panel notes that the function will see
your value instead of the payload's.

Only Call Function takes author-named params. `for-each` shapes its per-item input
with its own `itemKey` / `indexKey` params instead.

### `previous` vs `upstream.<stepId>`

Use `previous` for a straight line. Use `upstream.<stepId>` the moment anything
sits in between:

```jsonc
// `previous` here is the BRANCH's output — `{result: true, isfalse: false}` —
// which is not the data you wanted. The quote step is still addressable.
{ "id": "big", "kind": "call-function", "ref": "chargeCard",
  "params": { "amount": { "$path": "upstream.quote.result.total" } } }
```

The same applies where two branches converge: `previous` is whichever arrived
first, which is not something to build on.

### Params that are structures, not values

A `condition`, a `for-each` `filter`, a `switch`'s `cases` and a `transform`'s
`output` are **not values** — they are small structures whose own operands use
this language, evaluated when the step runs. They are marked `raw` in
`GET /admin/workflow-step-kinds` and are passed to the step exactly as authored
(so the execution record shows the comparison you wrote, not its answer).

### No expressions — formulas instead

There is no expression language, no JavaScript and no `{{ }}` in a param. A
workflow definition is a persisted, deployable, agent-authored JSON file, so an
`eval`'d string inside one is a remote-code-execution surface with an admin
credential in front of it.

What a person computes between two steps is usually small: a total, a greeting
with a name in it, the days since a plant was watered, "is this empty". Those are
**formulas** (P132 BWF-004, Richard's ruling R2): a NAME from a closed,
backend-served list, with its values as arguments.

```jsonc
// Days since the plant was watered — in a setting, or either side of a condition.
{ "$fn": "date-difference", "args": [ { "$path": "body.lastWatered" }, { "$fn": "now" }, "days" ] }

// Text with values in it.
{ "$fn": "text", "args": [ "Hi ", { "$path": "body.name" }, ", your plant needs water" ] }
```

Each arg is a value: a literal, a `$path`, or another formula. A formula works in
every step setting, in every operand of a condition, and in a `transform`'s
fields. `{"$fn"}` is one reserved key, so no other `$`-keyed object a step is
handed is ever read as an operation.

| group | formulas |
|---|---|
| text | `text` (text with values), `upper`, `lower`, `trim`, `length` |
| numbers | `add`, `subtract`, `multiply`, `divide`, `remainder`, `round`, `min`, `max` |
| logic | `is-empty`, `equals`, `default` (the first that is not empty), `not` |
| dates | `now`, `add-to-date`, `date-difference`, `format-date`, `start-of` (both of the last two take an optional time zone, `"Europe/Paris"`; without one, UTC) |
| lists | `count`, `first`, `last`, `sum`, `pick`, `join` |

Each one's words, sentence, typed args and what it gives are served as
`formulaLanguage` by `GET /admin/workflow-step-kinds`; that list, not this table,
is what an editor offers and what an agent should read.

- **Refused at save:** an unknown name (`{"$fn": "eval"}` is a 400 that lists the
  formulas), a wrong number of args, a literal arg of the wrong type (`"Divide"
  needs a number for divided by, got "two"`), a formula nested where its result
  cannot fit.
- **Fails the step at run time**, through `onError` like any step: a divide by
  zero, a date that is not one, text where a number belongs.
- **Absence is ordinary**, as everywhere in this language: `is-empty`, `default`,
  `equals`, `first`, `last` and `text` (which leaves a missing value out) take a
  missing value; every other formula fails on one, so wrap a value that may be
  missing in `default`.
- **Dates** are ISO text, epoch milliseconds or a record's
  `{"__type": "Date", "iso": …}`; a formula's date is ISO text, which a
  condition orders as an instant. Dates are computed in UTC. A unit is one of
  `minutes`, `hours`, `days`, `weeks`, `months`, `years` (`start-of`: `day`,
  `week` — a Monday — or `month`); `format-date` takes a named format (`date`,
  `date-time`, `time`, `long`, `short`, `weekday`, `month-year`, `iso`), not a
  pattern language.

**Compute in a cloud function** what no formula or step can express — that is
what the function is for.

**Reshaping** — renaming, flattening, parsing JSON, keeping some keys — is the
[`transform`](#transform) step, whose operations (`{"$upper": …}`) are its own
closed shorthand. A transform field may also be a formula.

### One payload, whatever started the run

Every entry point — webhook, schedule, manual fire, admin run, db-change —
delivers the same envelope:

```jsonc
{
  "trigger":     { "type": "webhook", "id": "trg_…", "firedAt": "…", "slug": "github" },
  "triggerType": "webhook",
  "body":        { /* the caller's JSON, always here, always unwrapped */ },
  "headers":     { /* webhook only */ },
  "query":       { /* webhook only */ }
}
```

This is why one definition can be triggered by a webhook **and** on a schedule:
`{"$path": "body.total"}` means the same thing either way. Before this, the
webhook wrapped the caller's JSON under `body` and the admin run did not wrap at
all, so a workflow that ran green from `POST /admin/workflow-defs/:id/run` failed
from a webhook carrying the same JSON.

**Migrating a definition written before this.** Every entry point still spreads
the keys it used to deliver at the top level, **deprecated, for one release** — so
a definition reading `{"$path": "total"}` from an admin run keeps working. Two
things to know:

- `payload.trigger` **was the type as a string** and is now the object above. One
  key cannot be both. Read **`triggerType`** (or `trigger.type`) for the string.
- Where a legacy top-level key collides with a canonical one, the **canonical one
  wins**. If your own data has a `body` key, the top-level view of it is shadowed
  and it is reachable as `body.body`.

A db-change run puts the changed record in `body`, and `collection` / `action` /
`recordId` on `trigger`.

### Testing a workflow on a sample

`POST /admin/workflow-defs/<id>/run` is also how an editor tests a workflow while
it is being built (P132 BWF-002). On the envelope form it takes two more keys:

```jsonc
{
  "payload":   { "id": "w1", "plant": "Monstera" },        // the sample: becomes `body`
  "as":        { "type": "db-change", "collection": "Watering", "action": "create", "recordId": "w1" },
  "stopAfter": "read"                                       // optional: Test up to this step
}
```

- **`as`** says what the sample stands for, and the run starts the way that
  trigger starts it: the same envelope as above, the same trigger type on the
  record (`db_change`, `webhook`, `schedule`, or `manual` without one). So a
  db-change test runs as the app and a webhook test as a visitor, exactly as the
  real fire would (P127 SCHEDULEAUTH). A webhook sample may carry `headers`,
  `query` and `slug`; a schedule sample `cron`.
- **`stopAfter`** runs that step and the steps that lead to it, then stops.
  Every other step is recorded `skipped`, a sibling branch included; the run is a
  success with `run.stoppedAfter` set, and the record's metadata says
  `stoppedAfter`. If the step is never reached (a branch went the other way),
  `stoppedAfter` is absent. A step the workflow does not have is a 400.
- Either key, or `"test": true`, marks the run a **test**: `run.test` and the
  record's `metadata.test`. A test is a real run on whichever backend it was sent
  to. Steps that write really write, which is why editors send tests to the
  development backend only.

### The condition language

`branch`, `switch` and `for-each`'s filter take **declarative conditions**, not
JavaScript expression strings. A workflow definition is a persisted, deployable,
agent-authored JSON file; an `eval`'d string inside one would be a
remote-code-execution surface. Conditions are instead a closed operator set that
can be validated when you save and described to an agent.

A **value** anywhere in a condition is a literal, a path, or an escaped literal:

```jsonc
120                                   // literal
{ "$path": "previous.order.total" }   // read from the step input
{ "$literal": { "$path": "x" } }      // an object that really does have a $path key
```

Paths walk objects and arrays: `previous.items.0.id`, and `-1` means last.

A **comparison** is `{ left, op, right }`:

```jsonc
{ "left": { "$path": "previous.total" }, "op": "gt", "right": 100 }
```

| Group | Operators |
|---|---|
| Equality (deep) | `eq`, `neq` |
| Ordering | `gt`, `gte`, `lt`, `lte` |
| Membership | `in`, `notIn`, `contains`, `notContains` |
| Strings | `startsWith`, `endsWith`, `matches` (+ optional `flags`) |
| Presence | `exists`, `notExists`, `truthy`, `falsy`, `empty`, `notEmpty` |

Combine with `all`, `any`, `not`:

```jsonc
{ "all": [
  { "left": { "$path": "previous.total" }, "op": "gte", "right": 100 },
  { "not": { "left": { "$path": "previous.status" }, "op": "eq", "right": "void" } }
]}
```

Three notes that save debugging time:

- `exists`, `truthy` and `empty` are **different questions**. `0` exists, is
  falsy, and is not empty.
- Ordering compares numbers numerically, numeric strings numerically (`"10" >
  "9"` is true), ISO dates as instants, and plain strings lexicographically.
- A condition that **cannot** be evaluated — incomparable operands, a bad regex
  — is a **loud step failure**, never a silent `false`. A silently-false
  condition is a branch that takes the wrong edge forever.

---

## The kinds

### `call-function`

Invokes an existing cloud function; its 2xx response body becomes the step
output. A non-2xx response, or a function that does not exist, is a step
failure. This is the workhorse — any real work is a cloud-function graph.

```jsonc
{ "id": "validate", "kind": "call-function", "ref": "validateOrder", "next": ["charge"] }
```

#### The function doesn't exist yet

Double-click a Call Function step and you land inside the graph of the function
it calls. When there is no such function — you named one you have not written,
or the step names nothing at all — the answer is not an empty canvas: the step is
drawn with a warning ring, its property row says which of the two stores is
missing it, and both the row and the right-click menu offer **New cloud function
"…" from this step**.

That gesture creates the function, points the step at it, and drops you inside
it. Two things it does that are worth knowing before you use it:

- **It declares your params on the new function.** The names in the step's Params
  section become the Request node's parameters, so you arrive in a graph whose
  input ports are already the values this step sends. Rename them there and you
  have changed the function's contract, not the step's — retarget the step's
  params to match.
- **It may name the function something other than what you typed.** A function
  name is also a URL path segment (`POST /functions/<name>`), so `charge card`
  becomes `chargeCard`, and a name the project already uses gets a number. The
  step is repointed at whatever was actually created, and the toast says so.

It is offered only for a step that resolves to **nothing**. A step calling a
function that is deployed from somewhere else is not offered a local one of the
same name — that would overwrite the deployed function on your next push, which
is a decision to take in the Components panel with the consequence in front of
you.

#### Retrying it — the policy, not a separate step

A Call Function step can retry itself with exponential backoff. The policy is
**off** unless `maxAttempts` is greater than 1, and a step without it is invoked
exactly once, exactly as before.

| Param | Shown as | Default | Description |
|---|---|---|---|
| `maxAttempts` | Total attempts (incl. the first) | `3` | How many times the function is called **in total**. `1` means no retry. |
| `delayMs` | First delay (ms) | `1000` | The wait before the **second** attempt. Later delays multiply from this. |
| `backoffMultiplier` | Delay multiplier | `2` | Multiplies each subsequent delay. `1` = a fixed delay every time. |
| `maxDelayMs` | Longest single delay (ms) | `60000` | Ceiling on any one delay, however far the multiplier has taken it. |
| `jitter` | Spread delays randomly | `false` | Randomise each delay across [50%, 100%], to avoid retry storms. |
| `retryOnStatus` | Retry ONLY these statuses | — | **Leave empty to retry any failure.** Set it and the meaning inverts. |

```jsonc
{
  "id": "charge", "kind": "call-function", "ref": "chargeCard",
  "params": { "maxAttempts": 4, "delayMs": 500, "jitter": true, "retryOnStatus": [429, 502, 503, 504] },
  "next": ["receipt"], "onError": ["alertOps"]
}
```

Two of these have caught people out, and the property panel now says so where you
read it rather than only in this table:

- **`maxAttempts` counts the first call.** `4` means one attempt and three
  retries; `1` means no retry at all, and used to be accepted without a word. The
  panel labels it "Total attempts (incl. the first)" and says "1 means no retry"
  when you type one.
- **`retryOnStatus` is an allow-list, and setting it INVERTS the default.** Empty
  means "retry any failure". Adding `503` to be helpful makes every other failure
  fail immediately — which is usually right, and is never what adding one code to
  a list looks like. Set it when you can: a `400` will not become a `200` on the
  third attempt.

The panel draws the **delay sequence** beside the attempt count — "3 attempts,
waiting 1s, then 2s — up to 3s of delay" — because five numbers you have to
multiply together are not a policy anyone can read. With jitter on it shows a
range, because that is what you will observe.

With the policy on, the step output also carries **`attempts`** and
**`retried`**, so `{"$path": "previous.attempts"}` downstream keeps resolving.
Exhausting the attempts is an ordinary step failure, so `onError` routing (or the
unrouted-halt rule) applies. Backoff waits are **cancellable** — cancelling the
run does not sleep out the remaining delay.

#### There used to be a `retry` step kind

There is not one now. It took its own `ref` and invoked a function directly, so it
never wrapped a neighbouring step — it *was* a Call Function with backoff, and an
author who wanted to retry an existing Call Function had to delete it and rebuild
it as a Retry.

A definition that still says `kind: "retry"` is **migrated when it is read**, and
keeps working: it becomes a `call-function` step with the same policy, and its
`maxAttempts` is written in explicitly so a Retry that never set one keeps
retrying three times. **The file on disk is not rewritten** by being read — the
migrated form is persisted the first time you save that workflow yourself. The
reader accepts `kind: "retry"` forever, so an agent that learned the old
vocabulary is converted rather than refused.

The one thing to know if you roll a backend BACK past this change: a workflow
saved after the fold says `call-function`, and an older backend will load it, run
it, and call the function **once**, ignoring the policy.


#### How a function returns a value

Everything the rest of this document says about `previous.result.…` depends on
the called function actually putting something in `result`, and that is done
entirely on the function's own canvas:

1. On the **Response** node, add each name you want to return to **Parameters**
   (`total`, `orderId`, …).
2. Each name immediately becomes an **input port** on that node, labelled with
   the name. Wire the value into it, or type a literal.
3. `Send` answers the request with `{"result": { … }}` — one key per parameter,
   holding whatever reached its port. A step's output is that body, so
   `{"$path": "previous.result.total"}` reads it.

The **Request** node is the mirror image: names added to its **Parameters**
become **output ports** carrying the matching keys of the caller's JSON body, so
`params` sent by a step arrive as ports to wire from.

The ports appear as you type, with no backend running — they are derived from
the parameter by the editor (WFA-009), not pushed by a runtime. Removing a name
removes its port, and any connection left behind is flagged *"Target port
doesn't exist."* rather than being dropped silently.

If the Response node's **Status** is `Failure`, the parameters are not on offer
at all: it answers `400` with `{"error": <Error Message>}`, and the calling step
fails.

---

### `branch`

CF11-001's IF. Evaluates a condition and takes `ontrue` or `onfalse`.

| Param | Required | Description |
|---|---|---|
| `condition` | yes | A declarative condition. |

**Routes:** `ontrue`, `onfalse`. **Output:** `{ result, isfalse }`.

```jsonc
{
  "id": "isLarge", "kind": "branch",
  "params": { "condition": { "left": { "$path": "previous.total" }, "op": "gt", "right": 100 } },
  "routes": { "ontrue": ["manualReview"], "onfalse": ["autoApprove"] }
}
```

**Client equivalent:** the `Condition` node. Port names match (`ontrue`,
`onfalse`, `result`, `isfalse`). Differences: the condition is a declarative
object rather than a JavaScript expression, and there is no `eval` signal input
— a step runs when its incoming edge is taken.

---

### `switch`

Multi-way routing. Cases are matched **in order** and the first hit wins.

| Param | Required | Description |
|---|---|---|
| `value` | — | The value to switch on (literal or `$path`). Not needed if every case uses `when`. |
| `cases` | yes | `[{ label, equals }]` or `[{ label, when: <condition> }]`. Exactly one of `equals`/`when` per case. |

**Routes:** one per case label, plus `default`. **Output:** `{ matched, value }`.

```jsonc
{
  "id": "byStatus", "kind": "switch",
  "params": {
    "value": { "$path": "previous.status" },
    "cases": [{ "label": "paid", "equals": "paid" }, { "label": "refunded", "equals": "refunded" }]
  },
  "routes": { "paid": ["fulfil"], "refunded": ["restock"], "default": ["flagUnknown"] }
}
```

Labels must be unique and cannot be `default` (that name is the no-match route).

**Client equivalent: none.** The client `Switch` node is a two-state on/off
toggle — the shared name is a collision, not an equivalence.

---

### `for-each`

Invokes `ref` once per item of an array and collects the results.

| Param | Default | Description |
|---|---|---|
| `items` | `{"$path":"previous.items"}` | Must resolve to an array. |
| `itemKey` | `item` | Key the item is passed under. |
| `indexKey` | `index` | Key the original index is passed under. |
| `maxIterations` | `1000` | Hard cap; exceeding it **fails** the step. |
| `concurrency` | `1` | Items at once. `1` keeps results deterministically ordered. |
| `continueOnError` | `false` | See below. |
| `filter` | — | Condition; non-matching items are skipped and counted. |

**Routes:** `empty`, `nonempty`.
**Output:** `{ results, count, skipped, errors: [{index, message}], failed }`.

```jsonc
{
  "id": "billLines", "kind": "for-each", "ref": "chargeLine",
  "params": { "items": { "$path": "previous.lines" }, "concurrency": 4, "continueOnError": true },
  "next": ["summarise"]
}
```

Behaviours worth knowing:

- `items` resolving to something that is **not an array** is a **failure**, not
  "no items" — that distinction is usually a wiring bug you want to hear about.
- `maxIterations` **fails** rather than truncating. A silently truncated
  iteration is a half-processed order.
- `continueOnError: false` (default) stops at the first failing item and fails
  the step. `true` collects failures into `errors` and succeeds — but every
  failure is still in the output; nothing is swallowed.
- `index` and `errors[].index` are positions in the **original** array, so they
  stay meaningful under a `filter`.

**Client equivalent:** the Repeater renders a component per item. This runs a
*function* per item and collects return values.

> CF11-001 sketched a `triggerOutputAndWait` sub-graph per item. WF-001 has no
> signal ports and no nested scheduler, so the per-item unit is a function
> invocation — which keeps "a workflow node is a node" true. Iterating an
> arbitrary sub-DAG is deferred.

---

### `merge`

Combines the outputs of the upstream steps that reached it. No waiting is
involved: topological order guarantees every predecessor has finished.

| Param | Default | Description |
|---|---|---|
| `mode` | `all` | `all`: every declared source must have arrived, else the step **fails**. `any`: merge whatever arrived. |
| `sources` | every step with an edge into this one | Step ids expected to feed the merge. |
| `strategy` | `object` | `object` → `{[stepId]: output}` (lossless); `array` → outputs in order; `shallow` → one flat object, later sources winning (lossy). |

**Output:** `{ merged, sources, missing }`.

```jsonc
{ "id": "join", "kind": "merge", "params": { "mode": "any", "strategy": "object" }, "next": ["report"] }
```

`mode: "all"` is the default deliberately: a half-merge passed downstream as if
complete is a silent data-loss bug. Use `"any"` when converging genuinely
alternative branches (as after a `branch` or `switch`), which is the common case.

---

### `transform`

Builds a **new object** out of the run's data — renaming, flattening, joining,
trimming, defaulting — with no code and no round trip through a function.

| Param | Default | Description |
|---|---|---|
| `output` | — (required) | The object this step produces, as `{ "<field>": <value> }`. Each value is a literal, a `$path` reference, or an **operation** from the closed table below. |

**Output:** the object you described, and nothing else — so the next step reads
it as `previous.<field>`.

```jsonc
{
  "id": "shape", "kind": "transform",
  "params": {
    "output": {
      "paymentObject": { "$path": "previous.user.order.payment" },
      "fullName": { "$concat": [{ "$path": "body.first" }, " ", { "$path": "body.last" }] },
      "email":    { "$lower": { "$trim": { "$path": "body.customer.email" } } },
      "currency": { "$default": [{ "$path": "body.currency" }, "GBP"] }
    }
  },
  "next": ["charge"]
}
```

#### Why this is workflow work and not function work

Reshaping JSON **references**; it does not compute. It reads paths and rebuilds
an object, and it never evaluates a string — which is exactly the line
[the backend authoring model](../../dev-docs/reference/BACKEND-AUTHORING-MODEL.md)
draws between a workflow and a cloud function.

The argument that settles it is what happens without it: **every function carries
its caller's mess.** A supplier's webhook shape leaks into the function that
processes it, so the function is no longer a clean unit of work — it is a unit of
work welded to one caller's payload format. Reshape here and the function keeps a
stable input contract, which is what makes it callable from your app *and* from
three different workflows.

#### The operations

Every operation is a **name in a closed table with a fixed arity**, served by the
backend at `GET /admin/workflow-step-kinds` as `transformLanguage`. The editor's
picker is built from that, so it can never offer an operation this backend cannot
perform, and an operation removed from the backend disappears from the picker
with no editor change.

| Operation | Operands | What it does |
|---|---|---|
| `$concat` | one or more | Runs values together into one string. |
| `$join` | `list`, `separator` | Turns an array into one string. |
| `$split` | `text`, `separator` | Turns one string into an array. |
| `$lower` | `text` | Lowercases. |
| `$upper` | `text` | Uppercases. |
| `$trim` | `text` | Removes leading and trailing whitespace. |
| `$string` | `value` | Reads a number or boolean as text. |
| `$number` | `value` | Reads text as a number. Nonsense **fails the step**. |
| `$default` | `value`, `fallback` | Uses the fallback when the value is missing or null. **This is how a field is declared optional.** |
| `$length` | `value` | Length of text or an array; key count of an object. |
| `$get` | `value`, `path` | Reads a dotted path out of a value — `$path` for something already computed. |
| `$parseJson` | `text` | Reads a string that is really JSON. Invalid JSON **fails the step**. |
| `$stringifyJson` | `value` | Writes a value as JSON text, for a field that must carry a string. |
| `$pick` | `object`, `keys` | Keeps only the named keys. |

How the operands are written follows from the arity, so it is never ambiguous:

- **One operand** takes it *verbatim*, never unwrapped:
  `{"$length": [1,2,3]}` is the length of that array, `3`.
- **Two or more** take an array of exactly that many:
  `{"$join": [{"$path": "body.tags"}, ", "]}`.
- **Operations nest.** An operand may itself be an operation, a `$path`, or a
  literal.
- An object that *really does* have a `$`-prefixed key is written
  `{"$literal": {"$type": …}}`. Anything else carrying a `$` key is an
  operation, and it must be that object's only key.

#### Loud, except for absence

An operation that cannot be performed **fails the step**, so an `onError` edge
can route it — the same loudness a condition has always had, and for the same
reason: a silent `undefined` from a third-party webhook is what ruins an
afternoon three weeks later.

The one exception is **absence**, which is not a failure anywhere in this
language: a missing path is `undefined`, and `$get` past the end of an array is
too. `$default` is how you say a field is optional, and it is the operation to
reach for in front of anything applied to data you did not produce:

```jsonc
{ "email": { "$lower": { "$default": [{ "$path": "body.email" }, "" ] } } }
```

#### A field cannot read another field of the same transform

Every field resolves against **the run**, in one pass, so there is no order to
depend on. That is what keeps a transform diffable, order-independent and safe
for an agent to write. Where one field genuinely depends on another, chain two
transform steps — the second reads the first as `previous.<field>`.

#### The supplier who sends you JSON inside JSON

`$parseJson` and `$stringifyJson` are the "Parse / Stringify JSON" row of
CWF-004's family table, and they landed as **operations rather than as a step
kind** on purpose. The case is *"a string field that is really JSON — suppliers
do this constantly"*, and the word doing the work is **field**: a step would
parse one whole value and hand it on, so reading anything out of it would take a
second step. As an operation it composes with `$get` and with the rest of the
table inside one reshape:

```jsonc
{ "output": {
    "orderId":  { "$get": [{ "$parseJson": { "$path": "body.payload" } }, "order.id"] },
    "auditBlob": { "$stringifyJson": { "$path": "body.Envelope" } }
} }
```

Nothing is lost by not having a step: `{"order": {"$parseJson": {"$path":
"body.raw"}}}` is the whole-payload case, written as one field. And nothing
served is falsified by having it — parsing is not arithmetic, not string
interpolation and not a function call. It is the one operation that can look
*inside* data a supplier flattened.

#### What is deliberately not here

- **No arithmetic operations.** `$add` / `$subtract` / `$multiply` / `$divide`
  were proposed and left out of the first cut, which kept "no arithmetic" true
  where it was served. P132 BWF-004 reopened it deliberately: arithmetic, dates
  and text with values are [formulas](#no-expressions--formulas-instead)
  (`{"$fn": "add", …}`), on in every setting, and a transform field may be one.
  This table stays reshaping only.
- **No wildcards in paths.** `lines.*.amount` is genuinely useful and it is a
  change to the `$path` walker that **conditions share** — so it is one change
  for both languages or none, never a second walker for transforms.
- **No aggregation step** — no `group-by` over an array. Everything else in this
  family is *the data you already had, minus some of it or in a different order*.
  A count, a sum, the smallest or the largest of a list are formulas (`count`,
  `sum`, `min`, `max`); grouping is a Call Function step away.
  ⚠️ Not to be confused with the **Aggregate Records** node, which is a database
  aggregation over a *stored collection query* inside a cloud function — it
  cannot see a payload merely passing through a workflow, so it is not the same
  answer to the same question.
- **No free function step, ever.** See
  [the backend authoring model](../../dev-docs/reference/BACKEND-AUTHORING-MODEL.md):
  a workflow definition is persisted, deployable, agent-authored JSON executing
  with admin authority, and an `eval`'d string in one is remote code execution
  behind an admin credential. When you genuinely need code, the answer is a
  one-node cloud function — and from a Call Function step that names one you have
  not written, [creating it is one gesture](#the-function-doesnt-exist-yet).

**Client equivalent:** nothing exact. In the browser you would wire an Object
node or compute in a Function; server-side there is no code here on purpose.

---

### `validate`

Checks that the run's data is the shape you expect, and **fails the step** when
it is not. Reach for it at the top of any workflow a third party can start.

| Param | Default | Description |
|---|---|---|
| `rules` | — (required) | What must be true. A non-empty array; each rule has **exactly one** of `path` or `when`. |
| `mode` | `all` | `all`: check every rule and report every broken one in a single failure. `first`: stop at the first. |

**Output:** `{ ok: true, checked }` when every rule held. A broken rule is a step
**failure**, not an output.

```jsonc
{
  "id": "guard", "kind": "validate",
  "params": {
    "rules": [
      { "path": "body.customer.email", "type": "string", "message": "The supplier sent no email address." },
      { "path": "body.orders", "type": "array" },
      { "path": "body.note", "required": false, "type": "string" },
      { "when": { "left": { "$path": "body.total" }, "op": "gt", "right": 0 },
        "message": "Order total must be positive." }
    ]
  },
  "next": ["shape"],
  "onError": ["tellTheSupplier"]
}
```

#### The two rule forms

A **`path`** rule asserts that a path is present, and optionally that it is of a
type:

| Field | Default | Description |
|---|---|---|
| `path` | — | A dotted path into the run's data, exactly as `$path` addresses it. |
| `required` | `true` | **Defaults to true.** Set it `false` for "optional, but this type when present". |
| `type` | — | One of the closed list below. Omit it to check presence only. |
| `message` | — | Replaces the generated message. Write it for whoever reads the execution record at 3am. |

The type vocabulary is **closed and served** as `validateLanguage`, alongside the
condition and transform vocabularies:

| Type | Means |
|---|---|
| `string` | A JSON string. A number that happens to look like text is not one. |
| `number` | A finite JSON number. The string `"42"` is **not** a number here. |
| `boolean` | A JSON boolean. |
| `object` | A JSON object. An array is not one. |
| `array` | A JSON array. |

A **`when`** rule asserts any condition the `branch` language can express,
against the same run scope — so anything richer than a JSON type (an email
shape, a range, one of three values) is a condition rather than a new type. That
is deliberate: widening the type list would be building a second, weaker
condition language beside the one already served and already implemented.

A rule with `"required": false` and no `type` asserts nothing at all, and is
**refused at write time** rather than passing silently.

#### Why there is no `invalid` route

Because `onError` already is one. Error edges **are** try/catch on this tier, and
a `valid` / `invalid` pair would be a second way to write the thing edges already
say. Wire `next` for the good path and `onError` for the bad one.

A `when` rule that cannot be *evaluated* — an incomparable operand, a bad regex —
is reported as a **broken rule** rather than as a different kind of failure, so
`mode: "all"` still tells you about the other four rules.

**Client equivalent:** none. In the browser you would wire Conditions and an
Expression; here the rules are declarative data, because a workflow definition is
deployable, agent-authored JSON running with admin authority.

---

### `filter`

Keeps only the array items that match a declarative condition.

| Param | Default | Description |
|---|---|---|
| `items` | `{"$path": "previous.items"}` | The array to work on. A value that is not an array is a step **failure**, not an empty list. |
| `condition` | — (required) | Kept when this is true. A declarative condition, not a value. |
| `itemKey` | `item` | Key the item is in scope under. |
| `indexKey` | `index` | Key the zero-based position is in scope under. |

**Routes:** `empty` (nothing matched) / `nonempty` (at least one item did).

**Output:** `{ items, count, dropped, total }` — `items` is the kept list, in its
original order.

```jsonc
{
  "id": "unpaid", "kind": "filter",
  "params": {
    "items": { "$path": "previous.orders" },
    "condition": { "left": { "$path": "item.status" }, "op": "neq", "right": "paid" }
  },
  "routes": { "nonempty": ["chase"], "empty": ["done"] }
}
```

`for-each` has had a `filter` param since WF-002 and still does. As a **step**
the filtered list is an output — recorded in the execution history, readable
downstream, and usable for something other than a per-item function call.

This is the **one array step with routes**, because it is the one that can change
whether the list is empty. Sorting, de-duplicating and splitting cannot, so ports
for it there would answer a question the previous step already knew.

A condition that cannot be evaluated on an item is a **loud step failure naming
the index**, not a silent drop.

**Client equivalent:** Array Filter, which runs a JavaScript predicate per item.
Here the predicate is declarative, for the reason nothing on this tier evaluates
a string.

---

### `sort`

Orders an array by a path inside each item.

| Param | Default | Description |
|---|---|---|
| `items` | `{"$path": "previous.items"}` | The array to order. |
| `by` | — | A dotted path **into each item** — `payment.total`, `createdAt`. Leave it empty to order the items themselves. |
| `order` | `ascending` | `ascending` or `descending`. |

**Output:** `{ items, count }` — a new array; the input is never reordered in
place.

```jsonc
{ "id": "oldestFirst", "kind": "sort",
  "params": { "items": { "$path": "previous.items" }, "by": "createdAt" },
  "next": ["batch"] }
```

Three properties, each chosen rather than inherited:

- **The order is the condition language's order.** The same comparison `gt` and
  `lt` use: numbers order numerically, numeric strings order numerically (so
  `"10"` is after `"9"`), ISO date strings order as instants, and two plain
  strings order lexicographically. Two orders in one layer would disagree at
  exactly the edges that matter.
- **The sort is stable.** Equal keys keep the order they arrived in.
- **An item with no sort key sorts LAST, in both directions.** Absence is not a
  value, so reversing the order must not move it.

Two items that cannot be ordered — a number against an object — **fail the
step**. Inventing an order there is how a report comes out wrong rather than
missing.

**Client equivalent:** Array Sort takes a JavaScript comparator. This takes a
path, and shares the condition language's ordering, so a sort and a condition can
never disagree about which value is larger.

---

### `deduplicate`

Drops repeated array items, compared by a path inside each item.

| Param | Default | Description |
|---|---|---|
| `items` | `{"$path": "previous.items"}` | The array to de-duplicate. |
| `by` | — | A dotted path **into each item** — `id`, `customer.email`. Leave it empty to compare whole items by value. |
| `keep` | `first` | Which of a repeated pair survives. Either way the survivor holds its **first** position. |

**Output:** `{ items, count, removed, keyless }`.

```jsonc
{ "id": "once", "kind": "deduplicate",
  "params": { "items": { "$path": "previous.items" }, "by": "customer.email" },
  "next": ["send"] }
```

Keys are compared **by value**, with object keys sorted first — so `{a:1,b:2}`
and `{b:2,a:1}` are one value and not two, which is what "the same data" means to
an author.

⚠️ **An item whose key is missing is always kept.** Absence is not a value
anywhere in this language, so it cannot be a duplicate — and bucketing every
key-less item together would silently delete every row the supplier forgot an id
for, which is precisely the data you most want when you go looking for what went
wrong. `keyless` in the output says how many there were.

**Client equivalent:** none. In the browser this is a Function node over an
array.

---

### `split`

Chunks an array into batches of a fixed size.

| Param | Default | Description |
|---|---|---|
| `items` | `{"$path": "previous.items"}` | The array to chunk. |
| `size` | — (required) | How many items go in each batch. A whole number of 1 or more; the last batch may be shorter. |
| `maxBatches` | `1000` | Hard cap. Exceeding it is a step **failure**, not a truncation. |

**Output:** `{ batches, count, size, total }` — `count` is how many batches,
`total` how many items.

```jsonc
{ "id": "batch", "kind": "split",
  "params": { "items": { "$path": "previous.items" }, "size": 50 },
  "next": ["sendBatches"] }
```

Then `for-each` over `previous.batches` with a function that takes a batch — the
shape a rate-limited API wants.

`size` may be written as a reference — `{"$path": "body.batchSize"}` — like
`wait`'s `duration`. It cannot be range-checked at write time (the value does not
exist yet), so a bad one is a loud step failure rather than a 400.

The cap is a failure and not a truncation for the same reason `for-each`'s
`maxIterations` is: silently producing the first thousand batches of a hundred
thousand is data loss that looks like success.

An empty list produces zero batches and succeeds. There are no `empty` /
`nonempty` routes here because a `for-each` over `previous.batches` already has
that pair, and the answer is the same one.

**Client equivalent:** none.

---

### `create-record`

Makes a new record in a table. P132 BWF-005: the four record steps are the
actions Bubble's backend workflows are made of, so a row made, changed, deleted
or found no longer needs a cloud function around one Record node.

| Param | Default | Description |
|---|---|---|
| `table` | — (required) | The table it acts on, by name. |
| `fields` | — (required) | `{ "<field>": <value> }`; each a literal, `{"$path"}` or formula. A date may be an ISO string and a link an id or a record: the step writes the form the column takes. |

**Output:** `{ record, id }` — the new row as the table holds it, and its id.

**Who it acts as.** The workflow's `ignorePrivacyRules` (ruling R5), on unless
set to `false`. On, the step reads and writes as the app, past the table's
rules, as a Record node inside a cloud function always has. Off, it acts as a
visitor (no run is for a signed-in person today, whatever started it), so the
table's rules for nobody signed in decide, and a refusal says the switch is off.

**Same path as everything else.** The record steps call the backend's own data
routes on loopback, so hooks, a field's rules and the change feed apply: a row a
step makes fires a db-change trigger, and the loop guard (`maxChangeDepth`, 1 by
default) keeps a workflow's own write from starting it again.

```jsonc
{ "id": "log", "kind": "create-record",
  "params": { "table": "Note", "fields": { "text": { "$path": "body.text" }, "plant": { "$path": "body.plant" } } } }
```

---

### `update-record`

Changes fields of one record.

| Param | Default | Description |
|---|---|---|
| `table` | — (required) | The table. |
| `record` | — (required) | Which record: an id, a link to it (`{"$path": "body.plant"}`), or a record a step found. |
| `fields` | — (required) | The fields to change; a field left out is left as it is. |

**Output:** `{ record, id }` — the row after the change. A record that does not
exist, or that the step may not change, is a step **failure**.

*When a plant is watered*, with no function:

```jsonc
{ "id": "mark", "kind": "update-record",
  "params": { "table": "Plant", "record": { "$path": "body.plant" },
              "fields": { "lastWatered": { "$path": "body.at" } } } }
```

---

### `delete-record`

Deletes one record.

| Param | Default | Description |
|---|---|---|
| `table` | — (required) | The table. |
| `record` | — (required) | Which record, as for `update-record`. |

**Output:** `{ deleted: true, id }`. A record that does not exist, or that the
step may not delete, is a step **failure**.

---

### `find-records`

Searches a table.

| Param | Default | Description |
|---|---|---|
| `table` | — (required) | The table. |
| `where` | none: every record | A list of `{ "field", "op", "value" }`, read "field op value". `op` is one of `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `in`, `notIn`, `exists`, `notExists`, `contains`, `startsWith`, `endsWith` (the condition language's names; served as the param's `enums`). |
| `match` | `all` | `all` or `any` of the conditions. |
| `sortBy` | — | A field to order by. |
| `order` | `ascending` | `ascending` or `descending`. |
| `limit` | 100 | 1 to 1000. 1 finds one. |

**Routes:** `empty` (nothing found) / `nonempty` (something was), as `filter`'s.

**Output:** `{ items, count, first }` — `first` is the first record, or null.

```jsonc
{ "id": "dry", "kind": "find-records",
  "params": { "table": "Plant", "where": [{ "field": "lastWatered", "op": "lt", "value": { "$fn": "add-to-date", "args": [{ "$fn": "now" }, -7, "days"] } }],
              "sortBy": "lastWatered", "limit": 50 },
  "routes": { "nonempty": ["remind"] } }
```

---

### `http-request`

*Call an API* (P132 BWF-006). Calls an outside service over HTTP and hands on
its answer. Use it instead of a cloud function whose only job is an HTTP
Request node.

| Param | Default | Description |
|---|---|---|
| `call` | — | The id of a **saved API call** (BWF-012, below). The step then needs no `url`: the saved call's settings are used. |
| `fill` | — | With `call`: `{ "<blank>": <value> }`, one entry per blank the saved call names. Every blank must be filled. |
| `method` | `GET` | `GET`, `POST`, `PUT`, `PATCH`, `DELETE` or `HEAD`. A `GET` or `HEAD` takes no `body`. |
| `url` | — (required, unless `call`) | The whole address, `https://` included. With values from the run, the `text` formula: `{"$fn": "text", "args": ["https://api.example.com/plants/", {"$path": "body.id"}]}`. |
| `query` | — | `{ "<name>": <value> }`, added as `?name=value`. |
| `headers` | — | `{ "<name>": <value> }`. Never a key: see Authentication. |
| `body` | — | What a `POST`, `PUT` or `PATCH` sends: `{ "<field>": <value> }` or any JSON. |
| `bodyType` | `json` | `json`, `form` (`a=1&b=2`) or `text`. |
| `authType` | `none` | `bearer` (`Authorization: Bearer <key>`), `header` (the key in header `authName`), `query` (the key in query parameter `authName`), `basic` (user `authUser`, password the key). |
| `authSecret` | — | The **name** of the Secret holding the key. |
| `authName` | — | For `header` / `query`: e.g. `X-API-Key`. |
| `authUser` | — | For `basic`. |
| `timeoutMs` | 30000 | At most 300000. No answer in time is a step **failure**. |
| `anyStatus` | `false` | Off: a status outside 200–299 **fails** the step, so `onError` handles it. On: every status is an answer. |
| retry group | 1 attempt | `maxAttempts`, `delayMs`, `backoffMultiplier`, `maxDelayMs`, `jitter`, `retryOnStatus`: the same policy as `call-function`'s, off unless `maxAttempts` is 2 or more. |

**Output:** `{ status, ok, headers, body }` — `body` parsed when it is JSON.
With retries on, also `attempts` and `retried`.

**A key is never in the file.** The step stores the Secret's name; the value is
read when the step runs and is not in the run's record (it is cut out of the
answer too, if the API echoes it). Write-time validation refuses a header or
query parameter named like a credential (`Authorization`, `X-API-Key`,
`api_key`, `token`…) with a typed value, and any literal shaped like a known key
(`sk-…`, `AKIA…`, `ghp_…`, a JWT), with the sentence that moves it to Secrets.

**Where it may call.** Not loopback, link-local (the cloud metadata address
`169.254.169.254`) or private network ranges, checked on the connection itself
and on every redirect, so a name that resolves to one is refused too. A backend
started with `--allow-private-http` (or `NODEGX_ALLOW_PRIVATE_HTTP=1`) may, for
calling a service on your own machine while developing.

```jsonc
{ "id": "weather", "kind": "http-request",
  "params": { "url": "https://api.open-meteo.com/v1/forecast",
              "query": { "latitude": 48.85, "longitude": 2.35, "current": "temperature_2m" } },
  "next": ["save"] }
{ "id": "post", "kind": "http-request",
  "params": { "method": "POST", "url": "https://api.example.com/v1/messages",
              "body": { "text": { "$path": "body.message" } },
              "authType": "bearer", "authSecret": "EXAMPLE_API_KEY" },
  "onError": ["tellSomeone"] }
```

#### Saved API calls

*Saved API calls* (P132 BWF-012, ruling R7). A call used in more than one
workflow is set up **once**, named, and kept in the project's
`nodegx.automations.json` beside the workflows, in a list called `apiCalls`
(on a backend: `GET /admin/api-calls`, `PUT` / `DELETE /admin/api-calls/:id`,
and `apiCalls` in the MCP's `list_backend_workflows`). It holds what a *Call an
API* step holds (address, method, query, headers, body, authentication by a
Secret's **name**, never a key) and the **blanks** a workflow fills, each
written in its settings as `{"$path": "fill.<blank>"}`:

```jsonc
// in nodegx.automations.json, "apiCalls": [ … ]
{ "id": "weather", "name": "The weather in a city",
  "params": { "url": "https://api.example.com/v1/forecast",
              "query": { "city": { "$path": "fill.city" }, "units": "metric" },
              "authType": "header", "authName": "X-API-Key", "authSecret": "WEATHER_KEY" },
  "blanks": [{ "name": "city", "type": "text", "example": "Paris" }] }
```

A step uses it by its id and fills its blanks, and copies none of its settings:

```jsonc
{ "id": "ask", "kind": "http-request",
  "params": { "call": "weather", "fill": { "city": { "$path": "body.city" } } } }
```

- The saved call is read **when the step runs**, so changing it (its address,
  its key's Secret) changes every workflow that uses it, with no edit to any.
- A saved call reads only its blanks: a `{"$path": "body.…"}` in one is refused,
  because it would mean something different in each workflow.
- Any other setting the step gives is its own and wins (`timeoutMs`, say);
  `query` and `headers` are merged with the call's by name.
- Refused when the workflow is saved: an unknown `call`, a blank left out of
  `fill`, a `fill` entry for no blank. Refused on the call: a delete while a
  workflow uses it, or a new blank its workflows do not fill (both name them).
- The catalog says a backend has them: `savedCalls: true` (catalog 1.10.0).

---

### `send-email`

*Send an email* (P132 BWF-007). Sends one email through the backend's own email
settings (the backend manager's Email page), the same mailer the Send Email node
uses. Use it instead of a cloud function whose only job is a Send Email node.

| Param | Default | Description |
|---|---|---|
| `to` | — (required) | One address, several separated by commas, or a list from the run (texts, or records with an `email` field). One email to all of them, at most 50. |
| `subject` | — (required) | The subject line. Values from the run: the `text` formula. |
| `body` | `""` | The words. Values from the run: `text`; a list of them: `join` over `pick`. |
| `bodyFormat` | `text` | `text`, or `html` (simple HTML; a plain-text copy is made from it and sent with it). |
| `replyTo` | — | Where an answer goes, when it is not the backend's "from" address. |

**Output:** `{ sent, messageId, to }` — `messageId` the mail server's id (or
`null`), `to` the addresses it went to.

**Setting up email is the person's.** The SMTP server, its user and its password
are set on the backend manager's Email page; none of them is ever in the step.
With none set, the step **fails** with the sentence that says where to set it,
so `onError` can catch it. A failed send is tried once more before it fails.

**A test run sends.** The email arrives; Studio says who it is about to write
to before the first test that sends one.

```jsonc
{ "id": "find", "kind": "find-records",
  "params": { "table": "Plant", "where": [{ "field": "needsWater", "op": "eq", "value": true }] },
  "next": ["tell"] }
{ "id": "tell", "kind": "send-email",
  "params": { "to": "gardener@example.com",
              "subject": "Plants that need water today",
              "body": { "$fn": "join", "args": [{ "$fn": "pick", "args": [{ "$path": "upstream.find.items" }, "name"] }, "\n"] } } }
```

---

### `run-workflow`

*Run a workflow* (P132 BWF-013, ruling R6). Runs another workflow, a
**reusable piece**, with values handed in, and hands on what it answers. A
piece is an ordinary workflow, usually one no trigger starts, ending in a
`return`. Use it when the same steps are wanted in more than one workflow,
instead of copying them: a change to the piece reaches every workflow that runs it.

| Param | Default | Description |
|---|---|---|
| `workflow` | — (required) | The id of the workflow to run. It may not be the workflow the step is in, directly or through others. |
| `send` | `{}` | Named values handed to the piece, `{ "<name>": <value> }`, each a literal, `{"$path"}` or a formula. The piece reads them as `body.<name>`. |

**Output:** `{ result, run }` — `result` what the piece answered (its `return`
value, else its last step's output), `run` the piece's own run id.

**The piece's run is its own.** It has its own record, which names the run and
the step that started it (`parentExecutionId`, `parentWorkflowId`,
`parentStepId`, `pieceDepth` in its metadata). A test run's piece is marked as
a test too, and a piece run by a run the app started (a schedule, a row change,
Studio) counts as the app.

**A failing piece fails the step**, with the piece's name and its own reason
(`the piece "Always fails" failed at its step "Say no": …`), so the step's
`onError` route applies. Cancelling the run cancels the piece's.

**Rings are refused when a workflow is saved**, naming them: `"a" runs "b",
which runs "a" again`, or `"loop" runs itself`. A run more than 8 pieces deep is
refused when it would start (a guard for a ring that reached the disk another
way). A piece that does not exist yet is allowed, with a warning, so the piece
can be written after the workflow that runs it; the step fails, naming it, if it
runs first.

```jsonc
// the piece: no trigger starts it
{ "id": "how-thirsty", "name": "How thirsty", "entry": "say",
  "steps": [{ "id": "say", "kind": "return",
              "params": { "value": { "$fn": "text", "args": [{ "$path": "body.plant" }, " is thirsty"] } } }] }
// a workflow that runs it
{ "id": "ask", "kind": "run-workflow",
  "params": { "workflow": "how-thirsty", "send": { "plant": { "$path": "upstream.find.first.name" } } },
  "next": ["tell"] }
// later steps read upstream.ask.result
```

---

### `stop`

Ends this path deliberately.

| Param | Default | Description |
|---|---|---|
| `message` | `Workflow stopped` | Recorded as the step error message. |
| `isError` | `true` | `true`: fail the step (routed via `onError`, or halt). `false`: succeed but take **no** outgoing edges. |

```jsonc
{ "id": "guard", "kind": "stop", "params": { "message": "Order has no lines" }, "onError": ["notifyBadOrder"] }
```

A non-error stop takes no edges **at all**, not even `next`; everything
downstream is recorded `skipped`, so "this path ended on purpose" is visible in
the execution record rather than inferred.

---

### `return`

Ends this path **and** sets the value the run answers with.

| Param | Default | Description |
|---|---|---|
| `value` | the upstream step's output | What the run returns: a literal, or `{"$path": "…"}` into any predecessor. |

**Routes:** none — it ends its path like a non-error `stop`. A `return` with a
`next` edge is refused when you save the workflow.

```jsonc
{
  "id": "answer", "kind": "return",
  "params": { "value": { "orderId": { "$path": "previous.result.id" }, "ok": true } }
}
```

#### The Response node's rhyme

A cloud function's graph ends at a **Response** node; a workflow's path ends at
a **Return** step. They mean the same thing one tier apart — *this is the value
that leaves* — which is why the workflow layer does not invent a second word for
it. The difference is direction: Response answers a request it was handed;
Return sets the **run result**, and whether anyone is listening depends on how
the run started.

Who actually receives it:

| Started by | Gets the returned value? |
|---|---|
| A **webhook** trigger with `responseMode: "sync"` | Yes — it *is* the response body. |
| A **webhook** trigger in `async` mode (the default) | No — `{executionId, status}`. The value is on the execution record. |
| `POST /admin/workflow-defs/<id>/run` | Yes, as `run.output`. |
| A **schedule** or **db-change** trigger | Nobody is listening. Not an error; the value is still recorded. |

See [Triggers → Answering the caller](./TRIGGERS.md#answering-the-caller-responsemode).

#### Without one

A workflow with no `return` step answers with **whichever step finished last** —
which is what every workflow did before this kind existed, and is unchanged. On
a straight line that is obvious; through a branch, or a `for-each` with
concurrency, it is not something you can read off the canvas. That is the whole
argument for writing it down.

#### Two of them

**Two Return steps is normal** — a success path and an error path, one on each
branch — and is *not* validated as a mistake. Only one of them runs, so only one
of them answers.

If two both *run* (a parallel merge), the **first wins**, and the execution
record carries `returnConflict` naming both. Recorded rather than resolved
silently: two live Returns is usually a graph that means something the author
did not intend, and a value chosen by scheduling order should never look
deliberate.

**Client equivalent:** the cloud function **Response** node.

---

### `wait`

Pauses the run.

| Param | Default | Description |
|---|---|---|
| `duration` | — (required) | How long, in `unit`s. Must be > 0. |
| `unit` | `milliseconds` | `milliseconds`, `seconds`, `minutes`, `hours`, `days`. |

**Output:** `{ waitedMs }`.

```jsonc
{ "id": "cooldown", "kind": "wait", "params": { "duration": 2, "unit": "seconds" }, "next": ["nextPage"] }
```

#### Waiting on a server is not waiting in a browser

In the browser a Timer is nearly free. Here it depends on how long the wait is
(P142):

- **A wait of a minute or more ends the run.** The run is recorded `waiting`
  ("waiting until 10 Jan 2027, 09:00 UTC" in the dashboard and the MCP), keeps
  its place in a checkpoint (beside the run history, never in the app's data) and holds no
  concurrency slot and no process. When the time comes the service wakes it (a
  timer on Node, the Durable Object's alarm on Cloudflare) and the run carries on
  in its own record, with the payload and caller it started with. A restart or an
  idle Worker in between loses nothing.
- **A shorter wait is held.** It is a real pending timer in the running service,
  and a held run **holds a concurrency slot** for it: with the default cap of `1`,
  a 30-second wait means every other run of that workflow queues for 30 seconds.
  If the service restarts during it, the run carries on from the wait (a wait
  changes nothing outside the run, so it is simply waited again).
- **The cap is 365 days**, enforced when you *save* the workflow rather than at
  3am in production. For anything that repeats, or that is really "every Monday",
  use a **[schedule trigger](./TRIGGERS.md)**: a persisted cron is the right shape
  for it.
- **Inside a reusable piece** (a workflow another runs with `run-workflow`), and on
  an engine that keeps no checkpoints, every wait is held, so there the old
  24h cap still applies.
- A workflow's `timeout` counts running time only: the time a run spends waiting
  is not counted against it.

Cancelling the run (`POST /admin/workflow-runs/:executionId/cancel`, the
dashboard's *Cancel the run*, or the MCP's `cancel_backend_workflow_run`) ends a wait immediately,
held or not; so does tripping a per-step timeout on a held one.

**Client equivalent:** the `Timer` node (displayName "Delay"); `duration` matches.

---

### `wait-until`

Waits until a target instant.

| Param | Required | Description |
|---|---|---|
| `target` | yes | ISO-8601 string, epoch milliseconds, or a `$path` resolving to either. |

**Routes:** `done`, `skipped`. **Output:** `{ waitedMs, skipped, target }`.

```jsonc
{
  "id": "embargo", "kind": "wait-until",
  "params": { "target": { "$path": "previous.publishAt" } },
  "routes": { "done": ["publish"], "skipped": ["publishNow"] }
}
```

A target already in the past takes `skipped` immediately — that is a normal
outcome, not an error. An **unparseable** target is a step failure: degrading a
typo to a zero wait would quietly stop honouring the embargo. Same rules as
`wait`: a target a minute or more away ends the run until then, the 365-day cap,
and cancellation.

---

### `propose`

**Ask a person** (P139). Writes a proposal — what the app would do, why, and the
values it would do it with — and **ends the run** until a person approves, edits
or rejects it. The decision carries the run on from here. Put it before any step
that sends, spends, publishes or changes something on someone's behalf, with the
acting step on its `approved` route (the canon's rule 7).

| Param | Required | Description |
|---|---|---|
| `title` | yes | The sentence a person reads in the inbox: "Email Mrs Patel her reminder". A `$path` or formula is allowed. |
| `reason` | no | Why, when it helps the person decide. |
| `values` | yes | The named values the rest of the run uses: `{ "to": {"$path": "body.email"}, "date": "…" }`. |
| `deciders` | no | The roles whose members may decide. Default `["approver"]`, the built-in role that decides without being an admin. A full admin may always decide. |
| `editable` | no | The value names a person may change before approving. Absent: all of them; `[]`: none. |

**Routes:** `approved`, `rejected` (not `next`: a step on `next` would run whatever
the person decided, so `next` is refused at write time).

**Output.** While waiting: `{ proposalId, status: "waiting" }`, and the run ends
there, recorded **waiting**. Once decided, in the run that finishes it:
`{ proposalId, decision, values, proposed, edited, note?, decidedBy, decidedAt }`,
where `values` are the decided values. The steps after it read them as
`previous.values.<name>` (or `upstream.<stepId>.values.<name>` further on).

```jsonc
{
  "id": "ask", "kind": "propose",
  "params": {
    "title": "Email the reminder",
    "values": { "to": { "$path": "body.email" }, "date": { "$path": "body.date" } },
    "editable": ["date"]
  },
  "routes": { "approved": ["send"], "rejected": ["note"] }
}
```

#### Nothing waits in memory

Unlike `wait`, a `propose` step holds no concurrency slot and no process. The
proposal row (the system table `_Proposal`, in the same store as the records)
keeps the run's continuation: the definition it started with, the payload and
every earlier step's output. A restart, a deploy or an idle Worker loses nothing.
The decision (`POST /proposals/:id/decide`, from the dashboard's *Waiting for you*,
the kit or the MCP) starts a new run that skips the steps already done and
carries on from here; its record names the run it finishes (`resumedFrom`).

- **The definition it started with.** A decision finishes the version that
  proposed, even if the workflow was edited since.
- **Who decides.** A person in one of `deciders`, or a full admin. An API key
  decides only when it acts as such a person and was made with *It may approve
  requests* ticked. Whoever asked may read how it stands, and nothing more. The
  decision keeps the decider's name as it was then. A read-only
  admin sees proposals and decides none; anyone else is refused, and the refusal
  is in the audit trail (`proposal.decide`) like the decision.
- **Not inside a reusable piece.** The run that started a piece waits for it in
  memory, so a `propose` step in a piece fails, saying to put it in the caller.
- **A called workflow finishes as the person who called it, as they are when the
  decision is made.** Their account and their roles are read again, and the run is
  given a short sign-in of its own; none is stored with the proposal. If the
  account was closed, or they may no longer call the workflow, nothing runs and
  the proposal says why (`resumeError`). If a table's rules refuse them now, the
  run stops at that step and the proposal's `outcome` says so. A run that pauses
  on a long wait, or is carried on after a restart, is checked the same way.
- What came of the decided run is kept on the proposal: `outcome.status` is
  `done` (with `result`), `failed` (with `said`), `waiting-until` or
  `waiting-for-approval`.

---

## A worked example

Webhook → validate → branch on value → charge with a retry policy → notify, with an error
route throughout:

```jsonc
{
  "version": 1,
  "id": "order-pipeline",
  "name": "Order pipeline",
  "entry": "validate",
  "concurrency": 2,
  "stepTimeoutMs": 30000,
  "steps": [
    { "id": "validate", "kind": "call-function", "ref": "validateOrder",
      "next": ["isLarge"], "onError": ["alertOps"] },

    { "id": "isLarge", "kind": "branch",
      "params": { "condition": { "left": { "$path": "previous.total" }, "op": "gt", "right": 100 } },
      "routes": { "ontrue": ["manualReview"], "onfalse": ["charge"] } },

    { "id": "manualReview", "kind": "call-function", "ref": "queueForReview", "next": ["join"] },

    // `previous` here is the branch's `{result, isfalse}`, so the amount comes
    // from the validate step by id — the case `previous` cannot express.
    { "id": "charge", "kind": "call-function", "ref": "chargeCard",
      "params": { "amount": { "$path": "upstream.validate.total" },
                  "maxAttempts": 4, "delayMs": 500, "retryOnStatus": [429, 502, 503] },
      "next": ["join"], "onError": ["alertOps"] },

    { "id": "join", "kind": "merge", "params": { "mode": "any" }, "next": ["receipt"] },

    { "id": "receipt", "kind": "call-function", "ref": "sendReceipt" },

    { "id": "alertOps", "kind": "call-function", "ref": "alertOps" }
  ]
}
```

Point a [webhook trigger](./TRIGGERS.md) at it with
`target: { kind: "workflow", name: "order-pipeline" }`.

---

## Validation

Definitions are validated **strictly on write and on load**. A definition that
could not possibly run is rejected with HTTP 400 naming every problem, and an
invalid file on disk makes the backend **refuse to start**.

Checked: unique step ids; a real `entry`; every `next` / `onError` / `routes`
target exists; the graph is acyclic; the kind is known; `ref` is present exactly
where it belongs; conditions are well-formed; switch cases are unambiguous,
unique and not named `default`; route names are valid for the kind; numeric
params are in range; and a `wait` is inside the 365-day cap.

**Step references are checked too.** A `{"$path": "upstream.<stepId>…"}` is a
**400 naming the step** when:

- the step **does not exist** in this workflow — that is a typo, not a runtime
  possibility, and
- the step is **not upstream** of the one referencing it — topological order
  means it cannot have produced output by the time this step runs.

A path *into* an upstream step's output is allowed silently. The engine cannot
know what shape a cloud function returns, so `upstream.save.whatever.it.returns`
is between you and your function; if it resolves to nothing you get `undefined`,
which is what the payload has always done.

Nothing here checks `previous.…` or a payload key against a shape — there isn't
one to check against.

---

## Related

- [WF-001 semantics](../../dev-docs/tasks-archive/phase-19-cloud-workflows/WF-001-SEMANTICS.md) — ordering, cancellation, timeouts, durability, concurrency
- [Triggers](./TRIGGERS.md) — what starts a workflow
- [Backend services](./BACKEND-SERVICES.md) — the service these run in
