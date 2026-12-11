# BOS-003 — A project with no pages

**Phase:** [138](README.md) · **Kind:** product (MCP, `create-nodegx`'s skill, the Cloudflare deploy) · **Depends
on:** BOS-002 (its server logic is workflows), R5 · **State:** 📋 scoped.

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
