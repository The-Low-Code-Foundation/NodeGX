/**
 * P141 — the page a person sees when Claude (or any MCP client) asks to connect to their account on this backend.
 *
 * Two states of one page, at one address (`GET /connector/authorize?…`):
 *
 *   - **not signed in**: the backend's own sign-in, only what this backend has switched on: its providers, a six-digit
 *     code, a magic link, and a password. Each is the endpoint an app already uses; the page's script ends every one
 *     the same way, by handing the session to `POST /connector/session`, which keeps it in a cookie scoped to
 *     `/connector`. A provider or a magic link leaves the page and comes back to this exact address with the existing
 *     one-time handoff code (`nodegx_auth`), which the script trades through `POST /oauth/exchange`.
 *   - **signed in**: consent. Who is asking (the name the app gave AND the host it returns to, labelled as such: a
 *     self-declared name alone is a phishing screen), as whom (the account, with "not you? sign out"), what it may do
 *     (one box per scope, ticked as asked, untickable), Allow / Deny. The form carries a token bound to this sign-in
 *     and this request, so the POST cannot be forged from another page; the GET issues nothing.
 *
 * Everything that came from a client (its name, its redirect host) is escaped. The page sets its own CSP with a
 * per-request nonce and refuses framing (consent in an iframe is clickjacking).
 *
 * @module nodegx-backend/connector/consentPage
 */

import { escapeHtml } from '../server/mini-page';
import { SCOPES, SCOPE_WORDS, type ConnectorScope } from './model';

export interface SignInOptions {
  providers: { id: string; displayName: string }[];
  magicLink: boolean;
  emailCode: boolean;
  password: boolean;
}

export interface PageRequest {
  backendName: string;
  clientName: string;
  redirectHost: string;
  /** Every redirect URI points at this computer: say so. */
  loopbackOnly: boolean;
  /** The authorize request, as the hidden fields of the consent form (and the address to come back to). */
  params: Record<string, string>;
  /** `/connector/authorize?…`, this page's own path and query. */
  selfPath: string;
}

const STYLE = `
:root{color-scheme:light dark;--fg:#1a1a1a;--muted:#5b5b5b;--line:#d9d9d9;--bg:#fff;--card:#f7f7f5;--accent:#1f5f4a;--warn:#8a4b00}
@media (prefers-color-scheme:dark){:root{--fg:#ececec;--muted:#a8a8a8;--line:#3a3a3a;--bg:#161616;--card:#202020;--accent:#7cc4a8;--warn:#f0b35a}}
*{box-sizing:border-box}body{font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;margin:0;background:var(--bg);color:var(--fg)}
main{max-width:440px;margin:48px auto;padding:0 20px}h1{font-size:20px;line-height:1.3;margin:0 0 8px}
p{margin:0 0 12px}.muted{color:var(--muted);font-size:13px}.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px;margin:16px 0}
label{display:block;font-size:13px;color:var(--muted);margin:10px 0 4px}input[type=email],input[type=text],input[type=password]{width:100%;padding:10px;font-size:15px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg)}
button,.button{display:inline-block;width:100%;padding:10px 14px;margin-top:10px;font-size:15px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--fg);cursor:pointer;text-align:center;text-decoration:none}
button.primary{background:var(--accent);border-color:var(--accent);color:#fff}@media (prefers-color-scheme:dark){button.primary{color:#0d1f18}}
.row{display:flex;gap:10px}.row>*{flex:1}.scope{display:flex;gap:10px;align-items:flex-start;margin:8px 0}.scope input{margin-top:4px}
.warn{color:var(--warn)}.err{color:#c0392b;min-height:1em}.or{text-align:center;color:var(--muted);font-size:13px;margin:14px 0 4px}
details summary{cursor:pointer;color:var(--muted);font-size:13px}.mt{margin-top:16px}
button.link{width:auto;margin:0;padding:0;border:0;background:none;color:inherit;text-decoration:underline;font-size:13px}
`;

