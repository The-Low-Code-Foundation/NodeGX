<!-- Copied 2026-12-12 from the hiveclip series session's notes (nodegx-findings-from-the-series.md), so the ledger rows below point at a file in this repo. Transcript paths are on Richard's Mac under hiveclip/tutorials/clients/nodegx/build/. Ledger rows: YT1212-*. Finding 11 is not filed (the hook-loading claim was not measured); 13 is already tarot-nopwa. -->

# NodeGX product findings from the YouTube series (episodes 1–3), checked 2026-12-12

For the OpenNoodl session to file in dev-docs/bugs/. Not filed from hiveclip. Checked read-only against OpenNoodl
cline-dev and the released packages (create-nodegx 0.2.18, @nodegx/mcp 0.2.15, @nodegx/backend 0.1.7, @nodegx/preview
0.2.10, the same as the episodes used). Source create-nodegx/package.json says 0.2.17, below the released 0.2.18; the
two lines checked are the same in both.

Transcripts: /Users/richardosborne/vscode_projects/hiveclip/tutorials/clients/nodegx/build/
- take 2 (npm kit, the published app ~/NodeGX Demos/my-apps/habit-tracker): day1..day5, ep2-c1, ep2-c2, ep3-c1
- take 1 (the desktop app's bundled server, ~/NodeGX Demos/Habit Tracker): take1/day1..day6 (the tick fix is take1/day6)
Each turnN.json is a JSON array; the last `type: "result"` is the reply; msgN.txt is the viewer's message.
Episode map: ep 1 = day1–day5 (+ take1/day6 for the tick); ep 2 = ep2-c1, ep2-c2; ep 3 = ep3-c1.

Ledger checked by grep over dev-docs/bugs (scripts/bugs.js not run).

## 1. The kit's deploy command lacks `--no-bucket` (ep 1, day5) — STILL TRUE — not filed
- Happened: the kit's CLAUDE.md gives `npx @nodegx/backend deploy cloudflare <the app's folder>` with no flag; Claude
  copied it into the scope's open question (day1 turn4), ARCHITECTURE/000 and NEXT.md. Claude spotted it at day 5.
- Expected: one command everywhere, with `--no-bucket` unless the app takes uploads (the putting-it-online skill says
  so). Without it the deploy creates an R2 bucket (deployCloudflare.ts:123, 773-776).
- Evidence: build/day5/turn1.json: "The deploy command in the to-do list (`docs/NEXT.md`) is missing a flag. … The
  deploy guide says to add `--no-bucket`".
- Now: packages/create-nodegx/bin/create-nodegx.js:122 (and released 0.2.18) no flag; profiles/core/skills/
  nodegx-putting-it-online/SKILL.md:32 has it; test/create.test.js:803 asserts the flag-less text.

## 2. A new app has no home-screen name or icon; the iPhone named it "Today" with a T (ep 2, ep2-c1 turn2) — STILL TRUE — PARTLY filed
- Happened: the deploy writes no manifest, no apple-mobile-web-app-title, no apple-touch-icon; the document title is
  the current Page's title ("Today"). Claude drew assets/icon.svg, PNGs, a manifest, and put the tags in head code
  via set_project_settings.
- Expected: the app's own name and an icon on the home screen, out of the box.
- Evidence: build/ep2-c1/msg2.txt "It's called "Today" and the icon is just a T."; turn2.json head code comment:
  "Without this, iPhone uses the page title of the moment ("Today") and draws a letter."
- Now: packages/noodl-viewer-react/static/deploy/index.html:1-13 (title + custom head only); page.ts:112 page title
  → document title; PWA/favicon settings exist (noodl-runtime/src/config/types.ts:38,86; SettingsPanel/sections/
  PWASection.tsx) but nothing found turns them into a manifest link or apple-touch-icon.
- Filed: tarot-nopwa-nodegx-deploy-cannot-make-an-installable-phone-app.md (open) covers manifest + icons, not the
  home-screen name taking the page title.

## 3. Deploy/sign-in on Node 20 fails with only wrangler's message; NodeGX never says Node 22.12 (ep 2, ep2-c1 turn1; ep 3 is built on it) — STILL TRUE — not filed
- Happened: `npx @nodegx/backend whoami cloudflare` printed wrangler's "Wrangler requires at least Node.js v22.12.0.
  You are using v20.11.1." Claude found nvm's 22 itself; the viewer only saw Claude's explanation. Every later
  conversation re-found it, which is why episode 3 made a CLAUDE.md rule and a hook.
- Expected: NodeGX states Node 22.12+ where it matters, or checks before starting wrangler.
- Now: no version check (nodegx-backend-npm/bin/nodegx-online.js:95-102 runs wrangler for sign-in/whoami);
  nodegx-backend-npm/package.json:25-26 and released 0.1.7 say "node": ">=20"; kit CLAUDE.md (create-nodegx.js:120-122)
  and the skill say nothing; docs-site/docs/deploy/cloudflare.md:13 says "You need Node.js 20 or newer" (wrong).
- Note: the deploy step itself went through NodeGX's API (no wrangler), so whether `deploy` alone fails on 20 wasn't
  checked; sign-in and whoami do.

## 4. No icon set in a project made by the desktop app's bundled server; the ✓ glyph isn't in DM Sans (ep 1, take1/day6) — PARTLY TRUE — partly filed
- Happened: the tick sat 11 px left of centre (Claude's own left-aligned text box). Asked for an icon, Claude claimed
  the project had an icon set, then found it didn't, and the server had no way to install one; it drew assets/tick.svg.
  take1/day1/turn3.json create_project: starterAssets installed 0, "The starter set (Inter, Lucide icons, starter
  imagery) was not found beside this server".
- Now: the npm kit installs the set (take 2: installed 62). The desktop app 0.4.5's bundled server still has only
  preset-fonts (/Applications/NodeGX.app/Contents/Resources/noodl-mcp/; noodl-editor/package.json:151-152;
  noodl-mcp/src/starterAssetFiles.ts:13-14 says "The editor app's own bundled server has neither yet").
  preset-fonts/dm-sans/styles.css:15,24 ranges exclude U+2713, so ✓ falls back to a system font.
- Filed: the npm case, fixed (p112-own018-nostarterassets-…, p112-own018-nolibrary-…). The desktop-bundled case: no.
  The 11 px offset itself was Claude's build, not a product default.

## 5. The putting-it-online skill's "ask the security question first" is unclear, and Claude deployed without asking (ep 2, ep2-c1 turn1) — PARTLY (wording) — not filed
- Happened: Claude read the skill, dry-ran, deployed, and answered the data question itself afterwards.
- Expected: ask before signing in or deploying, and wait.
- Evidence: turn1.json "Since you're already logged in to Cloudflare and the dry run passed, I'm deploying it now."
  The skill injected the same turn: "Then ask the person the security question from the practice round."
- Now: SKILL.md:18-20 unchanged. It points at a practice round this person never did, never says to wait for the
  answer before steps 2–3, and in nodegx-practice-round/SKILL.md:88-104 the question is one the person sends and the
  agent answers, so "ask the person" is ambiguous.

## 6. The deploy template puts `apple-mobile-web-app-status-bar-style: black-translucent` on every page (ep 3, ep3-c1 turn3) — STILL TRUE — not filed
- Happened: the live page carries it though the project never set it, with no viewport-fit=cover; NEXT.md flipped
  on it twice (ep2-c2 "uses", then "never set", then ep3-c1 corrected).
- Expected: NodeGX doesn't choose a translucent status bar for every app, or a project can set it.
- Evidence: build/ep3-c1/turn3.json "The deploy template, not the project, adds `black-translucent` to every page".
- Now: lines 7-10 of packages/noodl-viewer-react/static/deploy/index.html (static/viewer/index.html 7-9),
  noodl-editor/src/external/deploy/index.html, nodegx-backend/deploy/artifact/app/index.html,
  noodl-editor/src/external/viewer/index.html.

## 7. CONVENTIONS.md's "(example)" rules stay in a real project and contradict it (ep 1, day5) — STILL TRUE — not filed
- Evidence: build/day5/turn1.json "The rules file is still mostly the template's placeholder rules. … "Do not add a
  Router; this app is a single page." The app has two pages and a router." They're read on every build turn.
- Now: noodl-editor/src/editor/src/models/ProjectDocs/templates.ts:76-106 seeds six "(example)" rules;
  noodl-editor/tests/ai/project-scoping.test.ts:715-730 asserts they stay.

## 8. A plan can't update a component's description; "For now a placeholder" outlives the build (ep 1, day5; also take1/day5) — STILL TRUE — not filed
- Happened: day 3's plan op was kind "update" with intent "Replace the placeholder…"; the description stayed, and a
  fresh session reads it as unbuilt.
- Evidence: build/day5/turn1.json "Its built-in description still reads "For now a placeholder with a way back to
  Today." The page is finished".
- Now: packages/noodl-mcp/src/tools/planTools.ts:842 `description` "(creates only)"; the update branch (948ff)
  ignores it silently. Only update_component set_component_info changes it (tools/author.ts:132-134).

## 9. A scope change leaves the CLAUDE.md/AGENTS.md summary stale; decision 000 isn't linked to the one reversing it (ep 1, day4–5; again in ep2-c2) — STILL TRUE (by design) — not filed
- Evidence: build/day4/turn1.json, Claude's grep "CLAUDE.md:3: … tick each habit for today (or yesterday)" then a
  hand Python edit; day5/turn1.json "nothing in the old record points to that change".
- Now: noodl-editor/src/editor/src/models/template/agentConfig.ts:259-260 copies the summary once; 484-490, 508-515
  never re-render an edited CLAUDE.md; the docs tools (noodl-mcp tools/docsTools.ts) have no "supersedes" link.

## 10. drive_page can't move the clock, so "across midnight" can't be tested (ep 1, take1/day5; the published app's NEXT.md) — STILL TRUE — not filed
- Happened: the day chips worked out their dates once at mount (Claude's build; NodeGX's Now node antiPattern does
  warn). The current app re-reads on visibilitychange; its NEXT.md:72-73 says "Not tested across a real midnight."
- Now: drive_page's verbs (packages/noodl-mcp/src/tools/renderTools.ts:205-226) have no clock/time-advance step.

## 11. The kit's layout and per-app files invite starting Claude inside an app, but a hook in the apps folder only loads from there (ep 3, ep3-c1 turn2) — PARTLY — not filed
- Evidence: turn2.json "as far as I know Claude Code loads those only when a conversation is started in `my-apps`
  itself. If you start one directly inside `habit-tracker`, I expect the hook not to run." (not tested)
- Now: create-nodegx.js:555 says to start in the apps folder; each app's CLAUDE.md (agentConfig.ts:298) and its own
  .mcp.json invite starting inside the app; no kit file or skill mentions hooks or settings. Claude Code's own
  loading of a parent folder's settings: not checked.

## 12. drive_page / render_report render without the project's head code and can't set dark mode (ep 1, day2) — STILL TRUE — not filed
- Evidence: build/day2/turn1.json "The headless test page leaves out custom head code." Claude started
  @nodegx/preview and its own Playwright to check dark mode.
- Now: scripts/devtools/render-from-disk.js:570-575 builds head from title, tokens and host style only; no
  colour-scheme option in drive_page.

## 13. The deploy template's `body { background-color: white }` outranks a project's dark tokens (ep 1, day2) — STILL TRUE — FILED
- Evidence: day2/turn1.json "The white comes from a built-in body rule that outranks mine." Worked around with an
  html:root override in head code.
- Now: noodl-viewer-react/static/deploy/index.html:16-20. Filed as the second part of tarot-nopwa-…md (open).

## 14. An Icon node with an image source sits ~2.5 px high (ep 1, take1/day6) — STILL TRUE — not filed
- Evidence: take1/day6/turn2.json "sits 2.5px too high, because the Icon node's text-line box leaves room for
  descenders." Fixed by styleCss "display: flex;".
- Now: packages/noodl-viewer-react/src/components/visual/Icon/Icon.tsx:27 image branch has no block/lineHeight
  wrapper; the glyph branch has lineHeight: 0 (33-35).

## 15. The putting-it-online skill says NodeGX's own sign-in can't deploy, steering to wrangler (the Node 22 wall) (ep 2, ep2-c1 turn1) — STILL TRUE — not filed
- Evidence: the deploy's own output: "5. Up to Cloudflare, through its API, with your NodeGX sign-in".
- Now: create-nodegx/profiles/core/skills/nodegx-putting-it-online/SKILL.md:58-59 (same in 0.2.18);
  nodegx-backend/cloudflare/deployApi.ts:150-175 takes the API route.

## 16. drive_page refuses `{console_errors: true, expect: []}` as a step with no hint it belongs under `read` (ep 1, 5 refusals across take1 days 3,4,6 and take 2 days 3,4) — STILL TRUE — not filed
- Evidence: build/day3/turn1.json "Step 32 must name exactly one of tap, … watch; it names none
  ({"console_errors":true,"expect":[]})".
- Now: scripts/devtools/drive-steps.js:176-181 no did-you-mean; the description's wording at renderTools.ts:212-216
  reads like a step.

## Not product issues
- "Android" in the brief: the viewer's own scripted answer (day1/msg2.txt); the kit asks which phone. Now iPhone
  (decisions/002). Nothing to file.
- The every-turn editor offer: the canon's wording (docs/CANON.md), a question for Richard, not a bug.
