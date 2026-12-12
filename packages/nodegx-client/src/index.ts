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

export function createClient(options: ClientOptions): Client {
  if (!options || typeof options.url !== 'string' || !/^https?:\/\//.test(options.url)) {
    throw new Error('createClient needs the backend\'s address: createClient({ url: "https://…" }).');
  }
  const base = options.url.replace(/\/+$/, '');
  const store = options.session ?? localSession(options.storageKey ?? `nodegx/${base}/session`);
  const retries = options.retries ?? 3;
  const doFetch = options.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const listeners = new Set<(u: NodegxUser | null) => void>();

  function setSession(s: NodegxSession | null): void {
    const before = store.get();
    store.set(s);
    if ((before?.token ?? null) !== (s?.token ?? null)) for (const l of listeners) l(s ? s.user : null);
  }

  async function request<T>(method: string, path: string, body?: unknown, extra: Record<string, string> = {}, raw?: BodyInit): Promise<T> {
    const headers: Record<string, string> = { ...(options.headers ?? {}), ...extra };
    if (options.appId) headers['X-Parse-Application-Id'] = options.appId;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.key) headers.Authorization = `Bearer ${options.key}`;
    const session = store.get();
    if (session) headers['X-Parse-Session-Token'] = session.token;

    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await doFetch(base + path, { method, headers, body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body) });
      } catch (e) {
        throw new NodegxError(`Could not reach the backend at ${base}: ${(e as Error)?.message ?? e}`, { status: 0 });
      }
      const text = await res.text();
      let json: Record<string, unknown> | undefined;
      try {
        json = text ? (JSON.parse(text) as Record<string, unknown>) : undefined;
      } catch {
        json = undefined;
      }
      if (res.ok) return json as T;

      if ((res.status === 429 || res.status === 503) && attempt < retries && !PLAN_LIMIT.test(text.trim())) {
        const after = Number(res.headers.get('retry-after'));
        await new Promise((r) => setTimeout(r, Number.isFinite(after) && after > 0 ? Math.min(after, 30) * 1000 : 250 * 2 ** attempt));
        continue;
      }
      const code = typeof json?.code === 'number' ? json.code : undefined;
      const message = typeof json?.error === 'string' ? json.error : `The backend answered ${res.status}.`;
      if (code === 209) {
        if (session) setSession(null);
        throw new NodegxError(message, { status: res.status, code, signedOut: true });
      }
      if (PLAN_LIMIT.test(text.trim())) {
        throw new NodegxError('The app is past its Cloudflare plan\'s limit for now; try again later.', { status: res.status, overPlanLimit: true });
      }
      throw new NodegxError(message, { status: res.status, code });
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

  return { url: base, auth, records, functions, files, request: (m, p, b, h) => request(m, p, b, h) };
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
