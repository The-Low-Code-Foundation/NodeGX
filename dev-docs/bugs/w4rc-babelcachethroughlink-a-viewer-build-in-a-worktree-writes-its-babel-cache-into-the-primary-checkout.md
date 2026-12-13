---
id: W4RC-BABELCACHETHROUGHLINK
title: "A viewer build in a worktree writes its babel cache into the primary checkout: `make-worktree.sh` links each package's `node_modules`, and the SSR build's `babel-loader` caches there"
status: open
severity: low
area: scripts/devtools/make-worktree.sh (:114-118, the per-package `node_modules` links) / `packages/noodl-viewer-react/webpack-configs/webpack.ssr.common.js` (:50, `cacheDirectory: true`)
found: w4-recut, 2026-12-12, the production viewer build (`npx webpack --config webpack-configs/webpack.prod.js`) run once in the worktree `w4-integration`
evidence: dev-docs/reviews/w4-recut-2026-12-12.md §6
---

What a person sees: nothing. One small file appears in the primary checkout, in a folder git ignores.

What happened on 2026-12-12: the worktree `w4-integration` was made with `make-worktree.sh`, and every build link in
it (`external/viewer`, `external/deploy`, each `dist/`) was replaced by a copy before anything was built. The viewer
build then ran in the worktree at 22:03. Afterwards the primary checkout held one new file, dated 22:03:

```
packages/noodl-viewer-react/node_modules/.cache/babel-loader/126e217a…7883.json.gz    7,182 bytes
```

Nothing else in the primary was written: no build file there is newer than the marker taken before the build.

Where: `make-worktree.sh` gives a worktree's package the primary's own `node_modules` folder, as a link
(`ln -s "$pkg" "$WT/packages/$name/node_modules"`). The SSR half of the viewer build runs `babel-loader` with
`cacheDirectory: true`, and that cache is `node_modules/.cache/babel-loader` of the package being built. Through the
link, that folder is the primary's. The viewer and deploy halves set `cacheDirectory: false` (`webpack.common.js`
:26), so a deploy-only build (`webpack.deploy.prod.js`) writes no cache.

How bad: the cache is keyed by the content of the source file and the loader's options, so a worktree's entry is
read back only for the same source. It cannot make the primary build the wrong code. It is logged because it is a
write into a checkout that sessions are told never to touch, by a build that looks contained, and because the same
link is a write path for any other tool that caches under a package's `node_modules`.

How to tell: `ls -la packages/noodl-viewer-react/node_modules/.cache/babel-loader/` in the primary. A file dated
when a worktree built the viewer came from that worktree.

Proposed fix (small, not made here): set `cacheDirectory: false` in `webpack.ssr.common.js`. The other two configs
already have it. The SSR build compiles a handful of `.jsx` files, so the cache saves little. The alternative
is for `make-worktree.sh` to give the worktree a real `packages/noodl-viewer-react/node_modules` folder holding links
to the primary's entries, the way it already builds the root `node_modules`. Neither was measured.

Not removed: the file is still in the primary. That checkout is not this session's to clean.

Related, read in the source and not run: `npm run build:editor:_viewer` (`scripts/noodl-editor/build-viewer.ts`)
runs `npm i` in the viewer package before the build (:27) and `npx lerna clean --yes` after it (:59). In a worktree
both act on the primary's `node_modules` through the same link. The build it wraps is safe to run by hand:
`cd packages/noodl-viewer-react && npx webpack --config webpack-configs/webpack.prod.js`.

## 2026-12-13: ruling n-worktree, and what it does not cover

Richard ruled "Copy them" (`dev-docs/rulings/2026-12-13-weekend.answers.md`): `make-worktree.sh` now copies every build
output it used to link (each `dist/`, `build/`, `dist-types/`, `external/viewer`, `external/deploy` and the MCP
server's dist files), and refuses to finish if one is still a link. This row stays open: the cache here goes through a
package's `node_modules` link, which is installed modules, not build output, and the ruling was about builds. The
fix would be `cacheDirectory: false` in `webpack.ssr.common.js` (as the other two halves have), or a real
`node_modules/.cache` in each worktree package.
