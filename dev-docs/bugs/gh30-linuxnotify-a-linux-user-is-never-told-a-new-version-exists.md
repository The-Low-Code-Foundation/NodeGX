---
id: GH30-LINUXNOTIFY
title: A Linux user is never told a new version exists, and every launch logs "No handler registered for 'update:get-state'"
status: fixed
severity: medium
area: editor / updater (`packages/noodl-editor/src/main/src/autoupdater.js` `setupAutoUpdate`, `src/editor/src/views/UpdateManager`)
found: GitHub issue #30 (The-Low-Code-Foundation/NodeGX), external report; measured on cline-dev 2026-12-03
evidence: packages/noodl-editor/tests-main/autoupdater.test.js "Linux: notify only (GH30-LINUXNOTIFY)" (8 tests red against the unfixed autoupdater.js, 31/31 green after)
commit: a4011385d
---

**What the reporter saw.** On Linux, Electron logged `No handler registered for 'update:get-state'` on every launch, and there
was no way to find out a newer NodeGX had been released.

**Why.** `setupAutoUpdate()` returned on Linux before registering any of the seven `update:*` IPC handlers, because
electron-updater cannot replace an AppImage it did not launch and a .deb or .rpm belongs to the package manager. That is the
right answer to "can we replace the binary?" and the wrong answer to "can we tell them there is a new one?". The renderer's
`useUpdateState` already `.catch`ed the rejected `invoke`, so the UI showed nothing at all.

**Fix (a4011385d).** On Linux, `setupNotifyOnly()` registers the same seven channels. It reads the GitHub releases list
(`listVersions()`, the same request `update:list-versions` already made on macOS/Windows), keeps releases that carry
`latest-linux.yml` (`latest-linux-arm64.yml` on arm64), and offers the newest one that is newer than the running version
(pre-releases only when "Include pre-releases" is ticked or the running version is itself a pre-release). The state carries
`installMethod: 'manual'` and `releaseUrl`. The existing dialog then says "X is available", explains that NodeGX cannot update
itself on Linux (package manager, or download the new AppImage/.deb/.rpm), and its button reads "Open release page", which
calls `shell.openExternal` on that release's GitHub page. `update:install` does nothing. electron-updater is never called
on Linux: no feed is set, nothing is downloaded or run. Same cadence as the other platforms: once at launch, every 4 h,
5 min → 4 h backoff on failure. `autoUpdate=no` still registers nothing.

**Tests.** `tests-main/autoupdater.test.js`, with `process.platform`/`process.arch`, Electron's `net` and `shell`, and
`app-update.yml` stubbed (no network, no packaged app): Linux registers every channel; a newer Linux release is reported as
`available` with its notes and page; a newer release with only a macOS feed is not; a pre-release waits for the opt-in; a failed
check is silent and retried on the backoff; "download" opens the page (the picked version's, when one is picked) and never calls
`downloadUpdate`, `quitAndInstall`, `checkForUpdates` or `setFeedURL`; `autoUpdate=no` makes no request.

Not driven in a real Linux build (no Linux machine here; the nightly linux-x64 leg is red on the unrelated
REL044-UBUNTU2604THUMB packaging smoke).
