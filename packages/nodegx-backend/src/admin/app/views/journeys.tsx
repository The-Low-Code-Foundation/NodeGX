/**
 * Journeys — "Where people get stuck" (phase 137 §3.6, slice 1; R10 names the heading and the nav word).
 *
 * One screen, read-only apart from funnels and the two switches, made from `GET /admin/analytics` (the same answer
 * the `where_do_people_get_stuck` MCP tool reads, so the screen and the agent never disagree):
 *
 *   1. the sentence the agent would say;
 *   2. your funnel: each step (a page pattern, a click or a function). LINKED (S2, once the browser script runs): the
 *      visits that reached each step after the one before, and how many went no further; otherwise S1's calls and
 *      how they ended. Either way, "most people stop here";
 *   3. why they were refused: the top reasons, for the selected step or for every function;
 *   4. on the pages (S2): trying again and failing, rage clicks, forms the browser blocked, errors on the page, pages;
 *   5. sign-in trouble; 6. errors; 7. refused by a rule;
 *   8. what is counted: the two switches (R18), and the tag that puts the browser script on a page.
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
import { Btn, Card, Chip, Dialog, Field, Gap, Hint, Notice, Page, Row, Sub, Switch, Table, fail, openModal, toast } from '../ui';
import type { ViewProps } from './index';

/**
 * What this page shows and who it is for, declared here rather than hard-coded elsewhere: aggregate counts only (no
 * person), read by whoever runs the app. A role that may read the app's numbers may read this page.
 */
export const JOURNEYS_PAGE_ACCESS = {
  reads: ['admin/analytics', 'admin/analytics/funnels'],
  writes: ['admin/analytics/funnels', 'admin/analytics/settings'],
  shows: 'aggregates'
} as const;

export interface Served {
  count: number | null;
  fewerThan?: number;
  [k: string]: unknown;
}

export interface FunnelStep {
  /** The step as saved: `/basket` (a page pattern), `click:Pay now`, or a function's name. */
  step: string;
  kind: 'page' | 'click' | 'function';
  fn?: string;
  /** The visits that reached it after the step before (a linked funnel only counts these). */
  reached: Served;
  /** Of those, the visits that went no further; null on the last step, or when a count is hidden. */
  stopped: number | null;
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
  pages: Served[];
  clicks: Served[];
  rageClicks: Served[];
  jsErrors: Served[];
  submits: Served[];
  invalidFields: Served[];
  repeatFailed: Served[];
  pagesSeen: string[];
  browser: { switches: Switches; ingest: null | Record<string, number> };
}

export interface Switches {
  serverSignals: boolean;
  browserScript: boolean;
}

/** A step in words: "the /basket page", "a click on “Pay now”", "placeOrder". */
export function stepWords(step: string): string {
  if (step.startsWith('/')) return 'page ' + step;
  if (step.startsWith('click:')) return 'click “' + step.slice(6) + '”';
  return step;
}

