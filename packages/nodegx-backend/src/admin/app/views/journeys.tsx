/**
 * Journeys — "Where people get stuck" (phase 137 §3.6, slice 1; R10 names the heading and the nav word).
 *
 * One screen, read-only apart from saving funnels, made from `GET /admin/analytics` (the same answer the
 * `where_do_people_get_stuck` MCP tool reads, so the screen and the agent never disagree):
 *
 *   1. the sentence the agent would say;
 *   2. your funnel: each step, its calls, how they ended, and "most people stop here";
 *   3. why they were refused: the top reasons, for the selected step or for every function;
 *   4. sign-in trouble; 5. errors; 6. refused by a rule.
 *
 * Every number arrives already guarded: a count met by fewer than 5 visits is `null` with `fewerThan`, and is shown
 * in those words, never as a number, and a hidden reason arrives without its text. Plain words, no charts library:
 * the bars are widths.
 *
 * Who may open it: the server's `admin` access today (every analytics route is `{ kind: 'admin' }`). The page itself
 * declares {@link JOURNEYS_PAGE_ACCESS} for the dashboard's per-role pages (lane 9's staff back office) to read.
 */
import { useEffect, useState } from 'preact/hooks';

import { api, encode, useSession } from '../api';
import { Btn, Card, Chip, Dialog, Field, Gap, Hint, Page, Row, Sub, Table, fail, openModal, toast } from '../ui';
import type { ViewProps } from './index';

/**
 * What this page shows and who it is for, declared here rather than hard-coded elsewhere: aggregate counts only (no
 * person), read by whoever runs the app. A role that may read the app's numbers may read this page.
 */
export const JOURNEYS_PAGE_ACCESS = { reads: ['admin/analytics', 'admin/analytics/funnels'], writes: ['admin/analytics/funnels'], shows: 'aggregates' } as const;

export interface Served {
  count: number | null;
  fewerThan?: number;
  [k: string]: unknown;
}

export interface FunnelStep {
  fn: string;
  tried: Served;
  ok: Served;
  refused: Served;
  failed: Served;
  reasons: Served[];
}

export interface JourneysData {
  since: string;
  days: number;
  minVisits: number;
  functions: Served[];
  refusals: Served[];
  functionErrors: Served[];
  signIn: Served[];
  signUp: Served[];
  rules: Served[];
  serverErrors: Served[];
  functionNames: string[];
  funnels: Array<{ id: string; name: string; steps: string[] }>;
  funnel: null | { id: string; name: string; linked: boolean; mostStopAt: number | null; steps: FunnelStep[] };
  sentence: string;
  caveats: string[];
  counting: { cap: number | null; stoppedAt: number | null; dropped: number };
}

/** A served count in words: the number, or "fewer than 5". */
export function countWords(row: Served | undefined): string {
  if (!row) return '0';
  return row.count === null ? `fewer than ${row.fewerThan ?? 5}` : String(row.count);
}

/** A bar's width (0–100) for a served count against the step's "tried": a hidden count draws no bar. */
export function barWidth(row: Served, of: Served): number {
  if (row.count === null || of.count === null || !of.count) return 0;
  return Math.round((row.count / of.count) * 100);
}

const SIGNIN_WORDS: Record<string, string> = {
  wrong_details: 'wrong email or password (an unknown account counts here too, so the number never says who has one)',
  disabled: 'account switched off',
  not_verified: 'email not confirmed yet'
};

/** The words for one reason row, including the merged "other" row. */
export function reasonWords(r: Served): string {
  if (r.other) {
    const n = Number(r.groups) || 1;
    return `${n} other reason${n === 1 ? '' : 's'}, each met by fewer than ${r.fewerThan ?? 5} visits (not shown, so no one can be picked out)`;
  }
  return String(r.reason);
}

const RANGES = [7, 30, 90];

