/**
 * The scrub: what a contribution must not carry, found by reading every file of it.
 *
 * Contributions to `contrib/` carry the method, never the content (`contrib/CONTRIBUTING.md`). This module is the
 * reading both halves of the pipeline share: `harvest.mjs` runs it on a copy of a real project, with a deny list built
 * from that project (its `.env` values, the emails, names and hosts in it), and `check.mjs` runs it on every entry in
 * `contrib/` in CI, where no deny list exists because a list of real names cannot be committed.
 *
 * What it finds:
 *  - paths that never travel (the editor's `NEVER_SHARED` in `shareAsTemplate.ts`, plus a backend's data and
 *    credentials, deploy records, keys);
 *  - secrets by shape (private keys, cloud and chat tokens, JWTs, `secret = "…"` assignments);
 *  - email addresses outside the reserved example domains;
 *  - IPv4 addresses outside loopback and the documentation ranges;
 *  - hosts in URLs that are not generic public ones (a server, a tunnel, an account's workers.dev subdomain);
 *  - absolute paths into someone's home folder;
 *  - person-shaped names in data (a JSON value under a name-like key) that the manifest does not declare as invented;
 *  - every deny-list term, case-insensitive.
 *
 * A finding never prints the matched text whole: `mask()` keeps the first characters, so a report can be pasted into
 * a review without republishing what it found.
 *
 * Imports only Node's own modules, so the gate runs before `npm install` has anything to say.
 */
import fs from 'node:fs';
import path from 'node:path';

/**
 * Paths a contribution never carries. The first six mirror `NEVER_SHARED` in
 * `packages/noodl-editor/src/editor/src/models/template/shareAsTemplate.ts` (the editor's "Share as template");
 * `check.mjs --self-test` fails if that list gains an entry this one lacks.
 */
export const NEVER_CARRIED = [
  { test: (p) => p === '.mcp.json', why: 'absolute paths to one install of NodeGX (NEVER_SHARED)' },
  { test: (p) => p === '.nodegx' || p.startsWith('.nodegx/'), why: "the editor and agent's working state (NEVER_SHARED)" },
  { test: (p) => /(^|\/)\.git(\/|$)/.test(p), why: 'version history, remotes and any credentials in them (NEVER_SHARED)' },
  { test: (p) => /(^|\/)node_modules(\/|$)/.test(p), why: 'installed dependencies (NEVER_SHARED)' },
  { test: (p) => /(^|\/)\.env(\.|$)/.test(p), why: 'environment secrets (NEVER_SHARED, and every .env.* variant)' },
  { test: (p) => /(^|\/)\.DS_Store$/.test(p), why: 'Finder metadata (NEVER_SHARED)' },
  { test: (p) => /(^|\/)secrets\.json$/.test(p), why: "a backend's admin credential and secrets" },
  { test: (p) => /(^|\/)\.local(\/|$)/.test(p), why: "a project's local credentials and keys (.local/, gitignored by convention)" },
  { test: (p) => /(^|\/)\.nodegx-hold\.json$/.test(p), why: "Studio's hold on one machine" },
  { test: (p) => /(^|\/)deployment\.json$/.test(p), why: 'a deploy record: the address and the admin credential' },
  { test: (p) => /(^|\/)\.wrangler(\/|$)/.test(p), why: "Cloudflare's local state for one account" },
  { test: (p) => /\.(db|sqlite|sqlite3|db-wal|db-shm)$/i.test(p), why: "a database file: a backend's real records" },
  { test: (p) => /\.(pem|key|p12|pfx)$/i.test(p) || /(^|\/)id_(rsa|ed25519|ecdsa)/.test(p), why: 'a key file' }
];

/** Secrets by shape. Each pattern is built so that a description of it (this file) does not match itself. */
const SECRET_SHAPES = [
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['Stripe key', /\b[sr]k_(live|test)_[A-Za-z0-9]{10,}/],
  ['model provider key', /\bsk-(ant-)?[A-Za-z0-9_-]{20,}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Telegram bot token', /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  [
    'a secret assigned a value',
    /\b(api[_-]?key|apikey|secret|client[_-]?secret|access[_-]?token|auth[_-]?token|admin[_-]?token|password|passwd)\b["']?\s*[:=]\s*["'`]([^"'`\s$<{]{12,})["'`]/i
  ]
];

