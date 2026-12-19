/**
 * What each privileged route is called in the audit trail (BAK-009).
 *
 * The action name is DECLARED, not inferred from the path, for the same reason
 * BAK-003's access classes are declared: an inferred name silently changes when
 * a route is renamed, and an audit trail whose vocabulary drifts is an audit
 * trail nobody can query. `tests/ops-audit.test.ts` walks the live route table
 * and fails when a state-changing privileged route has no entry here — so the
 * coverage question is answered at CI time rather than by whoever reviews the
 * next route.
 *
 * Only MUTATIONS are listed. Reads are not audited: they are in the access log
 * with actor, route and request id already, and recording every admin GET would
 * bury the entries that matter under dashboard polling.
 *
 * @module nodegx-backend/ops/audit-actions
 */

/** `METHOD pattern` → action name. */
const ACTIONS: Record<string, string> = {
  // Security surface (BAK-003) — the CLP/role/key edits an operator most needs
  // to be able to reconstruct after the fact.
  'PUT admin/permissions': 'permissions.update',
  'PUT admin/permissions/collections/:name': 'permissions.collection.update',
  'DELETE admin/permissions/collections/:name': 'permissions.collection.delete',
  // CWF-017. Changing who may call a cloud function changes what an anonymous
  // caller can make this backend DO, which is at least as reconstructable-after-
  // the-fact as a collection rule.
  'PUT admin/permissions/functions/:name': 'permissions.function.update',
  'DELETE admin/permissions/functions/:name': 'permissions.function.delete',
  'POST admin/roles': 'role.create',
  'PUT admin/roles/:name': 'role.update',
  'DELETE admin/roles/:name': 'role.delete',
  'POST admin/roles/:name/users': 'role.user.add',
  'DELETE admin/roles/:name/users/:userId': 'role.user.remove',
  // BMG-004. Who created, changed, disabled or deleted a person — and who
  // signed them out. The entry carries the KEYS changed, never the values.
  'POST admin/users': 'user.create',
  'PUT admin/users/:id': 'user.update',
  'DELETE admin/users/:id': 'user.delete',
  'DELETE admin/users/:id/sessions': 'user.sessions.revoke',
  // BMG-014. The first admin account, made from the manager's setup step with
  // the credential. Carries the new person's id; never the password.
  'POST _admin/setup': 'admin.setup',
  // BMG-002. A saved view changes what everyone's Collections page offers.
  // P140. Who gave a role which back-office pages, and what staff changed there (the keys, as for a user edit).
  'PUT admin/backoffice/roles/:role': 'backoffice.role.update',
  'DELETE admin/backoffice/roles/:role': 'backoffice.role.delete',
  'POST admin/office/:collection': 'backoffice.record.create',
  'PUT admin/office/:collection/:id': 'backoffice.record.update',
  'DELETE admin/office/:collection/:id': 'backoffice.record.delete',
  'PUT admin/views/:collection/:name': 'view.save',
  'DELETE admin/views/:collection/:name': 'view.delete',
  'POST admin/keys': 'apikey.create',
  // BMG-007. What a key may do changed — the entry an operator reads when a
  // script suddenly can (or cannot) write.
  'PUT admin/keys/:id': 'apikey.update',
  'DELETE admin/keys/:id': 'apikey.revoke',
  // P141. An admin ended an app a person had connected by signing in (Claude on the web, a custom connector).
  'POST admin/connections/:id/revoke': 'connector.revoke',
  // CWF-009. The entry records the NAME and never the value — the trail is a
  // queryable table, and a credential in one would defeat the point of a store
  // that refuses to read a value back at all. "Who provisioned STRIPE_KEY, and
  // when did it change?" is the question a live-key incident starts with.
  'PUT admin/secrets/:name': 'secret.set',
  'DELETE admin/secrets/:name': 'secret.delete',

  // Schema + data shape
  'POST api/_schema': 'schema.mutate',
  'POST admin/schema': 'schema.mutate',
  'POST admin/schema/apply': 'schema.apply',
  'POST admin/schema/diff': 'schema.diff',
  // P116 ONT-007: a world migration — schema and records in one run, after a backup.
  'POST admin/world/migrate': 'world.migrate',

  // Backups / export / import (BAK-007) — restore is the single most
  // consequential thing this service can be told to do.
  'POST admin/backups': 'backup.create',
  'PUT admin/backups/config': 'backup.config.update',
  'POST admin/backups/restore': 'backup.restore',
  'POST admin/import/:collection': 'data.import',

  // Automation (WF-005 / WF-001)
  'POST admin/triggers': 'trigger.create',
  'PUT admin/triggers/:id': 'trigger.update',
  'DELETE admin/triggers/:id': 'trigger.delete',
  'POST admin/triggers/:id/enabled': 'trigger.enabled.set',
  'POST admin/triggers/:id/fire': 'trigger.fire',
  // WFA-008: the one trigger action that breaks working integrations on purpose,
  // so it is exactly the entry an operator goes looking for afterwards ("why did
  // every hook from Stripe start failing at 14:06?").
  'POST admin/triggers/:id/secret': 'trigger.secret.rotate',
  'POST admin/workflow-defs': 'workflow.create',
  'PUT admin/workflow-defs/:id': 'workflow.update',
  'DELETE admin/workflow-defs/:id': 'workflow.delete',
  'POST admin/workflow-defs/:id/run': 'workflow.run',
  'POST admin/workflow-runs/:executionId/cancel': 'workflow.cancel',
  // P139 PIL-002: a person approved, edited or rejected what the app proposed. The entry names who and which
  // proposal; a refusal (not a decider, already decided) is the same action with a failure outcome.
  'POST proposals/:id/decide': 'proposal.decide',
  'PUT admin/workflows/:name': 'workflow.file.update',
  'DELETE admin/workflows/:name': 'workflow.file.delete',
  'POST admin/workflows/reload': 'workflow.reload',
  // P132 BWF-012 saved API calls (P115-S9-APICALLSAUDIT). A saved call says where every workflow that uses it
  // sends data, and which secret it signs with (the NAME; a key value is refused in the call itself), so
  // "who pointed the weather call at another host, and when?" is a question the trail must answer.
  'PUT admin/api-calls/:id': 'apicall.save',
  'DELETE admin/api-calls/:id': 'apicall.delete',

  // Configuration surfaces
  'PUT admin/email/config': 'email.config.update',
  'POST admin/email/test': 'email.test-send',
  'PUT admin/email/templates/:id': 'email.template.update',
  'DELETE admin/email/templates/:id': 'email.template.delete',
  'PUT admin/files/config': 'files.config.update',
  'POST admin/files/sweep': 'files.sweep',
  'POST admin/files/move': 'files.move',
  // BMG-011. A stored file removed from the Storage page — with the records
  // whose fields were cleared, when the person chose to. The listing and the
  // uses lookup are reads.
  'DELETE admin/files/:name': 'file.delete',
  'PUT admin/search/collections/:name': 'search.collection.update',
  'DELETE admin/search/collections/:name': 'search.collection.delete',
  'POST admin/search/collections/:name/rebuild': 'search.rebuild',
  'PUT admin/ops': 'ops.config.update',
  // P137 STK S1: the funnels on the Journeys page (where people get stuck). Definitions only: no count of anyone.
  'POST admin/analytics/funnels': 'analytics.funnel.save',
  'DELETE admin/analytics/funnels/:id': 'analytics.funnel.delete',
  // P137 STK S2: the two switches (server signals; the browser script, R7 off by default).
  'POST admin/analytics/settings': 'analytics.settings.update',
  // PRD-003. A full rewrite of executions.sqlite under a write lock is the kind of thing an
  // operator wants to be able to place in time when a latency graph has a notch in it.
  'POST admin/executions/compact': 'executions.compact',

  // Sign-in providers (BAK-004). Changing a provider's client id, or adding an
  // issuer, changes WHO can obtain a session on this backend — which is the
  // definition of something an operator must be able to reconstruct afterwards.
  'PUT admin/auth': 'auth.config.update',
  'PUT admin/auth/providers/:id': 'auth.provider.update',
  'DELETE admin/auth/providers/:id': 'auth.provider.delete'
};

