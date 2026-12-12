/**
 * OVN1212-GUESTPAGESUNTAUGHT (n9-final-stranger, 2026-12-12): a NodeGX app with pages signs a player in as a guest,
 * and later keeps the account.
 *
 * The word-game stranger built its own guest (a random name and password in the browser's storage) because the
 * backend's `/auth/guest` and `/auth/guest/upgrade` were reachable only from `@nodegx/client`. `Noodl.Users` now has
 * `signInAsGuest()` and `keepGuest({ email, password })` beside `logIn`.
 *
 * Graded on the real wire: the real `Noodl.Users`, the real `UserService` and auth adapter, and a real NodeGX backend,
 * reached through an `XMLHttpRequest` that forwards to `fetch`. A guest is signed in, makes a record that is theirs,
 * keeps the account, and then signs in with the address and password as the same account, the record still theirs.
 * Control: on HEAD the first case fails (`signInAsGuest` is not a function).
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { spawn, type ChildProcess } from 'child_process';
import * as net from 'net';

import NoodlRuntime from '@noodl/runtime';

/** The built backend, run as a process (this package's ts-jest targets ES5 and cannot compile its source). */
const BACKEND_CLI = path.join(__dirname, '..', '..', 'nodegx-backend', 'dist', 'cli.js');
const describeOrSkip = fs.existsSync(BACKEND_CLI) ? describe : describe.skip;

const freePort = () =>
  new Promise<number>((resolve) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as net.AddressInfo).port;
      srv.close(() => resolve(port));
    });
  });

jest.setTimeout(60000);

const POLICY = {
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

/** An `XMLHttpRequest` that sends the request for real. */
class FetchXHR {
  onreadystatechange: (() => void) | null = null;
  readyState = 0;
  status = 0;
  response = '';
  responseText = '';
  private method = 'GET';
  private url = '';
  private headers: Record<string, string> = {};
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body?: string) {
    fetch(this.url, { method: this.method, headers: this.headers, body: this.method === 'GET' ? undefined : body }).then(
      async (res) => {
        this.status = res.status;
        this.response = this.responseText = await res.text();
        this.readyState = 4;
        this.onreadystatechange?.();
      },
      () => {
        this.status = 0;
        this.readyState = 4;
        this.onreadystatechange?.();
      }
    );
  }
}

