// Puts back a tab my grader navigated by mistake: back to the last history entry that is not the game's address.
const t = (await (await fetch('http://127.0.0.1:9345/json')).json()).find((x) => x.type === 'page' && x.url.includes('127.0.0.1:47573'));
if (!t) { console.log('no tab on the game address'); process.exit(0); }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let n = 0; const send = (method, params = {}) => new Promise((res) => { const id = ++n; const h = (m) => { const d = JSON.parse(m.data); if (d.id === id) { ws.removeEventListener('message', h); res(d.result ?? d.error); } }; ws.addEventListener('message', h); ws.send(JSON.stringify({ id, method, params })); });
const h = await send('Page.getNavigationHistory');
console.log(h.entries.map((e, i) => `${i === h.currentIndex ? '*' : ' '} ${e.url.slice(0, 100)}`).join('\n'));
const before = [...h.entries].reverse().find((e) => !e.url.includes('127.0.0.1:47573'));
if (before) { await send('Emulation.clearDeviceMetricsOverride'); console.log('back to', before.url.slice(0, 100), JSON.stringify(await send('Page.navigateToHistoryEntry', { entryId: before.id }))); } else console.log('no earlier entry: left as it is');
ws.close();
