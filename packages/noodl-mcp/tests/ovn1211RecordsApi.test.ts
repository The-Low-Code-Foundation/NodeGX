/**
 * OVN1211-RECORDSAPIHIDDEN (n1-kit-stranger, 2026-12-11) — the shop stranger needed `Noodl.Records.query/create` in a
 * cloud function's JavaScript Function, asked `get_node_type JavaScriptFunction` for `ports: ["functionScript"]`, got
 * nothing about records, and found the API by grepping the installed package's `global.d.ts.keep`. The pattern that
 * shows it exists, but a port-filtered answer doesn't carry patterns. The script port's own doc now names the calls.
 */
import * as fs from 'fs';

import { callRawText, connect, copyFixture, TestSession } from './helpers';

describe('OVN1211-RECORDSAPIHIDDEN — the script port says how a script reads and writes tables', () => {
  let session: TestSession;
  let dir: string;
  beforeAll(async () => {
    dir = copyFixture();
    session = await connect(dir);
  });
  afterAll(async () => {
    await session.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('get_node_type with ports: ["functionScript"] names Noodl.Records.query and create', async () => {
    const text = await callRawText(session, 'get_node_type', { type_names: ['JavaScriptFunction'], ports: ['functionScript'] });
    expect(text).toMatch(/Noodl\.Records\.query\(/);
    expect(text).toMatch(/Noodl\.Records\.create\(/);
  });
});
