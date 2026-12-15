---
id: SW1512-RESUMEREBIND
title: "Every resumed `claude -p --resume` turn starts with no project bound, so its first NodeGX tool fails with `no-project` until Claude calls open_project again"
status: open
severity: low
kit: mcp
area: mcp / binding across a resumed conversation
found: NodeGX YouTube Shorts week (hiveclip session, real `claude -p` builds on a copy of the habit tracker, @nodegx/mcp 0.2.15, @nodegx/studio 0.2.1), filed 2026-12-15
evidence: hiveclip/tutorials/clients/nodegx/build/wk-a/turn3.json, turn4.json, turn6.json (`no-project … This server has no project bound`)
---
What a person sees: each turn after the first, Claude's first NodeGX call fails, then it calls open_project and
carries on. It costs a failed call and a little time each turn; Claude's own handoff note warned the next turn about it.

Related, not the same: P112-OWN023-RESUMEUNBOUND (fixed) taught the agent that an unbound start is normal, and that
held here: Claude didn't read it as a dropped server. What remains is that the server, restarted for the resumed
turn, doesn't rebind to the project the conversation was using.

Not measured: an interactive resume, and whether the kit's `.mcp.json` (started inside the app's folder) binds at
start where this run's server did not.

Fix (to choose): bind at start when the working folder is a project (or the apps folder has one project), or make the
`no-project` refusal name the folder to pass to open_project.