/** The tag a builder pastes into each page (a NodeGX app will send the same through its adapter, S3). */
export function scriptTag(origin: string): string {
  return `<script src="${origin.replace(/\/$/, '')}/analytics.js" async></script>`;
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
    openModal((close) => (
      <FunnelEditor
        names={data.functionNames}
        pages={data.pagesSeen}
        onClose={close}
        onSaved={(id) => {
          close();
          setFunnelId(id);
          load();
        }}
      />
    ));
  }

  function setSwitch(next: Partial<Switches>) {
    api<{ switches: Switches }>('POST', '/admin/analytics/settings', next)
      .then(() => {
        toast('Saved.', 'ok');
        load();
      })
      .catch(fail);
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
  // The cap's line is the notice at the top: not again under the funnel.
  const caveats = data.counting.stoppedAt !== null ? data.caveats.filter((c) => !c.startsWith('Counting stopped')) : data.caveats;
  const reasons = step ? data.refusals.filter((r) => r.fn === step) : data.refusals;

  return (
    <Page
      title="Where people get stuck"
      subtitle={`Over the last ${data.days} days (since ${data.since}): your functions' answers, sign-ins and refusals${data.browser.switches.browserScript ? ', and what visitors did on your pages' : ''}. No visitor's screen or typing is recorded, and nobody is named.`}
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
      {data.counting.stoppedAt !== null ? (
        <Notice kind="warn" style="margin-top:8px">
          {data.caveats.find((c) => c.startsWith('Counting stopped')) || 'Counting stopped for today: the share of the free plan’s daily writes is used.'}
        </Notice>
      ) : null}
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
          <Btn onClick={newFunnel}>New funnel</Btn>
        )}
        {readonly || !f ? null : (
          <Btn kind="danger" onClick={removeFunnel}>
            Delete this funnel
          </Btn>
        )}
      </Row>
      {f && f.linked ? (
        <div data-funnel="linked">
          <Table
            columns={['Step', 'Reached it', 'Went no further', 'Calls', 'Refused', '']}
            rows={f.steps}
            renderRow={(s, i) => (
              <tr data-step={s.step} class={step === s.step ? 'hit' : ''} style="cursor:pointer" onClick={() => setStep(step === s.step ? null : s.step)}>
                <td>
                  <b>{i + 1 + '. ' + stepWords(s.step)}</b>
                  <div style="display:flex;height:6px;margin-top:6px;width:220px;background:var(--bg-3);border-radius:3px;overflow:hidden">
                    <span style={'width:' + barWidth(s.reached, f.steps[0].reached) + '%;background:var(--accent-fill, var(--success-fill))'} />
                  </div>
                </td>
                <td>{countWords(s.reached)}</td>
                <td>{s.stopped === null ? (i === f.steps.length - 1 ? '—' : 'not shown') : String(s.stopped)}</td>
                <td>{s.kind === 'function' ? countWords(s.tried) : ''}</td>
                <td>{s.kind === 'function' ? countWords(s.refused) : ''}</td>
                <td>{f.mostStopAt === i ? <Chip kind="warn">most people stop here</Chip> : null}</td>
              </tr>
            )}
          />
          {caveats.map((c) => (
            <Sub>{c}</Sub>
          ))}
        </div>
      ) : f ? (
        <div data-funnel="calls">
          <Table
            columns={['Step', 'Calls', 'Got through', 'Refused', 'Failed', '']}
            rows={f.steps}
            renderRow={(s, i) => (
              <tr data-step={s.step} class={step === s.step ? 'hit' : ''} style="cursor:pointer" onClick={() => setStep(step === s.step ? null : s.step)}>
                <td>
                  <b>{i + 1 + '. ' + stepWords(s.step)}</b>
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
          {caveats.map((c) => (
            <Sub>{c}</Sub>
          ))}
        </div>
      ) : (
        <Sub>
          No funnel yet. A funnel is the steps a person takes to finish something, in order: pages (/basket, then /delivery), a click (click:Place order)
          or your functions (placeOrder). With the browser script on, each step counts the visits that got there after the step before.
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

      <h2>On the pages</h2>
      {data.browser.switches.browserScript ? (
        <OnThePages data={data} />
      ) : (
        <Sub>
          The browser script is off, so nothing is counted on the pages yet. Switch it on under “What is counted” below: then you see where people try again
          and fail, click in frustration, meet a form the browser blocks, or hit an error on the page, and your funnel links each visit's steps.
        </Sub>
      )}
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
      <Gap />

      <h2>What is counted</h2>
      <Card>
        <Switch id="server-signals" checked={data.browser.switches.serverSignals} disabled={readonly} onChange={(v) => setSwitch({ serverSignals: v })}>
          Count what the backend sees: your functions' answers, sign-ins, refusals and errors.
        </Switch>
        <Gap h={8} />
        <Switch id="browser-script" checked={data.browser.switches.browserScript} disabled={readonly} onChange={(v) => setSwitch({ browserScript: v })}>
          Count what visitors do on your pages, with the browser script: pages, clicks, blocked forms and errors. Never what they type, never the
          address after a “?”, and nothing at all from a browser that asks not to be tracked.
        </Switch>
        {data.browser.switches.browserScript ? (
          <div data-script-tag>
            <Gap h={8} />
            <Sub>Put this tag on each page of your app, before &lt;/body&gt;. It starts itself with this backend's app id:</Sub>
            <pre style="white-space:pre-wrap;margin:6px 0 0">{scriptTag(location.origin)}</pre>
            {data.browser.ingest ? (
              <Sub>
                {`Since the backend started: ${data.browser.ingest.kept} batches kept` +
                  (droppedOf(data.browser.ingest) ? `, ${droppedOf(data.browser.ingest)} not kept (${droppedWords(data.browser.ingest)}).` : '.')}
              </Sub>
            ) : null}
          </div>
        ) : null}
      </Card>
    </Page>
  );
}

const DROPPED: Array<[string, string]> = [
  ['invalid', 'not in the script’s shape'],
  ['unreadable', 'too big or not JSON'],
  ['rateLimited', 'too many from one address'],
  ['overCap', 'past the day’s limit'],
  ['off', 'sent while the script was off']
];

function droppedOf(c: Record<string, number>): number {
  return DROPPED.reduce((n, [k]) => n + (c[k] || 0), 0);
}

function droppedWords(c: Record<string, number>): string {
  return DROPPED.filter(([k]) => c[k])
    .map(([k, w]) => `${c[k]} ${w}`)
    .join(', ');
}

const SUBMIT_WORDS: Record<string, string> = { blocked: 'blocked by the browser (a field it would not accept)', sent: 'sent' };

/** S2: what the browser script saw, every count already guarded. */
function OnThePages({ data }: { data: JourneysData }) {
  return (
    <div>
      <p style="margin:14px 0 6px">
        <b>Trying again and failing</b>
      </p>
      <Table
        columns={['What', 'Visits that failed it twice or more']}
        rows={data.repeatFailed}
        empty={<div class="empty">No visit failed the same form or function twice in this range.</div>}
        renderRow={(r) => (
          <tr data-repeat>
            <td>{r.other ? <Hint>{reasonWords(r)}</Hint> : (r.what === 'form' ? 'the form ' : 'the function ') + String(r.name)}</td>
            <td>{countWords(r)}</td>
          </tr>
        )}
      />
      <p style="margin:14px 0 6px">
        <b>Clicked again and again</b>
      </p>
      <Table
        columns={['Page', 'On', 'Times']}
        rows={data.rageClicks}
        empty={<div class="empty">No rage clicks (three on the same thing inside a second) in this range.</div>}
        renderRow={(r) => (
          <tr data-rage>
            <td>{r.page === undefined ? <Hint>several pages</Hint> : String(r.page)}</td>
            <td>{r.target === undefined ? '' : String(r.target)}</td>
            <td>{countWords(r)}</td>
          </tr>
        )}
      />
      <p style="margin:14px 0 6px">
        <b>Forms</b>
      </p>
      <Table
        columns={['Form', 'What happened', 'Times']}
        rows={[
          ...data.submits.map((r) => ({ form: r.form, what: SUBMIT_WORDS[String(r.outcome)] || String(r.outcome ?? ''), row: r })),
          ...data.invalidFields.map((r) => ({ form: r.form, what: 'the browser would not accept “' + String(r.field) + '”', row: r }))
        ]}
        empty={<div class="empty">No form was sent in this range.</div>}
        renderRow={(x) => (
          <tr data-form>
            <td>{x.form === undefined ? <Hint>several forms</Hint> : String(x.form)}</td>
            <td>{x.form === undefined ? '' : x.what}</td>
            <td>{countWords(x.row)}</td>
          </tr>
        )}
      />
      <p style="margin:14px 0 6px">
        <b>Errors on the page</b>
      </p>
      <Table
        columns={['Page', 'Error', 'Times']}
        rows={data.jsErrors}
        empty={<div class="empty">No error on a page in this range.</div>}
        renderRow={(r) => (
          <tr data-jserror>
            <td>{r.page === undefined ? <Hint>several pages</Hint> : String(r.page)}</td>
            <td>{r.message === undefined ? '' : String(r.message)}</td>
            <td>{countWords(r)}</td>
          </tr>
        )}
      />
      <p style="margin:14px 0 6px">
        <b>Pages</b>
      </p>
      <Table
        columns={['Page', 'Views']}
        rows={data.pages}
        empty={<div class="empty">No page was viewed in this range.</div>}
        renderRow={(r) => (
          <tr data-page>
            <td>{r.page === undefined ? <Hint>other pages</Hint> : String(r.page)}</td>
            <td>{countWords(r)}</td>
          </tr>
        )}
      />
    </div>
  );
}

/**
 * Pick the steps in order: a page (one the script has seen, or a pattern such as /order/*), a click (by the name of the
 * button or link: its data-step, or the words on it), or a function. A step can be taken back.
 */
function FunnelEditor({ names, pages, onClose, onSaved }: { names: string[]; pages: string[]; onClose: () => void; onSaved: (id: string) => void }) {
  const [name, setName] = useState('Checkout');
  const [steps, setSteps] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const save = () =>
    api<{ funnel: { id: string } }>('POST', '/admin/analytics/funnels', { name, steps })
      .then((r) => {
        toast('Funnel saved.', 'ok');
        onSaved(r.funnel.id);
      })
      .catch(fail);
  const addTyped = () => {
    const t = typed.trim();
    if (!t) return;
    setSteps([...steps, t]);
    setTyped('');
  };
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
      <Sub>Add the steps in the order a person takes them.</Sub>
      {pages.length ? (
        <div data-pick="pages">
          <Hint>Pages the browser script has seen</Hint>
          <Row>
            {pages.map((n) => (
              <Btn tiny onClick={() => setSteps([...steps, n])}>
                {n}
              </Btn>
            ))}
          </Row>
        </div>
      ) : null}
      {names.length ? (
        <div data-pick="functions">
          <Hint>Your functions</Hint>
          <Row>
            {names.map((n) => (
              <Btn tiny onClick={() => setSteps([...steps, n])}>
                {n}
              </Btn>
            ))}
          </Row>
        </div>
      ) : null}
      <Field label="Or type a step: /order/* (a page pattern), click:Pay now (a click), or a function's name">
        <Row>
          <input
            data-typed-step
            value={typed}
            placeholder="/checkout/*"
            onInput={(e) => setTyped((e.currentTarget as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addTyped();
            }}
          />
          <Btn tiny onClick={addTyped} disabled={!typed.trim()}>
            Add
          </Btn>
        </Row>
      </Field>
      <Gap h={8} />
      <div data-steps>
        {steps.length ? (
          steps.map((s, i) => (
            <Row>
              <span>{i + 1 + '. ' + stepWords(s)}</span>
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
