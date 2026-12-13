/**
 * W3SC-APPROVERSETUPSCREEN (w3 stranger round, 2026-12-12) — an approver signs in before the backend has an admin.
 *
 * A backend an AI coder makes has no admin account until someone signs in with the credential and makes one. The
 * skills tell the coder to put the person in the `approver` role and send them to `/_admin` with their own account.
 * That person was shown "Create your admin account", a form only the credential can use: it answered "Your sign-in
 * was rejected", and *Waiting for you* was unreachable. The setup step is now shown to the credential only.
 */
import { mount, q, settle, text, typeInto, unmount } from './dom';

import { h } from 'preact';

import { App } from '../../src/admin/app/App';
import { session } from '../../src/admin/app/api';

const answer = (status: number, json: unknown) => Promise.resolve(new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } }));
/** A new backend: the credential exists, no account has full access yet. */
const WHOAMI = { ok: true, readonly: false, backend: { id: 'b', name: 'Recipe comments', host: '127.0.0.1', port: 1 }, security: { devOpen: false, enforced: true, hasReadonlyTier: false }, firstRun: true, adminAccount: false, features: { workflows: true } };
const INBOX = { pages: [{ id: 'inbox', label: 'Waiting for you' }], collections: {} };

function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const headers = ((init && init.headers) || {}) as Record<string, string>;
  const p = new URL(String(input), 'http://127.0.0.1').pathname;
  if (p === '/_admin/login') return answer(200, { sessionToken: 'r:approver' });
  if (p === '/_admin/whoami') {
    if (headers['x-parse-session-token'] === 'r:approver') {
      return answer(200, { ...WHOAMI, person: { id: 'u1', username: null, email: 'owner@example.com', access: 'staff' }, office: INBOX });
    }
    if (headers.authorization === 'Bearer k3y') return answer(200, { ...WHOAMI, person: null, office: null });
    return answer(401, { error: 'Unauthorized' });
  }
  if (p === '/proposals') return answer(200, { proposals: [] });
  return answer(200, {});
}

const realFetch = globalThis.fetch;
beforeAll(() => {
  (globalThis as { fetch: typeof fetch }).fetch = fakeFetch as typeof fetch;
});
afterAll(() => {
  (globalThis as { fetch: typeof fetch }).fetch = realFetch;
});

let root: HTMLElement;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  session.set({ credential: null, whoami: null, readonly: false, features: {}, loginError: null, booting: false });
  root = mount(h(App, {}));
});
afterEach(() => unmount(root));

const submit = async () => {
  q<HTMLFormElement>(root, '#login-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(10);
};

describe('a backend with no admin account yet', () => {
  it('an approver who signs in with their own account gets their pages, not the setup step', async () => {
    typeInto(q<HTMLInputElement>(root, '#login-email'), 'owner@example.com');
    typeInto(q<HTMLInputElement>(root, '#login-password'), 'pw');
    await submit();
    expect(session.get().whoami?.person?.access).toBe('staff');
    const page = text(root);
    expect(page).not.toMatch(/Create your admin account/);
    expect(root.querySelector('#nav')).not.toBeNull();
    expect(text(q(root, '#nav'))).toMatch(/Waiting for you/);
    // The operator's notices are not theirs either.
    expect(page).not.toMatch(/has no admin/i);
  });

  it('the credential still gets the setup step first (the control)', async () => {
    q<HTMLElement>(root, '.login-alt .disclose-head').click();
    await settle();
    typeInto(q<HTMLInputElement>(root, '#login-token'), 'k3y');
    await settle();
    await submit();
    expect(session.get().whoami?.person).toBeNull();
    expect(text(root)).toMatch(/Create your admin account/);
    expect(root.querySelector('#nav')).toBeNull();
  });
});
