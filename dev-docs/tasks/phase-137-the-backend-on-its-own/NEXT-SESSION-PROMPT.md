# P137 — next session

**s1 (2026-12-04): scoped from the backend audit, BOS-001's first slice built.** Branch `claude/backend-audit-8d17ff`
(not merged, not pushed). Read [README.md](README.md), then the audit
([`dev-docs/reviews/backend-audit-2026-12.md`](../../reviews/backend-audit-2026-12.md)) §5–§7.

**Waiting on Richard:** R1 (the licence split, option B recommended) gates BOS-004. R2–R5 have recommendations the
slice was built on; say if any is wrong.

**Next, in order:**
1. **BOS-001 §5, in the primary checkout:** give `packages/nodegx-client` its `package.json` (`@nodegx/client`, MIT,
   no dependencies), run `npm install` once for the lockfile, add it to `test:packages`, move the spec beside it.
2. **BOS-002** beside it (the server's function dispatch; different files).
3. BOS-001's remaining calls (files, email code, OAuth, `count`) and its browser and Worker arms (AC1).
4. BOS-003, then BOS-004 once R1 is ruled, then BOS-005.

**The suite, from a worktree:** link modules first (`scripts/devtools/make-worktree.sh`'s linking half), then two
halves: the files that drive no Chrome sandboxed, the 51 that drive Chrome with the sandbox off (memory:
my-bash-sandbox-hangs-every-chrome-test). `HttpServer.ts` holds a NUL byte: `rg -a` to search it.
