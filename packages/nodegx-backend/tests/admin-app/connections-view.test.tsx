/**
 * P141 AC8 — the dashboard's "Connected apps": who connected what, what it may do, and End, which needs the app's
 * name typed and then calls the revoke route. The routes themselves are graded over HTTP in `p141-mcp-sign-in.test.ts`.
 */
import { click, document, mount, settle, typeInto, unmount, until } from './dom';

import { ConnectionsSection } from '../../src/admin/app/views/connections';
import { ModalHost } from '../../src/admin/app/ui/modal';
import { session } from '../../src/admin/app/api';

const ROWS = [
  {
    id: 'c1',
    clientName: 'Claude',
    redirectHost: 'claude.ai',
    person: 'alice@example.test',
    scopes: ['mcp:read', 'mcp:functions'],
    createdAt: '2026-12-10T10:00:00.000Z',
    lastUsedAt: '2026-12-11T09:00:00.000Z',
    revokedAt: null,
    revokedWhy: null
  },
  {
    id: 'c2',
    clientName: 'Old Phone',
    redirectHost: 'claude.ai',
    person: 'bob@example.test',
    scopes: ['mcp:read'],
    createdAt: '2026-12-01T10:00:00.000Z',
    lastUsedAt: null,
    revokedAt: '2026-12-02T10:00:00.000Z',
    revokedWhy: 'refresh-reused'
  }
];

describe('Connected apps (P141 AC8)', () => {
  let calls: string[] = [];
  const realFetch = globalThis.fetch;

  beforeEach(() => {
    calls = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push(((init && init.method) || 'GET') + ' ' + url);
      const body: unknown = url === '/admin/connections' ? { results: ROWS } : url === '/admin/connections/c1/revoke' ? { revoked: true } : undefined;
      return { status: body ? 200 : 404, json: async () => body || { error: 'no such route' } } as Response;
    }) as typeof fetch;
    session.set({ credential: { kind: 'token', value: 't' }, readonly: false });
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('lists the live connection with its person and what it may do; the ended one only on request, with why', async () => {
    const root = mount(<ConnectionsSection />);
    await until(() => !!root.querySelector('table'), 'the table');
    const text = root.textContent || '';
    expect(text).toContain('Claude');
    expect(text).toContain('alice@example.test');
    expect(text).toContain('read');
    expect(text).toContain('run functions');
    expect(text).not.toContain('Old Phone');

    const show = Array.from(root.querySelectorAll('button')).find((b) => b.textContent === 'Show ended (1)');
    expect(show).toBeTruthy();
    click(show!);
    await settle(10);
    expect(root.textContent).toContain('Old Phone');
    expect(root.textContent).toContain('ended: a token was used twice');
    unmount(root);
  });

  it('End asks for the app’s name, then calls the revoke route once and reloads the list', async () => {
    const root = mount(
      <>
        <ModalHost />
        <ConnectionsSection />
      </>
    );
    await until(() => !!root.querySelector('table'), 'the table');
    const end = Array.from(root.querySelectorAll('td button')).find((b) => b.textContent === 'End');
    click(end!);
    await settle(10);

    const confirm = () => (Array.from(document.querySelectorAll('button')) as HTMLButtonElement[]).filter((b) => b.textContent === 'End' && !b.closest('td'));
    expect(confirm()).toHaveLength(1);
    expect((confirm()[0] as HTMLButtonElement).disabled).toBe(true);
    click(confirm()[0]);
    expect(calls).not.toContain('POST /admin/connections/c1/revoke');

    const input = document.querySelector('.modal input, dialog input, [role="dialog"] input') as HTMLInputElement;
    expect(input).toBeTruthy();
    typeInto(input, 'Claude');
    click(confirm()[0]);
    await settle(20);
    expect(calls.filter((c) => c === 'POST /admin/connections/c1/revoke')).toHaveLength(1);
    expect(calls.filter((c) => c === 'GET /admin/connections')).toHaveLength(2);
    unmount(root);
  });
});
