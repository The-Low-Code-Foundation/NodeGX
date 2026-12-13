# Phase 140: A back office for staff

**Scoped and built:** 2026-12-11, stream s3, on branch `s3-staff-backoffice` cut from `backend-first` at `7ac53c6a2`.
**State:** ✅ BUILT on the branch (SBO-001 to SBO-006). It is not merged. **Rulings R1–R5 are owed** (§5). Each one
was carried on with the recommendation, and each can be reversed. **Prefix:** `SBO`. **Source:** ranked item 6 of
the December backend audit (`dev-docs/reviews/backend-audit-2026-12.md` §6): *a back office for staff, not only an
operator*.

**What it is:** the backend's dashboard (`/_admin`) can now be given to a member of staff for part of the work. Marie
at the counter signs in and sees the **Orders** and nothing else. She sees the fields she was given, she may change
the ones she was allowed to change (the status, a note), and the backend refuses everything else, whatever she sends
it. The admin still has every page. The read-only admin credential still reads everything and writes nothing. The
dashboard works on a phone.

**What it is not:** a second app, or a custom admin builder. Staff work in the same dashboard, on pages the admin
chose for them. A person who needs a custom screen still asks Claude to build one in their app.

---

## 0. The words, explained once

| word | what it means here |
|---|---|
| **operator** | the person who runs the backend: schema, permissions, keys, server. An **admin** (a `_User` with `adminAccess` `full` or `readonly`, or the admin credential). Unchanged by this phase. |
| **staff** | a signed-in person who is **not** an admin, but has a role that has been given some back-office pages. The dashboard calls their access `staff`. |
| **back-office page** | a page of the dashboard that staff can be given. There are two kinds: **one per collection** (`collection:Order`, the records of that collection), and **registered pages** that another feature adds (the s1 inbox, the s5 Journeys page). |
| **grant** | what one role is given, kept in `<dataDir>/backoffice.json`: its `pages`, and per collection which `fields` it sees, which it may `edit`, and whether it may `create` and `delete`. A person with several roles gets all of their roles' grants together. |
| **page gate** | the check the backend runs before every back-office route (`access: { kind: 'page', … }` in the route table). It lets through an admin, or a signed-in person one of whose roles has the page, and refuses anyone else. It runs on the server. Hiding a page in the menu is only a convenience. |

---

## 1. Why

The audit found that the dashboard was all or nothing. An admin sees and changes everything. Anyone else sees
nothing. A shop owner with one employee had to hand over the whole backend (schema, keys, secrets, every customer)
or build a separate admin screen. Most small apps need something in between: *"she can check the orders and mark
them ready."*

---

## 2. What was there (measured 2026-12-11)

| # | fact | consequence |
|---|---|---|
| 1 | Dashboard access was `adminAccess` on `_User`: `full`, `readonly` or none (`src/admin/AdminDashboardRoutes.ts`, login). Anyone without it was refused at login. | Staff needed a third answer, and a new admin tier would not do, because staff are not operators. Staff stay `kind: 'user'` principals with roles. |
| 2 | Every route declares a `RouteAccess` (`src/server/HttpServer.ts`, ROUTES), and `checkAccess` applies it in one place. The read-only admin tier is refused for any non-GET there (`src/admin/readonly.ts`). | A new access kind `page` slots into the same gate. Nothing about the existing routes changes. |
| 3 | Per-backend dashboard settings already live as data-dir JSON read on each request (`views.json`) and are written through `writeDataJSON`, which mirrors into the Durable Object on Cloudflare (`src/config/dataDirStore.ts`). | `backoffice.json` follows the same pattern and works on the Worker with no extra code. |
| 4 | Admin writes from the Collections page go through `facade.raw*`, which applies no ACL. | The office routes do the same (ruling R1). |
| 5 | `src/admin/ui/styles.css` had no `@media` rule. At 390 px every page ran 237–308 px off the right edge (P121-TWO004-ADMINNARROW). | SBO-004. |

---

## 3. Tasks

### SBO-001 ✅ Access by role, page by page and per collection, enforced on the server

- `src/admin/office/model.ts` defines the grant, a strict validator and the resolver (`officeAccessFor`).
  `src/admin/office/store.ts` reads and writes `backoffice.json`. If the file is invalid, the back office stays shut
  with a 500 that names the file; the admin's own pages keep working.
- `src/server/admin-office.ts` holds the routes:
  - `GET /admin/backoffice` (admin): the grants and the pages that can be granted.
  - `PUT /admin/backoffice/roles/:role` (admin): replaces one role's grant. It creates the role if it is new and
    adds people by email, username or user id. A name that matches nobody refuses the whole call, before anything is
    written.
  - `DELETE /admin/backoffice/roles/:role` (admin): takes the role's grant away.
  - `GET` and `POST /admin/office/:collection`, and `GET`, `PUT` and `DELETE /admin/office/:collection/:id`, gated
    by the page `collection:<name>`. What they answer:
    - A list returns only the granted fields.
    - A filter or sort on a field that is not shown is refused. Of the query operators, only comparisons are
      allowed, so `$inQuery` and its kind cannot reach another collection.
    - A write of a field that is not in `edit` is refused with a 403 that names the field and says what may be
      changed. Nothing is saved.
    - `create` and `delete` are refused unless granted.
    - Every write is in the audit trail with the person as the actor and the field names, never the values.
