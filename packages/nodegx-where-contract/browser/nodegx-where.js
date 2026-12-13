/*! nodegx-where.js — where people get stuck, the browser half. MIT License. Copyright (c) The NodeGX contributors.
 *
 * Counts, for the app's own backend only: page views (the path, ids as ":id", never a query, hash or referrer),
 * clicks on controls (their data-step, else their accessible name, cut to 40), form submits (field NAMES and counts,
 * never a value), JS errors (message cut to 120, file and line, never a stack) and rage clicks. Nothing else.
 *
 *   <script src="https://your-backend/analytics.js" defer></script>                  served by the backend
 *   <script src="https://your-backend/analytics.js" data-storage="none" defer></script>   no visit id at all
 *   import where from '@nodegx/where-contract/browser/nodegx-where.js';
 *   where.start({ backend: 'https://your-backend', appId: 'your-app-id' });
 *   fetch(url, { headers: { ...where.headers() } })   // links the backend's refusals to this visit
 *
 * It does NOTHING AT ALL when the browser sends Global Privacy Control, or after where.optOut() (the one thing it
 * stores in localStorage, and what it stores is a "no"). With storage: 'none' it keeps no visit id: counts still
 * arrive, but nothing links one page to the next. Otherwise the visit id is a random UUID in sessionStorage, which
 * the browser deletes with the tab. No cookie, no localStorage id, no fingerprint.
 *
 * The limits and the id rule are @nodegx/where-contract's; its tests hold this file to them.
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root && typeof root === 'object' && !root.nodegxWhere) root.nodegxWhere = api;
  api._auto();
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function (win) {
  'use strict';

  var V = 1;
  var MAX_EVENTS = 50;
  var MAX_BYTES = 16384;
  var PATH_MAX = 120;
  var TARGET_MAX = 40;
  var NAME_MAX = 40;
  var MESSAGE_MAX = 120;
  var FILE_MAX = 120;
  var INVALID_MAX = 20;
  var MAX_AGE_MS = 86400000;
  var RAGE_CLICKS = 3;
  var RAGE_MS = 1000;
  var FLUSH_MS = 10000;
  var OFF_KEY = 'nodegx-where:off';
  var VISIT_KEY = 'nodegx-where:visit';
  // A form's own data-step names the FORM (its submits), so a click somewhere inside it is not a click on it.
  var CONTROL = 'button,a[href],[role=button],input[type=submit],input[type=button],[data-step]:not(form)';
  // Where a person types or picks: a click there is the start of typing, never a click (nor part of a rage).
  var FIELD = 'textarea,select,input:not([type=submit]):not([type=button]):not([type=reset]):not([type=image])';
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // The backend fills this in when it serves the file at /analytics.js, so a plain page needs no attribute.
  var SERVED_APP = /*@served-app*/ null;

  var on = null; // the running state, or null

  function now() {
    return Date.now();
  }

  function gpc() {
    try {
      return !!(win.navigator && win.navigator.globalPrivacyControl === true);
    } catch (e) {
      return false;
    }
  }

  function optedOut() {
    try {
      return win.localStorage.getItem(OFF_KEY) === '1';
    } catch (e) {
      return false;
    }
  }

  function cut(text, max) {
    var s = String(text == null ? '' : text)
      .replace(/\s+/g, ' ')
      .trim();
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  function idLike(seg) {
    var s = seg;
    try {
      s = decodeURIComponent(seg);
    } catch (e) {
      /* as written */
    }
    return (
      /^\d+$/.test(s) ||
      UUID.test(s) ||
      /^[0-9a-f]{12,}$/i.test(s) ||
      (s.length >= 16 && /^[A-Za-z0-9_-]+$/.test(s) && /\d/.test(s) && /[A-Za-z]/.test(s)) ||
      (s.length >= 8 && /^[A-Za-z0-9]+$/.test(s) && /\d/.test(s) && /[a-z]/.test(s) && /[A-Z]/.test(s)) ||
      s.indexOf('@') >= 0
    );
  }

  function normalisePath(pathname) {
    var bare = String(pathname == null ? '/' : pathname).split('#')[0].split('?')[0];
    var segs = bare.split('/').filter(function (s) {
      return s !== '';
    });
    segs = segs.map(function (s) {
      return s === '…' ? s : idLike(s) ? ':id' : s;
    });
    var out = '/' + segs.join('/');
    if (out.length > PATH_MAX) {
      while (segs.length && ('/' + segs.join('/') + '/…').length > PATH_MAX) segs.pop();
      out = segs.length ? '/' + segs.join('/') + '/…' : '/…';
    }
    return out;
  }

  function newVisitId() {
    var c = win.crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    // randomUUID needs a secure context; getRandomValues does not (a phone on the LAN over http).
    var b = new Uint8Array(16);
    c.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    var h = [];
    for (var i = 0; i < 16; i++) h.push((b[i] + 0x100).toString(16).slice(1));
    return h.slice(0, 4).join('') + '-' + h.slice(4, 6).join('') + '-' + h.slice(6, 8).join('') + '-' + h.slice(8, 10).join('') + '-' + h.slice(10).join('');
  }

  function visitFor(storage) {
    if (storage === 'none') return null;
    try {
      var ss = win.sessionStorage; // the real one: it dies with the tab
      var id = ss.getItem(VISIT_KEY);
      if (!id || !UUID.test(id)) {
        id = newVisitId();
        ss.setItem(VISIT_KEY, id);
      }
      return id.toLowerCase();
    } catch (e) {
      return null; // storage refused: count, but link nothing
    }
  }

  // ---- what an element is called ----------------------------------------------------------------------------------

  function accessibleName(el) {
    var label = el.getAttribute('aria-label');
    if (label) return label;
    var by = el.getAttribute('aria-labelledby');
    if (by) {
      var parts = by.split(/\s+/).map(function (id) {
        var t = win.document.getElementById(id);
        return t ? t.textContent : '';
      });
      if (parts.join('').trim()) return parts.join(' ');
    }
    if (el.tagName === 'INPUT') return el.value || el.getAttribute('title') || el.type;
    return el.textContent || el.getAttribute('title') || '';
  }

  function controlOf(node) {
    return node && node.closest ? node.closest(CONTROL) : null;
  }

  function isField(node) {
    return !!(node && node.closest && node.closest(FIELD));
  }

  function nameOfControl(el) {
    var step = el.getAttribute('data-step');
    return cut(step || accessibleName(el) || el.tagName.toLowerCase(), TARGET_MAX);
  }

  // A rage click may land on something that is not a control (a div that looks like a button). Its text is never read:
  // it is named by the nearest data-step, or by its tag.
  function nameForRage(node) {
    var c = controlOf(node);
    if (c) return nameOfControl(c);
    var step = node && node.closest ? node.closest('[data-step]') : null;
    if (step) return cut(step.getAttribute('data-step'), TARGET_MAX);
    return '<' + String((node && node.tagName) || 'page').toLowerCase() + '>';
  }

  function formName(form) {
    return cut(form.getAttribute('data-step') || form.getAttribute('name') || form.getAttribute('id') || 'form', NAME_MAX);
  }

  function fieldName(el) {
    return cut(el.getAttribute('name') || el.getAttribute('id') || el.type || el.tagName.toLowerCase(), NAME_MAX);
  }

  function countFields(form) {
    var n = 0;
    var els = form.elements || [];
    for (var i = 0; i < els.length; i++) {
      var t = (els[i].type || '').toLowerCase();
      var tag = els[i].tagName;
      if ((tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') && t !== 'hidden' && t !== 'submit' && t !== 'button' && t !== 'reset' && t !== 'image') n++;
    }
    return n;
  }

  function uniqueNames(list) {
    var out = [];
    for (var i = 0; i < list.length && out.length < INVALID_MAX; i++) if (list[i] && out.indexOf(list[i]) < 0) out.push(list[i]);
    return out;
  }

  // ---- the running state ------------------------------------------------------------------------------------------

  function currentPath() {
    var name = on.pageName;
    var loc = win.location;
    var p;
    if (typeof name === 'function') {
      try {
        p = String(name({ pathname: loc.pathname, hash: loc.hash, href: loc.href }) || '');
      } catch (e) {
        p = '';
      }
      if (p && p.charAt(0) !== '/') p = '/' + p;
    }
    return normalisePath(p || loc.pathname);
  }

  function push(ev) {
    if (!on) return;
    ev.t = now();
    on.queue.push(ev);
    if (on.queue.length >= MAX_EVENTS) flush();
    else if (!on.timer) on.timer = win.setTimeout(flush, FLUSH_MS);
  }

  function pageView() {
    if (!on) return;
    var path = currentPath();
    if (path === on.lastPath) return; // a replaceState to the same page is not a second view
    on.lastPath = path;
    push({ e: 'page_view', path: path });
  }

  function post(body) {
    var url = on.url;
    var sent = false;
    try {
      if (win.navigator && typeof win.navigator.sendBeacon === 'function') sent = win.navigator.sendBeacon(url, body);
    } catch (e) {
      sent = false;
    }
    if (!sent && typeof win.fetch === 'function') {
      try {
        // text/plain and no credentials: a "simple" request, so no preflight, and nothing of the visitor's goes along.
        win.fetch(url, { method: 'POST', body: body, keepalive: true, mode: 'no-cors', credentials: 'omit' }).catch(function () {});
      } catch (e) {
        /* nothing to do: the page must never notice */
      }
    }
  }

  function send(events, at) {
    var out = events.map(function (ev) {
      var o = {};
      for (var k in ev) if (k !== 't') o[k] = ev[k];
      o.dt = Math.max(0, Math.min(MAX_AGE_MS, at - ev.t));
      return o;
    });
    var body = JSON.stringify({ v: V, app: on.app, visit: on.visit, events: out });
    if (body.length * 3 > MAX_BYTES && out.length > 1) {
      // Too big to be sure of the byte count: halve until each half fits.
      var half = Math.ceil(events.length / 2);
      send(events.slice(0, half), at);
      send(events.slice(half), at);
      return;
    }
    if (body.length * 3 > MAX_BYTES && new Blob([body]).size > MAX_BYTES) return; // one event too large: dropped
    post(body);
  }

  function flush() {
    if (!on) return;
    if (on.timer) {
      win.clearTimeout(on.timer);
      on.timer = null;
    }
    if (on.pendingInvalid.length) blockedSubmits();
    while (on.queue.length) send(on.queue.splice(0, MAX_EVENTS), now());
  }

  // ---- the listeners ------------------------------------------------------------------------------------------------

  function onClick(ev) {
    if (!on) return;
    // A new click starts a new attempt: the fields an earlier blocked attempt named are that attempt's, even when the
    // two came faster than a timer could run.
    if (on.pendingInvalid.length) blockedSubmits();
    var target = ev.target;
    if (isField(target)) {
      on.rage = { el: null, first: 0, n: 0, sent: false };
      return;
    }
    var control = controlOf(target);
    var path = currentPath();
    if (control) push({ e: 'click', path: path, target: nameOfControl(control) });
    var el = control || target;
    var t = now();
    var r = on.rage;
    if (r.el === el && t - r.first <= RAGE_MS) {
      r.n++;
    } else {
      on.rage = r = { el: el, first: t, n: 1, sent: false };
    }
    if (r.n >= RAGE_CLICKS && !r.sent) {
      r.sent = true;
      push({ e: 'rage_click', path: path, target: nameForRage(el) });
    }
  }

  function onSubmit(ev) {
    if (!on) return;
    var form = ev.target;
    if (!form || form.tagName !== 'FORM') return;
    if (on.pendingInvalid.length) blockedSubmits();
    // With novalidate the browser lets an invalid form through: say which fields it thinks are wrong, by name.
    var invalid = [];
    var els = form.elements || [];
    for (var i = 0; i < els.length; i++) if (els[i].validity && els[i].validity.valid === false) invalid.push(fieldName(els[i]));
    push({ e: 'submit', path: currentPath(), form: formName(form), fields: countFields(form), blocked: false, invalid: uniqueNames(invalid) });
  }

  // The browser blocks an invalid submit before `submit` fires, and fires `invalid` on each field instead (it does
  // not bubble, so it is caught on the way down). The fields of one attempt are gathered and sent as ONE blocked submit.
  function onInvalid(ev) {
    if (!on) return;
    var el = ev.target;
    var form = el && el.form;
    if (!form) return;
    on.pendingInvalid.push({ form: form, name: fieldName(el) });
    if (!on.invalidTimer) on.invalidTimer = win.setTimeout(blockedSubmits, 0);
  }

  function blockedSubmits() {
    if (!on) return;
    if (on.invalidTimer) {
      win.clearTimeout(on.invalidTimer);
      on.invalidTimer = null;
    }
    var pending = on.pendingInvalid;
    on.pendingInvalid = [];
    var forms = [];
    for (var i = 0; i < pending.length; i++) if (forms.indexOf(pending[i].form) < 0) forms.push(pending[i].form);
    for (var j = 0; j < forms.length; j++) {
      var names = [];
      for (var k = 0; k < pending.length; k++) if (pending[k].form === forms[j]) names.push(pending[k].name);
      push({ e: 'submit', path: currentPath(), form: formName(forms[j]), fields: countFields(forms[j]), blocked: true, invalid: uniqueNames(names) });
    }
  }

  function fileOf(url) {
    if (!url) return '';
    try {
      return cut(new URL(String(url), win.location.href).pathname, FILE_MAX);
    } catch (e) {
      return cut(String(url).split('#')[0].split('?')[0], FILE_MAX);
    }
  }

  // "Error: No receipt printer", the same in every browser: the error's own name and message where the page can see
  // them (Chrome prefixes the event's message with "Uncaught", Firefox does not), the event's message otherwise.
  function errorText(ev) {
    var err = ev && ev.error;
    if (err && typeof err === 'object' && err.message) return (err.name || 'Error') + ': ' + err.message;
    return (ev && ev.message) || 'Script error';
  }

  function onError(ev) {
    if (!on) return;
    if (ev && ev.target && ev.target !== win && ev.target.nodeType === 1) return; // an image that failed to load
    push({
      e: 'js_error',
      path: currentPath(),
      message: cut(errorText(ev), MESSAGE_MAX),
      file: fileOf(ev && ev.filename),
      line: ev && ev.lineno > 0 ? Math.floor(ev.lineno) : 0
    });
  }

  function onRejection(ev) {
    if (!on) return;
    var r = ev && ev.reason;
    var message = r && typeof r === 'object' && r.message ? r.message : String(r);
    push({ e: 'js_error', path: currentPath(), message: cut('Unhandled rejection: ' + message, MESSAGE_MAX), file: '', line: 0 });
  }

  function onHidden() {
    if (win.document.visibilityState === 'hidden') flush();
  }

  function wrapHistory(method) {
    var h = win.history;
    var original = h && h[method];
    if (typeof original !== 'function' || original.__nodegxWhere) return;
    var wrapped = function () {
      var out = original.apply(this, arguments);
      pageView(); // a no-op once stopped
      return out;
    };
    wrapped.__nodegxWhere = true;
    h[method] = wrapped;
  }

  var listeners = [
    ['document', 'click', onClick, true],
    ['document', 'submit', onSubmit, true],
    ['document', 'invalid', onInvalid, true],
    ['document', 'visibilitychange', onHidden, false],
    ['window', 'pagehide', flush, false],
    ['window', 'popstate', pageView, false],
    ['window', 'hashchange', pageView, false],
    ['window', 'error', onError, true],
    ['window', 'unhandledrejection', onRejection, false]
  ];

  function listen(add) {
    for (var i = 0; i < listeners.length; i++) {
      var l = listeners[i];
      var target = l[0] === 'document' ? win.document : win;
      target[add ? 'addEventListener' : 'removeEventListener'](l[1], l[2], l[3]);
    }
  }

  // ---- the API --------------------------------------------------------------------------------------------------------

  /**
   * Start counting. Returns true when it started, false when it did nothing (GPC, opted out, already running, or no
   * backend/app given). Options: backend (the backend's address), appId, storage ('session' | 'none'),
   * pageName(location) → a path or a page's name.
   */
  function start(opts) {
    opts = opts || {};
    if (on) return false;
    if (gpc() || optedOut()) return false; // do nothing at all
    var app = opts.appId || SERVED_APP;
    var url = opts.endpoint || (opts.backend ? String(opts.backend).replace(/\/+$/, '') + '/analytics/events' : null);
    if (!app || !url || !win.document) return false;
    var storage = opts.storage === 'none' ? 'none' : 'session';
    on = {
      app: String(app),
      url: url,
      storage: storage,
      visit: visitFor(storage),
      pageName: opts.pageName,
      queue: [],
      timer: null,
      lastPath: null,
      rage: { el: null, first: 0, n: 0, sent: false },
      pendingInvalid: [],
      invalidTimer: null
    };
    wrapHistory('pushState');
    wrapHistory('replaceState');
    listen(true);
    pageView();
    return true;
  }

  /** Stop, and remember "no" in localStorage: nothing is counted on this device until optIn(). Unsent events are dropped. */
  function optOut() {
    try {
      win.localStorage.setItem(OFF_KEY, '1');
    } catch (e) {
      /* still stops for this page */
    }
    try {
      win.sessionStorage.removeItem(VISIT_KEY);
    } catch (e) {
      /* nothing kept */
    }
    stop(false);
  }

  /** Forget the "no". Counting starts again at the next start(). */
  function optIn() {
    try {
      win.localStorage.removeItem(OFF_KEY);
    } catch (e) {
      /* nothing kept */
    }
  }

  function stop(sendFirst) {
    if (!on) return;
    if (sendFirst !== false) flush();
    if (on.timer) win.clearTimeout(on.timer);
    if (on.invalidTimer) win.clearTimeout(on.invalidTimer);
    listen(false);
    on = null;
  }

  /** The header that links this visit's own calls to the backend: `{ 'X-Nodegx-Visit': id }`, or {} when there is none. */
  function headers() {
    return on && on.visit ? { 'X-Nodegx-Visit': on.visit } : {};
  }

  function isOn() {
    return !!on;
  }

  /** Called once when the file loads: a script tag served by the backend, or one with data-app-id, starts itself. */
  function auto() {
    var doc = win.document;
    var el = doc && doc.currentScript;
    if (!el || !el.getAttribute) return;
    var app = el.getAttribute('data-app-id') || SERVED_APP;
    if (!app || el.getAttribute('data-start') === 'manual') return;
    var endpoint;
    try {
      endpoint = new URL('analytics/events', el.src || win.location.href).href;
    } catch (e) {
      return;
    }
    start({ appId: app, endpoint: el.getAttribute('data-endpoint') || endpoint, storage: el.getAttribute('data-storage') || 'session' });
  }

  return {
    start: start,
    stop: stop,
    flush: flush,
    optOut: optOut,
    optIn: optIn,
    headers: headers,
    isOn: isOn,
    normalisePath: normalisePath,
    _auto: auto
  };
});
