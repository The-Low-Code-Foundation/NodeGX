---
id: P115-S9-MODELPROMPT
title: A Model Request's prompt and answer are written into the function's run record (step inputData/outputData), which ISL-010 AC5 promised never happens
status: fixed
commit: e4f077cb8
severity: high
area: nodegx-backend execution record (WorkflowRunner.ts step sink, the P123-STU-FNRUNVALUES values) / noodl.cloud.modelrequest
found: P115 s9, 2026-11-05 (a whole nodegx-backend run for HST-011's AC2)
evidence: packages/nodegx-backend/tests/isl-010-local-model.test.ts:398 "AC5 — nothing leaks … the success path" and both failure paths (echo400, echoOllama): 3 red
phase: P115
regression: packages/nodegx-backend/tests/isl-010-local-model.test.ts "AC5 — nothing leaks: counts and the model id on the record, never the prompt or the answer"
---

A person's app asks a model something in a cloud function. The run's record (`GET /executions`, `/executions/:id`,
what the admin and Studio show) now holds the prompt the person typed and the model's answer, word for word:
`steps[0].inputData.input = "isl010-PROMPT-the-owl-likes-blue-3e9d"`, `outputData.outputs.text = "isl010-ANSWER-…"`,
and the Response node's `pm-text`. ISL-010 AC5 says the record keeps counts and the model id, never the prompt or
the answer.

Most likely cause (not bisected): `ccc14822a` (P123-STU-FNRUNVALUES, 2026-11-01), which records each acting node's
values, redacted by key NAME (`SENSITIVE_KEY_PATTERN`) and by secret VALUE. A prompt is neither a sensitive key name
nor a stored secret, so it passes. The two promises disagree: Studio wants values; ISL-010 wants model text kept off
the record. Needs the owner of both to say which wins for a model node (e.g. record the model node's counts only).

Not HST-011's: that change routes data-dir file writes; the execution history is `executions.sqlite`, untouched.

## 2026-12-03 — fixed on the privacy side (overnight run); Richard can overturn it

**Re-measured:** `isl-010-local-model.test.ts` 3 red / 11 green (the recording double on 127.0.0.1 needs no real
model). The record held `steps[model].inputData.input` = the prompt, `outputData.outputs.text` = the answer,
`outputs.error` = the provider's echo of the prompt, and the Response's `pm-text` / `pm-error`, as filed.

**Choice made:** ISL-010 AC5's existing promise wins for model nodes; Studio keeps every other value. Two rules, both
in `packages/nodegx-backend/src/workflow/stepValues.ts` (module note "A model's prompt and answer stay off the
record"), wired in `WorkflowRunner.createRunContext` (`beginStep` / `endStep`):

1. A `noodl.cloud.modelrequest` step records an allow-list (`MODEL_RECORDABLE_PORTS`: provider, model, the secret's
   NAME, base URL, effort, maxTokens, timeoutMs, usage, stopReason, attempts, status, errorCode). Every other port
   (input, instructions, callInstructions, messages, outputSchema, text, json, error) becomes
   `[MODEL TEXT WITHHELD] (N characters)`.
2. The model node's text ports (`MODEL_TEXT_PORTS`) are tainted for the rest of that run (`ModelTextTaint`): a later
   step's value EQUAL to a tainted string becomes `[MODEL TEXT WITHHELD]`, and a tainted string of 8+ characters is
   cut out of any longer value, failure message or detail. That covers the Response's `pm-text` / `pm-error`, a `Log`
   of the answer, a String Format that quotes it.

**Not covered** (said in the module note too): nodes that ran BEFORE the model node (the Request's `pm-input` when the
page sends the prompt, a String Format that composed it) and the trigger body (`triggerData.body`), which the record
has always kept; text derived from the answer that no longer contains it verbatim (re-cased, split under 8 characters,
numbers parsed out of it, a JSON answer's numbers and booleans); the service log line of a `Log` node. Rule 2 also
relies on the model's step closing before a downstream step opens — measured true for Response (the new isl-010 test
goes red if that order ever changes).

**To overturn it** (Studio shows model text): set `MODEL_TEXT_ON_RECORD = true` in `stepValues.ts`. Both rules switch
off together; measured: with it `true`, the 3 AC5 tests and the new values test go red again (4/16), with it `false`
16/16. ISL-010 AC5's tests would then need rewriting to the new ruling.

Regression: `isl-010-local-model.test.ts` — the 3 AC5 arms, plus "the success path keeps every value that is not model
text" (the Studio half: counts, model id, stop reason, attempts still recorded) and a unit test of the taint.


Whole nodegx-backend suite after the fix (`nice -n 19 npx jest --runInBand`, 43 min): 4 files / 6 tests red, 3919
green — `ops-audit` (P115-S9-APICALLSAUDIT), `rel002b-fail-closed` (P116-S13-REL002B), `ac2-page-editor-drag-drive`
×2 (P116-S13-AC2STALL), `isl010-ask-the-owl-drive` arm A ×2 (this machine's Ollama does not have
`hf.co/unsloth/Qwen3.5-0.8B-GGUF:Q4_K_M`, so Olive is "asleep" — environment, not this change). Earlier the same night:
9 red, the 3 extra being this bug's AC5 arms.
