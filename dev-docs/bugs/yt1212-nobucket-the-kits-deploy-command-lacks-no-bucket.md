---
id: YT1212-NOBUCKET
title: "The kit's CLAUDE.md gives the Cloudflare deploy command without `--no-bucket`, so an app with no uploads gets an R2 bucket it doesn't need"
status: open
severity: medium
area: create-nodegx / kit CLAUDE.md (`packages/create-nodegx/bin/create-nodegx.js` :122)
found: NodeGX YouTube series ep 1 (hiveclip session, take 2 day 5), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §1
---

What a person sees: Claude copies the kit's deploy command, `npx @nodegx/backend deploy cloudflare <the app's folder>`,
into the app's plan, architecture and to-do list. Only in conversation 5 did Claude notice that the putting-it-online
skill says to add `--no-bucket` unless the app takes uploads. Without the flag the deploy creates an R2 bucket
(`deployCloudflare.ts` :123, :773-776).

Where: `create-nodegx.js` :122 (also in the released create-nodegx 0.2.18) has no flag. The skill
(`profiles/core/skills/nodegx-putting-it-online/SKILL.md` :32) has it. `test/create.test.js` :803 asserts the
flag-less text.

Fix (small): make the kit's line match the skill, either with `--no-bucket` or by pointing at the skill for the exact
command. Update the test.
