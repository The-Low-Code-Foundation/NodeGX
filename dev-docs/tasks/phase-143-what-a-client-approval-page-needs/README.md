# Phase 143 — What a client approval page needs

> **Ruled 2026-12-19** (Growth Studio, `docs/rulings/2026-12-19-round-1-checks.answers.md`): *"If NodeGX gives security
> benefits, we go there and do whatever upgrades are necessary to make it fully work with no compromises."* The same
> day, on the open bug GUILD-NEVERBINDSAPP: fix it, with no compromise.

**Lane 9 (the backend). Prefix: `NCB`.** Built 2026-12-19 on branch `claude/approval-page-upgrades-b3bea1` (off
cline-dev at `5a67b29df`), in a session started from Growth Studio's. **State:** ✅ built, all seven, each tested on
Node and on Cloudflare's runtime (workerd, `wrangler dev`). Not merged, not pushed.

## 1. Why

Growth Studio sends drafts to clients for approval before they go out under the client's name. The approval page is
specified in `~/vscode_projects/growth-studio/kit/approvals/approval-page.md`: § 5 is the security bar it must meet,
§ 7 compares building it in NodeGX with a backend written by hand, and § 8 lists what NodeGX lacked. Richard chose
NodeGX on the condition that nothing in § 5 is given up. These are the seven things § 8 asked for.

## 2. The tasks

| Task | What it does now | Proven by |
|---|---|---|
| **NCB-001** ✅ | Mail goes over Brevo's HTTP API (`email.json` `transport: "api"`), so the e-mailed sign-in code and every other e-mail flow run on a Cloudflare Worker, where SMTP cannot. A Brevo 4xx is not retried. `set_backend_email_config` sets the transport, the endpoint and the key. | `tests/ncb-001-mail-over-http.test.ts`, the mail cases in `tests/ncb-workerd.test.ts` |
| **NCB-002** ✅ | A collection marked `appendOnly: true` refuses update and delete from every path (the admin key, keys, workflows, functions, batch, import, schema changes, and a cascade from another delete, refused before anything is deleted). A refusal answers 409 and writes `data.append-only.refused` to the audit. The mark cannot be taken off by any route. Fixes **GUILD-NEVERBINDSAPP**. | `tests/ncb-002-append-only.test.ts`, the add-only cases on workerd |
| **NCB-003** ✅ | Sessions are kept as SHA-256 hashes (old plaintext rows rewritten on start). `sessions.carry: "cookie"` carries the sign-in in an `HttpOnly`, `Secure`, `SameSite=Strict` `__Host-` cookie; the page's scripts hold only a marker. The Sign-in page has the switch. Impersonation now mints its own session each time. | `tests/ncb-003-sessions.test.ts`, the session cases on workerd |
| **NCB-004** ✅ | The limits on sending and checking e-mailed codes, magic links, resets and verifications are kept in storage (`_RateBucket`, hashed keys), so they hold across a restart and a new Durable Object instance. The front Worker names the caller from `CF-Connecting-IP` and drops any forwarding header the caller wrote. | `tests/ncb-004-durable-limits.test.ts`, the limit cases on workerd (with `wrangler dev` stopped and started on the same storage) |
| **NCB-005** ✅ | `files.json` `privateByDefault: true` makes every upload private; only the admin credential can still publish one. The Upload File node already uploaded privately (the stale docblock saying otherwise is corrected). Fixes **NCB-PRIVATENOOWNER** (a private file nobody signed in uploaded was readable by every person). On the Files page and in `configure_backend_files`. | `tests/ncb-005-private-files.test.ts`, the file cases on workerd |
| **NCB-006** ✅ | `security.json` `newCollections: "closed"`: a collection with no rule for an operation refuses it to all but the admin and an unbound key, until a rule is written. On the Permissions page and in `set_backend_enforcement`. | `tests/ncb-006-closed-collections.test.ts`, the closed cases on workerd |
| **NCB-007** ✅ | A test walks the whole route table as client A (an approver's session, and client A's studio key bound to a client-A user) with client B's ids in every path parameter, and proves nothing of B comes back and nothing of B changes. B's own callers, beside it, do see B's data. | `tests/ncb-007-tenant-walk.test.ts`, the tenant cases on workerd |

The workerd file runs every case above against one `wrangler dev`: 58 of 58. It is opt-in
(`NODEGX_NCB_WORKERD=1`, with Node 22.12 or later on the PATH for wrangler).

## 3. What the work found

- **A forged `X-Forwarded-For` was a new caller to every limit on Cloudflare** (measured on workerd before NCB-004):
  the front Worker passed the caller's own header through. Fixed in NCB-004 (`withCaller` in `cloudflare/front.ts`).
- **NCB-PRIVATENOOWNER**, logged in `dev-docs/bugs/` and fixed in NCB-005.
- **A collection rule cannot fence a create by tenant.** With create open on a collection, client A could write a row
  that says client B (the tenant walk's first run did). An app that separates customers writes rows through a cloud
  function that stamps the ACL from the caller's role. Written into `docs/runtime/BACKEND-ACCESS-CONTROL.md`'s
  checklist.

## 4. Not done here

- The per-address budget for sending a code is 5 per 15 minutes. The approval page's spec asks for 3. Not one of the
  seven; left for the page's own session to raise.
- A session has no cap on its whole life: `sessions.idleDays` ends it after that many days unused, and each use
  moves the end on. The approval page's spec asks for 14 days at most. Not one of the seven; left for the page's own
  session to raise.
- `configure_backend_auth_policy` (MCP) does not set `sessions` at all (neither the idle days nor the cookie). The
  admin app's Sign-in page does.
