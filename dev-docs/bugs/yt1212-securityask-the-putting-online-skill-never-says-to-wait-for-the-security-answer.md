---
id: YT1212-SECURITYASK
title: "The putting-it-online skill's \"ask the security question\" is ambiguous and never says to wait, so Claude deployed before asking about the app's data"
status: open
severity: medium
area: create-nodegx / skill nodegx-putting-it-online (`profiles/core/skills/nodegx-putting-it-online/SKILL.md` :18-20)
found: NodeGX YouTube series ep 2 (hiveclip session, ep2-c1 turn 1), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §5
---

What a person sees: they ask to put the app online. Claude reads the skill, does a dry run, says "Since you're
already logged in to Cloudflare and the dry run passed, I'm deploying it now", and only afterwards answers the data
question itself.

Why: `SKILL.md` :18-20 says to "ask the person the security question from the practice round".
- It refers to a practice round this person never did.
- It never says to wait for the answer before signing in and deploying (steps 2–3).
- In `nodegx-practice-round/SKILL.md` :88-104 the question is one the person sends and the agent answers, so "ask
  the person" reads both ways.

Fix (wording): state the question in the skill itself, and say to ask it and wait for the answer before step 2.
