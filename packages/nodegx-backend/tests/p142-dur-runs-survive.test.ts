/**
 * P142 DUR-005 — runs that survive: the real backend, run from this checkout's source as a child process, KILLED
 * (SIGKILL: no shutdown, nothing flushed) in the middle of a run and in the middle of a long wait, then started again
 * on the same data dir. Each run must finish once, with the right outputs, in its own record.
 *
 * The instrument is a small HTTP server in this test: the workflows' `http-request` steps call it, so the test knows
 * exactly when a step is in flight (a `/hold/<name>` request is held open until the test releases it) and counts how
 * many times each step really happened (`hits`). The backend is started with `--allow-private-http` to reach it.
 *
 *   AC2  killed while a pure step (a GET) ran: the run carries on in its own record; the GET runs again, every step
 *        before it ran once, and `metadata.restarts` is 1.
 *   AC3  killed while a step with outside effects (a POST) ran: it is NOT run again; its `onError` route gets the
 *        sentence "may or may not have happened"; with no `onError`, the run ends saying so.
 *   AC4  a wait of a minute ends the run `waiting` with `waitingUntil`, and holds no slot: a second run of a
 *        `concurrency: 1` workflow also reaches its wait at once.
 *   AC5  killed during the wait: both runs wake at their time, once, and finish; a 2-day wait is accepted.
 *   AC6  a waiting run is cancelled: it never wakes.
 *   AC7  the run result and the workflow list say "waiting until …"; the record says "resumed after a restart".
 *   …and a last restart after everything has finished carries nothing on a second time.
 */
