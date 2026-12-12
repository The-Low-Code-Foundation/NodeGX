/**
 * YT1212-DRIVESTEPHINT (YouTube series ep 1, 2026-12-12): five drives across two builds were refused with "Step 32
 * must name exactly one of tap, … watch; it names none ({"console_errors":true,"expect":[]})". The agent had written a
 * `read` option as a step of its own, and the refusal named every verb but not the one that takes it. The refusal
 * now says where the key goes, with the step written out; and the tool's description lists the three run reads inside
 * `read`, where they belong.
 *
 * No browser: the shape check runs before Chrome starts.
 */
import * as path from 'path';

import { call, connect, copyFixture } from './helpers';
import type { ToolErrorPayload } from '../src/tools/responses';

const CLI = path.join(__dirname, '..', '..', '..', 'scripts', 'devtools', 'drive-steps.js');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { checkStep } = require(CLI);

const refusal = (step: unknown): string => {
  try {
    checkStep(step, 32);
    return '';
  } catch (error) {
    return (error as Error).message;
  }
};

describe('YT1212-DRIVESTEPHINT — a read option written as a step is told where it goes', () => {
  it('🔴 the measured step: `console_errors` belongs under `read`, and the refusal writes the step out', () => {
    const said = refusal({ console_errors: true, expect: [] });
    expect(said).toContain('Step 32');
    expect(said).toContain('`console_errors` is something a `read` step reads');
    expect(said).toContain('{"read":{"console_errors":true},"expect":[]}');
  });

  it('🔴 every read-only option gets the same hint, with or without an expect', () => {
    for (const key of ['network_errors', 'other_origins', 'look', 'variable', 'storage', 'stub']) {
      const said = refusal({ [key]: key === 'look' ? { text: 'Save' } : 'x' });
      expect({ key, hinted: said.includes(`\`${key}\` is something a \`read\` step reads`), written: said.includes('{"read":{') }).toEqual({ key, hinted: true, written: true });
    }
  });

  it('a step with no verb and no read option keeps the list of verbs (the control), and a real read still passes', () => {
    expect(refusal({ press: 'Go' })).toMatch(/Step 32 must name exactly one of tap, .*; it names none/);
    expect(refusal({ press: 'Go' })).not.toContain('`read` step reads');
    expect(refusal({ read: { console_errors: true }, expect: [] })).toBe('');
  });

  it('through the door: the refusal reaches the agent, and the description lists the run reads inside `read`', async () => {
    const s = await connect(copyFixture());
    try {
      await call(s, 'find_tools', { group: 'explore' });
      const res = await call<ToolErrorPayload>(s, 'drive_page', { steps: [{ tap: 'Go' }, { console_errors: true, expect: [] }] });
      expect(res.isError).toBe(true);
      expect(JSON.stringify(res.data)).toContain('`console_errors` is something a `read` step reads');
      const tools = await s.client.listTools();
      const description = tools.tools.find((t) => t.name === 'drive_page')?.description ?? '';
      // the three lists are alternatives of `read`, before its `expect`
      expect(description).toMatch(/\{read: \{text: T\}[^.]*\|\{console_errors: true\}\|\{network_errors: true\}\|\{other_origins: true\}, expect\?:/);
      expect(description).not.toMatch(/or, as lists so far,\s*\{console_errors: true\}/);
    } finally {
      await s.close();
    }
  });
});
