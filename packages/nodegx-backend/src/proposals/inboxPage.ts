/**
 * P139 PIL-004: the inbox as a back-office page, and the roles that see it with no configuration.
 *
 * Declared here, beside the routes, so the page's audience is one fact. `server/proposals.ts` registers it with P140's
 * role-scoped back office (`registerOfficePage(INBOX_PAGE)`, merged 2026-12-11), which admits a member of `approver`
 * to the dashboard with this page and no other. P144 CHA-005 (ruling 13): so does a member of any role that a request
 * waiting now names, for as long as one does (`AdminOfficeRoutes.accessNow`). A decision itself is gated by the proposal's `deciders`, not by the
 * page, so an approver can also decide through `/proposals` with their own session (the kit's `makeProposals`).
 */
import { APPROVER_ROLE } from './ProposalStore';

export const INBOX_PAGE = { id: 'inbox', label: 'Waiting for you', roles: [APPROVER_ROLE] } as const;
