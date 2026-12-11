/**
 * The back office on the page (P140): what `whoami.office` says this person sees, and the nav it makes.
 *
 * The server decides (`admin/office/model.ts`, the dispatcher's page gate); this file only draws what it was told.
 * Hiding an entry here is never the protection: a request for a page the person does not have is refused by the
 * server whatever the page shows.
 *
 *   - `office === null`: an admin. Every page, operator pages included.
 *   - otherwise: only the nav entries that name a page the person has, then one entry per granted collection under
 *     *Back office*. Operator pages (an entry with no `page`) are never shown.
 */
import type { NavEntry, NavGroup } from './nav';

export interface OfficeCollection {
  fields: string[] | null;
  edit: string[];
  create: boolean;
  delete: boolean;
}

export interface OfficeWhoami {
  pages: Array<{ id: string; label: string }>;
  collections: Record<string, OfficeCollection>;
}

/** The view id a granted collection opens on: `#/office/Order`. */
export const OFFICE_VIEW = 'office';

/** May this person open this nav entry? */
export function entryAllowed(entry: Pick<NavEntry, 'page'>, office: OfficeWhoami | null | undefined): boolean {
  if (!office) return true;
  return !!entry.page && office.pages.some((p) => p.id === entry.page);
}

/** The group of granted collections, first in a staff member's nav; empty for an admin (who has Collections). */
export function officeGroup(office: OfficeWhoami | null | undefined): NavGroup | null {
  if (!office) return null;
  const names = Object.keys(office.collections).sort((a, b) => a.localeCompare(b));
  if (!names.length) return null;
  return {
    label: 'Back office',
    entries: names.map((name) => ({ id: OFFICE_VIEW, label: name, feature: 'collections', params: [name] }))
  };
}
