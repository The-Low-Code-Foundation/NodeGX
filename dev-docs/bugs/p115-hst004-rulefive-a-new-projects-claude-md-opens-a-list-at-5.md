---
id: P115-HST004-RULEFIVE
title: "seeded CLAUDE.md / AGENTS.md: \"Where the person sees this app\" quotes the canon's rule 5 with its number, so a new project's agent file has a list that starts at 5 with no 1 to 4"
status: fixed
commit: 3d1da541e
severity: low
area: agent config (`packages/noodl-editor/src/editor/src/models/template/agentConfig.ts` ~204–230, the canon quote; pinned verbatim by `packages/noodl-mcp/tests/p128CanonPin.test.ts`)
found: P115 HST-004 session 2, 2026-11-04, the CLAUDE.md `create_project` wrote into Fixture B
evidence: dev-docs/tasks/phase-115-online-on-your-own-account/fixtures/b-newsletter/CLAUDE.md
kit: core
regression: packages/noodl-mcp/tests/p128CanonPin.test.ts "P128 S1 — the seeded CLAUDE.md and AGENTS.md quote the canon"
---

`create_project` writes CLAUDE.md and AGENTS.md whose "Where the person sees this app" section quotes, verbatim, a
run of the canon's "For the agent (the rules, not copy)" section that begins at its item 5:

> 5. A fixed list (a language, a status) is a `Static Data` node holding a JSON array, …

Items 1–4 are not quoted, so the agent file shows a numbered list beginning at 5, which reads as if four rules were
lost. Same text in the OWN-034 runs' seeded files (`dev-docs/tasks/phase-112-your-own-nodegx/own-034/runs/*/app/*/CLAUDE.md`).

The quote is pinned word for word against `docs/CANON.md` (`p128CanonPin.test.ts`), so the fix is the canon lane's
call: quote from the rule's first word (dropping "5. "), number the rule apart in the canon, or quote the whole list.

**Seen again 2026-12-08** by the `guild` course's week 1 dry run (`guild/dryrun/week-1-margaux/Jardins Office/CLAUDE.md`):
the course's owners read this file in week 1. The fix by dropping "5. " passes `scripts/canon-check.mjs`, which compares
runs of words (`driftAt`, :110–116). See `dev-docs/reviews/guild-course-answers-2026-12.md` §9.

**Fixed.** 3d1da541e (overnight n2, 2026-12-11), the bug's first option (no canon change): `whereThePersonSeesIt` finds the rule by its words ("A fixed list") and quotes it without its number. Re-measured against `docs/CANON.md` v2 on backend-first first: still rule 5 there, still "5. A fixed list" in the seeded files. The pin test's two seeded-file cases gained the assertion (red 2/2 at b5241e958, green after); `node scripts/canon-check.mjs`: 23 quotes, every one word for word.
