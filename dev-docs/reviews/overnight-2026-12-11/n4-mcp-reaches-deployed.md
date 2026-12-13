# Overnight 2026-12-11 — n4: the MCP reaches a deployed backend

Branch `n4-mcp-reaches-deployed`, cut from `n2-kit-mcp-bugs` d25621099 (worktree
`OpenNoodl-worktrees/n4-mcp-reaches-deployed`). One change per commit; each spec run red with the change
reverse-applied in this worktree and green after. Nothing pushed, merged, published or deployed; nothing signed in to
Cloudflare.

**Before any build:** every link into the primary checkout was turned into a real copy first: seven whole `dist`
folders, `noodl-runtime/dist-types`, and the eight file links inside `noodl-mcp/dist`. That is the check n3 got
wrong (`find packages -path '*/node_modules' -prune -o -type l -print` lists only the editor's viewer, which nothing
here builds). The primary's `nodegx-backend/build/admin` keeps its 21:23 mtime after this worktree built its own. Later, to
run own019, the primary's `noodl-editor/src/external/deploy` was **copied** in (gitignored; read from the primary, nothing
written there).

## Rows

| # | Row | Outcome | Commit | Regression |
|---|---|---|---|---|
| 1 | N3-WTMCPDISTWRITE | **fixed** | 1f5db5d20 | `noodl-mcp/tests/n3-wtmcpdistwrite.test.ts` (red 18/21 with the call sites reversed) |
| 2 | GUILD-MCPLOCALONLY | **fixed** on the reversible default (Needs Richard) | 78a801c8c | `noodl-mcp/tests/guildMcpLocalOnly.test.ts` (Node, red 8/9 without), `guildMcpLocalOnly.workerd.test.ts` (workerd, 10/10, opt-in) |
| 3 | Backend audit item 12: single rows | **built** | 0756adbb2 | `noodl-mcp/tests/backendRecordTools.test.ts` (red 6/6 without) |
| 4 | N4-TPL013DRIFT | **filed**, not n4's (red with n4 reversed) | — | `tpl013Edition.test.ts` (drift) |
| 5 | N4-WTNODEPLOYRUNTIME | **filed** | — | `own019PreviewOwnedBackend.test.ts` |

### 1. N3-WTMCPDISTWRITE: a build in a worktree writes its own output

`scripts/devtools/own-build-output.js` turns a link at a build's output, or directly inside it, into a real copy of
what it points at, before the build writes. It does nothing where nothing is linked, so in the primary checkout, CI
and a fresh clone every call is a no-op. Every writer of a folder `make-worktree.sh` links calls it first:
- noodl-mcp's six build scripts;
- the preview's build and runtime packer;
- core, canvas-look, node-spec, export;
- the backend's `dist` and `build/admin`;
- the runtime's `build:types` (from its npm script);
- the viewer's webpack (`constants.js`, for the editor's `src/external/viewer`).

The spec runs **canvas-look's real build** on a copy whose `dist` links to a stand-in primary, both ways
`make-worktree.sh` links: a folder link, and file links in a real folder. The stand-in's bytes are unchanged and the
worktree's `dist` is its own. A last case checks that every folder `make-worktree.sh` links has a writer that calls
the helper, so a sixth linked folder can't be added unseen. Copying (rather than `make-worktree.sh` linking less) keeps
the reason the links exist: a fresh worktree's suites still have the build output to run against.

Not done: `check-pack-paths.mjs` refusing a tarball without its `bin`/`main`. With the links owned, the pack has them.

### 2. GUILD-MCPLOCALONLY: the backend tools reach an app that is online

- **A named target only:** `backendId: "cloudflare:<app>"`, the app's folder under `~/.nodegx/cloudflare/`. A call
  that names no backend never lands online. `list_backends` lists each deployed app with its address and
  `online: { changes: "read-only" | "allowed" }`.
- **The address and the admin credential come from the deploy's own `deployment.json`** (mode 600, written by
  `npx @nodegx/backend deploy cloudflare`), read in `backend/client.ts` and nowhere else. They are never a tool
  argument, never in an answer, an error or a log. A spec keeps every answer of the run and looks for the credential
  in all of them.
- **Reads first.** On an online app, the client refuses any request that isn't a read, before sending it. Reads are
  GET plus the three POSTs that change nothing: access check, schema diff, workflow validate. The refusal has code
  `read-only` and says how to allow it: `NODEGX_ONLINE_WRITES=<app>` in the MCP server's environment. The person sets
  it in their MCP settings; the agent can't pass it as an argument.
- **What a deploy carries is never changed online**, allowed or not: rules, permissions, file and function rules,
  sign-in and automations, i.e. every `writeBoth` tool. The next deploy would put the project's version back, so the
  refusal says to change the project and deploy again. The data reaches the app once allowed: a record, an import,
  a role's members, keys. That is exactly what the guild course needed (import the records, put the two accounts in
  their roles, ask what a rule decides).
