# @nodegx/mcp — NodeGX MCP Server

<!-- canon: What NodeGX is for -->
Your AI coder can already build you a whole app. Every app has a backend behind it. That's the part that keeps the
records, signs people in and sends the reminder email the night before. Your AI coder often chooses one for you without
showing it to you.

<!-- canon: What NodeGX is for -->
NodeGX is a backend you can see and change. It comes with a back office. That's where you check orders, answer requests
and change prices. It goes online free, on your own Cloudflare account.

This package is the [Model Context Protocol](https://modelcontextprotocol.io) server your AI coder builds NodeGX
apps with: it opens, reads, authors and validates a project's files (no editor process, no whole-project context)
and shows the person Studio and the part to decide inside the conversation.

The design goal (Phase 13, Gate G1): *an agent can author a correct new page
having read only that page's parent, the relevant slice of the node catalog,
and the validator's feedback — never the entire project.*

## Install

The simplest start is `npm create nodegx my-apps`. It writes `my-apps/.mcp.json`, which tells Claude Code to start this
server when you run `claude` in the folder, beside short `CLAUDE.md` / `AGENTS.md` notes and the NodeGX skills.

Any other MCP client can start the server itself over stdio:

```bash
npx -y @nodegx/mcp --allow-writes
```

With no project folder the server starts in bootstrap mode (below). Put a project folder before `--allow-writes` to
serve that project. The rest of this README runs the server from a checkout of the NodeGX repository, where the same
server is `node <path-to>/noodl-mcp.cjs`.

## Quick start

**The easiest way to get this right is not to type it.** NodeGX's
**Settings → Editor → Connect an AI agent** has a Copy button that emits the command below with
your installation's path and your open project's path already filled in, and a per-project server
name (MCP-001). Everything here is the same thing, written out.

There is no URL and nothing to start: this is a **stdio** server that your MCP client spawns
itself. Point it at a project directory and it serves that project.

**With no project directory it still starts** (BST-001), in *bootstrap mode*: `list_projects`,
`create_project`, `list_examples`, `get_example` and nothing else. That is the mode for a machine
that has no projects yet — the agent finds what is already there, or scopes one with you and
creates it, and you then register a server against that directory. See
[Bootstrap mode](#bootstrap-mode-no-project-yet) below.

### Client configuration

Claude Code:

```bash
claude mcp add --scope user nodegx-<project-slug> -- node <path-to>/noodl-mcp.cjs <project-dir> --allow-writes
```

Two details that are not decoration:

- **`nodegx-<project-slug>`, not `nodegx`.** The server is bound to the project path in argv at
  spawn time and never rebinds, so one registration is one project. A fixed name means the second
  project you add silently replaces the first. The editor slugs the project **directory basename**
  for this.
- **`--scope user`.** `claude mcp add` defaults to `local`, which ties the registration to the
  directory you happened to run it in — from anywhere else it looks as though it vanished.

Generic MCP host config, for clients that are not Claude Code:

```json
{
  "mcpServers": {
    "nodegx-<project-slug>": {
      "command": "node",
      "args": ["<path-to>/noodl-mcp.cjs", "<project-dir>", "--allow-writes"]
    }
  }
}
```

Drop `--allow-writes` for a read-only server.

### Bootstrap mode (no project yet)

```bash
claude mcp add --scope user nodegx-bootstrap -- node <path-to>/noodl-mcp.cjs --allow-writes
```

Omit the project directory and the server starts anyway, advertising seven tools:

| Tool | |
|---|---|
| `list_projects` | The NodeGX projects this machine has opened, read from the launcher's own recent-projects list and never written to. **Call this first** when the user talks about their app as something that already exists |
| `open_project` | Bind this server to a project `list_projects` reported; its tools arrive in the same conversation |
| `create_project` | Scope an app in conversation, then write the project, its `docs/` and a build plan that is returned but not run |
| `list_examples`, `get_example` | What a NodeGX graph actually looks like, without needing a project to read |
| `find_tools`, `call_tool` | Find a tool that is not advertised yet, or call one by name (for a client that does not refresh its tool list) |

Everything else — reading components, authoring, validation, rendering, the backend — is **absent
from `tools/list`**, not present-and-erroring, because a model calls what it is shown.

⚠️ **`--allow-writes` is required in this mode**, and the server refuses to start without it:
`create_project` is a write, and with no project there is nothing to read, so a read-only bootstrap
server would start, appear connected, and be unable to do the one thing it exists for.

**Creating or opening a project binds this server to it.** Its tools arrive in the same conversation
(`notifications/tools/list_changed`), with no second registration and no restart. A server binds once: a second
`create_project` or `open_project` leaves it on the first project, and says so.

### Where the bundle is

Shipped inside the app by MCP-002:

```
macOS     /Applications/NodeGX.app/Contents/Resources/noodl-mcp/noodl-mcp.cjs
Windows   %LOCALAPPDATA%\Programs\NodeGX\resources\noodl-mcp\noodl-mcp.cjs
Linux     /opt/NodeGX/resources/noodl-mcp/noodl-mcp.cjs   (deb)
```

A Linux AppImage mounts itself at a different path on every launch, so there is no fixed answer
there — take the path from the settings section, which asks the running app.

### Contributors, working in a checkout

```bash
# build both MCP bundles once
npm run build:sidecars

# read-only (default)
node packages/noodl-mcp/dist/noodl-mcp.cjs /path/to/project

# with authoring tools
node packages/noodl-mcp/dist/noodl-mcp.cjs /path/to/project --allow-writes
```

The `dist/noodl-mcp.cjs` bundle is self-contained (format engines and the
enriched node catalog are compiled in) — only Node ≥ 18 is required.

### The project has to be v2

The target must be a **v2 project directory** (`nodegx.project.json` /
`components/_registry.json`). Legacy monolithic `project.json` projects are
detected and refused with a pointer to the editor's migration — and the settings
section performs the same check before it offers you a command, so a legacy
project is a message on screen rather than a spawn failure in your terminal.

## Component identity

| Form | Example | Where |
|------|---------|-------|
| `path` | `Pages/Home` | canonical tool identifier, registry keys, directories |
| `legacyName` | `/Pages/Home` | `component.json`'s `path` field; **the `type` of a node that instantiates the component** |

Every tool accepts either form; responses carry both.

## Argument names

Responses are camelCase (`planId`, `visualRoots`). Arguments are mostly snake_case (`plan_id`, `visual_roots`), and
the backend tools' are camelCase (`roleName`). Either spelling of a top-level argument is accepted: a key that differs
from the declared one only in case and underscores is taken as that key, so a response field can be sent straight back
(`planId` as `plan_id`, `visualRoots` as `visual_roots`, `role_name` as `roleName`). A call that sends both spellings
is refused for the extra one. `create_plan` also answers `plan_id`, and each of its operations carries
`submittedIndex`: the list comes back sorted by kind (creates, updates, docs), and `op-N` is always the Nth operation
you sent. An update inside a plan can be staged as `update_component`'s `operations` instead of the full graph (a
create still needs the full graph), and `update_node` takes `parameters` inside `set` as well as beside it.
(P84 FLD-014, GitHub #43.)

## The honesty number

The honesty number is the share of an app's nodes whose behaviour is specced and graded (known) against the nodes that hold code nobody has checked: Function, Script, Expression and Visual Function nodes, and kit nodes with no spec (script). It is known ÷ (known + script), counted by node instance; component instances are counted inside their component, and a shipped node still waiting for its spec is reported apart as unspecced. It is not a quality score: a Function written on purpose is still script. It says how much of the app can be explained without reading code, and the script list says which parts cannot.

Every project carries it, however low (P111 SEE-001): `get_project_info` returns `honesty` (the number, its counts, the
same figure weighed by script lines, the script node types and the components with the most script), `get_component`
returns the component's number and its script nodes by id, every `create_component` / `update_component` result says
the component's number and the project's after the write, and `render_report` adds a `HONESTY —` section. The rule is
defined once, in `@nodegx/node-spec`'s `src/honesty.ts`; this paragraph is its `HONESTY_SENTENCE`, word for word.

## Tools

### Read (always available)

| Tool | Purpose |
|------|---------|
| `get_project_info` | Metadata, settings, root component, routes, style names, stats, server mode. Call first. |
| `list_components` | Registry rows (path, legacyName, type, counts). Filters: `type`, `path_prefix`. |
| `get_component` | Full graph of one component + `revision` token. `include_usages` lists instantiations. |
| `search_project` | Locate nodes by `node_type` and/or `text` across components without reading graphs. |
| `explain_component` | Structured description: visual tree, logic nodes, data flow, component refs. |
| `list_node_types` | Compact catalog rows with one-line summaries. Filters: `category`, `query`, `visual_only`. |
| `get_node_type` | Full enriched entries (ports + semantics, whenToUse, runtime behavior, example ids) for up to 8 named types. |
| `list_examples` / `get_example` | Browse and fetch validated example graph fragments. |
| `validate_component` / `validate_project` | SUB-006 semantic diagnostics on demand (`strict` promotes unknown types to errors). |
| `drive_page` | P109 ISL-021 (deferred, `explore` group) — render the project from disk in a headless browser and run a step list on it (each call a fresh browser): `tap`, `type` (appends; `replace` types over; a field's placeholder is a target), `key`, `wait_for`, `read` (text, an app Variable, localStorage, the URL, an expression; with `expect`), `navigate`, `viewport`, `screenshot`, `seed_storage` (pairs, or an `edit` of a saved value in place; written again at the next load before the app runs, so the app's own save cannot overwrite it), `clear_storage`, `stub_route` (answers a path with canned JSON or text; stubs at the head of the list meet the page's first load; `read: {stub}` gives hits and the last body). One row per step and a PASSED/FAILED headline; a tap is a real pointer press, refused when something covers the target (naming what a finger would hit); the first failing step stops the run. Reports whether the page was visible and had WebGL2. Runner: `scripts/devtools/drive-steps.js`, beside the render harness (`NODEGX_DRIVE_CLI` overrides). |
| `list_projects` | BST-006 — the NodeGX projects this machine has opened, from the launcher's own list (read, never written). Legacy ones are marked rather than dropped; directories that no longer exist are counted, not listed. Resident in [bootstrap mode](#bootstrap-mode-no-project-yet); deferred to the `project` group when a project is bound, because a bound server cannot be repointed. |

### Backend permissions — read (always available)

Unlike every other tool, these talk to a **running** `nodegx-backend` over HTTP
(discovered under `~/.noodl/backends/`, admin credential read from the backend's
own `secrets.json`). See [BAK-003](../../docs/runtime/BACKEND-ACCESS-CONTROL.md).

| Tool | Purpose |
|------|---------|
| `list_backends` | Configured local backends: id, name, port, reachable, whether the admin credential is present. |
| `list_backend_processes` | What is actually running, from the durable spawn records (AAQ-011/F13): pid, port, which spawner owns it (this server or the editor), and whether that owner is still alive. `reap: true` also stops the ones no live owner claims. |
| `get_backend_permissions` | Full access-control config: CLPs, creator-owns, function/file rules, whether enforcement is active. |
| `list_backend_roles` / `list_backend_api_keys` | Roles + members; keys (names, scopes, status — never secrets). |
| `check_backend_access` | Server-side dry run: does a hypothetical principal get `find`/`get`/… on a collection, or call a function? Names the deciding rule. Verify a change took effect without a live session. |
| `get_backend_ops_config` | Operational config (BAK-009): rate-limit policy per route class, trusted proxies, log level, CORS origins, audit retention, metrics. Read this when a call comes back 429 — it says which class the route is in and what its budget is. |
| `query_backend_audit` | The privileged-action trail: permission/role/key edits, schema changes, backups and restores, config edits, admin logins and failures — with actor, origin, outcome, and the request id that ties each to the access log. |

### Author + backend permissions — write (only with `--allow-writes`)

| Tool | Purpose |
|------|---------|
| `create_project` | AIX-012 — a whole new project at a directory you name, from a scope you agreed with your user: the v2 skeleton, `docs/` (BRIEF, ARCHITECTURE, CONVENTIONS, and the initial-scope decision record) and a build plan that is **returned but not run**. Takes no store — the directory it writes is by definition not the one this server is pointed at — which is what makes it the point of [bootstrap mode](#bootstrap-mode-no-project-yet). |
| `create_component` | New component from nodes/connections. Validated before writing. |
| `update_component` | One component change: full `set` replacement **or** a batch of `operations` (`add_node`, `update_node`, `remove_node`, `add_connection`, `remove_connection`, `set_visual_roots`, `set_ports`, `set_component_info`). Supports `if_revision`. |
| `delete_component` | Refuses while referenced (lists usages) unless `force`. |
| `set_project_settings` | P109 ISL-016 (deferred, `project` group) — the app's `name`, its project settings (`htmlTitle`, `navigationPathType`, `bodyScroll`, `headCode`, the two Repeater switches) and its `home`: the component the project starts from, resolved as the editor's "Make home" resolves it (its first top-level visual node that is not a Page). **Overwrites** and answers `was` → `now` per field; an unknown setting or a component with no visual root is refused by name and nothing is written; a request that changes nothing writes nothing. `get_project_info.rootComponent` reads the home from `rootNodeId`, as the editor does. |
| `create_plan` / `stage_plan_operation` / `apply_plan` / `discard_plan` | AIX-011 project-scope staging: declare a multi-component change as an ordered plan (creates before the updates that use them), stage each operation's graph **in memory** — validated against the project *plus* the plan's other staged operations, so an update may instantiate a sibling create — then `apply_plan` writes the complete set at once. Skips are the explicit partial apply and must be dependency-closed; discarding (or never applying) leaves the project byte-identical. Doc operations are plannable but refuse to apply until the project-docs write path (AIX-009) lands. Plans live in the server process. |
| `provision_backend` / `stop_backend` | AAQ-011/F13 — **create, start and bind a backend for this project**, pre-seeding the collections you name, so an external agent can build a full-stack app end to end. Reuses this project's backend of the same name rather than making a second, adopts it if already running, and refuses (changing nothing) if the project already points elsewhere. ⚠️ The one effect here that is not undoable, which is why it is a tool of its own and not a plan operation: `apply_plan` promises all-or-nothing, and a running process and a created database are neither. Lifecycle: the backend carries `--parent-pid`, the owner heartbeats a durable record, and a `noodl-mcp` that is killed outright has its backends reaped by the next one to start. |
| `set_collection_permissions` / `reset_collection_permissions` | Lock/open a collection (per-op rules + creator-owns), or revert to defaults. Rejected with the reason on a malformed rule or a system collection. |
| `create_backend_role` / `delete_backend_role` / `assign_role_user` | Manage roles and membership (`assign_role_user` with `remove: true` revokes). |
| `create_backend_api_key` / `revoke_backend_api_key` | Issue a scoped key (secret returned once) or revoke one. |

**Write policy.** Every write is validated first — JSON-schema structure, then
the semantic validator with unknown node types promoted to errors (pass
`allow_unknown_types: true` for module-provided nodes). New errors reject the
write with diagnostics that carry a `suggestion` and valid `alternatives`;
nothing is written on rejection. Warnings are written and reported.
Pre-existing errors in a component never block editing it ("don't make it
worse" gate).

**Concurrency.** Optimistic: pass the `revision` from `get_component` as
`if_revision` to fail cleanly on drift; the server additionally re-stats files
before writing and refuses if anything changed since it read them. Writes are
atomic (temp file + rename). This is conflict *detection*, not locking — keep
projects under git and avoid pointing an editor and a writing agent at the
same component simultaneously.

## Example session

Goal: *add a Settings page with a back button, linked from Home.*

```
→ get_project_info                       {}
← { name: "Demo App", rootComponent: { path: "App" }, mode: "read-write", … }

→ list_components                        { "type": "page" }
← { components: [ { path: "Pages/Home", legacyName: "/Pages/Home", … } ] }

→ get_component                          { "path": "Pages/Home" }
← { revision: "a4a9260622c4", nodes: [ …Page → Group → Text/Button…,
    { id: "nav", type: "RouterNavigate" } ], connections: [ btn.onClick → nav.navigate ] }

→ get_node_type                          { "type_names": ["Page", "RouterNavigate", "net.noodl.controls.button"] }
← ports with semantics, whenToUse, example ids

→ create_component
  { "path": "Pages/Settings",
    "nodes": [
      { "id": "page",   "type": "Page",  "parameters": { "title": "Settings" } },
      { "id": "layout", "type": "Group", "parent": "page" },
      { "id": "title",  "type": "Text",  "parent": "layout", "parameters": { "text": "Settings" } },
      { "id": "back",   "type": "net.noodl.controls.button", "parent": "layout", "parameters": { "label": "Back" } },
      { "id": "nav",    "type": "RouterNavigate", "parameters": { "target": "/Pages/Home" } } ],
    "connections": [ { "fromId": "back", "fromProperty": "onClick", "toId": "nav", "toProperty": "navigate" } ] }
← { created: "Pages/Settings", legacyName: "/Pages/Settings", revision: "…",
    validation: { summary: { errors: 0, warnings: 0 } } }

→ update_component                       (wire Home → Settings; one reviewable batch)
  { "path": "Pages/Home", "if_revision": "a4a9260622c4",
    "operations": [
      { "op": "add_node", "node": { "id": "settingsBtn", "type": "net.noodl.controls.button",
          "parent": "layout", "parameters": { "label": "Settings" } } },
      { "op": "add_node", "node": { "id": "navSettings", "type": "RouterNavigate",
          "parameters": { "target": "/Pages/Settings" } } },
      { "op": "add_connection", "connection": { "fromId": "settingsBtn",
          "fromProperty": "onClick", "toId": "navSettings", "toProperty": "navigate" } } ] }
← { updated: "Pages/Home", revision: "…", applied: [ … ], validation: clean }

→ validate_project                       { "strict": true }
← { summary: { errors: 0, … } }
```

A rejected write teaches instead of failing opaquely:

```
→ create_component { "path": "X", "nodes": [ { "id": "g", "type": "Grup" } ] }
← isError: { error: { code: "validation-failed",
     details: { readable: [ "ERROR [unknown-node-type] … did you mean `Group`?" ],
                newErrors: [ { code: "unknown-node-type", suggestion: "Group", … } ] } } }
```

## Architecture

- `src/project/ProjectStore.ts` — v2 directory access, registry maintenance,
  revisions, drift detection, atomic writes.
- `src/graph.ts` — hierarchy reconciliation (`parent`/`children` double
  bookkeeping) and the batched update operations.
- `src/validate.ts` — write gate: schemas → semantic validator → baseline diff.
- `src/catalog.ts` — projections of the enriched node catalog.
- `src/describe.ts` — `explain_component`.
- `src/tools/*.ts` — MCP tool registrations; `src/server.ts`, `src/cli.ts`.

Format logic is **not duplicated**: the io engines, schemas and validator are
imported from `noodl-editor`'s pure modules (`src/editor/src/{io,schemas,validation}`)
and bundled by esbuild — the same single source of truth the editor uses (see
`docs/DESIGN.md` for the full decision record and tool-surface rationale).

## Development

```bash
npm test --workspace @nodegx/mcp        # jest (29 tests, incl. end-to-end MCP client)
npm run typecheck --workspace @nodegx/mcp
npm run build --workspace @nodegx/mcp   # esbuild → dist/noodl-mcp.cjs
```

## Current limitations

- File-based only; no live sync with a running editor (a bridge is future work —
  the editor holds its own in-memory state and can overwrite MCP writes on save).
- No asset upload or model files. Project settings, tokens and element styles are written by `set_project_settings`,
  `set_project_tokens` and `set_element_style`; a page is registered in the router when it is written.
- Read-side supports v2 directories only; migrate legacy projects with the editor first.
- `get_node_type` with several types can exceed an MCP host's tool-result cap
  (~126 KB for 7 types in the SUB-010 demo, and the host's "overflow saved to a
  file" fallback is useless to a filesystem-less agent). Ask for 1–2 types per
  call until a compact/ports-only projection is added (SUB-010 friction report).

## Licence

The server is licensed GPL-3.0-only because it bundles code from the NodeGX editor. The source is in
[The-Low-Code-Foundation/NodeGX](https://github.com/The-Low-Code-Foundation/NodeGX), under `packages/noodl-mcp`.

The apps it builds aren't under the GPL. Their pages, data and assets belong to whoever built them. A deployed
app runs on the NodeGX runtime, which is MIT, and on the backend in `dist/backend/`, which is MIT too and carries its
own `LICENSE`. Every deployed folder holds a `NODEGX-LICENSE.txt` that says which licence covers which file.