- `_admin/whoami` is gated on the back office as a whole (`page: '*'`). It answers `office: {pages, collections}` for
  staff, and `null` for an admin.
- Login: a person without `adminAccess` whose roles reach any page signs in with access `staff`. Anyone else is
  refused with the same sentence as before.

**ACs:**
- Marie (role `staff`, granted Order with `edit: ['status','note']`) gets 200 on her list, can change the status and
  the note, gets a 403 on `total` and on Customer, and a 401 on every operator page (the admin gate, as for any non-admin). ✅
- Anonymous gets 401. A person with no grant is refused at login. The admin keeps everything. ✅
- The read-only token reads the office and its writes are refused. ✅
- Removing the grant shuts her out. ✅

### SBO-002 ✅ A generic way for a page to say which roles see it

- `src/admin/office/pages.ts`: `registerOfficePage({id, label, roles?})`, called from the page's own module. The
  page's routes say `access: { kind: 'page', page: '<id>' }`, and its nav entry says `page: '<id>'`
  (`src/admin/app/nav.ts`).
- `roles` is the default: the s1 inbox can say `roles: ['approver']`, and approvers see it with no setting.
- A grant can also name the page for any other role.
- An unknown page id in a grant is refused, so a typo cannot quietly grant nothing.
- The siblings' hand-over note is `s3-staff-backoffice-page-access.md` in the shared notes folder.

**AC:** a test page `p140-inbox` with `roles: ['approver']`: the approver signs in as staff, whoami lists the page, and
the approver is refused Order. A grant naming the page for `clerk` is accepted. ✅

### SBO-003 ✅ The staff view in the dashboard

- `src/admin/app/views/office.tsx` (`#/office/:collection`, `#/office/:collection/:id`, `#/office/:collection/new`)
  shows a list, cards on a phone, and one record with a box for each field the person may change.
- `src/admin/app/office.ts` builds the staff menu ("Back office", one entry per granted collection) and hides every
  entry the person was not given.
- The top bar shows a `staff` chip. The admin notices and the enforcement chip are hidden from staff.

**AC:** staff see only their pages in the menu, and the record page shows the fields that cannot be changed as text,
not as boxes. Graded in the phone drive (SBO-004). ✅

### SBO-004 ✅ A narrow layout (fixes P121-TWO004-ADMINNARROW)

- At 720 px and below (`@media (max-width: 720px)` at the end of `src/admin/ui/styles.css`):
  - the sidebar becomes a **Menu** button that opens it over the page;
  - the top bar wraps;
  - grids become one column;
  - drawers and dialogs take the full width;
  - inputs are 16 px, so iOS does not zoom;
  - the office list becomes cards.

**AC:** `tests/p140-staff-backoffice-phone.test.ts` drives Chrome at 390 × 844 (mobile, DPR 2) over CDP.
- What it measures: overflow against the **device** width, because mobile Chrome widens `innerWidth` to fit
  overflowing content.
- Marie's orders, menu and edit: 0 px over.
- The admin's 18 pages: 0 px over.
- The edit saves on the server, and the total never reaches the page.
- 3/3 green.
- **Control arm** (the `@media` disabled): 3/3 red, `over: 237`, culprit `div.topbar`.

Screenshots are in [`shots/`](shots/): `p140-phone-staff-orders.png`, `p140-phone-staff-menu.png`,
`p140-phone-staff-order-edit.png`, `p140-phone-admin-collections.png`, `p140-phone-admin-permissions.png`.

### SBO-005 ✅ Graded on Node and on the Cloudflare Worker, over HTTP

- The same HTTP cases (`tests/helpers/p140-staff.ts`) run against both targets. Each test starts the real service.
- **Node:** `tests/p140-staff-backoffice.test.ts` runs the shared cases plus the registered page, dev-open, the
  invalid file and the read-only token: 20/20.
  - Mutants: with the page gate off, 3 red. With the field refusal off, 4 red.
- **Workerd:** `tests/p140-staff-backoffice-workerd.test.ts` bundles the Worker from this source with `buildWorker`
  and runs `wrangler dev --local`: 16/16, about 12 s.
  - It is opt-in: `NODEGX_P140_WORKERD=1`, and `NODEGX_WRANGLER=<path to wrangler.js>` if wrangler is not on the path.

### SBO-006 ✅ The kit side: one tool call

- `set_backoffice_access` (write) and `get_backoffice_access` (read) are in noodl-mcp's deferred `backend` group, so
  the resident surface is unchanged: 8280 tokens, 21 tools.
- *"Give Marie access to orders only"* is:

      set_backoffice_access { role: "staff", collections: { Order: {} }, addMembers: ["marie@…"] }

