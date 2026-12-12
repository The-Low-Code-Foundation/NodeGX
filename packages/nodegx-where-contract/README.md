# @nodegx/where-contract

**Where people get stuck** (phase 137): the one list of events that every sender and the collector share, its limits,
its validator, and the browser script. MIT. No dependencies, no I/O.

| part | file |
|---|---|
| the events, the limits, `validateBatch`, `normalisePath`, funnel steps (`stepsReached`) | `src/index.ts` |
| the browser script: no framework, about 18 KB unminified | `browser/nodegx-where.js` |
| the same script as a string, for the backend to serve at `/analytics.js` | `src/whereScript.ts` (generated: `node scripts/gen-where-script.js`) |
| the conformance journey, its expected rows, and the senders | `conformance/` |

## The browser script

On a page that is not built with NodeGX, one tag is enough. The backend serves the script with its own app id in it:

```html
<script src="https://your-backend.example/analytics.js" async></script>
```

From a bundler (React, Vue, Svelte…):

```js
import where from '@nodegx/where-contract/browser/nodegx-where.js';
where.start({ backend: 'https://your-backend.example', appId: 'your-app' });
// Send where.headers() with your own calls to the backend's functions, so their refusals link to the visit:
fetch(`${backend}/functions/placeOrder`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...where.headers() }, body });
```

What it does, and what it never does:

- It sends page views (the path only: the query and the fragment are dropped, and id-like segments become `:id`),
  clicks on buttons and links (named by `data-step`, or the words on them), rage clicks (three on the same thing in a
  second), submits (the field NAMES the browser refused, and a count: never a value), and JS errors (name, message,
  the file's path and the line: never the stack).
- A click into a text field is typing, not a click. A form's own `data-step` names the form.
- The visit id is a random UUID in `sessionStorage`: one tab, gone when it closes. With `storage: 'none'` it keeps
  nothing, so nothing links. Nothing else is stored, apart from `localStorage['nodegx-where:off'] = '1'` after
  `where.optOut()`.
- A browser that sends Global Privacy Control, or one that opted out, gets **nothing at all**: no listener, no
  request, no storage. `where.headers()` is then `{}`.
- Batches go by `sendBeacon` as `text/plain` (no preflight), at most 50 events or 16 KB, every 10 seconds and when the
  page is hidden.

## Conformance

`conformance/journey.ts` is the plan: 23 visits of the shipped marketplace's checkout (browse, hesitate, refused,
buy). `conformance/expected-daily.json` is the exact `_nodegx_daily` rows it must leave. Two senders run it:

- **plain HTML** (`conformance/plain-shop/`): in jsdom by `packages/nodegx-backend/tests/p137-stk-s2-browser.test.ts`,
  and in real Chrome by `dev-docs/tasks/phase-137-where-people-get-stuck/s2/drive-senders.mjs --sender plain`;
- **Vite React** (`conformance/react-shop/`, React Router, client-side navigation): in real Chrome by the same drive,
  `--sender react`.

The React shop has its own dependencies and lockfile. It is **not** a workspace of this repo. Build it in a copy outside
the repo, so nothing is installed into the workspaces:

```bash
cp -R packages/nodegx-where-contract/conformance/react-shop /tmp/react-shop
(cd packages/nodegx-where-contract && npm pack --pack-destination /tmp) && mv /tmp/nodegx-where-contract-*.tgz /tmp/where-contract.tgz
cd /tmp/react-shop && npm install ../where-contract.tgz && npx vite build
```

Then, against a backend serving the marketplace (a Node backend, or `deploy.mjs <copy of templates/marketplace> --local`):

```bash
NODEGX_ADMIN_TOKEN=<admin token> node dev-docs/tasks/phase-137-where-people-get-stuck/s2/drive-senders.mjs <backend url> --sender react --react-dist /tmp/react-shop/dist --check
```

The NodeGX adapter (the third sender) is slice S3.
