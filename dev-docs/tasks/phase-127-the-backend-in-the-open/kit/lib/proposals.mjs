// P139 PIL-005 — what is waiting for a person: the proposals a workflow's Propose step wrote, and the decision that
// finishes each one's run. The same routes the dashboard's *Waiting for you* uses (`/proposals`), so an editor made for
// one app can show its inbox, or just the part of it one person decides, with the backend deciding who may.
//
//   const inbox = makeProposals({ be });                       // as the operator (the admin credential)
//   const mine = makeProposals({ be: backend(url, null), session });  // as a person in the step's `deciders`
//   await inbox.waiting();  await inbox.approve(id);  await inbox.edit(id, { date: '…' });  await inbox.reject(id, 'why');
//
// A refusal (not a decider, already decided, a value the step does not let a person change) is the backend's
// sentence, thrown as a BackendError with its status (403, 409, 400).

const enc = encodeURIComponent;

/** `be`: `backend(url, token)`. `session`: a person's session token, to act as that person (then `be` needs no token). */
export function makeProposals({ be, session } = {}) {
  if (!be) throw new Error('makeProposals needs { be }: backend(url, token)');
  const h = session ? { 'x-parse-session-token': session } : undefined;
  const list = async (status = 'waiting', limit) => {
    const q = new URLSearchParams({ status });
    if (limit) q.set('limit', String(limit));
    return (await be.get(`/proposals?${q}`, h)).proposals;
  };
  const decide = (id, body) => be.post(`/proposals/${enc(id)}/decide`, body, h);
  return {
    /** Every proposal this caller may see, newest first: `waiting` (default), `approved`, `rejected` or `all`. */
    list,
    /** What waits for this caller. */
    waiting: () => list('waiting'),
    /** One proposal: title, reason, values, deciders, editable, and once decided who decided and when. */
    get: async (id) => (await be.get(`/proposals/${enc(id)}`, h)).proposal,
    /** Approve as proposed. Resolves `{ proposal, run }`, `run` being the run the decision finished. */
    approve: (id, note) => decide(id, { decision: 'approve', ...(note ? { note } : {}) }),
    /** Approve with changed values (only the names the step lists as editable). */
    edit: (id, values, note) => decide(id, { decision: 'edit', values, ...(note ? { note } : {}) }),
    /** Reject: the workflow takes its "if rejected" route, and nothing on "if approved" runs. */
    reject: (id, note) => decide(id, { decision: 'reject', ...(note ? { note } : {}) }),
    /** The raw decision, for an editor with its own form: `{ decision: 'approve'|'edit'|'reject', values?, note?, wait? }`. */
    decide
  };
}
