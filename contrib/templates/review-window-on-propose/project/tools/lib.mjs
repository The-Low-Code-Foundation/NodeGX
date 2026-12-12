// Shared by the tools here: read the project's files, and call a backend with a credential.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const localDir = path.join(projectDir, '.local');
export const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(projectDir, rel), 'utf8'));

/** `--name value` pairs and bare `--flags` from the command line. */
export function args(argv = process.argv.slice(2)) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    out[key] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  }
  return out;
}

/** What `setup.mjs` left in `.local/`, or `undefined`. */
export function local(name) {
  try {
    return fs.readFileSync(path.join(localDir, name), 'utf8').trim();
  } catch {
    return undefined;
  }
}

/** Keep something on this machine only: `.local/` is gitignored and never travels. */
export function keepLocal(name, text) {
  fs.mkdirSync(localDir, { recursive: true });
  fs.writeFileSync(path.join(localDir, name), text, { mode: 0o600 });
}

/** One caller of one backend. `credential` is sent as a bearer: the admin credential, or an API key. */
export function caller(url, credential) {
  const base = String(url).replace(/\/+$/, '');
  return async function call(method, route, body) {
    const res = await fetch(base + route, {
      method,
      headers: { 'content-type': 'application/json', ...(credential ? { authorization: `Bearer ${credential}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await res.text();
    let json;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { error: text.slice(0, 200) };
    }
    return { status: res.status, json };
  };
}

/** The same call, but a refusal stops the script with the backend's own words. */
export function must(call) {
  return async (what, method, route, body) => {
    const r = await call(method, route, body);
    if (r.status >= 300) throw new Error(`${what}: the backend answered ${r.status}: ${r.json?.error ?? JSON.stringify(r.json)}`);
    return r.json;
  };
}
