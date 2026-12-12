---
id: W3-EXPORTDATEPIN
title: The export's `date-column.test.ts` C1 pins two source lines of the backend's `AdapterFacade.ts` that 75212f1d5 (the client's live updates) rewrote into `wireValue`, so the spec is red on `backend-first`
status: open
severity: low
area: export / `packages/nodegx-export/tests/date-column.test.ts` §C C1 (it reads `packages/nodegx-backend/src/persistence/AdapterFacade.ts` as text)
found: w3-client-proposals, 2026-12-12, the whole export suite on a branch off `backend-first` 6acf1e0d8
evidence: dev-docs/reviews/w3-client-proposals-2026-12-12.md §2 (the whole-suite row); `npx jest --runInBand tests/date-column.test.ts` in `packages/nodegx-export`
owner: none
---

What a person sees: nothing. A spec is red: C1 expects the text `} else if (col && col.type === 'Date' && typeof value
=== 'string') { out[key] = { __type: 'Date', iso: value };` in `AdapterFacade.ts`. Since 75212f1d5 the facade wraps a
stored Date in `wireValue` (`if (col.type === 'Date' && typeof value === 'string') return { __type: 'Date', iso: value
};`), which `toWire` and a realtime frame share. The behaviour C1 is about (a stored Date leaves as the envelope) still
holds; the pinned text does not.

Not this branch's: `w3-client-proposals` does not touch `AdapterFacade.ts` or that spec.

Fix: pin the new line in C1 (or, better, assert the behaviour through the facade and not its text). One spec, minutes.
