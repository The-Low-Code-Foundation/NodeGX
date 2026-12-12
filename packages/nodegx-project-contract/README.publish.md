# `@nodegx/project-contract`

A NodeGX app is a folder of JSON files. This package reads and writes that folder with the same rules NodeGX's own editor
and agent server use: it refuses a write over a file that changed since you read it, writes nothing that didn't change,
and keeps the component registry true. It also has the JSON Schemas and their validator, the design tokens, and the
editor suite, which grades any editor against the format.

It's what you install to build your own editor for NodeGX apps, or a tool that reads or changes one.

```
npm install @nodegx/project-contract
```

## Open, read, change, validate

```js
const { V2ProjectStore, SCHEMA_IDS, validateSchema } = require('@nodegx/project-contract/format');
const { diskFiles } = require('@nodegx/project-contract/format-node');

// Open the app's folder (the one with nodegx.project.json in it).
const store = new V2ProjectStore(diskFiles('my-app'));

// Its components, by registry key: 'Pages/Home', 'Logic/Counter', …
console.log(store.componentKeys());

// One component: its three files (component, nodes, connections), parsed, and a revision.
const home = store.readComponent('Pages/Home');

// Change it, and write it back. ifRevision refuses the write if someone else changed it meanwhile.
home.files.nodes.nodes[0].label = 'Start';
store.writeComponent(home.key, home.files, { ifRevision: home.revision });

// Check a file against its schema.
const { valid, errors } = validateSchema(SCHEMA_IDS.NODES, home.files.nodes);
console.log(valid, errors);
```

From an ES module it's the same paths: `import { V2ProjectStore } from '@nodegx/project-contract/format'`.

In a page (no file system), use `memoryFiles()` from `@nodegx/project-contract/format` instead of `diskFiles`.

Every refusal is a `FormatRefusal` with a `reason`: `stale-revision` (your `ifRevision` is out of date), `drift` (a file
changed on disk since this store read it), `exists`, `missing`, `unknown-component`, `not-a-project`, and a few more.

## What's in it

| import | what |
|---|---|
| `@nodegx/project-contract/format` | the file types, `V2ProjectStore`, `memoryFiles`, the eight schemas, `validateSchema` and `SCHEMA_IDS` |
| `@nodegx/project-contract/format-node` | `diskFiles(dir)`: a project folder on disk (Node only) |
| `@nodegx/project-contract/editor-suite` | the editor suite: the edits, the reference adapter, `runSuite` |
| `@nodegx/project-contract/editor-suite-node.js` | the suite as a command (below) |
| `@nodegx/project-contract/tokens` | the default design-token vocabulary |
| `@nodegx/project-contract/world` | the files under a project's `docs/world/`: what a person said about their world |
| `@nodegx/project-contract/schemas/*.schema.json` | the schemas as files |

Each file's `$schema` (`https://opennoodl.dev/schemas/nodes-v2.json`, …) is the schema's id, the key `SCHEMA_IDS` and
`validateSchema` use; nothing is served at that address. For your code editor's checking, map the ids to the files this
package ships, in VS Code's `.vscode/settings.json` for example:

```json
{ "json.schemas": [{ "fileMatch": ["components/**/nodes.json"], "url": "./node_modules/@nodegx/project-contract/schemas/nodes.schema.json" }] }
```

The schemas check each file's shape. Whether a node's ports and wires make sense needs the node library, which this
package doesn't carry: that check is the NodeGX editor's and `@nodegx/mcp`'s (`validate_project`). The node library
itself, as data, is `@nodegx/node-spec`.

## Grade your own editor

```
node node_modules/@nodegx/project-contract/editor-suite-node.js <adapter.js> <project-dir> <edits.json>
```

The package ships a project, an edit script that uses every kind of edit once, and an adapter that passes, in
`examples/editor-suite/`. Run the command with no arguments and it prints the line that runs them. Then write your own
adapter (open, read, apply an edit, save, over your editor) and run it on the same project.

## Licence

GPL-3.0-only (the `LICENSE` file). The apps it reads and writes aren't under the GPL: their pages, data and assets
belong to whoever built them, and the NodeGX runtime a deployed app runs on is MIT.