/**
 * Privileged routes that are DELIBERATELY not audited, with the reason. Listed
 * rather than silently absent so the coverage test can tell "considered and
 * excluded" from "forgotten", which is the whole point of the test.
 */
const NOT_AUDITED: Record<string, string> = {
  // A server-side dry run: it answers "what would the rules decide?" and
  // changes nothing. It is a read that happens to need a body.
  'POST admin/permissions/check': 'dry run — changes nothing',
  // WFA-007's dry run, exactly the same shape as the one above: it answers
  // "would you accept this definition?" and writes nothing — deliberately, since
  // that is the whole reason it exists separately from POST/PUT workflow-defs,
  // which ARE audited as workflow.create / workflow.update. The editor's review
  // surface calls it on every proposal it opens and again on every accept, so
  // auditing it would bury the two entries an operator actually wants.
  'POST admin/workflow-defs/validate': 'dry run — changes nothing',
  // BMG-008: the schedule builder asks this for the sentence and the next five
  // fires of an expression that is not saved, on every change of a control.
  // It stores nothing and arms nothing; the save that follows is trigger.create
  // or trigger.update, which ARE audited.
  'POST admin/triggers/preview': 'dry run — changes nothing',
  // BMG-015: the Storage page's *Test connection*. It builds a throwaway
  // driver over the unsaved bucket details, writes and removes one probe key
  // in the BUCKET, and persists nothing here. The save that follows is
  // files.config.update, which IS audited (and refuses when this fails).
  'POST admin/files/config/test': 'dry run — changes nothing'
};