/** Reserved for examples by RFC 2606 / 6761, and the domains NodeGX's own docs name. */
const EXAMPLE_EMAIL_DOMAIN = /(^|\.)(example\.(com|org|net)|example|test|invalid|localhost)$/i;
const NOT_AN_EMAIL_DOMAIN = /\.(png|jpe?g|gif|svg|webp|avif|ico|js|mjs|cjs|ts|tsx|css|json|md)$/i;

/** Hosts any app may name: the reserved example domains, loopback, NodeGX's own, and generic public infrastructure. */
const GENERIC_HOSTS = [
  /^localhost(:\d+)?$/,
  /^127\.0\.0\.1(:\d+)?$/,
  /^0\.0\.0\.0(:\d+)?$/,
  /(^|\.)example(\.(com|org|net))?(:\d+)?$/,
  /(^|\.)(test|invalid|localhost)(:\d+)?$/,
  /(^|\.)nodegx\.io$/,
  /(^|\.)opennoodl\.dev$/,
  /^the-low-code-foundation\.github\.io$/,
  /^github\.com$/,
  /^raw\.githubusercontent\.com$/,
  /^(www\.)?w3\.org$/,
  /^json-schema\.org$/,
  /^fonts\.(googleapis|gstatic)\.com$/,
  /^(cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|esm\.sh)$/,
  /^registry\.npmjs\.org$/,
  /^(www\.)?npmjs\.com$/,
  /^developers\.cloudflare\.com$/,
  /^api\.cloudflare\.com$/
];

const PERSON_KEY = /^(name|full_?name|first_?name|last_?name|surname|display_?name|author|owner|learner|student|pupil|client|customer|contact|coach|teacher|trainer|attendee|patient|member|user_?name|recipient|sender)$/i;
const PERSON_SIBLING = /^(e-?mail|phone|mobile|avatar|photo|bio|role|company|organisation|organization|job_?title|birth|dob|address|learner_?id|student_?id)$/i;
const PERSON_SHAPED = /^\p{Lu}[\p{Ll}'’-]+( \p{Lu}[\p{Ll}'’-]+){1,3}$/u;

/** The first few characters of a match, never the whole. */
export function mask(s) {
  const t = String(s);
  return t.length <= 4 ? '…' : `${t.slice(0, Math.min(4, Math.floor(t.length / 3)))}…(${t.length})`;
}

/**
 * A host, masked label by label: `hub.acme-tools.io` reads `hub….acm….io`. Only the last label (the TLD) is whole, so
 * a report names neither a live domain nor an account's subdomain (W3RW-HOSTEXCERPT: it used to keep every label but
 * the first).
 */
export function maskHost(host) {
  const labels = String(host).replace(/[.:]+$/, '').split('.');
  return labels.map((l, i) => (i === labels.length - 1 && labels.length > 1 ? l : `${l.slice(0, 3)}…`)).join('.');
}

function isBinary(buf) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

/** Every file under `root`, as POSIX paths relative to it; symlinks are reported, not followed. */
export function walk(root) {
  const out = [];
  const visit = (rel) => {
    const abs = path.join(root, rel);
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink()) out.push({ rel, link: true });
    else if (st.isDirectory()) for (const e of fs.readdirSync(abs).sort()) visit(rel ? `${rel}/${e}` : e);
    else out.push({ rel, link: false });
  };
  visit('');
  return out;
}

