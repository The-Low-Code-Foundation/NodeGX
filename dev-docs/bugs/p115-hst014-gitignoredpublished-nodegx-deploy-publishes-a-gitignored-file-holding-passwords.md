---
id: P115-HST014-GITIGNOREDPUBLISHED
title: "`nodegx deploy` publishes a hidden file the project's `.gitignore` keeps private: Fixture C's `.accounts.json` (two passwords) landed in the site"
status: fixed
commit: d365f9f90
phase: P115
task: HST-014
severity: medium
area: "deploy default ignore rules (`packages/noodl-editor/src/editor/src/utils/compilation/build/ignore.ts` `DEFAULT_IGNORE_ENTRIES`, shared by the editor's Deploy and `nodegx deploy`); it reads `.noodlignore`, never `.gitignore`"
found: P115 HST-014 s12, 2026-11-06 (the Cloudflare deploy's first dry run of Fixture C)
evidence: "MEASURED: `node packages/nodegx-export/dist/cli.mjs deploy fixtures/c-campus <out> --allow-development-engine` (through `packages/nodegx-backend/cloudflare/deploy.mjs --dry-run`) wrote `<out>/.accounts.json` (236 bytes, the owner's and the second account's passwords) and `MUST.md`; the project's `.gitignore` lists `.accounts.json` as 'kept on this machine only'."
kit: preview
regression: packages/noodl-editor/tests-unit/p115/deploy-leaves-hidden-files-out.test.ts "writes no hidden file but .well-known/security.txt, and names every one it left out" (and the rule rows above it); packages/nodegx-export/tests/hls015-deploy-cli.test.ts "P115-HST014"; packages/nodegx-backend/tests/p115-hst014-cloudflare-deploy.test.ts "leftOutAsHidden"
---

The site folder `nodegx deploy` says is ready to upload held `.accounts.json`. The spike's `site.mjs` had removed it
(and `MUST.md`) by hand and searched the site for the passwords. That is why sessions 7–11 never published it, and why
the product command found it on its first run.

Same family as P112-S13-AGENTFILES (`.mcp.json`, `CLAUDE.md`) and P112-OWN036-DEPLOYPREVIEWS (`.previews/`). Each fix
added names to the default list. This one is a hidden file the person had already marked private in `.gitignore`,
which the deploy never reads. A name list cannot know every private file a person keeps. The project's own
`.gitignore` already says which ones they are.

**Contained for the Cloudflare route (HST-014):** `cloudflare/deployCloudflare.ts` leaves every hidden file and folder
out of the site and names them in its output (*"left out (hidden files are never published): .accounts.json"*).
An app never needs a hidden file served.

**Left for the deploy's owner:** either honour the project's `.gitignore` in the default rules, or leave hidden files
out as the Cloudflare route does. Both change what `nodegx deploy` writes for every project, so one ruling covers both
deploy routes.

## 2026-12-03 — fixed: every hidden file and folder is left out (the conservative half; `.gitignore` is still not read)

**Ruling taken on Richard's behalf, reversible.** Of the two options above, the privacy-preserving one: every hidden
file and folder (a name starting with `.`, at any depth) is left out of the published site, except `/.well-known/` at
the site root, which the web serves on purpose (`security.txt`, `assetlinks.json`, `apple-app-site-association`).
To undo it, delete the `.*` and `!/.well-known/` entries at the top of `DEFAULT_IGNORE_ENTRIES`; a project that wants
one hidden file published says so in `.noodlignore` with a `!` line (`!.htaccess`).

**Re-measured before the fix** with the engine `nodegx deploy` runs (`packages/noodl-preview/dist/nodegx-deploy.cjs`)
on a copy of Fixture C plus `.private-notes/plan.txt`, `assets/.cache/thumb.bin` and `.well-known/security.txt`: the
site held `.accounts.json`, `.previews/drive/*.png` and `.previews/shots/*.png` (P112-OWN036-DEPLOYPREVIEWS, same
cause), `.private-notes/plan.txt` and `assets/.cache/thumb.bin`.

**After** (engine rebuilt with `node build.mjs --deploy-only`, and `nodegx deploy` through `nodegx-export/dist/cli.mjs`,
into a scratch folder, nothing uploaded): the only hidden file in the site is `.well-known/security.txt` (and the
deploy's own `.nodegx-deploy.json` record). The output names each one: *"4× excluded by default rule `.*` — a hidden
file or folder: never published (except /.well-known/)"* then `.accounts.json`, `.previews/`, `.private-notes/`,
`assets/.cache/`; and the summary lists every hidden exclusion by name, never folded into "… and N more" (Fixture C
has 62 exclusions, most of them starter photographs).

What changed:
- `ignore.ts`: `.*` and `!/.well-known/` lead the defaults, so the named defaults after them (`.env`, `.git/`,
  `.mcp.json`) still give their own reason. `canPrune` no longer lets a *default* negation switch pruning off, so
  `node_modules/` and hidden folders are still skipped whole. Shared by the editor's Deploy, `nodegx deploy`, the npm
  engine and the local preview server (which now stops serving hidden files too).
- `nodegx-export/src/cli/deploy.ts`: hidden exclusions are always listed in full; only the rest is capped at 10.
- `nodegx-backend/cloudflare/deployCloudflare.ts`: its hidden-file sweep left out `.well-known/` too; it now keeps
  the root `.well-known/` (`leftOutAsHidden`), so both routes publish the same files.
- `tests/utils/deploy-ignore.test.ts` (electron suite): the git `check-ignore` conformance spec said "no defaults here"
  but built its matcher with them; it now compares the bare patterns, as it meant to (`.gitlab/config` and
  `.environment` in its corpus are hidden).

**Still open, for Richard:** honouring the project's `.gitignore`. Not done here because a `.gitignore` can name
assets people expect to publish (a built `dist/`, generated images). Fixture C's `MUST.md` is not hidden and not in
its `.gitignore`, and still publishes; a `.noodlignore` line is how a project keeps a visible file back.
