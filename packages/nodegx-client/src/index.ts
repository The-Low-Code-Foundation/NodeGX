/**
 * `@nodegx/client` — plain code talking to a NodeGX backend (phase 138, BOS-001).
 *
 * A game, a site or a script gets sign-in, records, saves and function calls from a NodeGX backend with this file and
 * nothing else: no dependency, `fetch` only, so it runs in a browser, in Node 18+ and in a Cloudflare Worker.
 *
 * ## The wire
 *
 * The Parse wire the app's own Record, User and Cloud Function nodes speak (`packages/nodegx-backend/src/server/
 * parse-wire.ts`), reduced to what plain code needs. It starts from the client the React export already writes into
 * every exported app (`packages/nodegx-export/src/emit/emitApp.ts:1809-2167`), and covers every operation the four
 * hand-written clients in Richard's projects perform (the backend audit, appendix A). The wire's quirks stay in here:
 * `objectId` is `id`, a query is a POST that says `_method: 'GET'`, a Date arrives as `{ __type: 'Date', iso }`, error
 * 209 means the session is gone, an upsert is the `X-NodeGX-Upsert` header.
 *
 * ## Live updates
 *
 * `realtime` reads the backend's Server-Sent Events stream (`GET /realtime`, then `POST /realtime/subscriptions`) with
 * `fetch` and a body reader, so it needs no `EventSource` and no WebSocket: the session rides in its header as on every
 * other call, and Node 18+ and Workers need nothing more. It asks the backend for two opt-ins (`wire`: records in the
 * shape a query answers; `leave`: a row that stops matching), and holds the matching rows so it can say `enter` and
 * mend itself after a dropped stream or a change of session (BOS-001 §8).
 *
 * ## A person in the loop
 *
 * `proposals` is the inbox a `propose` workflow step fills (P139): the things the app wants to do and is waiting for a
 * person to approve, edit or reject. The signed-in person sees the ones their roles may decide; the backend refuses
 * the rest. It is the same three routes the back office's "Waiting for you" page uses, so a page made for one app can
 * hold its own inbox (OVN1212-PROPOSEPAGELESS).
 *
 * ## The rules stay in the backend
 *
 * This file never decides who may do what. A browser signs a person in and sends their session; a server-side script
 * sends an API key scoped to what it needs (`functions:collect`, `classes:read`). The admin credential never belongs
 * here, and there is no option for it.
 *
 * MIT. Pulled in shape from `nodegx-export`'s generated client (Richard's own code).
 */

/** A record as plain code sees it: `id` and the record's fields. `createdAt` / `updatedAt` are ISO strings. */
export interface NodegxRecord {
  id: string;
  createdAt?: string;
  updatedAt?: string;
  [field: string]: unknown;
}

/** The signed-in person: their record in `_User` (without the password), and the session's token. */
export interface NodegxUser extends NodegxRecord {
  username?: string;
  email?: string;
  /** True for an account made by {@link Auth.signInAsGuest}, until {@link Auth.keepGuest} gives it an address. */
  guest?: boolean;
}

export interface NodegxSession {
  token: string;
  user: NodegxUser;
}

/** Where the session is kept between page loads. The default: `localStorage` in a browser, memory elsewhere. */
export interface SessionStore {
  get(): NodegxSession | null;
  set(session: NodegxSession | null): void;
}

export interface ClientOptions {
  /** The backend's address, e.g. `https://my-app.example.workers.dev` or `http://127.0.0.1:8625`. */
  url: string;
  /**
   * An API key (`ngxk_…`), for code that runs on a server or a computer you own, never in a page a visitor loads. Sent
   * as `Authorization: Bearer`. A signed-in session, when there is one, is sent beside it and the backend decides.
   */
  key?: string;
  /** Where the session lives. Pass `memorySession()` to keep it only for this process. */
  session?: SessionStore;
  /** The `localStorage` key the default store uses. Two apps on one origin need two names. */
  storageKey?: string;
  /** How many times a 429 (rate limited) or 503 is asked again, waiting as the backend says. Default 3. */
  retries?: number;
  /** Extra headers on every request, e.g. a `User-Agent` for a script (Cloudflare refuses some default ones). */
  headers?: Record<string, string>;
  /** Your own `fetch` (tests, or a runtime without a global one). */
  fetch?: typeof fetch;
  /**
   * The app id, sent as `X-Parse-Application-Id`. The backend reports it and does not enforce it; an app made in NodeGX
   * sends its own, so pass it when plain code shares a backend with one and you want its requests told apart.
   */
  appId?: string;
}

/** A query. `where` is the backend's filter (`{ points: { $gte: 100 } }`); `order` is `'-points'` or `['-points', 'name']`. */
export interface Query {
  where?: Record<string, unknown>;
  order?: string | string[];
  limit?: number;
  skip?: number;
  /** Only these fields (and `id`). */
  keys?: string[];
}

/** Why a call failed, in the backend's words. */
export class NodegxError extends Error {
  /** The HTTP status; 0 when the backend could not be reached. */
  readonly status: number;
  /** The backend's numeric code when it sent one (209: the session is no longer valid). */
  readonly code?: number;
  /** True when the call failed because nobody is signed in any more; the stored session has been cleared. */
  readonly signedOut: boolean;
  /** True when Cloudflare refused the request because the Worker is past its plan's limit (error 1102 or 1027). */
  readonly overPlanLimit: boolean;

  constructor(message: string, init: { status: number; code?: number; signedOut?: boolean; overPlanLimit?: boolean }) {
    super(message);
    this.name = 'NodegxError';
    this.status = init.status;
    this.code = init.code;
    this.signedOut = init.signedOut ?? false;
    this.overPlanLimit = init.overPlanLimit ?? false;
  }
}

/** A session kept only in this process. */
export function memorySession(): SessionStore {
  let held: NodegxSession | null = null;
  return {
    get: () => held,
    set: (s) => {
      held = s;
    }
  };
}