function allowedHost(host, extra) {
  const h = host.toLowerCase().replace(/^[^@]*@/, '');
  if (/[<{$]/.test(h)) return true; // a placeholder: <app>.<subdomain>.workers.dev, ${HOST}
  return GENERIC_HOSTS.some((re) => re.test(h)) || extra.some((a) => h === a || h.endsWith(`.${a}`));
}

function ipAllowed(ip) {
  const p = ip.split('.').map(Number);
  if (p.some((n) => n > 255)) return true; // not an address: a version string or a number
  if (p[0] === 127 || ip === '0.0.0.0' || p[0] === 255) return true;
  const doc = ['192.0.2', '198.51.100', '203.0.113'];
  return doc.includes(p.slice(0, 3).join('.'));
}

/** Person-shaped strings under name-like keys, anywhere in a parsed JSON value. */
function personValues(value, out, key = '') {
  if (typeof value === 'string') {
    if (PERSON_KEY.test(key) && PERSON_SHAPED.test(value.trim())) out.push(value.trim());
  } else if (Array.isArray(value)) value.forEach((v) => personValues(v, out, key));
  else if (value && typeof value === 'object') {
    // "name" names components, projects and fonts too: it counts as a person's only beside a person's other fields.
    const personish = Object.keys(value).some((k) => PERSON_SIBLING.test(k));
    for (const [k, v] of Object.entries(value)) {
      if (/^name$/i.test(k) && !personish) continue;
      personValues(v, out, k);
    }
  }
  return out;
}

/**
 * Scan `root`. Options:
 *  - `deny`: terms that must not appear (case-insensitive), e.g. from the source project; never printed whole;
 *  - `inventedNames`: person-shaped values the contributor declares invented (the manifest's `seed.inventedNames`);
 *  - `allowedHosts`: extra hosts the manifest names, each with its reason.
 * Returns `{ findings: [{ rule, file, line?, excerpt }], files }`.
 */
export function scan(root, { deny = [], inventedNames = [], allowedHosts = [] } = {}) {
  const findings = [];
  const add = (rule, file, line, excerpt) => findings.push({ rule, file, line, excerpt });
  const invented = new Set(inventedNames.map((n) => n.toLowerCase()));
  // A term needs three letters or digits: a source that writes `/Users/...` or `https://...` would otherwise deny
  // every `...` in the contribution (W3RW-DENYPUNCTUATION).
  const terms = [...new Set(deny.map((t) => String(t).trim()).filter((t) => (t.match(/[\p{L}\p{N}]/gu) ?? []).length >= 3))];
  const termRes = terms.map((t) => ({
    t,
    re: new RegExp(`(^|[^\\p{L}\\p{N}])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu')
  }));
  const files = walk(root);

  for (const { rel, link } of files) {
    if (link) {
      add('symlink', rel, undefined, 'a link points outside what was copied; copy the file itself');
      continue;
    }
    const never = NEVER_CARRIED.find((r) => r.test(rel));
    if (never) {
      add('never carried', rel, undefined, never.why);
      continue;
    }
    for (const { t, re } of termRes) if (re.test(rel)) add('deny term in a path', rel, undefined, mask(t));

    const buf = fs.readFileSync(path.join(root, rel));
    if (isBinary(buf)) continue;
    const text = buf.toString('utf8');
    const lines = text.split(/\r?\n/);
    lines.forEach((line, i) => {
      const n = i + 1;
      for (const [name, re] of SECRET_SHAPES) {
        const m = re.exec(line);
        if (m) add(`secret: ${name}`, rel, n, mask(m[2] ?? m[0]));
      }
      for (const m of line.matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g)) {
        const domain = m[1];
        if (EXAMPLE_EMAIL_DOMAIN.test(domain) || NOT_AN_EMAIL_DOMAIN.test(domain)) continue;
        if (/^\d+(\.\d+)*$/.test(domain)) continue; // a version: pkg@1.2.3
        add('email address', rel, n, mask(m[0]));
      }
      for (const m of line.matchAll(/(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])/g)) {
        if (!ipAllowed(m[1])) add('IP address', rel, n, mask(m[1]));
      }
      for (const m of line.matchAll(/\b(?:https?|wss?):\/\/((?:<[^>\s]*>|\$\{[^}\s]*\}|[A-Za-z0-9._~@:-])+)/g)) {
        if (!allowedHost(m[1].replace(/[.:]+$/, ''), allowedHosts)) add('host', rel, n, maskHost(m[1]));
      }
      for (const m of line.matchAll(/(\/Users\/[^/\s"'`]+|\/home\/[^/\s"'`]+|[A-Za-z]:\\Users\\[^\\\s"'`]+)/g)) {
        add('home folder path', rel, n, mask(m[1]));
      }
      for (const { t, re } of termRes) if (re.test(line)) add('deny term', rel, n, mask(t));
    });

    if (/\.json$/i.test(rel)) {
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = undefined;
      }
      if (parsed !== undefined) {
        for (const v of new Set(personValues(parsed, []))) {
          if (!invented.has(v.toLowerCase())) add('a person-shaped name not declared invented', rel, undefined, mask(v));
        }
      }
    }
  }
  return { findings, files: files.length };
}

