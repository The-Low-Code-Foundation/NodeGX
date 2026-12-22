/**
 * P139 PIL-004 — *Waiting for you*, the dashboard's inbox: its words, its edit form, and the calls its buttons make
 * (the same `/proposals` routes the kit, the MCP and plain code use; tests/p139-pil-propose-and-decide.test.ts
 * grades what those routes do).
 */
import { click, mount, q, qa, settle, text, typeInto, unmount } from './dom';

import { InboxView } from '../../src/admin/app/views/inbox';
import { askedWords, changedValues, decisionWords, editableNames, outcomeWords, readBack, valueWords, whoDecides } from '../../src/admin/app/inbox';
import type { InboxProposal } from '../../src/admin/app/inbox';
import { NAV } from '../../src/admin/app/nav';
import { findView } from '../../src/admin/app/views';
import { session } from '../../src/admin/app/api';
import { ModalHost } from '../../src/admin/app/ui/modal';

const P: InboxProposal = {
  id: 'p1',
  status: 'waiting',
  title: 'Email the reminder',
  reason: 'The appointment is tomorrow',
  values: { to: 'patel@example.com', date: '2026-12-12', count: 3, urgent: false },
  deciders: ['approver'],
  editable: ['date', 'count', 'urgent'],
  workflowId: 'remind',
  workflowName: 'Send a reminder',
  stepId: 'ask',
  executionId: 'e1',
  createdAt: '2026-12-11T10:00:00.000Z'
};

describe('the inbox words (PIL-004)', () => {
  it('reads an edited field back in the type it was proposed in, and refuses one that is not', () => {
    expect(readBack('count', '4', 3)).toBe(4);
    expect(() => readBack('count', 'four', 3)).toThrow('"count" was a number; "four" is not one.');
    expect(readBack('urgent', 'yes', false)).toBe(true);
    expect(() => readBack('urgent', 'maybe', false)).toThrow('true or false');
    expect(readBack('tags', '["a"]', ['b'])).toEqual(['a']);
    expect(readBack('date', '2026-12-13', '2026-12-12')).toBe('2026-12-13');
  });

  it('sends only what changed, and only what may change', () => {
    const texts = { to: 'evil@example.com', date: '2026-12-13', count: '3', urgent: 'false' };
    expect(changedValues(P, texts)).toEqual({ date: '2026-12-13' });
    expect(editableNames({ ...P, editable: undefined })).toEqual(['to', 'date', 'count', 'urgent']);
    expect(valueWords({ a: 1 })).toBe('{"a":1}');
  });

  it('says who it waits for, and who decided', () => {
    expect(whoDecides(P)).toBe('Waiting for someone in the role “approver”');
    expect(whoDecides({ ...P, deciders: ['approver', 'owner'] })).toBe('Waiting for someone in the role “approver” or “owner”');
    const decided: InboxProposal = {
      ...P,
      status: 'approved',
      decision: { decision: 'approved', edited: true, decidedBy: { kind: 'user', userId: 'u1' }, decidedAt: '2026-12-11T11:00:00.000Z' }
    };
    expect(decisionWords(decided, (id) => (id === 'u1' ? 'ann' : null))).toBe('Edited and approved by ann');
    expect(decisionWords({ ...decided, decision: { ...decided.decision!, decision: 'rejected', decidedBy: { kind: 'admin' } } }, () => null)).toBe(
      'Rejected by the admin credential'
    );
  });

  it('names who asked and who decided as they were called then, and says what came of it (P144 CHA-005)', () => {
    expect(askedWords(P)).toBe('');
    expect(askedWords({ ...P, askedBy: { userId: 'u9', name: 'ada' } })).toBe('Asked for by ada');
    expect(askedWords({ ...P, askedBy: { name: 'ada', through: { kind: 'key', name: 'laptop' } } })).toBe('Asked for by ada, through the key “laptop”');
    const by = (decidedBy: Record<string, unknown>) =>
      ({ ...P, status: 'approved', decision: { decision: 'approved', edited: false, decidedBy, decidedAt: '2026-12-11T11:00:00.000Z' } }) as InboxProposal;
    expect(decisionWords(by({ kind: 'user', userId: 'u1', name: 'bo' }), () => 'bo-renamed')).toBe('Approved by bo');
    expect(decisionWords(by({ kind: 'user', userId: 'u1', name: 'bo', through: { kind: 'key', name: 'bot' } }), () => null)).toBe('Approved by bo, through the key “bot”');
    const say = (extra: Partial<InboxProposal>) => outcomeWords({ ...P, status: 'approved', ...extra }, (i) => i);
    expect(say({ outcome: { status: 'done' } })).toBe('');
    expect(say({ outcome: { status: 'failed', said: 'Permission denied' } })).toBe('It was not finished: Permission denied');
    expect(say({ resumeError: 'The account was closed.', outcome: { status: 'failed', said: 'The account was closed.' } })).toBe('It was not carried out: The account was closed.');
  });

  it('is in the nav, declares the approver role as who it is for, and is served where workflows are', () => {
    const entry = NAV.flatMap((g) => g.entries).find((e) => e.id === 'inbox');
    expect(entry).toMatchObject({ label: 'Waiting for you', feature: 'workflows', page: 'inbox' });
    expect(findView('inbox')?.feature).toBe('workflows');
  });
});