/** A session kept in `localStorage` under `key`, or in memory where there is no `localStorage`. */
export function localSession(key: string): SessionStore {
  const area = (globalThis as { localStorage?: Storage }).localStorage;
  if (!area) return memorySession();
  return {
    get() {
      try {
        const raw = area.getItem(key);
        return raw ? (JSON.parse(raw) as NodegxSession) : null;
      } catch {
        return null;
      }
    },
    set(s) {
      if (s) area.setItem(key, JSON.stringify(s));
      else area.removeItem(key);
    }
  };
}

const WIRE_FIELDS_HIDDEN = new Set(['sessionToken', 'password', 'ACL', '_hashed_password']);

/** The wire's record, as plain code wants it: `objectId` → `id`, a Date envelope → its ISO string kept as a `Date`. */
function fromWire<T extends NodegxRecord>(wire: Record<string, unknown>): T {
  const row: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(wire)) {
    if (k === 'objectId') row.id = String(v);
    else if (k === 'className' || k === '__type' || WIRE_FIELDS_HIDDEN.has(k)) continue;
    else row[k] = fromWireValue(v);
  }
  return row as T;
}

function fromWireValue(v: unknown): unknown {
  if (v !== null && typeof v === 'object' && (v as { __type?: unknown }).__type === 'Date') {
    const iso = (v as { iso?: unknown }).iso;
    if (typeof iso === 'string') return new Date(iso);
  }
  return v;
}

/**
 * OVN1212-CLIENTFNDATES: a function's answer is any JSON, so its Date envelopes become `Date`s wherever they sit, as a
 * record's fields do. Nothing else changes shape.
 */
function fromWireDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(fromWireDeep);
  if (v === null || typeof v !== 'object') return v;
  const once = fromWireValue(v);
  if (once !== v) return once;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = fromWireDeep(x);
  return out;
}

/** Plain values onto the wire: a `Date` is the wire's Date envelope; `id` never travels in a body. */
function toWire(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (k === 'id' || k === 'objectId' || k === 'createdAt' || k === 'updatedAt' || v === undefined) continue;
    out[k] = v instanceof Date ? { __type: 'Date', iso: v.toISOString() } : v;
  }
  return out;
}

const PLAN_LIMIT = /^error code: (1102|1027)\b|class="cf-error-code">(1102|1027)</;

