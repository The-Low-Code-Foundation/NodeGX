/**
 * Backend permission tools (BAK-003) — the agent-authors-security surface.
 *
 * These are the MCP twin of the editor's Backend Services permissions panel:
 * they enumerate and edit collection permissions, roles, and API keys against
 * a RUNNING nodegx-backend over HTTP (see ../backend/client). This is the one
 * tool group that touches a live service; every other noodl-mcp tool is
 * file-only. Read tools always register; the mutating tools gate on
 * --allow-writes like the rest of the server.
 *
 * The wedge the model doc calls out — "an agent can, via MCP alone: lock a
 * collection to a role, create the role, assign a user, verify the effect" —
 * is exactly these tools plus `check_backend_access` (the server-side dry run).
 *
 * @module noodl-mcp/tools/backendTools
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { BackendClient, boundBackendId, listBackends, listDeployedBackends, onlineWritesAllowed, requireBackend as requireBackendBy } from '../backend/client';
import { ENFORCED_RULES_NOTE, OPEN_RULES_NOTE } from '../backend/enforcedRulesNote';
import { ensureEnvPlaceholder, readEnvSecret } from '../backend/envSecret';
import { PROJECT_AUTOMATIONS_FILE } from '../../../nodegx-backend/src/automations/shape';
import { TEMPLATE_IDS, type TemplateId } from '../../../nodegx-backend/src/email/templates';
import { bodyNames, piecesRunBy, runnersOf } from '../../../nodegx-backend/src/workflow/pieces';
import type { WorkflowDefinition } from '../../../nodegx-backend/src/workflow/types';
import { patchAutomations, patchFileRules, patchRules, patchSignup, PROJECT_RULES_FILE, writeBoth } from '../backend/projectFiles';
import { checkStepFunctionRefs, FUNCTION_STEP_KINDS, resolveFunctionName } from '../backend/functionTarget';
import { writeProposal } from '../backend/workflowProposals';
import { ToolError } from '../errors';
import type { ProjectBinding } from '../project/ProjectBinding';
import { guarded, jsonResult } from './util';

const ruleValue = z
  .union([z.string(), z.array(z.string())])
  .describe(
    'A permission rule: "public" | "authenticated" | "nobody" | "role:<name>" | "creator" (find, get, update, delete only: ' +
      'the rows the caller made), or an array of those (OR).'
  );

const clpShape = z
  .object({
    find: ruleValue.optional(),
    get: ruleValue.optional(),
    create: ruleValue.optional(),
    update: ruleValue.optional(),
    delete: ruleValue.optional()
  })
  .describe('Per-operation permission rules. Omitted operations inherit the backend defaults.');

const scopeList = z
  .array(z.string())
  .describe('API-key scopes: classes:read | classes:write (create and change, never delete) | classes:delete | classes:* (read, write and delete, every collection) | classes:<Collection>:read|write|delete|* (one collection, e.g. classes:Score:write) | functions:<name> | functions:*. Give a key only what it needs: a script that adds rows gets write, not delete.');

/**
 * Backend audit item 12 (backend-audit-2026-12 §6): the agent reads and writes ONE row at a time, to seed an app and
 * to check what it wrote. The rows are the person's data, so: one row a call, never a sweep; accounts and the
 * backend's own `_` tables are not reachable here (accounts have their own tools); a change answers what the row was
 * and what it is now; and on an app that is online the write is refused until the person allows it (the client's
 * rule, GUILD-MCPLOCALONLY).
 */
/**
 * Every template the backend sends (W3SC-EMAILTEMPLATEENUM): the backend's own list, so a template it gains is one the
 * tools take. The three tools named two of four, so the sign-in link's wording could be listed and never changed.
 */
const EMAIL_TEMPLATE_IDS = TEMPLATE_IDS as [TemplateId, ...TemplateId[]];

const RESERVED_RECORD_FIELDS = ['objectId', 'createdAt', 'updatedAt'];
function recordRoute(collection: string, objectId?: string): string {
  if (collection.startsWith('_')) {
    throw new ToolError(
      'invalid-argument',
      `${collection} is one of the backend's own tables. Accounts are the person's users: list_user_identities, ` +
        'assign_role_user and the sign-in tools are how they are reached, not as rows.'
    );
  }
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(collection)) throw new ToolError('invalid-argument', `"${collection}" is not a collection name.`);
  return `/classes/${encodeURIComponent(collection)}` + (objectId ? `/${encodeURIComponent(objectId)}` : '');
}
function pick(row: unknown, keys: string[]): Record<string, unknown> {
  const r = (row && typeof row === 'object' ? row : {}) as Record<string, unknown>;
  return Object.fromEntries(keys.map((k) => [k, k in r ? r[k] : null]));
}

