#!/usr/bin/env node
// Serve the review window on this computer, for trying it. Any static host does the same job.
//
//   node tools/serve.mjs [--port 5199] [--host 127.0.0.1] [--url <the backend's address>]
//
// It serves window/, and two things the window asks for by name:
//   /config.json        { "url": … }: the backend's address (--url, NODEGX_URL, or what setup.mjs kept in .local/)
//   /nodegx-client.js   @nodegx/client's one file (NODEGX_CLIENT, or node_modules/@nodegx/client/dist/index.js)
// To host the window somewhere else, write those two files into window/ and upload the folder.
// On a phone on the same Wi-Fi: --host 0.0.0.0, and a backend address the phone can reach.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { args, local, projectDir } from './lib.mjs';

const a = args();
const port = Number(a.port ?? 5199);
const host = a.host ?? '127.0.0.1';
const backend = a.url ?? process.env.NODEGX_URL ?? JSON.parse(local('backend.json') ?? '{}').url;
const root = path.join(projectDir, 'window');
const client = [process.env.NODEGX_CLIENT, path.join(root, 'nodegx-client.js'), path.join(projectDir, 'node_modules/@nodegx/client/dist/index.js')]
  .filter(Boolean)
  .find((f) => fs.existsSync(f));
if (!backend) console.warn('serve: no backend address yet (--url, NODEGX_URL, or run tools/setup.mjs). The window will say so.');
if (!client) console.warn('serve: @nodegx/client was not found. Run `npm install @nodegx/client` here, or set NODEGX_CLIENT to its dist/index.js.');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://x.invalid').pathname;
    const send = (status, type, body) => res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' }).end(body);
    if (url === '/config.json' && backend) return send(200, TYPES['.json'], JSON.stringify({ url: backend }));
    if (url === '/nodegx-client.js' && client) return send(200, TYPES['.js'], fs.readFileSync(client));
    const file = path.join(root, url === '/' ? 'index.html' : path.normalize(url));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(404, 'text/plain', 'Not found');
    send(200, TYPES[path.extname(file)] ?? 'application/octet-stream', fs.readFileSync(file));
  })
  .listen(port, host, () => console.log(`The review window: http://${host}:${port}/`));
