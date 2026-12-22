---
id: P137-LOCKFILE
title: "The root package-lock.json had no entry for @nodegx/where-contract's `@types/node` ^20, so `npm ci` refused the tree and no CI job that installs the monorepo could start"
status: fixed
commit: see `git log --grep P137-LOCKFILE` (cline-dev, 2026-12-22)
severity: high
area: build / root `package-lock.json` (`packages/nodegx-where-contract/package.json` devDependencies `@types/node: ^20.0.0`)
found: 2026-12-22, reading why the push of COMMUNITY-FNFILEURL failed CI; the push of 2026-12-20 had failed the same way
evidence: "GitHub runs 50622938073 (2026-12-20) and 51027695642 (2026-12-22), step `Run ./.github/actions/setup`: `npm error Missing: @types/node@20.19.43 from lock file` / `Missing: undici-types@6.21.0 from lock file`. In the second, 12 of 13 jobs stopped there, before any test."
regression: none; CI's own install step is the check
---

P108-S9-LOCKFILE again, for the next package that asked for `@types/node ^20`. `packages/nodegx-where-contract` (P137
STK S2, 2026-12-11) was added to the lock without the nested copies it needs. A local `npm install` tolerates that;
`npm ci`, which every CI job runs, does not.

**Fixed** by adding the two nested entries (`packages/nodegx-where-contract/node_modules/@types/node` 20.19.43 and its
`undici-types` 6.21.0), copied from nodegx-backend-contract's identical ones. The rest of the file is byte-for-byte
unchanged.

**Checked** with `npm ci --dry-run --ignore-scripts` over the tracked `package.json` files in a temporary copy: the old
lock exits 1 with CI's exact error, the repaired one exits 0.

**What it was hiding.** With the install working (run 51029998815), four jobs were red on things that had landed while
CI could not run them, each fixed in the follow-up commit:
- Docs site: the Icon node's page was not regenerated after its spec's line citations moved.
- Library check: Three Kit is published now, and `origin-baseline.json` still listed it as unpublished.
- Lint (`tsfixme`): five new `any`s from P143 (`Mailer.ts`, `tests/helpers/ncb.ts` three times, `ncb-001`). Typed.
- Typecheck (backend tests): five specs import `nodegx-client/src`, an ES module package, which `Node16` refuses from
  a CommonJS spec (TS1479). `tsconfig.tests.json` is `NodeNext` now; that config only typechecks. Three untyped
  `catch` results in two of those specs are typed.

**Not done:** nothing stops the next new package doing this a third time. The CI install catches it, but only after the
push, and it hides every other result while it is red.
