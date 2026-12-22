/**
 * P142 DUR-004 — where a run stands, in the words a person reads: "waiting until 10 Jan 2027, 09:00 UTC", "resumed
 * after a restart". One function, so the run result (`run_backend_workflow`, `POST /functions/…`), the workflow list's
 * last runs (`list_backend_workflows`) and the dashboard say the same thing. The dashboard words the instant in the
 * reader's own time zone (`admin/app/format.ts`); everything else says UTC, which is what a server can know.
 *
 * @module nodegx-backend/workflow/runSaid
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "10 Jan 2027, 09:00 UTC". */
export function sayInstantUtc(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hh}:${mm} UTC`;
}

/** "resumed after a restart" / "resumed after 3 restarts", or nothing. */
export function sayRestarts(restarts: unknown): string | undefined {
  const n = typeof restarts === 'number' && restarts > 0 ? Math.floor(restarts) : 0;
  if (!n) return undefined;
  return n === 1 ? 'resumed after a restart' : `resumed after ${n} restarts`;
}

/** Why a run stopped, in the words of the step that stopped it: the person's own (a validate step's) when it has them. */
export function failureWords(run: {
  workflowId: string;
  status: string;
  error?: string;
  failedStep?: { message: string; forPerson?: string[] };
}): string {
  return run.failedStep?.forPerson?.[0] || run.failedStep?.message || run.error || `The workflow "${run.workflowId}" did not finish (${run.status}).`;
}

/** A run's state from its record's metadata (or the engine's result, which carries the same fields). */
export function runSaid(md: Record<string, unknown> | undefined | null): string | undefined {
  if (!md) return undefined;
  const parts: string[] = [];
  if (md.engineStatus === 'waiting') {
    if (typeof md.waitingUntil === 'string' && md.waitingUntil) parts.push(`waiting until ${sayInstantUtc(md.waitingUntil)}`);
    else parts.push('waiting for a person');
  }
  const restarted = sayRestarts(md.restarts);
  if (restarted) parts.push(restarted);
  return parts.length ? parts.join('; ') : undefined;
}
