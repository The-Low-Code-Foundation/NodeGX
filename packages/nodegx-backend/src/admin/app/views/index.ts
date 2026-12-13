/**
 * The view registry: one entry per page, in nav order. The nav (nav.ts) says
 * where each lives and which `DashboardFeatures` flag must be on; this says
 * what renders. A page component receives the route's parameters
 * (`#/collections/Pet/<id>` → `['Pet', '<id>']`).
 */
import type { FunctionComponent } from 'preact';

import { CollectionsView } from './collections';
import { SchemaView } from './schema';
import { UsersView } from './users';
import { RolesView } from './roles';
import { SignInView } from './signin';
import { PermissionsView } from './permissions';
import { KeysView } from './keys';
import { TriggersView } from './triggers';
import { WorkflowsView } from './workflows';
import { RunsView } from './runs';
import { FilesView } from './files';
import { EmailView } from './email';
import { BackupsView } from './backups';
import { SecretsView } from './secrets';
import { SearchView } from './search';
import { ServerView } from './server';
import { AuditView } from './audit';
import { OfficeView } from './office';
import { InboxView } from './inbox';
import { JourneysView } from './journeys';

export interface ViewProps {
  params: string[];
  /** The hash's query (`#/runs?trigger=<id>`), BMG-009. Absent in specs that mount a view bare. */
  query?: Record<string, string>;
}

export interface ViewDef {
  id: string;
  feature: string;
  component: FunctionComponent<ViewProps>;
}

export const VIEWS: ViewDef[] = [
  { id: 'collections', feature: 'collections', component: CollectionsView },
  { id: 'schema', feature: 'schema', component: SchemaView },
  { id: 'users', feature: 'users', component: UsersView },
  { id: 'roles', feature: 'roles', component: RolesView },
  { id: 'signin', feature: 'auth', component: SignInView },
  { id: 'permissions', feature: 'permissions', component: PermissionsView },
  { id: 'keys', feature: 'apiKeys', component: KeysView },
  { id: 'triggers', feature: 'triggers', component: TriggersView },
  { id: 'workflows', feature: 'workflows', component: WorkflowsView },
  { id: 'runs', feature: 'executions', component: RunsView },
  { id: 'files', feature: 'files', component: FilesView },
  { id: 'email', feature: 'email', component: EmailView },
  { id: 'backups', feature: 'backups', component: BackupsView },
  { id: 'secrets', feature: 'secrets', component: SecretsView },
  { id: 'search', feature: 'search', component: SearchView },
  { id: 'server', feature: 'ops', component: ServerView },
  { id: 'audit', feature: 'ops', component: AuditView },
  // P137 STK S1: where people get stuck (R10: "Journeys" in the nav).
  { id: 'journeys', feature: 'journeys', component: JourneysView },
  // P139 PIL-004: things waiting for a person, where workflows run. After the operator pages on purpose: the dashboard lands on the
  // first view it can show, and moving the landing page is ruling PR7's, not this entry's (the nav lists it first).
  { id: 'inbox', feature: 'workflows', component: InboxView },
  // P140: a granted collection, for staff (`#/office/Order`). Not in NAV: the nav makes one entry per collection.
  { id: 'office', feature: 'collections', component: OfficeView }
];

export function findView(id: string): ViewDef | undefined {
  return VIEWS.find((v) => v.id === id);
}
