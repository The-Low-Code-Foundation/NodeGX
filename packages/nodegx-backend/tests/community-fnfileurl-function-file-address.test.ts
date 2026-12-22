/**
 * COMMUNITY-FNFILEURL — a File a cloud function reads is answered at the address of the call that started the
 * function, not at the backend's own loopback address.
 *
 * A function reaches the database by calling this same server over `http://127.0.0.1:<port>`
 * (`_noodl_cloudservices`, service.ts). P112-OWN023-FILEURLHOST fills a File's url in from the address the REQUEST
 * came in on, and the request that reads the record is that loopback one. So a function that hands a picture back to
 * the browser handed back `http://127.0.0.1:<port>/files/<name>`: right on the laptop that built the app (the browser
 * reaches the backend there), and broken on every host. Found on a builder's Cloudflare deploy: the marketplace's
 * adverts, read through a public function because the collection is the admin's, drew no picture.
 *
 * 🔴 Every absence has a known-firing arm beside it: the same function called at the laptop's own address still
 * answers that address, and a File that lives on another host is still left alone.
 */
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';

jest.setTimeout(60000);

const PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
    '0000000d4944415478da63fccfc0500f000485018084a98c210000000049454e44ae426082',
  'hex'
);

/** What a browser sends a deployed app. */
const HOSTED = { host: 'shop.example.com', 'x-forwarded-proto': 'https' };
const HOSTED_ORIGIN = 'https://shop.example.com';
const ADMIN = { authorization: 'Bearer adm' };

const n = (id: string, type: string, y: number, parameters: Record<string, unknown> = {}) => ({
  id,
  type,
  x: 0,
  y,
  parameters,
  ports: [],
  children: []
});

/** The marketplace's `shownAdverts`, cut down: read the adverts as the system, hand their pictures to the caller. */
const shownAdverts = {
  name: '/#__cloud__/shownAdverts',
  nodes: [
    n('req', 'noodl.cloud.request', 0, { params: 'x' }),
    n('js', 'JavaScriptFunction', 100, {
      'runOnChange-in-x': false,
      functionScript: [
        "var rows = await Noodl.Records.query('Advert', {}, { plain: true, limit: 100 });",
        'Outputs.urls = rows.map(function (a) { return a.picture && a.picture.url; }).sort();'
      ].join('\n')
    }),
    n('res', 'noodl.cloud.response', 200, { params: 'urls' })
  ],
  connections: [
    { sourceId: 'req', sourcePort: 'receive', targetId: 'js', targetPort: 'run' },
    { sourceId: 'js', sourcePort: 'out-urls', targetId: 'res', targetPort: 'pm-urls' },
    { sourceId: 'js', sourcePort: 'success', targetId: 'res', targetPort: 'send' }
  ],
  roots: []
};

describe('COMMUNITY-FNFILEURL — a File read inside a function is answered where the function was called', () => {
  let dataDir: string;
  let service: BackendService;
  let port: string;
  let ownName = '';
  let buyer = '';
  const ELSEWHERE = 'https://cdn.example.org/pictures/banner.png';

  /** One request with headers fetch() will not let a test set (`Host`). */
  function call<T = Record<string, unknown>>(
    method: string,
    p: string,
    body?: Buffer | Record<string, unknown>,
    headers: Record<string, string> = {}
  ): Promise<{ status: number; json: T }> {
    const payload = body === undefined ? undefined : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    // A function is called by a signed-in person; everything else here is the operator's.
    const h: Record<string, string> = headers['x-parse-session-token'] ? { ...headers } : { ...ADMIN, ...headers };
    if (payload && !Buffer.isBuffer(body)) h['content-type'] = 'application/json';
    return new Promise((resolve, reject) => {
      const r = http.request({ hostname: '127.0.0.1', port, path: p, method, headers: h }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode || 0, json: text ? JSON.parse(text) : null }));
      });
      r.on('error', reject);
      if (payload) r.write(payload);
      r.end();
    });
  }

  const at = (origin: string, name: string) => `${origin}/files/${encodeURIComponent(name)}`;
  const adverts = (headers: Record<string, string> = {}) =>
    call<{ result: { urls: string[] } }>('POST', '/functions/shownAdverts', {}, { ...headers, 'x-parse-session-token': buyer });

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-fnfileurl-'));
    fs.mkdirSync(path.join(dataDir, 'workflows'), { recursive: true });
    fs.writeFileSync(
      path.join(dataDir, 'workflows', 'fnfileurl.workflow.json'),
      JSON.stringify({ components: [shownAdverts], settings: {}, metadata: {} })
    );
    delete process.env.NODEGX_STORAGE_URL;
    service = new BackendService({ dataDir, port: 0, backendId: 'fnfileurl', backendName: 'FN file url', authToken: 'adm' });
    port = new URL((await service.start()).listen.url).port;

    await call('POST', '/admin/schema', {
      action: 'createTable',
      table: 'Advert',
      columns: [{ name: 'picture', type: 'File' }]
    });
    const signedUp = await call<{ sessionToken: string }>('POST', '/users', {
      username: 'ada',
      password: 'pw-long-enough-1',
      email: 'ada@example.com'
    });
    buyer = signedUp.json.sessionToken;
    expect(buyer).toBeTruthy();
    // The admin uploads on the hosted app, so the stored url names the hosted address, as on the builder's deploy.
    const up = await call<{ name: string; url: string }>('POST', '/files/banner.png', PNG_BYTES, HOSTED);
    expect(up.status).toBe(201);
    ownName = up.json.name;
    expect(up.json.url).toBe(at(HOSTED_ORIGIN, ownName));
    for (const picture of [
      { __type: 'File', name: ownName, url: up.json.url },
      { __type: 'File', name: 'banner.png', url: ELSEWHERE }
    ]) {
      expect((await call('POST', '/classes/Advert', { picture })).status).toBe(201);
    }
  });

  afterAll(async () => {
    await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('called on the hosted address, the function hands back the picture at the hosted address', async () => {
    const res = await adverts(HOSTED);
    expect(res.status).toBe(200);
    expect(res.json.result.urls).toEqual([ELSEWHERE, at(HOSTED_ORIGIN, ownName)].sort());
  });

  it('called on the laptop’s own address, it hands back that address (the arm that always worked)', async () => {
    const res = await adverts();
    expect(res.status).toBe(200);
    expect(res.json.result.urls).toEqual([ELSEWHERE, at(`http://127.0.0.1:${port}`, ownName)].sort());
  });

  it('a made-up run id on an outside request changes nothing: the File is answered where that request came in', async () => {
    const res = await call<{ results: Array<{ picture: { url: string } }> }>('GET', '/classes/Advert', undefined, {
      ...HOSTED,
      'x-nodegx-run': 'f'.repeat(32)
    });
    expect(res.status).toBe(200);
    expect(res.json.results.map((r) => r.picture.url).sort()).toEqual([ELSEWHERE, at(HOSTED_ORIGIN, ownName)].sort());
  });
});
