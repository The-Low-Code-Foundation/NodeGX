---
id: NCB-PRIVATENOOWNER
title: "A private file uploaded by the admin credential, a cloud function or an API key was readable by every person: its row got no ACL, and no ACL reads as \"anyone\""
status: fixed
commit: 4b59e5014
kit: backend
regression: packages/nodegx-backend/tests/ncb-005-private-files.test.ts "a private file the admin (or a function, or a key) made is readable by no person"
severity: high
area: backend / files (`src/storage/MetadataStore.ts` create; `src/server/files.ts` assertReadable; `canAccessRecord` in `src/security/model.ts`)
found: P143 NCB-005 (Growth Studio's approval page upgrades), 2026-12-19, reading the upload path before adding `privateByDefault`
evidence: "With the old line restored (`if (Object.keys(entries).length) acl = entries;`) the regression case fails: a file the admin uploaded with `X-NodeGX-File-Private: true`, read by a different signed-in person, answers 200 (expected 403). With the fix, 403; the admin still reads it (200)."
---

`MetadataStore.create` gave a private file an ACL holding the uploader (when a person uploaded it) and the roles it was
shared with. When nobody signed in uploaded it (the admin credential, which is what a cloud function's file nodes and
a workflow send, or an API key) and it named no roles, the ACL had no entries and was left off the row. A row with no
ACL is readable by everyone (`canAccessRecord`: absent ACL = no row restriction), so `assertReadable` let every caller
the route's `files.read` rule admits read a file marked private.

Fix: a private file always carries an ACL, an empty one when it has no owner and no readers. Nobody but the admin, an
unbound server key and a signed address reads it. It mattered more with NCB-005's `privateByDefault`, which makes
every upload private, the ones a function makes included.

On a dev-open backend (loopback only, every rule off for rows), such a file stays readable as before: the files gate
lets an ACL that names nobody through while dev-open is on (`FileRoutes.assertReadable`), so
`p112-own023-file-url-host` (an anonymous private upload on a dev-open backend, then signed) still passes. Once the
rules are enforced it is closed.
