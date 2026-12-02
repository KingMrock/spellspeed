/* Spellspeed, GPL-3.0-only. See NOTICE.txt. */
// Chat bubbles in Spellspeed's own duel view (a player's request, 2026-11-26): a duelist's chat line pops out of their avatar,
// the other player's typing shows as three dots there, and a Thinking / OK signal pops as a small bubble with its icon.
// own-duel.js calls sync(state) on each of its ticks in a live duel (never in a replay) with plain copies only:
//   { root, layout ('wide'|'compact'|'phone'|'db'), watching, me: { name, typing, signal }, opp: { ... }, chat: [{ who, name, text, at }] }
// Only the two duelists' lines get a bubble ('me' / 'opp'); spectators' and system lines never do. Chat text is untrusted: it goes in
// as textContent only. Bubbles never take the pointer and are placed beside the avatar where they cover no control.
// The DuelingBook look (db-layout.js) has its own switch, off by default (user, 2026-11-29: DuelingBook has no bubbles, but players may
// add them there): its lines pop beside our copies of DuelingBook's avatars; its own avatar keeps showing typing and signals.
// No phone bubbles: the phone layout has no avatar. DBLiteBubbles.set({ on }) switches them in Spellspeed's look (on by default),
// set({ db }) in the DuelingBook look (off by default); both kept in this browser.
(root => {
  'use strict';
  const HOLD = 3500, PER_CHAR = 60, MAX_HOLD = 9000, IN = 160, OUT = 90, EMOTE = 1600, FRESH = 2500, STALE = 60000, GAP = 10, EDGE = 6, KEY = 'dblite-bubbles';
  const WHO = ['me', 'opp'], HARD = 10, NARROW = 150;

  // ---------- Pure part ----------
  // How long a line stays, by its length in characters (not UTF-16 units).
  const duration = text => Math.min(MAX_HOLD, HOLD + PER_CHAR * Array.from(String(text ?? '')).length);
  const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const clamp = (v, lo, hi) => (hi < lo ? lo : Math.max(lo, Math.min(hi, v)));
  // Where a bubble of size {w, h} goes beside the anchor rectangle, inside bounds, covering the least of what it must avoid
  // ([{ left, top, right, bottom, weight }]). Sides in order of preference; ties keep the order. Returns { side, x, y, tail }
  // (tail: where along the facing edge the point sits), or null when every place is off the bounds or over a control.
  function place(a, size, bounds, avoid = [], order = ['above', 'left', 'right', 'below']) {
    const cx = (a.left + a.right) / 2, cy = (a.top + a.bottom) / 2, { w, h } = size;
    let best = null;
    // Along each side: centred on the avatar, or flush with either of its edges (whichever covers less; centred on a tie). Beside it,
    // also standing out above or below its corner by all but 6 px (round 9: at 960 x 540 the avatar sits between the chat lines and
    // the Thinking / OK buttons, and only its upper left corner was free).
    order.forEach((side, rank) => {
      const across = side === 'above' || side === 'below';
      const main = across ? (side === 'above' ? a.top - GAP - h : a.bottom + GAP) : (side === 'left' ? a.left - GAP - w : a.right + GAP);
      if (across ? main < bounds.top || main + h > bounds.bottom : main < bounds.left || main + w > bounds.right) return;
      const starts = across ? [cx - w / 2, a.left - 6, a.right + 6 - w] : [cy - h / 2, a.top - 4, a.bottom + 4 - h, a.top + 6 - h, a.bottom - 6];
      for (const start of starts) {
        const x = across ? clamp(start, bounds.left, bounds.right - w) : main, y = across ? main : clamp(start, bounds.top, bounds.bottom - h);
        const box = { left: x, top: y, right: x + w, bottom: y + h };
        // A control (weight 10 or more) or the avatar itself is never covered: that place is out. Cards are only a cost.
        if (overlap(box, a) > 0 || avoid.some(r => (r.weight ?? 1) >= HARD && overlap(box, r) > 0)) continue;
        const cost = avoid.reduce((sum, r) => sum + overlap(box, r) * (r.weight ?? 1), 0);
        if (!best || cost < best.cost) {
          const tail = across ? clamp(cx - x, 12, w - 12) : clamp(cy - y, 10, h - 10);
          best = { side, x: Math.round(x), y: Math.round(y), tail: Math.round(tail), cost, rank };
        }
      }
    });
    return best && { side: best.side, x: best.x, y: best.y, tail: best.tail, cost: best.cost };
  }
  const api = { duration, place };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (!root.document || root.DBLiteBubbles) return;

  // ---------- Page part ----------
  const doc = root.document, warn = error => { try { console.warn('Spellspeed bubbles:', error); } catch {} };
  let on = true, onDb = false;
  try { on = root.localStorage.getItem(KEY) !== 'off'; onDb = root.localStorage.getItem(`${KEY}-db`) === 'on'; } catch {}
  let clock = () => Date.now(), layer = null, style = null, last = null, timer = 0, primed = false, since = -1, seenAt = new Set(), synced = 0;
  const slots = { me: null, opp: null }, signals = { me: '', opp: '' }, leaving = [];
  const reduced = () => { try { return !!root.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches; } catch { return false; } };
  const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; };
  const CSS = `
  .od-bubbles{position:absolute;left:0;top:0;width:100%;height:100%;z-index:45;pointer-events:none!important;overflow:visible;contain:layout style}
  .od-bubbles,.od-bubbles *{pointer-events:none!important;user-select:none}
  .od-bub{position:absolute;left:0;top:0;box-sizing:border-box;max-width:240px;width:max-content;padding:7px 11px 7px 10px;border-radius:9px;border-left:2px solid var(--ink);
    background:#141a30f2;color:#e8ecf6;font:500 13.5px/1.36 Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif;box-shadow:0 0 0 1px #3d4a78,0 6px 18px #0009;--ink:#ffbe3d}
  .od-bub.opp{--ink:#ff7b69}
  .od-bub::after{content:'';position:absolute;width:10px;height:10px;background:#141a30;rotate:45deg;box-shadow:1px 1px 0 #3d4a78}
  .od-bub[data-side=above]::after{bottom:-6px;left:calc(var(--tail) - 5px)}
  .od-bub[data-side=below]::after{top:-6px;left:calc(var(--tail) - 5px);rotate:225deg}
  .od-bub[data-side=left]::after{right:-6px;top:calc(var(--tail) - 5px);rotate:-45deg}
  .od-bub[data-side=right]::after{left:-7px;top:calc(var(--tail) - 5px);rotate:135deg;background:var(--ink);box-shadow:none;width:9px;height:9px}
  .od-bub-t{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden;overflow-wrap:anywhere;white-space:normal}
  .od-bub[data-kind=typing],.od-bub[data-kind=emote]{padding:6px 10px 6px 9px}
  .od-bub-dots{display:flex;gap:4px;align-items:center;height:18px}
  .od-bub-dots i{width:6px;height:6px;border-radius:50%;background:#c9d2ea;animation:od-bub-dot 1.1s ease-in-out 3}
  .od-bub-dots i:nth-child(2){animation-delay:.16s}.od-bub-dots i:nth-child(3){animation-delay:.32s}
  .od-bub-still{font-size:16px;line-height:18px;letter-spacing:1px;color:#c9d2ea}
  .od-bub .od-em{display:block;height:24px;width:auto;font-size:20px;line-height:24px}
  .od-bub .od-bub-g{display:block;width:20px;height:20px;fill:none;stroke:var(--ink);stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
  @keyframes od-bub-dot{0%,70%,100%{opacity:.35;transform:none}35%{opacity:1;transform:translateY(-2px)}}
  @media (prefers-reduced-motion:reduce){.od-bub-dots i{animation:none}}`;

  function ensureLayer(host) {
    if (!style?.isConnected) { style = doc.getElementById('dblite-bubbles-style') || el('style'); style.id = 'dblite-bubbles-style'; style.textContent = CSS; (doc.head || doc.documentElement).append(style); }
    if (!layer || layer.parentNode !== host) { layer?.remove(); layer = el('div', 'od-bubbles'); layer.setAttribute('aria-hidden', 'true'); host.append(layer); }
    return layer;
  }
  // The avatar of a player in the layout shown: DuelingBook's own in its layout, Spellspeed's plate otherwise (re-read each time:
  // plates are replaced whenever their status changes).
  // In the DuelingBook look: our copy of its avatar (db-mirror.js), where the player sees it; DuelingBook's own one, under the view, may
  // stand elsewhere (Spellspeed's layout of its screen moved it: the bubbles were misplaced, 2026-11-29).
  function anchorOf(who, s) {
    const id = who === 'me' ? 'avatar1' : 'avatar2';
    const node = s.layout === 'db' ? s.root.querySelector(`.od-dbc [data-db-id=${id}]`) || doc.getElementById(id) : s.root.querySelector(`.od-plate.${who} > .av`);
    if (!node) return null;
    const r = node.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? r : null;
  }
  // What a bubble must not cover: controls weigh most, then cards, then the other player's bubble. Your hand's whole strip counts
  // (its cards rise on hover); the opponent's hand only by its cards (its strip spans the board's width).
  const CONTROLS = 'button,[role=button],input,textarea,select,.od-lpbtn,.od-pl .lp,.od-phases,.od-hand,.od-actions,.od-handtools,.od-signal:not([hidden]),form.od-chat,.od-social,.od-log-head,.od-plate,.od-bar';
  // DuelingBook's own screen, in its layout: its buttons (ids ending _btn), phases, Life Points, avatars and chat input, as our copies
  // carry them (their ids as data-db-id).
  const DB_CONTROLS = '[data-db-id$=_btn],[data-db-id=m1],[data-db-id=m2],[data-db-id=bp],[data-db-id=ep],[data-db-id=dp],[data-db-id=sp],.lifepoints,.duel_avatar,.cin_txt,.token_btn,.button';
  const CARDS = '.od-card,.od-cell.pile';
  // The duel log's and the chat's own text is never covered either (QA 2026-11-30: in the DuelingBook look a bubble lay over the log line
  // it repeated; in the Spellspeed look at 960 x 540 the OK bubble lay over a chat line): Spellspeed's plays list, chat lines and typing
  // line, the text itself rather than the empty room under it (the plays list down to its last line shown); DuelingBook's chat boxes
  // (.cout_txt, its duel log among them).
  const DB_TEXT = '.cout_txt';
  const hardOf = s => (s.layout === 'db' ? `${CONTROLS},${DB_CONTROLS},${DB_TEXT}` : CONTROLS);
  function textRects(s) {
    if (s.layout === 'db') return [];
    const out = [], box = n => { const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null; };
    for (const list of s.root.querySelectorAll('.od-log-list')) {
      const r = box(list); if (!r) continue;
      let last = null, n = list.lastElementChild;
      for (let i = 0; n && !last && i < 30; i++, n = n.previousElementSibling) last = box(n);
      out.push(last && last.bottom < r.bottom ? { ...r, bottom: Math.max(r.top, last.bottom) } : r);
    }
    for (const n of s.root.querySelectorAll('.od-talk > *,.od-typing:not([hidden])')) { const r = box(n); if (r) out.push(r); }
    return out;
  }
  function avoidList(s, self) {
    const scope = s.root, out = [];
    const add = (sel, weight) => { for (const n of scope.querySelectorAll(sel)) { if (layer?.contains(n)) continue; const r = n.getBoundingClientRect(); if (r.width > 0 && r.height > 0) out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, weight }); } };
    add(hardOf(s), HARD); for (const r of textRects(s)) out.push({ ...r, weight: HARD }); add(CARDS, 2);
    for (const who of WHO) { const o = slots[who]; if (o && o !== self && o.box) out.push({ ...o.box, weight: 6 }); }
    return out;
  }
  function coversControl(box, s) {
    if (!box) return false;
    const scope = s.root;
    if (textRects(s).some(r => r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top)) return true;
    for (const n of scope.querySelectorAll(hardOf(s))) {
      if (layer?.contains(n)) continue;
      const r = n.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top) return true;
    }
    return false;
  }
  function position(slot, s) {
    const a = anchorOf(slot.who, s);
    if (!a) { slot.node.style.visibility = 'hidden'; slot.at = ''; return; }
    const key = [a.left, a.top, a.width, a.height, innerW()].map(Math.round).join();
    // Kept while the avatar stays, unless a control has come under the bubble since (review #20: a DuelingBook button shown
    // under a bubble stayed covered until the bubble went).
    if (slot.at === key && !coversControl(slot.box, s)) return;
    const host = s.root.getBoundingClientRect(), w = slot.node.offsetWidth || 0, h = slot.node.offsetHeight || 0;
    const bounds = { left: host.left + EDGE, top: host.top + EDGE, right: host.right - EDGE, bottom: host.bottom - EDGE };
    const order = slot.who === 'opp' ? ['below', 'left', 'right', 'above'] : ['above', 'left', 'right', 'below'];
    const avoid = avoidList(s, slot);
    slot.node.style.maxWidth = '';
    let size = { w: slot.node.offsetWidth || w, h: slot.node.offsetHeight || h }, spot = place(a, size, bounds, avoid, order);
    // No room for a long line beside the avatar: once more on narrower lines (two at most, cut short) before it waits unseen.
    if (!spot && slot.kind === 'text' && size.w > NARROW) {
      slot.node.style.maxWidth = `${NARROW}px`;
      size = { w: slot.node.offsetWidth || NARROW, h: slot.node.offsetHeight || h };
      spot = place(a, size, bounds, avoid, order);
    }
    if (!spot) { slot.node.style.maxWidth = ''; slot.node.style.visibility = 'hidden'; slot.at = ''; return; }
    slot.at = key; slot.box = { left: spot.x, top: spot.y, right: spot.x + size.w, bottom: spot.y + size.h };
    const st = slot.node.style;
    st.left = `${spot.x - host.left}px`; st.top = `${spot.y - host.top}px`; st.setProperty('--tail', `${spot.tail}px`); st.visibility = '';
    slot.node.dataset.side = spot.side;
  }
  const innerW = () => root.innerWidth || 0;

  function bubbleNode(who, kind, content) {
    const node = el('div', `od-bub ${who}`); node.dataset.kind = kind; node.dataset.who = who;
    if (kind === 'text') node.append(el('div', 'od-bub-t', content));
    else if (kind === 'typing') {
      if (reduced()) node.append(el('span', 'od-bub-still', '…'));
      else { const dots = el('span', 'od-bub-dots'); dots.append(el('i'), el('i'), el('i')); node.append(dots); }
    } else node.append(content);
    return node;
  }
  function enter(node) {
    try { node.animate?.(reduced() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: IN, easing: 'cubic-bezier(.2,.7,.3,1)' }); } catch {}
  }
  function leave(slot, t, fast = false) {
    if (!slot) return;
    const node = slot.node, time = fast ? IN : OUT;
    node.dataset.gone = '1'; node.style.opacity = '0';
    try { node.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: time, easing: 'ease-in' }); } catch {}
    leaving.push({ node, until: t + time });
  }
  function show(who, kind, content, hold, s, t) {
    const old = slots[who];
    if (old) leave(old, t, true); // the same player's new bubble crossfades over the old one
    const node = bubbleNode(who, kind, content);
    node.style.visibility = 'hidden';
    ensureLayer(s.root).append(node);
    const slot = slots[who] = { who, kind, node, until: hold == null ? Infinity : t + hold, at: '', box: null, text: kind === 'text' ? String(content) : '' };
    position(slot, s);
    enter(node);
    return slot;
  }
  function drop(who, t) { const slot = slots[who]; slots[who] = null; leave(slot, t); }
  function clearAll() {
    for (const who of WHO) { slots[who]?.node.remove(); slots[who] = null; }
    for (const g of leaving.splice(0)) g.node.remove();
    clearTimeout(timer); timer = 0;
  }
  // The icon of a signal: a drawn glyph in the player's colour, the same as the signal buttons at the avatar (no system emoji).
  const GLYPHS = { think: 'M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4 3v-3H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM8 11h.01M12 11h.01M16 11h.01', ok: 'M5 12.5l4.5 4.5L19 7.5' };
  const SVG = 'http://www.w3.org/2000/svg';
  function emoteIcon(who, kind) {
    const NS = SVG, svg = doc.createElementNS(NS, 'svg'), path = doc.createElementNS(NS, 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'od-bub-g'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', GLYPHS[kind === 'think' ? 'think' : 'ok']); svg.append(path);
    return svg;
  }
  const showsTyping = (who, s) => s.layout !== 'db' && !!s[who]?.typing && (who === 'opp' || !!s.watching);

  // Expiries, leftovers and what comes back after a line (the typing dots); then a wake-up at the next deadline.
  function step(t = clock()) {
    for (let i = leaving.length - 1; i >= 0; i--) if (leaving[i].until <= t) { leaving[i].node.remove(); leaving.splice(i, 1); }
    const s = last;
    if (s?.root) for (const who of WHO) {
      const slot = slots[who];
      if (slot && slot.until <= t) drop(who, t);
      const now = slots[who];
      if (!now && showsTyping(who, s)) show(who, 'typing', '', null, s, t);
      else if (now?.kind === 'typing' && !showsTyping(who, s)) drop(who, t);
      else if (now) position(now, s);
    }
    clearTimeout(timer); timer = 0;
    const next = Math.min(...leaving.map(g => g.until), ...WHO.map(w => slots[w]?.until ?? Infinity));
    if (Number.isFinite(next)) timer = root.setTimeout(() => { try { step(); } catch (error) { warn(error); } }, Math.max(16, next - t));
  }
  function sync(s) {
    const t = clock();
    if (!(s?.layout === 'db' ? onDb : on) || !s?.root || !s.root.isConnected || s.layout === 'phone') { last = null; clearAll(); primeFrom(s); return; }
    last = s;
    const fresh = [];
    for (const line of Array.isArray(s.chat) ? s.chat : []) {
      const at = Number(line?.at) || 0, key = `${at}|${line?.name}|${line?.text}`;
      if (at < since || at === since && seenAt.has(key)) continue;
      if (at > since) { since = at; seenAt = new Set(); }
      seenAt.add(key);
      if (primed && WHO.includes(line.who) && typeof line.text === 'string' && line.text.trim() && isFresh(at)) fresh.push(line);
    }
    if (!primed) { primed = true; if (since < 0) since = Date.now(); }
    synced = Date.now();
    // Your own line pops only where the chat is not on screen (DuelingBook's layout, the log drawer closed): beside the log it would
    // repeat the line just written there (user, 2026-11-26). The opponent's always pops.
    // Measured only when a line of yours came (it measured the log on every tick).
    const talkShown = fresh.some(line => line.who === 'me') && chatShown(s);
    for (const line of fresh) { if (line.who === 'me' && talkShown) continue; const text = line.text.trim(); show(line.who, 'text', text, duration(text), s, t); }
    for (const who of WHO) {
      const sig = s.layout === 'db' ? '' : String(s[who]?.signal || '');
      if (sig && sig !== signals[who] && slots[who]?.kind !== 'text') show(who, 'emote', emoteIcon(who, sig, s), EMOTE, s, t);
      signals[who] = sig;
    }
    step(t);
  }
  // A line is fresh when it came since the last look (a hidden or busy page may not tick for seconds: the first chat line of a real
  // duel got no bubble), within a minute; or in the last 2.5 s.
  function isFresh(at) { const age = Date.now() - at; return age < FRESH || age < STALE && at >= synced - FRESH; }
  function chatShown(s) {
    if (s.layout === 'db' || s.layout === 'phone') return false;
    const talk = s.root.querySelector('.od-talk') || s.root.querySelector('.od-log');
    if (!talk || talk.closest('[hidden]')) return false;
    const r = talk.getBoundingClientRect?.();
    return !!r && r.width > 0 && r.height > 0 || !r?.width && !!talk.isConnected && s.layout === 'wide';
  }
  // Lines already in the log when the view (re)appears are history: never popped again.
  function primeFrom(s) {
    for (const line of Array.isArray(s?.chat) ? s.chat : []) { const at = Number(line?.at) || 0; if (at > since) { since = at; seenAt = new Set(); } if (at === since) seenAt.add(`${at}|${line?.name}|${line?.text}`); }
    if (since < 0) since = Date.now();
    primed = true;
  }

  root.DBLiteBubbles = {
    ...api, sync,
    get: () => ({ on, db: onDb }),
    set(next = {}) {
      if (typeof next.on === 'boolean' && next.on !== on) { on = next.on; try { if (on) root.localStorage.removeItem(KEY); else root.localStorage.setItem(KEY, 'off'); } catch {} if (!on && last?.layout !== 'db') clearAll(); }
      if (typeof next.db === 'boolean' && next.db !== onDb) { onDb = next.db; try { if (onDb) root.localStorage.setItem(`${KEY}-db`, 'on'); else root.localStorage.removeItem(`${KEY}-db`); } catch {} if (!onDb && last?.layout === 'db') clearAll(); }
      return { on, db: onDb };
    },
    // For tests and checks: what is up now, and a stand-in clock.
    state: () => Object.fromEntries(WHO.map(who => [who, slots[who] ? { kind: slots[who].kind, text: slots[who].text, until: slots[who].until, side: slots[who].node.dataset.side || '' } : null])),
    clock(fn) { clock = typeof fn === 'function' ? fn : () => Date.now(); },
    step: t => step(t)
  };
})(globalThis);
