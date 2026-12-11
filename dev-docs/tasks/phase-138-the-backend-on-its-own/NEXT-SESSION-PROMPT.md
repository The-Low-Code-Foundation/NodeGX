# P138 — next session

**s2 (2026-12-11): BOS-001, BOS-002 and BOS-003 built** in the worktree `OpenNoodl-worktrees/s2-backend-alone`, branch
`s2-backend-alone` (from `backend-first`), not merged, not pushed. Read [README.md](README.md) §7 (D1–D5 wait for a yes)
and §9, then each task's session-2 section.

**Waiting on Richard:**
- **R1** (the licence split, option B recommended) gates BOS-004.
- **D1–D5** (README §7): the choices made in session 2.
- **BOS-003 AC4:** a live deploy of `fixtures/tide-table` to his account, a score written with
  `node dev-docs/tasks/phase-138-the-backend-on-its-own/worker-arm.mjs <url>`, a second deploy, the score read back.
- **Publishing `@nodegx/client`** to npm (the skill tells agents to install it).

**Merging the branch:** the lockfile's two `@nodegx/client` entries were written by hand (BOS-001 §7); run
`node scripts/check-lockfile-workspaces.js` after the merge. A worktree made from it needs `node_modules/@nodegx/client`
and `node_modules/create-nodegx` pointed at its own packages, and its own `nodegx-backend/dist` (`node scripts/build.js`
in that package) for the provisioning specs.

**Next, in order:**
1. **BOS-005**, the proof: three briefs by a fresh agent, from the skill and the packages alone, each on `--local`
   workerd. `worker-arm.mjs` and `browser-arm.html` are the model for its grading scripts.
2. What BOS-001…003 left: `realtime` in the client; a key from a browser page (AC1); Studio's "Callable by the app"
   line (the `nodegx-studio` repo) and the picker's `caller.*` fields; `deploy_to_vm` for a project with no page;
   `provision_backend`'s rules note for a backend-only project.
3. BOS-004 once R1 is ruled.

**Traps met in s2:** jest `beforeAll` needs 120 s when the machine's load average is near 100; the browser arm needs
a second client's `memorySession()`; `nodegx-backend/tsconfig.json` includes `src/` only, so typecheck
`cloudflare/*.ts` through a scratch tsconfig that extends it. `HttpServer.ts` holds a NUL byte: edit it bytes-safe.