describeOrSkip('OVN1212-GUESTPAGESUNTAUGHT: Noodl.Users signs a guest in and keeps the account', () => {
  let dataDir: string;
  let child: ChildProcess;
  let endpoint: string;
  let storage: Record<string, string>;
  let users: any;
  const saved: Record<string, unknown> = {};

  const wire = async (method: string, p: string, body?: unknown, token?: string) => {
    const res = await fetch(endpoint + p, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { 'x-parse-session-token': token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, any> };
  };
  const token = () => JSON.parse(storage['Parse/ovn1212g/currentUser'] ?? '{}').sessionToken as string | undefined;

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-ovn1212-guests-'));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(POLICY));
    const port = await freePort();
    child = spawn(process.execPath, [BACKEND_CLI, 'serve', '--data-dir', dataDir, '--port', String(port), '--host', '127.0.0.1', '--backend-id', 'ovn1212g'], {
      stdio: ['ignore', 'ignore', 'ignore']
    });
    endpoint = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 200; i++) {
      const up = await fetch(endpoint + '/health').then((r) => r.status, () => 0);
      if (up && up < 500) break;
      await new Promise((r) => setTimeout(r, 100));
    }

    saved.instance = (NoodlRuntime as unknown as { instance?: unknown }).instance;
    saved.xhr = (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest;
    (NoodlRuntime as unknown as { instance?: unknown }).instance = {
      getMetaData: (key: string) => (key === 'cloudservices' ? { endpoint, appId: 'ovn1212g', type: 'nodegx' } : undefined)
    };
    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = FetchXHR;
    storage = {};
    (globalThis as { localStorage?: unknown }).localStorage = storage;
    users = (await import('../src/api/users')).default;
  });

  afterAll(async () => {
    (NoodlRuntime as unknown as { instance?: unknown }).instance = saved.instance;
    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = saved.xhr;
    delete (globalThis as { localStorage?: unknown }).localStorage;
    if (child) {
      child.kill();
      await new Promise((r) => child.once('exit', r));
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  let guestId: string;
  let saveId: string;

  it('signInAsGuest: the page is signed in as a new guest, and what it makes is its own', async () => {
    await users.signInAsGuest();
    expect(users.Current?.id).toBeTruthy();
    expect(users.Current?.username).toMatch(/^guest-/);
    guestId = users.Current.id;
    expect(token()).toBeTruthy();

    const save = await wire('POST', '/classes/Save', { level: 3 }, token());
    expect(save.status).toBe(201);
    saveId = save.json.objectId;
    expect((await wire('GET', `/classes/Save/${saveId}`)).status).toBe(403);
  });

  it('keepGuest: the same account gets an address and a password, and stays signed in', async () => {
    await users.keepGuest({ email: 'pip@example.com', password: 'pw-pip-123' });
    expect(users.Current?.id).toBe(guestId);
    expect(users.Current?.email).toBe('pip@example.com');
    expect((await wire('GET', `/classes/Save/${saveId}`, undefined, token())).json.level).toBe(3);
  });

  it('then logIn with the address reaches the same account and its saves', async () => {
    await users.Current.logOut();
    expect(users.Current).toBeUndefined();
    await users.logIn({ username: 'pip@example.com', password: 'pw-pip-123' });
    expect(users.Current?.id).toBe(guestId);
    expect((await wire('GET', `/classes/Save/${saveId}`, undefined, token())).json.level).toBe(3);
  });

  it('keepGuest with nobody signed in is refused in words, and sends nothing', async () => {
    await users.Current.logOut();
    await expect(users.keepGuest({ email: 'x@example.com', password: 'pw' })).rejects.toMatch(/Nobody is signed in/);
  });

  // OVN1212-STALESESSIONJAM: the backend ended the session (a password change ends them all); the page still holds it.
  const endSessionOnTheBackend = async () => {
    const dead = token();
    expect(dead).toBeTruthy();
    expect((await wire('POST', '/logout', {}, dead)).status).toBe(200);
    expect((await wire('GET', '/users/me', undefined, dead)).status).toBeGreaterThanOrEqual(400);
  };

  it('STALESESSIONJAM: after the backend ends the session, Log In with good details signs in', async () => {
    await users.logIn({ username: 'pip@example.com', password: 'pw-pip-123' });
    await endSessionOnTheBackend();
    await users.logIn({ username: 'pip@example.com', password: 'pw-pip-123' });
    expect(users.Current?.id).toBe(guestId);
    expect((await wire('GET', '/users/me', undefined, token())).status).toBe(200);
  });

  it('STALESESSIONJAM: after the backend ends the session, Log Out signs the page out', async () => {
    await endSessionOnTheBackend();
    await users.Current.logOut();
    expect(users.Current).toBeUndefined();
    expect(token()).toBeUndefined();
  });

  // OVN1212-LOGINPOSITIONAL: `logIn(email, password)`, the shape @nodegx/client and most libraries use, was refused as a
  // wrong password because neither value was sent.
  it('LOGINPOSITIONAL: logIn(email, password) signs in, as logIn({ username, password }) does', async () => {
    await users.logIn('pip@example.com', 'pw-pip-123');
    expect(users.Current?.id).toBe(guestId);
    await users.Current.logOut();
  });

  it('LOGINPOSITIONAL: signUp with something other than an object says what it takes, and sends nothing', async () => {
    await expect(users.signUp('kim@example.com', 'pw')).rejects.toMatch(/signUp takes \{ username, password/);
    expect(users.Current).toBeUndefined();
  });
});
