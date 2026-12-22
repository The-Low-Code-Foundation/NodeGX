/**
 * P139 PIL-004 — the words and the edit form of *Waiting for you* (the inbox), apart from the page so a spec can
 * read them without a browser.
 *
 * A proposed value is shown as a person would write it, and an edited one is read back in the TYPE it was proposed
 * in: a number stays a number, `true` stays a boolean, an object stays an object. Reading every field back as a
 * string would hand the rest of the workflow `"3"` where it was promised `3`, which is the kind of change a person
 * never meant to make by pressing Edit.
 */

export interface InboxThrough {
  kind: 'assistant' | 'key';
  name: string;
}

export interface InboxDecision {
  decision: 'approved' | 'rejected';
  edited: boolean;
  values?: Record<string, unknown>;
  note?: string;
  /** `name`: their username when they decided. */
  decidedBy: { kind: string; userId?: string; name?: string; through?: InboxThrough };
  decidedAt: string;
}

export interface InboxProposal {
  id: string;
  status: 'waiting' | 'approved' | 'rejected';
  title: string;
  reason?: string;
  values: Record<string, unknown>;
  deciders: string[];
  editable?: string[];
  workflowId: string;
  workflowName: string;
  stepId: string;
  executionId: string;
  createdAt: string;
  test?: boolean;
  decision?: InboxDecision;
  /** Who asked for it, when a person did. */
  askedBy?: { userId?: string; name?: string; through?: InboxThrough };
  /** What came of it once decided. */
  outcome?: { status: 'done' | 'failed' | 'waiting-until' | 'waiting-for-approval'; said?: string; until?: string; requestId?: string };
  /** The reader asked for this and does not decide it: they see how it stands, without its values. */
  asked?: boolean;
  resumedExecutionId?: string;
  resumeError?: string;
}

/** A value as a person reads it in a cell or a field. */
export function valueWords(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return JSON.stringify(v);
}

/** The values a person may change on this proposal (all of them when it lists none). */
export function editableNames(p: InboxProposal): string[] {
  return p.editable ?? Object.keys(p.values);
}

/**
 * A field's text read back in the type the value was proposed in. Throws a sentence naming the field when the text
 * cannot be that type, so the form refuses it rather than sending a different kind of value.
 */
export function readBack(name: string, text: string, proposed: unknown): unknown {
  if (typeof proposed === 'string' || proposed === null || proposed === undefined) return text;
  if (typeof proposed === 'number') {
    const n = Number(text.trim());
    if (text.trim() === '' || !Number.isFinite(n)) throw new Error(`"${name}" was a number; "${text}" is not one.`);
    return n;
  }
  if (typeof proposed === 'boolean') {
    const t = text.trim().toLowerCase();
    if (t === 'true' || t === 'yes') return true;
    if (t === 'false' || t === 'no') return false;
    throw new Error(`"${name}" was true or false; "${text}" is neither.`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`"${name}" was ${Array.isArray(proposed) ? 'a list' : 'a group of values'}; write it as JSON.`);
  }
}

/** Only the fields a person changed, read back in their types: what `decide` is sent as `values`. */
export function changedValues(p: InboxProposal, texts: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of editableNames(p)) {
    if (!(name in texts)) continue;
    const proposed = p.values[name];
    if (texts[name] === valueWords(proposed)) continue;
    out[name] = readBack(name, texts[name], proposed);
  }
  return out;
}

/** "Waiting for someone in the role “approver” or “owner”". */
export function whoDecides(p: InboxProposal): string {
  if (!p.deciders.length) return 'Waiting for an admin';
  return 'Waiting for someone in the role ' + p.deciders.map((r) => `“${r}”`).join(' or ');
}

/**
 * "Asked for by ada, through an app calling itself “Claude”". An app says its own name when it connects, and nothing
 * checks it, so the page says whose word it is. A key's name was given by whoever made the key.
 */
export function askedWords(p: InboxProposal): string {
  const a = p.askedBy;
  if (!a) return '';
  const who = a.name || a.userId || 'nobody in particular';
  if (!a.through) return `Asked for by ${who}`;
  return `Asked for by ${who}, through ${throughWords(a.through)}`;
}

function throughWords(t: InboxThrough): string {
  return t.kind === 'assistant' ? `an app calling itself “${t.name}”` : `the key “${t.name}”`;
}

/** What came of a decided request, when it is not simply done. */
export function outcomeWords(p: InboxProposal, instant: (iso: string) => string): string {
  if (p.resumeError) return 'It was not carried out: ' + p.resumeError;
  switch (p.outcome?.status) {
    case 'failed':
      return 'It was not finished: ' + (p.outcome.said || 'the run failed.');
    case 'waiting-until':
      return `The rest is waiting until ${instant(p.outcome.until || '')}, and carries on by itself.`;
    case 'waiting-for-approval':
      return 'It has asked for another approval since.';
    default:
      return '';
  }
}

/** The sentence under a decided proposal. */
export function decisionWords(p: InboxProposal, name: (userId: string) => string | null): string {
  const d = p.decision;
  if (!d) return '';
  const by = d.decidedBy;
  const who = (by.userId ? by.name || name(by.userId) || by.userId : 'the admin credential') + (by.through ? `, through ${throughWords(by.through)}` : '');
  const what = d.decision === 'rejected' ? 'Rejected' : d.edited ? 'Edited and approved' : 'Approved';
  return `${what} by ${who}`;
}
