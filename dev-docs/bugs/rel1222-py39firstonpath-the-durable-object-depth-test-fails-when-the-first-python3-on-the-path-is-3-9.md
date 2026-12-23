---
id: REL1222-PY39FIRSTONPATH
title: "`p115-hst015-durable-object-reds.test.ts` fails two tests when the first `python3` on the path is Apple's 3.9: `sqlite3.Connection` has no `setlimit` before Python 3.11"
status: fixed
commit: 72309916d (branch `claude/xenodochial-diffie-3d80d9`; `git log --grep REL1222-PY39FIRSTONPATH` finds it after a merge)
severity: low
area: backend / tests (`packages/nodegx-backend/tests/p115-hst015-durable-object-reds.test.ts` :99, :114-115)
found: the npm release rebuild of 22 Dec 2026 (session release-and-package-audit), 2026-12-22
evidence: dev-docs/reviews/release-recut-2026-12-22.md "What is red"; at `95f612cd2`, in the suite with `/usr/bin/python3` (3.9.6) first: 2 of 7 failed with `AttributeError: 'sqlite3.Connection' object has no attribute 'setlimit'`; alone with `/opt/homebrew/bin` first (Python 3.14.2): 7 of 7
---
What a person sees: the two EXPRDEPTH tests fail in a shell where `python3` resolves to `/usr/bin/python3`, which on
this Mac is Xcode's Python 3.9.6. The test's own error line already says it "needs python3 3.11+". With Homebrew's
Python first on the path the file passes, and GitHub's runner passes it.

Reproduce: `PATH="/usr/bin:$PATH" npx jest tests/p115-hst015-durable-object-reds.test.ts` in `packages/nodegx-backend`.

Fix (to choose): the test looks for `python3.11` or newer by name before `python3` (this Mac has `python3.11` and
`python3.14` in `/opt/homebrew/bin`), or it skips with its reason when the Python it finds is older than 3.11.

**Fixed 2026-12-22** (`72309916d`). The first of the two, done by asking for the method: the test asks `python3`,
then every `python3.N` on the path, newest first, whether its `sqlite3.Connection` has `setlimit`, and uses the first
that does. `NODEGX_PYTHON` names one outright. With none, the two cases still fail, and the sentence says which
Pythons were asked and what to do. It does not skip: the depth cap is one of the three reds the file grades, and a
skipped case would read as a pass.

Measured: `PATH="/usr/bin:$PATH"`, unchanged: 2 of 7 failed with the `AttributeError`. Changed, same path: 7 of 7.
Changed, the usual path (3.14.2 first): 7 of 7. Changed, a path that holds only 3.9.6: 2 of 7 fail with "none was
found. Asked: python3 (Python 3.9.6, no setlimit). Install one, or name one in NODEGX_PYTHON."; with
`NODEGX_PYTHON=/opt/homebrew/bin/python3.11` on that path: 7 of 7.
