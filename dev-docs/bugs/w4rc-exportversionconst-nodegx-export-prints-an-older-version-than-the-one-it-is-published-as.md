---
id: W4RC-EXPORTVERSIONCONST
title: "`@nodegx/export --version` prints an older version than the one it is published as: two releases bumped package.json and left `EXPORTER_VERSION` at 0.2.6"
status: fixed
severity: low
area: export / `packages/nodegx-export/src/parse/parseProject.ts` (`EXPORTER_VERSION`), read by `src/cli/run.ts` (`--version`) and written into every parsed project as `exporterVersion`
found: w4-recut, 2026-12-12, the whole `nodegx-export` suite on the merged branch (`tests/hls002-cli.test.ts`, "--version is the version the package publishes, not a second one": expected 0.2.8, received 0.2.6)
evidence: dev-docs/reviews/w4-recut-2026-12-12.md §2
commit: see `git log --grep W4RC-EXPORTVERSIONCONST` (w4-integration, 2026-12-12)
regression: packages/nodegx-export/tests/hls002-cli.test.ts "--version is the version the package publishes, not a second one"
---

What a person sees: `npx @nodegx/export --version` answers `0.2.6` from a package npm installed as 0.2.7. Someone
reporting a bug gives the wrong version, and an app's export records the wrong exporter.

Where: the version is written twice, in `package.json` and in the constant `EXPORTER_VERSION`. The 0.2.6 release
(`c492df9c3`, 2026-11-07) set both. The 0.2.7 release (`e7290514f`, 2026-12-04) and today's 0.2.8 cut (`1204b10a0`)
moved only `package.json`. The spec that compares the two was red from 2026-12-04 on. Neither cut ran the whole
export suite after its version commit, so nobody read it. The 0.2.7 on npm has the fault and stays as it is.

Not caused by the three branches merged on 2026-12-12: the constant was already behind on `w3-integration`.

**Fixed 2026-12-12 (w4-recut)**, before the 0.2.8 tarball was packed: the constant is `0.2.8`, with a comment beside
it naming the manifest and the spec. The spec is the test: red before, green after, run from a rebuilt `dist/`
(the binary runs `dist/`, so the package is built before the spec means anything).

Not in this fix: the constant could be read from `package.json` at build time, which would end the two-places
problem. Left for a ruling, because `EXPORTER_VERSION` is also a public export of the package.
