---
id: P138-EXPORTLIVEANON
title: An exported app's Subscribe To Changes sends the session as `Authorization: Bearer` on its registration, so every signed-in person's subscription is refused 401 (the runtime's P121-TWO005-LIVEANON fix never reached the export's copy)
status: fixed
severity: high
kit: core
area: export / Subscribe To Changes (`packages/nodegx-export/src/emit/realtimeLib.ts`, `NODEGX_SSE.subscribeRequest`, the line `if (token) headers['authorization'] = 'Bearer ' + token;`)
found: P138 BOS-001 session 3 (`w2-client-realtime`), 2026-12-11, grading the client's live updates against the export's dialect
evidence: `POST /realtime/subscriptions` with `authorization: Bearer <session token>` answers 401 `Unauthorized.` on a Node backend (jest, `bos-001-realtime.test.ts` first run) and on workerd `--local` (curl, `fixtures/tide-table`); the same token as `X-Parse-Session-Token`, or no credential, reaches the handler (404 for an unknown clientId). The runtime's `SseTransport.ts:157-160` sends no credential since a9aee6711 (P121-TWO005-LIVEANON); `realtimeLib.ts`, "transcribed from" that file, still sends the Bearer.
commit: 96ac3858f
regression: packages/nodegx-export/tests/subscribe-to-changes.test.ts "E2 a signed-in session"
---

What a person sees: in an app exported to React, a "Subscribe To Changes" works for a visitor who is not signed in and
fails for everyone who is (the hook reports the subscription rejected with no reason). The same app running in NodeGX
works, because the runtime was fixed in P121.

Why: the registration POST needs no credential (the stream's `clientId` is the capability; the principal is the one the
stream opened with). A session sent as `Authorization: Bearer` is read by the dispatcher as an admin token, then as an
API key, and refused before the route runs.

Fix (not done here: the export is another lane's file): drop the `authorization` header from
`NODEGX_SSE.subscribeRequest` in `realtimeLib.ts`, as `SseTransport.ts` did, regenerate the golden files, and add the
P121 regression's shape to the export's realtime spec. `@nodegx/client` is not affected: it sends the session as
`X-Parse-Session-Token`.

**Fixed 2026-12-12** (`w3-client-proposals`, 96ac3858f): `NODEGX_SSE.subscribeRequest` in `realtimeLib.ts` sends no
credential, as `SseTransport.ts` has since a9aee6711. The real-wire regression (`packages/nodegx-backend/tests/p138-export-liveanon.test.ts`) compiles the lib as the export emits it and sends
its two requests to a locked backend as a signed-in person: 200, accepted, a change frame arrives (401 with the line
put back). The export spec's D3 and E2, which pinned the Bearer, pin its absence. One golden hash moved
(`hls001-corpus.sha256.json`, `src/lib/realtime.ts`). Not run: an exported app in a browser against a backend.
