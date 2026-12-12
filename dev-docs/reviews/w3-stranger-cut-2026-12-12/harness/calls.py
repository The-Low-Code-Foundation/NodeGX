# calls.py <agent.jsonl> <needle> [chars]  — every tool call whose name or input contains the needle, with its result
import json, sys
f, needle = sys.argv[1], sys.argv[2]; n = int(sys.argv[3]) if len(sys.argv) > 3 else 1500
ids = {}
for line in open(f):
    try: d = json.loads(line)
    except Exception: continue
    m = d.get('message') if isinstance(d, dict) else None
    if not isinstance(m, dict) or not isinstance(m.get('content'), list): continue
    for c in m['content']:
        if not isinstance(c, dict): continue
        if c.get('type') == 'tool_use' and needle in json.dumps(c)[:600]: ids[c['id']] = c['name'] + ' ' + json.dumps(c['input'])[:400]
        if c.get('type') == 'tool_result' and c.get('tool_use_id') in ids:
            print('CALL', ids[c['tool_use_id']]); print('RESULT', json.dumps(c.get('content'))[:n].replace('\\"', '"').replace('\\n', '\n')); print()
