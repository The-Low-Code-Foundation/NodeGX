// node call.mjs <agent.jsonl> <n> [max] — the nth tool call's input and its result, in full (cut at max chars)
import fs from 'node:fs';
const [file, nArg, maxArg] = process.argv.slice(2);
const want = Number(nArg), max = Number(maxArg || 6000);
const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
let n = 0, id = null;
for (const e of lines) {
  if (e.type === 'assistant') for (const c of e.message.content || []) if (c.type === 'tool_use' && ++n === want) { id = c.id; console.log(`#${n} ${c.name}\n${JSON.stringify(c.input, null, 1).slice(0, max)}`); }
  if (e.type === 'user' && id) for (const c of e.message.content || []) if (c.type === 'tool_result' && c.tool_use_id === id) {
    const t = typeof c.content === 'string' ? c.content : (c.content || []).map((x) => x.text ?? '[' + x.type + ']').join('\n');
    console.log(`--- result${c.is_error ? ' (ERROR)' : ''}:\n${t.slice(0, max)}`); process.exit(0);
  }
}