import { spawn, ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';

import type { ExecutionWithSteps } from '../src/execution/ExecutionStore';
import type { WorkflowRunResponse } from '../src/server/admin-workflows';
import { request } from './helpers/http';

jest.setTimeout(240000);

const ROOT = path.join(__dirname, '..');
const FROM_SOURCE = path.join(__dirname, 'serve-from-source.js');
const TOKEN = 'p142-t0k';
const ADMIN = { authorization: `Bearer ${TOKEN}` };

// ---------------------------------------------------------------- the instrument

class Instrument {
  readonly hits: Record<string, number> = {};
  private readonly released = new Set<string>();
  private readonly held = new Map<string, http.ServerResponse[]>();
  private server!: http.Server;
  base = '';

  async start(): Promise<void> {
    this.server = http.createServer((req, res) => {
      const [, kind, name] = (req.url || '').split('?')[0].split('/');
      this.hits[name] = (this.hits[name] || 0) + 1;
      req.resume();
      const answer = () => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ name, n: this.hits[name], ...(kind === 'hold' ? { released: true } : {}) }));
      };
      if (kind === 'hold' && !this.released.has(name)) {
        const list = this.held.get(name) || [];
        list.push(res);
        this.held.set(name, list);
        res.on('close', () => this.held.set(name, (this.held.get(name) || []).filter((r) => r !== res)));
        return;
      }
      answer();
    });
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.base = `http://127.0.0.1:${(this.server.address() as { port: number }).port}`;
  }

  release(name: string): void {
    this.released.add(name);
    for (const res of this.held.get(name) || []) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ name, released: true }));
    }
    this.held.delete(name);
  }

  async waitForHits(name: string, n: number, ms = 30000): Promise<void> {
    const until = Date.now() + ms;
    while ((this.hits[name] || 0) < n) {
      if (Date.now() > until) throw new Error(`"${name}" was hit ${this.hits[name] || 0} times, expected ${n}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  async stop(): Promise<void> {
    for (const list of this.held.values()) for (const res of list) res.destroy();
    await new Promise<void>((r) => this.server.close(() => r()));
  }
}

// ---------------------------------------------------------------- the backend, as a process

interface Backend {
  proc: ChildProcess;
  base: string;
}

async function startBackend(dataDir: string): Promise<Backend> {
  const proc = spawn(
    process.execPath,
    ['-r', FROM_SOURCE, path.join('src', 'cli.ts'), 'serve', '--data-dir', dataDir, '--port', '0', '--allow-private-http'],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODEGX_ADMIN_TOKEN: TOKEN } }
  );
  const base = await new Promise<string>((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error(`backend did not become ready:\n${buf}`)), 90000);
    proc.stdout!.on('data', (chunk: Buffer) => {
      buf += chunk.toString();
      const m = buf.match(/NODEGX_BACKEND_READY (\{.*\})/);
      if (m) {
        clearTimeout(timer);
        resolve(JSON.parse(m[1]).url.replace(/\/$/, ''));
      }
    });
    proc.stderr!.on('data', (c: Buffer) => (buf += c.toString()));
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`backend exited early (${code}):\n${buf}`));
    });
  });
  return { proc, base };
}

/** SIGKILL: the process gets no chance to finish a step, close a record or delete a checkpoint. */
async function kill(b: Backend): Promise<void> {
  if (b.proc.exitCode !== null) return;
  const gone = new Promise((r) => b.proc.once('exit', r));
  b.proc.kill('SIGKILL');
  await gone;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- the workflows

const step = (id: string, method: string, url: string, extra: Record<string, unknown> = {}) => ({
  id,
  kind: 'http-request',
  params: { method, url, timeoutMs: 120000 },
  ...extra
});

describe('P142: runs that survive a kill, and waits longer than a slot should be held', () => {
  const ins = new Instrument();
  let dataDir: string;
  let be: Backend;
  const req = <T = any>(method: string, p: string, body?: unknown) => request<T>(be.base, method, p, { body, headers: ADMIN });
  const record = async (id: string) => (await req<ExecutionWithSteps>('GET', `/executions/${id}`)).json;
  const settled = async (id: string, ms = 60000): Promise<ExecutionWithSteps> => {
    const until = Date.now() + ms;
    for (;;) {
      const rec = await record(id);
      if (rec && rec.status !== 'running' && rec.metadata?.engineStatus !== 'waiting') return rec;
      if (Date.now() > until) throw new Error(`run ${id} did not finish: ${JSON.stringify(rec?.status)} ${JSON.stringify(rec?.metadata)}`);
      await sleep(250);
    }
  };
  /** The run of `workflowId` started most recently (the run route hangs while it runs, so its id comes from here). */
  const latestRun = async (workflowId: string): Promise<string> => {
    const list = await req<Array<{ id: string }>>('GET', `/executions?workflowId=${workflowId}&limit=1`);
    return list.json[0].id;
  };
  /** Start a run without waiting for it (the request dies with the process we are about to kill). */
  const fire = (workflowId: string, payload: Record<string, unknown> = {}) => {
    void req('POST', `/admin/workflow-defs/${workflowId}/run`, payload).catch(() => undefined);
  };
  const stepRows = (rec: ExecutionWithSteps, nodeId: string) => rec.steps.filter((s) => s.nodeId === nodeId);

  beforeAll(async () => {
    await ins.start();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p142-'));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    be = await startBackend(dataDir);
    const defs = [
      {
        // A POST (outside effect), a GET held open (pure), a POST, and a transform reading all three.
        id: 'pure-in-flight',
        entry: 'a',
        steps: [
          step('a', 'POST', `${ins.base}/hit/pa`, { next: ['b'] }),
          step('b', 'GET', `${ins.base}/hold/pb`, { next: ['c'] }),
          step('c', 'POST', `${ins.base}/hit/pc`, { next: ['d'] }),
          {
            id: 'd',
            kind: 'transform',
            params: { output: { a: { $path: 'upstream.a.body.n' }, b: { $path: 'upstream.b.body.released' }, c: { $path: 'upstream.c.body.n' }, who: { $path: 'body.who' } } }
          }
        ]
      },
      {
        // A POST held open: it may have happened, so after a restart it is not run again, and its onError says why.
        id: 'effect-in-flight',
        entry: 'a',
        steps: [
          step('a', 'POST', `${ins.base}/hold/ea`, { next: ['ok'], onError: ['handled'] }),
          { id: 'ok', kind: 'transform', params: { output: { sent: true } } },
          { id: 'handled', kind: 'transform', params: { output: { why: { $path: 'previous.error.message' } } } }
        ]
      },
      {
        // The same, with no onError: the run ends saying so.
        id: 'effect-unrouted',
        entry: 'a',
        steps: [step('a', 'POST', `${ins.base}/hold/ua`, { next: ['ok'] }), { id: 'ok', kind: 'transform', params: { output: { sent: true } } }]
      },
      {
        // A wait of a minute between two POSTs; one run at a time.
        id: 'later',
        entry: 'a',
        concurrency: 1,
        steps: [
          step('a', 'POST', `${ins.base}/hit/la`, { next: ['w'] }),
          { id: 'w', kind: 'wait', params: { duration: 1, unit: 'minutes' }, next: ['b'] },
          step('b', 'POST', `${ins.base}/hit/lb`, { next: ['done'] }),
          { id: 'done', kind: 'transform', params: { output: { waited: { $path: 'upstream.w.waitedMs' }, who: { $path: 'body.who' } } } }
        ]
      },
      {
        id: 'much-later',
        entry: 'w',
        steps: [
          { id: 'w', kind: 'wait', params: { duration: 2, unit: 'days' }, next: ['b'] },
          step('b', 'POST', `${ins.base}/hit/mb`)
        ]
      }
    ];
    for (const d of defs) {
      const res = await req('POST', '/admin/workflow-defs', d);
      expect([200, 201]).toContain(res.status);
    }
  });

  afterAll(async () => {
    if (be) await kill(be);
    await ins.stop();
  });

  it('AC2: killed while a pure step ran, the run carries on in its own record; the step runs again, the rest once', async () => {
    fire('pure-in-flight', { who: 'pat' });
    await ins.waitForHits('pb', 1);
    const id = await latestRun('pure-in-flight');
    await kill(be);

    ins.release('pb');
    be = await startBackend(dataDir);
    const rec = await settled(id);

    expect(rec.status).toBe('success');
    expect(ins.hits).toMatchObject({ pa: 1, pb: 2, pc: 1 });
    expect(rec.metadata?.restarts).toBe(1);
    const b = stepRows(rec, 'b');
    expect(b.map((s) => s.status)).toEqual(['error', 'success']);
    expect(b[0].errorMessage).toMatch(/Interrupted by a restart.*ran again/);
    expect(stepRows(rec, 'a')).toHaveLength(1);
    const d = stepRows(rec, 'd')[0];
    expect(d.status).toBe('success');
    expect(d.outputData).toEqual({ a: 1, b: true, c: 1, who: 'pat' });
    // AC7: the workflow list says it in plain words.
    const listed = await req<{ lastRuns: Record<string, { said?: string }> }>('GET', '/admin/workflow-defs');
    expect(listed.json.lastRuns['pure-in-flight'].said).toBe('resumed after a restart');
  });

  it('AC3: killed while a step with outside effects ran, it is not run again; onError gets the sentence, or the run ends with it', async () => {
    fire('effect-in-flight');
    await ins.waitForHits('ea', 1);
    const routedId = await latestRun('effect-in-flight');
    fire('effect-unrouted');
    await ins.waitForHits('ua', 1);
    const unroutedId = await latestRun('effect-unrouted');
    await kill(be);

    ins.release('ea');
    ins.release('ua');
    be = await startBackend(dataDir);
    const routed = await settled(routedId);
    const unrouted = await settled(unroutedId);

    expect(ins.hits.ea).toBe(1);
    expect(ins.hits.ua).toBe(1);
    const handled = stepRows(routed, 'handled')[0];
    expect(handled?.status).toBe('success');
    expect(String((handled.outputData as { why?: string }).why)).toMatch(/may or may not have happened.*not run again/);
    expect(stepRows(routed, 'ok')[0]?.status).toBe('skipped');
    expect(stepRows(routed, 'a')).toHaveLength(1);

    expect(unrouted.status).toBe('error');
    expect(unrouted.errorMessage).toMatch(/may or may not have happened/);
    expect(stepRows(unrouted, 'ok')[0]?.status).toBe('skipped');
  });

  it('AC4–AC7: a minute\'s wait ends the run waiting and frees its slot; a kill during it loses nothing; a cancelled one never wakes', async () => {
    const run = async (workflowId: string, who: string) => {
      const started = Date.now();
      const res = await req<WorkflowRunResponse>('POST', `/admin/workflow-defs/${workflowId}/run`, { who });
      expect(res.status).toBe(200);
      return { run: res.json.run, took: Date.now() - started };
    };
    const first = await run('later', 'one');
    const second = await run('later', 'two'); // concurrency 1: held, this would queue for a minute
    const third = await run('later', 'three');
    const far = await run('much-later', 'far');

    for (const r of [first, second, third]) {
      expect(r.run.status).toBe('waiting');
      expect(r.took).toBeLessThan(15000);
      const until = Date.parse(r.run.waitingUntil!);
      expect(until - Date.now()).toBeGreaterThan(30000);
      expect(until - Date.now()).toBeLessThanOrEqual(60000);
      expect(r.run.said).toMatch(/^waiting until /);
    }
    expect(far.run.status).toBe('waiting');
    expect(Date.parse(far.run.waitingUntil!) - Date.now()).toBeGreaterThan(47 * 3600 * 1000);
    expect(ins.hits.la).toBe(3);
    expect(ins.hits.lb).toBeUndefined();

    // The list of workflows says it too, in words.
    const listed = await req<{ lastRuns: Record<string, { said?: string }> }>('GET', '/admin/workflow-defs');
    expect(listed.json.lastRuns.later.said).toMatch(/^waiting until /);

    // AC6: cancel the third and the far one.
    for (const id of [third.run.executionId, far.run.executionId]) {
      const c = await req('POST', `/admin/workflow-runs/${id}/cancel`);
      expect(c.status).toBe(200);
    }
    const cancelled = await record(third.run.executionId);
    expect(cancelled.metadata?.engineStatus).toBe('cancelled');
    expect((await req('POST', `/admin/workflow-runs/${third.run.executionId}/cancel`)).status).toBe(404);

    // AC5: kill in the middle of the wait, and start again.
    await kill(be);
    be = await startBackend(dataDir);

    const one = await settled(first.run.executionId, 90000);
    const two = await settled(second.run.executionId, 90000);
    for (const [rec, who] of [[one, 'one'], [two, 'two']] as const) {
      expect(rec.status).toBe('success');
      const done = stepRows(rec, 'done')[0];
      expect((done.outputData as { who: string }).who).toBe(who);
      expect((done.outputData as { waited: number }).waited).toBeGreaterThanOrEqual(55000);
      const w = stepRows(rec, 'w');
      expect(w).toHaveLength(1);
      expect(w[0].status).toBe('success');
      expect(stepRows(rec, 'a')).toHaveLength(1);
      expect(rec.metadata?.waitingUntil ?? null).toBeNull();
    }
    expect(ins.hits.la).toBe(3);
    expect(ins.hits.lb).toBe(2); // one and two; never the cancelled third
    expect((await record(third.run.executionId)).metadata?.engineStatus).toBe('cancelled');
  });

  it('a restart after everything finished carries nothing on a second time', async () => {
    const before = { ...ins.hits };
    await kill(be);
    be = await startBackend(dataDir);
    await sleep(3000);
    expect(ins.hits).toEqual(before);
    const later = await req<Array<{ status: string; metadata?: Record<string, unknown> }>>('GET', '/executions?workflowId=later&limit=10');
    expect(later.json.filter((r) => r.status === 'running')).toHaveLength(0);
  });
});
