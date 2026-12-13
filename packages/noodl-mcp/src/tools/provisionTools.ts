/**
 * AAQ-011/F13 — the provisioning tools: `provision_backend`, `stop_backend`,
 * `list_backend_processes`.
 *
 * The capability F13 decided on: an external agent can now build a full-stack
 * app end to end, because the third of Layer 1's project-level effects finally
 * ports with the other two. The mechanics — ports, secrets, lifecycle, reaping
 * — are in `../backend/provision` and `../backend/reaper`; this file is only
 * the surface and the sentences an agent reads.
 *
 * ## Why this is a tool and not a plan operation
 *
 * `create_plan` accepts `kind: 'provision'` (one vocabulary across both
 * clients) and still refuses it — but the refusal now points here instead of
 * saying the server cannot do it. That is deliberate, not a shortcut:
 * `apply_plan`'s whole contract is "nothing touches disk until one call, and
 * discarding leaves the project byte-identical". A spawned process and a created
 * database are neither. The editor's own provisioner reaches the same
 * conclusion from the other side — `provisionBackend.ts` puts **only the
 * binding** in the undo group, precisely because deleting a database on Cmd+Z
 * destroys durable output nobody asked to destroy. Putting the spawn inside
 * `apply_plan` would put the one un-rollbackable machine effect inside the one
 * call that promises to be all-or-nothing.
 *
 * So the sequence an agent follows is: `provision_backend`, then `create_plan`
 * for the components that use it. Two calls, and the irreversible one is on its
 * own, which is also how a human would want to be asked.
 *
 * @module noodl-mcp/tools/provisionTools
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { boundBackendId, requireBackend } from '../backend/client';
import { ensureProjectId } from '../backend/projectIdentity';
import {
  censusBackends,
  findReusableBackend,
  listBackendConfigs,
  provisionBackend,
  stopBackend,
  type ProvisionCollection
} from '../backend/provision';
import { reapOrphanedBackends } from '../backend/reaper';
import { deployProjectCloudFunctions, replacedNote } from '../cloud/deploy';
import { listRuntimeRecords, ownerIsLive } from '../backend/runtimeRecord';
import type { ProjectBinding } from '../project/ProjectBinding';
import type { ProjectStore } from '../project/ProjectStore';
import { guarded, jsonResult } from './util';
import { ENFORCED_RULES_NOTE, OPEN_RULES_NOTE } from '../backend/enforcedRulesNote';
import { functionCallName } from '../backend/functionTarget';

const collectionSchema = z.object({
  name: z.string().describe('Collection name, e.g. "Puppy"'),
  columns: z
    .array(
      z.object({
        name: z.string(),
        type: z
          .string()
          .describe('A nodegx-backend column type: String, Number, Boolean, Date, Pointer, Object, Array, File')
      })
    )
    .describe(
      'The columns this collection should have. Pre-seeding, not a prerequisite — the backend creates a ' +
        'collection on first write anyway. What declaring them buys is typed prop-* ports on the Record ' +
        'nodes, which is the difference between a Create Record node you can wire and an empty one.'
    ),
  unique: z
    .array(z.union([z.string(), z.array(z.string())]))
    .optional()
    .describe(
      'What may never repeat: a column ("email"), or columns that together never repeat (["court","date","hour"]: ' +
        'one booking per court per hour). A unique index, so two presses at once cannot both win; a check before the write cannot.'
    )
});

/** The tables `metadata.dbCollections` declares, as the backend's createTable takes them (`_User` and the like are the backend's own). */
function declaredCollections(projectFile: unknown): ProvisionCollection[] {
  const tables = (projectFile as { metadata?: { dbCollections?: unknown } } | undefined)?.metadata?.dbCollections;
  if (!Array.isArray(tables)) return [];
  return tables
    .filter((t): t is { name: string; columns?: unknown } => !!t && typeof t.name === 'string' && !t.name.startsWith('_'))
    .map((t) => ({
      name: t.name,
      columns: (Array.isArray(t.columns) ? t.columns : [])
        .filter((c): c is { name: string; type: string } => !!c && typeof c.name === 'string' && typeof c.type === 'string')
        .filter((c) => !['objectId', 'createdAt', 'updatedAt', 'ACL'].includes(c.name))
        .map((c) => ({ name: c.name, type: c.type })),
      ...rulesOf((t as { checks?: unknown }).checks),
      ...uniquesOf((t as { indexes?: unknown }).indexes)
    }));
}

/**
 * OVN1212-UNIQUEONLYVIAAPPLY — a declared table's unique indexes, as `provisionBackend` takes them (`unique`). The file
 * holds them as the backend reports them (`{ fields, unique, declared }`, written back by keepTablesInProject) and as
 * `create_project` writes them (`{ fields, unique }`); an undeclared one is drift the backend found, not a declaration.
 */
