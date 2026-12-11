/**
 * A granted collection, for a member of staff (P140 SBO-003): `#/office/Order`, `#/office/Order/<id>`,
 * `#/office/Order/new`.
 *
 * Made for the person who checks orders on their phone between two customers, not for the operator: the records as
 * cards on a narrow screen and a table on a wide one, a record opened on its own page, and only the fields the grant
 * lets them change as controls. Everything else is text. The server is what refuses a field (`admin-office.ts`); a
 * read-only field here is the page saying so before anyone tries.
 *
 * Talks to `/admin/office/:collection` only, never `/api` or `/admin/schema`: those are an admin's.
 */
import { useEffect, useState } from 'preact/hooks';

import { api, encode, useSession } from '../api';
import { FieldControl, parseRaw, rawFrom, type Raw } from '../fields';
import { cellText, type Column, when } from '../format';
import { OFFICE_VIEW } from '../office';
import { href, navigate } from '../router';
import { Btn, Notice, confirmSimple, fail, toast } from '../ui';
import type { ViewProps } from './index';

interface OfficeField {
  name: string;
  type: string;
  targetClass?: string;
  editable: boolean;
}

type Rec = Record<string, unknown>;

interface ListAnswer {
  results: Rec[];
  count: number;
  fields: OfficeField[];
  may: { create: boolean; delete: boolean; edit: boolean };
}

const PAGE = 25;

/** Types a person edits in a box here; a link, a file or a relation is changed by an admin (README "left"). */
const EDITABLE_TYPES = new Set(['String', 'Number', 'Boolean', 'Date', 'Array', 'Object']);

export function OfficeView({ params }: ViewProps) {
  const [collection, id] = params;
  if (!collection) return <OfficeHome />;
  if (id) return <OfficeRecord key={collection + '/' + id} collection={collection} id={id} />;
  return <OfficeList key={collection} collection={collection} />;
}

/** `#/office` with no collection: the first one this person has, or a sentence. */
function OfficeHome() {
  const s = useSession();
  const names = Object.keys((s.whoami && s.whoami.office && s.whoami.office.collections) || {});
  useEffect(() => {
    if (names.length) navigate(OFFICE_VIEW, names.sort()[0]);
  }, [names.join(',')]);
  return names.length ? null : <Notice>Nothing in the back office has been given to you yet. Ask an admin.</Notice>;
}

/** The headline a record goes by: the first text field that has a value, else its id. */
function titleOf(rec: Rec, fields: OfficeField[]): string {
  for (const f of fields) {
    const v = rec[f.name];
    if (f.type === 'String' && typeof v === 'string' && v.trim()) return v;
  }
  return String(rec.objectId || '');
}

