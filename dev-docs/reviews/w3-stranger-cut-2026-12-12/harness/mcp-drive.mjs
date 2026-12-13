// The cut grade's MCP client: starts the server the way the folder's own .mcp.json says (npx from the registry in the
// environment), and runs one of two scripts against it.
//   node mcp-drive.mjs <folder with .mcp.json> pages|backend
import fs from 'node:fs';
import path from 'node:path';
const SDK = '/Users/richardosborne/vscode_projects/OpenNoodl-worktrees/w3-integration/node_modules/@modelcontextprotocol/sdk/dist/esm';
const { Client } = await import(`${SDK}/client/index.js`);
const { StdioClientTransport } = await import(`${SDK}/client/stdio.js`);
const [folder, mode] = process.argv.slice(2);
const cfg = JSON.parse(fs.readFileSync(path.join(folder, '.mcp.json'), 'utf8')).mcpServers.nodegx;
const transport = new StdioClientTransport({ command: cfg.command, args: cfg.args, cwd: folder, env: process.env, stderr: 'pipe' });
const client = new Client({ name: 'cut-grade', version: '0' });
const t0 = Date.now();
await client.connect(transport);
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
