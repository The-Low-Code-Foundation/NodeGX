/**
 * P141 — Connected apps: the MCP clients (Claude on the web, on a phone, a custom connector) that people connected to
 * their own account on this backend by signing in, shown on the API keys page because they are the other way in to
 * `/mcp`. Each row: the app as the person saw it on the consent page (its name and the host it returns to), whose
 * account, what it may do, when it was last used. "End" stops it at once: the app's next call is refused and it asks
 * the person to connect again.
 *
 * Its own file so the keys page carries one import and one line for it.
 */
import { useEffect, useState } from 'preact/hooks';

import { api, encode } from '../api';
import { EmptyState } from '../composers';
import { ago, when } from '../format';
import { ActionCell, Btn, Chip, Gap, Hint, Row, Table, WriteBtn, confirmDestructive, fail, toast } from '../ui';

interface Connection {
  id: string;
  clientName: string;
  redirectHost: string;
  person: string | null;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  revokedWhy: string | null;
}

/** The consent page's words for each scope, short. */
const SCOPE_LABEL: Record<string, string> = {
  'mcp:read': 'read',
  'mcp:write': 'add and change',
  'mcp:functions': 'run functions'
};

const ENDED_BY: Record<string, string> = {
  'revoked-by-admin': 'ended here',
  'revoked-by-person': 'ended by the person',
  'revoked-by-client': 'disconnected by the app',
  'refresh-reused': 'ended: a token was used twice',
  'code-reused': 'ended: a sign-in code was used twice'
};

export function ConnectionsSection() {
  const [rows, setRows] = useState<Connection[] | null>(null);
  const [showEnded, setShowEnded] = useState(false);

  function load() {
    api<{ results?: Connection[] }>('GET', '/admin/connections')
      .then((d) => setRows(d.results || []))
      .catch(fail);
  }
  useEffect(load, []);

  function end(c: Connection) {
    confirmDestructive(
      'End this connection',
      `${c.clientName} stops working for ${c.person || 'this person'} immediately. They can connect it again by signing in.`,
      c.clientName,
      () => {
        api('POST', '/admin/connections/' + encode(c.id) + '/revoke')
          .then(() => {
            toast('Connection ended.', 'ok');
            load();
          })
          .catch(fail);
      },
      'End'
    );
  }

  const live = (rows || []).filter((r) => !r.revokedAt);
  const shown = showEnded ? rows || [] : live;
  const ended = (rows || []).length - live.length;

  return (
    <div class="connections">
      <h2>Connected apps</h2>
      <p class="sub">
        Apps a person connected to their own account by signing in, such as Claude on the web or on a phone. Each can do only what
        that person may do here, and only what they allowed.
      </p>
      <Row>
        <Btn onClick={load}>Refresh</Btn>
        {ended ? <Btn onClick={() => setShowEnded(!showEnded)}>{showEnded ? 'Hide ended' : `Show ended (${ended})`}</Btn> : null}
      </Row>
      <Gap />
      {rows ? (
        <Table
          columns={['App', 'Person', 'May', 'Last used', 'Connected', 'Status', '']}
          rows={shown}
          empty={
            <EmptyState icon="🔌">
              No app is connected yet. A person connects one from the app itself: in Claude, Settings → Connectors → add this backend's
              address followed by /mcp.
            </EmptyState>
          }
          renderRow={(c) => (
            <tr key={c.id} class={c.revokedAt ? 'revoked' : ''}>
              <td>
                {c.clientName}
                <br />
                <Hint>returns to {c.redirectHost}</Hint>
              </td>
              <td>{c.person || <Hint>a person who is gone</Hint>}</td>
              <td>
                {c.scopes.map((s) => (
                  <Chip key={s} kind="accent">
                    {SCOPE_LABEL[s] || s}
                  </Chip>
                ))}
              </td>
              <td title={when(c.lastUsedAt)}>{ago(c.lastUsedAt)}</td>
              <td>{when(c.createdAt)}</td>
              <td>{c.revokedAt ? <Chip kind="bad">{ENDED_BY[c.revokedWhy || ''] || 'ended'}</Chip> : <Chip kind="ok">active</Chip>}</td>
              <ActionCell>
                {c.revokedAt ? null : (
                  <WriteBtn tiny kind="danger" onClick={() => end(c)}>
                    End
                  </WriteBtn>
                )}
              </ActionCell>
            </tr>
          )}
        />
      ) : null}
    </div>
  );
}