export function registerBackendReadTools(server: McpServer, binding?: ProjectBinding): void {
  /** P123-GH-MCPBACKENDID: no `backendId` means the bound project's own backend first. */
  const requireBackend = (backendId?: string) => requireBackendBy(backendId, boundBackendId(binding));
  server.registerTool(
    'list_backends',
    {
      title: 'List backends',
      description:
        'List the local nodegx-backend services configured under ~/.noodl/backends (id, name, port, and whether ' +
        "each is currently reachable), and the apps deployed online (`cloudflare:<app>`, read-only unless allowed). Use a backend's id as `backendId` in the other backend tools.",
      inputSchema: {}
    },
    guarded(async () => {
      const backends = listBackends();
      const rows: {
        id: string;
        name: string;
        port?: number;
        url?: string;
        online?: { changes: 'read-only' | 'allowed' };
        reachable: boolean;
        hasAdminCredential: boolean;
      }[] = [];
      for (const b of backends) {
        // Reachability without throwing — a stopped backend still lists.
        const reachable = await new BackendClient(b).isReachable();
        rows.push({ id: b.id, name: b.name, port: b.port, reachable, hasAdminCredential: Boolean(b.adminToken) });
      }
      // GUILD-MCPLOCALONLY: the apps deployed from this computer, by name; their credential stays in their record.
      for (const b of listDeployedBackends()) {
        const reachable = await new BackendClient(b).isReachable();
        const changes = onlineWritesAllowed(b.deployed!.name) ? 'allowed' : 'read-only';
        rows.push({ id: b.id, name: b.name, url: b.deployed!.baseUrl, online: { changes }, reachable, hasAdminCredential: true });
      }
      return jsonResult({ backends: rows });
    })
  );

  server.registerTool(
    'get_backend_permissions',
    {
      title: 'Get backend permissions',
      description:
        'The full access-control config of a running backend (BAK-003): collection-level permissions, ' +
        'per-collection creator-owns, function/file rules, signup rule, and whether enforcement is active ' +
        '(dev-open off).',
      inputSchema: {
        backendId: z.string().optional().describe('Which backend (omit if exactly one is running)')
      }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', '/admin/permissions');
      return jsonResult(json);
    })
  );

  server.registerTool(
    'list_backend_roles',
    {
      title: 'List backend roles',
      description: 'List roles on a running backend, each with its member user ids.',
      inputSchema: { backendId: z.string().optional().describe('Which backend (omit if exactly one is running)') }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', '/admin/roles');
      return jsonResult(json);
    })
  );

  // P140 SBO-006: the read half of set_backoffice_access.
  server.registerTool(
    'get_backoffice_access',
    {
      title: 'Read back-office access',
      description: 'Which roles see which back-office pages and collections, and the page ids this backend has.',
      inputSchema: { backendId: z.string().optional() }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      return jsonResult((await client.request('GET', '/admin/backoffice')).json);
    })
  );

  server.registerTool(
    'list_backend_api_keys',
    {
      title: 'List backend API keys',
      description:
        'List API keys on a running backend (name, scopes, revoked, timestamps). Secrets are never returned — ' +
        'they are shown once at creation and are unrecoverable by design. Also lists `connections`: apps people ' +
        'connected to /mcp by signing in (app, person, scopes, last used).',
      inputSchema: { backendId: z.string().optional().describe('Which backend (omit if exactly one is running)') }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', '/admin/keys');
      // P141: a backend older than sign-in on /mcp answers 404 here; it simply has no connections to list.
      const connections = await client.request('GET', '/admin/connections', undefined, [404]);
      const rows = connections.status === 200 ? (connections.json as { results?: unknown[] }).results || [] : [];
      return jsonResult({ ...(json as object), connections: rows });
    })
  );

  server.registerTool(
    'list_backend_triggers',
    {
      title: 'List backend triggers',
      description:
        'List the automation triggers (WF-005) configured on a running backend: schedule (cron), webhook, and ' +
        'db-change, each with its target function, enabled state, and last-fired / next-fire / last-result status. ' +
        'This is how an agent sees what automation already exists before adding more.',
      inputSchema: { backendId: z.string().optional().describe('Which backend (omit if exactly one is running)') }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', '/admin/triggers');
      return jsonResult(json);
    })
  );

  server.registerTool(
    'get_backend_trigger',
    {
      title: 'Get a backend trigger',
      description: 'The full definition + status of one trigger by id on a running backend.',
      inputSchema: {
        backendId: z.string().optional(),
        id: z.string().describe('The trigger id (from list_backend_triggers)')
      }
    },
    guarded(async ({ backendId, id }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', `/admin/triggers/${encodeURIComponent(id)}`);
      return jsonResult(json);
    })
  );

  server.registerTool(
    'list_backend_workflows',
    {
      title: 'List backend workflows',
      description:
        'List the WF-001 workflow definitions on a running backend: multi-step, error-routed, cancellable ' +
        'server executions. Each shows its steps, entry, concurrency cap, and timeouts. This is how an agent ' +
        'sees what multi-step automation already exists before authoring more. (A "workflow" here is the WF-001 ' +
        'engine artifact — distinct from a single cloud function.) Also lists the SAVED API CALLS (`apiCalls`): an ' +
        'http-request step uses one as `{"call": "<id>", "fill": {…}}`, never a copy of its settings. And the ' +
        'REUSABLE PIECES (`pieces`): a workflow other workflows run with a `run-workflow` step, or one no trigger ' +
        'starts, each with `runBy` (the workflows that run it), `reads` (the names it reads as `body.<name>`, what a ' +
        'run-workflow step `send`s it) and `startedBy` (its triggers). Steps wanted in two workflows go in one piece, ' +
        'run from both: never a copy of the steps in each.',
      inputSchema: { backendId: z.string().optional().describe('Which backend (omit if exactly one is running)') }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', '/admin/workflow-defs');
      // P132 BWF-012: an older backend has no saved calls (404), and says nothing about them.
      const calls = await client.request('GET', '/admin/api-calls', undefined, [404]);
      const listed = calls.status === 200 ? { ...(json as object), apiCalls: (calls.json as { calls?: unknown[] }).calls ?? [], apiCallsUsedBy: (calls.json as { usedBy?: unknown }).usedBy ?? {} } : json;
      // P132 BWF-013 AC3: who runs each piece and what it reads, so an agent reuses one by its id instead of grepping
      const triggers = await client.request('GET', '/admin/triggers', undefined, [404]);
      const pieces = pieceSummary(((json as { workflows?: PieceWorkflow[] }).workflows) ?? [], triggers.status === 200 ? ((triggers.json as { triggers?: PieceTrigger[] }).triggers ?? []) : []);
      return jsonResult({ ...(listed as object), pieces });
    })
  );


  // P139 PIL-005: what a workflow's `propose` step is waiting on. Not WFA-007's `propose: true`, which stages a
  // workflow EDIT for the canvas; these are a running app's questions to a person (the dashboard's "Waiting for you").
  server.registerTool(
    'list_backend_inbox',
    {
      title: 'List what a backend is waiting on a person for',
      description:
        'List the proposals a workflow\'s `propose` step wrote and is waiting on a person to approve, edit or reject ' +
        '(the dashboard\'s "Waiting for you"): each with its title, reason, proposed values, which may be edited, who ' +
        'may decide, and the run it came from. Give `id` for one. (Not the workflow edits create_backend_workflow ' +
        '`propose: true` stages for the canvas.)',
      inputSchema: {
        backendId: z.string().optional(),
        status: z.enum(['waiting', 'approved', 'rejected', 'all']).optional().describe('Default "waiting"'),
        id: z.string().optional().describe('One proposal, by id')
      }
    },
    guarded(async ({ backendId, status, id }) => {
      const client = await requireBackend(backendId);
      const route = id ? `/proposals/${encodeURIComponent(id)}` : `/proposals?status=${encodeURIComponent(status || 'waiting')}`;
      const { json } = await client.request('GET', route);
      return jsonResult(json);
    })
  );
  server.registerTool(
    'get_backend_workflow',
    {
      title: 'Get a backend workflow',
      description: 'The full definition of one WF-001 workflow by id on a running backend (steps, edges, timeouts).',
      inputSchema: {
        backendId: z.string().optional(),
        id: z.string().describe('The workflow id (from list_backend_workflows)')
      }
    },
    guarded(async ({ backendId, id }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', `/admin/workflow-defs/${encodeURIComponent(id)}`);
      return jsonResult(json);
    })
  );

  server.registerTool(
    'list_backend_step_kinds',
    {
      title: 'List backend workflow step kinds',
      description:
        'The step vocabulary a backend can run (WF-002): every step `kind` with its params, routes, output shape ' +
        'and when to use it — call-function, branch, switch, for-each, merge, transform, validate, filter, sort, ' +
        'deduplicate, split, create-record, update-record, delete-record, find-records, http-request, send-email, stop, return, wait, ' +
        'wait-until — PLUS `valueLanguage` (WFA-003): how a param ' +
        'references data ($path / $literal), what a $path may address (body, trigger, previous, ' +
        'upstream.<stepId>), and the one payload shape every entry point delivers, `conditionLanguage` (the ' +
        'closed comparison operators), `transformLanguage` (CWF-004: the closed operation vocabulary a transform ' +
        'step may use, with each operation\'s arity) and `validateLanguage` (CWF-004 slice 2: the closed type ' +
        'vocabulary a validate step\'s path rules may assert, and its two rule forms) and `formulaLanguage` (the ' +
        'closed formulas a setting may compute with). ' +
        'CALL THIS BEFORE AUTHORING A WORKFLOW. A workflow step is not a canvas node, so these are ' +
        'NOT in the node catalog (list_node_types); this is where their contract lives, and it is served by the ' +
        'running backend so it can never drift from what that backend actually executes.',
      inputSchema: { backendId: z.string().optional().describe('Which backend (omit if exactly one is running)') }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', '/admin/workflow-step-kinds');
      return jsonResult(json);
    })
  );

  server.registerTool(
    'get_backend_email_config',
    {
      title: 'Get backend email config',
      description:
        'The email subsystem config (BAK-002) of a running backend: SMTP host/port/security/username, ' +
        'from-address/name, the base-URL setting (also used by BAK-004), the verification policy ' +
        '(sendOnSignup/requireForLogin), and whether email is currently configured/enabled. Never returns the ' +
        'SMTP password — only whether one is set (`hasSmtpPassword`).',
      inputSchema: { backendId: z.string().optional().describe('Which backend (omit if exactly one is running)') }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', '/admin/email/config');
      return jsonResult(json);
    })
  );

  server.registerTool(
    'list_function_secrets',
    {
      title: 'List cloud function secrets',
      description:
        'The NAMES of the secrets a running backend holds for its cloud functions (set_function_secret), and the ' +
        'NODEGX_SECRET_* environment variables it can also resolve. Never a value.',
      inputSchema: { backendId: z.string().optional().describe('Which backend (omit if exactly one is running)') }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', '/admin/secrets');
      return jsonResult(json);
    })
  );

  server.registerTool(
    'list_backend_email_templates',
    {
      title: 'List backend email templates',
      description:
        'Enumerate this backend\'s email templates (passwordReset, verifyEmail, magicLink, emailCode). For each: the ' +
        'shipped default, any per-backend override, the effective (merged) template actually sent, and whether ' +
        'it is overridden.',
      inputSchema: { backendId: z.string().optional().describe('Which backend (omit if exactly one is running)') }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', '/admin/email/templates');
      return jsonResult(json);
    })
  );

  server.registerTool(
    'preview_backend_email_template',
    {
      title: 'Preview a backend email template',
      description: 'Render a template (default merged with any override) against sample variables, without sending anything.',
      inputSchema: {
        backendId: z.string().optional(),
        templateId: z.enum(EMAIL_TEMPLATE_IDS).describe('Which template to preview')
      }
    },
    guarded(async ({ backendId, templateId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', `/admin/email/templates/${encodeURIComponent(templateId)}/preview`);
      return jsonResult(json);
    })
  );

  server.registerTool(
    'get_backend_admin_dashboard',
    {
      title: 'Get the backend admin dashboard status',
      description:
        'Whether a running backend serves its own web admin dashboard (BAK-005), where it is, and what it exposes. ' +
        'A person signs in here with their OWN account once a role gives them pages (set_backoffice_access; the ' +
        '`approver` role sees the inbox); the admin credential is a file on disk, never theirs (P127-BKO006-ADMINTERMINAL). ' +
        'Answers: its URL, whether the credential in use is the FULL admin tier or the ' +
        'read-only one, whether a read-only tier is provisioned at all, whether enforcement is active or the ' +
        'backend is in dev-open (in which case the dashboard is reachable with no credential), and which sections ' +
        'this build can actually serve. A backend started with --no-admin reports `enabled: false` rather than ' +
        'erroring — that is an answer, not a failure.',
      inputSchema: { backendId: z.string().optional().describe('Which backend (omit if exactly one is running)') }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      const { status, json } = await client.request('GET', '/_admin/whoami', undefined, [404]);
      if (status === 404) {
        return jsonResult({
          enabled: false,
          reason:
            'This backend was started with --no-admin, so the /_admin routes are not registered at all. ' +
            'Restart it without that flag to serve the dashboard.'
        });
      }
      const data = (json || {}) as Record<string, any>;
      const backend = (data.backend || {}) as Record<string, unknown>;
      return jsonResult({
        enabled: true,
        url: `${client.baseUrl}/_admin`,
        credentialTier: data.readonly ? 'read-only' : 'full-admin',
        backend,
        security: data.security,
        firstRun: data.firstRun,
        sections: data.features,
        // P127-BKO006-ADMINTERMINAL: a person was sent here with the admin credential, which only a terminal reads.
        // OVN1211-ADMINFORAPERSON (n1-kit-stranger, 2026-12-11): "do not send a person here" outlived P140, which lets a
        // person in with their own account, and contradicted the backend-only skill that says to show them this page.
        forAPerson:
          'Send a person here with their OWN account, never the admin credential. Give a role what they need with ' +
          'set_backoffice_access (pages, and the tables they work in and the fields they may change; addMembers names ' +
          'them by email), then tell them: open this URL and sign in with your email and password. Someone who approves ' +
          'what a workflow proposes goes in the built-in `approver` role (assign_role_user): they see *Waiting for you*. ' +
          'They need an account first: the one they made signing up in the app, or one made on the Users page here. ' +
          'Rules (who may list, open, create, change, delete) are yours to change: set_collection_permissions, and say ' +
          'what you did.',
        note: data.readonly
          ? 'The credential this server holds is the READ-ONLY tier: it can read everything and change nothing.'
          : undefined
      });
    })
  );

  server.registerTool(
    'check_backend_access',
    {
      title: 'Check backend access (dry run)',
      description:
        'Ask a running backend what the enforcement WOULD decide for a hypothetical principal — without a ' +
        'session. Answers allowed/denied and which rule decided. Provide `collection`+`op` for a data check, ' +
        'or `functionName` for a function check; optionally a `record` (with an ACL) for a row-level answer. ' +
        'This is how you verify a permission change took effect.',
      inputSchema: {
        backendId: z.string().optional(),
        principal: z
          .object({
            kind: z.enum(['anonymous', 'user', 'apiKey', 'admin', 'assistant']).describe('"assistant": a chat app a person signed in, acting as them'),
            userId: z.string().optional().describe('Required for "user" and "assistant"'),
            roles: z.array(z.string()).optional().describe('Override resolved roles (hypothetical)'),
            scopes: z.array(z.string()).optional().describe('For kind "apiKey"'),
            name: z.string().optional()
          })
          .describe('The principal to test'),
        collection: z.string().optional().describe('Collection for a data check'),
        op: z.enum(['find', 'get', 'create', 'update', 'delete']).optional(),
        functionName: z.string().optional().describe('Function for a function-call check'),
        record: z.record(z.unknown()).optional().describe('A record (with ACL) for a row-level answer')
      }
    },
    guarded(async ({ backendId, ...body }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('POST', '/admin/permissions/check', body);
      return jsonResult(json);
    })
  );

  // ==========================================================================
  // Backups / export / promotion (BAK-007) — read surface
  // ==========================================================================

  server.registerTool(
    'list_backend_backups',
    {
      title: 'List backend backups',
      description:
        'List a running backend\'s backup archives (newest first) plus the backup policy and status (BAK-007): ' +
        'schedule, retention, destination, last success/failure, and next scheduled run. This is how an agent ' +
        'sees whether backups are configured and healthy before relying on them.',
      inputSchema: { backendId: z.string().optional().describe('Which backend (omit if exactly one is running)') }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', '/admin/backups');
      return jsonResult(json);
    })
  );

  server.registerTool(
    'export_backend_collection',
    {
      title: 'Export a backend collection',
      description:
        'Export one collection from a running backend as lossless JSON (types, ACLs, pointers, and the schema) or ' +
        'flat CSV (spreadsheet-shaped; pointers as ids, objects as JSON strings). Returns the serialized content.',
      inputSchema: {
        backendId: z.string().optional(),
        collection: z.string().describe('The collection (class) to export'),
        format: z.enum(['json', 'csv']).optional().describe('Export format (default json)')
      }
    },
    guarded(async ({ backendId, collection, format }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request(
        'GET',
        `/admin/export/${encodeURIComponent(collection)}?format=${format || 'json'}`
      );
      return jsonResult(json);
    })
  );

  server.registerTool(
    'diff_backend_schema',
    {
      title: 'Diff a schema against a backend (promotion dry-run)',
      description:
        'Compute the dev->prod promotion diff between a SOURCE schema snapshot and a running (target) backend ' +
        '(BAK-007): which tables/columns and which permission/trigger/template config would be added or changed, ' +
        'and whether any change is destructive. Read-only — nothing is applied. The `source` is a snapshot ' +
        '{ tables:[{name,columns,indexes}], permissions?, triggers?, templates? } (e.g. from a dev backend or ' +
        'archive). A collection\'s declared indexes (FED-002) are part of the shape and are diffed as a whole ' +
        'list: a source that omits `indexes` is saying the collection declares none.',
      inputSchema: {
        backendId: z.string().optional().describe('The TARGET backend to diff against'),
        source: z.record(z.unknown()).describe('The source schema snapshot { tables: [...], permissions?, triggers?, templates? }')
      }
    },
    guarded(async ({ backendId, source }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('POST', '/admin/schema/diff', { source });
      return jsonResult(json);
    })
  );

  server.registerTool(
    'get_backend_search_config',
    {
      title: 'Get backend full-text search config',
      description:
        'The full-text search config of a running backend (BAK-008): which collections have search enabled, on ' +
        'which fields, with which tokenizer, plus whether the engine actually has the SQLite FTS5 extension ' +
        '(`fts5Available`) — search cannot be enabled without it, and there is no degraded fallback.',
      inputSchema: {
        backendId: z.string().optional().describe('Which backend (omit if exactly one is running)')
      }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', '/admin/search');
      return jsonResult(json);
    })
  );

  server.registerTool(
    'get_backend_file_config',
    {
      title: 'Get backend file storage config',
      description:
        'The file-storage config of a running backend (BAK-006): max upload size, content-type allow/deny lists, ' +
        'which storage driver is active (local disk or S3-compatible) and its non-secret shape, thumbnail presets, ' +
        'the signed-URL TTL, the orphan-sweep schedule and its last report, and whether image transforms are ' +
        'actually available right now (sharp is an optional native dependency — `transformsAvailable: false` with ' +
        'a `transformUnavailableReason` is an expected, non-broken state, not an error).',
      inputSchema: { backendId: z.string().optional().describe('Which backend (omit if exactly one is running)') }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', '/admin/files/config');
      return jsonResult(json);
    })
  );

  // --------------------------------------------------------------------------
  // BAK-009 — operational config and the audit trail.
  //
  // Both are READ tools on purpose. An agent debugging its own backend needs to
  // see why it is being refused (rate limits) and what it has already changed
  // (the trail); neither question needs write access, and an agent that could
  // raise its own rate limit would make the limit meaningless.
  // --------------------------------------------------------------------------

  server.registerTool(
    'get_backend_ops_config',
    {
      title: 'Get backend operational config',
      description:
        "A running backend's operational config (BAK-009): rate-limit policies per route class and which proxies " +
        'are trusted for X-Forwarded-For, log level and format, CORS origins, audit retention, and whether the ' +
        'metrics endpoint is served. Read this when requests are coming back 429 — the response says which ' +
        'CLASS a route belongs to and what its budget is, which is usually the whole answer.',
      inputSchema: { backendId: z.string().optional().describe('Which backend (omit if exactly one is running)') }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', '/admin/ops');
      return jsonResult(json);
    })
  );

  server.registerTool(
    'query_backend_audit',
    {
      title: 'Query the backend audit trail',
      description:
        'The privileged-action trail of a running backend (BAK-009): permission and role edits, key issue/revoke, ' +
        'schema changes, backups and restores, config edits, and admin logins including failures — each with the ' +
        'actor, the origin address, the outcome, and the request id that ties it to the access log. Newest first. ' +
        'Use it to answer "what did I already change on this backend?" without re-reading every config surface. ' +
        'Note the honest limit: the trail is a plain table in the backend\'s own database, so anyone who can reach ' +
        'that file can edit it.',
      inputSchema: {
        backendId: z.string().optional().describe('Which backend (omit if exactly one is running)'),
        action: z
          .string()
          .optional()
          .describe('Filter to one action name, e.g. "permissions.collection.update". The response lists them all.'),
        outcome: z.enum(['success', 'failure']).optional().describe('Filter to successes or failures'),
        actorKind: z
          .enum(['admin', 'admin:readonly', 'user', 'apiKey', 'anonymous'])
          .optional()
          .describe('Filter by who acted'),
        sinceMinutes: z.number().optional().describe('Only entries from the last N minutes'),
        limit: z.number().optional().describe('Max entries (default 100, max 1000)')
      }
    },
    guarded(async ({ backendId, action, outcome, actorKind, sinceMinutes, limit }) => {
      const client = await requireBackend(backendId);
      const params = new URLSearchParams();
      if (action) params.set('action', action);
      if (outcome) params.set('outcome', outcome);
      if (actorKind) params.set('actorKind', actorKind);
      if (sinceMinutes) params.set('since', String(Date.now() - sinceMinutes * 60_000));
      if (limit) params.set('limit', String(limit));
      const query = params.toString();
      const { json } = await client.request('GET', `/admin/audit${query ? `?${query}` : ''}`);
      return jsonResult(json);
    })
  );

  // P137 STK S1 — where people get stuck. The backend counts its own server
  // signals (function calls and how they ended, refusal reasons, failed
  // sign-ins, rule refusals, 5xx) and serves them ONLY through its small-group
  // guard: any count from fewer than five visits comes back as `count: null`
  // with `fewerThan: 5`, and its text is hidden. This tool reads that served
  // summary and nothing else, so it cannot see more than the Journeys page does.
  server.registerTool(
    'where_do_people_get_stuck',
    {
      title: 'Where do people get stuck',
      description:
        "A running backend's own account of where the people using the app stop (P137): which functions refuse or " +
        'fail and why, failed sign-ins and sign-ups, rule refusals and server errors, and, for a saved funnel, how ' +
        'many calls reach each step and where most stop. `sentence` is the plain answer; read it first. Counts from ' +
        'fewer than five visits are hidden (count null, fewerThan 5), never estimated. No person, address or value ' +
        'is ever in it. `funnels` lists the saved funnels; pass one\'s id as `funnel`.',
      inputSchema: {
        backendId: z.string().optional().describe('Which backend (omit if exactly one is running)'),
        days: z.number().optional().describe('How many days back, counting today (default 30, max 400)'),
        funnel: z.string().optional().describe('A saved funnel id (from `funnels`); omit for the first one')
      }
    },
    guarded(async ({ backendId, days, funnel }) => {
      const client = await requireBackend(backendId);
      const params = new URLSearchParams();
      if (days) params.set('days', String(Math.round(days)));
      if (funnel) params.set('funnel', funnel);
      const query = params.toString();
      const { json } = await client.request('GET', `/admin/analytics${query ? `?${query}` : ''}`);
      const summary = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
      // The sentence first: it is the answer; the tables are its evidence.
      return jsonResult({ sentence: summary.sentence ?? null, ...summary });
    })
  );

  // --------------------------------------------------------------------------
  // BAK-004 — sign-in providers.
  //
  // This is the read half of "an agent can configure a provider via MCP and
  // wire the node". The response carries the COMPUTED CALLBACK URL for each
  // provider, which is the one string a human must paste into the provider's
  // console — an agent that cannot produce it cannot finish the job, and a
  // wrong one is the single most common way OAuth setup fails.
  // --------------------------------------------------------------------------

  server.registerTool(
    'get_backend_auth_config',
    {
      title: 'Get backend sign-in providers',
      description:
        'How end users can sign in to a running backend (BAK-004): the configured OAuth/OIDC providers with their ' +
        'kind, issuer, scopes and READY state, the exact callback URL to register in each provider console, ' +
        'whether magic-link sign-in is usable (it needs both its own switch and working SMTP), the redirect ' +
        'allow-list, and the account-linking policy. Client secrets are never returned — each provider reports ' +
        '`hasClientSecret` instead. A provider with `ready: false` carries `notReadyReason` naming the missing ' +
        'field, which is usually the whole answer when sign-in is failing.',
      inputSchema: { backendId: z.string().optional().describe('Which backend (omit if exactly one is running)') }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', '/admin/auth');
      return jsonResult(json);
    })
  );

  server.registerTool(
    'get_backend_record',
    {
      title: 'Read one backend record',
      description:
        'One row of a collection, to check what the app wrote: by objectId, or the first row matching `where` ' +
        '(field equals value) and how many match.',
      inputSchema: {
        backendId: z.string().optional(),
        collection: z.string(),
        objectId: z.string().optional(),
        where: z.record(z.string(), z.unknown()).optional()
      }
    },
    guarded(async ({ backendId, collection, objectId, where }) => {
      const route = recordRoute(collection, objectId);
      const client = await requireBackend(backendId);
      if (objectId) {
        const { status, json } = await client.request('GET', route, undefined, [404]);
        return jsonResult(status === 404 ? { collection, objectId, found: false } : { collection, found: true, record: json });
      }
      const q = new URLSearchParams({ limit: '1', count: '1' });
      if (where) q.set('where', JSON.stringify(where));
      const { json } = await client.request('GET', `${route}?${q}`);
      const page = (json || {}) as { results?: unknown[]; count?: number };
      return jsonResult({ collection, matching: page.count ?? page.results?.length ?? 0, first: page.results?.[0] ?? null });
    })
  );

  server.registerTool(
    'list_user_identities',
    {
      title: "List a user's linked sign-in methods",
      description:
        'Which providers a given user can sign in with on a running backend, and whether they also have a ' +
        'password. Reads the `_UserIdentity` rows directly through the admin data surface. Useful when a user ' +
        'reports "I cannot sign in" — a disabled account, or one with no password and no identity, has no way in.',
      inputSchema: {
        backendId: z.string().optional(),
        userId: z.string().describe('The _User objectId')
      }
    },
    guarded(async ({ backendId, userId }) => {
      const client = await requireBackend(backendId);
      const where = encodeURIComponent(JSON.stringify({ userId }));
      const { json } = await client.request('GET', `/api/_UserIdentity?where=${where}`);
      // BMG-004: whether the account itself lets them in — a disabled flag, and
      // the password this description has always promised. `account` is absent
      // (not false) on a backend older than `/admin/users`, which cannot say.
      const person = await client.request('GET', `/admin/users/${encodeURIComponent(userId)}`, undefined, [404]);
      const user = person.status === 200 && person.json ? (person.json as { user?: Record<string, unknown> }).user : undefined;
      return jsonResult(user ? { ...(json as object), account: { disabled: user.disabled === true, hasPassword: user.hasPassword === true } } : json);
    })
  );
}

