---
id: P137-VIEWERPORTMOCK
title: "The viewer port spec fails when it runs after the render capture spec in the same jest worker"
status: fixed
severity: low
commit: (this commit)
area: "test / `packages/noodl-editor/tests-unit/hlt-021/viewerPort.test.ts`"
found: 2026-12-23, CI run 51434687364, attempt 2
evidence: "`viewerPort()` gave 0 where 60123 was expected. The same failure here with `bld-014/renderCapture.test.ts` run just before it in one worker; it passes after four other files that name the same modules"
regression: packages/noodl-editor/tests-unit/hlt-021/viewerPort.test.ts "a call after the bind sees the bind, from the same loaded module"
---

The spec replaced `@electron/remote` with a `virtual` mock, which is for a package that is not installed. This one is. Jest keeps
one module lookup cache per worker, so once another file had looked up the real package from `viewerOrigin.ts`, the mock was
passed over. The real package throws outside Electron, and the port fell back to 0. Which files share a worker varies between runs.

**Fixed:** the mock is no longer virtual, so both lookups agree in any order. The product was never wrong.
