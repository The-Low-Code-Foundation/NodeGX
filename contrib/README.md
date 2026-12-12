# contrib: templates and components from real projects

Templates (`templates/`) and components (`components/`) built in real projects, stripped of their content, for every
NodeGX user. How to contribute, the rule and the gate: [CONTRIBUTING.md](CONTRIBUTING.md). The steps an agent follows
from another project's session: [HARVEST-SKILL.md](HARVEST-SKILL.md).

## Entries

| entry | kind | from | readiness | landed |
|---|---|---|---|---|
| [**review-window-on-propose**](templates/review-window-on-propose/README.md): a backend with no pages whose workflow waits for a person at a `propose` step, and a window in plain code where they approve, change or reject | template, `integration` | `the-money-printer/hub` | prototype: run on a local backend built from the branch that has `propose`; not deployed, not used in an app | 2026-12-12 |
| [**review-window**](components/review-window/README.md): confirm, later or reject what a plain-code engine proposes, over a `proposals` collection | component, `integration` | `brain/ui` | prototype: not yet used in an app, and not driven with enforcement on | 2026-12-04 |

The pipeline was set up and dry-run on 2026-12-03 (`dev-docs/DIRECTION.md` §0b, D9). Each entry is landed only with
invented data, and promoted (`npm run contrib:promote`) only after it has been used once.

## The dry run, 2026-12-03

`scripts/contrib/harvest.mjs` was run on four NodeGX projects in Richard's folder, staged in a scratch folder outside
every repo, and nothing was landed. Counts only; the matches themselves stay out of this repo.

**The Money Printer's metrics hub** (`the-money-printer/hub`, 88 component files), the full loop:

| step | what happened |
|---|---|
| first scan, before the harvest followed `.gitignore` | the gate found the owner's local credential (`.local/owner.json`: a password assigned a value, an email), 14 ingest and agent key files, the hub's live domain and the Cloudflare account's `workers.dev` subdomain in its README, the owner's address in `tools/setup.mjs` |
| fixes to the harvest it prompted | follow the origin project's `.gitignore` (43 files never copied, `.local/` among them); leave out NodeGX's own starter assets (62 files, the editor adds them back); `.local/` and `.nodegx-hold.json` added to what never travels; `opennoodl.dev` (the NodeGX schema URL in every component) added to the generic hosts; an email's bare local part (`owner`) no longer a deny term |
| second scan | 5 host findings (the live domain ×3, the account subdomain, one `https://x/` in a test), 3 emails (the owner's ×2, one synthetic in a test), 14 deny-term hits (the same hosts) |
| fixes in the staged copy | the domain → `hub.example.com`, the subdomain → `<app>.<your-subdomain>.workers.dev`, the addresses → `example.com` ones, the manifest and README filled |
| third scan, and the validator | `scrub: nothing found.`; `validate:project` 0 errors, 1 warning, 352 nodes. A control copy with one dangling connection failed the gate on the validator |
| landed? | **no.** It has no seed (the real `seed/seed.mjs` was stripped and not yet re-invented), and its README is the hub's own, written for one owner |

**Digital Bricks University** (`vh-learning-hub/app`, 499 component files): 160 gitignored files and 10 fixture files
stripped; then 210 deny-term hits, 47 hosts, 7 IPs, 7 emails and 1 assigned secret. Most sit in `hosting/` (deploy
scripts and the live server's notes), the vendored kits' bundles and source maps, and components that name real
people (a learner-adding cloud function, the roster, sign-in pages).

**Cairn's review window** (`brain/ui`, 64 component files): **nothing found** after the strip (22 gitignored files,
`docs/`, the agent notes). **Landed 2026-12-04** as `components/review-window`:

| step | what happened |
|---|---|
| stage | `--component` App, Pages/Review, Rows/ItemCard, Rows/SourceRow, Rows/LineRow: 15 component files kept, 48 left out; `scrub: nothing found.` |
| rework, in the staged copy | the page rewired from the origin's own local server to a NodeGX `proposals` collection (`Noodl.Records`), everything about meetings cut, the rows renamed for a stranger; an invented seed (9 proposals, a made-up bicycle shop, 4 invented people), an example engine in plain code, `nodegx.security.json` with the status moves and frozen fields |
| read by eye | the scan was clean, but a node comment still named a real person (the deny list held the home folder's name, not the first name), and labels, comments and one placeholder still spoke of the origin (meetings, its desktop shell, a dated proposal, a real first name); all rewritten |
| drive, on a throwaway copy | a fresh local backend, the seed imported: the page drew, Confirm / Later with a note / the `r` key saved and redrew, a proposal written while open appeared within 10 s, the engine proposed and read the decisions; a status outside the four words was refused |
| what the drive found in NodeGX | `provision_backend` drops a declared table's indexes and writes `indexes: []` over them (CONTRIB-RW-INDEXERASED); `validate:project` passes a For Each whose template names no component (CONTRIB-RW-TEMPLATEUNCHECKED), so the gate would not have caught a template left out of a harvest |
| land | `scrub: nothing found.`, `validate:project` 0 errors, `contrib:check` exit 0 |

**HiveClip's window** (`hiveclip/ui`, 193 component files): 1 host and 1 deny-term hit.

## The first template, 2026-12-12

`templates/review-window-on-propose` is the review window as D9's third step asked for it (`dev-docs/DIRECTION.md`
§0b): the approval the Money Printer's hub built by hand, rebuilt on the `propose` step and taken through the
pipeline as a stranger's contribution would go. The full account, with the proof run and the decisions owed, is
`dev-docs/reviews/w3-review-window-2026-12-12.md`.

| step | what happened |
|---|---|
| stage | `--from the-money-printer/hub --kind template`: 108 files copied, 113 left out; the first scan found 56 deny-term hits, 5 hosts and 3 emails, all in the origin's README, tests and tools |
| rework, in the staged copy | none of the 108 files was kept. The backend was written new (four tables, the rules, one workflow with a `propose` step and the steps after a decision) and the window in plain code on `@nodegx/client`; five invented proposals from a made-up bookshop |
| scan | `--deny-from` the origin's notes, chat tool and daily review, and a deny file kept outside the repo: 367 terms, `scrub: nothing found.` |
| drive | a backend started from the staged project, enforcement on: one proposal changed and approved, one rejected, a restart, one approved at phone width; the later steps wrote their rows; five refusals answered as they should |
| what the pipeline got wrong, fixed here | a host finding printed the origin's live domain in the report; a `...` in the origin became a deny term; the scan read its own last report; the landed manifest kept the first scan's stamp; the gate read nothing of a template with no page; a template and a component could share a slug |
| what it still cannot do | run the backend's own validator on a workflow (`W3RW-GATEBLINDTOBACKEND`); say what a template with no page does in the editor's New Project picker (not measured: the report's decisions) |
| land | `scrub: nothing found.`, `contrib:check` exit 0, `contrib:check:self-test` exit 0 |

## Next candidates

| candidate | from | kind | what it needs before it lands |
|---|---|---|---|
| **metrics hub** | `the-money-printer/hub` | template, `dashboard` | an invented seed (a few made-up sites and a month of made-up events) written as a seed the template ships; a README for a stranger (what a collector posts, the scoped ingest key, the honesty rules in `functions/stats.js`, the decisions only the owner approves); the hub's tests kept only where they run on the invented seed; `testedOn` read on the release it is opened in |
| **coaching app** | `vh-learning-hub/app` | template, `data-app` | the most work: `hosting/` cut (the Cloudflare route replaces it); every component that names a learner or the coach rebuilt on invented people; the vendored kits checked for their own licences or replaced by the NodeGX kit equivalents; the privacy page rewritten as a template; Digital Bricks' branding and strings replaced |
| ~~review window~~ **landed 2026-12-04** as `components/review-window` | `brain/ui` | component, `integration` | to promote: use it once in a real app, with enforcement on, signed-in reviewers and a bound engine key; then `readiness: used-once` and `contrib:promote`. Shipped as the record-and-status pattern; the approval step (D9 direction 2) now exists, and `templates/review-window-on-propose` is the review window built on it. The quoting tool's accept / reject / edit is not in it (no edit: a proposal is frozen once written) |
| HiveClip's window | `hiveclip/ui` | component | one host; mostly specific to HiveClip's engine, so a later candidate |