/** Group findings for a person: rule → count, then the first few of each. */
export function report(findings, { limit = 8 } = {}) {
  if (!findings.length) return 'scrub: nothing found.';
  const byRule = new Map();
  for (const f of findings) byRule.set(f.rule, [...(byRule.get(f.rule) ?? []), f]);
  const out = [];
  for (const [rule, list] of byRule) {
    out.push(`${rule}: ${list.length}`);
    for (const f of list.slice(0, limit)) out.push(`    ${f.file}${f.line ? `:${f.line}` : ''}  ${f.excerpt}`);
    if (list.length > limit) out.push(`    … and ${list.length - limit} more`);
  }
  return out.join('\n');
}

/**
 * The deny list a real project gives: its `.env*` values, the emails in it (whole, local part and domain), the hosts
 * its URLs name, and the home folder names its paths carry. Held in memory and passed to `scan`; never written.
 */
export function denyFromSource(src) {
  const terms = new Set();
  const all = walk(src).filter((f) => !f.link && !/(^|\/)(node_modules|\.git)(\/|$)/.test(f.rel));
  for (const { rel } of all) {
    let buf;
    try {
      buf = fs.readFileSync(path.join(src, rel));
    } catch {
      continue;
    }
    if (buf.length > 2_000_000 || isBinary(buf)) continue;
    const text = buf.toString('utf8');
    if (/(^|\/)\.env(\.|$)/.test(rel)) {
      for (const line of text.split(/\r?\n/)) {
        const m = /^\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=\s*["']?([^"'#\s]+)/.exec(line);
        if (m && m[1].length >= 6 && !/^(true|false|null|\d+)$/i.test(m[1])) terms.add(m[1]);
      }
      continue;
    }
    for (const m of text.matchAll(/([A-Za-z0-9._%+-]+)@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g)) {
      if (EXAMPLE_EMAIL_DOMAIN.test(m[2]) || NOT_AN_EMAIL_DOMAIN.test(m[2]) || /^\d+(\.\d+)*$/.test(m[2])) continue;
      terms.add(m[0]);
      // A local part alone is a term only when it is shaped like a person's (jo.bloggs, jo_bloggs): a bare "owner"
      // or "hello" is a word every project uses.
      if (/^[A-Za-z]{2,}[._][A-Za-z]{2,}$/.test(m[1])) terms.add(m[1]);
      if (!/^(gmail|googlemail|outlook|hotmail|icloud|yahoo|proton|protonmail)\./i.test(m[2])) terms.add(m[2]);
    }
    for (const m of text.matchAll(/\b(?:https?|wss?):\/\/([A-Za-z0-9._~-]+)/g)) {
      const host = m[1].replace(/\.+$/, '');
      if (!allowedHost(host, []) && !/^\d+(\.\d+)*$/.test(host)) terms.add(host);
    }
    for (const m of text.matchAll(/\/Users\/([^/\s"'`]+)|\/home\/([^/\s"'`]+)/g)) {
      const user = m[1] ?? m[2];
      if (user && user.length >= 3 && !/^(shared|runner|user|you|me|x|name)$/i.test(user)) terms.add(user);
    }
    if (/\.json$/i.test(rel)) {
      try {
        for (const v of personValues(JSON.parse(text), [])) terms.add(v);
      } catch {
        /* not JSON */
      }
    }
  }
  return [...terms];
}