- Naming only people keeps what the role already has. `remove: true` takes the access away.
- **AC:** `packages/noodl-mcp/tests/p140BackofficeTool.test.ts` runs over MCP against the backend **bundled from this
  source** (in a worktree `dist/` is the primary checkout's build). After the one call, Marie signs in, may change the
  status and not the total, and is refused the customers. 7/7. Mutant (the tool drops `addMembers`): 4 red.

---

## 4. How the siblings plug in (s1 inbox, s5 Journeys)

1. In the page's own module: `registerOfficePage({ id: 'inbox', label: 'Inbox', roles: ['approver'] })`.
2. Its routes: `access: { kind: 'page', page: 'inbox' }`. Its audit actions go in `src/ops/audit-actions.ts` as
   usual: page routes need one, like admin routes.
3. Its nav entry: `page: 'inbox'`, so staff who have the page see it in the menu.

**Expected merge conflicts, both mechanical:**
- `tests/ops-rate-limit.test.ts`: each branch moves the reviewed `admin` count. This branch moves it 106 → 114. Add
  the other branch's routes on top.
- `src/server/HttpServer.ts`: each branch adds routes to the table.

---

## 5. Rulings owed (Richard)

Each was carried on with the recommendation. Each is reversible.

**R1. Do the app's own rules bind staff in the back office?**

> **Ruled 2026-12-13 (`n-staff`): "Yes, invariant rules still apply"**, against what was built. Built the same day on
> `w4-integration`: the grant still decides who may touch a collection (no collection rule or row ACL is asked of
> staff), and the record's own `onlyWhile` rules (a condition, `moves`, `frozen`, a delete that is `never`) now hold
> for staff writes and deletes, on Node and on a local Worker. An admin still overrides them. The text below is the
> original question, kept as it was asked.

- *Recommended: no.* A grant makes staff a **narrowed admin** on what they were given. They see every row of a
  granted collection and write through the same admin path the Collections page uses. The app's `security.json`
  rules do not apply to those writes: collection permissions, row ACLs, `moves`, `frozen`.
- What the person decides is *"what may Marie touch"*, in one place, on the Roles page or with one tool call.
- The alternative is to run staff writes through the app's rules as Marie. It is safer for `moves` (an order could
  only go `new → packed → ready`), but it means every grant has to be squared with the app's rules, and a grant
  could show Marie a page whose saves the rules then refuse.
- Follow-up if wanted: let a grant say `followRules: true` for a collection.

**R2. May the backend's own collections (`_User`, `_Role`, …) be granted?**
- *Recommended: no.* They are refused. A "staff can manage users" grant would be a second admin. That is what the
  read-only and full admin tiers are for.

**R3. May staff change links, files and relations?**
- *Recommended: not in this phase.* The server allows any field in `edit`. The staff page shows links, files and
  relations as text marked "changed by an admin", because it has no picker for them yet.

**R4. Where does a person set a grant?**
- *Recommended: on the Roles page, as a "Back office" section per role.* Not built: today it is one tool call, or
  `PUT /admin/backoffice/roles/:role`.

**R5. Phone layout breakpoint.**
- *Recommended: 720 px.* The P121 measurement found the layout fits from 768 px up, so 720 px leaves margin for
  tablets in portrait.

---

## 6. What is left

- **The Roles page UI for grants (R4).** Today an agent or the API sets them.
- **Row-level scoping for staff.** For example, "Marie sees only her shop's orders". A grant is per collection and
  per field, not per row.
- **`moves` and `frozen` for staff (R1's alternative).** Staff can set a status to any value. A select of allowed
  values would be the first step.
- **Pickers for links, files and relations on the staff page (R3).**
- **"Preview as role"** for the admin: see the dashboard as Marie would.
- **The workerd spec is opt-in.** It needs wrangler and about 12 s. It is not part of a default run.
- **The board.** This phase is not on `BOARD.md` yet. It goes there when the branch is merged.

---

## 7. Evidence

The commits on `s3-staff-backoffice`:

| commit | what |
|---|---|
| `7951d1f03` | the feature: grants, page gate, office routes, staff view, narrow layout |
| `40d52d1c0` | the workerd spec, 16/16 |
| `ccb0aea77` | the 390 px drive and screenshots, 3/3, with a control arm that is red |
| `b2cf13b52` | the reviewed tallies this moves: route counts, the route walk, the nav agreement |
| `c81d9bd42` | the MCP tools, 7/7 |

The existing specs the change touches were run on the branch, and all are green:
`ops-audit`, `ops-rate-limit`, `admin-cors-devopen`, `bmg-014-first-admin`, `admin-dashboard`, `bmg-004-users`,
`isl040-account-columns`, `p115-hst014-cloudflare-deploy`, `security-enforcement`, `bmg-011-files-backups-ops`,
`def045`, `dep-002`, `deploy-assets`, `feed-drive`, all of `tests/admin-app/` (18 suites), and noodl-mcp's
`toolDisclosure`, `backendTools`, `bootstrap`, `openProject`, `bindOnCreate`, `own018CallTool`, `own026GroupWrite`,
`p109FindToolsPhrase` and `npmauditMcpReadme`.
