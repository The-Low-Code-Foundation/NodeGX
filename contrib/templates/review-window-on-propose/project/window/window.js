// The review window: one person decides what the app proposes.
//
// Plain code beside a NodeGX backend. It signs the person in with @nodegx/client and reads and decides proposals
// through the backend's own routes (proposals.js). It holds no rule: who may see and decide a proposal, which values
// may be changed and what happens after a decision are the backend's (the workflow's `propose` step). A refusal is
// shown in the backend's words.
import { createClient } from './nodegx-client.js';
import { proposalsOf } from './proposals.js';

// ── what this app's proposals are, in the person's words ────────────────────────────────────────────────────────────
// The workflow proposes three kinds of thing. A kind this map does not know still shows: its values are listed by name.
const KINDS = {
  send: { chip: 'Message', will: (v) => `If you approve, this message goes to the outbox for ${v.to ?? 'the recipient'}.` },
  spend: { chip: 'Purchase', will: () => 'If you approve, this purchase is recorded at the amount below.' },
  publish: { chip: 'Notice', will: () => 'If you approve, this notice is published.' }
};
const LABELS = { to: 'To', subject: 'About', text: 'Text', amount: 'Amount' };
// Shown in their own place (the chip, the evidence block), so not listed again among the values.
const NOT_LISTED = new Set(['kind', 'evidence']);
const REFRESH_MS = 15000;

// ── state ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const state = {
  ngx: null,
  proposals: null,
  user: null,
  tab: 'waiting', // 'waiting' | 'decided'
  list: [],
  loaded: false,
  selected: null, // a proposal id
  view: 'list', // on a phone: 'list' | 'detail'
  drafts: {}, // proposal id → { values: { name: edited value }, note }
  busy: false,
  said: null, // { text, bad } about the last decision
  failed: null // a sentence, when the list could not be read
};

const app = document.getElementById('app');

/** A small DOM builder. Text always goes in as text, never as HTML: a proposal's words come from a program. */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

const when = (iso) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const label = (name) => LABELS[name] ?? name.replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
const show = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const kindOf = (p) => KINDS[p.values?.kind] ?? { chip: p.workflowName ?? 'Proposal', will: () => 'If you approve, the workflow carries on with the values below.' };

/** The values of a waiting proposal the person may change: the step's `editable`, or all of them when it names none. */
function editable(p) {
  const names = Object.keys(p.values).filter((n) => !NOT_LISTED.has(n));
  return new Set(p.editable ? names.filter((n) => p.editable.includes(n)) : names);
}

/** Only what the person really changed, with numbers kept as numbers. */
function changesOf(p) {
  const out = {};
  for (const [name, raw] of Object.entries(state.drafts[p.id]?.values ?? {})) {
    const before = p.values[name];
    const after = typeof before === 'number' ? Number(raw) : raw;
    if (typeof before === 'number' && (raw === '' || Number.isNaN(after))) continue;
    if (after !== before) out[name] = after;
  }
  return out;
}

// ── reading ─────────────────────────────────────────────────────────────────────────────────────────────────────────
async function load() {
  if (!state.user) return;
  try {
    const list = state.tab === 'waiting' ? await state.proposals.waiting() : await state.proposals.decided();
    list.sort((a, b) =>
      state.tab === 'waiting'
        ? a.createdAt.localeCompare(b.createdAt) // the one that has waited longest first
        : (b.decision?.decidedAt ?? '').localeCompare(a.decision?.decidedAt ?? '')
    );
    state.list = list;
    state.loaded = true;
    state.failed = null;
    if (!list.some((p) => p.id === state.selected)) {
      state.selected = list[0]?.id ?? null;
      if (!state.selected) state.view = 'list';
    }
  } catch (e) {
    if (e.signedOut) return signedOut();
    state.failed = e.message;
  }
  draw();
}

function signedOut() {
  state.user = null;
  state.list = [];
  state.loaded = false;
  draw();
}

