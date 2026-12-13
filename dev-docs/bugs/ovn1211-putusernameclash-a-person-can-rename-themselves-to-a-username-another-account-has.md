---
id: OVN1211-PUTUSERNAMECLASH
title: A signed-in person (a guest included) can rename themselves to a username or an address another account has, through `PUT /users/:id`; the backend then holds two accounts with one name, and `/login` signs in whichever it finds first
status: fixed
severity: high
kit: backend
area: backend / `UserRoutes.updateUser` (`packages/nodegx-backend/src/server/users.ts`); `_User.username` has no unique index, so uniqueness is the doors' job, and signup, the admin Users page and the guest upgrade check it, this door does not
found: overnight 2026-12-12 n6-scoped-key-guest (measured while building the guest upgrade, audit 2026-12 item 9)
evidence: dev-docs/reviews/overnight-2026-12-11/n6-scoped-key-guest.md
commit: b7d0718c8
regression: packages/nodegx-backend/tests/ovn1211-put-username-clash.test.ts "OVN1211-PUTUSERNAMECLASH"
---

What a person sees: they can't sign in any more, or someone else signs in to their account's name. Measured
(2026-12-12, a probe on n6's sources): Ana signs up as `ana`, Bo as `bo`; Bo sends `PUT /users/<bo> { username: "ana" }`
→ 200; the backend lists two accounts named `ana`; `POST /login { ana, Ana's password }` → 200 as Ana only because her
row comes first. With the rows in the other order Ana is locked out, and Bo can no longer sign in by any name with his
own password. A guest (audit item 9) can do the same with no sign-up at all.

Fix: `updateUser` refuses a username another account has (400, code 202) and an address another account has (400,
code 203), as signup does, and as the guest upgrade does.

**Fixed in n6-scoped-key-guest (b7d0718c8, 2026-12-12).** `updateUser` checks both fields against the other accounts before it saves. Control: the two refusal cases fail without it.
