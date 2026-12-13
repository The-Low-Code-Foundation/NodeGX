/**
 * What an API key may do, as checkboxes ⇄ as the server's scope strings
 * (BMG-007 §3.2).
 *
 * The server's vocabulary is a handful of shapes and nothing else (`validateScopes`,
 * `security/model.ts`): `classes:read` · `classes:write` · `classes:delete` · `classes:*` ·
 * `classes:<Collection>:read|write|delete|*` · `functions:*` · `functions:<name>`. Writing (create, change) and
 * deleting are separate boxes (ruling n-writekey, 2026-12-13). This module is the ONLY place in the app
 * that spells them; the page shows a person two groups of boxes and never a
 * scope string (AC7). Pure — the spec runs every combination through the real
 * `validateScopes`.
 */

export interface ScopeChoice {
  /** Data → Read records. */
  read: boolean;
  /** Data → Write records (create and change; never delete). */
  write: boolean;
  /** Data → Delete records. Present only when ticked, so older fixtures still compare equal. */
  delete?: boolean;
  /** Functions → Call any function. Greys the named list. */
  anyFunction: boolean;
  /** Functions → the named ones, when `anyFunction` is off. */
  functions: string[];
  /**
   * Scopes for one collection (`classes:Score:write`, audit 2026-12 item 10), kept as the server spells them. The page
   * shows each as a box a person can untick, and saving keeps the rest; a new one is made through the API or the MCP.
   */
  tables?: string[];
}

/** `classes:<Collection>:read|write|delete|*`, as `validateScopes` accepts it (`security/model.ts` COLLECTION_SCOPE). */
const TABLE_SCOPE = /^classes:([A-Za-z][A-Za-z0-9_]*):(read|write|delete|\*)$/;

/** "classes:Score:write" → "write Score"; "classes:Score:*" → "read, write and delete Score". */
export function tableScopeWords(scope: string): string {
  const m = TABLE_SCOPE.exec(scope);
  if (!m) return scope;
  return (m[2] === '*' ? 'read, write and delete ' : m[2] + ' ') + m[1];
}

export const NOTHING: ScopeChoice = { read: false, write: false, anyFunction: false, functions: [] };

/** The boxes → the scope array the server accepts. Empty when nothing is ticked. */
export function toScopes(choice: ScopeChoice): string[] {
  const out: string[] = [];
  if (choice.read && choice.write && choice.delete) out.push('classes:*');
  else {
    if (choice.read) out.push('classes:read');
    if (choice.write) out.push('classes:write');
    if (choice.delete) out.push('classes:delete');
  }
  if (choice.anyFunction) out.push('functions:*');
  else choice.functions.forEach((name) => out.push('functions:' + name));
  (choice.tables || []).forEach((scope) => {
    if (out.indexOf(scope) === -1) out.push(scope);
  });
  return out;
}

/** A stored scope array → the boxes. Unknown strings are dropped, not shown as text. */
export function fromScopes(scopes: string[] | undefined | null): ScopeChoice {
  const choice: ScopeChoice = { read: false, write: false, anyFunction: false, functions: [] };
  const tables: string[] = [];
  (scopes || []).forEach((scope) => {
    if (TABLE_SCOPE.test(scope)) {
      if (tables.indexOf(scope) === -1) tables.push(scope);
    } else if (scope === 'classes:*') choice.read = choice.write = choice.delete = true;
    else if (scope === 'classes:read') choice.read = true;
    else if (scope === 'classes:write') choice.write = true;
    else if (scope === 'classes:delete') choice.delete = true;
    else if (scope === 'functions:*') choice.anyFunction = true;
    else if (scope.indexOf('functions:') === 0 && scope.length > 'functions:'.length) {
      const name = scope.slice('functions:'.length);
      if (choice.functions.indexOf(name) === -1) choice.functions.push(name);
    }
  });
  if (tables.length) choice.tables = tables;
  return choice;
}

/** Nothing ticked: the server refuses an empty list, so the page does first. */
export function isEmptyChoice(choice: ScopeChoice): boolean {
  return !choice.read && !choice.write && !choice.delete && !choice.anyFunction && choice.functions.length === 0 && !(choice.tables || []).length;
}

/** The chips a list row wears: "read data", "write data", "any function", "3 functions". */
export function describeScopes(scopes: string[] | undefined | null): string[] {
  const c = fromScopes(scopes);
  const out: string[] = [];
  if (c.read) out.push('read data');
  if (c.write) out.push('write data');
  if (c.delete) out.push('delete data');
  if (c.anyFunction) out.push('any function');
  else if (c.functions.length === 1) out.push('1 function');
  else if (c.functions.length > 1) out.push(c.functions.length + ' functions');
  (c.tables || []).forEach((scope) => out.push(tableScopeWords(scope)));
  return out;
}