function show(value: unknown, field?: OfficeField): string {
  if (value === null || value === undefined || value === '') return '—';
  if (field && field.type === 'Date') return when(typeof value === 'object' && value && 'iso' in (value as Rec) ? (value as Rec).iso : value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object' && (value as Rec).__type === 'Pointer') return String((value as Rec).objectId);
  return cellText(value);
}

function OfficeList({ collection }: { collection: string }) {
  const [data, setData] = useState<ListAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [skip, setSkip] = useState(0);
  useEffect(() => {
    setError(null);
    api<ListAnswer>('GET', '/admin/office/' + encode(collection) + '?limit=' + PAGE + '&skip=' + skip)
      .then(setData)
      .catch((e) => setError((e as Error).message));
  }, [collection, skip]);

  if (error) return <Notice kind="bad">{error}</Notice>;
  if (!data) return <p class="sub">Loading {collection}…</p>;
  const shown = data.fields.slice(0, 5);
  const last = Math.min(skip + PAGE, data.count);
  return (
    <div class="office">
      <div class="office-head">
        <div>
          <h1>{collection}</h1>
          <p class="sub" id="office-count">
            {data.count === 0 ? 'No records yet.' : `${skip + 1}–${last} of ${data.count}`}
            {data.may.edit ? '' : ' · you can look, not change'}
          </p>
        </div>
        {data.may.create ? (
          <Btn kind="primary" id="office-new" onClick={() => navigate(OFFICE_VIEW, collection, 'new')}>
            New
          </Btn>
        ) : null}
      </div>

      {/* Wide screens: a table. Narrow ones: cards (styles.css, the narrow layout). Same records, same links. */}
      <div class="scroller office-table">
        <table class="grid">
          <thead>
            <tr>
              {shown.map((f) => (
                <th key={f.name}>{f.name}</th>
              ))}
              <th>updated</th>
            </tr>
          </thead>
          <tbody>
            {data.results.map((r) => (
              <tr key={String(r.objectId)} class="clickable" onClick={() => navigate(OFFICE_VIEW, collection, String(r.objectId))}>
                {shown.map((f) => (
                  <td key={f.name}>{show(r[f.name], f)}</td>
                ))}
                <td>{when(r.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul class="office-cards" aria-label={collection}>
        {data.results.map((r) => (
          <li key={String(r.objectId)}>
            <a class="office-card" href={href(OFFICE_VIEW, collection, String(r.objectId))}>
              <b class="hi">{titleOf(r, data.fields)}</b>
              {data.fields.slice(0, 4).map((f) =>
                r[f.name] === undefined || r[f.name] === null || r[f.name] === '' || titleOf(r, data.fields) === r[f.name] ? null : (
                  <span key={f.name} class="office-card-line">
                    <span class="office-card-key">{f.name}</span> {show(r[f.name], f)}
                  </span>
                )
              )}
            </a>
          </li>
        ))}
      </ul>

      {data.count > PAGE ? (
        <div class="row office-pager">
          <Btn disabled={skip === 0} onClick={() => setSkip(Math.max(0, skip - PAGE))}>
            Previous
          </Btn>
          <Btn disabled={last >= data.count} onClick={() => setSkip(skip + PAGE)}>
            Next
          </Btn>
        </div>
      ) : null}
    </div>
  );
}

function asColumn(f: OfficeField): Column {
  return { name: f.name, type: f.type, targetClass: f.targetClass };
}

function OfficeRecord({ collection, id }: { collection: string; id: string }) {
  const creating = id === 'new';
  const [fields, setFields] = useState<OfficeField[] | null>(null);
  const [record, setRecord] = useState<Rec>({});
  const [draft, setDraft] = useState<Record<string, Raw>>({});
  const [may, setMay] = useState<ListAnswer['may'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const load = creating
      ? api<ListAnswer>('GET', '/admin/office/' + encode(collection) + '?limit=1').then((d) => {
          setFields(d.fields);
          setMay(d.may);
          setRecord({});
          setDraft({});
        })
      : Promise.all([
          api<{ record: Rec; fields: OfficeField[] }>('GET', '/admin/office/' + encode(collection) + '/' + encode(id)),
          api<ListAnswer>('GET', '/admin/office/' + encode(collection) + '?limit=1')
        ]).then(([one, list]) => {
          setFields(one.fields);
          setMay(list.may);
          setRecord(one.record);
          setDraft({});
        });
    load.catch((e) => setError((e as Error).message));
  }, [collection, id]);

  if (error) {
    return (
      <div class="office">
        <p class="sub">
          <a href={href(OFFICE_VIEW, collection)}>← {collection}</a>
        </p>
        <Notice kind="bad">{error}</Notice>
      </div>
    );
  }
  if (!fields || !may) return <p class="sub">Loading…</p>;

  const changeable = (f: OfficeField) => f.editable && EDITABLE_TYPES.has(f.type);
  const changed = Object.keys(draft);
  const save = () => {
    const body: Rec = {};
    try {
      for (const name of changed) {
        const f = fields.find((x) => x.name === name)!;
        body[name] = parseRaw(asColumn(f), draft[name]);
      }
    } catch (e) {
      fail(e);
      return;
    }
    setBusy(true);
    const url = '/admin/office/' + encode(collection) + (creating ? '' : '/' + encode(id));
    api<{ record: Rec }>(creating ? 'POST' : 'PUT', url, body)
      .then((res) => {
        toast(creating ? 'Added.' : 'Saved.', 'ok');
        if (creating) navigate(OFFICE_VIEW, collection, String(res.record.objectId));
        else {
          setRecord(res.record);
          setDraft({});
        }
      })
      .catch(fail)
      .finally(() => setBusy(false));
  };
  const remove = () =>
    confirmSimple(`Delete this ${collection} record?`, 'It is gone for everyone, and cannot be brought back here.', () => {
      api('DELETE', '/admin/office/' + encode(collection) + '/' + encode(id))
        .then(() => {
          toast('Deleted.', 'ok');
          navigate(OFFICE_VIEW, collection);
        })
        .catch(fail);
    });

  return (
    <div class="office">
      <p class="sub office-back">
        <a href={href(OFFICE_VIEW, collection)}>← {collection}</a>
      </p>
      <h1>{creating ? `New ${collection}` : titleOf(record, fields)}</h1>
      {!creating ? (
        <p class="sub">
          Updated {when(record.updatedAt)} · <span class="mono">{id}</span>
        </p>
      ) : null}
      <div class="card office-record">
        {fields.map((f) => (
          <div class="office-field" key={f.name}>
            <span class="office-field-name">
              {f.name}
              {f.editable && !changeable(f) ? <span class="hint"> · changed by an admin</span> : null}
            </span>
            {changeable(f) ? (
              <FieldControl
                id={'office-field-' + f.name}
                col={asColumn(f)}
                raw={f.name in draft ? draft[f.name] : rawFrom(asColumn(f), record[f.name])}
                onChange={(raw) => setDraft({ ...draft, [f.name]: raw })}
              />
            ) : (
              <span class="office-field-value">{show(record[f.name], f)}</span>
            )}
          </div>
        ))}
      </div>
      <div class="row office-actions">
        {fields.some(changeable) ? (
          <Btn kind="primary" id="office-save" disabled={busy || changed.length === 0} onClick={save}>
            {creating ? 'Add' : 'Save'}
          </Btn>
        ) : null}
        {changed.length ? <Btn onClick={() => setDraft({})}>Undo changes</Btn> : null}
        <span style="flex:1" />
        {may.delete && !creating ? (
          <Btn kind="danger" id="office-delete" onClick={remove}>
            Delete
          </Btn>
        ) : null}
      </div>
    </div>
  );
}
