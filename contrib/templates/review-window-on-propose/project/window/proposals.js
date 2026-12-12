// The backend's proposals routes, behind one small function.
//
// @nodegx/client has no call for proposals yet, so this goes through its `request` (one request on the wire, as the
// signed-in person). When the client gains its own proposals calls, replace this file's body with them: the window
// uses only `waiting`, `decided`, `get` and `decide`.
//
//   GET  /proposals?status=waiting|approved|rejected|all   what the caller may decide
//   GET  /proposals/:id
//   POST /proposals/:id/decide   { decision: "approve" | "edit" | "reject", values?, note? }

export function proposalsOf(ngx) {
  const list = async (status) => (await ngx.request('GET', `/proposals?status=${encodeURIComponent(status)}&limit=100`)).proposals;
  return {
    waiting: () => list('waiting'),
    decided: async () => (await list('all')).filter((p) => p.status !== 'waiting'),
    get: async (id) => (await ngx.request('GET', `/proposals/${encodeURIComponent(id)}`)).proposal,
    /**
     * Decide one. `changes` holds only the values the person changed: with any, the decision is "edit" (approve with
     * those values); with none, "approve". Answers `{ proposal, run }`: `run` is the rest of the workflow, finished.
     */
    decide(id, { approve, changes = {}, note }) {
      const edited = Object.keys(changes).length > 0;
      const body = approve ? (edited ? { decision: 'edit', values: changes } : { decision: 'approve' }) : { decision: 'reject' };
      if (note) body.note = note;
      return ngx.request('POST', `/proposals/${encodeURIComponent(id)}/decide`, body);
    }
  };
}