function uniquesOf(indexes: unknown): { unique?: string[][] } {
  if (!Array.isArray(indexes)) return {};
  const unique = indexes
    .filter((i) => i && typeof i === 'object' && (i as { unique?: unknown }).unique === true && (i as { declared?: unknown }).declared !== false)
    .map((i) => (i as { fields?: unknown }).fields)
    .filter((f): f is string[] => Array.isArray(f) && f.length > 0 && f.every((x) => typeof x === 'string'));
  return unique.length ? { unique } : {};
}

/**
 * P123-STU-CHOICENOTENFORCED — a declared table's rules for its values, as `setChecks` takes them. The file holds them in
 * two shapes: Studio writes the rule itself (`{ field, oneOf }`); the editor's schema cache and this tool's write-back
 * keep the backend's entry (`{ name, rule, declared }`), whose undeclared ones are drift the backend found, not rules.
 */
function rulesOf(checks: unknown): { checks?: NonNullable<ProvisionCollection['checks']> } {
  if (!Array.isArray(checks)) return {};
  const rules = checks
    .map((c) => (c && typeof c === 'object' && 'rule' in c ? ((c as { declared?: boolean }).declared === false ? null : (c as { rule: unknown }).rule) : c))
    .filter((r): r is { field: string } => !!r && typeof r === 'object' && typeof (r as { field?: unknown }).field === 'string');
  return rules.length ? { checks: rules } : {};
}

/**
 * P127-BKO006-TABLESNOTINFILES: the backend's tables, kept in `metadata.dbCollections` — the value the editor's
 * SchemaHandler caches there on open (`decideSchemaCache`: the backend's `tables` array whole), and the one place a
 * project's schema lives in its files. Before this only an editor or Studio wrote it, so an agent-built app's tables
 * and their columns were on the backend alone. A failed read leaves the file as it was and says so.
 */
