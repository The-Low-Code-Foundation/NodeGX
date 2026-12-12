---
id: P138-BOS-SPECSTYPECHECK
title: The backend's spec type-check (`tsc -p tsconfig.tests.json`) reports 6 errors on `backend-first`, all in P138's `bos-001-client` and `bos-002-callable-workflow` specs
status: open
severity: low
area: nodegx-backend `tests/bos-001-client.test.ts`, `tests/bos-002-callable-workflow.test.ts` (and `tsconfig.tests.json`, the gate)
found: P139 PIL-007 (w2-pil007-printer, off `backend-first` b5241e958), 2026-12-11, type-checking its own new spec
evidence: MEASURED. `npx tsc --noEmit -p tsconfig.tests.json` in `packages/nodegx-backend` → 6 × `error TS`: 2 in bos-001-client (TS1479 at 17:77, the CommonJS spec importing `../../nodegx-client/src/index`, an ES module; TS18046 `err` is unknown at 449), 4 in bos-002-callable-workflow (TS1479 at 23:58; TS18046 at 222, 223, 260). No other file has an error; PIL-007's spec has none. The jest runs pass: ts-jest only transpiles, so only this gate sees it.
owner: none
---

What a person sees: nothing at run time. The package's spec type-check gate (PLAT-004, REL-020) is red, so a real type
error in another spec would hide among these six.

Why: P138 BOS-001 made `@nodegx/client` an ES module, and the two specs import its source from CommonJS specs; three
`catch (err)` reads use `err.status` with no narrowing.

Fix (not done here, not PIL-007's files): import the client with a dynamic `import()` in those specs, or give
`tsconfig.tests.json` a `paths`/`module` setting that resolves it; narrow `err` (`err as NodegxError`) at the three
sites. Then re-run the gate: it should read 0.
