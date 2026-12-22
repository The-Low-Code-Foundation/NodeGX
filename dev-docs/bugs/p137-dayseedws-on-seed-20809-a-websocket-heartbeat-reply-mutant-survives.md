---
id: P137-DAYSEEDWS
title: "On seed 20809 (2026-12-22's), a WebSocket `world.socket` swap-branch mutant survives, so the runtime's conformance run is red that day"
status: fixed
severity: low
kit: node-spec
commit: 383bbe277
regression: packages/nodegx-node-spec/scenarios/net.noodl.WebSocket.json "A heartbeat reply nobody asked for: hidden from On Message, and Latency keeps the last ping's"
area: "`packages/nodegx-node-spec/src/nodes/websocket.ts` `world.socket`, graded by `packages/noodl-runtime/test/node-spec/conformance.test.ts` on the UTC day's seed"
found: P137, 2026-12-22, CI run 51053485801
evidence: "`NSP_SEED=20809 NSP_ONLY=net.noodl.WebSocket npx jest test/node-spec/conformance.test.ts -t \"conforms on the runtime\"` before the fix: 64 / 64 scenarios, no divergence, 969 / 990 mutants killed, 1 survivor (20 listed equivalent)"
---

The day-seed class (P107-S95-SEED20738, N11-SEED20799): a draw, not a change. No behaviour of the WebSocket is wrong.

The surviving mutant swaps "a heartbeat reply arrives with no ping waiting: nothing changes" with "a reply measures the
ping: the connection's Latency moves". Only generated sequences sent a reply nobody asked for. The hand scenario measures
a Latency of 7 ms, then has the server send an unasked `pong`: Latency must stay 7, On Message stays quiet, and a Send
still goes out on the same socket.