async function keepTablesInProject(store: ProjectStore, backendId: string): Promise<{ file: string; written: boolean; tables?: string[]; reason?: string }> {
  const file = 'nodegx.project.json → metadata.dbCollections';
  try {
    const client = await requireBackend(backendId);
    const { json } = await client.request('GET', '/admin/schema');
    const tables = (json as { tables?: unknown })?.tables;
    if (!Array.isArray(tables)) return { file, written: false, reason: 'the backend answered no tables' };
    store.writeMetadata('dbCollections', tables, 'tables');
    return { file, written: true, tables: tables.map((t: { name?: string }) => String(t?.name)) };
  } catch (error) {
    return { file, written: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

export function registerProvisionTools(server: McpServer, binding: ProjectBinding): void {
  server.registerTool(
    'provision_backend',
    {
      title: 'Provision a backend',
      description:
        'Create, start and bind a local nodegx-backend for this project — the one call that lets an app with ' +
        'Record/User/Cloud Function nodes actually run. Creates the backend under ~/.noodl/backends, starts it ' +
        'as a supervised child process, pre-seeds the collections you name, and writes the endpoint into the ' +
        "project's cloudservices metadata. Reuses this project's existing backend of the same name rather than " +
        'making a second, and ADOPTS it if it is already running. ' +
        '⚠️ This is the one tool with an effect that is not undoable: it starts a process and creates a ' +
        'database. Refuses (changing nothing) if the project already points at a different endpoint. ' +
        'The backend stops when this server does, and is reaped on the next start if this server is killed. ' +
        'Before this, when the app is somebody\'s world (members, accounts, bookings), call validate_world: it hands ' +
        'you the brief and the questions to ask before any collection exists.',
      inputSchema: {
        name: z
          .string()
          .describe('Display name for the backend, e.g. "App backend". Reuse matches on this name plus ownership.'),
        collections: z.array(collectionSchema).optional().describe('Collections to pre-seed. Advisory — see below.'),
        force: z
          .boolean()
          .optional()
          .describe('Repoint a project that is already bound to a different endpoint. Off by default, on purpose.')
      }
    },
    guarded(async (args: { name: string; collections?: { name: string; columns: { name: string; type: string }[]; unique?: (string | string[])[] }[]; force?: boolean }) => {
      const store = binding.require();
      // Refuse BEFORE spawning anything: a provision that creates a process and
      // then fails to bind it has left durable machine state for nothing.
      const current = store.readCloudServices();
      // P112-S14-DAYTWO: the endpoint this project points at may be its OWN backend, stopped because the server
      // that started it stopped (every new session). That is the reuse this tool's description promises, not a
      // repoint: the same backend id comes back on its own data. Refusing it left an npm install with no way to
      // start the backend again short of `force`, and the next refusal sent the agent to an editor panel.
      const ownBackend =
        current.instanceId &&
        findReusableBackend(listBackendConfigs(), args.name, store.readProjectFile()?.id)?.id === current.instanceId;
      if (!args.force && current.endpoint && !ownBackend) {
        return jsonResult({
          provisioned: false,
          reason:
            `This project already points at ${current.endpoint}. Nothing was created or started. Use that ` +
            'backend (list_backends shows it), disconnect it in the editor first, or pass force to repoint.',
          currentEndpoint: current.endpoint
        });
      }

      // ⭐ DSG-007 / F2 — establish the project's identity BEFORE provisioning.
      //
      // `findReusableBackend` matches on name plus ownership, and ownership is
      // this id appearing in the backend's `projectIds`. Read straight off the
      // file, it was `undefined` for every project the editor had ever saved —
      // so the match short-circuited, a second backend was created, and it was
      // stamped `projectIds: []`, unreusable by anyone forever. The backfill is
      // idempotent and adds nothing but `id`, so a project that already has one
      // is not written at all.
      const identity = ensureProjectId(store.projectDir);
      const projectFile = store.readProjectFile();
      // P127-BKO006-TABLESNOTINFILES: the project's own tables seed the backend too (the files are the truth, R1),
      // the agent's named ones winning where both name a table
      const named = args.collections ?? [];
      // a table the agent names keeps the rules the project declares for it (the tool takes no rules of its own)
      const declared = declaredCollections(projectFile);
      const collections = [
        ...named.map((n) => ({ ...declared.find((c) => c.name === n.name), ...n })),
        ...declared.filter((c) => !named.some((n) => n.name === c.name))
      ];
      const result = await provisionBackend({
        name: args.name,
        collections,
        projectId: identity.id ?? projectFile?.id,
        projectDir: store.projectDir,
        identity: { reason: identity.reason, minted: identity.outcome === 'minted' }
      });

      store.writeCloudServices(
        {
          instanceId: result.backendId,
          endpoint: result.endpoint,
          appId: result.backendId,
          type: 'nodegx'
        },
        true // the refusal above is the gate; by here the decision is made
      );
      const tables = await keepTablesInProject(store, result.backendId);

      return jsonResult({
        provisioned: true,
        backendId: result.backendId,
        name: result.name,
        endpoint: result.endpoint,
        port: result.port,
        pid: result.pid,
        reused: result.reused,
        adopted: result.adopted,
        collections: result.collections,
        warnings: result.warnings,
        // P112 OWN-026 FIX-01: whether the users this app signs in are kept apart, and what that means for its queries.
        rules: {
          enforced: result.enforced,
          note: result.enforced === false ? OPEN_RULES_NOTE : ENFORCED_RULES_NOTE
        },
        // DSG-007 — the identity this backend is owned by, and whether this call
        // had to mint it. A caller that sees `minted` is looking at a project
        // that could never have reused a backend before now.
        projectId: result.projectId ?? identity.id,
        projectIdentity: result.copyOf ? 'reminted-for-copy' : identity.outcome,
        // P123-STU-COPYADOPTS — this folder is a copy of another that owns the backend of this name: it got its own
        // id and its own backend, and the sentence says so.
        ...(result.copyOf ? { copyOf: result.copyOf } : {}),
        reuseVerdict: result.reuseVerdict,
        ...(result.reuseNote ? { reuseNote: result.reuseNote } : {}),
        boundTo: 'nodegx.project.json → metadata.cloudservices',
        project: tables,
        note:
          'The project is bound. Record/User nodes will now resolve prop-* ports from this backend, and the ' +
          'backend tools (permissions, roles, keys, workflows) target it without a backendId. It stops when ' +
          'this MCP server stops; if this server is killed, the next one reaps it.'
      });
    })
  );

  server.registerTool(
    'deploy_cloud_functions',
    {
      title: 'Deploy this project\'s cloud functions',
      description:
        "Push this project's cloud functions to a running backend — the one thing an app with a backend " +
        'needed a person for. Builds the bundle exactly as the editor\'s own Deploy button does (same code, ' +
        'not a second implementation), pushes it, and answers with EVERY cloud function named and its ' +
        'outcome: `deployed`, `unchanged` (the backend already served this exact bundle), or `failed` with ' +
        'the reason. ' +
        '⚠️ A function that DEPLOYED and a function that ANSWERS are two different claims — call it over ' +
        "HTTP to check the second. Deploying twice is safe: the second run reports `changed: false` rather " +
        'than a fresh success.',
      inputSchema: {
        backendId: z
          .string()
          .optional()
          .describe('Which backend (omit if exactly one is running). From provision_backend or list_backends.'),
        force: z
          .boolean()
          .optional()
          .describe('Push even when the backend already serves this exact bundle. Off by default.')
      }
    },
    guarded(async (args: { backendId?: string; force?: boolean }) => {
      const store = binding.require();
      // P123-GH-MCPBACKENDID: no backendId means this project's own backend first.
      const client = await requireBackend(args.backendId, boundBackendId(binding));
      const result = await deployProjectCloudFunctions(store.projectDir, client, { force: args.force });

      // W3SC-FUNCTIONCALLNAME: `name` is the component's path ("/#__cloud__/Cloud Functions/Start Run"), and the
      // backend answers to it without the cloud prefix. The asteroids stranger found the second by probing.
      const callable = result.functions
        .filter((f) => f.status !== 'failed')
        .map((f) => ({ function: f.name, callAs: functionCallName(f.name) }));
      return jsonResult({
        ...result,
        ...(callable.length
          ? {
              callable,
              calling:
                'From code a function is called by `callAs`: `client.functions.call(callAs, params)` in @nodegx/client, ' +
                '`POST /functions/<callAs>` over HTTP. A function nobody has set a rule for answers signed-in callers ' +
                '(anyone, when its Request node allows calls without sign-in) and "Permission denied" to the rest; ' +
                'set_function_permissions changes who may call it.'
            }
          : {}),
        backendId: client.descriptor.id,
        backendName: client.descriptor.name,
        endpoint: `http://127.0.0.1:${client.descriptor.port}`,
        // 🔴 Deploying is not answering. The task this closes says so explicitly,
        // and an agent that stops at `ok: true` has verified the weaker claim.
        next:
          replacedNote(result) +
          (result.ok
            ? 'Call one of these functions over HTTP to confirm it answers — deploying and answering are two claims.'
            : 'Read `functions` for the ones that failed and why; the named function is the thing to fix.')
      });
    })
  );

  server.registerTool(
    'stop_backend',
    {
      title: 'Stop a backend',
      description:
        'Stop a running backend this server started (or one whose runtime record proves it is ours). SIGTERM ' +
        'with a drain, then SIGKILL. Refuses to signal a pid it cannot verify still belongs to that backend — ' +
        'a recorded pid can be reused by the OS, and killing on a bare pid is how you kill the wrong process.',
      inputSchema: { backendId: z.string().describe('The backend id from provision_backend or list_backends') }
    },
    guarded(async ({ backendId }: { backendId: string }) => {
      const result = await stopBackend(backendId);
      return jsonResult({ backendId, ...result });
    })
  );

  server.registerTool(
    'list_backend_processes',
    {
      title: 'List backend processes',
      description:
        'What is actually running, from the durable spawn records: which backend, which pid and port, which ' +
        'spawner owns it (this server or the editor), and whether that owner is still alive. Pass ' +
        '`reap: true` to also stop the ones no live owner claims — the same sweep that runs at startup. ' +
        'Also returns a census of every backend DIRECTORY and which project owns it, flagging the ones no ' +
        'project claims — those can never be reused by any provision. It reports them; it deletes nothing, ' +
        'because a backend directory is a database.',
      inputSchema: {
        reap: z.boolean().optional().describe('Also kill backends whose owner is gone. Off by default.')
      }
    },
    guarded(async ({ reap }: { reap?: boolean }) => {
      const swept = reap ? await reapOrphanedBackends() : [];
      const records = listRuntimeRecords();
      // DSG-007 §4.4. Directories, not processes — an unowned backend is
      // usually not running, which is exactly why nobody notices it.
      const census = censusBackends(listBackendConfigs());
      const unowned = census.filter((c) => c.verdict === 'unowned');
      return jsonResult({
        running: records.map((r) => ({
          backendId: r.backendId,
          name: r.backendName,
          pid: r.pid,
          port: r.port,
          endpoint: r.endpoint,
          owner: r.owner?.kind,
          ownerPid: r.owner?.pid,
          ownerAlive: ownerIsLive(r),
          ownedByThisServer: r.owner?.pid === process.pid,
          startedAt: r.startedAt
        })),
        directories: census,
        ...(unowned.length > 0
          ? {
              unownedNote:
                `${unowned.length} backend director(ies) are claimed by no project (${unowned
                  .map((c) => `${c.name} @ ${c.port}`)
                  .join(', ')}). No provision can ever reuse them. Adopt one by adding a project id to its ` +
                'config.json → projectIds, or delete the directory if its data is not wanted.'
            }
          : {}),
        ...(reap ? { swept } : {})
      });
    })
  );
}
