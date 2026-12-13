---
id: OVN1212-WORKFLOWFROMPAGEUNTAUGHT
title: A NodeGX page's Cloud Function node posts to `/functions/<name>`, the same address that answers a callable workflow, but only the plain-code skill mentions callable workflows; a pages app's agent concludes a page can't start one
status: open
severity: medium
kit: create-nodegx
area: create-nodegx / skill `nodegx-first-project` (no callable workflows); the Cloud Function node's docs (graph functions only)
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
---

What a person sees: no "run the review now" button. The shop stranger (REPORT point 3): "An app page has no node
that starts a backend workflow; the Cloud Function node only reaches cloud functions." Yet it marked `weekly-review`
`callable: true`, and `/health` lists it as callable.

Measured (2026-12-12): the runtime's Cloud Function node (`noodl-viewer-react/src/api/cloudfunctions.ts`,
`nodes/std-library/data/cloudfunction2.ts`) posts to `'/functions/' + name`; `POST /functions/weekly-review` on the
shop's backend answers 200 `{"result":{"reviewed":51,…}}`. `callable` appears in `nodegx-plain-code-beside` (twice) and
in no other skill. Not driven: a page with that node aimed at the workflow (the node's editor picker lists graph
functions).

Fix (not done): one line in `nodegx-first-project`'s backend part ("a page runs a callable workflow with a Cloud
Function node named after it"), after a page drive proves it, and the node's doc to say the same.

**n10 (2026-12-12): not taught, because it isn't true in the editor yet.** The Cloud Function node's `function` port
is an enum of the project's graph cloud functions (`CloudFunctionAdapter.ts` 59-76: components with a
`noodl.cloud.request` node). Its `in-`/`out-` ports come from that component's Request and Response nodes. A callable
workflow is neither listed nor given ports. The runtime would post `/functions/<id>` with whatever name it holds, but
an agent or a person can't aim the node at it, or wire its values, without editor work: list callable workflows in
the picker, and draw ports from the workflow's declared inputs and answer. That work comes before the skill line.