/** Why a privileged route is exempt from the trail, or null if it is not exempt. */
export function auditExemptionFor(method: string, pattern: string): string | null {
  return NOT_AUDITED[`${method} ${pattern}`] || null;
}

/** Actions raised by the dispatcher itself rather than by a route. */
export const AUDIT_LOGIN_SUCCESS = 'admin.login';
export const AUDIT_LOGIN_FAILURE = 'admin.login.failed';

/**
 * Actions raised by a HANDLER rather than by the route table (BAK-004).
 *
 * These are the exception to "the dispatcher writes the entry", and the reason
 * is that the route (`GET /oauth/:provider/callback`) is public and unaudited
 * by class, while the EVENT inside it — an end user obtaining a session, or an
 * account's password being revoked by the linking rule — is exactly what an
 * operator investigating an account dispute needs to see. The dispatcher cannot
 * know either happened; only the handler can.
 */
export const AUDIT_AUTH_SIGN_IN = 'auth.signin';
export const AUDIT_AUTH_CREDENTIALS_REVOKED = 'auth.link.credentials-revoked';

/**
 * Actions raised by a CLOUD FUNCTION rather than by a route (CWF-015).
 *
 * The same exception as BAK-004's above, one level further in. `POST
 * /functions/:name` is a single route whose action is whatever the graph does,
 * so the dispatcher cannot know an account was created inside it; only
 * `users/SystemUsers` can. "Who created this account?" is the first question
 * asked after an account nobody recognises turns up, and without these entries
 * the honest answer would be "some cloud function, at some point".
 *
 * ⚠️ **`actorKind` is `'system'` and `actor` is `'cloud-function'`, not the
 * function's name.** Functions run concurrently in one process, so a
 * process-global "the function currently running" would be wrong under exactly
 * the load where the trail matters. The per-run attribution already exists and
 * is the execution history (`executions.sqlite`), which records the function
 * name, the request and the outcome of every call; these entries are what point
 * at the window to look in.
 */
export const AUDIT_SYSTEM_USER_CREATE = 'user.system.create';
export const AUDIT_SYSTEM_USER_UPDATE = 'user.system.update';
export const AUDIT_SYSTEM_USER_DELETE = 'user.system.delete';

/**
 * Role membership written by a cloud function (F86), and named separately from
 * the `role.*` entries above on purpose.
 *
 * `role.user.add` is an operator clicking in the Permissions panel; this is a
 * *graph* granting privilege, at whatever rate its function is called. They are
 * the same effect through two very different doors, and an operator asking "who
 * made this account staff?" needs to be able to tell them apart in one filter
 * rather than by reading actor columns.
 *
 * ⚠️ Membership in a role is the ONLY way a `_User` row acquires privilege on
 * this backend (`SecurityState.rolesForUser`; admin authority is a credential,
 * not a row). So these three are the highest-value entries the system-side
 * families write — higher than `user.system.create`, which by construction
 * creates an account with no privilege at all.
 */
