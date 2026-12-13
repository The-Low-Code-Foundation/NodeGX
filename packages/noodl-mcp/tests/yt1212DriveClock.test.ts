/**
 * YT1212-NOCLOCK (YouTube series ep 1, 2026-12-12): the habit tracker's day chips worked out their dates once, as the
 * page mounted. The fixed app re-reads the date, but its notes still said "Not tested across a real midnight",
 * because no drive_page step could make a page's clock jump. `clock` sets it (and moves it on), before the page first
 * loads when it leads the list, and across reloads.
 *
 * The first block needs no browser. The second renders a copy of `templates/bot-garden` and needs the viewer bundle
 * and a Chrome; it SKIPS without them (the harness's own prerequisite check).
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { call, connect, copyFixture, type TestSession } from './helpers';
import type { DrivePagePayload } from '../src/render';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const harness = require('../../../scripts/devtools/render-report.js');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { resolveTemplateCopy } = require('../../../scripts/library/resolve-template-kits.js');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { checkStep, VERBS } = require('../../../scripts/devtools/drive-steps.js');

const GARDEN = path.join(__dirname, '..', '..', '..', 'templates', 'bot-garden');
const ready = fs.existsSync(GARDEN) && harness.checkPrerequisites(GARDEN).ok === true;
const describeOrSkip = ready ? describe : describe.skip;

const refusal = (step: unknown): string => {
  try {
    checkStep(step, 3);
    return '';
  } catch (error) {
    return (error as Error).message;
  }
};

describe('YT1212-NOCLOCK — the clock step, its shape (no browser)', () => {
  it('the door names it: drive_page\'s description says what `clock` takes and when it applies', async () => {
    const s = await connect(copyFixture());
    try {
      await call(s, 'find_tools', { group: 'explore' });
      const description = (await s.client.listTools()).tools.find((t) => t.name === 'drive_page')?.description ?? '';
      expect(description).toContain('{clock: "2026-12-31T23:59:50"} or {clock: {advance_ms}}');
      expect(description).toContain('put it first to set it before the app mounts');
    } finally {
      await s.close();
    }
  });

  it('🔴 `clock` is a verb: a date and time, or { advance_ms }', () => {
    expect(VERBS).toContain('clock');
    expect(refusal({ clock: '2031-03-04T23:59:50' })).toBe('');
    expect(refusal({ clock: { advance_ms: 86_400_000 } })).toBe('');
  });

  it('anything else is refused by number before a browser starts, saying what it takes', () => {
    for (const bad of ['tomorrow', 42, { advance: 5 }, null, true]) {
      expect({ bad, said: refusal({ clock: bad }) }).toEqual({ bad, said: expect.stringMatching(/^Step 3: clock takes a date and time \("2026-12-31T23:59:50", local unless it names a zone\) or \{ advance_ms: n \}; got /) });
    }
  });
});

async function drive(session: TestSession, steps: unknown[]): Promise<DrivePagePayload> {
  const res = (await session.client.callTool({ name: 'drive_page', arguments: { steps } })) as { isError?: boolean; content: Array<{ text?: string }> };
  if (res.isError) throw new Error(`drive_page refused: ${res.content[0]?.text}`);
  return JSON.parse(res.content[1]?.text ?? '{}') as DrivePagePayload;
}

const DAY = '[new Date().getFullYear(), new Date().getMonth() + 1, new Date().getDate()].join("-")';

describeOrSkip('YT1212-NOCLOCK — drive_page moves the page clock (browser)', () => {
  let session: TestSession;
  let projectDir: string;

  beforeAll(async () => {
    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt1212-clock-'));
    fs.cpSync(GARDEN, projectDir, { recursive: true });
    resolveTemplateCopy(projectDir);
    session = await connect(projectDir, false);
    await call(session, 'find_tools', { group: 'explore' });
  }, 60_000);

  afterAll(async () => {
    await session?.close();
    if (projectDir) fs.rmSync(projectDir, { recursive: true, force: true });
  });

  it('🔴 a clock set mid-run is the time the page reads from then on (control: the real year before it)', async () => {
    const ran = await drive(session, [
      { read: { expression: 'new Date().getFullYear()' }, expect: new Date().getFullYear() },
      { clock: '2031-03-04T12:00:00' },
      { read: { expression: DAY }, expect: '2031-3-4' },
      { read: { expression: 'Math.abs(Date.now() - new Date(2031, 2, 4, 12, 0, 0).getTime()) < 60000' }, expect: true },
      // a date built from arguments is not moved, and the page's own checks on dates still hold
      { read: { expression: '[new Date(2020, 0, 1).getFullYear(), new Date() instanceof Date, typeof Date(), Date.parse("2020-01-01T00:00:00Z")].join(",")' }, expect: '2020,true,string,1577836800000' }
    ]);
    expect(ran.steps.filter((s) => !s.ok)).toEqual([]);
    expect(String((ran.steps[1] as { value?: unknown }).value)).toContain('2031');
  }, 120_000);

  it('🔴 it runs on across midnight, moves on by advance_ms, and a reload keeps it', async () => {
    const ran = await drive(session, [
      { clock: '2031-03-04T23:59:58' },
      { read: { expression: 'new Date().getFullYear()' }, expect: 2031 },
      // the day changes on its own, two seconds (and one page load) later
      { wait_for: { expression: `${DAY} === "2031-3-5"` }, timeout_ms: 8000 },
      { clock: { advance_ms: 2 * 86_400_000 } },
      { read: { expression: DAY }, expect: '2031-3-7' },
      { reload: true },
      { read: { expression: DAY }, expect: '2031-3-7' }
    ]);
    expect(ran.steps.filter((s) => !s.ok)).toEqual([]);
    // leading the list, it was set before the page first loaded
    expect((ran.steps[0] as { before_boot?: boolean }).before_boot).toBe(true);
    expect((ran.steps[3] as { before_boot?: boolean }).before_boot).toBeUndefined();
  }, 120_000);
});
