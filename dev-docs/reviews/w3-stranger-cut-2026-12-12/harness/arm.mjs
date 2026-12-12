// Shared by the Worker-arm graders (modelled on P138's worker-arm.mjs): the packed @nodegx/client, a deployment's
// address and admin credential (to set the stage only), check/expect/refused, and the printout.
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
export const client = await import(pathToFileURL(process.env.NODEGX_CLIENT || '/private/tmp/claude-501/s/500822332697/scratchpad/x/client/package/dist/index.js').href);
export const { createClient, NodegxError, memorySession } = client;
export function deployment(dir) {
  const record = JSON.parse(readFileSync(path.join(dir, 'deployment.json'), 'utf8'));
  const base = record.deploys.at(-1).url.replace(/\/$/, '');
  const admin = async (method, p, body) => {
    const res = await fetch(base + p, { method, headers: { authorization: `Bearer ${record.adminToken}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`setting the stage: ${method} ${p} answered ${res.status} ${JSON.stringify(json).slice(0, 200)}`);
    return json;
  };
  return { base, admin };
}
export const results = [];
export async function check(what, fn) {
  try { results.push([true, what, (await fn()) ?? '']); }
  catch (e) { results.push([false, what, e instanceof Error ? `${e.name}: ${e.message}` : String(e)]); }
}
export const expect = (cond, said) => { if (!cond) throw new Error(`not as expected: ${said}`); return said; };
export const refused = async (p) => { try { await p; } catch (e) { if (e instanceof NodegxError) return e; throw e; } throw new Error('was not refused'); };
export function done(base) {
  for (const [ok, what, said] of results) console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${said !== '' ? `: ${String(said).slice(0, 160)}` : ''}`);
  const bad = results.filter((r) => !r[0]).length;
  console.log(`\n${results.length - bad}/${results.length} against ${base}`);
  process.exit(bad ? 1 : 0);
}
