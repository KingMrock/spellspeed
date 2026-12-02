/* DBETTER, GPL-3.0-only. MAIN world, document_start: response observation only. */
(() => {
  'use strict';
  if (!/^\/replay(?:\.php)?\/?$/.test(location.pathname) || window.DBETTERReplayCapture) return;
  // Capture before the site's router can replace the hash; this never opens a replay.
  if (location.hash.startsWith('#n=')) window.__spellspeedNotesHash = location.hash.slice(3);
  let pending = null, receiver = null;
  const deliver = text => {
    seen = text; for (const fn of readers) { try { fn(text); } catch {} }
    if (receiver) { try { receiver(text); } catch {} }
    else pending = text;
  };
  // Spellspeed's own replay view reads the same text.
  let seen = null; const readers = new Set();
  window.DBLiteReplayText = Object.freeze({ subscribe(fn) { readers.add(fn); if (seen !== null) { try { fn(seen); } catch {} } } });
  // A response that came before the timeline subscribed goes to the timeline only: the own view's readers had it already (it
  // reached them twice and started the own replay twice: Codex audit, 2026-11-26).
  window.DBETTERReplayCapture = Object.freeze({subscribe(fn) {
    receiver = fn;
    if (pending !== null) { const text = pending; pending = null; try { fn(text); } catch {} }
  }});
  const open = XMLHttpRequest.prototype.open;
  const requests = new WeakMap();
  XMLHttpRequest.prototype.open = function (...args) {
    // Only identify the endpoint. Never inspect send(), headers, or the token.
    let replay = false;
    try { const url = new URL(args[1], location.href); replay = url.origin === location.origin && url.pathname === '/view-replay'; } catch {}
    if (!requests.has(this)) {
      this.addEventListener('load', () => {
        if (!requests.get(this)) return;
        try { if (!this.responseType || this.responseType === 'text') deliver(this.responseText); } catch {}
      });
    }
    requests.set(this, replay);
    return Reflect.apply(open, this, args);
  };
})();