export function registerBackendWriteTools(server: McpServer, binding?: ProjectBinding): void {
  /** P123-GH-MCPBACKENDID: no `backendId` means the bound project's own backend first. */
  const requireBackend = (backendId?: string) => requireBackendBy(backendId, boundBackendId(binding));
  /** P127 BKO-001: the backend's whole rules config, from which a project's file is made or patched. */
  async function permissionsConfig(client: BackendClient): Promise<Record<string, unknown>> {
    const { json } = await client.request('GET', '/admin/permissions');
    return ((json as { config?: Record<string, unknown> }).config ?? {}) as Record<string, unknown>;
  }
  /** One collection's rule as the backend holds it, or null (it follows the defaults). For undo. */
  async function collectionRule(client: BackendClient, collection: string): Promise<Record<string, unknown> | null> {
    const config = await permissionsConfig(client);
    return ((config.collections as Record<string, Record<string, unknown>>) ?? {})[collection] ?? null;
  }
  /** A trigger as the backend holds it, or null. For undo and for the project's copy. */
  async function storedTrigger(client: BackendClient, id: string): Promise<Record<string, unknown> | null> {
    const { status, json } = await client.request('GET', `/admin/triggers/${encodeURIComponent(id)}`, undefined, [404]);
    return status === 404 ? null : ((json as { trigger?: Record<string, unknown> }).trigger ?? null);
  }
  /** Keep one trigger in the project's nodegx.automations.json as the backend now holds it (null: removed). */
  const keepTrigger = (client: BackendClient, id: string, undo: () => Promise<void>, write: () => Promise<unknown>) =>
    writeBoth({
      binding,
      client,
      fileName: PROJECT_AUTOMATIONS_FILE,
      write,
      mirror: async (dir) => patchAutomations(dir, 'trigger', id, await storedTrigger(client, id)),
      undo
    });

  server.registerTool(
    'set_collection_permissions',
    {
      title: 'Set collection permissions',
      description:
        "Lock or open a collection's permissions on a running backend (BAK-003). Sets per-operation rules and/or " +
        'creator-owns for one collection; the config is persisted to the backend and deploys with it. Rejected ' +
        '(with the reason) if a rule is malformed or names a system collection.',
      inputSchema: {
        backendId: z.string().optional(),
        collection: z.string().describe('The collection (class) to configure — not a system (_-prefixed) collection'),
        permissions: clpShape.optional(),
        creatorOwns: z.boolean().optional().describe('Stamp owner + a private template ACL on create'),
        // P144 CHA-001
        assistants: z
          .union([z.boolean(), z.array(z.enum(['create', 'update'])).min(1)])
          .optional()
          .describe('What a chat assistant a person signed in may change here, at once, within their own rules. Closed until set; only when the owner asks')
      }
    },
    guarded(async ({ backendId, collection, permissions, creatorOwns, assistants }) => {
      const client = await requireBackend(backendId);
      const body: Record<string, unknown> = {};
      if (permissions !== undefined) body.permissions = permissions;
      if (creatorOwns !== undefined) body.creatorOwns = creatorOwns;
      if (assistants !== undefined) body.assistants = assistants;
      const route = `/admin/permissions/collections/${encodeURIComponent(collection)}`;
      const before = await collectionRule(client, collection);
      // P127 BKO-001: the rule is kept in the project's nodegx.security.json too, or it never leaves this machine.
      const { answer, project } = await writeBoth({
        binding,
        client,
        fileName: PROJECT_RULES_FILE,
        write: async () => (await client.request('PUT', route, body)).json,
        mirror: async (dir) => {
          const config = await permissionsConfig(client);
          patchRules(dir, collection, (config.collections as Record<string, Record<string, unknown>>)?.[collection] ?? null, config);
        },
        undo: async () => {
          // The route keeps a key the body leaves out, so what this call added is taken away by name.
          if (before) await client.request('PUT', route, assistants !== undefined ? { assistants: null, ...before } : before);
          else await client.request('DELETE', route);
        }
      });
      return jsonResult({ ...(answer as object), project });
    })
  );

  // P127-S9-FNLIMITFILEONLY: a function's rule had no tool, so agents wrote the rules file by hand and the
  // running backend never loaded it. The same both-or-neither write as a collection's.
  server.registerTool(
    'set_function_permissions',
    {
      title: 'Set a cloud function rule',
      description:
        "Set who may call a cloud function or callable workflow, its rate limit, its time limit or runs-as, on the running backend and " +
        "in the project's nodegx.security.json together. A null field goes back to the default; reset removes the rule.",
      inputSchema: {
        backendId: z.string().optional(),
        function: z.string().describe('The cloud function, by name'),
        call: ruleValue.optional(),
        rateLimit: z
          .object({ ratePerMinute: z.number().min(0), burst: z.number().min(0) })
          .nullable()
          .optional()
          .describe('Per caller; 0/0 = no limit'),
        timeoutMs: z.number().min(0).nullable().optional().describe('0 = no limit'),
        runAs: z.literal('system').nullable().optional(),
        // P144 CHA-001
        assistants: z.boolean().nullable().optional().describe('May a chat assistant a person signed in call it, as them? Closed until true; only when the owner asks'),
        reset: z.boolean().optional()
      }
    },
    guarded(async ({ backendId, function: asked, call, rateLimit, timeoutMs, runAs, assistants, reset }) => {
      const client = await requireBackend(backendId);
      const { target, note, warning } = await resolveFunctionTarget(client, { kind: 'function', name: asked }, 'rule');
      const name = target.name;
      const body: Record<string, unknown> = {};
      if (call !== undefined) body.call = call;
      if (rateLimit !== undefined) body.rateLimit = rateLimit;
      if (timeoutMs !== undefined) body.timeoutMs = timeoutMs;
      if (runAs !== undefined) body.runAs = runAs;
      if (assistants !== undefined) body.assistants = assistants;
      if (reset && Object.keys(body).length > 0) {
        throw new ToolError('invalid-argument', 'Send reset alone, or the fields to set: reset removes the whole rule.');
      }
      const route = `/admin/permissions/functions/${encodeURIComponent(name)}`;
      const ruleOf = async () => (((await permissionsConfig(client)).functions as Record<string, Record<string, unknown>>) ?? {})[name] ?? null;
      const before = await ruleOf();
      const { answer, project } = await writeBoth({
        binding,
        client,
        fileName: PROJECT_RULES_FILE,
        write: async () => (await client.request(reset ? 'DELETE' : 'PUT', route, reset ? undefined : body)).json,
        mirror: async (dir) => patchRules(dir, name, await ruleOf(), await permissionsConfig(client), 'functions'),
        undo: async () => {
          // As above: a field this call added is cleared, not left behind.
          const added = Object.fromEntries(Object.keys(body).map((k) => [k, null]));
          if (before && Object.keys(before).length > 0) await client.request('PUT', route, { ...added, ...before });
          else await client.request('DELETE', route);
        }
      });
      return jsonResult({ ...(answer as object), project, ...(note ? { note } : {}), ...(warning ? { warning } : {}) });
    })
  );

  // P115 HST-012 (P115-HST006-NOFILESRULE): who may upload had no tool, so an MCP-written app kept "any signed-in
  // account uploads" — with open sign-up, anyone on the internet. The same both-or-neither write as a collection's.
  server.registerTool(
    'set_file_permissions',
    {
      title: 'Set who may upload files',
      description:
        "Set who may upload, open and delete the app's files, on the running backend and in the project's " +
        'nodegx.security.json together. Defaults: upload "authenticated", read "public", delete "nobody" ' +
        '(the uploader still deletes their own).',
      inputSchema: {
        backendId: z.string().optional(),
        upload: ruleValue.optional(),
        read: ruleValue.optional(),
        delete: ruleValue.optional()
      }
    },
    guarded(async ({ backendId, upload, read, delete: del }) => {
      const given: Record<string, unknown> = {};
      if (upload !== undefined) given.upload = upload;
      if (read !== undefined) given.read = read;
      if (del !== undefined) given.delete = del;
      if (Object.keys(given).length === 0) {
        throw new ToolError('invalid-argument', 'Say at least one of upload, read or delete.');
      }
      const client = await requireBackend(backendId);
      const before = await permissionsConfig(client);
      const files = { ...((before.files as Record<string, unknown>) ?? {}), ...given };
      const { answer, project } = await writeBoth({
        binding,
        client,
        fileName: PROJECT_RULES_FILE,
        write: async () => {
          const put = await client.request('PUT', '/admin/permissions', { ...before, files });
          return ((await permissionsConfig(client)).files ?? put.json) as Record<string, unknown>;
        },
        mirror: async (dir, held) => patchFileRules(dir, held, await permissionsConfig(client)),
        undo: async () => {
          await client.request('PUT', '/admin/permissions', before);
        }
      });
      return jsonResult({ files: answer, project });
    })
  );

  // P112 OWN-026 FIX-01 (P112-OWN023-NOENFORCETOOL): an agent that read `enforced: false` from
  // get_backend_permissions had no way to turn the rules on, and built on an open backend.
  server.registerTool(
    'set_backend_enforcement',
    {
      title: 'Turn backend rules on or off',
      description:
        "Turn a local backend's permission rules on (enforced) or off (dev-open). Enforced, they hold on this " +
        'machine as they do deployed. Also sets who may sign up, and whether a new collection stays closed until it has rules.',
      inputSchema: {
        backendId: z.string().optional(),
        enforced: z.boolean().optional().describe('true: enforce the rules; false: dev-open'),
        // OVN1212-SIGNUPRULENOTOOL: written once by create_project, and no tool changed it
        signup: z.enum(['public', 'nobody']).optional().describe('Who may make an account, guests too ("nobody": only you, in the back office)'),
        // P143 NCB-006
        newCollections: z
          .enum(['open', 'closed'])
          .optional()
          .describe('"closed": a collection refuses everyone but the admin for any action with no rule written yet; "open": it follows the defaults')
      }
    },
    guarded(async ({ backendId, enforced, signup, newCollections }) => {
      if (enforced === undefined && signup === undefined && newCollections === undefined)
        throw new ToolError('invalid-argument', 'Give enforced, signup, newCollections, or any of them.');
      const client = await requireBackend(backendId);
      const { json } = await client.request('GET', '/admin/permissions');
      const current = json as { config: Record<string, unknown> };
      const next = {
        ...current.config,
        ...(enforced === undefined ? {} : { devOpen: !enforced }),
        ...(signup ? { signup } : {}),
        ...(newCollections ? { newCollections } : {})
      };
      let project: unknown;
      let put: { json: unknown };
      if (signup) {
        // the project's rules file is what a deploy carries, so who may sign up is kept there too
        const both = await writeBoth({
          binding,
          client,
          fileName: PROJECT_RULES_FILE,
          write: async () => client.request('PUT', '/admin/permissions', next),
          mirror: (dir) => patchSignup(dir, signup, next),
          undo: async () => {
            await client.request('PUT', '/admin/permissions', current.config);
          }
        });
        put = both.answer;
        project = both.project;
      } else put = await client.request('PUT', '/admin/permissions', next);
      const after = (await client.request('GET', '/admin/permissions')).json as { enforced?: boolean };
      return jsonResult({
        ...(put.json as object),
        enforced: after.enforced === true,
        ...(signup ? { signup, project } : {}),
        note: after.enforced ? ENFORCED_RULES_NOTE : OPEN_RULES_NOTE
      });
    })
  );

  server.registerTool(
    'reset_collection_permissions',
    {
      title: 'Reset collection permissions',
      description: "Remove a collection's permission overrides so it reverts to the backend defaults.",
      inputSchema: {
        backendId: z.string().optional(),
        collection: z.string().describe('The collection to revert to defaults')
      }
    },
    guarded(async ({ backendId, collection }) => {
      const client = await requireBackend(backendId);
      const route = `/admin/permissions/collections/${encodeURIComponent(collection)}`;
      const before = await collectionRule(client, collection);
      const { answer, project } = await writeBoth({
        binding,
        client,
        fileName: PROJECT_RULES_FILE,
        write: async () => (await client.request('DELETE', route)).json,
        mirror: async (dir) => patchRules(dir, collection, null, await permissionsConfig(client)),
        undo: async () => {
          if (before) await client.request('PUT', route, before);
        }
      });
      return jsonResult({ ...(answer as object), project });
    })
  );

  server.registerTool(
    'create_backend_role',
    {
      title: 'Create backend role',
      description: 'Create a role on a running backend. Roles are referenced from permissions as "role:<name>".',
      inputSchema: {
        backendId: z.string().optional(),
        name: z.string().describe('Role name (letters, digits, _ and - only)')
      }
    },
    guarded(async ({ backendId, name }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('POST', '/admin/roles', { name });
      return jsonResult(json);
    })
  );

  server.registerTool(
    'delete_backend_role',
    {
      title: 'Delete backend role',
      description: 'Delete a role (and its memberships) from a running backend.',
      inputSchema: { backendId: z.string().optional(), name: z.string().describe('Role to delete') }
    },
    guarded(async ({ backendId, name }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('DELETE', `/admin/roles/${encodeURIComponent(name)}`);
      return jsonResult(json);
    })
  );

  server.registerTool(
    'set_backend_record',
    {
      title: 'Write one backend record',
      description:
        'Seed or fix one row: `set` fields on the row `objectId` names (answers what they were and are now), or with ' +
        "no objectId create one. The data is the person's: change only what they asked for.",
      inputSchema: {
        backendId: z.string().optional(),
        collection: z.string(),
        objectId: z.string().optional(),
        set: z.record(z.string(), z.unknown())
      }
    },
    guarded(async ({ backendId, collection, objectId, set }) => {
      const route = recordRoute(collection, objectId);
      const keys = Object.keys(set);
      const reserved = keys.filter((k) => RESERVED_RECORD_FIELDS.includes(k));
      if (!keys.length || reserved.length) {
        throw new ToolError(
          'invalid-argument',
          reserved.length ? `${reserved.join(', ')} ${reserved.length > 1 ? 'are' : 'is'} the backend's to set.` : '`set` names no field.'
        );
      }
      const client = await requireBackend(backendId);
      if (objectId) {
        const { status, json: before } = await client.request('GET', route, undefined, [404]);
        if (status === 404) throw new ToolError('not-found', `No ${collection} row ${objectId}.`);
        await client.request('PUT', route, set);
        const { json: after } = await client.request('GET', route);
        const was = pick(before, keys);
        const now = pick(after, keys);
        const changed = keys.filter((k) => JSON.stringify(was[k]) !== JSON.stringify(now[k]));
        return jsonResult({ collection, objectId, was, now, changed });
      }
      const { json: made } = await client.request('POST', route, set);
      const id = (made as { objectId?: string })?.objectId;
      const { json: created } = id ? await client.request('GET', recordRoute(collection, id)) : { json: made };
      return jsonResult({ collection, created });
    })
  );

  /**
   * Ruling n-delete (Richard, 2026-12-13, "Yes"; rulings sheet #27, record-delete-tool): after testing, an AI coder
   * cleans up its own test rows and test accounts instead of leaving them in the person's app or writing a throwaway
   * workflow. Three limits, all of them the ruling's:
   * - **Local only.** A backend that is an app online is refused, whatever `NODEGX_ONLINE_WRITES` says.
   * - **Named.** Each call names the rows (by objectId, in one table) or the accounts (by id, username or email) it
   *   deletes, at most 50; there is no filter and no "every row". The answer lists what went, as it was.
   * - **Never through `call_tool`** (`disclosure.ts` `NEVER_THROUGH_CALL_TOOL`), so the client asks the person to
   *   approve each call by this tool's own name.
   * An account with backend access (an admin, full or read-only) is refused: those are removed by hand.
   */
  server.registerTool(
    'delete_backend_records',
    {
      title: 'Delete named test rows or test accounts (local backend only)',
      description:
        'Delete the rows you name (`collection` + `objectIds`) or the accounts you name (`accounts`: ids, usernames ' +
        'or emails), at most 50, on a backend running on this computer. For cleaning up what YOU made while testing: ' +
        'never the person\'s own data unless they asked. Refused on an app online and on an admin account. Answers ' +
        'what was deleted, as it was, and what was not found.',
      inputSchema: {
        backendId: z.string().optional(),
        collection: z.string().optional().describe('The table the rows are in (with objectIds)'),
        objectIds: z.array(z.string()).optional().describe('The rows to delete, by objectId'),
        accounts: z.array(z.string()).optional().describe('Test accounts to delete: objectId, username or email')
      }
    },
    guarded(async ({ backendId, collection, objectIds, accounts }) => {
      const ids = [...new Set(objectIds ?? [])];
      const people = [...new Set(accounts ?? [])];
      if (!ids.length && !people.length) {
        throw new ToolError('invalid-argument', 'Name what to delete: `collection` and `objectIds`, or `accounts`. Nothing was deleted.');
      }
      if (ids.length && !collection) throw new ToolError('invalid-argument', '`objectIds` needs the `collection` they are in. Nothing was deleted.');
      if (ids.length + people.length > 50) {
        throw new ToolError('invalid-argument', `At most 50 a call; this names ${ids.length + people.length}. Nothing was deleted.`);
      }
      const client = await requireBackend(backendId);
      if (client.descriptor.deployed) {
        throw new ToolError(
          'read-only',
          `${client.descriptor.id} is your app online. delete_backend_records works only on a backend running on this ` +
            'computer, whatever NODEGX_ONLINE_WRITES says: rows and accounts online are deleted by a person, in the ' +
            "app's back office (/_admin). Nothing was deleted.",
          { backendId: client.descriptor.id }
        );
      }
      // Find everything first: a name that matches nothing, or an admin account, refuses the whole call, so it never
      // deletes half of what it was asked to.
      const rows: Array<{ objectId: string; was: unknown }> = [];
      const missing: string[] = [];
      for (const id of ids) {
        const { status, json } = await client.request('GET', recordRoute(collection!, id), undefined, [404]);
        if (status === 404) missing.push(`${collection} ${id}`);
        else rows.push({ objectId: id, was: json });
      }
      type Person = { objectId: string; username?: string; email?: string; adminAccess?: string | null };
      const found: Person[] = [];
      for (const who of people) {
        const direct = await client.request('GET', `/admin/users/${encodeURIComponent(who)}`, undefined, [400, 404]);
        let person = direct.status === 200 ? ((direct.json as { user?: Person }).user ?? null) : null;
        if (!person) {
          const { json } = await client.request('GET', `/admin/users?q=${encodeURIComponent(who)}&limit=50`, undefined, [400, 404]);
          const list = ((json as { users?: Person[]; results?: Person[] })?.users ?? (json as { results?: Person[] })?.results ?? []) as Person[];
          person = list.find((u) => u.username === who || u.email === who) ?? null;
        }
        if (!person) missing.push(`account ${who}`);
        else if (person.adminAccess) {
          throw new ToolError(
            'conflict',
            `${person.username || person.email || person.objectId} has backend access (${person.adminAccess}): an admin ` +
              'account is removed by a person in the back office, never by this tool. Nothing was deleted.'
          );
        } else if (!found.some((f) => f.objectId === person!.objectId)) found.push(person);
      }
      if (missing.length) {
        throw new ToolError('not-found', `Not found: ${missing.join(', ')}. Nothing was deleted; name only what exists.`, { missing });
      }
      for (const row of rows) await client.request('DELETE', recordRoute(collection!, row.objectId));
      for (const person of found) await client.request('DELETE', `/admin/users/${encodeURIComponent(person.objectId)}`);
      return jsonResult({
        deleted: {
          ...(rows.length ? { collection, rows } : {}),
          ...(found.length ? { accounts: found.map((p) => ({ objectId: p.objectId, username: p.username, email: p.email })) } : {})
        },
        backend: client.descriptor.id
      });
    })
  );

  server.registerTool(
    'assign_role_user',
    {
      title: 'Assign / remove a role member',
      description:
        'Add or remove a user from a role on a running backend. Set `remove: true` to revoke membership.',
      inputSchema: {
        backendId: z.string().optional(),
        role: z.string().describe('Role name'),
        userId: z.string().describe('The _User objectId to assign'),
        remove: z.boolean().optional().describe('Remove instead of add')
      }
    },
    guarded(async ({ backendId, role, userId, remove }) => {
      const client = await requireBackend(backendId);
      const json = remove
        ? (await client.request('DELETE', `/admin/roles/${encodeURIComponent(role)}/users/${encodeURIComponent(userId)}`))
            .json
        : (await client.request('POST', `/admin/roles/${encodeURIComponent(role)}/users`, { userId })).json;
      return jsonResult(json);
    })
  );

  // P140 SBO-006. The back office for staff: a role is given collections (and fields within them) or other pages of
  // the dashboard, and the backend enforces it. "Give Marie access to orders only" is one call.
  const officeCollection = z.object({
    fields: z.array(z.string()).optional().describe('Fields shown; omit for all'),
    edit: z.array(z.string()).optional().describe('Fields they may change; omit for none'),
    create: z.boolean().optional(),
    delete: z.boolean().optional()
  });
  server.registerTool(
    'set_backoffice_access',
    {
      title: 'Give a role back-office access',
      description:
        'Set what a role sees in the back office (the dashboard staff sign into) — enforced by the backend. ' +
        'Replaces the role\'s access; creates the role if new; addMembers adds people by email, username or id. ' +
        'E.g. role "staff", collections {Order:{edit:["status"]}}, addMembers ["marie@shop.test"]. remove: true takes it away.',
      inputSchema: {
        backendId: z.string().optional(),
        role: z.string(),
        collections: z.record(officeCollection).optional().describe('Collection name → what they may do there'),
        pages: z.array(z.string()).optional().describe('Other back-office page ids (get_backoffice_access lists them)'),
        addMembers: z.array(z.string()).optional(),
        remove: z.boolean().optional()
      }
    },
    guarded(async ({ backendId, role, collections, pages, addMembers, remove }) => {
      const client = await requireBackend(backendId);
      const route = `/admin/backoffice/roles/${encodeURIComponent(role)}`;
      if (remove) return jsonResult((await client.request('DELETE', route)).json);
      // Only people named: keep what the role already has, so "add Pat to staff" never empties the role.
      let grant: Record<string, unknown> = {};
      if (collections === undefined && pages === undefined) {
        const current = (await client.request('GET', '/admin/backoffice')).json as { config?: { roles?: Record<string, object> } };
        grant = { ...(current.config?.roles?.[role] ?? {}) };
      } else {
        if (collections !== undefined) grant.collections = collections;
        if (pages !== undefined) grant.pages = pages;
      }
      const body = addMembers === undefined ? grant : { ...grant, addMembers };
      return jsonResult((await client.request('PUT', route, body)).json);
    })
  );

  server.registerTool(
    'set_backend_email_config',
    {
      title: 'Set backend email config',
      description:
        'Configure the email subsystem (BAK-002) on a running backend: how mail leaves (`transport`: smtp, or ' +
        'brevo\'s HTTP API, the one that works on Cloudflare), SMTP host/port/security/username, ' +
        'from-address/name, the base-URL (shared with BAK-004 — set it once here), and the verification policy. ' +
        'Pass `smtpPassword` or `apiKey` to (re)set a credential — stored in the backend\'s secrets.json, never ' +
        'echoed back by any read tool. Omitted fields keep their current value.',
      inputSchema: {
        backendId: z.string().optional(),
        enabled: z.boolean().optional().describe('Master on/off switch for sending mail'),
        transport: z.enum(['smtp', 'brevo']).optional().describe('smtp (default), or brevo: its HTTP API, which a Worker can reach'),
        api: z.object({ endpoint: z.string().optional() }).optional().describe('An HTTP transport\'s address, when not the provider\'s own'),
        apiKey: z.string().optional().describe('The HTTP transport\'s key — write-only, stored in secrets.json'),
        smtp: z
          .object({
            host: z.string().optional(),
            port: z.number().optional(),
            secure: z.boolean().optional().describe('true = implicit TLS (~465); false = STARTTLS/plaintext (~587/25)'),
            username: z.string().optional()
          })
          .optional(),
        smtpPassword: z.string().optional().describe('The SMTP credential — write-only, stored in secrets.json'),
        fromAddress: z.string().optional(),
        fromName: z.string().optional(),
        baseUrl: z.string().optional().describe('The backend\'s deployed origin, e.g. "https://api.example.com" — used to build links in emails'),
        verification: z
          .object({
            sendOnSignup: z.boolean().optional().describe('Send a verification email automatically on signup'),
            requireForLogin: z.boolean().optional().describe('Block login until emailVerified is true')
          })
          .optional()
      }
    },
    guarded(async ({ backendId, smtpPassword, apiKey, ...config }) => {
      const client = await requireBackend(backendId);
      const body: Record<string, unknown> = { config };
      if (smtpPassword !== undefined) body.smtpPassword = smtpPassword;
      if (apiKey !== undefined) body.apiKey = apiKey;
      const { json } = await client.request('PUT', '/admin/email/config', body);
      return jsonResult(json);
    })
  );

  server.registerTool(
    'send_backend_test_email',
    {
      title: 'Send a backend test email',
      description:
        'Send a real test email through a running backend\'s configured SMTP right now. Throws loudly with the ' +
        'actionable reason if email is not configured — this is the admin-authenticated surface where loud ' +
        'failure applies (unlike the public reset/verify endpoints, which stay uniform for anti-enumeration).',
      inputSchema: { backendId: z.string().optional(), to: z.string().describe('Address to send the test email to') }
    },
    guarded(async ({ backendId, to }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('POST', '/admin/email/test', { to });
      return jsonResult(json);
    })
  );

  server.registerTool(
    'set_backend_email_template',
    {
      title: 'Set a backend email template override',
      description:
        'Override one email template\'s subject/text/html for this backend. Omitted fields fall back to the ' +
        'shipped default (a partial override, not a full replacement). Use {{variable}} for interpolation — ' +
        'passwordReset gets appName/username/resetUrl/expiresIn; verifyEmail gets appName/username/verifyUrl; ' +
        'magicLink (the sign-in link) gets appName/magicLinkUrl/expiresIn; emailCode gets appName/code/expiresIn.',
      inputSchema: {
        backendId: z.string().optional(),
        templateId: z.enum(EMAIL_TEMPLATE_IDS),
        subject: z.string().optional(),
        text: z.string().optional(),
        html: z.string().optional()
      }
    },
    guarded(async ({ backendId, templateId, subject, text, html }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('PUT', `/admin/email/templates/${encodeURIComponent(templateId)}`, {
        subject,
        text,
        html
      });
      return jsonResult(json);
    })
  );

  server.registerTool(
    'reset_backend_email_template',
    {
      title: 'Reset a backend email template to its default',
      description: 'Remove a template override so it reverts to the shipped default.',
      inputSchema: { backendId: z.string().optional(), templateId: z.enum(EMAIL_TEMPLATE_IDS) }
    },
    guarded(async ({ backendId, templateId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('DELETE', `/admin/email/templates/${encodeURIComponent(templateId)}`);
      return jsonResult(json);
    })
  );

  /**
   * P112 OWN-015 — the key a cloud function's Secret node reads, set without it ever reaching the project or the
   * browser. CWF-009 built the store, the node and `PUT /admin/secrets/:name`; nothing an agent could call reached
   * it, so on the npm path an API key could only sit in an HTTP Request node in the page. The value goes to the
   * backend's secrets.json and nowhere else: it is not echoed, and no tool reads it back (admin-secrets.ts rule 2).
   */
  server.registerTool(
    'set_function_secret',
    {
      title: 'Set a cloud function secret',
      description:
        'Store a credential (an API key, a token) on a running backend for a cloud function\'s Secret node, or a ' +
        'workflow http-request step\'s authSecret, of the same name. A key the person pastes goes here, not in a ' +
        'file. It lands in the backend\'s secrets.json, never in the project or the page, and is ' +
        'never echoed. LEAVE OUT `value` (the person\'s way, P112-S14-PERSONKEY): the first call adds `NAME=` to ' +
        "the project's .env and tells you what to say. The app's backend reads that line itself whenever a function " +
        'asks, so once the person has pasted the key and saved, the feature works with nothing more to call; ' +
        'calling it again only checks the line is filled (for an older backend it also sends the key there). ' +
        'Never open .env yourself, and never ask for a key in the chat.',
      inputSchema: {
        backendId: z.string().optional(),
        name: z.string().describe('The name a Secret node asks for, e.g. "GOOGLE_TTS_KEY". Letters, digits, _ . -'),
        value: z.string().optional().describe('Only if the person typed the key to you on purpose. Write-only.')
      }
    },
    guarded(async ({ backendId, name, value }) => {
      if (value !== undefined) {
        const client = await requireBackend(backendId);
        const { json } = await client.request('PUT', `/admin/secrets/${encodeURIComponent(name)}`, { value });
        return jsonResult(json);
      }
      const projectDir = binding?.peek()?.projectDir;
      if (!projectDir) {
        throw new ToolError(
          'invalid-argument',
          'No project is open, so there is no .env to read the key from. Open the project first (open_project).'
        );
      }
      const reading = readEnvSecret(projectDir, name);
      if (reading.state !== 'filled') {
        const { file } = ensureEnvPlaceholder(projectDir, name);
        // P112-OWN023-KEYNEEDSAGENT: the backend reads the line itself, so the person needs no agent to switch the
        // feature on. Only a backend that answers and says it reads no project's file (an older one) still needs
        // the second call.
        const reads = await backendReadsProjectEnv(backendId ?? boundBackendId(binding));
        return jsonResult({
          set: false,
          waitingForPerson: true,
          file,
          line: `${name}=`,
          tellThePerson:
            `Open the file ".env" in your project folder (${file}). On the line ${name}=, paste your key right ` +
            'after the = sign, with no spaces, then save the file' +
            (reads === false
              ? ' and tell me you are done.'
              : '. Your app reads the key from that file as soon as you save it: there is nothing to restart, and ' +
                'you do not need me for it. To change the key later, change that line and save.') +
            ' The file stays on your computer: it is never published and git ignores it.',
          next:
            reads === false
              ? `When the person says it is done, call set_function_secret { name: "${name}" } again (no value).`
              : `Nothing more to call: the app's backend reads ${name} from .env whenever a function asks. ` +
                `set_function_secret { name: "${name}" } again (no value) only checks that the line is filled.`
        });
      }
      const client = await requireBackend(backendId);
      const listing = await secretsListing(client);
      if (Array.isArray(listing?.projectEnvFile) && listing.projectEnvFile.includes(name)) {
        // No copy into secrets.json: a copy would outlive the line (an emptied line would keep answering with the
        // old key), and the backend already answers from the file.
        return jsonResult({
          set: true,
          name,
          from: reading.file,
          characters: reading.value.length,
          readFromFile: true,
          ...(listing.secrets?.some((s) => s.name === name)
            ? {
                olderCopy:
                  `The backend also holds a stored ${name} from an earlier call. The .env line wins while it is ` +
                  "filled; the backend's Secrets page deletes the stored copy."
              }
            : {}),
          note: 'The backend reads this key from .env whenever a function asks. The value did not pass through this conversation.'
        });
      }
      const { json } = await client.request('PUT', `/admin/secrets/${encodeURIComponent(name)}`, {
        value: reading.value
      });
      return jsonResult({
        ...(json as object),
        set: true,
        name,
        from: reading.file,
        characters: reading.value.length,
        note: 'Sent from .env to the backend. The value did not pass through this conversation.'
      });
    })
  );

  server.registerTool(
    'create_backend_api_key',
    {
      title: 'Create backend API key',
      description:
        'Issue a scoped, revocable API key for server-to-server callers on a running backend. The plaintext ' +
        'secret is returned EXACTLY ONCE — store it now; it is unrecoverable afterwards.',
      inputSchema: {
        backendId: z.string().optional(),
        name: z.string().describe('A human label for the key'),
        scopes: scopeList
      }
    },
    guarded(async ({ backendId, name, scopes }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('POST', '/admin/keys', { name, scopes });
      return jsonResult({ ...(json as object), note: 'Store `secret` now — it is not recoverable.' });
    })
  );

  server.registerTool(
    'revoke_backend_api_key',
    {
      title: 'Revoke backend API key',
      description:
        'Revoke an API key by its objectId, or end a signed-in app by its connectionId (both from ' +
        'list_backend_api_keys). It stops working immediately.',
      inputSchema: {
        backendId: z.string().optional(),
        objectId: z.string().optional().describe('The key objectId to revoke'),
        connectionId: z.string().optional().describe('A connection id from `connections`, to end it')
      }
    },
    guarded(async ({ backendId, objectId, connectionId }) => {
      if (!objectId === !connectionId) throw new ToolError('invalid-argument', 'Give exactly one of objectId (a key) or connectionId (a signed-in app).');
      const client = await requireBackend(backendId);
      const { json } = connectionId
        ? await client.request('POST', `/admin/connections/${encodeURIComponent(connectionId)}/revoke`)
        : await client.request('DELETE', `/admin/keys/${encodeURIComponent(String(objectId))}`);
      return jsonResult(json);
    })
  );

  // ==========================================================================
  // Triggers (WF-005) — the agent-authors-automation surface
  // ==========================================================================

  const triggerFields = {
    type: z.enum(['schedule', 'webhook', 'db-change']).describe('Trigger type'),
    name: z.string().optional().describe('Human label'),
    enabled: z.boolean().optional().describe('Enabled (default true)'),
    target: z
      .object({
        kind: z.enum(['function', 'workflow']),
        name: z.string().describe('The function name, or the workflow id when kind is "workflow"')
      })
      .describe('What this trigger invokes: a cloud function, or a WF-001 workflow (kind "workflow", name = workflow id)'),
    schedule: z
      .object({
        cron: z.string().describe('5-field cron or @preset (@hourly/@daily/…). Local timezone.'),
        missedFirePolicy: z.enum(['skip', 'run-once-on-start']).describe('What to do about fires missed while down'),
        // FED-004. Omit for the default, `skip`. Writable here because a policy an
        // agent can read and not set is a policy it cannot fix (phase rule 1).
        overlapPolicy: z
          .enum(['skip', 'queue-one', 'allow'])
          .optional()
          .describe('What a fire does when the previous one is still running (default skip)')
      })
      .optional()
      .describe('Required for type "schedule"'),
    webhook: z
      .object({
        slug: z.string().describe('URL slug: POST /hooks/<backendId>/<slug>'),
        scheme: z.enum(['hmac-sha256', 'hmac-sha512', 'token']).optional().describe('Secret scheme (default hmac-sha256; hmac-sha512 is Paystack: secret = its key)'),
        maxBodyBytes: z.number().optional().describe('Body size limit (default 1MB)')
      })
      .optional()
      .describe('Required for type "webhook"'),
    dbChange: z
      .object({
        collection: z.string(),
        actions: z.array(z.enum(['create', 'update', 'delete'])).describe('Which post-commit actions fire it')
      })
      .optional()
      .describe('Required for type "db-change"'),
    secret: z.string().optional().describe('Webhook only: set an explicit secret (else one is minted and returned once)')
  };

  server.registerTool(
    'create_backend_trigger',
    {
      title: 'Create a backend trigger',
      description:
        'Add an automation trigger to a running backend (WF-005): a cron schedule, an incoming webhook, or a ' +
        'db-change event, each invoking a designated cloud function. For a webhook, the per-hook secret is ' +
        'returned EXACTLY ONCE (store it now) — point the sender at POST /hooks/<backendId>/<slug> with an ' +
        'X-Hub-Signature-256 HMAC (or the token scheme). The definition is persisted and deploys with the backend. ' +
        'A schedule or db-change run counts as the app: it passes a signed-in-only function, nobody signed in. A webhook does not.',
      inputSchema: { backendId: z.string().optional(), ...triggerFields }
    },
    guarded(async ({ backendId, ...body }) => {
      const client = await requireBackend(backendId);
      const resolved = await resolveFunctionTarget(client, body.target);
      body.target = resolved.target;
      let id = (body as { id?: string }).id;
      const { answer, project } = await writeBoth({
        binding,
        client,
        fileName: PROJECT_AUTOMATIONS_FILE,
        write: async () => {
          const { json } = await client.request('POST', '/admin/triggers', body);
          id = (json as { trigger?: { id?: string } }).trigger?.id ?? id;
          return json;
        },
        mirror: (dir, json) => patchAutomations(dir, 'trigger', id!, (json as { trigger: Record<string, unknown> }).trigger),
        undo: async () => {
          await client.request('DELETE', `/admin/triggers/${encodeURIComponent(id!)}`);
        }
      });
      return jsonResult({ ...(answer as object), project, ...(resolved.note ? { targetResolved: resolved.note } : {}), ...(resolved.warning ? { warning: resolved.warning } : {}) });
    })
  );

  server.registerTool(
    'update_backend_trigger',
    {
      title: 'Update a backend trigger',
      description:
        'Replace a trigger definition by id on a running backend. Same fields as create. A webhook keeps its ' +
        'existing secret, so changing a cron or a target does NOT break senders — but changing webhook.slug ' +
        'changes the URL, and sending `secret` REPLACES it (use rotate_backend_trigger_secret for that, ' +
        'deliberately). The `type` cannot be changed: a different type is a different trigger. Unknown id → 404.',
      inputSchema: { backendId: z.string().optional(), id: z.string().describe('The trigger id'), ...triggerFields }
    },
    guarded(async ({ backendId, id, ...body }) => {
      const client = await requireBackend(backendId);
      const resolved = await resolveFunctionTarget(client, body.target);
      body.target = resolved.target;
      const route = `/admin/triggers/${encodeURIComponent(id)}`;
      const before = await storedTrigger(client, id);
      const { answer, project } = await keepTrigger(
        client,
        id,
        async () => {
          if (before) await client.request('PUT', route, before);
        },
        async () => (await client.request('PUT', route, body)).json
      );
      return jsonResult({ ...(answer as object), project, ...(resolved.note ? { targetResolved: resolved.note } : {}), ...(resolved.warning ? { warning: resolved.warning } : {}) });
    })
  );

  server.registerTool(
    'set_backend_trigger_enabled',
    {
      title: 'Enable / disable a backend trigger',
      description: 'Turn a trigger on or off without deleting it.',
      inputSchema: {
        backendId: z.string().optional(),
        id: z.string().describe('The trigger id'),
        enabled: z.boolean()
      }
    },
    guarded(async ({ backendId, id, enabled }) => {
      const client = await requireBackend(backendId);
      const route = `/admin/triggers/${encodeURIComponent(id)}/enabled`;
      const before = await storedTrigger(client, id);
      const { answer, project } = await keepTrigger(
        client,
        id,
        async () => {
          if (before) await client.request('POST', route, { enabled: before.enabled !== false });
        },
        async () => (await client.request('POST', route, { enabled })).json
      );
      return jsonResult({ ...(answer as object), project });
    })
  );

  // P127-BKO006-NOFIRE: the backend had "Test fire" (`POST /admin/triggers/:id/fire`) and the agent had no way to it.
  // The book club's agent re-timed its Monday schedule to every minute to see it run, which wrote the project's file
  // twice and left the person's real schedule depending on it remembering to put it back.
  server.registerTool(
    'fire_backend_trigger',
    {
      title: 'Fire a backend trigger now',
      description:
        'Run a trigger once, now, as if it had fired (a test fire), and return how it ended and what its function or ' +
        'workflow answered. Changes no schedule and writes nothing to the project: use it to see a schedule, a ' +
        'webhook or a row-change trigger work, instead of re-timing it.',
      inputSchema: {
        backendId: z.string().optional(),
        id: z.string().describe('The trigger id'),
        payload: z.record(z.unknown()).optional().describe('What the fire carries (a webhook body, a row); default {}')
      }
    },
    guarded(async ({ backendId, id, payload }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('POST', `/admin/triggers/${encodeURIComponent(id)}/fire`, payload ?? {});
      return jsonResult(json);
    })
  );

  server.registerTool(
    'rotate_backend_trigger_secret',
    {
      title: 'Rotate a webhook trigger secret',
      description:
        'Mint a NEW secret for a webhook trigger and return it once (WFA-008). Every sender still using the ' +
        'previous secret is rejected from this moment until it is given the new one, so do this only when asked ' +
        'to. Editing a webhook does not need it — an update keeps the existing secret.',
      inputSchema: { backendId: z.string().optional(), id: z.string().describe('The webhook trigger id') }
    },
    guarded(async ({ backendId, id }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('POST', `/admin/triggers/${encodeURIComponent(id)}/secret`);
      return jsonResult(json);
    })
  );

  server.registerTool(
    'delete_backend_trigger',
    {
      title: 'Delete a backend trigger',
      description: 'Remove a trigger (and its webhook secret) from a running backend by id.',
      inputSchema: { backendId: z.string().optional(), id: z.string().describe('The trigger id to delete') }
    },
    guarded(async ({ backendId, id }) => {
      const client = await requireBackend(backendId);
      const before = await storedTrigger(client, id);
      const { answer, project } = await keepTrigger(
        client,
        id,
        async () => {
          // A webhook comes back with a new secret: delete took the old one with it.
          if (before) await client.request('POST', '/admin/triggers', before);
        },
        async () => (await client.request('DELETE', `/admin/triggers/${encodeURIComponent(id)}`)).json
      );
      return jsonResult({ ...(answer as object), project });
    })
  );

  // ==========================================================================
  // Workflows (WF-001) — the agent-authors-multi-step-automation surface
  // ==========================================================================

  const workflowStep = z.object({
    id: z.string().describe('Unique within the workflow; also the execution-history nodeId'),
    name: z.string().optional(),
    /**
     * WFA-007 §4: this was a `z.enum([...nine kinds])` — a BUNDLED COPY of the
     * step vocabulary, inside the one package whose whole doctrine is that the
     * vocabulary is served because it differs per backend. It could accept a
     * kind an older backend cannot run (rejected later, by a 400 mid-save) and
     * could reject a kind a newer backend serves (rejected here, by a schema
     * nobody can update from the outside). Both are the drift the served
     * registry exists to prevent.
     *
     * So the string is open and the SERVED catalog is the gate:
     * `refuseUnservedKinds` reads `GET /admin/workflow-step-kinds` from the
     * target backend and refuses anything it does not serve, naming the tool
     * that would have answered the question.
     */
    kind: z
      .string()
      .describe(
        'What the step runs, e.g. call-function / branch / switch / for-each / merge / transform / validate / ' +
          'filter / sort / deduplicate / split / create-record / update-record / delete-record / find-records / ' +
          'http-request / send-email / stop / return / wait / wait-until. A row made, changed, deleted or found in a workflow is ' +
          'one of the four record steps, an outside API is http-request and an email is send-email, NOT a cloud function (P132). Its key ' +
          'is a Secret named in authSecret (set_function_secret), never typed into the step. send-email sends through the ' +
          "backend's email settings, which are the person's to set (their SMTP server and password): never invent them. THE AUTHORITY IS THE TARGET " +
          'BACKEND: call list_backend_step_kinds against the backend ' +
          "you are authoring for, and use what it returns — for each kind's params, routes and output shape, " +
          'and because the vocabulary differs between backend versions. A kind this backend does not serve is ' +
          'refused before anything is written.'
      ),
    ref: z
      .string()
      .optional()
      .describe('The cloud function to invoke. Required for call-function, and for for-each unless params.workflow names a workflow to run per item; invalid on the others.'),
    params: z
      .record(z.unknown())
      .optional()
      .describe(
        "Params merged into the step input, and the kind's own configuration (condition, cases, …). A param may " +
          'be a literal OR a reference: {"$path":"body.total"} reads the caller\'s data, ' +
          '{"$path":"previous.result.x"} the last step\'s output, {"$path":"upstream.<stepId>.x"} a named earlier ' +
          'step (use this when a branch sits in between), {"$literal":…} escapes. Compute small things with a FORMULA ' +
          '— {"$fn":"date-difference","args":[{"$path":"body.at"},{"$fn":"now"},"days"]}, from the closed ' +
          '`formulaLanguage` only, never invented; a cloud function is for what no formula or step expresses. A reference to a step that does not exist, or is not upstream, is REJECTED at write ' +
          'time. Full spec in list_backend_step_kinds → valueLanguage.\n' +
          'CWF-001: for a kind whose catalog entry carries `paramMapping` (call-function), names OTHER than that ' +
          "kind's own params are yours to choose and arrive at the top level of the function's request body — so " +
          'name them for the function ("amount"), not for wherever the value sits today ("previous"). The names ' +
          'in `paramMapping.reserved` are refused at write time; `previous` in particular would be silently ' +
          'discarded, because the engine writes it after your params.\n' +
          'CWF-004: a `transform` step\'s `output` is `{ "<field>": <value> }`, where a value may also be an ' +
          'OPERATION — {"$lower": …}, {"$concat": [a, " ", b]}, {"$default": [value, fallback]}. The set is ' +
          'CLOSED and SERVED: read `transformLanguage` from list_backend_step_kinds and use only what is in it. ' +
          'Do NOT invent an operation — an unknown $op is refused at write time, not passed through. An ' +
          'operation with one operand takes it verbatim; one with two or more takes an array of exactly that ' +
          'many. Arithmetic is a formula ($fn), which a field may be.\n' +
          'CWF-004 slice 2: a `validate` step\'s `rules` is a non-empty array where each rule has EXACTLY ONE of ' +
          '`path` ({"path":"body.email","type":"string","message":"…"} — `required` defaults to TRUE, so set it ' +
          'false for "optional, but this type when present") or `when` (any condition the branch language can ' +
          'express). The TYPE list is CLOSED and SERVED: read `validateLanguage` from list_backend_step_kinds and ' +
          'use only what is in it — anything richer than a JSON type (an email shape, a range, one of three ' +
          'values) is a `when` rule, NOT a new type. Do not invent one; an unknown type is refused at write time. ' +
          'A validate step has NO `invalid` route: wire `next` for the good path and `onError` for the bad one.\n' +
          'The array steps — `filter`, `sort`, `deduplicate`, `split` — all take `items` (default ' +
          '{"$path":"previous.items"}); a value that is not an array FAILS the step rather than being treated as ' +
          'an empty list. `filter` also takes a `condition` and is the ONLY one with routes (`empty` / ' +
          '`nonempty`). `sort` and `deduplicate` take `by`, a dotted path INSIDE each item — not a $path into the ' +
          'run. `split` takes a required `size`.'
      ),
    timeoutMs: z.number().optional().describe('Per-step timeout (0/omitted = the workflow default)'),
    next: z
      .array(z.string())
      .optional()
      .describe('UNCONDITIONAL success edges: reachable when this step succeeds, whatever it decided'),
    routes: z
      .record(z.array(z.string()))
      .optional()
      .describe(
        'CONDITIONAL named success edges, e.g. {"ontrue":["s2"],"onfalse":["s3"]} for a branch. Only the routes ' +
          'the step selects are taken. Route names are fixed per kind (see list_backend_step_kinds); switch uses ' +
          'its case labels plus "default".'
      ),
    onError: z
      .array(z.string())
      .optional()
      .describe(
        'Error edges: steps reachable when this step fails. Empty/absent = a failure HALTS the run. A handler ' +
          'reached this way receives the failure as `previous.error`. These edges ARE try/catch — there is no ' +
          'try/catch step kind.'
      )
  });

  const workflowFields = {
    name: z.string().optional(),
    entry: z.string().describe('The step id the run starts from'),
    concurrency: z.number().optional().describe('Max concurrent runs of this workflow (default 1; extra runs queue)'),
    timeoutMs: z.number().optional().describe('Whole-workflow timeout in ms (0/omitted = none)'),
    stepTimeoutMs: z.number().optional().describe('Default per-step timeout in ms'),
    ignorePrivacyRules: z
      .boolean()
      .optional()
      .describe(
        "Record steps act as the app, past the tables' rules (omitted = true); false = as a visitor, so the rules decide"
      ),
    // P138 BOS-002
    callable: z
      .boolean()
      .optional()
      .describe(
        'Plain code may call it: POST /functions/<id> (@nodegx/client functions.call), as the signed-in caller under ' +
          "functions.<id> in nodegx.security.json; answers its return. Server logic plain code calls: prefer it to a graph function"
      ),
    // P144 CHA-002
    description: z.string().optional().describe('What it does, in a sentence: what an assistant reads before it calls it'),
    inputs: z
      .array(z.object({ name: z.string(), type: z.string().optional(), required: z.boolean().optional(), default: z.unknown().optional() }))
      .optional()
      .describe('What a caller fills, checked before the first step. type: string, number, boolean, object, array, date'),
    steps: z.array(workflowStep).describe('The step DAG (must be acyclic; every edge target must exist)')
  };

  /**
   * WFA-007 §4 — the served registry is the contract, so make the tool enforce it.
   *
   * The step vocabulary is served by the backend precisely because it can differ
   * between backends. An agent that authors a kind this backend cannot execute
   * is producing a proposal that could never be accepted, and finding that out
   * from a 400 in the middle of a save is later and less useful than finding it
   * out here, one lookup earlier, with the tool that answers the question named.
   */
  async function refuseUnservedKinds(client: BackendClient, steps: { id?: string; kind?: string }[]): Promise<void> {
    const { json } = await client.request('GET', '/admin/workflow-step-kinds');
    const catalog = json as { kinds?: { kind?: string }[]; migratedKinds?: Record<string, string> } | null;
    // A backend that answers the catalog with something that is not a catalog
    // is not evidence that a kind is wrong — say nothing rather than refuse on
    // a guess. The write path's own validation still applies.
    const served = (catalog?.kinds || []).map((k) => k.kind).filter((k): k is string => typeof k === 'string');
    if (served.length === 0) return;

    /**
     * CWF-005: a kind this backend no longer SERVES but still reads and
     * converts — `retry`, folded into `call-function`. An agent that learned the
     * old vocabulary keeps writing it, and the write path accepts-and-migrates
     * rather than rejecting, so refusing here would be this tool inventing a
     * failure the backend does not have. Read from the catalog, never bundled:
     * only the backend knows what it will convert.
     */
    const migrated = catalog?.migratedKinds && typeof catalog.migratedKinds === 'object' ? catalog.migratedKinds : {};

    const unknown = (steps || [])
      .filter(
        (s) =>
          s &&
          typeof s.kind === 'string' &&
          !served.includes(s.kind) &&
          !Object.prototype.hasOwnProperty.call(migrated, s.kind)
      )
      .map((s) => `step "${s.id}" uses kind "${s.kind}"`);
    if (unknown.length === 0) return;

    throw new ToolError(
      'invalid-argument',
      `This backend does not serve ${unknown.length === 1 ? 'that step kind' : 'those step kinds'}: ` +
        `${unknown.join('; ')}. It serves: ${served.join(', ')}. ` +
        'Call list_backend_step_kinds against THIS backend and author from what it returns — the step ' +
        'vocabulary is served per backend and versions differ, which is why it is served rather than bundled.',
      { unknown, served }
    );
  }

  /** The function names this backend serves, as a trigger's target or a step's `ref` must spell them. */
  async function servedFunctions(client: BackendClient): Promise<string[]> {
    const { json } = await client.request('GET', '/admin/permissions/functions');
    return ((json as { functions?: { name?: unknown }[] })?.functions ?? []).map((f) => f.name).filter((n): n is string => typeof n === 'string');
  }

  /**
   * P136-WFSTEPREF: a workflow's function steps read against what the backend serves, by the trigger's rule
   * (`checkStepFunctionRefs`). A short name becomes the served one; a name two functions end with is refused; a name
   * nothing serves is kept, with a warning the answer carries.
   */
  async function resolveStepFunctionRefs<S extends { id?: unknown; kind?: unknown; ref?: unknown }>(
    client: BackendClient,
    steps: S[]
  ): Promise<{ steps: S[]; notes: string[]; warnings: string[] }> {
    if (!steps.some((s) => FUNCTION_STEP_KINDS.includes(String(s.kind)) && typeof s.ref === 'string')) return { steps, notes: [], warnings: [] };
    const checked = checkStepFunctionRefs(steps, await servedFunctions(client));
    if (checked.ambiguous.length) {
      throw new ToolError('invalid-argument', `Nothing was written. ${checked.ambiguous.join(' ')}`, { ambiguous: checked.ambiguous });
    }
    return { steps: checked.steps, notes: checked.notes, warnings: checked.warnings };
  }

  /** What `resolveStepFunctionRefs` said, merged into a workflow tool's answer beside the backend's own warnings. */
  function withStepRefs(answer: Record<string, unknown>, refs?: { notes: string[]; warnings: string[] }): Record<string, unknown> {
    if (!refs || (!refs.notes.length && !refs.warnings.length)) return answer;
    const own = Array.isArray(answer.warnings) ? (answer.warnings as unknown[]) : [];
    return {
      ...answer,
      ...(refs.notes.length ? { stepRefsResolved: refs.notes } : {}),
      ...(refs.warnings.length ? { warnings: [...own, ...refs.warnings] } : {})
    };
  }

  /** P127-BKO006-TRIGGERNAME: a function target read against what the backend serves (`resolveFunctionName`). */
  async function resolveFunctionTarget(
    client: BackendClient,
    target: { kind: 'function' | 'workflow'; name: string },
    purpose: 'trigger' | 'rule' = 'trigger'
  ): Promise<{ target: { kind: 'function' | 'workflow'; name: string }; note?: string; warning?: string }> {
    if (target.kind !== 'function') return { target };
    const served = await servedFunctions(client);
    // OVN1211-FNPERMWARNWORKFLOW (n1-kit-stranger, 2026-12-11): a callable workflow answers `POST /functions/<id>` too,
    // and its rule is a function rule, but only graph functions were counted: "No function called book-court … this
    // trigger fails every time it fires", said of a working workflow and a rule with no trigger. A rule only: a
    // trigger aimed at a function runs a graph function (a workflow is its own target kind).
    if (purpose === 'rule' && !served.includes(target.name)) {
      const listed = await client.request('GET', '/admin/workflow-defs', undefined, [404]);
      const defs = ((listed.json as { workflows?: { id?: unknown; callable?: unknown }[] })?.workflows ?? []);
      if (defs.some((w) => w.id === target.name && w.callable === true)) return { target };
    }
    const found = resolveFunctionName(target.name, served, purpose);
    if (found.kind === 'ambiguous') throw new ToolError('invalid-argument', found.message, { asked: target.name, matches: found.matches });
    if (found.kind === 'resolved') return { target: { ...target, name: found.name }, note: found.note };
    if (found.kind === 'unknown') return { target, warning: found.warning };
    return { target };
  }

  /** The definition currently on the backend, or null when there is none. */
  async function currentWorkflow(
    client: BackendClient,
    id: string
  ): Promise<{ id: string; steps?: { id?: string; ui?: unknown }[] } | null> {
    const { status, json } = await client.request(
      'GET',
      `/admin/workflow-defs/${encodeURIComponent(id)}`,
      undefined,
      [404]
    );
    if (status === 404) return null;
    return (json as { workflow?: { id: string; steps?: { id?: string; ui?: unknown }[] } })?.workflow || null;
  }

  /**
   * WFA-007 §5 — id-keeping, in the one field an agent cannot know.
   *
   * A step's `ui` is its canvas position: editor-owned, engine-ignored, and
   * absent from every authoring example. An update that re-sent the steps
   * without it would silently re-lay-out a workflow somebody had arranged by
   * hand — the diff would then read as "every step moved", which is exactly the
   * unreadable-diff failure §5 exists to prevent.
   *
   * So a proposed step whose id matches an existing one, and which says nothing
   * about position, keeps the position it had. AIX-002's field-carryover
   * pattern, applied to the field it matters for.
   */
  function carryOverStepUi(
    steps: { id?: string; ui?: unknown }[],
    existing: { steps?: { id?: string; ui?: unknown }[] } | null
  ): { id?: string; ui?: unknown }[] {
    if (!existing?.steps?.length) return steps;
    const byId = new Map(existing.steps.filter((s) => s?.id).map((s) => [s.id as string, s]));
    return (steps || []).map((step) => {
      if (!step || step.ui !== undefined || !step.id) return step;
      const previous = byId.get(step.id);
      return previous?.ui !== undefined ? { ...step, ui: previous.ui } : step;
    });
  }

  /**
   * Either write the definition, or stage it for review — the §1 fork.
   *
   * `propose: true` writes NOTHING to the backend. It asks the backend whether
   * the definition would be accepted (the WFA-007 dry run), refuses to stage one
   * that would not, and otherwise drops a proposal file the editor's Workflows
   * panel picks up and renders as a diff on the canvas.
   *
   * `propose: false` is the historical behaviour and stays the default: this
   * task makes a reviewable path exist, it does not close the direct one, and
   * a tool that silently stopped writing would break every agent flow built on
   * it. What changed is that there is now somewhere better to send it.
   */
  async function writeOrPropose(args: {
    client: BackendClient;
    workflowId: string | undefined;
    body: Record<string, unknown>;
    propose?: boolean;
    note?: string;
    /** POST for a create, PUT for an update. */
    method: 'POST' | 'PUT';
    routePath: string;
    /** P136-WFSTEPREF: what reading the steps' function names said. */
    stepRefs?: { notes: string[]; warnings: string[] };
  }) {
    const { client, body, propose, note, method, routePath, stepRefs } = args;
    if (!propose) {
      // P127 BKO-001: written straight to the project's backend, it is kept in nodegx.automations.json too.
      let id = args.workflowId || (body.id as string | undefined);
      const before = method === 'PUT' && id ? await currentWorkflow(client, id) : null;
      const { answer, project } = await writeBoth({
        binding,
        client,
        fileName: PROJECT_AUTOMATIONS_FILE,
        write: async () => {
          const { json } = await client.request(method, routePath, body);
          id = (json as { workflow?: { id?: string } }).workflow?.id ?? id;
          return json;
        },
        mirror: (dir, json) => patchAutomations(dir, 'workflow', id!, (json as { workflow: Record<string, unknown> }).workflow),
        undo: async () => {
          if (before) await client.request('PUT', `/admin/workflow-defs/${encodeURIComponent(id!)}`, before);
          else await client.request('DELETE', `/admin/workflow-defs/${encodeURIComponent(id!)}`);
        }
      });
      return jsonResult(withStepRefs({ ...(answer as object), project }, stepRefs));
    }

    const workflowId = args.workflowId || (body.id as string | undefined);
    if (!workflowId) {
      throw new ToolError(
        'invalid-argument',
        'A proposal needs an id, because the reviewer is shown a diff against whatever the backend already ' +
          'has under that id. Pass `id` (any value matching [A-Za-z0-9][A-Za-z0-9_-]{0,63}) when proposing.'
      );
    }

    const candidate = { ...body, id: workflowId };
    const { json } = await client.request('POST', '/admin/workflow-defs/validate', candidate);
    const verdict = json as { valid?: boolean; errors?: string[] };
    if (!verdict?.valid) {
      throw new ToolError(
        'validation-failed',
        `This backend would refuse to save that definition, so it was NOT staged for review — a proposal a ` +
          `user cannot accept is worse than no proposal:\n${(verdict?.errors || ['(no reason given)'])
            .map((e) => `  - ${e}`)
            .join('\n')}\nFix it and propose again.`,
        { errors: verdict?.errors || [] }
      );
    }

    const existing = await currentWorkflow(client, workflowId);
    const { proposalId, file } = writeProposal({
      backendId: client.descriptor.id,
      mode: existing ? 'update' : 'create',
      workflowId,
      origin: 'noodl-mcp',
      note,
      workflow: candidate
    });

    return jsonResult(withStepRefs({
      proposed: true,
      proposalId,
      backendId: client.descriptor.id,
      backendName: client.descriptor.name,
      workflowId,
      mode: existing ? 'update' : 'create',
      file,
      validatedAgainst: client.descriptor.name,
      note:
        'Nothing was written to the backend. This is waiting in the editor: Workflows panel → Proposals → ' +
        'Review, where it renders as a diff on the canvas. It is written only if the user accepts it.'
    }, stepRefs));
  }

  const proposeField = {
    propose: z
      .boolean()
      .optional()
      .describe(
        'Stage this for HUMAN REVIEW instead of writing it. Prefer true whenever a person has the NodeGX ' +
          'editor open: the workflow arrives on their canvas as a diff (added / removed / changed steps and ' +
          'edges) and nothing is written until they accept it. The candidate is validated against this backend ' +
          'first and refused if it would not save. Default false, which writes straight to the backend with ' +
          'nobody looking.'
      ),
    note: z
      .string()
      .optional()
      .describe('One or two sentences shown to the reviewer: what this changes and why. Proposals only.')
  };

  server.registerTool(
    'create_backend_workflow',
    {
      title: 'Create a backend workflow',
      description:
        'Author a WF-001 workflow on a running backend: a multi-step, ordered, error-routed, cancellable server ' +
        'execution over a DAG of steps (each one of the kinds list_backend_step_kinds serves). The same steps ' +
        'wanted in two workflows go in ONE workflow of their own, a reusable piece ending in a `return`, run from ' +
        'each with a `run-workflow` step (list_backend_workflows `pieces` lists the ones there are). The definition is validated ' +
        '(acyclic, edges resolve, every step reference is to a step that exists upstream) and REJECTED with the ' +
        'reason if invalid — never silently accepted. It is ' +
        'persisted and deploys with the backend. Point a trigger at it with target {kind:"workflow", name:<id>}. ' +
        'Every `kind` must be one THIS backend serves — call list_backend_step_kinds first; the vocabulary is ' +
        'per backend and this tool refuses a kind it does not serve. Pass `propose: true` to put it in front of ' +
        'a human on the editor canvas instead of writing it.',
      inputSchema: {
        backendId: z.string().optional(),
        id: z.string().optional().describe('Omit to mint one; REQUIRED when proposing'),
        ...workflowFields,
        ...proposeField
      }
    },
    guarded(async ({ backendId, propose, note, ...body }) => {
      const client = await requireBackend(backendId);
      await refuseUnservedKinds(client, body.steps || []);
      const stepRefs = await resolveStepFunctionRefs(client, body.steps || []);
      if (body.steps) body.steps = stepRefs.steps;
      return writeOrPropose({
        client,
        workflowId: body.id,
        body,
        propose,
        note,
        method: 'POST',
        routePath: '/admin/workflow-defs',
        stepRefs
      });
    })
  );

  // ==========================================================================
  // Backups / import / promotion (BAK-007) — write surface
  // ==========================================================================

  server.registerTool(
    'run_backend_backup',
    {
      title: 'Run a backend backup now',
      description:
        'Trigger a consistent whole-backend backup on a running backend immediately (BAK-007): DB snapshot + files ' +
        '+ workflows + config + a hashed manifest, written atomically to the configured destination, then old ' +
        'archives are rotated per retention. Returns the archive path, size, and snapshot mechanism. Fails loudly ' +
        'if the snapshot or write fails (the failure is also recorded in execution history and backup status).',
      inputSchema: { backendId: z.string().optional().describe('Which backend (omit if exactly one is running)') }
    },
    guarded(async ({ backendId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('POST', '/admin/backups');
      return jsonResult(json);
    })
  );

  server.registerTool(
    'set_backend_backup_policy',
    {
      title: 'Set backend backup policy',
      description:
        'Configure a running backend\'s backup policy (BAK-007): the schedule (cron), retention (keepLast / ' +
        'keepDaily / keepWeekly), where archives go (a local directory, or the files bucket), and whether ' +
        'machine-local secrets.json is included (OFF by default). Omitted fields keep their current value. An ' +
        'invalid cron is rejected with the reason.',
      inputSchema: {
        backendId: z.string().optional(),
        schedule: z
          .object({
            enabled: z.boolean(),
            cron: z.string().describe('5-field cron or @preset (@daily/@hourly/…)'),
            missedFirePolicy: z.enum(['skip', 'run-once-on-start']).describe('What to do about runs missed while down')
          })
          .nullable()
          .optional()
          .describe('Set to null to disable scheduled backups'),
        retention: z
          .object({
            keepLast: z.number().optional(),
            keepDaily: z.number().optional(),
            keepWeekly: z.number().optional()
          })
          .optional(),
        destination: z
          .union([
            z.object({ type: z.literal('local').optional(), path: z.string() }),
            z.object({ type: z.literal('s3'), prefix: z.string().optional() })
          ])
          .optional()
          .describe(
            "{path}: a local directory. {type:'s3'}: the bucket configure_backend_files connected (refused if none), " +
              "under prefix (default 'backups/')"
          ),
        includeSecrets: z.boolean().optional()
      }
    },
    guarded(async ({ backendId, ...body }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('PUT', '/admin/backups/config', body);
      return jsonResult(json);
    })
  );

  server.registerTool(
    'update_backend_workflow',
    {
      title: 'Update a backend workflow',
      description:
        'Replace a WF-001 workflow definition by id. Same fields as create; re-validated strictly. ' +
        'READ get_backend_workflow FIRST AND REUSE ITS STEP IDS: a step id is the execution-history nodeId and ' +
        'the canvas node id, so a re-numbered update reviews as a wholesale replacement rather than as the ' +
        'handful of changes you actually made, and it orphans every past run of that workflow. Step canvas ' +
        'positions (`ui`) you omit are carried over from the existing step with the same id. Pass ' +
        '`propose: true` to put the change in front of a human as a diff on the editor canvas instead of ' +
        'writing it.',
      inputSchema: {
        backendId: z.string().optional(),
        id: z.string().describe('The workflow id'),
        ...workflowFields,
        ...proposeField
      }
    },
    guarded(async ({ backendId, id, propose, note, ...body }) => {
      const client = await requireBackend(backendId);
      await refuseUnservedKinds(client, body.steps || []);
      const stepRefs = await resolveStepFunctionRefs(client, body.steps || []);
      const existing = await currentWorkflow(client, id);
      const withPositions = { ...body, steps: carryOverStepUi(stepRefs.steps, existing) };
      return writeOrPropose({
        client,
        workflowId: id,
        body: withPositions,
        propose,
        note,
        method: 'PUT',
        routePath: `/admin/workflow-defs/${encodeURIComponent(id)}`,
        stepRefs
      });
    })
  );

  server.registerTool(
    'delete_backend_workflow',
    {
      title: 'Delete a backend workflow',
      description: 'Remove a WF-001 workflow definition by id from a running backend.',
      inputSchema: { backendId: z.string().optional(), id: z.string().describe('The workflow id to delete') }
    },
    guarded(async ({ backendId, id }) => {
      const client = await requireBackend(backendId);
      const before = await currentWorkflow(client, id);
      const { answer, project } = await writeBoth({
        binding,
        client,
        fileName: PROJECT_AUTOMATIONS_FILE,
        write: async () => (await client.request('DELETE', `/admin/workflow-defs/${encodeURIComponent(id)}`)).json,
        mirror: (dir) => patchAutomations(dir, 'workflow', id, null),
        undo: async () => {
          if (before) await client.request('POST', '/admin/workflow-defs', before);
        }
      });
      return jsonResult({ ...(answer as object), project });
    })
  );

  server.registerTool(
    'run_backend_workflow',
    {
      title: 'Run a backend workflow',
      description:
        'Run a WF-001 workflow now with an optional payload, and get the run result (status, steps run/skipped, ' +
        'the execution id). The run is recorded in the execution history with per-step events, viewable in the ' +
        'History Panel. Use this to test a workflow you just authored. A run that reaches a wait of a minute or more ' +
        'ends `waiting` (its `said`: "waiting until …") and carries on by itself when the time comes.',
      inputSchema: {
        backendId: z.string().optional(),
        id: z.string().describe('The workflow id to run'),
        payload: z.record(z.unknown()).optional().describe('What the workflow reads as body (a caller\'s params), not wrapped in { body }')
      }
    },
    guarded(async ({ backendId, id, payload }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('POST', `/admin/workflow-defs/${encodeURIComponent(id)}/run`, { payload: payload || {} });
      // OVN1211-RUNWORKFLOWPAYLOAD (n1-kit-stranger, 2026-12-11): the club stranger sent `{ body: { court, … } }`, the
      // call's shape, and every rule failed on `body.court`. The payload IS body; a payload that is only `body` says so.
      const wrapped = payload && Object.keys(payload).length === 1 && payload.body && typeof payload.body === 'object';
      return jsonResult(
        wrapped
          ? {
              ...(json as object),
              note: 'The payload is what the workflow reads as body, so this run read body.body.<field>. Send the fields themselves: payload: { … }, as a caller\'s params arrive.'
            }
          : json
      );
    })
  );

  server.registerTool(
    'import_backend_collection',
    {
      title: 'Import records into a backend collection',
      description:
        'Import records into a collection on a running backend (BAK-007), upserting by objectId (existing rows are ' +
        'updated, new ones inserted — re-importing the same content is idempotent). Transactional per collection ' +
        '(all valid rows apply or none) with a rejects report. Set `dryRun: true` to preview created/updated/rejected ' +
        'counts WITHOUT writing anything.',
      inputSchema: {
        backendId: z.string().optional(),
        collection: z.string(),
        format: z.enum(['json', 'csv']).describe('Format of `content`'),
        content: z.string().describe('The JSON (export shape or array) or CSV text to import'),
        dryRun: z.boolean().optional().describe('Preview only; do not write')
      }
    },
    guarded(async ({ backendId, collection, format, content, dryRun }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('POST', `/admin/import/${encodeURIComponent(collection)}`, {
        format,
        content,
        dryRun
      });
      return jsonResult(json);
    })
  );

  server.registerTool(
    'cancel_backend_workflow_run',
    {
      title: 'Cancel a backend workflow run',
      description:
        'Cancel a WF-001 run by its execution id (from run_backend_workflow or the execution history): one in ' +
        'flight, or one waiting on a long wait. It takes no further steps and is recorded as cancelled.',
      inputSchema: {
        backendId: z.string().optional(),
        executionId: z.string().describe('The execution id of the in-flight run')
      }
    },
    guarded(async ({ backendId, executionId }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('POST', `/admin/workflow-runs/${encodeURIComponent(executionId)}/cancel`);
      return jsonResult(json);
    })
  );


  // P139 PIL-005: the operator's decision, the same route and the same audit row as the dashboard's buttons.
  server.registerTool(
    'decide_backend_inbox',
    {
      title: 'Decide what a backend is waiting on',
      description:
        'Approve, edit or reject a proposal from list_backend_inbox, as the operator. The decision carries the waiting ' +
        'run on (its "approved" or "rejected" route) with the decided values, and is recorded in the audit trail. ' +
        '"edit" takes `values`: only the names the proposal lists as editable. Decide only what the person asked you ' +
        'to: this is their decision, made on their behalf.',
      inputSchema: {
        backendId: z.string().optional(),
        id: z.string().describe('The proposal id'),
        decision: z.enum(['approve', 'edit', 'reject']),
        values: z.record(z.unknown()).optional().describe('For "edit": the changed values, by name'),
        note: z.string().optional().describe('Why, in a sentence (kept with the decision)')
      }
    },
    guarded(async ({ backendId, id, decision, values, note }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('POST', `/proposals/${encodeURIComponent(id)}/decide`, {
        decision,
        ...(values ? { values } : {}),
        ...(note ? { note } : {})
      });
      return jsonResult(json);
    })
  );
  server.registerTool(
    'apply_backend_schema',
    {
      title: 'Apply a schema promotion to a backend',
      description:
        'Promote a SOURCE schema snapshot onto a running (target) backend (BAK-007): additive tables/columns, ' +
        'declared indexes (FED-002) and permission/trigger/template config apply automatically; DATA is never ' +
        'touched — a unique index the target\'s rows would refuse is SKIPPED with the duplicate count, never ' +
        'forced by deleting rows. Destructive changes (dropped ' +
        'tables/columns, type changes) are REFUSED unless allowDestructive is true — and then a fresh pre-apply ' +
        'backup is taken first (enforced). Run diff_backend_schema first to preview.',
      inputSchema: {
        backendId: z.string().optional().describe('The TARGET backend'),
        source: z.record(z.unknown()).describe('The source schema snapshot { tables, permissions?, triggers?, templates? }'),
        allowDestructive: z.boolean().optional().describe('Permit destructive changes (forces a pre-apply backup)')
      }
    },
    guarded(async ({ backendId, source, allowDestructive }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('POST', '/admin/schema/apply', { source, allowDestructive });
      return jsonResult(json);
    })
  );

  server.registerTool(
    'restore_backend',
    {
      title: 'Restore a backend from an archive',
      description:
        'Restore a running backend from a backup archive path on the server (BAK-007). Verifies the manifest hashes ' +
        'and engine compatibility, takes a pre-restore safety snapshot, then swaps db + files + workflows + config. ' +
        'DANGEROUS: intended for a quiesced backend — the blessed path for a full recovery is the `nodegx-backend ' +
        'restore` CLI with the service stopped.',
      inputSchema: {
        backendId: z.string().optional(),
        archive: z.string().describe('Absolute path to the .ngxbackup.tar.gz archive on the backend host'),
        safetySnapshot: z.boolean().optional().describe('Take a pre-restore safety snapshot first (default true)')
      }
    },
    guarded(async ({ backendId, archive, safetySnapshot }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('POST', '/admin/backups/restore', { archive, safetySnapshot });
      return jsonResult(json);
    })
  );

  server.registerTool(
    'set_collection_search',
    {
      title: 'Enable/configure full-text search on a collection',
      description:
        'Enable full-text search (FTS5) on a collection of a running backend (BAK-008): pick the text field(s) to ' +
        'index and (optionally) a tokenizer (default unicode61 — no language-specific stemming/CJK segmentation). ' +
        'Rebuilds the search index immediately (safe to call again after changing fields — idempotent). Fields must ' +
        'already exist as columns on the collection. Fails with a clear error (no silent fallback) if the backend\'s ' +
        'SQLite engine lacks FTS5 — check `fts5Available` via get_backend_search_config first if unsure.',
      inputSchema: {
        backendId: z.string().optional(),
        collection: z.string().describe('The collection (class) to index — not a system (_-prefixed) collection'),
        fields: z.array(z.string()).min(1).describe('Text field names on the collection to index'),
        tokenizer: z.string().optional().describe('FTS5 tokenizer (default "unicode61")')
      }
    },
    guarded(async ({ backendId, collection, fields, tokenizer }) => {
      const client = await requireBackend(backendId);
      const body: Record<string, unknown> = { enabled: true, fields };
      if (tokenizer !== undefined) body.tokenizer = tokenizer;
      const { json } = await client.request(
        'PUT',
        `/admin/search/collections/${encodeURIComponent(collection)}`,
        body
      );
      return jsonResult(json);
    })
  );

  const thumbPreset = z.object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    fit: z.enum(['cover', 'contain'])
  });

  server.registerTool(
    'configure_backend_files',
    {
      title: 'Configure backend file storage',
      description:
        'Update a running backend\'s file-storage policy (BAK-006): max upload bytes, content-type allow/deny ' +
        'lists, the storage driver (local, or s3 with endpoint/region/bucket — non-secret shape only; use ' +
        's3AccessKeyId/s3SecretAccessKey to set credentials, which are stored in secrets.json and never echoed ' +
        'back), thumbnail presets, the signed-URL TTL, and the orphan-sweep schedule (report-only by default — ' +
        'it never auto-deletes unless a sweep is explicitly run with deleteOrphans).',
      inputSchema: {
        backendId: z.string().optional(),
        maxUploadBytes: z.number().int().positive().optional(),
        contentTypes: z.object({ allowList: z.array(z.string()).nullable().optional(), denyList: z.array(z.string()).optional() }).optional(),
        driver: z
          .union([
            z.object({ type: z.literal('local') }),
            z.object({
              type: z.literal('s3'),
              endpoint: z.string(),
              region: z.string().optional(),
              bucket: z.string(),
              forcePathStyle: z.boolean().optional()
            })
          ])
          .optional()
          .describe('Switch storage driver. Set s3AccessKeyId/s3SecretAccessKey separately for credentials.'),
        s3AccessKeyId: z.string().optional(),
        s3SecretAccessKey: z.string().optional(),
        thumbnailPresets: z.record(thumbPreset).optional().describe('Replaces the FULL preset set (e.g. { sm: {width:64,height:64,fit:"cover"} })'),
        signedUrlTtlSeconds: z.number().int().positive().optional(),
        privateByDefault: z
          .boolean()
          .optional()
          .describe('true: every upload is private (only its uploader, the roles it names and a signed link open it); only the admin can still publish one'),
        orphanSweep: z
          .object({ enabled: z.boolean(), cron: z.string() })
          .nullable()
          .optional()
          .describe('5-field cron (or @preset); null/omitted-enabled disables the schedule. Sweeps are report-only.')
      }
    },
    guarded(async ({ backendId, maxUploadBytes, contentTypes, driver, s3AccessKeyId, s3SecretAccessKey, thumbnailPresets, signedUrlTtlSeconds, privateByDefault, orphanSweep }) => {
      const client = await requireBackend(backendId);
      const body: Record<string, unknown> = {};
      if (maxUploadBytes !== undefined) body.maxUploadBytes = maxUploadBytes;
      if (contentTypes !== undefined) body.contentTypes = contentTypes;
      if (driver !== undefined) body.driver = driver;
      if (s3AccessKeyId !== undefined || s3SecretAccessKey !== undefined) {
        body.s3Credentials = { accessKeyId: s3AccessKeyId, secretAccessKey: s3SecretAccessKey };
      }
      if (thumbnailPresets !== undefined) body.thumbnails = { presets: thumbnailPresets };
      if (signedUrlTtlSeconds !== undefined) body.signedUrlTtlSeconds = signedUrlTtlSeconds;
      if (privateByDefault !== undefined) body.privateByDefault = privateByDefault;
      if (orphanSweep !== undefined) body.orphanSweep = orphanSweep;
      const { json } = await client.request('PUT', '/admin/files/config', body);
      return jsonResult(json);
    })
  );

  server.registerTool(
    'disable_collection_search',
    {
      title: 'Disable full-text search on a collection',
      description:
        "Turn off a collection's search config and drop its FTS5 shadow table/triggers. The collection's data is " +
        'untouched — only the search index goes away.',
      inputSchema: {
        backendId: z.string().optional(),
        collection: z.string().describe('The collection to stop indexing')
      }
    },
    guarded(async ({ backendId, collection }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('DELETE', `/admin/search/collections/${encodeURIComponent(collection)}`);
      return jsonResult(json);
    })
  );

  server.registerTool(
    'rebuild_search_index',
    {
      title: 'Rebuild a collection\'s search index',
      description:
        'Explicitly reindex a collection whose search is already enabled (BAK-008). Idempotent and safe to call ' +
        'any time (e.g. after a bulk import) — reports rows indexed and elapsed time. Search stays consistent on ' +
        'its own via SQL triggers on every write path, so this is a recovery/verification tool, not a requirement ' +
        'after ordinary creates/updates/deletes.',
      inputSchema: {
        backendId: z.string().optional(),
        collection: z.string().describe('The collection to reindex (must already have search enabled)')
      }
    },
    guarded(async ({ backendId, collection }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request(
        'POST',
        `/admin/search/collections/${encodeURIComponent(collection)}/rebuild`
      );
      return jsonResult(json);
    })
  );

  server.registerTool(
    'run_backend_file_sweep',
    {
      title: 'Run the file orphan sweep now',
      description:
        'Run a backend\'s file-storage orphan sweep immediately (BAK-006), outside its schedule: finds storage ' +
        'blobs with no metadata row (orphan blobs) and metadata rows whose blob is missing (orphan rows). ' +
        'REPORT-ONLY by default — pass deleteOrphans:true to actually delete orphan BLOBS (orphan ROWS are never ' +
        'auto-deleted; a metadata row with a missing blob is a data-integrity signal for a human to look at). ' +
        'A blob under 5 minutes old may still be arriving: it is listed in tooNew and never deleted.',
      inputSchema: {
        backendId: z.string().optional(),
        deleteOrphans: z.boolean().optional().describe('Actually delete orphan blobs found by this run (default false: report only)')
      }
    },
    guarded(async ({ backendId, deleteOrphans }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('POST', '/admin/files/sweep', { deleteOrphans: !!deleteOrphans });
      return jsonResult(json);
    })
  );

  // --------------------------------------------------------------------------
  // BAK-004 — configuring sign-in.
  //
  // The phase's AI-visibility rule applied to auth: an agent must be able to
  // stand up "sign in with Google" end to end, which means adding the provider,
  // setting its secret, allowing the app's origin to be redirected to, and
  // reporting the callback URL back to the human who has to paste it into a
  // provider console. All four are here.
  // --------------------------------------------------------------------------

  server.registerTool(
    'configure_backend_auth_provider',
    {
      title: 'Add or update a sign-in provider',
      description:
        'Add or update one OAuth/OIDC sign-in provider on a running backend (BAK-004). Start from a `preset` — ' +
        '"google" and "github" fill in the issuer, scopes and display name so only a client id and secret are ' +
        'needed; "oidc" is the generic path for Keycloak, Authentik, Entra ID, Auth0, Okta and the rest, where ' +
        'you supply the issuer URL and everything else comes from its discovery document. The response includes ' +
        'the exact `callbackUrl` to register in the provider console, and `ready`/`notReadyReason` saying whether ' +
        'sign-in would actually work right now. The client secret is written to the backend\'s secrets.json and ' +
        'is never readable again through any API.',
      inputSchema: {
        backendId: z.string().optional(),
        id: z
          .string()
          .describe(
            'Provider id — a lowercase slug that appears in the callback URL, so changing it later invalidates ' +
              'what is registered with the provider. Use "google"/"github" for the presets.'
          ),
        preset: z.enum(['google', 'github', 'oidc']).optional().describe('Fill in kind/issuer/scopes/display name'),
        displayName: z.string().optional().describe('What a sign-in button should say'),
        enabled: z.boolean().optional().describe('Offer this provider to users (default false on create)'),
        clientId: z.string().optional(),
        clientSecret: z.string().optional().describe('Stored in secrets.json; never returned by any read'),
        issuer: z
          .string()
          .optional()
          .describe('OIDC issuer URL, e.g. https://keycloak.example.com/realms/myrealm. Must be empty for github.'),
        scopes: z.array(z.string()).optional().describe('Defaults come from the preset'),
        allowSignup: z
          .boolean()
          .optional()
          .describe('May a first-time user CREATE an account with this provider? false = existing users only.')
      }
    },
    guarded(async ({ backendId, id, ...provider }) => {
      const client = await requireBackend(backendId);
      const body = Object.fromEntries(Object.entries(provider).filter(([, v]) => v !== undefined));
      const { json } = await client.request('PUT', `/admin/auth/providers/${encodeURIComponent(id)}`, body);
      return jsonResult(json);
    })
  );

  server.registerTool(
    'remove_backend_auth_provider',
    {
      title: 'Remove a sign-in provider',
      description:
        'Delete a sign-in provider from a running backend and forget its client secret. Linked user identities ' +
        'are KEPT, so re-adding the same provider id restores sign-in for those accounts — but while it is absent, ' +
        'users with no password and no other provider cannot sign in.',
      inputSchema: { backendId: z.string().optional(), id: z.string().describe('The provider id to remove') }
    },
    guarded(async ({ backendId, id }) => {
      const client = await requireBackend(backendId);
      const { json } = await client.request('DELETE', `/admin/auth/providers/${encodeURIComponent(id)}`);
      return jsonResult(json);
    })
  );

  server.registerTool(
    'configure_backend_auth_policy',
    {
      title: 'Configure magic links, redirect allow-list and account linking',
      description:
        "The non-provider half of a backend's sign-in config (BAK-004). `redirectAllowList` is the one an app " +
        'usually needs: the backend refuses to redirect a completed sign-in anywhere that is not same-origin or ' +
        'on this list, which is what stops an auth callback being used as an open redirect — so an app on a ' +
        'different origin from the backend must have its origin added here or every sign-in is refused before it ' +
        'starts. `magicLink` enables passwordless email sign-in (also needs SMTP configured — see ' +
        'get_backend_email_config). `linking.autoLinkVerifiedEmail` controls whether a provider-verified address ' +
        'may join an existing local account; turning it OFF means such a sign-in is refused rather than linked.',
      inputSchema: {
        backendId: z.string().optional(),
        redirectAllowList: z
          .array(z.string())
          .optional()
          .describe('Absolute app origins, e.g. ["https://app.example.com"]. Empty means same-origin paths only.'),
        magicLink: z
          .object({
            enabled: z.boolean().optional(),
            ttlMinutes: z.number().optional().describe('Link lifetime, max 1440'),
            allowSignup: z.boolean().optional().describe('May an unknown address create an account by clicking?')
          })
          .optional(),
        linking: z.object({ autoLinkVerifiedEmail: z.boolean().optional() }).optional(),
        // P143
        emailCode: z
          .object({
            enabled: z.boolean().optional(),
            sendsPerAddress: z.number().int().optional().describe('Codes one address may get in any 15 minutes (default 5)')
          })
          .optional(),
        sessions: z
          .object({
            idleDays: z.number().optional().describe('Ends after this many days unused'),
            maxDays: z.number().nullable().optional().describe('Ends this many days after sign-in, however used; null: no cap'),
            carry: z.enum(['header', 'cookie']).optional().describe('cookie: HttpOnly, needs the app on the same address')
          })
          .optional()
      }
    },
    guarded(async ({ backendId, ...policy }) => {
      const client = await requireBackend(backendId);
      const body = Object.fromEntries(Object.entries(policy).filter(([, v]) => v !== undefined));
      const { json } = await client.request('PUT', '/admin/auth', body);
      return jsonResult(json);
    })
  );
}

