# Contributing a template or a component

`contrib/` is where a NodeGX template or component built in a real project comes in, so that it can reach every NodeGX
user. It was set up on 2026-12-03 with the backend-first direction (`dev-docs/DIRECTION.md` §0b, D9): the parts people
keep rebuilding (a metrics hub, a coaching app's back office, a review window over an engine) should be built once and
shared.

## 1. The rule: the method, never the content

A contribution carries **how** a thing works, not **what** it held in the project it came from.

- **No secrets.** No `.env` file or value, no key, token or password, no admin credential, no deploy record.
- **No people.** No real names, emails, learners, clients, attendees or patients. **Seed data is invented**, every row,
  and the manifest lists the invented people by name so the gate can tell them from real ones.
- **No places.** No server address, IP, tunnel, live domain or account subdomain. Use `example.com`, `*.example`,
  `<app>.<your-subdomain>.workers.dev`, and the documentation IP ranges.
- **No one's machine.** No `/Users/<name>/` or `C:\Users\<name>\` path.
- **Provenance always.** Every entry says where it came from and what was taken out.

The same rule as `../_library/` uses across Richard's projects ("prefabs carry the method, not the content, and name
no one"), and the same exclusions as the editor's **Share as template** (`NEVER_SHARED` in
`packages/noodl-editor/src/editor/src/models/template/shareAsTemplate.ts`); the gate fails if that list gains a path it
does not refuse.

## 2. Templates and components

| kind | what it is | where it goes | how it reaches users (`npm run contrib:promote -- <slug>`) |
|---|---|---|---|
| **template** | a whole app to start from: its pages, backend collections and rules, workflows, invented seed | `contrib/templates/<slug>/` | the template shelf on nodegx-community, which every editor's New Project picker reads (`community://<slug>`), with no editor release; promote prints the command, a draft until published |
| **component** | one part to drop into an app: a review window, a decisions panel, a chart | `contrib/components/<slug>/` | a library prefab (`library/prefabs/<slug>/`), then the existing `library:check` → `library:build` → `publish-library.yml` route to the editor's Library panel |

Graph fragments for the agent (`list_examples` / `get_example`, `docs/node-catalog/examples/`) are a third route, for a
pattern rather than a part; they have their own gate (`npm run catalog:examples`).

## 3. An entry

```
contrib/<kind>s/<slug>/
  contrib.json     the manifest
  README.md        what it is, how to use it, ## Provenance, ## What was stripped
  project/         a NodeGX v2 project folder (nodegx.project.json, components/, …)
```

A component's `project/` is a project that holds the component, as a library prefab's does.

`contrib.json`:

