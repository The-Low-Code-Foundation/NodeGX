// node peek.mjs <agent.jsonl> [--full] — one line per tool call / result error / assistant text
import fs from 'node:fs';
const [file, flag] = process.argv.slice(2);
const full = flag === '--full';
const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
let n = 0, errs = 0, cost = null;
const t0 = null;
for (const l of lines) {
  let e; try { e = JSON.parse(l); } catch { continue; }
  if (e.type === 'assistant') {
    for (const c of e.message.content || []) {
      if (c.type === 'tool_use') { n++; const inp = JSON.stringify(c.input); console.log(`#${n} ${c.name} ${full ? inp : inp.slice(0, 260)}`); }
      else if (c.type === 'text' && c.text.trim()) console.log(`  » ${full ? c.text : c.text.slice(0, 400).replace(/\n/g, ' ')}`);
    }
  } else if (e.type === 'user') {
    for (const c of e.message.content || []) {
      if (c.type === 'tool_result' && c.is_error) {
        errs++;
        const t = typeof c.content === 'string' ? c.content : JSON.stringify(c.content);
        console.log(`  ✗ ${full ? t : t.slice(0, 500).replace(/\n/g, ' ')}`);
      }
    }
  } else if (e.type === 'result') cost = { usd: e.total_cost_usd, turns: e.num_turns, ms: e.duration_ms, sub: e.subtype };
}
console.log(`-- ${n} tool calls, ${errs} errors`, cost ? JSON.stringify(cost) : '(running)');