describe('the inbox page (PIL-004, AC6)', () => {
  async function page(proposals: InboxProposal[], params: string[] = []) {
    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push((init && init.method) + ' ' + url + (init && init.body ? ' ' + init.body : ''));
      const body: unknown = url.startsWith('/proposals?')
        ? { proposals }
        : url.startsWith('/proposals/') && !url.endsWith('/decide')
          ? proposals.length && url.endsWith('/' + proposals[0].id)
            ? { proposal: proposals[0] }
            : undefined
          : url.endsWith('/decide')
          ? { proposal: { ...proposals[0], status: 'approved' }, run: { status: 'success' } }
          : undefined;
      return { status: body ? 200 : 404, json: async () => body || { error: 'no such route' } } as Response;
    }) as typeof fetch;
    session.set({ credential: { kind: 'token', value: 't' }, readonly: false });
    const root = mount(
      <>
        <ModalHost />
        <InboxView params={params} />
      </>
    );
    for (let i = 0; i < 20 && !root.querySelector('.card, .empty-state'); i++) await settle(20);
    return { root, calls, done: () => (unmount(root), (globalThis.fetch = realFetch)) };
  }

  it('lists what waits, with its values, and Approve sends the decision', async () => {
    const { root, calls, done } = await page([P]);
    expect(calls[0]).toBe('GET /proposals?status=waiting');
    const card = q(root, '[data-proposal="p1"]');
    expect(text(card)).toContain('Email the reminder');
    expect(text(card)).toContain('The appointment is tomorrow');
    expect(text(card)).toContain('patel@example.com');
    expect(text(card)).toContain('Waiting for someone in the role “approver”');
    click(qa<HTMLButtonElement>(card, 'button').find((b) => text(b).trim() === 'Approve')!);
    await settle(20);
    expect(calls).toContain('POST /proposals/p1/decide {"decision":"approve"}');
    done();
  });

  it('Edit opens the editable values only, sends what changed, typed, and refuses until something did', async () => {
    const { root, calls, done } = await page([P]);
    click(qa<HTMLButtonElement>(q(root, '[data-proposal="p1"]'), 'button').find((b) => text(b).trim() === 'Edit…')!);
    await settle(10);
    const modal = q(root, '.modal');
    expect(qa(modal, 'input').map((i) => i.getAttribute('aria-label'))).toEqual(['date', 'count', 'urgent', 'Note']);
    const go = qa<HTMLButtonElement>(modal, 'button').find((b) => text(b).trim() === 'Approve with these values')!;
    expect(go.disabled).toBe(true);
    typeInto(q<HTMLInputElement>(modal, 'input[aria-label="count"]'), '5');
    await settle(10);
    expect(go.disabled).toBe(false);
    click(go);
    await settle(20);
    expect(calls).toContain('POST /proposals/p1/decide {"decision":"edit","values":{"count":5}}');
    done();
  });

  it('Reject sends the reason with the decision', async () => {
    const { root, calls, done } = await page([P]);
    click(qa<HTMLButtonElement>(q(root, '[data-proposal="p1"]'), 'button').find((b) => text(b).trim() === 'Reject…')!);
    await settle(10);
    const modal = q(root, '.modal');
    typeInto(q<HTMLInputElement>(modal, 'input[aria-label="Why"]'), 'Wrong address');
    click(qa<HTMLButtonElement>(modal, 'button').find((b) => text(b).trim() === 'Reject')!);
    await settle(20);
    expect(calls).toContain('POST /proposals/p1/decide {"decision":"reject","note":"Wrong address"}');
    done();
  });

  // P144 CHA-005
  it('the link from a chat opens that one request, and says who asked through what', async () => {
    const { root, calls, done } = await page([{ ...P, askedBy: { userId: 'u9', name: 'ada', through: { kind: 'assistant', name: 'Claude' } } }], ['p1']);
    expect(calls).toEqual(['GET /proposals/p1']);
    expect(qa(root, '[data-proposal]').length).toBe(1);
    expect(text(root)).toContain('Asked for by ada, through an app calling itself “Claude”');
    expect(q<HTMLAnchorElement>(root, 'a[href="#/inbox"]').textContent).toBe('See everything that is waiting');
    expect(qa(root, 'button').some((b) => text(b).trim() === 'Approve')).toBe(true);
    done();
  });

  it('a link to a request that is not there says so', async () => {
    const { root, done } = await page([], ['gone']);
    expect(text(q(root, '.empty-state'))).toContain('no such route');
    done();
  });

  it('whoever asked and does not decide sees how it stands, and no button', async () => {
    const { root, done } = await page([{ ...P, values: {}, reason: undefined, executionId: undefined as unknown as string, asked: true }], ['p1']);
    expect(text(q(root, '[data-proposal="p1"]'))).toContain('You asked for this. Waiting for someone in the role “approver” to decide.');
    expect(qa(root, 'button').some((b) => /Approve|Edit|Reject/.test(text(b)))).toBe(false);
    done();
  });

  it('(control) nothing waiting: the page says so, and offers no button that decides', async () => {
    const { root, done } = await page([]);
    expect(text(q(root, '.empty-state'))).toContain('Nothing is waiting');
    expect(qa(root, 'button').some((b) => text(b).trim() === 'Approve')).toBe(false);
    done();
  });
});
