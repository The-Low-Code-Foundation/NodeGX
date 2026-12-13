// A local npm registry for a stranger round: the packs in <packsDir> are served by name as if published (each
// package's versions above the pack's are hidden, and the pack replaces its own version), everything else is
// proxied to registry.npmjs.org. So `npm create nodegx`, `npx -y @nodegx/mcp@x` and `npm install @nodegx/client`
// all resolve to this worktree's packs, the way they will once published.
//   node kit-registry.mjs <packsDir> <port>
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const [packsDir, portArg] = process.argv.slice(2);
const PORT = Number(portArg || 4873);
const BASE = `http://127.0.0.1:${PORT}`;
const packs = new Map(); // name -> { version, file, manifest, integrity, shasum }
for (const f of fs.readdirSync(packsDir).filter((f) => f.endsWith('.tgz'))) {
  const file = path.join(packsDir, f);
  const manifest = JSON.parse(execFileSync('tar', ['-xzOf', file, 'package/package.json'], { encoding: 'utf8' }));
  const buf = fs.readFileSync(file);
  packs.set(manifest.name, {
    version: manifest.version, file, manifest,
    integrity: 'sha512-' + crypto.createHash('sha512').update(buf).digest('base64'),
    shasum: crypto.createHash('sha1').update(buf).digest('hex'),
  });
}
const cmp = (a, b) => {
  const pa = a.split(/[.-]/).map((x) => (isNaN(+x) ? x : +x));
  const pb = b.split(/[.-]/).map((x) => (isNaN(+x) ? x : +x));
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  return a.includes('-') === b.includes('-') ? 0 : a.includes('-') ? -1 : 1;
};
const log = fs.createWriteStream(path.join(packsDir, 'registry.log'), { flags: 'a' });

function upstream(req, res, cb) {
  const u = new URL('https://registry.npmjs.org' + req.url);
  const r = https.get(u, { headers: { accept: cb ? 'application/json' : (req.headers.accept || '*/*'), 'user-agent': 'kit-registry' } }, (up) => {
    if (!cb) { res.writeHead(up.statusCode, { 'content-type': up.headers['content-type'] || 'application/octet-stream' }); up.pipe(res); return; }
    let body = '';
    up.setEncoding('utf8');
    up.on('data', (c) => (body += c));
    up.on('end', () => cb(up.statusCode, body));
  });
  r.on('error', (e) => { res.writeHead(502); res.end(String(e)); });
}

http.createServer((req, res) => {
  log.write(`${new Date().toISOString()} ${req.method} ${req.url}\n`);
  const url = decodeURIComponent(req.url.split('?')[0]);
  const tar = url.match(/^\/_packs\/(.+\.tgz)$/);
  if (tar) {
    const p = [...packs.values()].find((x) => path.basename(x.file) === tar[1]);
    if (!p) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'application/octet-stream' });
    return fs.createReadStream(p.file).pipe(res);
  }
  const name = url.slice(1);
  const mine = packs.get(name);
  if (!mine || req.method !== 'GET') return upstream(req, res);
  upstream(req, res, (status, body) => {
    const doc = status === 200 ? JSON.parse(body) : { name, versions: {}, time: {}, 'dist-tags': {} };
    for (const v of Object.keys(doc.versions)) if (cmp(v, mine.version) >= 0) delete doc.versions[v];
    doc.versions[mine.version] = {
      ...mine.manifest, _id: `${name}@${mine.version}`,
      dist: { tarball: `${BASE}/_packs/${path.basename(mine.file)}`, integrity: mine.integrity, shasum: mine.shasum },
    };
    doc['dist-tags'] = { latest: mine.version };
    if (doc.time) doc.time[mine.version] = new Date().toISOString();
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(doc));
  });
}).listen(PORT, '127.0.0.1', () => console.log(`kit registry on ${BASE}: ${[...packs].map(([n, p]) => `${n}@${p.version}`).join(', ')}`));
