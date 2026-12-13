---
id: P141-WELLKNOWN
title: "Since P141, an app's own `/.well-known/security.txt` (or `assetlinks.json`) answers the backend's JSON 404, on a Worker and on Node with `--serve-app`: the whole `.well-known` folder was routed to the backend for three sign-in documents"
status: fixed
commit: ae06b8c92
severity: medium
area: "nodegx-backend `cloudflare/routing.ts` (`routeFamilies`, `routeOf`), `src/server/HttpServer.ts` (`appFamilies`); noodl-viewer-react `static/deploy/serve.js` (the hidden-file rule)"
found: P141 (MCP sign-in) s1, 2026-12-11, by reading the routing code (`dev-docs/tasks/phase-141-mcp-sign-in/NOTES.md` 'Known limits'); measured by stream w2-leak-wellknown the same day
evidence: "workerd (`wrangler dev` on the Worker bundled from source, the deploy's own wrangler.toml, a site with `.well-known/security.txt`): `GET /.well-known/security.txt` → 404 `{\"error\":\"Not found: GET /.well-known/security.txt\"}` (tests/p141-history-wellknown-workerd.test.ts, red on the unfixed routing). Node `--serve-app`: the same 404 from the backend (a probe, then tests/p141-historytools.test.ts's serve-app arm)."
regression: packages/nodegx-backend/tests/p141-historytools.test.ts
---

P141 added three backend routes under `/.well-known/` (the OAuth metadata documents). A Worker sends a request to
the backend or the app's files by its first path segment (`routing.ts`, the families read off the backend's own route
table), so `.well-known` became a backend family and every file under it went to the Durable Object. The deploys
publish the root `.well-known/` on purpose (`deployCloudflare.ts` `leftOutAsHidden`, `ignore.ts` `!/.well-known/`), so
an app's `security.txt`, `assetlinks.json` (Android app links) or `apple-app-site-association` stopped being served.

On Node with `--serve-app` it was 404 too, for two reasons: the same family set (`HttpServer.appFamilies`), and
`serve.js` refusing every path with a dot segment, which predates P141 and also applies to a self-hosted `nodegx deploy`
folder.

**Fixed (`ae06b8c92` the Worker, `6ff8e16c1` Node):** under `.well-known` a family is the route's whole path
(`.well-known/oauth-authorization-server`), matched exactly; the rest of the folder is the site's. `serve.js` serves
the root `.well-known/` and nothing else hidden (a hidden file inside it, or a `.well-known` below the root, stays
refused). Mutants of each piece (the family, the Worker's lookup, `serve.js`, `appFamilies`) each turn a test red.

Not changed: P141's README lists `/.well-known/openid-configuration` as served; no route serves it (the MCP spec needs
only one of RFC 8414 or OIDC discovery, and `oauth-authorization-server` is there). With this fix a request for it
reaches the app's files (404 unless the app has one).

Regressions, all of them: packages/nodegx-backend/tests/p141-historytools.test.ts (the router and --serve-app), tests/p141-history-wellknown-workerd.test.ts (NODEGX_P141_WORKERD=1), packages/noodl-viewer-react/tests/dep-002-serve-hostile-paths.test.js
