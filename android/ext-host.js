/* Spellspeed for Android, GPL-3.0-only. The part of the chrome.* extension API that third-party extensions imported in
 * the app (Extensions.java) get: storage (local, sync, session), messages between the extension's content and
 * background scripts, tabs.query/sendMessage for its background script, i18n, and the background script's fetch to its
 * own host_permissions through the app (the page itself may not reach them). Anything else is left out, so an
 * extension's own checks (typeof chrome.alarms…) see it missing. Injected by app-loader.js before the extensions. */
(() => {
  'use strict';
  if (window.__spellspeedExt) return;
  const bridge = window.DBETTERApp;
  const base = 'https://appassets.androidplatform.net/ext/';
  const exts = new Map(), fetches = new Map();
  // Fetch requests are named with this page's own random prefix, so a late answer meant for an earlier page is dropped.
  const fetchPrefix = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  let fetchId = 0;
  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const later = fn => setTimeout(fn, 0);
  const tab = () => ({ id: 1, index: 0, windowId: 1, active: true, highlighted: true, incognito: false, status: 'complete', url: location.href, title: document.title });

  function makeEvent() {
    const listeners = [];
    return {
      listeners,
      api: {
        addListener(fn) { if (typeof fn === 'function' && !listeners.includes(fn)) listeners.push(fn); },
        removeListener(fn) { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); },
        hasListener: fn => listeners.includes(fn),
        hasListeners: () => listeners.length > 0
      }
    };
  }
  const fire = (event, ...args) => { for (const fn of event.listeners.slice()) { try { fn(...args); } catch (error) { console.error(error); } } };

  // A call with an optional callback: the callback (with runtime.lastError set on failure), else a promise.
  function finish(ctx, promise, callback) {
    if (typeof callback !== 'function') return promise;
    promise.then(value => callback(value), error => {
      ctx.lastError = { message: String(error?.message || error) };
      try { callback(); } finally { ctx.lastError = undefined; }
    });
  }

  function storageArea(ext, ctx, area) {
    const data = () => ext.storage[area];
    const persist = () => { if (area !== 'session') try { bridge?.extStorageSet?.(ext.id, area, JSON.stringify(data())); } catch (error) { console.warn('Spellspeed extension storage:', error.message); } };
    const changed = changes => {
      if (!Object.keys(changes).length) return;
      persist();
      later(() => { fire(ext.events.storage, clone(changes), area); fire(ext.events.areas[area], clone(changes)); });
    };
    const read = keys => {
      const all = data(), out = {};
      if (keys == null) return clone(all);
      if (typeof keys === 'string') keys = [keys];
      if (Array.isArray(keys)) { for (const k of keys) if (Object.hasOwn(all, k)) out[k] = clone(all[k]); return out; }
      if (typeof keys === 'object') { for (const [k, d] of Object.entries(keys)) out[k] = Object.hasOwn(all, k) ? clone(all[k]) : clone(d); return out; }
      return out;
    };
    const write = items => {
      const all = data(), changes = {};
      for (const [k, v] of Object.entries(items || {})) {
        if (v === undefined || typeof v === 'function') continue;
        const next = clone(v), had = Object.hasOwn(all, k);
        if (had && JSON.stringify(all[k]) === JSON.stringify(next)) continue;
        changes[k] = had ? { oldValue: all[k], newValue: next } : { newValue: next };
        all[k] = next;
      }
      changed(changes);
    };
    const drop = keys => {
      const all = data(), changes = {};
      for (const k of typeof keys === 'string' ? [keys] : keys || []) if (Object.hasOwn(all, k)) { changes[k] = { oldValue: all[k] }; delete all[k]; }
      changed(changes);
    };
    const run = fn => new Promise((resolve, reject) => later(() => { try { resolve(fn()); } catch (error) { reject(error); } }));
    return {
      get(keys, callback) { if (typeof keys === 'function') [keys, callback] = [null, keys]; return finish(ctx, run(() => read(keys)), callback); },
      set(items, callback) { return finish(ctx, run(() => { write(items); }), callback); },
      remove(keys, callback) { return finish(ctx, run(() => { drop(keys); }), callback); },
      clear(callback) { return finish(ctx, run(() => { drop(Object.keys(data())); }), callback); },
      getBytesInUse(keys, callback) { if (typeof keys === 'function') [keys, callback] = [null, keys]; return finish(ctx, run(() => JSON.stringify(read(keys)).length), callback); },
      onChanged: ext.events.areas[area].api,
      QUOTA_BYTES: 10485760
    };
  }

  // Messages from one side (content or background) to the other's onMessage listeners. As in the browser: a listener
  // answers with sendResponse, or keeps it open by returning true (or a promise); no listener is an error.
  function deliver(ext, to, message, sender) {
    return new Promise((resolve, reject) => later(() => {
      const listeners = ext.events.message[to].listeners.slice();
      if (!listeners.length) { reject(new Error('Could not establish connection. Receiving end does not exist.')); return; }
      let answered = false, open = false;
      const respond = value => { if (answered) return; answered = true; resolve(clone(value)); };
      for (const fn of listeners) {
        try {
          const result = fn(clone(message), clone(sender), respond);
          if (result === true) open = true;
          else if (result && typeof result.then === 'function') { open = true; result.then(respond, error => { if (!answered) { answered = true; reject(error); } }); }
        } catch (error) { console.error(error); }
      }
      if (!open && !answered) { answered = true; resolve(undefined); }
    }));
  }

  function messages(ext, name, substitutions) {
    const key = Object.keys(ext.messages || {}).find(k => k.toLowerCase() === String(name).toLowerCase());
    if (name === '@@ui_locale') return (navigator.language || 'en').replace('-', '_');
    if (name === '@@extension_id') return ext.id;
    if (!key) return '';
    const subs = substitutions == null ? [] : Array.isArray(substitutions) ? substitutions.map(String) : [String(substitutions)];
    const entry = ext.messages[key];
    let text = String(entry.message || '');
    for (const [p, v] of Object.entries(entry.placeholders || {})) text = text.split('$' + p + '$').join(String(v.content || '')).split('$' + p.toUpperCase() + '$').join(String(v.content || ''));
    return text.replace(/\$(\d)/g, (_, n) => subs[n - 1] ?? '').replace(/\$\$/g, '$');
  }

  function api(id, kind) {
    const ext = exts.get(id);
    if (!ext) throw new Error('Spellspeed: unknown extension ' + id);
    const ctx = { lastError: undefined };
    const getURL = path => base + id + '/' + String(path || '').replace(/^\/+/, '');
    const sender = kind === 'content' ? { id, url: location.href, origin: location.origin, tab: tab(), frameId: 0 } : { id, url: getURL('_generated_background_page.html') };
    const runtime = {
      id,
      get lastError() { return ctx.lastError; },
      getURL,
      getManifest: () => clone(ext.manifest),
      sendMessage(...args) {
        const callback = typeof args[args.length - 1] === 'function' ? args.pop() : null;
        const message = args.length >= 2 && (args[0] == null || args[0] === id) ? args[1] : args[0];
        // Content → background; the background script has no other extension pages to reach here.
        const sent = kind === 'content' ? deliver(ext, 'background', message, sender) : Promise.reject(new Error('Could not establish connection. Receiving end does not exist.'));
        return finish(ctx, sent, callback);
      },
      onMessage: ext.events.message[kind].api,
      onInstalled: ext.events.installed.api,
      onStartup: ext.events.startup.api,
      getPlatformInfo: callback => finish(ctx, Promise.resolve({ os: 'android', arch: 'arm64', nacl_arch: 'arm' }), callback)
    };
    const chrome = {
      runtime,
      storage: { local: storageArea(ext, ctx, 'local'), sync: storageArea(ext, ctx, 'sync'), session: storageArea(ext, ctx, 'session'), onChanged: ext.events.storage.api },
      i18n: { getMessage: (name, subs) => messages(ext, name, subs), getUILanguage: () => navigator.language || 'en' },
      extension: { getURL }
    };
    if (kind === 'background') {
      chrome.tabs = {
        query: (info, callback) => finish(ctx, Promise.resolve([tab()]), callback),
        get: (tabId, callback) => finish(ctx, tabId === 1 ? Promise.resolve(tab()) : Promise.reject(new Error('No tab with id: ' + tabId)), callback),
        sendMessage(tabId, message, ...rest) {
          const callback = typeof rest[rest.length - 1] === 'function' ? rest.pop() : null;
          const sent = tabId === 1 ? deliver(ext, 'content', message, sender) : Promise.reject(new Error('Could not establish connection. Receiving end does not exist.'));
          return finish(ctx, sent, callback);
        }
      };
    }
    return chrome;
  }

  const toBase64 = buffer => {
    const bytes = new Uint8Array(buffer); let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(text);
  };
  const fromBase64 = text => { const raw = atob(text || ''); const bytes = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i); return bytes; };

  // Same rules as Extensions.matches (Java), which checks again.
  function matches(pattern, url) {
    let u; try { u = new URL(url); } catch { return false; }
    if (pattern === '<all_urls>') return /^https?:$/.test(u.protocol);
    const m = /^(\*|https?):\/\/(\*|\*\.[^/*]+|[^/*]+)(\/.*)$/.exec(pattern);
    if (!m) return false;
    if (m[1] === '*' ? !/^https?:$/.test(u.protocol) : m[1] + ':' !== u.protocol) return false;
    const host = m[2].toLowerCase(), h = u.hostname.toLowerCase();
    if (host.startsWith('*.') ? !(h === host.slice(2) || h.endsWith(host.slice(1))) : host !== '*' && host !== h) return false;
    const glob = new RegExp('^' + m[3].split('*').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
    return glob.test(u.pathname + u.search);
  }

  // The background script's fetch: its host_permissions go through the app, everything else (data:, blob:, other
  // sites) is the page's own fetch.
  function fetchFor(id) {
    const ext = exts.get(id);
    return async function fetch(input, init) {
      const request = new Request(input, init);
      if (!/^https:/.test(request.url) || !ext.hosts.some(p => matches(p, request.url)) || typeof bridge?.extFetch !== 'function') return window.fetch(input, init);
      if (request.signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
      const method = request.method.toUpperCase();
      const body = method === 'GET' || method === 'HEAD' ? '' : toBase64(await request.arrayBuffer());
      const n = fetchPrefix + '-' + ++fetchId;
      const answer = new Promise((resolve, reject) => {
        fetches.set(n, { resolve, reject });
        request.signal?.addEventListener('abort', () => { fetches.delete(n); reject(new DOMException('The operation was aborted.', 'AbortError')); });
      });
      bridge.extFetch(n, id, JSON.stringify({ url: request.url, method, headers: [...request.headers], body }));
      const res = await answer;
      if (!res.ok) throw new TypeError('Failed to fetch (' + res.error + ')');
      const empty = [204, 205, 304].includes(res.status) || method === 'HEAD';
      const response = new Response(empty ? null : fromBase64(res.body), { status: res.status, statusText: res.statusText, headers: res.headers.filter(([name]) => !/^set-cookie2?$/i.test(name)) });
      Object.defineProperty(response, 'url', { value: res.url });
      return response;
    };
  }

  // ---- Keeping extensions' floating elements off the page's own controls (user, 2026-11-23) ----
  // An extension built for a desktop window can put its buttons where, on a phone, DuelingBook's or Spellspeed's are
  // (Custom Card Tools' dock started "left of the card", on DuelingBook's Upload Card/My Cards/Exit). Elements an
  // extension adds to <body> or <html> are recognised by the extension's bundle in the call stack; when such an element
  // floats (fixed or absolute), is not a full-screen panel and covers a control, it is moved, with the CSS translate
  // and scale properties that extensions rarely set (they keep their own left/top), to the nearest free spot, made
  // smaller only when nothing fits. While the extension moves it itself (the player dragging it) it is left alone.
  const FOREIGN = 'spellspeedExtensionUi';
  const fromExtension = () => { const m = /androidplatform\.net\/ext\/([a-z0-9-]+)\/|spellspeed-extension\/([a-z0-9-]+)\//.exec(new Error().stack || ''); return m ? m[1] || m[2] : null; };
  function mark(node) {
    if (!(node instanceof Element) || node.dataset[FOREIGN]) return;
    // Checked after the insertion: where the node really ended up.
    if (node.parentNode !== document.body && node.parentNode !== document.documentElement) return;
    const id = fromExtension();
    if (id) { node.dataset[FOREIGN] = id; layoutSoon(); }
  }
  // The nodes an insertion adds: the inserted operands only (never insertBefore's reference node), a fragment's
  // children taken before it empties.
  const inserted = args => args.flatMap(a => a instanceof DocumentFragment ? [...a.childNodes] : a instanceof Node ? [a] : []);
  function watchInsertions() {
    const wrap = (proto, name, operands) => {
      const original = proto[name];
      if (typeof original !== 'function') return;
      proto[name] = function (...args) {
        let nodes = [];
        try { nodes = inserted(operands(args)); } catch {}
        const out = original.apply(this, args);
        try { for (const n of nodes) mark(n); } catch {}
        return out;
      };
    };
    wrap(Node.prototype, 'appendChild', args => args.slice(0, 1));
    wrap(Node.prototype, 'insertBefore', args => args.slice(0, 1));
    for (const name of ['append', 'prepend', 'before', 'after']) wrap(Element.prototype, name, args => args);
    wrap(Element.prototype, 'insertAdjacentElement', args => args.slice(1, 2));
  }

  const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const rectAt = (x, y, w, h) => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h });
  // The free spot nearest to `rect` (same size) inside the viewport, or null; a pure function, tested in Node.
  // Candidates: a grid, the viewport's edges and every obstacle's edges, so a narrow gap is not missed.
  function findSpot(rect, obstacles, view, margin = 4, step = 6) {
    const w = rect.width, h = rect.height, maxX = view.width - w - margin, maxY = view.height - h - margin;
    if (maxX < margin || maxY < margin) return null;
    const pad = o => rectAt(o.left - margin, o.top - margin, o.width + 2 * margin, o.height + 2 * margin);
    const blocked = obstacles.map(pad);
    const xs = new Set([margin, maxX, rect.left]), ys = new Set([margin, maxY, rect.top]);
    for (let x = margin; x <= maxX; x += step) xs.add(x);
    for (let y = margin; y <= maxY; y += step) ys.add(y);
    for (const o of blocked) { xs.add(o.right); xs.add(o.left - w); ys.add(o.bottom); ys.add(o.top - h); }
    let best = null, bestD = Infinity;
    for (const x of xs) for (const y of ys) {
      if (x < margin || x > maxX || y < margin || y > maxY) continue;
      const d = (x - rect.left) ** 2 + (y - rect.top) ** 2;
      if (d >= bestD) continue;
      const r = rectAt(x, y, w, h);
      if (!blocked.some(o => overlap(o, r) > 0)) { best = { x, y }; bestD = d; }
    }
    return best;
  }
  // The page's own controls: what a floating extension element must not cover. Hidden ones do not count, nor
  // anything inside the extensions' elements. Measured once per layout pass.
  // Also the panels the player reads (Spellspeed's Deck history, Opening odds, Customize: dialogs), whatever their size: only
  // controls were kept clear and a panel's text is none, so Custom Card Tools' dock sat on the Deck history's lines (phone QA
  // 2026-12-02). A panel that leaves no room is given up before the controls are (place()).
  const CONTROLS = 'button,input:not([type=hidden]),select,textarea,a[href],[role=button],[onclick],.menu_btn,img';
  const PANELS = '[role=dialog],.dblite-solo-settings';
  function pageControls() {
    const out = [], vw = innerWidth, vh = innerHeight;
    for (const el of document.querySelectorAll(`${CONTROLS},${PANELS}`)) {
      if (el.closest('[data-spellspeed-extension-ui]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.right <= 0 || r.bottom <= 0 || r.left >= vw || r.top >= vh) continue;
      const panel = el.matches(PANELS);
      if (r.width * r.height > vw * vh * 0.35 && !panel) continue; // backgrounds and big pictures are not controls
      const style = getComputedStyle(el);
      // DuelingBook's buttons are see-through inputs (opacity 0) over drawn ones, greyed out ones without pointer
      // events: still buttons the player sees and will tap.
      if (style.visibility === 'hidden' || (el.tagName === 'IMG' && Number(style.opacity) < 0.1)) continue;
      out.push(panel ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, panel: true } : r);
    }
    return out;
  }
  const placed = new WeakMap(); // element -> { left, top, dx, dy, scale } as last placed, or { manual: true }
  // The player's own drag: a finger or the mouse that went down on that element. A move seen up to 1.5 s after the
  // finger lifts still counts (layout looks once a second). Seen before the extensions' own listeners.
  let pressed = null, liftedAt = 0;
  for (const type of ['pointerdown', 'touchstart', 'mousedown']) addEventListener(type, event => { pressed = event.target instanceof Element ? event.target : null; }, true);
  for (const type of ['pointerup', 'pointercancel', 'touchend', 'touchcancel', 'mouseup']) addEventListener(type, () => { liftedAt = Date.now(); setTimeout(() => { if (Date.now() - liftedAt >= 1500) pressed = null; }, 1600); }, true);
  const draggedBy = el => !!pressed && el.contains(pressed);
  const ours = el => placed.has(el) && !placed.get(el).manual;
  const reset = el => { el.style.removeProperty('translate'); el.style.removeProperty('scale'); };
  function place(el, controls) {
    const style = getComputedStyle(el), was = placed.get(el);
    if (was?.manual) return;
    const view = { width: innerWidth, height: innerHeight };
    // Hidden, not floating, or a panel meant to cover the page: not ours to move, and any move of ours is undone.
    const r = el.getBoundingClientRect();
    if (style.display === 'none' || !['fixed', 'absolute'].includes(style.position) || !el.getClientRects().length || r.width * r.height > view.width * view.height * 0.4) {
      if (was && (was.dx || was.dy || was.scale !== 1)) { reset(el); placed.delete(el); }
      return;
    }
    // An extension that sets translate or scale itself (centring, say) keeps them: the element is left alone.
    if (!ours(el) && (el.style.translate || el.style.scale)) { placed.set(el, { manual: true }); return; }
    const base = { left: r.left - (was?.dx || 0), top: r.top - (was?.dy || 0) };
    // The extension moved it itself. If the player is dragging it, where they put it wins for the rest of the page;
    // otherwise (its own re-layout, the keyboard opening) it is placed again from its new spot.
    if (was && was.scale === 1 && (Math.abs(base.left - was.left) > 1 || Math.abs(base.top - was.top) > 1)) {
      reset(el);
      if (draggedBy(el)) { placed.set(el, { manual: true }); return; }
      placed.delete(el);
      return place(el, controls);
    }
    const others = [...document.querySelectorAll('[data-spellspeed-extension-ui]')].filter(o => o !== el && o.getClientRects().length).map(o => o.getBoundingClientRect());
    const obstacles = controls.concat(others);
    const blocked = rect => obstacles.some(o => overlap(o, rect) > 0);
    if (was && (was.dx || was.dy) && was.scale === 1) {
      // Moved by us at full size: its own spot is known without touching it. Back there once it is free again
      // (another DuelingBook screen); kept where it is while that stays free.
      const own = rectAt(r.left - was.dx, r.top - was.dy, r.width, r.height);
      if (!blocked(own)) { reset(el); placed.set(el, { left: own.left, top: own.top, dx: 0, dy: 0, scale: 1 }); return; }
      if (!blocked(rectAt(r.left, r.top, r.width, r.height))) return;
    } else if (was && was.scale !== 1) {
      reset(el);
      const own = el.getBoundingClientRect();
      if (!blocked(rectAt(own.left, own.top, own.width, own.height))) { placed.set(el, { left: own.left, top: own.top, dx: 0, dy: 0, scale: 1 }); return; }
    } else if (!blocked(rectAt(r.left, r.top, r.width, r.height))) { if (!was) placed.set(el, { left: base.left, top: base.top, dx: 0, dy: 0, scale: 1 }); return; }
    // The nearest free spot, measured unmoved; smaller only when nothing fits at full size; clear of the controls alone when a
    // panel (a full-screen dialog) leaves no room at all.
    reset(el);
    const controlsOnly = obstacles.filter(o => !o.panel);
    for (const [s, list] of [1, 0.85, 0.7, 0.55].map(s => [s, obstacles]).concat(controlsOnly.length < obstacles.length ? [1, 0.85, 0.7, 0.55].map(s => [s, controlsOnly]) : [])) {
      if (s !== 1) el.style.setProperty('scale', String(s), 'important'); else el.style.removeProperty('scale');
      const sr = el.getBoundingClientRect();
      const spot = findSpot(rectAt(sr.left, sr.top, sr.width, sr.height), list, view);
      if (!spot) continue;
      const dx = Math.round(spot.x - sr.left), dy = Math.round(spot.y - sr.top);
      el.style.setProperty('translate', `${dx}px ${dy}px`, 'important');
      // The reference is where it sits unmoved (at this size), so a move by the extension itself can be told apart.
      placed.set(el, { left: sr.left, top: sr.top, dx, dy, scale: s });
      return;
    }
    reset(el);
    placed.set(el, { left: r.left, top: r.top, dx: 0, dy: 0, scale: 1 });
  }
  let layoutTimer = 0, layoutTicker = 0;
  function layout() {
    layoutTimer = 0;
    const elements = [...document.querySelectorAll('[data-spellspeed-extension-ui]')].filter(el => !placed.get(el)?.manual);
    if (!elements.length) return;
    let controls;
    try { controls = pageControls(); } catch { return; }
    for (const el of elements) { try { place(el, controls); } catch (error) { console.warn('Spellspeed extension layout:', error.message); } }
  }
  function layoutSoon() {
    if (!layoutTimer) layoutTimer = setTimeout(layout, 120);
    if (!layoutTicker) {
      // DuelingBook changes screens without telling anyone: look again every second while extension elements exist.
      layoutTicker = setInterval(() => { if (document.querySelector('[data-spellspeed-extension-ui]')) layout(); }, 1000);
      addEventListener('resize', () => { clearTimeout(layoutTimer); layoutTimer = setTimeout(layout, 200); });
    }
  }
  watchInsertions();

  window.__spellspeedExt = {
    // One extension, from DBETTERApp.extensionsFor: its manifest, messages, host patterns and saved storage.
    register(info) {
      const read = area => { try { return JSON.parse(bridge?.extStorage?.(info.id, area) || '{}') || {}; } catch { return {}; } };
      const ext = {
        ...info, hosts: info.hosts || [],
        storage: { local: read('local'), sync: read('sync'), session: {} },
        events: {
          storage: makeEvent(), installed: makeEvent(), startup: makeEvent(),
          areas: { local: makeEvent(), sync: makeEvent(), session: makeEvent() },
          message: { content: makeEvent(), background: makeEvent() }
        }
      };
      exts.set(info.id, ext);
    },
    // After its background script ran: onInstalled after an import or update (then told to the app, so it is not fired
    // again), onStartup on the first page since the app started.
    started(id) {
      const ext = exts.get(id); if (!ext) return;
      later(() => {
        if (ext.reason === 'install' || ext.reason === 'update') { fire(ext.events.installed, { reason: ext.reason }); bridge?.extInstalled?.(id); }
        else if (ext.reason === 'startup') fire(ext.events.startup);
      });
    },
    api, fetchFor, matches, findSpot, layout,
    fetchDone(n, result) { const f = fetches.get(n); if (!f) return; fetches.delete(n); f.resolve(result); }
  };
})();