function shell(title: string, nonce: string, body: string, script = ''): string {
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>` +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">' +
    `<style nonce="${nonce}">${STYLE}</style></head><body><main>${body}</main>` +
    (script ? `<script nonce="${nonce}">${script}</script>` : '') +
    '</body></html>'
  );
}

/** JSON for a `<script>`: `<` escaped so no value can close the element. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').split(String.fromCharCode(0x2028)).join('\\u2028').split(String.fromCharCode(0x2029)).join('\\u2029');
}

function asking(req: PageRequest): string {
  return (
    `<p><strong>${escapeHtml(req.clientName)}</strong> wants to connect to your account on ` +
    `<strong>${escapeHtml(req.backendName)}</strong>.</p>` +
    `<p class="muted">It will send you back to <strong>${escapeHtml(req.redirectHost)}</strong>.</p>` +
    (req.loopbackOnly
      ? `<p class="warn">That address is this computer. Only continue if you started this from an app on this computer.</p>`
      : '')
  );
}

export function signInPage(req: PageRequest, options: SignInOptions, nonce: string): string {
  const parts: string[] = [];
  for (const p of options.providers) {
    parts.push(`<a class="button" href="/oauth/${encodeURIComponent(p.id)}/start?redirect=${encodeURIComponent(req.selfPath)}">Continue with ${escapeHtml(p.displayName)}</a>`);
  }
  if (options.emailCode || options.magicLink) {
    if (parts.length) parts.push('<div class="or">or with your email</div>');
    parts.push(
      '<form id="email-form"><label for="email">Email</label><input id="email" type="email" autocomplete="email" required>' +
        (options.emailCode ? '<button class="primary" type="submit" data-how="code">Email me a code</button>' : '') +
        (options.magicLink ? `<button${options.emailCode ? '' : ' class="primary"'} type="button" id="send-link">Email me a sign-in link</button>` : '') +
        '</form>' +
        '<form id="code-form" hidden><label for="code">The six-digit code we emailed you</label>' +
        '<input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required>' +
        '<button class="primary" type="submit">Sign in</button></form>'
    );
  }
  if (options.password) {
    const pw =
      '<form id="password-form"><label for="username">Username</label><input id="username" type="text" autocomplete="username" required>' +
      '<label for="password">Password</label><input id="password" type="password" autocomplete="current-password" required>' +
      '<button type="submit"' + (parts.length ? '' : ' class="primary"') + '>Sign in</button></form>';
    parts.push(parts.length ? `<details><summary>Sign in with a password</summary>${pw}</details>` : pw);
  }
  const body =
    `<h1>Sign in to ${escapeHtml(req.backendName)}</h1>` +
    asking(req) +
    `<div class="card">${parts.join('') || '<p>This app has no way to sign in switched on.</p>'}<p class="err" id="err" role="alert"></p></div>` +
    '<p class="muted">You will be asked to allow it after you sign in.</p>';
  return shell(`Sign in to ${req.backendName}`, nonce, body, SIGN_IN_SCRIPT.replace('__CFG__', scriptJson({ self: req.selfPath })));
}

/** The page's script: every sign-in ends in `POST /connector/session`, then this page again. */
const SIGN_IN_SCRIPT = `
(function(){var cfg=__CFG__;var err=document.getElementById('err');
function say(m){err.textContent=m||'';}
async function post(url,body){var r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},credentials:'same-origin',body:JSON.stringify(body)});var j={};try{j=await r.json();}catch(e){}if(!r.ok)throw new Error(j.error||('The sign-in failed ('+r.status+').'));return j;}
async function keep(token){await post('/connector/session',{sessionToken:token});location.replace(cfg.self);}
var q=new URLSearchParams(location.search);
if(q.get('nodegx_auth_error')){say(q.get('nodegx_auth_error'));}
if(q.get('nodegx_auth')){say('Signing you in…');post('/oauth/exchange',{code:q.get('nodegx_auth')}).then(function(j){return keep(j.sessionToken);}).catch(function(e){say(e.message);});}
var email=document.getElementById('email');var ef=document.getElementById('email-form');var cf=document.getElementById('code-form');
if(ef)ef.addEventListener('submit',function(e){e.preventDefault();say('');post('/auth/email-code',{email:email.value}).then(function(){ef.hidden=true;cf.hidden=false;document.getElementById('code').focus();}).catch(function(e){say(e.message);});});
if(cf)cf.addEventListener('submit',function(e){e.preventDefault();say('');post('/auth/email-code/verify',{email:email.value,code:document.getElementById('code').value.trim()}).then(function(j){return keep(j.sessionToken);}).catch(function(e){say(e.message);});});
var sl=document.getElementById('send-link');
if(sl)sl.addEventListener('click',function(){if(!email.reportValidity())return;say('');post('/auth/magic-link',{email:email.value,redirect:cfg.self}).then(function(){say('');ef.innerHTML='<p>We emailed a sign-in link to that address, if it has an account. Open it on this device; it brings you back here.</p>';}).catch(function(e){say(e.message);});});
var pf=document.getElementById('password-form');
if(pf)pf.addEventListener('submit',function(e){e.preventDefault();say('');post('/login',{username:document.getElementById('username').value,password:document.getElementById('password').value}).then(function(j){return keep(j.sessionToken);}).catch(function(e){say(e.message);});});
})();`;

/** P144 CHA-001: what this app has open right now, for the person on the page, under each scope. */
export type OpenNow = Record<ConnectorScope, string[]>;

/** The most names one line lists before it says how many more there are. */
const NAMES_SHOWN = 12;

function openNowLine(scope: ConnectorScope, names: string[]): string {
  if (names.length === 0) {
    return scope === 'mcp:read' ? 'Now: no table you can read.' : 'Now: nothing. The owner can open something later, without asking you again.';
  }
  const more = names.length - NAMES_SHOWN;
  return `Now: ${names.slice(0, NAMES_SHOWN).join(', ')}${more > 0 ? `, and ${more} more` : ''}.`;
}

export function consentPage(
  req: PageRequest,
  who: string,
  asked: ConnectorScope[],
  formToken: string,
  nonce: string,
  openNow: OpenNow
): string {
  const hidden = Object.entries(req.params)
    .filter(([k]) => k !== 'scope')
    .map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`)
    .join('');
  const boxes = SCOPES.filter((s) => asked.includes(s))
    .map(
      (s) =>
        `<label class="scope"><input type="checkbox" name="grant" value="${s}" checked><span>${escapeHtml(SCOPE_WORDS[s])}` +
        `<br><span class="muted" data-open-now="${s}">${escapeHtml(openNowLine(s, openNow[s]))}</span></span></label>`
    )
    .join('');
  const body =
    `<h1>Allow ${escapeHtml(req.clientName)}?</h1>` +
    asking(req) +
    `<form method="post" action="/connector/authorize">${hidden}<input type="hidden" name="form_token" value="${escapeHtml(formToken)}">` +
    `<div class="card"><p>It could, as <strong>${escapeHtml(who)}</strong>:</p>${boxes}` +
    '<p class="muted">Only what your account is allowed to do here, never more. You can end this connection at any time.</p></div>' +
    '<div class="row"><button type="submit" name="decision" value="deny">Deny</button>' +
    '<button class="primary" type="submit" name="decision" value="allow">Allow</button></div></form>' +
    `<form method="post" action="/connector/sign-out"><input type="hidden" name="back" value="${escapeHtml(req.selfPath)}">` +
    `<p class="muted mt">Signed in as ${escapeHtml(who)}. <button class="link" type="submit">Not you? Sign out</button></p></form>`;
  return shell(`Allow ${req.clientName}?`, nonce, body);
}

/** A request that cannot be sent back to the client (unknown client, unregistered redirect): said here, never redirected. */
export function stopPage(heading: string, detail: string, nonce: string): string {
  return shell(heading, nonce, `<h1>${escapeHtml(heading)}</h1><p>${escapeHtml(detail)}</p>`);
}
