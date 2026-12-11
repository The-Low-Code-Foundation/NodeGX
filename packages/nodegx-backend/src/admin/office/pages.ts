/**
 * The back office's pages, and which roles see each one (P140 SBO-002).
 *
 * The dashboard has two kinds of page:
 *
 *   - **Operator pages** (Schema, Permissions, API keys, Server, …): the backend's own controls. Admin only, as before;
 *     their routes say `{ kind: 'admin' }` and nothing here touches them.
 *   - **Back-office pages**: work a member of staff does (check orders, answer requests, approve a proposal). Each is
 *     registered here with an id, and its routes say `{ kind: 'page', page: '<id>' }`. The dispatcher lets through an
 *     admin, or a signed-in person one of whose roles sees the page.
 *
 * A role sees a page when the page names the role in `roles` (its default: the inbox is the `approver`'s page with no
 * setting at all), or when `backoffice.json` grants it (`./model.ts`). A collection granted to a role is a page too,
 * `collection:<Name>`, served by `server/admin-office.ts`; it is not registered here because there is one per granted
 * collection.
 *
 * ## How a sibling page plugs in
 *
 * From the page's own module, so no shared list is edited by two branches:
 *
 *     registerOfficePage({ id: 'inbox', label: 'Inbox', roles: ['approver'] });
 *
 * then gate its routes with `access: { kind: 'page', page: 'inbox' }` and give its nav entry `page: 'inbox'`
 * (`app/nav.ts`). A registered id is also what `PUT /admin/backoffice/roles/:role` accepts in `pages`; an unknown id is
 * refused there, so a typo cannot grant nothing silently.
 *
 * @module nodegx-backend/admin/office/pages
 */

export interface OfficePage {
  /** The id routes and grants name. Lowercase letters, digits and `-`. Never `collection:…` (those are per collection). */
  id: string;
  /** What the nav calls it, in a person's words. */
  label: string;
  /** The roles that see it with no setting. Admin always does; this never needs to say so. */
  roles?: readonly string[];
}

/** The prefix of a collection's page id: `collection:Order`. */
export const COLLECTION_PAGE_PREFIX = 'collection:';

const PAGE_ID = /^[a-z][a-z0-9-]{0,39}$/;

const pages = new Map<string, OfficePage>();

/**
 * Add a page. Idempotent for the same definition (a module loaded twice under jest registers twice); a second,
 * different definition under the same id throws, because two pages answering one id is two owners for one grant.
 */
export function registerOfficePage(page: OfficePage): OfficePage {
  if (!PAGE_ID.test(page.id)) {
    throw new Error(`Back-office page id "${page.id}" must be lowercase letters, digits and "-", starting with a letter.`);
  }
  const roles = page.roles ? [...page.roles] : [];
  const entry: OfficePage = { id: page.id, label: page.label, roles };
  const known = pages.get(page.id);
  if (known) {
    const same = known.label === entry.label && JSON.stringify(known.roles) === JSON.stringify(entry.roles);
    if (!same) throw new Error(`Back-office page "${page.id}" is already registered with a different label or roles.`);
    return known;
  }
  pages.set(page.id, entry);
  return entry;
}

/** The registered page with this id, or undefined. */
export function officePage(id: string): OfficePage | undefined {
  return pages.get(id);
}

/** Every registered page, in registration order. */
export function officePages(): OfficePage[] {
  return [...pages.values()];
}

/** Is this a collection's page id (`collection:Order`)? Answers the collection name, or null. */
export function collectionOfPage(id: string): string | null {
  return id.startsWith(COLLECTION_PAGE_PREFIX) ? id.slice(COLLECTION_PAGE_PREFIX.length) || null : null;
}

/** Test seam: forget a page (a spec that registers one cleans up after itself). */
export function unregisterOfficePageForTests(id: string): void {
  pages.delete(id);
}
