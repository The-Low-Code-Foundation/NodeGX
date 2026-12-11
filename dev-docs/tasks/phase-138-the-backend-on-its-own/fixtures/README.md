# Phase 138 fixtures

Invented data only.

- `tide-table/` — a backend-only project (BOS-003): `metadata.backendOnly`, two declared collections (`Score`, `Save`),
  locked rules with `Score` readable by anyone and written by its maker, and one callable workflow (`submit-score`,
  BOS-002) that keeps a player's best score. No page, no router, no cloud function: `deploy cloudflare` runs neither the
  bundler nor the site build for it. Made in the shape `create_project` `backendOnly` writes, with the rules and the
  workflow added.
- `hello-function/` — one graph cloud function (`__cloud__/hello`: Request → Response) and its registry entry, copied
  into a copy of `tide-table` by BOS-003 AC3's spec to show the bundler then runs and nothing else changes.
