# BOS-003 — A project with no pages

**Phase:** [138](README.md) · **Kind:** product (MCP, `create-nodegx`'s skill, the Cloudflare deploy) · **Depends
on:** BOS-002 (its server logic is workflows), R5 · **State:** 🔨 AC1–AC3 and AC5 met
(session 2, §5); AC4 is Richard's live deploy; `deploy_to_vm`'s skip is not done.

## 1. What is missing

"`npm create nodegx` making only the backend and its back office" (canon v2, "Where we are going"). Today:

- `create-nodegx` sets up a folder for an agent and its skills (`packages/create-nodegx/README.md`); the agent then
  makes an app with pages, because every starter has them.
- The Cloudflare deploy always runs its three build steps (`cloudflare/deployCloudflare.ts:646-660`): (1) the
  cloud-function bundler (`:212-217`, the editor's model in a child process), (2) the site (`nodegx deploy` from
  `@nodegx/export`), (3) the Worker. A project with no pages still builds a site, and a project with no graph function
  still spawns the bundler.
- The back office of such a project is the backend's own dashboard (`/_admin`, 17 pages), which the Worker already
  serves.

## 2. Scope

- **`create_project` with `backendOnly: true`** (R5: the agent asks "pages, or a backend for your own code?" and
  chooses). It writes `nodegx.project.json`, `nodegx.security.json` (locked defaults, enforcement on),
  `nodegx.automations.json`, the collections the scoping conversation named, no page and no router; and the brief and
  build plan as today. The briefing for such a project says: the back office is `/_admin`; offer an editor made for
  the person (the existing skill); plain code beside it uses `@nodegx/client`.
- **The deploy reads what the project holds** before it builds: no component under `__cloud__/` → no bundler run (read
  from `components/_registry.json`, no model); no page → no site build, and the Worker serves the API and `/_admin`
  only. It says which steps it skipped and why, in the deploy's own words.
- **`provision_backend`** works unchanged for a local backend; the MCP's guidance for a backend-only project names
  `@nodegx/client` and BOS-002's callable workflows.
- **`deploy_to_vm`**: the same skip of the site; it already ships the backend.

## 3. Acceptance criteria

1. A backend-only project made by `create_project` validates, provisions, and its `nodegx.project.json` says so.
2. `deploy cloudflare <it> --local` uploads no site, runs no bundler (asserted: neither child process spawned), and on
   workerd `/_admin`, `/health`, `/classes/<c>` and a callable workflow answer.
3. The same project with one graph function added runs the bundler, and nothing else changes.
4. A live deploy of the fixture to Richard's account keeps every record across a redeploy (P115 HST-014 AC2's check,
   rerun on the backend-only fixture). Richard's commands; the session reads the result.
5. The fixture is in `dev-docs/tasks/phase-138-the-backend-on-its-own/fixtures/` with invented data only.

## 4. Gates

`nodegx-backend`'s P115/P135 deploy suites (`tests/p115-*.test.ts`, `tests/p135-*.test.ts`; 96/96 at P135 ODT-003) plus
the new cases; `noodl-mcp`'s `createProject` and provisioning specs (they need `nodegx-backend/dist/cli.js`: link or
build it, or they skip and the total drops: `make-worktree.sh` §"Build artifacts"); `create-nodegx`'s `node --test`.

## 5. Session 2 (2026-12-11, worktree `s2-backend-alone`, commits `9dab7aba8`, `20c208482`)

**`create_project` `backendOnly: true`** (`noodl-mcp/src/tools/createProject.ts` `writeBackendOnlySkeleton`) writes
`nodegx.project.json` with **`metadata.backendOnly: true`** (the project schema closes its top level, and `metadata`
is the open part every reader passes through) and the scoped collections in `metadata.dbCollections` (where
`provision_backend` reads them); an empty `components/_registry.json`; `nodegx.security.json` (the backend's defaults
with `devOpen: false`); `nodegx.automations.json` (empty). No page, no router, no starter assets. The plan is the
`provision` operation alone. Pages, or `backend.kind` `none` / `external`, with `backendOnly` are refused in words.
The bind result's `guidance` (both doors, `create_project` and `open_project`, through `completeBind`) starts with
`BACKEND_ONLY_GUIDANCE`: no pages; `provision_backend` first; the back office is `/_admin` (or one made for the person,
the `nodegx-your-own-backend-editor` skill); the person's code uses `@nodegx/client`; server logic is a callable
workflow; the rules are locked. It comes *before* the pinned briefing (`tests/instructions.test.ts` pins that one
character for character), which follows unchanged.

