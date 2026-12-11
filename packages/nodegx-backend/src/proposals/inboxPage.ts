/**
 * P139 PIL-004: the inbox as a back-office page, and the roles that see it with no configuration.
 *
 * Declared here, beside the routes, so the page's audience is one fact. On a branch with s3-staff-backoffice's
 * role-scoped back office it is registered with one line, `registerOfficePage(INBOX_PAGE)`, which admits a member of
 * `approver` to the dashboard with this page and no other. Until then the dashboard admits admins only, and an
 * approver decides through `/proposals` with their own session (the kit's `makeProposals`), which the routes already
 * allow: a decision is gated by the proposal's `deciders`, not by the page.
 */
import { APPROVER_ROLE } from './ProposalStore';

export const INBOX_PAGE = { id: 'inbox', label: 'Waiting for you', roles: [APPROVER_ROLE] } as const;