// ── deciding ────────────────────────────────────────────────────────────────────────────────────────────────────────
async function decide(p, approve) {
  if (state.busy) return;
  const changes = approve ? changesOf(p) : {};
  const note = (state.drafts[p.id]?.note ?? '').trim();
  state.busy = true;
  state.said = null;
  draw();
  try {
    const { proposal, run } = await state.proposals.decide(p.id, { approve, changes, note });
    delete state.drafts[p.id];
    const did = run?.output && typeof run.output === 'object' && typeof run.output.did === 'string' ? run.output.did : '';
    const failed = run && run.status && run.status !== 'success';
    state.said = failed
      ? { bad: true, text: `Your decision is recorded, but the steps after it stopped: ${run.failedStep?.message ?? run.status}.` }
      : {
          text:
            (proposal.status === 'approved' ? (proposal.decision?.edited ? 'Approved with your changes. ' : 'Approved. ') : 'Rejected. ') + did
        };
    // Move to the next one waiting, as a person working down a pile would.
    const at = state.list.findIndex((x) => x.id === p.id);
    const next = state.list[at + 1] ?? state.list[at - 1];
    state.selected = next?.id ?? null;
    if (!next) state.view = 'list';
  } catch (e) {
    if (e.signedOut) {
      state.busy = false;
      return signedOut();
    }
    // The backend's own sentence: "Only approver may decide…", "This proposal was already approved…".
    state.said = { bad: true, text: e.message };
  }
  state.busy = false;
  await load();
}

// ── drawing ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function keepFocus(redraw) {
  // Redrawing replaces the inputs; put the caret back where the person was typing.
  const a = document.activeElement;
  const key = a?.dataset?.key;
  const pos = key && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null;
  const scroll = [...app.querySelectorAll('.list, .detail')].map((el) => el.scrollTop);
  redraw();
  [...app.querySelectorAll('.list, .detail')].forEach((el, i) => (el.scrollTop = scroll[i] ?? 0));
  if (key) {
    const again = app.querySelector(`[data-key="${key}"]`);
    if (again) {
      again.focus();
      if (pos) {
        try {
          again.setSelectionRange(pos[0], pos[1]);
        } catch {
          /* a number field has no caret to restore */
        }
      }
    }
  }
}

function draw() {
  keepFocus(() => {
    app.dataset.view = state.view;
    const parts = state.user ? [bar(), state.said && !state.selected ? banner(state.said) : null, panes()] : [signIn()];
    app.replaceChildren(...parts.filter(Boolean));
  });
}

function signIn() {
  const said = h('p', { class: 'said bad', role: 'alert' });
  const name = h('input', { type: 'text', name: 'username', autocomplete: 'username', autocapitalize: 'none', required: true });
  const pass = h('input', { type: 'password', name: 'password', autocomplete: 'current-password', required: true });
  const go = h('button', { class: 'btn go', type: 'submit' }, 'Sign in');
  return h(
    'form',
    {
      class: 'signin',
      onsubmit: async (e) => {
        e.preventDefault();
        go.disabled = true;
        said.textContent = '';
        try {
          state.user = await state.ngx.auth.logIn(name.value.trim(), pass.value);
          draw();
          await load();
        } catch (err) {
          said.textContent = err.message;
          go.disabled = false;
        }
      }
    },
    h('h1', {}, 'Waiting for you'),
    h('p', {}, 'Sign in to see what the app proposes and decide it. Nothing is done until you do.'),
    h('label', { class: 'field' }, h('span', { class: 'head' }, 'Username'), name),
    h('label', { class: 'field' }, h('span', { class: 'head' }, 'Password'), pass),
    go,
    said
  );
}

