/**
 * The nav, in a person's words (BMG-001 §3.2). Groups are a person's jobs,
 * not the backend's subsystems. Each entry names the `DashboardFeatures` flag
 * that must be on for it to show; a section whose subsystem is absent is not
 * rendered at all.
 *
 * Renames from the phase-23 page, for the glossary (BMG-001 §6):
 *   Executions → Runs · "Access" group split into People (Users, Roles,
 *   Sign-in) and Access (Permissions, API keys) · "Config" → Storage (Files)
 *   and Settings (Email, Backups) · "Ops" → Activity (Audit).
 *   BMG-011: Settings grew Secrets, Search and Server (the three route
 *   families the old page never showed); Audit is called Activity.
 */
import { entryAllowed, officeGroup, type OfficeWhoami } from './office';

export interface NavEntry {
  id: string;
  label: string;
  feature: string;
  /**
   * P140: a back-office page id (`admin/office/pages.ts` on the server). An entry with one shows for an admin and for
   * a person whose `whoami.office.pages` lists it; an entry without one is an operator page, admin only. P139's inbox uses it
   * (`INBOX_PAGE` in `src/proposals/inboxPage.ts`, where its roles are declared beside its routes).
   */
  page?: string;
  /** P140: the route's parameters (`#/office/Order`), for entries made per granted collection. */
  params?: string[];
}

export interface NavGroup {
  label: string;
  entries: NavEntry[];
}

export const NAV: NavGroup[] = [
  {
    label: 'Data',
    entries: [
      { id: 'collections', label: 'Collections', feature: 'collections' },
      { id: 'schema', label: 'Schema', feature: 'schema' }
    ]
  },
  {
    label: 'People',
    entries: [
      { id: 'users', label: 'Users', feature: 'users' },
      { id: 'roles', label: 'Roles', feature: 'roles' },
      { id: 'signin', label: 'Sign-in', feature: 'auth' }
    ]
  },
  {
    label: 'Access',
    entries: [
      { id: 'permissions', label: 'Permissions', feature: 'permissions' },
      { id: 'keys', label: 'API keys', feature: 'apiKeys' }
    ]
  },
  {
    label: 'Automation',
    entries: [
      { id: 'triggers', label: 'Triggers', feature: 'triggers' },
      { id: 'workflows', label: 'Workflows', feature: 'workflows' },
      { id: 'runs', label: 'Runs', feature: 'executions' }
    ]
  },
  {
    label: 'Storage',
    entries: [{ id: 'files', label: 'Files', feature: 'files' }]
  },
  {
    label: 'Settings',
    entries: [
      { id: 'email', label: 'Email', feature: 'email' },
      { id: 'backups', label: 'Backups', feature: 'backups' },
      { id: 'secrets', label: 'Secrets', feature: 'secrets' },
      { id: 'search', label: 'Search', feature: 'search' },
      { id: 'server', label: 'Server', feature: 'ops' }
    ]
  },
  {
    label: 'Activity',
    entries: [
      { id: 'audit', label: 'Activity', feature: 'ops' },
      // P137 STK S1 (R10): the page's heading is "Where people get stuck"; its short name here is Journeys.
      { id: 'journeys', label: 'Journeys', feature: 'journeys' }
    ]
  },
  {
    // P139 PIL-004. Last for now, in the order of VIEWS (which decides the landing page); moving it first, and
    // landing on it when something waits, is ruling PR7 (phase-139 README).
    label: 'Waiting for you',
    entries: [{ id: 'inbox', label: 'Waiting for you', feature: 'workflows', page: 'inbox' }]
  }
];

export function navEntry(id: string): NavEntry | undefined {
  for (const g of NAV) for (const e of g.entries) if (e.id === id) return e;
  return undefined;
}

/**
 * The groups a given backend shows, with the entries its features allow — and, for a member of staff (P140), only
 * their back-office pages, granted collections first. `office` absent or null = an admin: everything.
 */
export function visibleNav(features: Record<string, boolean | undefined>, office?: OfficeWhoami | null): NavGroup[] {
  const groups = NAV.map((g) => ({
    label: g.label,
    entries: g.entries.filter((e) => !!features[e.feature] && entryAllowed(e, office))
  })).filter((g) => g.entries.length > 0);
  const own = officeGroup(office);
  return own ? [own, ...groups] : groups;
}
