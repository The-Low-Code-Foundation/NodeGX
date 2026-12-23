// The cut grade's MCP client: starts the server the way the folder's own .mcp.json says (npx from the registry in the
// environment), and runs one of two scripts against it.
//   node mcp-drive.mjs <folder with .mcp.json> pages|backend|drive
// `drive` (w4 re-cut) opens the project `pages` made and grades tonight's drive_page fixes on the packed server: the clock
// step, the colour-scheme step, the project's head code in the headless page, and the hint for a read option sent as a step.
import fs from 'node:fs';
import path from 'node:path';
const SDK = (process.env.MCP_SDK_ROOT || (process.env.HOME + '/vscode_projects/OpenNoodl-worktrees/w4-integration')) + '/node_modules/@modelcontextprotocol/sdk/dist/esm';
const { Client } = await import(`${SDK}/client/index.js`);
const { StdioClientTransport } = await import(`${SDK}/client/stdio.js`);
const [folder, mode] = process.argv.slice(2);
const cfg = JSON.parse(fs.readFileSync(path.join(folder, '.mcp.json'), 'utf8')).mcpServers.nodegx;
const transport = new StdioClientTransport({ command: cfg.command, args: cfg.args, cwd: folder, env: process.env, stderr: 'pipe' });
const client = new Client({ name: 'cut-grade', version: '0' });
const t0 = Date.now();
// 22 Dec 2026: the Mac was at load 50 to 500, and a cold `npx` of the server took more than the SDK's 60 s, so the first
// run of this grade stopped here with "Request timed out". The wait is 5 minutes; the row below prints how long the start took.
await client.connect(transport, { timeout: 300000 });
const out = [];
const ok = (what, cond, said = '') => { out.push([!!cond, what, said]); };
const call = async (name, args = {}) => { const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 240000 }); const text = r.content?.find((c) => c.type === 'text')?.text ?? ''; let data; try { data = JSON.parse(text); } catch { data = text; } return { isError: !!r.isError, data, text }; };
const version = client.getServerVersion();
ok('the server from the folder\'s .mcp.json starts and says its version', version?.version === process.env.EXPECT_MCP, `${version?.name} ${version?.version} in ${Math.round((Date.now() - t0) / 1000)} s`);
const names = (await client.listTools()).tools.map((t) => t.name);
ok('before a project it advertises seven tools', names.length === 7, names.join(', '));
try {
  if (mode === 'pages') {
    const dir = path.join(folder, 'hello');
    const made = await call('create_project', { directory: dir, name: 'Hello', request: 'A one-page hello app.', summary: 'One page that says hello.' });
    ok('create_project writes a project', !made.isError && fs.existsSync(path.join(dir, 'nodegx.project.json')), made.isError ? made.text.slice(0, 300) : 'nodegx.project.json');
    const after = (await client.listTools()).tools.map((t) => t.name);
    ok('the authoring tools arrive in the same conversation', after.length > 20 && after.includes('create_component'), `${after.length} tools`);
    const studio = await call('call_tool', { name: 'open_studio', arguments: {} });
    const url = JSON.stringify(studio.data).match(/http:\/\/(?:127\.0\.0\.1|localhost):\d+[^"\\]*/)?.[0];
    let status = 0, body = '';
    if (url) { try { const r = await fetch(url); status = r.status; body = await r.text(); } catch (e) { body = String(e); } }
    ok('open_studio answers an address, and GET on it is 200 with a page', !studio.isError && status === 200 && /<html|<!doctype/i.test(body), studio.isError ? studio.text.slice(0, 400) : `${url} → ${status}, ${body.length} bytes`);
  } else if (mode === 'drive') {
    const dir = path.join(folder, 'hello');
    // YT1212-HEADLESSHEAD: head code written into the project before the server opens it
    const file = path.join(dir, 'nodegx.project.json');
    const project = JSON.parse(fs.readFileSync(file, 'utf8'));
    project.settings = { ...(project.settings || {}), headCode: '<meta name="w4-recut-probe" content="in the head">' };
    fs.writeFileSync(file, JSON.stringify(project, null, 2));
    const opened = await call('open_project', { directory: dir });
    ok('open_project binds the project the first drive made', !opened.isError, opened.isError ? opened.text.slice(0, 300) : '');
    await call('find_tools', { group: 'explore' });
    const description = (await client.listTools()).tools.find((t) => t.name === 'drive_page')?.description ?? '';
    ok('drive_page\'s description names the clock step (YT1212-NOCLOCK)', description.includes('{clock: "2026-12-31T23:59:50"} or {clock: {advance_ms}}'), description ? '' : 'drive_page is not advertised');
    const drive = async (steps) => { const r = await client.callTool({ name: 'drive_page', arguments: { steps } }, undefined, { timeout: 240000 }); let payload = {}; try { payload = JSON.parse(r.content?.[1]?.text ?? '{}'); } catch { /* a refusal is text */ } return { isError: !!r.isError, payload, text: r.content?.map((c) => c.text).join(' ') ?? '' }; };
    const DAY = '[new Date().getFullYear(), new Date().getMonth() + 1, new Date().getDate()].join("-")';
    const clock = await drive([
      { clock: '2031-03-04T23:59:58' },
      { read: { expression: 'new Date().getFullYear()' }, expect: 2031 },
      { wait_for: { expression: `${DAY} === "2031-3-5"` }, timeout_ms: 8000 },
      { clock: { advance_ms: 2 * 86_400_000 } },
      { read: { expression: DAY }, expect: '2031-3-7' },
      { reload: true },
      { read: { expression: DAY }, expect: '2031-3-7' }
    ]);
    const steps = clock.payload.steps ?? [];
    ok('the clock step: set before the app mounts, runs on over midnight, moves on two days, holds across a reload', !clock.isError && steps.length === 7 && steps.every((s) => s.ok) && steps[0].before_boot === true, clock.isError ? clock.text.slice(0, 400) : JSON.stringify(steps.map((s) => [s.ok, s.value ?? s.error ?? ''])).slice(0, 320));
    const head = await drive([
      { read: { expression: 'document.head.querySelector(\'meta[name="w4-recut-probe"]\')?.content ?? "absent"' }, expect: 'in the head' },
      { color_scheme: 'dark' },
      { read: { expression: 'matchMedia("(prefers-color-scheme: dark)").matches' }, expect: true },
      { color_scheme: 'light' },
      { read: { expression: 'matchMedia("(prefers-color-scheme: dark)").matches' }, expect: false }
    ]);
    const hs = head.payload.steps ?? [];
    ok('the headless page carries the project\'s head code (YT1212-HEADLESSHEAD)', !head.isError && hs[0]?.ok === true, head.isError ? head.text.slice(0, 400) : JSON.stringify(hs[0] ?? {}).slice(0, 200));
    ok('the color_scheme step switches what the page reads, dark then light', !head.isError && hs.length === 5 && hs.slice(1).every((s) => s.ok), JSON.stringify(hs.slice(1).map((s) => [s.ok, s.value ?? s.error ?? ''])).slice(0, 240));
    const hint = await drive([{ console_errors: true, expect: [] }]);
    // the refusal arrives as JSON text, so the sentence is read from the parsed message (its quotes are escaped in the raw text)
    const hintSaid = (() => { try { return JSON.parse(hint.text).error.message; } catch { return hint.text; } })();
    ok('a read option sent as a step is refused with the step written the right way (YT1212-DRIVESTEPHINT)', hint.isError && hintSaid.includes('`console_errors` is something a `read` step reads') && hintSaid.includes('{"read":{"console_errors":true},"expect":[]}'), hintSaid.slice(0, 300));
  } else {
    const dir = path.join(folder, 'orders');
    const made = await call('create_project', { directory: dir, name: 'Orders', request: 'A backend for my own code: orders.', summary: 'Orders for code of my own.', backendOnly: true,
      backend: { kind: 'nodegx', needsAuth: true, description: 'Orders, one per code.', collections: [{ name: 'Order', fields: [{ name: 'code', type: 'string' }, { name: 'total', type: 'number' }], unique: ['code'] }] } });
    ok('create_project (backend only) writes a project with no pages', !made.isError && fs.existsSync(path.join(dir, 'nodegx.project.json')), made.isError ? made.text.slice(0, 300) : '');
    const project = JSON.parse(fs.readFileSync(path.join(dir, 'nodegx.project.json'), 'utf8'));
    const order = project.metadata?.dbCollections?.find((t) => t.name === 'Order');
    ok('a field typed "string" is written as String (W3SC-LOWERCASETYPEDROPSCOLUMN)', order?.columns?.every((c) => ['String', 'Number'].includes(c.type)), JSON.stringify(order?.columns));
    await call('find_tools', { group: 'backend' });
    const prov = await call('call_tool', { name: 'provision_backend', arguments: { name: 'Orders' } });
    const p = prov.data?.result ?? prov.data;
    ok('provision_backend starts the backend, with no warning about the unique rule', !prov.isError && p?.provisioned && !(p.warnings ?? []).some((w) => /unique|index/i.test(w)), prov.isError ? prov.text.slice(0, 400) : `${p?.endpoint}; warnings: ${JSON.stringify(p?.warnings ?? [])}`.slice(0, 300));
    const endpoint = p?.endpoint;
    if (endpoint) {
      const health = await (await fetch(`${endpoint}/health`)).json();
      ok('the backend start answers /health', health.ok === true, `${health.backendName} on ${health.persistence?.engine}`);
      const after = JSON.parse(fs.readFileSync(path.join(dir, 'nodegx.project.json'), 'utf8')).metadata.dbCollections.find((t) => t.name === 'Order');
      ok('the project file holds each column once and the unique index as built', after.columns.filter((c) => c.name === 'code').length === 1 && after.indexes?.some((i) => i.unique && i.fields.join() === 'code'), JSON.stringify({ columns: after.columns.map((c) => c.name), indexes: after.indexes?.map((i) => [i.fields, i.unique, i.built]) }));
      fs.writeFileSync(path.join(folder, 'endpoint.txt'), endpoint);
    }
  }
} catch (e) { ok('the drive ran to its end', false, e instanceof Error ? e.stack.slice(0, 400) : String(e)); }
await client.close();
for (const [good, what, said] of out) console.log(`${good ? 'ok  ' : 'FAIL'} ${what}${said ? `: ${String(said).slice(0, 330)}` : ''}`);
const bad = out.filter((r) => !r[0]).length;
console.log(`${out.length - bad}/${out.length} (${mode})`);
process.exit(bad ? 1 : 0);
