# @nodegx/backend

Puts a NodeGX app online on your own Cloudflare account. The app's pages, its backend (records, accounts, rules,
files), its cloud functions and its schedules all go on one Cloudflare Worker, at
`https://<app name>.<your subdomain>.workers.dev`. Running it again after a change keeps the same address and keeps
every record, account and file.

A free Cloudflare account is enough. Past the free plan's daily limit, Cloudflare refuses requests rather than
charging you.

## Use

The guide, a section for every step the deploy prints: https://the-low-code-foundation.github.io/NodeGX/docs/deploy/cloudflare


```sh
npx @nodegx/backend sign-in cloudflare
npx @nodegx/backend deploy cloudflare ./my-app --no-bucket
```

The first command opens a Cloudflare page in your browser. You sign in (or make a free account) and click Allow. It
is Cloudflare's own command-line sign-in (wrangler's), kept on this computer.

The second puts the app online and prints its address. It runs four steps:

1. it bundles the app's cloud functions,
2. it builds the site with NodeGX's production engine,
3. it uploads the site and the backend to one Worker,
4. it applies the app's collections, rules and roles to the running backend.

Steps 1 and 2 run only when the app has cloud functions made of nodes, or pages. For those two steps the deploy
fetches NodeGX's own tools with `npx` the first time (`@nodegx/mcp` for the functions, `@nodegx/preview` for the
site) and says which one and why. An app that is only a backend fetches nothing.

`--no-bucket` leaves out file storage. Leave it off when the app lets people upload files. Then the
deploy makes an R2 bucket for them, and R2 has to be switched on in your Cloudflare dashboard first.

Other options:

| option | what it does |
|---|---|
| `--name <worker>` | the Worker's name, which is the first part of the address (default: the app's name) |
| `--dry-run` | builds everything and checks nothing private would be uploaded, then stops |
| `--local` | runs the same Worker on this computer (Cloudflare's `workerd`), at `http://127.0.0.1:8787` |
| `--domain <name>` | the app answers at a domain on your Cloudflare account too |
| `--new-admin-credential` | replaces the backend's admin credential |

The deployment's folder is `~/.nodegx/cloudflare/<name>/`. Its `deployment.json` holds the address and the
backend's admin credential, readable only by you. The credential is never uploaded; the deploy checks every file
before it uploads anything. The backend's dashboard is at `<address>/_admin`.

## Secrets and the dashboard

A secret a cloud function reads with a Secret node (an API key, a token) does not travel with a deploy. The ones set
on your computer, on the backend's Secrets page or in the app's `.env`, stay there. After its last step the deploy
lists the secrets the functions read and says which ones the backend on Cloudflare lacks.

Set them on the backend's own dashboard, at `<address>/_admin` (with the underscore), under **Settings → Secrets**.
They are not set in Cloudflare's dashboard. Sign in the first time with the `adminToken` from `deployment.json`
(on Windows, `C:\Users\<you>\.nodegx\cloudflare\<name>\deployment.json`). A redeploy keeps what you set.
More: https://the-low-code-foundation.github.io/NodeGX/docs/deploy/cloudflare#secrets

`npx @nodegx/backend domain find <words>` finds a name that is free and its price. `domain buy` buys one only when
you repeat its exact price back. Buying needs Cloudflare's own `cf` command signed in, because wrangler's sign-in
cannot buy names.

## What it needs

- Node.js 22.12 or newer, and npm. The sign-in runs wrangler, which refuses anything older; the command says so
  and how to get a newer one.
- A Cloudflare account. wrangler (Cloudflare's command line) is fetched by `npx` the first time, and so are NodeGX's
  bundler and site builder when the app needs them.

## Licence

MIT. For a project with pages or graph cloud functions it runs NodeGX's GPL tools as separate programs: the
cloud-function bundler (`@nodegx/mcp`) and the site builder (`@nodegx/preview`), both GPL-3.0, fetched by `npx` at
the step that needs them and never part of this package. The app it serves isn't under the GPL: its pages, data and
assets belong to whoever built it, and the NodeGX runtime the app runs on is MIT.
