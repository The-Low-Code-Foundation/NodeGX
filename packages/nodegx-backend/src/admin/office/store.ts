/**
 * `backoffice.json` in the data dir (P140 SBO-001): read per request, written whole.
 *
 * The `views.json` shape (`server/admin-views.ts`) rather than SecurityState's load-once: a grant changed by an admin
 * applies to the next request a member of staff makes, with no reload step to forget after a restore, and the file is
 * small. Writes go through `writeDataJSON`, so on a Cloudflare Worker they reach the Durable Object's store and survive
 * the isolate (`config/dataDirStore.ts`).
 *
 * A file that is not valid refuses every back-office request that reads it (a 500 naming the file and the errors),
 * rather than granting what part of it says: the same "an invalid policy is not half-applied" rule `security.json`
 * starts under. An admin is unaffected, because an admin's access never reads this file.
 *
 * @module nodegx-backend/admin/office/store
 */

import * as fs from 'fs';
import * as path from 'path';

import { writeDataJSON } from '../../config/dataDirStore';
import { HttpError } from '../../server/http-util';
import { BackofficeConfig, RoleGrant, defaultBackofficeConfig, validateBackofficeConfig, validateRoleGrant } from './model';

export const BACKOFFICE_FILE = 'backoffice.json';

export class BackofficeStore {
  readonly file: string;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, BACKOFFICE_FILE);
  }

  /** The file as it is on disk now, validated. Absent = no grants. */
  read(): BackofficeConfig {
    if (!fs.existsSync(this.file)) return defaultBackofficeConfig();
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(this.file, 'utf-8'));
    } catch (e) {
      throw new HttpError(500, `${BACKOFFICE_FILE} is not valid JSON (${e instanceof Error ? e.message : e}); the back office stays shut until it is fixed.`);
    }
    const errors = validateBackofficeConfig(parsed);
    if (errors.length) {
      throw new HttpError(500, `${BACKOFFICE_FILE} is invalid, so the back office stays shut until it is fixed: ${errors.join('; ')}`);
    }
    return parsed as BackofficeConfig;
  }

  /** Set one role's grant (validated on its own and as part of the whole file). Answers the file as written. */
  setRole(role: string, grant: RoleGrant): BackofficeConfig {
    const errors = validateRoleGrant(grant);
    if (errors.length) throw new HttpError(400, `That back-office access was not saved: ${errors.join('; ')}`);
    const config = this.read();
    const next: BackofficeConfig = { ...config, roles: { ...config.roles, [role]: clean(grant) } };
    const whole = validateBackofficeConfig(next);
    if (whole.length) throw new HttpError(400, `That back-office access was not saved: ${whole.join('; ')}`);
    writeDataJSON(this.file, next);
    return next;
  }

  /** Take a role's grant away. Answers whether there was one. */
  removeRole(role: string): boolean {
    const config = this.read();
    if (!config.roles[role]) return false;
    const roles = { ...config.roles };
    delete roles[role];
    writeDataJSON(this.file, { ...config, roles });
    return true;
  }
}

/** The grant as stored: empty lists and absent flags left out, so the file says only what was granted. */
function clean(grant: RoleGrant): RoleGrant {
  const out: RoleGrant = {};
  if (grant.pages && grant.pages.length) out.pages = [...new Set(grant.pages)];
  if (grant.collections && Object.keys(grant.collections).length) {
    out.collections = {};
    for (const [name, c] of Object.entries(grant.collections)) {
      const entry: NonNullable<RoleGrant['collections']>[string] = {};
      if (c.fields) entry.fields = [...new Set(c.fields)];
      if (c.edit && c.edit.length) entry.edit = [...new Set(c.edit)];
      if (c.create) entry.create = true;
      if (c.delete) entry.delete = true;
      out.collections[name] = entry;
    }
  }
  return out;
}