export function JourneysView(_props: ViewProps) {
  const { readonly } = useSession();
  const [days, setDays] = useState(30);
  const [funnelId, setFunnelId] = useState<string>('');
  const [data, setData] = useState<JourneysData | null>(null);
  const [step, setStep] = useState<string | null>(null);

  function load() {
    const qs = 'days=' + days + (funnelId ? '&funnel=' + encode(funnelId) : '');
    api<JourneysData>('GET', '/admin/analytics?' + qs)
      .then((d) => {
        setData(d);
        if (!funnelId && d.funnel) setFunnelId(d.funnel.id);
      })
      .catch(fail);
  }
  useEffect(load, [days, funnelId]);

  function newFunnel() {
    if (!data) return;
    openModal((close) => <FunnelEditor names={data.functionNames} onClose={close} onSaved={(id) => { close(); setFunnelId(id); load(); }} />);
  }

  function removeFunnel() {
    if (!data || !data.funnel) return;
    const id = data.funnel.id;
    api('DELETE', '/admin/analytics/funnels/' + encode(id))
      .then(() => {
        toast('Funnel deleted.', 'ok');
        setFunnelId('');
        setStep(null);
        load();
      })
      .catch(fail);
  }

  if (!data) return <Page title="Where people get stuck" subtitle="Loading…" />;
  const f = data.funnel;
  const reasons = step ? data.refusals.filter((r) => r.fn === step) : data.refusals;

  return (
    <Page
      title="Where people get stuck"
      subtitle={`From your backend's own signals over the last ${data.days} days (since ${data.since}): your functions' answers, sign-ins and refusals. No visitor's screen is recorded, and nobody is named.`}
    >
      <Card>
        <Row>
          <b>In one sentence</b>
          <span style="flex:1" />
          <label class="hint">
            Range{' '}
            <select aria-label="Range" value={String(days)} onChange={(e) => setDays(parseInt((e.currentTarget as HTMLSelectElement).value, 10))}>
              {RANGES.map((n) => (
                <option value={String(n)}>{'last ' + n + ' days'}</option>
              ))}
            </select>
          </label>
        </Row>
        <p data-sentence style="font-size:15px;margin:8px 0 0">{data.sentence}</p>
      </Card>
      <Gap />

      <h2>Your funnel</h2>
      <Row>
        {data.funnels.length ? (
          <select aria-label="Funnel" value={f ? f.id : ''} onChange={(e) => { setStep(null); setFunnelId((e.currentTarget as HTMLSelectElement).value); }}>
            {data.funnels.map((x) => (
              <option value={x.id}>{x.name}</option>
            ))}
          </select>
        ) : null}
        {readonly ? null : (
          <Btn onClick={newFunnel} disabled={data.functionNames.length < 2}>
            New funnel
          </Btn>
        )}
        {readonly || !f ? null : (
          <Btn kind="danger" onClick={removeFunnel}>
            Delete this funnel
          </Btn>
        )}
      </Row>
      {f ? (
        <div>
          <Table
            columns={['Step', 'Calls', 'Got through', 'Refused', 'Failed', '']}
            rows={f.steps}
            renderRow={(s, i) => (
              <tr data-step={s.fn} class={step === s.fn ? 'hit' : ''} style="cursor:pointer" onClick={() => setStep(step === s.fn ? null : s.fn)}>
                <td>
                  <b>{i + 1 + '. ' + s.fn}</b>
                  <div style="display:flex;height:6px;margin-top:6px;width:220px;background:var(--bg-3);border-radius:3px;overflow:hidden">
                    <span style={'width:' + barWidth(s.ok, s.tried) + '%;background:var(--success-fill)'} />
                    <span style={'width:' + barWidth(s.refused, s.tried) + '%;background:var(--warning-fill)'} />
                    <span style={'width:' + barWidth(s.failed, s.tried) + '%;background:var(--danger-fill)'} />
                  </div>
                </td>
                <td>{countWords(s.tried)}</td>
                <td>{countWords(s.ok)}</td>
                <td>{countWords(s.refused)}</td>
                <td>{countWords(s.failed)}</td>
                <td>{f.mostStopAt === i ? <Chip kind="warn">most people stop here</Chip> : null}</td>
              </tr>
            )}
          />
          {data.caveats.map((c) => (
            <Sub>{c}</Sub>
          ))}
        </div>
      ) : (
        <Sub>
          No funnel yet. A funnel is the functions a person calls in order to finish something, such as placeOrder then followOrder. Make one from the
          functions your app has answered.
        </Sub>
      )}
      <Gap />

      <h2>{step ? `Why they were refused at ${step}` : 'Why they were refused'}</h2>
      {step ? (
        <Btn tiny onClick={() => setStep(null)}>
          Show every function
        </Btn>
      ) : null}
      <Table
        columns={['Function', 'What it said', 'Calls']}
        rows={reasons}
        empty={<div class="empty">No refusal in this range.</div>}
        renderRow={(r) => (
          <tr data-reason>
            <td>{String(r.fn)}</td>
            <td>{r.other ? <Hint>{reasonWords(r)}</Hint> : reasonWords(r)}</td>
            <td>{countWords(r)}</td>
          </tr>
        )}
      />
      <Gap />

      <h2>Sign-in trouble</h2>
      <Table
        columns={['What happened', 'Times']}
        rows={[...data.signIn.map((r) => ({ words: 'Sign-in refused: ' + (SIGNIN_WORDS[String(r.why)] || String(r.why)), row: r })), ...data.signUp.map((r) => ({ words: 'Sign-up ' + (r.outcome === 'ok' ? 'succeeded' : 'refused'), row: r }))]}
        empty={<div class="empty">No sign-in or sign-up trouble in this range.</div>}
        renderRow={(x) => (
          <tr data-signin>
            <td>{x.words}</td>
            <td>{countWords(x.row)}</td>
          </tr>
        )}
      />
      <Gap />

      <h2>Errors</h2>
      <Table
        columns={['Where', 'What', 'Times']}
        rows={[
          ...data.functionErrors.map((r) => ({ where: String(r.fn), what: r.other ? reasonWords(r) : String(r.error), row: r })),
          ...data.serverErrors.map((r) => ({ where: 'the backend (' + String(r.routeClass) + ')', what: 'answered ' + String(r.status), row: r }))
        ]}
        empty={<div class="empty">No function broke and the backend answered no 5xx in this range.</div>}
        renderRow={(x) => (
          <tr data-error>
            <td>{x.where}</td>
            <td>{x.what}</td>
            <td>{countWords(x.row)}</td>
          </tr>
        )}
      />
      <Gap />

      <h2>Refused by a rule</h2>
      <Table
        columns={['What', 'Asked to', 'Times']}
        rows={data.rules}
        empty={<div class="empty">No request was refused by a rule in this range.</div>}
        renderRow={(r) => (
          <tr data-rule>
            <td>{String(r.target)}</td>
            <td>{String(r.rule)}</td>
            <td>{countWords(r)}</td>
          </tr>
        )}
      />
    </Page>
  );
}

