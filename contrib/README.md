# contrib: templates and components from real projects

Templates (`templates/`) and components (`components/`) built in real projects, stripped of their content, for every
NodeGX user. How to contribute, the rule and the gate: [CONTRIBUTING.md](CONTRIBUTING.md). The steps an agent follows
from another project's session: [HARVEST-SKILL.md](HARVEST-SKILL.md).

**Entries: none yet.** The pipeline was set up and dry-run on 2026-12-03; the first real harvests are left for later,
each landed only with invented data (`dev-docs/DIRECTION.md` §0b, D9).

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
`docs/`, the agent notes).

**HiveClip's window** (`hiveclip/ui`, 193 component files): 1 host and 1 deny-term hit.

## Next candidates

| candidate | from | kind | what it needs before it lands |
|---|---|---|---|
| **metrics hub** | `the-money-printer/hub` | template, `dashboard` | an invented seed (a few made-up sites and a month of made-up events) written as a seed the template ships; a README for a stranger (what a collector posts, the scoped ingest key, the honesty rules in `functions/stats.js`, the decisions only the owner approves); the hub's tests kept only where they run on the invented seed; `testedOn` read on the release it is opened in |
| **coaching app** | `vh-learning-hub/app` | template, `data-app` | the most work: `hosting/` cut (the Cloudflare route replaces it); every component that names a learner or the coach rebuilt on invented people; the vendored kits checked for their own licences or replaced by the NodeGX kit equivalents; the privacy page rewritten as a template; Digital Bricks' branding and strings replaced |
| **review window** (Cairn / Quotes style: confirm, later, reject over a plain-code engine's proposals) | `brain/ui`, and the quoting tool's accept / reject / edit | component, `integration` | scrubs clean today; needs a small invented backend of proposals so it runs on its own, a README that names the contract a plain-code engine writes to, and a decision on whether it waits for the approval step (D9 direction 2) or ships as the record-and-status pattern it is today |
| HiveClip's window | `hiveclip/ui` | component | one host; mostly specific to HiveClip's engine, so a later candidate |
