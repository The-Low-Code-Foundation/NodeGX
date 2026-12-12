---
id: YT1212-NOBUCKET
title: "The kit's CLAUDE.md gives the Cloudflare deploy command without `--no-bucket`, so an app with no uploads gets an R2 bucket it doesn't need"
status: fixed
severity: medium
kit: create-nodegx
area: create-nodegx / kit CLAUDE.md (`packages/create-nodegx/bin/create-nodegx.js` :122)
found: NodeGX YouTube series ep 1 (hiveclip session, take 2 day 5), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §1
commit: see `git log --grep YT1212-NOBUCKET` (w4-yt1212, 2026-12-12)
regression: packages/create-nodegx/test/create.test.js "Beta S3: the folder gets the Cloudflare deploy as a skill, the notes name it, and the practice round no longer says data cannot go there"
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

**Fixed 2026-12-12 (w4-yt1212).** The kit's notes (`create-nodegx.js`) now give `deploy cloudflare <the app's folder> --no-bucket` and say to leave the flag out only when the app takes uploads, as the putting-it-online skill does. The plain-code-beside skill's copy of the command has the flag too. The test fails any line in the notes or those two skills that gives the command with a folder and no `--no-bucket`.
