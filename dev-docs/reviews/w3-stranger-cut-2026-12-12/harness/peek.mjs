// peek <out dir>: the stranger's tool calls so far, one line each (name + a short input), and the last text
import fs from 'node:fs';
const f = process.argv[2] + '/agent.jsonl';
const n = Number(process.argv[3] || 25);
const lines = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const out = [];
let calls = 0, cost = null;
for (const e of lines) {
  if (e.type === 'assistant') for (const c of e.message.content || []) {
    if (c.type === 'tool_use') { calls++; out.push(`${c.name.replace('mcp__nodegx__', 'ngx:')} ${JSON.stringify(c.input).slice(0, 150)}`); }
    else if (c.type === 'text' && c.text.trim()) out.push(`  “${c.text.trim().slice(0, 200).replace(/\n/g, ' ')}”`);
  }
  if (e.total_cost_usd !== undefined) cost = `${e.total_cost_usd} usd, ${e.num_turns} turns, ${Math.round((e.duration_ms || 0) / 6000) / 10} min`;
}
console.log(out.slice(-n).join('\n'));
console.log(`calls ${calls}${cost ? ' — RESULT ' + cost : ''}`);