**The deploy reads the project first** (`deployCloudflare.ts` `projectParts`, from the registry, no model): no
component typed `cloud` or under `__cloud__/` → step 1 says "skipped: … so the bundler did not run"; no `page` →
step 2 writes one page (`backendOnlySite`: the name, a link to `/_admin`, `@nodegx/client`) and says "skipped: the
project has no page, so no site was built". A project with no registry is known only when it says `backendOnly` (or
has no components folder and no legacy `project.json`); a legacy project runs every step, as before. A skipped
functions step still pushes an empty bundle under the bundler's own name (`cloudBundleNameFrom`), so a backend still
serving an earlier deploy's functions has them taken away rather than left running.

**Graded:**

| AC | how | result |
|---|---|---|
| 1 | `noodl-mcp/tests/bos003BackendOnly.test.ts`: created through an unbound server; files, schema, locked rules (`validateSecurityConfig` clean), plan, guidance; `validate_project`, `list_components` (empty), `get_project_info`; `provision_backend` (scratch `NODEGX_BACKENDS_DIR`, the worktree's own `nodegx-backend/dist` built): both tables with their column types, rules enforced, a visitor refused | 3/3 |
| 2 | `nodegx-backend/tests/bos-003-backend-only-deploy.test.ts`: dry run of `fixtures/tide-table` with the bundler and `nodegx deploy` as tripwires (a script that leaves a mark and refuses): neither spawned; the site is the one page | 3/3 with AC3 |
| 2 | `--local` on workerd (wrangler 4.171.1, `NODEGX_CLOUDFLARE_HOME` scratch, tripwires still set: no mark): "Collections made: Score, Save", "Workflows and triggers: … (1 and 0)", "Cloud functions: none in this project"; then `worker-arm.mjs`: `/health` 200, `/_admin` 200 HTML, `/` the page, `/classes/Score`, the callable workflow | 12/12 |
| 3 | the same spec: `fixtures/hello-function` (Request → Response) added to a copy; the real bundler runs (a wrapper leaves the mark), "1 function(s)", and `site/`, `dist/` and `wrangler.toml` are byte-identical to the run without it | ✓ |
| 5 | `fixtures/tide-table`, `fixtures/hello-function`, invented data, a README | ✓ |

Mutant: step 1's skip removed → AC2 and AC3 red. Gates: `tests/(p115-|p135-|bos-)` 18 suites 176/176; `noodl-mcp`
`createProject`, `bindOnCreate`, `instructions`, `toolDisclosure` (8,280 / 8,280), `bootstrap`,
`own026ProvisionEnforces`, `p127ProvisionTables` 78/78; `tsc --noEmit` clean in both packages (the deploy through a
scratch tsconfig: the package's own includes `src/` only).

**Left:**
- **AC4** is Richard's: `npx @nodegx/backend deploy cloudflare dev-docs/tasks/phase-138-the-backend-on-its-own/fixtures/tide-table`
  (from the merged branch), write a score through `worker-arm.mjs <url>`, deploy again, read it back.
- **`deploy_to_vm`'s skip:** its site comes from the deploy engine (`noodl-preview`'s `nodegx-deploy --full-stack`),
  not from the MCP; whether that engine accepts a project with no page is not measured. Its own small task.
- `provision_backend`'s rules `note` still speaks of pages and Record nodes; for a backend-only project the bind
  guidance says the right thing, but the note could too.
- `create-nodegx` itself is unchanged (R5: the agent asks); its skill `nodegx-plain-code-beside` (BOS-001 AC7) says
  to ask "pages, or a backend for your own code?" and to call `create_project` with `backendOnly`.

