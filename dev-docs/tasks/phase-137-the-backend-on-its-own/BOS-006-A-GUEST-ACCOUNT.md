# BOS-006 — A guest account

**Phase:** [137](README.md) · **Kind:** product (backend auth, the client) · **Depends on:** **R3**, BOS-005's game
brief · **State:** 📋 scoped, not to start before R3.

## 1. What is missing

A game wants a player to play first and sign up later, keeping their saves. The backend has password, magic link,
email code and OAuth sign-in (`src/auth/`, `src/server/oauth-routes.ts`) and no guest: `rg -i "anonymous|guest"
src/auth` finds only the sign-up rule evaluated "for an anonymous principal".

## 2. Scope

- `POST /users/guest` (allowed only when `nodegx.security.json` says `guests: "public"`, default `nobody`): a user with
  no username, email or password, a session, and a `guest: true` flag the rules can name (`"role:guest"` or a new
  `"guest"` value: decided with the rule vocabulary's owners, `src/admin/app/ruleVocabulary.ts`).
- **Upgrade in place:** sign-up or any sign-in while a guest session is held turns the same user into a full account,
  so every row it created stays its own (`creatorOwns`). Linking into an account that already exists is refused in
  words in the first version (merging two players' saves is a ruling, not a default).
- A sweep of guests idle for N days (default 30), in the backend's existing schedule (`ScheduleClock`), with their rows.
- The dashboard's Users page filters guests out by default and counts them.
- `@nodegx/client`: `auth.guest()`; `signUp` and `logIn` upgrade a held guest session.

## 3. Acceptance criteria

1. A guest saves a score, signs up, and the score is still theirs; another player still cannot change it.
2. `guests: "nobody"` (the default) refuses the route.
3. The sweep removes an idle guest and its rows, and nothing else (a mutant that sweeps by `createdAt` alone is red).
4. Rate limits: guest creation is its own bucket (a script cannot mint ten thousand players).