/** The fields of `GET /admin/secrets` this file reads. `projectEnvFile` is absent from a backend older than P112-OWN023-KEYNEEDSAGENT. */
interface SecretsListing {
  secrets?: Array<{ name: string }>;
  projectEnvFile?: string[] | null;
}

async function secretsListing(client: BackendClient): Promise<SecretsListing | null> {
  try {
    const { json } = await client.request('GET', '/admin/secrets');
    return json && typeof json === 'object' ? (json as SecretsListing) : null;
  } catch {
    return null;
  }
}

/**
 * P112-OWN023-KEYNEEDSAGENT — does the app's backend read the project's `.env` itself? `false` only when one answers
 * and says it does not (an older backend, or one started without the project); `undefined` when none answers, which
 * reads as yes: the backend that starts for this project (the preview's, `provision_backend`'s) is started beside it.
 */
async function backendReadsProjectEnv(backendId: string | undefined): Promise<boolean | undefined> {
  let client: BackendClient;
  try {
    client = await requireBackendBy(backendId);
  } catch {
    return undefined;
  }
  const listing = await secretsListing(client);
  if (!listing) return undefined;
  return Array.isArray(listing.projectEnvFile);
}

type PieceWorkflow = Pick<WorkflowDefinition, 'id' | 'name' | 'steps'>;
type PieceTrigger = { id: string; name?: string; target?: { kind?: string; name?: string } };

/**
 * P132 BWF-013: the reusable pieces on a backend — every workflow another one runs (a `run-workflow` step names it),
 * and every workflow no trigger starts (Studio's *Reusable pieces* list). Each says who runs it, what it reads from
 * what it is sent, and what starts it. Exported for the spec.
 */
export function pieceSummary(workflows: PieceWorkflow[], triggers: PieceTrigger[]) {
  const run = new Set(workflows.flatMap((w) => piecesRunBy(w)));
  const startedBy = (id: string) => triggers.filter((t) => t.target?.kind === 'workflow' && t.target.name === id).map((t) => t.id);
  return workflows
    .filter((w) => run.has(w.id) || startedBy(w.id).length === 0)
    .map((w) => ({ id: w.id, name: w.name || w.id, runBy: runnersOf(workflows, w.id), reads: bodyNames(w), startedBy: startedBy(w.id) }));
}