/** Pick the steps in order: each click adds a function to the end; a step can be taken back. */
function FunnelEditor({ names, onClose, onSaved }: { names: string[]; onClose: () => void; onSaved: (id: string) => void }) {
  const [name, setName] = useState('Checkout');
  const [steps, setSteps] = useState<string[]>([]);
  const save = () =>
    api<{ funnel: { id: string } }>('POST', '/admin/analytics/funnels', { name, steps })
      .then((r) => {
        toast('Funnel saved.', 'ok');
        onSaved(r.funnel.id);
      })
      .catch(fail);
  return (
    <Dialog
      title="New funnel"
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" onClick={save} disabled={steps.length < 2 || !name.trim()}>
            Save funnel
          </Btn>
        </>
      }
    >
      <Field label="Name">
        <input value={name} onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)} />
      </Field>
      <Sub>Click the functions in the order a person calls them.</Sub>
      <Row>
        {names.map((n) => (
          <Btn tiny onClick={() => setSteps([...steps, n])}>
            {n}
          </Btn>
        ))}
      </Row>
      <Gap h={8} />
      <div data-steps>
        {steps.length ? (
          steps.map((s, i) => (
            <Row>
              <span>{i + 1 + '. ' + s}</span>
              <Btn tiny onClick={() => setSteps(steps.filter((_, j) => j !== i))}>
                Remove
              </Btn>
            </Row>
          ))
        ) : (
          <Hint>No step yet.</Hint>
        )}
      </div>
    </Dialog>
  );
}
