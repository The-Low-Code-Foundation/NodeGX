# BOS-005 — The proof: three plain-code briefs

**Phase:** [137](README.md) · **Kind:** drive · **Depends on:** BOS-001, BOS-002, BOS-003 · **State:** 📋 scoped.

## 1. Why

The canon's sentence is about what an AI coder does with it: "a plain-code app, game or site gets sign-in, records,
saves and leaderboards from NodeGX". That is graded by an agent that has never seen this phase, from the skill and the
packages alone, as P127 BKO-009 graded the backend kit.

## 2. The three briefs (in the person's words, given to the agent as they are)

1. **A site:** "My recipe blog is plain HTML. I want readers to sign in with an email link and leave comments, and I
   want to approve each comment before it shows."
2. **A game:** "A small three.js game where you dodge asteroids. Players sign in, their best score is saved, and there
   is a top-ten board. Nobody should be able to post a fake score by hand."
3. **A script:** "A Python script on my server counts visits to three websites every hour and sends the numbers to a
   dashboard I can look at."

Each brief exercises a different part: (1) magic link, a rule, the person in the loop by a status field and `moves`
(the step itself is the next phase); (2) sessions, upsert, a callable workflow that keeps the best score as the caller
(BOS-002); (3) a key scoped to one function or one collection, `all()`, 429.

## 3. Acceptance criteria

1. One agent (Claude Code, a fresh folder from `npm create nodegx`), each brief from its words alone: a backend-only
   NodeGX project (BOS-003) and plain code beside it using `@nodegx/client` (BOS-001); no fetch wrapper written.
2. Each deployed `--local` to workerd and driven: the site's comment waits for approval in `/_admin`; the game's board
   refuses a score posted with `curl` and the session of another player; the script's numbers show in the dashboard.
3. Every guess the agent made (asked or visible in its transcript) is a sentence added to the skill or a fix, listed
   here with its commit.
4. Cost and time per brief written down, beside P132 BWF-009's agent round ($3.97 for three workflows).

## 4. Gates

The drives are scripts in this folder (P132's `agent-round-*.mjs` are the model); each grades an outcome, never only
that a file exists.