function bar() {
  const tab = (id, text) =>
    h(
      'button',
      {
        'aria-pressed': String(state.tab === id),
        onclick: () => {
          if (state.tab === id) return;
          Object.assign(state, { tab: id, list: [], loaded: false, selected: null, said: null, view: 'list' });
          draw();
          load();
        }
      },
      text
    );
  const count = state.tab === 'waiting' && state.loaded ? ` (${state.list.length})` : '';
  return h(
    'header',
    { class: 'bar' },
    h('button', { class: 'link back', onclick: () => ((state.view = 'list'), draw()) }, '‹ All'),
    h('h1', {}, state.tab === 'waiting' ? `Waiting for you${count}` : 'Decided'),
    h('div', { class: 'tabs' }, tab('waiting', 'Waiting'), tab('decided', 'Decided')),
    h(
      'div',
      { class: 'who' },
      h('span', { class: 'name' }, state.user.username ?? ''),
      ' ',
      h(
        'button',
        {
          class: 'link',
          onclick: async () => {
            try {
              await state.ngx.auth.logOut();
            } catch {
              /* signed out here either way */
            }
            signedOut();
          }
        },
        'Sign out'
      )
    )
  );
}

const banner = (said) => h('p', { class: `banner${said.bad ? ' bad' : ''}`, role: 'status' }, said.text);

function panes() {
  return h('main', { class: 'panes' }, list(), detail());
}

function decisionChip(p) {
  if (p.status === 'waiting') return null;
  if (p.status === 'rejected') return h('span', { class: 'chip no' }, 'Rejected');
  return h('span', { class: `chip${p.decision?.edited ? ' changed' : ''}` }, p.decision?.edited ? 'Approved with changes' : 'Approved');
}

function list() {
  const rows = state.list.map((p) =>
    h(
      'button',
      {
        class: 'card',
        'aria-current': String(p.id === state.selected),
        onclick: () => {
          state.selected = p.id;
          state.view = 'detail';
          state.said = null;
          draw();
        }
      },
      h(
        'span',
        { class: 'meta' },
        h('span', { class: 'chip' }, kindOf(p).chip),
        decisionChip(p),
        p.test ? h('span', { class: 'chip test' }, 'Test run') : null,
        h('span', {}, when(p.decision?.decidedAt ?? p.createdAt))
      ),
      h('span', { class: 'title' }, p.title),
      p.values?.subject ? h('span', { class: 'sub' }, show(p.values.subject)) : null
    )
  );
  const nothing = state.failed
    ? h('p', { class: 'empty said bad' }, state.failed)
    : !state.loaded
      ? h('p', { class: 'empty' }, 'Reading…')
      : h('p', { class: 'empty' }, state.tab === 'waiting' ? 'Nothing is waiting for you.' : 'Nothing has been decided yet.');
  return h('section', { class: 'list', 'aria-label': state.tab === 'waiting' ? 'Waiting' : 'Decided' }, rows.length ? rows : nothing);
}

