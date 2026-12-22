/**
 * P139 PIL-004 — *Waiting for you*: what the app proposes, for a person to approve, edit or reject before it acts
 * (the canon's "A person in the loop"). One card per proposal: what, why, the values, and three buttons. Decided
 * ones are one toggle away, with who decided and a link to the run the decision finished.
 *
 * Talks to the same routes as the kit, the MCP and plain code (`/proposals`), never an admin-only copy of them, so a
 * person in the `approver` role sees the same page once the dashboard admits them (nav.ts `roles`).
 */
import { useEffect, useState } from 'preact/hooks';

import { api } from '../api';
import { EmptyState } from '../composers';
import { when } from '../format';
import { href } from '../router';
import { askedWords, changedValues, decisionWords, editableNames, InboxProposal, outcomeWords, valueWords, whoDecides } from '../inbox';
import { Btn, Chip, Dialog, Field, Gap, Hint, Page, Row, Sub, WriteBtn, fail, openModal, toast } from '../ui';
import type { ViewProps } from './index';

type Shown = 'waiting' | 'all';

export function InboxView({ params }: ViewProps) {
  // P144 CHA-005: `#/inbox/<id>`, the link an assistant hands over, opens that one request.
  const one = params[0];
  const [shown, setShown] = useState<Shown>('waiting');
  const [proposals, setProposals] = useState<InboxProposal[] | null>(null);

  const [problem, setProblem] = useState<string | null>(null);

  function load() {
    setProblem(null);
    if (one) {
      api<{ proposal: InboxProposal }>('GET', '/proposals/' + encodeURIComponent(one))
        .then((d) => setProposals([d.proposal]))
        .catch((e) => {
          setProposals([]);
          setProblem((e as Error).message);
        });
      return;
    }
    api<{ proposals: InboxProposal[] }>('GET', '/proposals?status=' + shown)
      .then((d) => setProposals(d.proposals || []))
      .catch(fail);
  }
  useEffect(() => {
    setProposals(null);
    load();
  }, [shown, one]);

  function decide(p: InboxProposal, body: Record<string, unknown>, said: string, close?: () => void) {
    api<{ proposal: InboxProposal; run: { status?: string; error?: string } | null }>('POST', '/proposals/' + encodeURIComponent(p.id) + '/decide', body)
      .then((r) => {
        if (close) close();
        if (r.proposal.resumeError) toast(said + ', but it was not carried out: ' + r.proposal.resumeError, 'bad');
        else if (r.run && r.run.status === 'error') toast(said + '. The rest of the workflow ran and failed: ' + (r.run.error || ''), 'bad');
        else toast(said + '.', 'ok');
        load();
      })
      .catch(fail);
  }

  function edit(p: InboxProposal) {
    openModal((close) => <EditDialog proposal={p} close={close} onSend={(values, note) => decide(p, { decision: 'edit', values, ...(note ? { note } : {}) }, 'Edited and approved', close)} />);
  }

  function reject(p: InboxProposal) {
    openModal((close) => <RejectDialog proposal={p} close={close} onSend={(note) => decide(p, { decision: 'reject', ...(note ? { note } : {}) }, 'Rejected', close)} />);
  }

  const waiting = (proposals || []).filter((p) => p.status === 'waiting');

  return (
    <Page
      title="Waiting for you"
      subtitle="What the app proposes to do. Nothing happens until a person approves it here; approve it as it is, change a value first, or reject it."
    >
      {one ? (
        <Row>
          <a href={href('inbox')}>See everything that is waiting</a>
        </Row>
      ) : (
        <Row>
          <Btn kind={shown === 'waiting' ? 'primary' : undefined} onClick={() => setShown('waiting')}>
            {'Waiting' + (proposals && shown === 'waiting' ? ' (' + waiting.length + ')' : '')}
          </Btn>
          <Btn kind={shown === 'all' ? 'primary' : undefined} onClick={() => setShown('all')}>
            Decided too
          </Btn>
        </Row>
      )}
      <Gap />
      {proposals === null ? (
        <Hint>Loading…</Hint>
      ) : problem ? (
        <EmptyState icon="?">{problem}</EmptyState>
      ) : proposals.length === 0 ? (
        <EmptyState icon="✓">
          {shown === 'waiting'
            ? 'Nothing is waiting. When a workflow proposes something (a Propose step), it waits here for a person.'
            : 'No proposals yet.'}
        </EmptyState>
      ) : (
        proposals.map((p) => (
          <div class="card" key={p.id} data-proposal={p.id}>
            <Row>
              <b>{p.title}</b>
              {p.status === 'waiting' ? <Chip kind="warn">waiting</Chip> : <Chip kind={p.status === 'approved' ? 'ok' : 'bad'}>{p.status}</Chip>}
              {p.test ? <Chip title="A test run from an editor proposed this">test</Chip> : null}
            </Row>
            {askedWords(p) ? <Sub>{askedWords(p)}</Sub> : null}
            {p.reason ? <Sub>{p.reason}</Sub> : null}
            <table class="kv">
              <tbody>
                {Object.keys(p.values).map((name) => (
                  <tr key={name}>
                    <th>{name}</th>
                    <td>{valueWords((p.decision?.values ?? p.values)[name])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Row>
              <Hint>
                {p.workflowName + ' · ' + when(p.createdAt)}
                {p.executionId ? (
                  <>
                    {' · '}
                    <a href={href('runs', p.executionId)}>the run that proposed</a>
                  </>
                ) : null}
                {p.resumedExecutionId ? (
                  <>
                    {' · '}
                    <a href={href('runs', p.resumedExecutionId)}>the run that finished it</a>
                  </>
                ) : null}
              </Hint>
            </Row>
            {p.status === 'waiting' && p.asked ? (
              <Sub>{'You asked for this. ' + whoDecides(p) + ' to decide.'}</Sub>
            ) : p.status === 'waiting' ? (
              <Row>
                <WriteBtn kind="primary" onClick={() => decide(p, { decision: 'approve' }, 'Approved')}>
                  Approve
                </WriteBtn>
                {editableNames(p).length ? <WriteBtn onClick={() => edit(p)}>Edit…</WriteBtn> : null}
                <WriteBtn kind="danger" onClick={() => reject(p)}>
                  Reject…
                </WriteBtn>
                <Hint>{whoDecides(p)}</Hint>
              </Row>
            ) : (
              <Sub>
                {decisionWords(p, () => null) + (p.decision ? ', ' + when(p.decision.decidedAt) : '') + (p.decision?.note ? ': “' + p.decision.note + '”' : '')}
                {outcomeWords(p, when) ? '. ' + outcomeWords(p, when) : ''}
              </Sub>
            )}
          </div>
        ))
      )}
    </Page>
  );
}

function EditDialog({ proposal, close, onSend }: { proposal: InboxProposal; close: () => void; onSend: (values: Record<string, unknown>, note: string) => void }) {
  const names = editableNames(proposal);
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(names.map((n) => [n, valueWords(proposal.values[n])])));
  const [note, setNote] = useState('');
  let problem: string | null = null;
  let changed: Record<string, unknown> = {};
  try {
    changed = changedValues(proposal, texts);
  } catch (e) {
    problem = (e as Error).message;
  }
  const ready = !problem && Object.keys(changed).length > 0;
  return (
    <Dialog
      title={'Edit: ' + proposal.title}
      actions={
        <>
          <Btn onClick={close}>Cancel</Btn>
          <Btn kind="primary" disabled={!ready} onClick={() => onSend(changed, note.trim())}>
            Approve with these values
          </Btn>
        </>
      }
    >
      {names.map((name) => (
        <Field label={name} key={name}>
          <input type="text" aria-label={name} value={texts[name]} onInput={(e) => setTexts({ ...texts, [name]: (e.currentTarget as HTMLInputElement).value })} />
        </Field>
      ))}
      <Field label="Note (optional)">
        <input type="text" aria-label="Note" value={note} onInput={(e) => setNote((e.currentTarget as HTMLInputElement).value)} />
      </Field>
      {problem ? <Sub>{problem}</Sub> : !ready ? <Hint>Change a value to approve with it, or close this and approve as it is.</Hint> : null}
    </Dialog>
  );
}

function RejectDialog({ proposal, close, onSend }: { proposal: InboxProposal; close: () => void; onSend: (note: string) => void }) {
  const [note, setNote] = useState('');
  return (
    <Dialog
      title={'Reject: ' + proposal.title}
      actions={
        <>
          <Btn onClick={close}>Cancel</Btn>
          <Btn kind="danger" onClick={() => onSend(note.trim())}>
            Reject
          </Btn>
        </>
      }
    >
      <Sub>Nothing the workflow would do after approval will happen. It takes its “if rejected” path instead, if it has one.</Sub>
      <Field label="Why (optional, kept with the decision)">
        <input type="text" aria-label="Why" value={note} onInput={(e) => setNote((e.currentTarget as HTMLInputElement).value)} />
      </Field>
    </Dialog>
  );
}