export interface Client {
  readonly url: string;
  readonly auth: Auth;
  /** One collection's records. */
  records<T extends NodegxRecord = NodegxRecord>(collection: string): Records<T>;
  readonly functions: Functions;
  readonly files: Files;
  /** Live updates: a query's rows kept current, under the backend's rules. */
  readonly realtime: Realtime;
  /** What the app is waiting for a person to decide (a workflow's `propose` step), for the signed-in person. */
  readonly proposals: Proposals;
  /** One request on the wire, for what this client does not cover yet. Throws {@link NodegxError}. */
  request<T = unknown>(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<T>;
}

export interface Auth {
  /** The signed-in person, or null. Read from the session store, so it survives a page load. */
  readonly user: NodegxUser | null;
  /** Make an account and sign in as it. The backend's sign-up rule decides whether that is allowed. */
  signUp(fields: { username: string; password: string; email?: string; [field: string]: unknown }): Promise<NodegxUser>;
  logIn(username: string, password: string): Promise<NodegxUser>;
  /**
   * Sign in as a guest: an account with no password and no address, so a game can save from its first screen. What
   * the guest makes is theirs, as any account's is. Only this session reaches the account, so offer
   * {@link Auth.keepGuest} before it matters. The backend makes guests where its sign-up rule lets anyone sign up.
   */
  signInAsGuest(): Promise<NodegxUser>;
  /**
   * Keep the signed-in guest's account: the same account (the same id, so every record it made stays its own) gets an
   * address and a password, and signs in with them from then on. The username is the address unless one is given.
   */
  keepGuest(fields: { email: string; password: string; username?: string }): Promise<NodegxUser>;
  /** Sign out here and end the session on the backend. Never throws for a session that had already ended. */
  logOut(): Promise<void>;
  /** The signed-in person as the backend has them now (null when signed out); refreshes the stored copy. */
  me(): Promise<NodegxUser | null>;
  /** Email a sign-in link (the backend's magic link must be on). Answers the same for a known and an unknown address. */
  requestMagicLink(email: string, redirect?: string): Promise<void>;
  /** Email a six-digit code (the backend's email code must be on). Answers the same for a known and an unknown address. */
  requestEmailCode(email: string): Promise<void>;
  /** Sign in with the code from that email. */
  verifyEmailCode(email: string, code: string): Promise<NodegxUser>;
  /**
   * Start signing in with a provider the backend has switched on (`google`, `github`, …). In a browser it goes there
   * (the page unloads); elsewhere it answers the address to open. The person comes back to `redirect` (default: this
   * page) with `?nodegx_auth=…`, which {@link Auth.completeSignIn} turns into a session.
   */
  signInWith(provider: string, options?: { redirect?: string; go?: boolean }): string;
  /**
   * Finish a sign-in that came back to this page, from a provider or a magic link: reads `nodegx_auth` from `url`
   * (default: this page's address), trades it for a session, and takes the parameter out of the address bar. Answers
   * null when the address carries no sign-in; throws when it carries a refused one (`nodegx_auth_error`).
   */
  completeSignIn(url?: string): Promise<NodegxUser | null>;
  /** Change the signed-in person's own fields (`name`, `avatar`, …). The backend's account rules decide which. */
  updateMe(fields: Record<string, unknown>): Promise<NodegxUser>;
  /** Called whenever someone signs in or out, here or because the backend ended the session. Returns an unsubscribe. */
  onChange(listener: (user: NodegxUser | null) => void): () => void;
}

export interface Records<T extends NodegxRecord> {
  find(query?: Query): Promise<T[]>;
  /** The first match, or null. */
  first(query?: Query): Promise<T | null>;
  get(id: string): Promise<T>;
  create(fields: Partial<Omit<T, 'id'>>): Promise<T>;
  /**
   * Change these fields of one record; the others are kept. With `ifMatch`, only while the record still holds those
   * values (`{ version: 3 }`): otherwise a {@link NodegxError} with status 409 and nothing is written.
   */
  update(id: string, fields: Partial<Omit<T, 'id'>>, options?: { ifMatch?: Record<string, string | number | boolean | null> }): Promise<T>;
  remove(id: string): Promise<void>;
  /**
   * Create the record, or change the one whose `field` already holds the same value (the field needs a unique index,
   * which the backend says when it has none). Answers the record and whether it was `created` or `updated`.
   */
  upsert(field: string, fields: Partial<Omit<T, 'id'>>): Promise<T & { upsert: 'created' | 'updated' }>;
  /** Every match, page by page (`pageSize`, default 1000, the backend's default limit). */
  all(query?: Omit<Query, 'limit' | 'skip'>, pageSize?: number): Promise<T[]>;
  /** How many records match, without reading them. */
  count(where?: Record<string, unknown>): Promise<number>;
  /** Add a record of `targetCollection` to a relation field of record `id`. */
  relate(id: string, field: string, targetCollection: string, targetId: string): Promise<void>;
  /** Take it out again (succeeds when it was not there). */
  unrelate(id: string, field: string, targetCollection: string, targetId: string): Promise<void>;
}

/** What an upload answers: the stored name (use it with `url` and `remove`), its address, its size and type. */
export interface StoredFile {
  name: string;
  url: string;
  size?: number;
  contentType?: string;
}

export interface Files {
  /**
   * Upload bytes under `name`. `private: true` keeps it to the uploader; `readers` names roles that may read it too
   * (and makes it private). The backend sniffs the type and its file rules decide who may upload.
   */
  upload(name: string, data: Blob | ArrayBuffer | Uint8Array | string, options?: { private?: boolean; readers?: string[] }): Promise<StoredFile>;
  /** A short-lived signed address for a file (a private one too, for someone who may read it). */
  url(name: string): Promise<{ url: string; expiresAt: string }>;
  remove(name: string): Promise<void>;
}

export interface Functions {
  /** Run a cloud function as whoever is signed in (or the key). Answers what the function sends, its dates as `Date`s. */
  call<R = unknown>(name: string, params?: Record<string, unknown>): Promise<R>;
}

/** What happened to one record, as a subscription sees it. `enter` / `leave`: it started / stopped matching the filter. */
export type LiveEvent<T> =
  | { type: 'create' | 'update' | 'delete' | 'enter' | 'leave'; record: T }
  /** Only with `load: false`: the stream was down or the backend could not keep up; query again. */
  | { type: 'resync'; reason: string }
  /** The subscription ended after it was ready (refused for the person now signed in, or realtime went away). */
  | { type: 'error'; error: NodegxError };

export interface LiveOptions {
  /** The backend's filter, as for `find`. */
  where?: Record<string, unknown>;
  /**
   * Read the matching rows first and keep them in `rows` (default). `false`: read nothing, hold nothing, and pass on
   * every change as it comes: for a script that reacts to what happens next. Then `enter` cannot be known.
   */
  load?: boolean;
}

export interface Subscription<T> {
  /** The rows that match once the backend has accepted it; rejects with a {@link NodegxError} when refused or when the backend has no live updates. */
  readonly ready: Promise<T[]>;
  /** The rows that match now (with `load`), kept current by the events. Unordered. */
  readonly rows: T[];
  close(): void;
}

export interface Realtime {
  /** Changes to the records of `collection` that match `where`, as the signed-in person (or the key) may read them. */
  subscribe<T extends NodegxRecord = NodegxRecord>(collection: string, options: LiveOptions | undefined, onEvent: (event: LiveEvent<T>) => void): Subscription<T>;
  /** Changes to one record. */
  record<T extends NodegxRecord = NodegxRecord>(collection: string, id: string, onEvent: (event: LiveEvent<T>) => void): Subscription<T>;
  /** End every subscription and stream. */
  close(): void;
}

/** What somebody asked or decided through: an app they signed in from a chat (it names itself), or an API key. */
export interface ProposalThrough {
  kind: 'assistant' | 'key';
  name: string;
}

/** What came of the workflow after the decision. */
export interface ProposalOutcome {
  status: 'done' | 'failed' | 'waiting-until' | 'waiting-for-approval';
  /** For `done`: what the workflow answered. */
  result?: unknown;
  /** For `failed`: why, in a sentence. */
  said?: string;
  /** For `waiting-until`: an ISO string. */
  until?: string;
  /** For `waiting-for-approval`: the proposal it wrote next. */
  requestId?: string;
  at: string;
}

/** Who decided a proposal: a signed-in person (`user`), or someone with admin access (`admin`). */
export interface ProposalDecision {
  decision: 'approved' | 'rejected';
  /** True when the person changed a proposed value. */
  edited: boolean;
  /** The values the rest of the workflow was given: the proposed ones with the person's edits. Absent on a rejection. */
  values?: Record<string, unknown>;
  note?: string;
  /** `name`: their username when they decided. `through`: the key they decided with, when it was one. */
  decidedBy: { kind: 'user' | 'admin'; userId?: string; name?: string; through?: ProposalThrough };
  /** An ISO string. */
  decidedAt: string;
}

/** Something the app proposes to do and will only do once a person has decided. */
export interface Proposal {
  id: string;
  status: 'waiting' | 'approved' | 'rejected';
  /** What the app proposes, in a sentence. */
  title: string;
  /** Why, when the workflow said. */
  reason?: string;
  /** The values it proposes (what `edit` changes). */
  values: Record<string, unknown>;
  /** The roles whose members may decide it. */
  deciders: string[];
  /** The values a person may change; absent means all of them. */
  editable?: string[];
  workflowId: string;
  workflowName: string;
  stepId: string;
  /** An ISO string. */
  createdAt: string;
  /** A test run from an editor proposed it. */
  test?: boolean;
  /** Present once decided. */
  decision?: ProposalDecision;
  /** Who asked for it, when somebody did. */
  askedBy?: { userId?: string; name?: string; through?: ProposalThrough };
  /** Present once the rest of the workflow has ended, or paused. */
  outcome?: ProposalOutcome;
  /** True when the reader asked for it and does not decide it: `values` is then empty and there is no `reason`. */
  asked?: boolean;
  /** Why the rest of the workflow could not start after the decision, when it could not. */
  resumeError?: string;
  [field: string]: unknown;
}

/** Which proposals: `status` defaults to `'waiting'`; newest first. */
export interface ProposalQuery {
  status?: 'waiting' | 'approved' | 'rejected' | 'all';
  /** At most this many (the backend's default is 200, its most 1000). */
  limit?: number;
  skip?: number;
}

export interface DecideOptions {
  /** A sentence kept with the decision. */
  note?: string;
  /** `false`: answer once the rest of the workflow has started, not when it ends (`run` is then `{ executionId, started }`). */
  wait?: boolean;
}

/** A decision's answer: the proposal as decided, and the rest of the workflow's run (null when it could not start: see `proposal.resumeError`). */
export interface Decided {
  proposal: Proposal;
  run: { status?: string; output?: unknown; error?: string; executionId?: string; started?: boolean; [field: string]: unknown } | null;
}

export interface Proposals {
  /**
   * The proposals the signed-in person may decide (someone with admin access: all of them), newest first. `limit`
   * and `skip` count the ones this person may see. Nobody signed in: a {@link NodegxError} with status 401.
   */
  list(query?: ProposalQuery): Promise<Proposal[]>;
  /** Every one of them, page by page (`pageSize`, default 200, at most 1000). */
  all(query?: Pick<ProposalQuery, 'status'>, pageSize?: number): Promise<Proposal[]>;
  /** One proposal. Whoever asked for it gets a short form (`asked: true`). 403 for anyone else who does not decide it, 404 when there is none. */
  get(id: string): Promise<Proposal>;
  /** Approve it as proposed: the rest of the workflow runs with the proposed values. */
  approve(id: string, options?: DecideOptions): Promise<Decided>;
  /**
   * Approve it with these values changed (`{ price: 15 }`; the others stay as proposed). The backend refuses a value
   * the proposal does not have, or one its `editable` list does not open (400).
   */
  edit(id: string, values: Record<string, unknown>, options?: DecideOptions): Promise<Decided>;
  /** Reject it: the workflow takes its `rejected` route and what was proposed is not done. */
  reject(id: string, options?: DecideOptions): Promise<Decided>;
}

export function createClient(options: ClientOptions): Client {
  if (!options || typeof options.url !== 'string' || !/^https?:\/\//.test(options.url)) {
    throw new Error('createClient needs the backend\'s address: createClient({ url: "https://…" }).');
  }
  const base = options.url.replace(/\/+$/, '');
  const store = options.session ?? localSession(options.storageKey ?? `nodegx/${base}/session`);
  const retries = options.retries ?? 3;
  const doFetch = options.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const listeners = new Set<(u: NodegxUser | null) => void>();

  let sessionChanged = () => {};

  function setSession(s: NodegxSession | null): void {
    const before = store.get();
    store.set(s);
    if ((before?.token ?? null) !== (s?.token ?? null)) {
      for (const l of listeners) l(s ? s.user : null);
      sessionChanged();
    }
  }

  function headersFor(extra: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = { ...(options.headers ?? {}), ...extra };
    if (options.appId) headers['X-Parse-Application-Id'] = options.appId;
    if (options.key) headers.Authorization = `Bearer ${options.key}`;
    const session = store.get();
    if (session) headers['X-Parse-Session-Token'] = session.token;
    return headers;
  }

  /** The error a failed answer means, in the backend's words; 209 clears the session it was sent with. */
  function failure(res: Response, text: string, session: NodegxSession | null): NodegxError {
    let json: Record<string, unknown> | undefined;
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : undefined;
    } catch {
      json = undefined;
    }
    const code = typeof json?.code === 'number' ? json.code : undefined;
    const message = typeof json?.error === 'string' ? json.error : `The backend answered ${res.status}.`;
    if (code === 209) {
      if (session && store.get()?.token === session.token) setSession(null);
      return new NodegxError(message, { status: res.status, code, signedOut: true });
    }
    if (PLAN_LIMIT.test(text.trim())) {
      return new NodegxError('The app is past its Cloudflare plan\'s limit for now; try again later.', { status: res.status, overPlanLimit: true });
    }
    return new NodegxError(message, { status: res.status, code });
  }

