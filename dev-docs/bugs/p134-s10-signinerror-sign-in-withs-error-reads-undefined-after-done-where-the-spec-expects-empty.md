---
id: P134-S10-SIGNINERROR
title: "export suite: Sign In With's Error reads undefined after Done in the runtime's own node, where the-sign-in-with's §C expects an empty string — nine rows red"
status: fixed
commit: 1d977ee4d
severity: medium
area: the runtime's Sign In With node against the export's library (`packages/nodegx-export/tests/the-sign-in-with.test.ts` §C)
found: P134 session 10, 2026-11-04, the whole nodegx-export suite in band, run for SELECTREFUSED
evidence: §C "a return: Signing In at mount, then Done once the exchange lands" — log `0:done [false,null,null]` where `[false,"",null]` is expected, and `0:error` undefined where "" is expected; eight more §C rows red the same way, the mutant row among them
---

Not session 10's: the test drives the runtime's own `signinwith.ts` in a NodeContext, and session 10 changed only the
export's plan and printers. Either the runtime's node stopped clearing Error to `''` on Done, or the spec's prediction is
the old runtime's. Which one is the runtime's owner's to say; the export's library follows whichever is right.

**Fixed 2026-12-03 (overnight CI fix, CI1203-UNREACHED).** The runtime is right: it clears Error to `''` on purpose since
ac33256ac (P109-S24-SIGNINWITHERRORKEPT, ruled by Richard 2026-10-27, "Blank text, like magic link"). The export's
library (`src/emit/signInLib.ts`) still cleared it to `undefined`. It now clears to `''`, and the four §C log pins that
read the library's own values moved from `null` to `""`. `npx jest tests/the-sign-in-with.test.ts`: 9 failed / 63 passed
at the parent, 72 passed after.
