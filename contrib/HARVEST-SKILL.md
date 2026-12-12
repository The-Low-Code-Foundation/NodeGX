---
name: harvest-for-nodegx
description: Stage a NodeGX template or component from the project you are working in, stripped and scanned, ready to contribute to NodeGX for every user. Use when the person says "contribute this to NodeGX", "make this a template", "share this part with everyone", or when a NodeGX project here has a part other projects keep rebuilding (a metrics hub, a back office, a review or approval window).
---

# Harvest a NodeGX part for everyone

You are in a session for some project that is not NodeGX. That project has a NodeGX app (a folder with
`nodegx.project.json`), or a part of one, that other people would want. This skill stages it for NodeGX's `contrib/`,
following `contrib/CONTRIBUTING.md` in the NodeGX repo (read it first; its §1 is the rule).

**The rule: the method, never the content.** No secrets, no real people, no server addresses, no one's machine. Seed
data is invented. Every entry says where it came from and what was taken out.

**Where you may write.** Only the staging folder outside both repos. From this session you read the NodeGX repo and
run its script; you do not edit the NodeGX repo, and you do not edit this project for the harvest. Landing the entry in
NodeGX is a step for a session in the NodeGX repo.

## Steps

1. **Find the NodeGX checkout** (ask if you can't): the folder with `scripts/contrib/harvest.mjs`. Call it `$NODEGX`.
2. **Choose the slug and the kind.** A slug names the part, not the project (`metrics-hub`, `review-window`), in
   kebab-case. `template` for a whole app, `component` for one part (then pass `--component <path prefix under
   components/>` once per folder to keep).
3. **Stage:**
   ```bash
   node "$NODEGX/scripts/contrib/harvest.mjs" --from <the NodeGX project folder> --slug <slug> --kind template
   ```
   If the NodeGX app is one folder of a larger project, add `--deny-from <folder>` for each other folder of it that
   holds real names (notes, other tools): the scan then refuses those names too, and copies nothing from there.
   It prints what it stripped and what the scan found, and writes `HARVEST-REPORT.md`, `contrib.json` and `README.md`
   into the staging folder it names (`<tmp>/nodegx-contrib/<slug>/`). Exit 1 means there is work to do; that is normal.
4. **Fix, in the staging folder only:**
   - invent the data: new seed rows, made-up people (list them in `contrib.json` `seed.inventedNames`), made-up
     amounts; never a real row lightly edited;
   - replace hosts with `example.com`, `*.example` or `<app>.<your-subdomain>.workers.dev`; addresses with
     `owner@example.com`; IPs with `203.0.113.x`;
   - a public API the app calls stays, listed in `allowedHosts` with why;
   - fill every `<fill in>` in `contrib.json` and `README.md`; `origin.project` is this project's folder name, or a
     neutral label if the folder is named after a client or a person.
5. **Re-scan** with the same command (no `--fresh`, or your fixes are thrown away). Repeat until it prints
   `scrub: nothing found.` and no unfinished items.
6. **Hand over.** Tell the person: the staging folder, the report's last result, and that landing it is a session in
   the NodeGX repo running the same command with `--land`, then a PR. Do not paste the report's masked matches into a
   message to anyone else, and never write the deny list down.

## What the scan cannot see

A real name in prose or inside a graph node's text is caught only if the source project carried it somewhere the deny
list reads (its `.env`, emails, data). Pictures are not read. Read the staged copy once yourself before handing over:
headings, labels, sample text, images.
