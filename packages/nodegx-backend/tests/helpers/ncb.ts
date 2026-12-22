/**
 * P143 (the approval page's upgrades) — what every NCB test shares: a target backend reached over HTTP (a
 * `BackendService` in this process, or the Worker under `wrangler dev`), and a stand-in for Brevo's transactional API
 * on 127.0.0.1 that keeps every mail it is sent.
 *
 * The cases are written once, against a {@link Target}, and run twice: by each upgrade's own Node file, and by
 * `ncb-workerd.test.ts` against one Worker bundled from this checkout. So a case may only use what both offer: HTTP to
 * `base`, the admin token, and the mailbox.
 */
import * as http from 'http';
import type { AddressInfo } from 'net';

export interface BrevoMail {
  apiKey: string;
  body: {
    sender: { email: string; name?: string };
    to: Array<{ email: string }>;
    subject: string;
    textContent: string;
    htmlContent?: string;
    replyTo?: { email: string };
  };
}

export interface FakeBrevo {
  endpoint: string;
  mails: BrevoMail[];
  /** The next answers, in order, before the default 201 (e.g. `[{ status: 401, body: {...} }]`). */
  failNext(...answers: Array<{ status: number; body: unknown }>): void;
  /** The newest mail to `to` that arrives after `since` mails, waited for. */
  waitFor(to: string, since: number, ms?: number): Promise<BrevoMail | undefined>;
  close(): Promise<void>;
}

/** A stand-in for `POST https://api.brevo.com/v3/smtp/email`. Answers 201 `{ messageId }` unless told otherwise. */
export async function fakeBrevo(): Promise<FakeBrevo> {
  const mails: BrevoMail[] = [];
  const queued: Array<{ status: number; body: unknown }> = [];
  let n = 0;
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const next = queued.shift();
      if (next) {
        res.writeHead(next.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(next.body));
        return;
      }
      if (req.method !== 'POST' || req.url !== '/v3/smtp/email') {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ code: 'not_found', message: `no ${req.method} ${req.url}` }));
        return;
      }
      mails.push({ apiKey: String(req.headers['api-key'] || ''), body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ messageId: `<fake-${++n}@brevo.test>` }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    endpoint: `http://127.0.0.1:${port}/v3/smtp/email`,
    mails,
    failNext: (...answers) => queued.push(...answers),
    async waitFor(to, since, ms = 5000) {
      const until = Date.now() + ms;
      while (Date.now() < until) {
        const found = mails.slice(since).filter((m) => m.body.to.some((t) => t.email === to));
        if (found.length) return found[found.length - 1];
        await new Promise((r) => setTimeout(r, 25));
      }
      return undefined;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve()))
  };
}

export interface Target {
  base: string;
  adminToken: string;
  brevo: FakeBrevo;
}

/** The fields the cases read off an answer. Each belongs to the route that answers it; a list's rows are cast where they are read. */
export interface AnswerBody {
  objectId: string;
  sessionToken: string;
  username: string;
  email: string;
  name: string;
  url: string;
  secret: string;
  verdict: string;
  error: string;
  code: number;
  hasApiKey: boolean;
  configured: boolean;
  notConfiguredReason: string;
  run: { status: string };
  results: unknown[];
  entries: unknown[];
  config: {
    privateByDefault: boolean;
    newCollections?: string;
    sessions: { carry: string; idleDays: number; maxDays: number | null };
    emailCode: { sendsPerAddress: number };
    collections: Record<string, { appendOnly?: boolean }>;
  };
}

export interface Reply<T = AnswerBody> {
  status: number;
  json: T;
  headers: Headers;
}

export async function call<T = AnswerBody>(base: string, method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply<T>> {
  const r = await fetch(base + p, {
    method,
    headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : typeof body === 'string' || body instanceof Uint8Array ? (body as BodyInit) : JSON.stringify(body),
    redirect: 'manual'
  });
  const text = await r.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: r.status, json: json as T, headers: r.headers };
}

/** The calls a case makes, bound to one target. */
export function client(get: () => Target) {
  const t = () => get();
  return {
    admin: () => ({ authorization: `Bearer ${t().adminToken}` }),
    as: (sessionToken: string) => ({ 'x-parse-session-token': sessionToken }),
    req: <T = AnswerBody>(method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => call<T>(t().base, method, p, body, headers)
  };
}

/** Send mail through the fake Brevo, from a sender a test can recognise. */
export async function useBrevo(get: () => Target, apiKey = 'xkeysib-test-key'): Promise<void> {
  const c = client(get);
  const r = await c.req(
    'PUT',
    '/admin/email/config',
    {
      config: { enabled: true, transport: 'brevo', api: { endpoint: get().brevo.endpoint }, fromAddress: 'approvals@studio.test', fromName: 'Studio' },
      apiKey
    },
    c.admin()
  );
  if (r.status !== 200) throw new Error(`email config: ${r.status} ${JSON.stringify(r.json)}`);
}

/** A sign-up through the public door, answering `{ objectId, sessionToken }`. */
export async function signUp(get: () => Target, username: string): Promise<{ objectId: string; sessionToken: string }> {
  const r = await client(get).req('POST', '/users', { username, password: `pw-${username}-123`, email: `${username}@example.test` });
  if (r.status !== 201) throw new Error(`sign-up ${username}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A locked policy with public sign-up: what an approval page starts from. Cases add their own collections' rules. */
export const NCB_POLICY = {
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' },
    creatorOwns: true
  },
  collections: {},
  functions: {},
  files: { upload: 'authenticated', read: 'authenticated', delete: 'nobody' },
  signup: 'public'
};

/**
 * A `BackendService` in this process on a fresh data dir, with a fake Brevo beside it. `restart()` stops it and
 * starts a new one on the SAME data dir, which is what a Worker's evicted object does (NCB-004).
 */
export async function nodeTarget(
  name: string
): Promise<{ target: Target; dataDir: string; service(): import('../../src/service').BackendService; restart(): Promise<void>; stop(): Promise<void> }> {
  // Required lazily so the helper stays importable by files that never start a service.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs') as typeof import('fs');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const os = require('os') as typeof import('os');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const path = require('path') as typeof import('path');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { BackendService } = require('../../src/service') as typeof import('../../src/service');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), `nodegx-${name}-`));
  fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(NCB_POLICY));
  const brevo = await fakeBrevo();
  const target: Target = { base: '', adminToken: 't0k', brevo };
  let service: InstanceType<typeof BackendService> | null = null;
  const start = async () => {
    service = new BackendService({ dataDir, port: 0, backendId: name, backendName: 'Approvals', authToken: 't0k' });
    target.base = (await service.start()).listen.url.replace(/\/$/, '');
  };
  await start();
  return {
    target,
    dataDir,
    service: () => service as InstanceType<typeof BackendService>,
    async restart() {
      if (service) await service.stop();
      await start();
    },
    async stop() {
      if (service) await service.stop();
      await brevo.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  };
}
