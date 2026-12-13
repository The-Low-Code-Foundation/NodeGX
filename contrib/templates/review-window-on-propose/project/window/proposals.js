// The person's inbox, behind one small function: @nodegx/client's `proposals` (the backend's /proposals routes, as
// the signed-in person). The window uses only `waiting`, `decided`, `get` and `decide`.
//
//   ngx.proposals.list({ status })      what the caller may decide: "waiting" | "approved" | "rejected" | "all"
//   ngx.proposals.get(id)
//   ngx.proposals.approve(id, { note }) · .edit(id, { text: "…" }, { note }) · .reject(id, { note })

export function proposalsOf(ngx) {
  if (!ngx.proposals) {
    throw new Error('This copy of @nodegx/client has no proposals calls. Update nodegx-client.js (npm install @nodegx/client@latest).');
  }
  return {
    waiting: () => ngx.proposals.list({ status: 'waiting', limit: 100 }),
    decided: async () => (await ngx.proposals.list({ status: 'all', limit: 100 })).filter((p) => p.status !== 'waiting'),
    get: (id) => ngx.proposals.get(id),
    /**
     * Decide one. `changes` holds only the values the person changed: with any, the decision is "edit" (approve with
     * those values); with none, "approve". Answers `{ proposal, run }`: `run` is the rest of the workflow, finished.
     */
    decide(id, { approve, changes = {}, note }) {
      const options = note ? { note } : {};
      if (!approve) return ngx.proposals.reject(id, options);
      return Object.keys(changes).length > 0 ? ngx.proposals.edit(id, changes, options) : ngx.proposals.approve(id, options);
    }
  };
}