  /** A failed `fetch`, with the reason Node hides in `cause` ("fetch failed (ECONNREFUSED)"). */
  function unreachable(e: unknown): NodegxError {
    const cause = (e as { cause?: { code?: string; message?: string } })?.cause;
    const why = cause?.code ?? cause?.message;
    return new NodegxError(`Could not reach the backend at ${base}: ${(e as Error)?.message ?? e}${why ? ` (${why})` : ''}`, { status: 0 });
  }

  /** Seconds the backend asked to wait, or NaN. */
  const retryAfter = (res: Response) => Number(res.headers.get('retry-after'));

  async function request<T>(method: string, path: string, body?: unknown, extra: Record<string, string> = {}, raw?: BodyInit): Promise<T> {
    const headers = headersFor(body !== undefined ? { ...extra, 'Content-Type': 'application/json' } : extra);
    const session = store.get();

    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await doFetch(base + path, { method, headers, body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body) });
      } catch (e) {
        throw unreachable(e);
      }
      const text = await res.text();
      if (res.ok) {
        try {
          return (text ? JSON.parse(text) : undefined) as T;
        } catch {
          return undefined as T;
        }
      }
      if ((res.status === 429 || res.status === 503) && attempt < retries && !PLAN_LIMIT.test(text.trim())) {
        const after = retryAfter(res);
        await new Promise((r) => setTimeout(r, after > 0 ? Math.min(after, 30) * 1000 : 250 * 2 ** attempt));
        continue;
      }
      throw failure(res, text, session);
    }
  }

  function wireOrder(order: Query['order']): string | undefined {
    if (order === undefined) return undefined;
    return (Array.isArray(order) ? order : [order]).map((o) => o.replace(/^(-?)id$/, '$1objectId')).join(',');
  }

  function records<T extends NodegxRecord>(collection: string): Records<T> {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(collection)) throw new Error(`"${collection}" is not a collection name.`);
    const path = `/classes/${collection}`;
    const one = (id: string) => `${path}/${encodeURIComponent(id)}`;

    async function find(q: Query = {}): Promise<T[]> {
      // A POST that carries a GET: the runtime's own shape, so a large filter never meets a URL length limit.
      const answer = await request<{ results: Record<string, unknown>[] }>('POST', path, {
        _method: 'GET',
        where: q.where,
        order: wireOrder(q.order),
        limit: q.limit,
        skip: q.skip,
        keys: q.keys?.join(',')
      });
      return answer.results.map((r) => fromWire<T>(r));
    }

    return {
      find,
      async first(q = {}) {
        const rows = await find({ ...q, limit: 1 });
        return rows[0] ?? null;
      },
      async get(id) {
        return fromWire<T>(await request<Record<string, unknown>>('GET', one(id)));
      },
      async create(fields) {
        const wire = toWire(fields as Record<string, unknown>);
        const answer = await request<Record<string, unknown>>('POST', path, wire);
        return fromWire<T>({ ...wire, ...answer });
      },
      async update(id, fields, opts) {
        const wire = toWire(fields as Record<string, unknown>);
        const extra: Record<string, string> = opts?.ifMatch ? { 'X-NodeGX-If': JSON.stringify(opts.ifMatch) } : {};
        const answer = await request<Record<string, unknown>>('PUT', one(id), wire, extra);
        return fromWire<T>({ ...wire, ...answer, objectId: id });
      },
      async remove(id) {
        await request('DELETE', one(id));
      },
      async upsert(field, fields) {
        const wire = toWire(fields as Record<string, unknown>);
        const answer = await request<Record<string, unknown>>('POST', path, wire, { 'X-NodeGX-Upsert': field });
        return fromWire<T & { upsert: 'created' | 'updated' }>({ ...wire, ...answer });
      },
      async all(q = {}, pageSize = 1000) {
        const out: T[] = [];
        for (let skip = 0; ; skip += pageSize) {
          const page = await find({ ...q, order: q.order ?? 'createdAt', limit: pageSize, skip });
          out.push(...page);
          if (page.length < pageSize) return out;
        }
      },
      async count(where) {
        const answer = await request<{ count?: number }>('POST', path, { _method: 'GET', where, limit: 0, count: 1 });
        return Number(answer?.count ?? 0);
      },
      async relate(id, field, targetCollection, targetId) {
        await request('PUT', one(id), relationOp('AddRelation', field, targetCollection, targetId));
      },
      async unrelate(id, field, targetCollection, targetId) {
        await request('PUT', one(id), relationOp('RemoveRelation', field, targetCollection, targetId));
      }
    };
  }

  /** The wire's relation write: a Pointer that names its class (without one the backend's schema gets `Relation<undefined>`). */
  function relationOp(op: 'AddRelation' | 'RemoveRelation', field: string, targetCollection: string, targetId: string) {
    return { [field]: { __op: op, objects: [{ __type: 'Pointer', className: targetCollection, objectId: targetId }] } };
  }

  function sessionFrom(wire: Record<string, unknown>): NodegxSession {
    const token = wire.sessionToken;
    if (typeof token !== 'string') throw new NodegxError('The backend signed in without a session.', { status: 200 });
    const { authOutcome: _o, authNotice: _n, ...person } = wire;
    return { token, user: fromWire<NodegxUser>(person) };
  }

  const auth: Auth = {
    get user() {
      return store.get()?.user ?? null;
    },
    async signUp(fields) {
      const wire = toWire(fields);
      const answer = await request<Record<string, unknown>>('POST', '/users', wire);
      // `POST /users` answers the id, the date and the token only; what the caller sent is the rest of the person.
      const { password: _password, ...shown } = wire;
      const s = sessionFrom({ ...shown, ...answer });
      setSession(s);
      return s.user;
    },
    async logIn(username, password) {
      // `_method: 'GET'`: the login tunnel the wire has always used.
      const s = sessionFrom(await request<Record<string, unknown>>('POST', '/login', { username, password, _method: 'GET' }));
      setSession(s);
      return s.user;
    },
    async signInAsGuest() {
      const s = sessionFrom(await request<Record<string, unknown>>('POST', '/auth/guest', {}));
      setSession(s);
      return s.user;
    },
    async keepGuest(fields) {
      if (!store.get()) throw new NodegxError('Nobody is signed in.', { status: 401, signedOut: true });
      const s = sessionFrom(await request<Record<string, unknown>>('POST', '/auth/guest/upgrade', fields));
      setSession(s);
      return s.user;
    },
    async logOut() {
      if (!store.get()) return;
      try {
        await request('POST', '/logout', {});
      } catch (e) {
        if (!(e instanceof NodegxError && e.signedOut)) throw e;
      } finally {
        setSession(null);
      }
    },
    async me() {
      const s = store.get();
      if (!s) return null;
      try {
        const user = fromWire<NodegxUser>(await request<Record<string, unknown>>('GET', '/users/me'));
        setSession({ token: s.token, user });
        return user;
      } catch (e) {
        if (e instanceof NodegxError && e.signedOut) return null;
        throw e;
      }
    },
    async requestMagicLink(email, redirect) {
      const back = redirect ?? hereWithoutSignIn();
      await request('POST', '/auth/magic-link', back === undefined ? { email } : { email, redirect: back });
    },
    async requestEmailCode(email) {
      await request('POST', '/auth/email-code', { email });
    },
    async verifyEmailCode(email, code) {
      const s = sessionFrom(await request<Record<string, unknown>>('POST', '/auth/email-code/verify', { email, code }));
      setSession(s);
      return s.user;
    },
    signInWith(provider, opts = {}) {
      if (!/^[A-Za-z0-9_-]+$/.test(provider)) throw new Error(`"${provider}" is not a sign-in provider name.`);
      const back = opts.redirect ?? hereWithoutSignIn();
      const target = `${base}/oauth/${provider}/start${back ? `?redirect=${encodeURIComponent(back)}` : ''}`;
      const loc = (globalThis as { location?: Location }).location;
      if (opts.go !== false && loc && typeof loc.assign === 'function') loc.assign(target);
      return target;
    },
    async completeSignIn(url) {
      const here = url ?? (globalThis as { location?: Location }).location?.href;
      if (!here) return null;
      const address = new URL(here);
      const refused = address.searchParams.get(SIGN_IN_ERROR_PARAM);
      const code = address.searchParams.get(SIGN_IN_PARAM);
      if (url === undefined && (code || refused)) forgetSignInParams(address);
      if (refused) throw new NodegxError(refused, { status: 400 });
      if (!code) return null;
      const s = sessionFrom(await request<Record<string, unknown>>('POST', '/oauth/exchange', { code }));
      setSession(s);
      return s.user;
    },
    async updateMe(fields) {
      const s = store.get();
      if (!s) throw new NodegxError('Nobody is signed in.', { status: 401, signedOut: true });
      const wire = toWire(fields);
      await request('PUT', `/users/${encodeURIComponent(s.user.id)}`, wire);
      const user = { ...s.user, ...fromWire<NodegxUser>(wire) };
      setSession({ token: s.token, user });
      return user;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };

  const functions: Functions = {
    async call<R>(name: string, params: Record<string, unknown> = {}) {
      const answer = await request<{ result?: R }>('POST', `/functions/${encodeURIComponent(name)}`, params);
      return fromWireDeep(answer?.result) as R;
    }
  };

  const files: Files = {
    async upload(name, data, opts = {}) {
      const extra: Record<string, string> = {};
      if (opts.private) extra['X-NodeGX-File-Private'] = 'true';
      if (opts.readers?.length) extra['X-NodeGX-File-Readers'] = opts.readers.join(',');
      // The bytes are the body: the backend reads them raw and sniffs the type, so no JSON content type is sent.
      const raw: BodyInit = typeof data === 'string' ? data : (data as BodyInit);
      return request<StoredFile>('POST', `/files/${encodeURIComponent(name)}`, undefined, extra, raw);
    },
    async url(name) {
      const answer = await request<{ url: string; expiresAt: string }>('GET', `/files/${encodeURIComponent(name)}/sign`);
      return { url: answer.url, expiresAt: answer.expiresAt };
    },
    async remove(name) {
      await request('DELETE', `/files/${encodeURIComponent(name)}`);
    }
  };

  // ---- A person in the loop (P139's routes; OVN1212-PROPOSEPAGELESS) -------------------------------------------
  const proposalPath = (id: string) => {
    if (typeof id !== 'string' || !id) throw new Error('A proposal is named by its id.');
    return `/proposals/${encodeURIComponent(id)}`;
  };

  async function listProposals(q: ProposalQuery = {}): Promise<Proposal[]> {
    const params: string[] = [];
    if (q.status) params.push(`status=${encodeURIComponent(q.status)}`);
    if (q.limit !== undefined) params.push(`limit=${Math.floor(q.limit)}`);
    if (q.skip) params.push(`skip=${Math.floor(q.skip)}`);
    const answer = await request<{ proposals?: Proposal[] }>('GET', `/proposals${params.length ? `?${params.join('&')}` : ''}`);
    return answer?.proposals ?? [];
  }

  async function decide(id: string, decision: 'approve' | 'edit' | 'reject', values: Record<string, unknown> | undefined, opts: DecideOptions = {}): Promise<Decided> {
    const body: Record<string, unknown> = { decision };
    if (values !== undefined) body.values = values;
    if (opts.note !== undefined) body.note = opts.note;
    if (opts.wait === false) body.wait = false;
    return request<Decided>('POST', `${proposalPath(id)}/decide`, body);
  }

  const proposals: Proposals = {
    list: listProposals,
    async all(q = {}, pageSize = 200) {
      // Newest first, so one that arrives between two pages pushes a row onto the next page: say each id once.
      const seen = new Map<string, Proposal>();
      // The backend answers at most 1000 a page: a larger page size would read one short page as the end.
      pageSize = Math.min(Math.max(Math.floor(pageSize) || 200, 1), 1000);
      for (let skip = 0; ; skip += pageSize) {
        const page = await listProposals({ status: q.status, limit: pageSize, skip });
        const before = seen.size;
        for (const p of page) if (!seen.has(p.id)) seen.set(p.id, p);
        // A page that brings nothing new ends it too: a backend older than `skip` answers the first page every time.
        if (page.length < pageSize || seen.size === before) return [...seen.values()];
      }
    },
    async get(id) {
      return (await request<{ proposal: Proposal }>('GET', proposalPath(id))).proposal;
    },
    approve: (id, opts) => decide(id, 'approve', undefined, opts),
    async edit(id, values, opts) {
      if (!values || typeof values !== 'object' || Array.isArray(values)) {
        throw new Error('edit needs the values you changed, by name: proposals.edit(id, { price: 15 }).');
      }
      return decide(id, 'edit', values, opts);
    },
    reject: (id, opts) => decide(id, 'reject', undefined, opts)
  };

  // ---- Live updates (BOS-001 §8) -------------------------------------------------------------------------------
  // One stream holds at most one filter per collection: a frame names its collection and not its subscription, so a
  // second filter on the same collection gets a stream of its own (the export's D46, generalised).

  interface Live {
    c: string;
    where?: Record<string, unknown>;
    key: string;
    on: (e: LiveEvent<NodegxRecord>) => void;
    /** The matching rows (with `load`), else null. */
    held: Map<string, NodegxRecord> | null;
    load: boolean;
    /** Frames that arrive while the rows are read, applied after. */
    buffer: [string, NodegxRecord][] | null;
    /** The stream generation this subscription was last synced on. */
    gen: number;
    ready: boolean;
    done: boolean;
    resolve(rows: NodegxRecord[]): void;
    reject(e: NodegxError): void;
    stream?: Stream;
  }
  interface Stream {
    subs: Set<Live>;
    ctl?: AbortController;
    id?: string;
    gen: number;
    tries: number;
    timer?: ReturnType<typeof setTimeout>;
    posting: Promise<void>;
  }
  const streams = new Set<Stream>();
  const OFF = 'This backend has no live updates';

  const emit = (sub: Live, e: LiveEvent<NodegxRecord>) => {
    if (sub.done && e.type !== 'error') return;
    try {
      sub.on(e);
    } catch (err) {
      console.error('[@nodegx/client] a live update handler threw', err);
    }
  };

  /** End one subscription: before it was ready its `ready` rejects; after, it hears an `error`. */
  function end(sub: Live, error?: NodegxError): void {
    if (sub.done) return;
    sub.done = true;
    const s = sub.stream;
    if (s) {
      s.subs.delete(sub);
      if (!s.subs.size) stop(s);
      else post(s);
    }
    if (!sub.ready) sub.reject(error ?? new NodegxError('The subscription was closed before it was ready.', { status: 0 }));
    else if (error) emit(sub, { type: 'error', error });
  }

  function stop(s: Stream): void {
    s.gen++;
    s.id = undefined;
    clearTimeout(s.timer);
    s.ctl?.abort();
    streams.delete(s);
  }

  /** The stream went down: subscriptions not yet ready fail; the rest wait 1 s, 2 s, 4 s … 30 s and reopen. */
  function drop(s: Stream, gen: number, error: NodegxError, waitSeconds = NaN): void {
    if (gen !== s.gen) return;
    s.gen++;
    s.id = undefined;
    s.ctl?.abort();
    for (const sub of [...s.subs]) if (!sub.ready) end(sub, error);
    if (!s.subs.size) return stop(s);
    s.timer = setTimeout(() => open(s), waitSeconds > 0 ? waitSeconds * 1000 : Math.min(30000, 1000 * 2 ** s.tries++));
  }

  /** Nothing to retry (no realtime here, refused): every subscription on the stream ends. */
  function fatal(s: Stream, gen: number, error: NodegxError): void {
    if (gen !== s.gen) return;
    stop(s);
    for (const sub of [...s.subs]) end(sub, error);
  }

  async function open(s: Stream): Promise<void> {
    const gen = ++s.gen;
    const ctl = (s.ctl = new AbortController());
    s.id = undefined;
    const session = store.get();
    const hello = setTimeout(() => drop(s, gen, new NodegxError(`${OFF}: no live stream opened within 15 s.`, { status: 0 })), 15000);
    try {
      const res = await doFetch(base + '/realtime', { headers: headersFor({ Accept: 'text/event-stream' }), signal: ctl.signal });
      if (gen !== s.gen) return;
      if (!res.ok) {
        const text = await res.text();
        const error = res.status === 404 ? new NodegxError(`${OFF} (GET /realtime answered 404).`, { status: 404 }) : failure(res, text, session);
        // A 209 has cleared the session, which reopens every stream as nobody; the rest wait and retry, or end.
        if (res.status === 429 || res.status === 503) drop(s, gen, error, retryAfter(res));
        else if (!error.signedOut) fatal(s, gen, error);
        return;
      }
      if (!/text\/event-stream/.test(res.headers.get('content-type') ?? '') || !res.body) {
        return fatal(s, gen, new NodegxError(`${OFF}: GET /realtime did not answer a stream.`, { status: res.status }));
      }
      const reader = res.body.getReader();
      const text = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done || gen !== s.gen) break;
        buf += text.decode(value, { stream: true }).replace(/\r/g, '');
        for (let i; (i = buf.indexOf('\n\n')) >= 0; ) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          let event = '';
          let data = '';
          for (const line of block.split('\n')) {
            const at = line.indexOf(':');
            if (at <= 0) continue;
            const v = line.slice(at + 1).replace(/^ /, '');
            if (line.startsWith('event:')) event = v;
            else if (line.startsWith('data:')) data += v;
          }
          if (gen !== s.gen) return;
          if (event === 'connected') {
            clearTimeout(hello);
            s.id = (JSON.parse(data) as { clientId: string }).clientId;
            post(s);
          } else if (event === 'change') {
            const f = JSON.parse(data) as { action: string; collection: string; record: Record<string, unknown> };
            const row = fromWire<NodegxRecord>(f.record);
            for (const sub of s.subs) if (sub.c === f.collection) apply(sub, f.action, row);
          } else if (event === 'resync') {
            for (const sub of s.subs) if (sub.ready) sync(sub, (JSON.parse(data) as { reason?: string }).reason ?? 'resync');
          }
        }
      }
      drop(s, gen, new NodegxError('The live stream ended.', { status: 0 }));
    } catch (e) {
      drop(s, gen, unreachable(e));
    } finally {
      clearTimeout(hello);
    }
  }

  /** Send the stream's whole set (the backend replaces it), one POST at a time, then sync what it accepted. */
  function post(s: Stream): void {
    s.posting = s.posting.then(async () => {
      const gen = s.gen;
      const clientId = s.id;
      if (!clientId || !s.subs.size) return;
      const byCollection = new Map<string, Live>();
      for (const sub of s.subs) byCollection.set(sub.c, sub);
      let answer: { accepted?: { collection: string }[]; rejected?: { collection: string; reason: string }[] };
      try {
        answer = await request('POST', '/realtime/subscriptions', {
          clientId,
          subscriptions: [...byCollection.values()].map((sub) => ({ collection: sub.c, filter: sub.where, leave: true, wire: true }))
        });
      } catch (e) {
        // A 404: the backend no longer knows this stream (it restarted); open a new one.
        return drop(s, gen, e as NodegxError);
      }
      if (gen !== s.gen) return;
      s.tries = 0;
      for (const r of answer.rejected ?? []) {
        for (const sub of [...s.subs]) if (sub.c === r.collection) end(sub, new NodegxError(`Live updates on "${r.collection}" were refused: ${r.reason}`, { status: 403 }));
      }
      const accepted = new Set((answer.accepted ?? []).map((a) => a.collection));
      for (const sub of [...s.subs]) {
        if (accepted.has(sub.c) && sub.gen !== gen) {
          sub.gen = gen;
          void sync(sub, 'reconnect');
        }
      }
    }).catch((e) => console.error('[@nodegx/client] a live subscription could not be registered', e));
  }

  /** Read the rows again (or, without `load`, say `resync`), and say what changed since the rows it held. */
  async function sync(sub: Live, reason: string): Promise<void> {
    if (!sub.load) {
      if (sub.ready) return emit(sub, { type: 'resync', reason });
      sub.ready = true;
      return sub.resolve([]);
    }
    if (sub.buffer) return;
    sub.buffer = [];
    let rows: NodegxRecord[];
    try {
      rows = await records(sub.c).all({ where: sub.where });
    } catch (e) {
      sub.buffer = null;
      // A read that could not reach the backend (a socket the restart reset) is a drop: the stream reopens and syncs
      // again. Only a refusal, or a first read, ends the subscription.
      const s = sub.stream;
      if ((e as NodegxError).status === 0 && sub.ready && s) return drop(s, s.gen, e as NodegxError);
      return end(sub, e as NodegxError);
    }
    const now = new Map(rows.map((r) => [r.id, r]));
    // What arrived while the rows were read, by age: a frame never takes a row back to an older version.
    for (const [action, row] of sub.buffer) {
      const had = now.get(row.id);
      if (action === 'delete' || action === 'leave') now.delete(row.id);
      else if (!had || !((row.updatedAt ?? '') < (had.updatedAt ?? ''))) now.set(row.id, row);
    }
    sub.buffer = null;
    if (sub.done) return;
    const before = sub.held;
    sub.held = now;
    if (!sub.ready) {
      sub.ready = true;
      return sub.resolve([...now.values()]);
    }
    for (const [id, row] of now) {
      const had = before?.get(id);
      if (!had) emit(sub, { type: 'enter', record: row });
      else if (had.updatedAt !== row.updatedAt) emit(sub, { type: 'update', record: row });
    }
    for (const [id, row] of before ?? []) if (!now.has(id)) emit(sub, { type: 'leave', record: row });
  }

  function apply(sub: Live, action: string, row: NodegxRecord): void {
    if (sub.buffer) return void sub.buffer.push([action, row]);
    if (!sub.ready) return;
    const held = sub.held;
    const type = action as 'create' | 'update' | 'delete' | 'leave';
    if (!held) return emit(sub, { type, record: row });
    const had = held.has(row.id);
    if (type === 'delete' || type === 'leave') {
      if (held.delete(row.id)) emit(sub, { type, record: row });
      return;
    }
    held.set(row.id, row);
    emit(sub, { type: had ? 'update' : type === 'create' ? 'create' : 'enter', record: row });
  }

  // The person changed: every stream reopens with the new session, and each subscription says what that changed.
  sessionChanged = () => {
    for (const s of streams) {
      s.tries = 0;
      clearTimeout(s.timer);
      s.ctl?.abort();
      void open(s);
    }
  };

  const realtime: Realtime = {
    subscribe<T extends NodegxRecord>(collection: string, opts: LiveOptions = {}, onEvent: (e: LiveEvent<T>) => void): Subscription<T> {
      records(collection); // the same name check
      let resolve!: (rows: NodegxRecord[]) => void;
      let reject!: (e: NodegxError) => void;
      const ready = new Promise<NodegxRecord[]>((y, n) => ((resolve = y), (reject = n)));
      ready.catch(() => {}); // the caller may never await it; `error` events and `close` still work
      const sub: Live = {
        c: collection,
        where: opts.where,
        key: JSON.stringify(opts.where ?? null),
        on: onEvent as (e: LiveEvent<NodegxRecord>) => void,
        held: null,
        load: opts.load !== false,
        buffer: null,
        gen: -1,
        ready: false,
        done: false,
        resolve,
        reject
      };
      let s = [...streams].find((x) => [...x.subs].every((o) => o.c !== collection || o.key === sub.key));
      if (!s) {
        s = { subs: new Set(), gen: 0, tries: 0, posting: Promise.resolve() };
        streams.add(s);
        s.subs.add(sub);
        sub.stream = s;
        void open(s);
      } else {
        s.subs.add(sub);
        sub.stream = s;
        post(s);
      }
      return {
        ready: ready as Promise<T[]>,
        get rows() {
          return [...(sub.held?.values() ?? [])] as T[];
        },
        close: () => end(sub)
      };
    },
    record(collection, id, onEvent) {
      return realtime.subscribe(collection, { where: { objectId: id } }, onEvent);
    },
    close() {
      for (const s of [...streams]) for (const sub of [...s.subs]) end(sub);
    }
  };

  return { url: base, auth, records, functions, files, realtime, proposals, request: (m, p, b, h) => request(m, p, b, h) };
}

/** The parameters a provider or a magic link comes back with (the backend's `HANDOFF_PARAM` / `ERROR_PARAM`). */
const SIGN_IN_PARAM = 'nodegx_auth';
const SIGN_IN_ERROR_PARAM = 'nodegx_auth_error';

/** This page's address without a sign-in's return parameters, or undefined outside a browser. */
function hereWithoutSignIn(): string | undefined {
  const href = (globalThis as { location?: Location }).location?.href;
  if (!href || !/^https?:/.test(href)) return undefined;
  const u = new URL(href);
  u.searchParams.delete(SIGN_IN_PARAM);
  u.searchParams.delete(SIGN_IN_ERROR_PARAM);
  return u.toString();
}

/** Take the one-time code out of the address bar, so a reload or a shared link does not carry it. */
function forgetSignInParams(address: URL): void {
  address.searchParams.delete(SIGN_IN_PARAM);
  address.searchParams.delete(SIGN_IN_ERROR_PARAM);
  const h = (globalThis as { history?: History }).history;
  try {
    h?.replaceState?.(h.state, '', address.toString());
  } catch {
    /* a sandboxed page may refuse; the code is single-use anyway */
  }
}