- **Graded twice by the same cases** (`tests/onlineTargetCases.ts`):
  - On the built Node backend (always runs): 9/9, and 8 of the 9 red without the change.
  - On **workerd**: the Worker bundled from this checkout by the deploy's own `buildWorker`, run by
    `wrangler dev --local` (wrangler 4.171.1, Node 22.22): 10/10.
  - `deployment.json` is written in the shape a `--local` deploy writes: `url: null`, the address in its last deploy.
  - The online cases are: list, no implicit target, reads (roles, rules, an access check, one record), refusal with
    nothing changed, allowed writes reaching it, `writeBoth` refused, a stale credential (401, named by its file,
    never shown), an app never deployed, and no credential in any answer.

### 3. Audit item 12: the agent reads and writes single rows

Two tools in the backend group, split along the group's existing read/write line: a read-only server offers the read
and not the write (graded).
- `get_backend_record`: one row by `objectId` (or `found: false`), or the first row matching `where` and how many
  match. It never returns the rows in bulk.
- `set_backend_record`: sets fields on the row `objectId` names and answers what each was, what it is, and which
  changed. With no `objectId`, it creates a row and answers it as the backend holds it.

Treating the data as the person's:
- one row per call;
- accounts and the backend's own `_` tables are refused (accounts have their own tools; a refused `_User` read
  carries no account data back);
- the fields the backend sets (`objectId`, `createdAt`, `updatedAt`) are refused;
- the write's description ends "The data is the person's: change only what they asked for.";
- online, a write needs the person's `NODEGX_ONLINE_WRITES`, like every other write.

Budget: both are in the deferred backend group, so the resident surface (`SURFACE_TOKEN_BUDGET`) doesn't move; see
Gates. Descriptions are two sentences each.

## Gates

- **noodl-mcp, whole suite** (`nice -n 19 npx jest --runInBand`, nothing else running): 313 suites, **309 passed,
  2 failed, 2 skipped**; 5,198 tests, 5,184 passed, 2 failed, 12 skipped. Both reds were checked, and neither is n4's:
  - `tpl013Edition` "drift": six files of the shipped Star Class edition differ from what the generator writes. Red
    with every n4 source change reversed too. Filed **N4-TPL013DRIFT** (open; TPL-013's owner decides which side is right).
  - `own019PreviewOwnedBackend`: the preview exits at once because `make-worktree.sh` gives a worktree no
    `noodl-editor/src/external/deploy`, and the test waits 60 s for a line it never prints. With the primary's copied
    in (a copy, not a link), it passes. Filed **N4-WTNODEPLOYRUNTIME** (open).
- The new and touched suites inside it: `n3-wtmcpdistwrite` 21/21, `backendRecordTools` 6/6, `guildMcpLocalOnly`
  9/9, `backendTools` 32/32, `toolDisclosure` 18/18 (the resident budget, 8,280, holds: both new tools are deferred),
  `sbr013Doctrine` 10/10 and `bindOnCreate` 11/11 (the briefing captures, now "Its 76 tools", same length).
- **workerd**, opt-in, under Node 22.22 and wrangler 4.171.1: `guildMcpLocalOnly.workerd` **10/10**. No process of
  this run was left behind (`ps` after: only a nine-hour-old workerd that isn't this session's).
- Red first: `n3-wtmcpdistwrite` 18/21 red with the call sites reversed; `guildMcpLocalOnly` 8/9 red and
  `backendRecordTools` 6/6 red with the source reversed.
- `node scripts/bugs.js check`: nothing on the four rows written here (the ledger's other 196 problems are other
  rows').
- Typecheck: `npx tsc --noEmit -p tsconfig.json` in noodl-mcp, clean.

## Needs Richard

- **GUILD-MCPLOCALONLY's ruling: may a tool hold the online admin credential?** Built on the narrow yes. The server
  reads it from the deploy's record and never returns it; reads only, until the person lists the app in
  `NODEGX_ONLINE_WRITES`; never what a deploy carries. Reversible: delete `listDeployedBackends` and the `cloudflare:`
  branch in `requireBackend`. The other shape, P141's OAuth token as a person rather than the admin, can't import
  records or set roles, which is what the row was about.
- **The opt-in's form.** An environment variable naming apps. Alternatives: a field in `deployment.json`, or a
  question asked in the chat (an MCP elicitation). Kept: the env var, because the agent can't set it from a tool call.
- **Audit item 12's limits.** No delete. Accounts are out of reach. A `where` answers one row and a count, never a
  page. Each is the narrow default.
- The row tools take `objectId`, the Parse word the backend uses. The rest of the kit says "record"; the tool names
  say record.

## Follow-ups (not done here)

- N4-WTNODEPLOYRUNTIME: `make-worktree.sh` should give a worktree `noodl-editor/src/external/deploy` too, and own019
  should fail on the preview's exit, not a 60 s timeout.
- `stop_backend` given a `cloudflare:` id answers "no runtime record — it was not running": true of this computer,
  if not the clearest words.
- The `nodegx-backend` skill and the MCP README don't yet mention `cloudflare:<app>` or `NODEGX_ONLINE_WRITES`. A
  docs pass, after the ruling.
- `check-pack-paths.mjs`: refuse a tarball without its `bin` and `main` (N3-WTMCPDISTWRITE's second half).
- Merging: `dev-docs/bugs/n3-wtmcpdistwrite-*.md` is on n3-kit-packaging too, and `guild-mcplocalonly-*.md` is an
  uncommitted file in the primary (another session's). A merge meets each twice; this branch's copy carries the
  other's text unchanged above its own section.
