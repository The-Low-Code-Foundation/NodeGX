/**
 * P112-S4-SCHEMADUP — every JSON file the package ships under `schema/` names each key once.
 *
 * `trace.schema.json` declared `params` twice in the `stack` and `popup` observations. JSON keeps the last, so the
 * schema meant the same, but every outside bundle of the package printed esbuild's `Duplicate key "params" in object
 * literal` twice, which a stranger reads as something broken.
 */
import * as fs from 'fs';
import * as path from 'path';

const SCHEMA_DIR = path.join(__dirname, '..', 'schema');

/** Every key named twice in one object, as `<path>: <key>`. */
function duplicateKeys(text: string): string[] {
  const found: string[] = [];
  JSON.parse(text); // valid JSON first; it keeps the last copy of a key silently, so a token walk sees both.
  const stack: Array<Set<string>> = [];
  const re = /"(?:[^"\\]|\\.)*"\s*:|[{}[\]]/g;
  let m: RegExpExecArray | null;
  const kinds: string[] = [];
  while ((m = re.exec(text))) {
    const tok = m[0];
    if (tok === '{') {
      stack.push(new Set());
      kinds.push('{');
    } else if (tok === '[') kinds.push('[');
    else if (tok === '}') {
      stack.pop();
      kinds.pop();
    } else if (tok === ']') kinds.pop();
    else if (kinds[kinds.length - 1] === '{') {
      const key = JSON.parse(tok.replace(/\s*:$/, ''));
      const seen = stack[stack.length - 1];
      if (seen.has(key)) found.push(`${key} (at character ${m.index})`);
      seen.add(key);
    }
  }
  return found;
}

describe('P112-S4-SCHEMADUP — the shipped schemas name each key once', () => {
  const files = fs.readdirSync(SCHEMA_DIR).filter((f) => f.endsWith('.json'));

  it('there are schema files to check (the absence below means something)', () => {
    expect(files).toContain('trace.schema.json');
  });

  it('the walk finds a duplicate when there is one', () => {
    expect(duplicateKeys('{"a": {"p": 1, "q": "x:y", "p": 2}, "b": [{"p": 1}, {"p": 2}]}')).toEqual(['p (at character 27)']);
  });

  it.each(fs.readdirSync(SCHEMA_DIR).filter((f) => f.endsWith('.json')))('%s', (file) => {
    expect(duplicateKeys(fs.readFileSync(path.join(SCHEMA_DIR, file), 'utf8'))).toEqual([]);
  });
});
