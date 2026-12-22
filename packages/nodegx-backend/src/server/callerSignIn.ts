/**
 * P144 CHA-004 — the sign-in a workflow run acts with, for as long as the run needs one.
 *
 * A run that a person started for an assistant or a key, or that carries on after a decision, a long wait or a
 * restart, has no session of its own: none is ever stored with it. It is given a short one here, made when a step
 * first needs it and made again before the minute ends, so a slow run does not lose its sign-in half way.
 *
 * Carrying on is a new act, so the person is looked up again first (`callerAgain`): their account must still be open,
 * their roles are the ones they have now, and they must still be allowed to call the workflow. If not, the run does
 * not carry on and the sentence thrown says why; it is written on the request, for the asker and for the deciders.
 *
 * @module nodegx-backend/server/callerSignIn
 */

import type { IStorageFacade } from '@noodl/backend-contract';

import { checkFunctionCall } from '../security/model';
import type { SecurityState } from '../security/state';
import { adminAccessOf, isAccountDisabled } from '../users/accountColumns';
import type { RunCaller, RunCallers } from '../workflow/types';
import { ACTING_SESSION_MS, mintActingSession, type ActingSession } from './actingSession';

/** A sign-in this old is replaced before it is handed to another step: what is left must outlast one step's calls. */
const REPLACE_AFTER_MS = ACTING_SESSION_MS / 4;

export interface RunSignIn {
  /** A session with most of its minute left. */
  signIn(): Promise<string>;
  /** End every session it made. */
  end(): Promise<void>;
}

export function runSignIn(facade: IStorageFacade, userId: string, options: { asPerson: boolean }, now: () => number = Date.now): RunSignIn {
  const made: ActingSession[] = [];
  let current: { at: number; session: Promise<ActingSession> } | undefined;
  return {
    async signIn() {
      if (!current || now() - current.at > REPLACE_AFTER_MS) {
        const session = mintActingSession(facade, userId, options).then((s) => {
          made.push(s);
          return s;
        });
        current = { at: now(), session };
        // One that could not be made is not kept: the next step tries again.
        session.catch(() => (current = undefined));
      }
      return (await current.session).token;
    },
    async end() {
      await current?.session.catch(() => undefined);
      await Promise.all(made.splice(0).map((s) => s.release()));
    }
  };
}

/** Looks a run's caller up again before it carries on. See the module doc. */
export function runCallers(deps: { facade: IStorageFacade; security: SecurityState }): RunCallers {
  const { facade, security } = deps;
  return {
    async again(kept, workflowId) {
      // Nobody in particular (a key bound to no one, a visitor, the admin credential): no account to look up, and no
      // sign-in to give. It carries on as it was, and the tables' rules treat it as they did.
      if (!kept.userId) return { caller: { ...kept }, end: async () => undefined };
      const who = kept.name ? `"${kept.name}"` : 'The person who asked';

      let user: Record<string, unknown> | null = null;
      try {
        user = (await facade.rawFetch('_User', kept.userId)) as Record<string, unknown> | null;
      } catch {
        // Not there: said below.
      }
      if (!user) throw new Error(`${who} asked for this, and that account no longer exists, so it was not carried out.`);
      if (isAccountDisabled(user)) throw new Error(`${who} asked for this, and that account has since been closed, so it was not carried out.`);

      const roles = await security.rolesForUser(kept.userId);
      const isSystem = security.config.functions[workflowId]?.runAs === 'system';
      const isAdmin = adminAccessOf(user) === 'full';
      // It acts as the app because the workflow's rule says so, or because an admin called it. One must still be true.
      if (kept.asApp && !isSystem && !isAdmin) {
        throw new Error(`${who} asked for this with the right to act as the app, and neither they nor the workflow has it any more, so it was not carried out.`);
      }
      const calledAsAdmin = kept.asApp && !isSystem;
      if (!calledAsAdmin && !checkFunctionCall(security.config, { kind: 'user', userId: kept.userId, roles }, workflowId, false).allowed && !(isAdmin && !kept.via)) {
        throw new Error(`${who} asked for this and is no longer allowed to call "${workflowId}", so it was not carried out.`);
      }

      const { signIn, end } = runSignIn(facade, kept.userId, { asPerson: true });
      const { email: _then, ...rest } = kept;
      const caller: RunCaller = { ...rest, roles, ...(typeof user.email === 'string' ? { email: user.email } : {}), ...(kept.asApp ? {} : { signIn }) };
      return { caller, end };
    }
  };
}