| field | what | rule |
|---|---|---|
| `slug` | the folder's name | kebab-case, 3–80, equal to the folder |
| `kind` | `template` or `component` | |
| `title`, `summary` | for the shelf card | 2–120 and 10–400 characters (the shelf's own limits) |
| `category` | `starter`, `data-app`, `dashboard`, `site`, `form`, `integration`, `game` | the shelf's categories |
| `origin` | `{ project, path }`: the project it came from and the folder inside it | the project's folder name, never a client's or a person's name; use a neutral label ("a quoting tool") when the folder is named after one |
| `licence` | `MIT` or `CC0-1.0`, nothing else (Richard's ruling, 2026-12-04) | the contributor attests they may give it under that licence |
| `readiness` | `prototype`, `used-once`, `production` | `_library`'s words: how far it has been used. A prototype is not promoted |
| `stripped` | what was removed or replaced, one sentence each | at least one; the harvest fills the first lines |
| `seed` | `{ data: "invented" \| "none", inventedNames: [...] }` | every person-shaped name in the data must be listed here |
| `testedOn` | `{ nodegx, date }`, optionally `mcp` | the NodeGX version it was last opened and run on |
| `allowedHosts` | `[{ host, why }]` | a public API the app calls (`api.openai.com`), with the reason; never a server of yours |
| `scrub` | `{ by, denyTerms, at }` | written by the harvest; leave it |

## 4. The path: harvest, fix, land, promote

The steps an agent follows from **another project's session** are in [`HARVEST-SKILL.md`](HARVEST-SKILL.md). In short:

1. **Stage** (any session; writes only outside this repo):
   `node <this repo>/scripts/contrib/harvest.mjs --from <project folder> --slug <slug> --kind template`.
   It copies the project to `<tmp>/nodegx-contrib/<slug>/`, leaving out everything the origin project gitignores,
   everything that never travels, NodeGX's own starter assets, and the project's own records about itself (`seed/`,
   fixtures, `docs/`, `CLAUDE.md`, screenshots). It builds a **deny list from the source**: its `.env` values, the
   emails, hosts and home folders in it, the names in its data. The list is held in memory, never written. It scans the
   copy and writes `HARVEST-REPORT.md` there (every match masked), with a draft `contrib.json` and `README.md`.
   When the NodeGX app is one folder of a larger project, add `--deny-from <folder>` for each other folder that
   holds its real names (its notes, its other tools). They are read for deny terms and nothing is copied from them.
2. **Fix** in the staged copy: replace the data with invented data, swap hosts and addresses for reserved ones, fill
   the manifest and the README. Run the same command again (no `--fresh`) to re-scan. Repeat until it says
   `scrub: nothing found.`
3. **Land** (a session in this repo): the same command with `--land`. It re-scans with the source's deny list, runs
   the project validator, and only then copies the entry into `contrib/<kind>s/<slug>/`. Read the diff before you
   commit it: see §6.
4. **Promote** when it has been used at least once: `npm run contrib:promote -- <slug>`.

## 5. The gate

`npm run contrib:check` reads every entry; `--entry <dir>` reads one anywhere; `--deny <file>` adds terms (a file kept
outside the repo, one per line). For each entry:

1. the manifest: every field above;
2. the README: a `## Provenance` section naming the origin project, and a `## What was stripped` section;
3. the scrub (`scripts/contrib/scrub.mjs`): paths that never travel; secrets by shape (private keys, cloud, GitHub,
   Slack, Stripe, model-provider and Telegram tokens, JWTs, `password = "…"`); emails outside the example domains; IPs
   outside loopback and the documentation ranges; hosts that are not generic; home-folder paths; person-shaped names
   in data the manifest does not declare invented; every deny term;
4. the project: `npm run validate:project` (SUB-006's semantic validator) on `project/`, exit 0;
5. the backend's files, when the project carries them: `nodegx.automations.json` and `nodegx.security.json` parse,
   every step a workflow points at exists, a `propose` step has an `approved` and a `rejected` route and no `next`,
   and each rule names who in the backend's words (`public`, `authenticated`, `creator`, `nobody`, `role:<name>`).

Two entries may not share a slug, even a template and a component: `contrib:promote <slug>` names one entry.

`npm run contrib:check:self-test` builds entries in a temp folder and proves each rule fires. Both run in CI, in
`.github/workflows/pr.yml`, job Lint, beside `canon:check`.

## 6. What the gate cannot see

Say it plainly, so nobody trusts the gate further than it reaches:

- **A real name in prose or in a graph.** In CI there is no deny list (a list of real names cannot be committed). The
  person-name rule reads JSON values under name-like keys; a client's name typed into a heading, or inside a
  `Static Data` node's text, is caught only by the deny list at harvest time, and only if the source carried it.
- **Pictures.** Images are not read. A screenshot folder is stripped at harvest; an image a component uses is checked
  by a person.
- **What the data means.** Invented rows that copy a real client's prices or a real learner's plan pass every rule.

- **Whether a workflow runs.** The check of the backend's files reads their shape with no backend. It does not know
  the step kinds or their params, and `validate:project` reads components only, so for a template with no page the
  proof is a drive: start a backend from the project and run it (`W3RW-GATEBLINDTOBACKEND`).
- **Plain code beside the backend** (a page in `window/`, scripts in `tools/`). It is scanned like every file, and
  never run.

So a person reads the diff of every landing. The gate makes that reading short; it does not replace it.

## 7. Open

- **The licence** was ruled on 2026-12-04: a contribution is MIT or CC0-1.0, the gate refuses anything else, the
  same choice the editor's **Share as template** attests. NodeGX's own packages are a separate question
  (`dev-docs/reviews/backend-first-canon-2026-12-03.md`, "Rulings of 2026-12-04").
- **Who may promote.** Today promoting a template is a command in nodegx-community, run by a person; a component
  reaches users when someone runs the library workflow.