/**
 * FED-005 §3.4 — one row per MCP tool call, raised by `McpRoutes` rather than
 * by the route table.
 *
 * The same exception as CWF-015's three below, and for the identical reason:
 * `POST /mcp` is ONE route whose action is whatever tool the caller named, so
 * the dispatcher cannot know whether a row was read, a row was added or a
 * function was run — only the handler can. Declaring `POST mcp` in ACTIONS
 * would have produced a trail in which every entry says "mcp", which answers
 * none of the questions the trail exists for.
 *
 * ⚠️ It is also the first audited action on a route that is NOT admin-gated,
 * which is why `requiresAuditAction` does not demand it: the coverage test
 * asks admin routes for a declared action, and this one is declared because the
 * task wants it, not because a gate insists.
 */
export const AUDIT_MCP_TOOL_CALL = 'mcp.tool.call';

/**
 * P124-S1-DOORREFUSALUNSEEN — a request a permission rule turned away at the
 * door (a collection's rule, a function's `call` rule, the files or signup rule),
 * raised by the dispatcher on the 403 rather than by the route table.
 *
 * A run that fails INSIDE a function is a run in `/executions`; a request the
 * rule stops before anything starts was nothing on every screen, and "somebody
 * tried to read Lesson as nobody at 02:13" is the entry a person who vouches for
 * the rules needs. The entry names the collection or function, the op, and the
 * rule that refused — never the request body.
 *
 * Capped at {@link ACCESS_DENIED_AUDIT_CAP} per caller per minute, so a flood of
 * refusals cannot fill the table; every refusal still answers 403 and still
 * writes its access-log line, and the first entry after a capped minute says how
 * many were not written.
 */
export const AUDIT_ACCESS_DENIED = 'access.denied';
export const ACCESS_DENIED_AUDIT_CAP = 20;

/**
 * P143 NCB-002: an attempt to change or delete a record of an add-only collection (or to drop, retype or rename what
 * holds them), refused whoever made it: a person, a key, the app's own admin key, a workflow, a function. Not capped:
 * only a caller the collection's own rules already let write can get this far.
 */
export const AUDIT_APPEND_ONLY_REFUSED = 'data.append-only.refused';

export const AUDIT_SYSTEM_ROLE_CREATE = 'role.system.create';
export const AUDIT_SYSTEM_ROLE_USER_ADD = 'role.system.user.add';
export const AUDIT_SYSTEM_ROLE_USER_REMOVE = 'role.system.user.remove';

/** The declared action for a route, or null when the route is not audited. */
export function auditActionFor(method: string, pattern: string): string | null {
  return ACTIONS[`${method} ${pattern}`] || null;
}

/**
 * Does this route need a declared action? A privileged (admin-gated) route that
 * changes state does. Everything else — reads, and the CLP-gated data routes,
 * whose per-record history is the database's job and not an audit trail's —
 * does not.
 */
export function requiresAuditAction(method: string, accessKind: string): boolean {
  // P140: a back-office page's write is a privileged write by a person, so it is declared like an admin's.
  if (accessKind !== 'admin' && accessKind !== 'page') return false;
  return method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
}

/** Every declared action name — the dashboard's filter list and the docs. */
export function declaredAuditActions(): string[] {
  return [
    ...new Set([
      ...Object.values(ACTIONS),
      AUDIT_LOGIN_SUCCESS,
      AUDIT_LOGIN_FAILURE,
      AUDIT_AUTH_SIGN_IN,
      AUDIT_AUTH_CREDENTIALS_REVOKED,
      AUDIT_SYSTEM_USER_CREATE,
      AUDIT_SYSTEM_USER_UPDATE,
      AUDIT_SYSTEM_USER_DELETE,
      AUDIT_MCP_TOOL_CALL,
      AUDIT_ACCESS_DENIED,
      AUDIT_APPEND_ONLY_REFUSED,
      AUDIT_SYSTEM_ROLE_CREATE,
      AUDIT_SYSTEM_ROLE_USER_ADD,
      AUDIT_SYSTEM_ROLE_USER_REMOVE
    ])
  ].sort();
}