function detail() {
  const p = state.list.find((x) => x.id === state.selected);
  if (!p) return h('section', { class: 'detail' }, h('p', { class: 'empty' }, state.loaded && !state.list.length ? '' : 'Choose one on the left.'));
  const waiting = p.status === 'waiting';
  const may = waiting ? editable(p) : new Set();
  const draft = (state.drafts[p.id] ??= { values: {}, note: '' });
  const changes = waiting ? changesOf(p) : {};
  const final = p.decision?.values ?? p.values;

  const value = (name) => {
    const proposed = p.values[name];
    if (!may.has(name)) {
      const changed = !waiting && p.decision?.edited && show(final[name]) !== show(proposed);
      return h(
        'div',
        { class: 'row' },
        h('span', { class: 'name' }, label(name)),
        h('div', {}, changed ? h('div', { class: 'was' }, show(proposed)) : null, h('div', { class: 'fixed' }, show(final[name])))
      );
    }
    const now = name in draft.values ? draft.values[name] : show(proposed);
    const isChanged = name in changes;
    const oninput = (e) => {
      draft.values[name] = e.target.value;
      draw();
    };
    const input =
      typeof proposed === 'number'
        ? h('input', { type: 'number', step: 'any', inputmode: 'decimal', value: now, 'data-key': `${p.id}:${name}`, oninput })
        : h('textarea', { 'data-key': `${p.id}:${name}`, oninput, value: now });
    return h(
      'label',
      { class: `field${isChanged ? ' is-changed' : ''}` },
      h(
        'span',
        { class: 'head' },
        `${label(name)} (you can change it)`,
        isChanged ? h('span', { class: 'chip changed' }, 'Changed') : null,
        isChanged
          ? h(
              'button',
              {
                class: 'link',
                type: 'button',
                onclick: (e) => {
                  e.preventDefault();
                  delete draft.values[name];
                  draw();
                }
              },
              'Put it back'
            )
          : null
      ),
      input
    );
  };

  const names = Object.keys(p.values).filter((n) => !NOT_LISTED.has(n));
  const edited = Object.keys(changes).length > 0;
  const by = p.decision?.decidedBy;
  const who = !by ? '' : by.userId === state.user.id ? 'you' : by.kind === 'admin' ? 'an admin' : 'another approver';

  return h(
    'section',
    { class: 'detail' },
    h(
      'div',
      { class: 'body' },
      h(
        'div',
        { class: 'meta' },
        h('span', { class: 'chip' }, kindOf(p).chip),
        decisionChip(p),
        p.test ? h('span', { class: 'chip test' }, 'Test run') : null,
        h('span', {}, `Proposed ${when(p.createdAt)}`)
      ),
      h('h2', {}, p.title),
      p.reason ? h('div', {}, h('div', { class: 'label' }, 'Why'), h('p', {}, p.reason)) : null,
      p.values.evidence ? h('div', {}, h('div', { class: 'label' }, 'Evidence it gave'), h('p', { class: 'quote' }, show(p.values.evidence))) : null,
      h(
        'div',
        { class: 'will' },
        h(
          'p',
          { class: 'says' },
          waiting
            ? kindOf(p).will(p.values)
            : p.status === 'approved'
              ? `Approved by ${who}, ${when(p.decision.decidedAt)}. This is what was done.`
              : `Rejected by ${who}, ${when(p.decision.decidedAt)}. Nothing was done.`
        ),
        names.map(value)
      ),
      !waiting && p.decision?.note ? h('div', {}, h('div', { class: 'label' }, 'Note'), h('p', { class: 'quote' }, p.decision.note)) : null,
      waiting
        ? h(
            'label',
            { class: 'field' },
            h('span', { class: 'head' }, 'Note (optional). It is kept with your decision.'),
            h('input', {
              type: 'text',
              'data-key': `${p.id}:note`,
              value: draft.note,
              placeholder: 'Why, or what would change your mind',
              oninput: (e) => (draft.note = e.target.value)
            })
          )
        : null
    ),
    waiting
      ? h(
          'div',
          { class: 'actions' },
          h('button', { class: 'btn go', disabled: state.busy, onclick: () => decide(p, true) }, edited ? 'Approve with your changes' : 'Approve'),
          h('button', { class: 'btn no', disabled: state.busy, onclick: () => decide(p, false) }, 'Reject'),
          state.said ? h('span', { class: `said${state.said.bad ? ' bad' : ''}`, role: 'status' }, state.said.text) : null
        )
      : null
  );
}

// ── start ───────────────────────────────────────────────────────────────────────────────────────────────────────────
async function start() {
  let config;
  try {
    config = await (await fetch('./config.json', { cache: 'no-store' })).json();
  } catch {
    config = null;
  }
  if (!config?.url) {
    app.replaceChildren(
      h('p', { class: 'banner bad' }, 'This window does not know its backend yet. Put its address in window/config.json as { "url": "…" }, or start it with tools/serve.mjs.')
    );
    return;
  }
  state.ngx = createClient({ url: config.url, storageKey: 'review-window/session' });
  state.proposals = proposalsOf(state.ngx);
  state.user = state.ngx.auth.user;
  draw();
  await load();
  setInterval(() => {
    if (!document.hidden && !state.busy) load();
  }, REFRESH_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) load();
  });
}

start();
