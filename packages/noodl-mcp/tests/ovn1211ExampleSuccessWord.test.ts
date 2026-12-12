/**
 * OVN1211-EXAMPLESUCCESSWORD (n1-kit-stranger, 2026-12-11) — `fn-cloud-function-roundtrip` said "`sum` comes back on
 * `success`"; the validator refuses `success` on Call Cloud Function (renamed `done` in August 2026), and the shop
 * stranger wired it twice and lost a round. The example's wires were right; its prose was not.
 *
 * Grades every example: a port an example's description says a value "comes back on" is one its own wires use.
 */
import * as fs from 'fs';
import * as path from 'path';

const DIR = path.resolve(__dirname, '..', '..', '..', 'docs', 'node-catalog', 'examples');

describe('OVN1211-EXAMPLESUCCESSWORD — an example says the port its own wires use', () => {
  const examples = fs
    .readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => ({ f, json: JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')) as Record<string, any> }));

  it('reads the examples', () => {
    expect(examples.find((e) => e.f === 'fn-cloud-function-roundtrip.json')).toBeDefined();
  });

  it('"comes back on `<port>`" names a port the example wires from', () => {
    const wrong: string[] = [];
    for (const { f, json } of examples) {
      const said = [...String(json.description ?? '').matchAll(/comes back on `([^`]+)`/g)].map((m) => m[1]);
      if (said.length === 0) continue;
      const text = JSON.stringify(json);
      for (const port of said) if (!text.includes(`"fromProperty": "${port}"`) && !text.includes(`"fromProperty":"${port}"`)) wrong.push(`${f}: ${port}`);
    }
    expect(wrong).toEqual([]);
  });
});
