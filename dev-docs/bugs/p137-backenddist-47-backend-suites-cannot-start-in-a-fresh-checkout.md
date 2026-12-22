---
id: P137-BACKENDDIST
title: "47 of nodegx-backend's test files cannot start in a fresh checkout: they import the MCP server's source, which imports a package whose build output is not there"
status: fixed
severity: medium
commit: see `git log --grep P137-BACKENDDIST` (cline-dev, 2026-12-22)
area: test / `packages/nodegx-backend/jest.config.js`, `tests/p135-odt003-prebuilt-worker.test.ts`
found: 2026-12-22, CI run 51053485801, the first to run the backend's tests after P137-SKIPPEDDEPS
evidence: "`Cannot find module '@nodegx/export' from '../noodl-mcp/src/catalog.ts'` in 47 files; `ENOENT … noodl-mcp/dist/cloud-bundle.cjs` in the 48th. 48 failed, 334 passed, 19 skipped"
regression: "the 48 files themselves, in CI. Here, after the fix: 47 pass, 555 tests; the 48th is ac2-page-editor-drag-drive, one red, CI1203-AC2DEFECTQUERY (open)"
---

`@nodegx/export` points at `dist/index.cjs`, which is built and not committed. On a machine that has built it once the
suites pass. A fresh checkout has none.

**Fixed** as `noodl-mcp`'s own jest config already does it: `@nodegx/export` and `@nodegx/node-spec` are mapped to their
source. The prebuilt-Worker spec copied a bundle out of `noodl-mcp/dist`; it builds its own now, into its temp folder.

**Two other reds in the same run, fixed with it:**

- `nodegx-export/tests/date-column.test.ts` C1 quotes a line of the backend's `AdapterFacade.ts`, and the line was
  reworded (`wireValue`). A Date column still leaves as `{ __type: 'Date', iso }`. The quote is the new line.
- `noodl-editor/tests/ai/plan-doc-writer.test.ts` waited a fixed 30 ms for an undo to write its file, as
  `project-docs.test.ts` waited 50 (P113-AIX009-UNDOFLAKE). Both wait for the write now, up to five seconds.
