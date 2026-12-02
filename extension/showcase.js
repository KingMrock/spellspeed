// Spellspeed - GPL-3.0-only
// The first-launch showcase's director (docs/spellspeed-onboarding-showcase.md, A3-A7): plays the written duel of showcase-duel.js
// through the own view's replay path, with a caption line, a pointer ghost, the controls and the final choice. Loaded only on
// duelingbook.com/#spellspeed-showcase (loader.js); reads and sends nothing of a duel. Everything it tries (layout, levels, 3D table,
// rarities) is put back when it ends, except what the player keeps.
(() => {
  'use strict';
  if (window.SpellspeedShowcase || document.documentElement.dataset.spShowcase !== '1') return;
  const D = window.SpellspeedShowcaseDuel, doc = document;
  if (!D) return;
  const O = () => window.DBLiteOwnReplay, V = () => window.DBLiteOwnDuel, C = () => window.DBLiteCast, T = () => window.DBLiteSpace, B = () => window.DBLiteDbLayout;
  const SCENES = D.scenes(), STILL = matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  const MEASURE = /(?:^|&)measure(?:&|$)/.test(location.hash.slice(1));
  const model = window.SpellspeedReplayModel.build(D.recording());
  const faults = [];
  const warn = error => { faults.push(String(error?.stack || error).slice(0, 400)); if (faults.length > 20) faults.shift(); try { console.warn('Spellspeed showcase:', error); } catch {} };

  // ---------- What the page keeps: its own keys, put back unless the player keeps a choice ----------
  const kept = { local: {}, session: {} };
  for (const [name, store] of [['local', localStorage], ['session', sessionStorage]]) {
    try { for (let i = 0; i < store.length; i++) { const k = store.key(i); if (D.OWN_KEY.test(k)) kept[name][k] = store.getItem(k); } } catch {}
  }
  function putBack() {
    for (const [name, store] of [['local', localStorage], ['session', sessionStorage]]) {
      try {
        for (const k of Object.keys({ ...store }).filter(k => D.OWN_KEY.test(k) && !(k in kept[name]))) store.removeItem(k);
        for (const [k, v] of Object.entries(kept[name])) if (store.getItem(k) !== v) store.setItem(k, v);
      } catch {}
    }
  }
  // What another tab saves meanwhile is what the page had: kept, not put back over (audit-b #1). sessionStorage is this tab's own.
  addEventListener('storage', event => {
    if (event.storageArea !== localStorage || !event.key || !D.OWN_KEY.test(event.key)) return;
    if (event.newValue == null) delete kept.local[event.key]; else kept.local[event.key] = event.newValue;
  });
  let ended = false;
  addEventListener('pagehide', () => { if (!ended) putBack(); });

  // ---------- Measures (only with #spellspeed-showcase&measure) ----------
  const stats = {}; let sceneNow = 'curtain';
  const statOf = id => (stats[id] ||= { frames: [], long: [] });
  let measureFrame = null, measureLast = null, measureObserver;
  if (MEASURE) {
    try { measureObserver = new PerformanceObserver(list => { if (!measuring()) return; for (const e of list.getEntries()) statOf(sceneNow).long.push(Math.round(e.duration)); }); measureObserver.observe({ type: 'longtask', buffered: false }); } catch {}
  }
  const measuring = () => MEASURE && !choosing && !paused && !doc.hidden;
  function syncMeasure() {
    if (measuring()) {
      if (measureFrame === null) measureFrame = requestAnimationFrame(now => {
        measureFrame = null;
        if (!measuring()) { measureLast = null; return; }
        if (measureLast !== null) statOf(sceneNow).frames.push(+(now - measureLast).toFixed(1));
        measureLast = now; syncMeasure();
      });
    } else {
      if (measureFrame !== null) cancelAnimationFrame(measureFrame);
      measureFrame = measureLast = null;
    }
  }

  // ---------- The layer ----------
  const el = (tag, cls = '', text = '') => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  const css = el('style'); css.id = 'sp-showcase-style';
  css.textContent = `
  .sp-show{position:fixed;inset:0;z-index:2147483640;pointer-events:none;font:14px/1.35 Bahnschrift,"Segoe UI",system-ui,sans-serif;color:#e8ecf6;--e-io:cubic-bezier(.4,0,.2,1)}
  .sp-show *{box-sizing:border-box}.sp-show [hidden]{display:none!important}
  .dblite-own.od-rp.od-show{padding-bottom:var(--pad)!important}
  .sp-shield{position:fixed;inset:0;pointer-events:auto;cursor:default}
  .sp-curtain{position:fixed;inset:0;display:grid;place-items:center;align-content:center;gap:14px;background:#0f1426;pointer-events:auto;transition:opacity .36s var(--e-io)}
  .sp-curtain b{font-size:44px;letter-spacing:.04em;font-weight:700}.sp-curtain span{color:#aab4cf;font-size:16px}
  .sp-curtain.off{opacity:0;pointer-events:none}
  .sp-cap{position:fixed;left:50%;top:52px;translate:-50% 0;max-width:min(860px,90vw);padding:9px 18px;border-radius:8px;background:#0b1022db;font-size:20px;white-space:nowrap;opacity:0;transition:opacity .16s var(--e-io)}
  .sp-cap.on{opacity:1}
  .sp-prog{position:fixed;left:0;right:0;top:0;height:3px;display:flex;gap:2px;pointer-events:auto}
  .sp-prog i{flex:1;background:#ffffff26;cursor:pointer;position:relative}.sp-prog i::after{content:"";position:absolute;inset:-6px 0}
  .sp-prog i.done{background:#8fa6ff99}.sp-prog i.now{background:#8fa6ff}
  .sp-ctl{position:fixed;right:16px;bottom:24px;display:flex;gap:6px;pointer-events:auto}
  .sp-ctl button,.sp-choice button{font:inherit;color:#e8ecf6;background:#161d36;border:1px solid #3a4778;border-radius:6px;padding:6px 11px;cursor:pointer}
  .sp-ctl button:focus-visible,.sp-choice button:focus-visible,.sp-choice a:focus-visible{outline:2px solid #8fa6ff;outline-offset:1px}
  .sp-ghost{position:fixed;left:0;top:0;width:22px;height:30px;background:#fff;clip-path:polygon(0 0,0 78%,22% 62%,38% 98%,52% 92%,37% 58%,68% 58%);filter:drop-shadow(0 1px 2px #000c);opacity:0;transition:opacity .2s,translate .55s var(--e-io);translate:var(--x,50vw) var(--y,50vh)}
  .sp-ghost.on{opacity:1}.sp-ghost.press{scale:.86}
  .sp-ring{position:fixed;border:2px solid #8fa6ff;border-radius:8px;opacity:0;transition:all .45s var(--e-io)}.sp-ring.on{opacity:1}
  .sp-menu{position:fixed;min-width:170px;padding:4px;border-radius:7px;background:#0b1022f2;border:1px solid #3a4778;box-shadow:0 8px 24px #0008}
  .sp-menu div{padding:6px 10px;border-radius:4px}.sp-menu div.lit{background:#8fa6ff33}
  .sp-book{position:fixed;inset:0;z-index:2147480000;background:#0f1426;pointer-events:none}
  .sp-book .st{position:absolute}
  .sp-book .z{position:absolute;border:1px solid #ffffff22;border-radius:3px;background:#ffffff06}
  .sp-book .ph{position:absolute;display:flex;gap:4px}.sp-book .ph i{font-style:normal;padding:2px 8px;border-radius:4px;background:#ffffff10;color:#aab4cf;font-size:12px}.sp-book .ph i.on{background:#8fa6ff;color:#0b1022}
  .sp-book .lp{position:absolute;padding:4px 8px;border-radius:5px;background:#161d36;font-size:13px}.sp-book .lp b{font-size:17px;margin-left:6px}
  .sp-book .panel{position:absolute;overflow:hidden;border-radius:6px;background:#0b1022;border:1px solid #2e3960;padding:6px;font-size:12px;color:#c9d1e6}
  .sp-book .panel img{width:100%;aspect-ratio:59/86;object-fit:cover;border-radius:3px;display:block;margin-bottom:6px}.sp-book .panel b{display:block;font-size:13px;color:#fff;margin-bottom:4px}
  .sp-book .logbox{position:absolute;overflow:hidden;border-radius:6px;background:#0b1022;border:1px solid #2e3960;padding:6px;font-size:12px;color:#c9d1e6;display:flex;flex-direction:column;justify-content:flex-end;gap:3px}
  .sp-book .tag{position:absolute;padding:2px 10px;border-radius:10px;background:#ffbe3d;color:#1a1404;font-weight:700;font-size:12px;letter-spacing:.04em}
  .sp-book .sig{position:absolute;font-size:22px;opacity:0;transition:opacity .2s}.sp-book .sig.on{opacity:1}
  .sp-choice{position:fixed;left:50%;bottom:22px;translate:-50% 0;width:min(920px,94vw);padding:18px 22px 16px;border-radius:12px;background:#0b1022f2;border:1px solid #3a4778;box-shadow:0 18px 48px #000a;pointer-events:auto}
  .sp-choice h2{margin:0 0 12px;font-size:22px;font-weight:700}
  .sp-choice .row{display:flex;gap:10px;margin-bottom:10px}.sp-choice .tile{flex:1;text-align:left;padding:10px 12px}
  .sp-choice .tile b{display:block;font-size:15px;margin-bottom:2px}.sp-choice .tile span{color:#aab4cf;font-size:12px}
  .sp-choice .tile[aria-pressed=true]{border-color:#8fa6ff;background:#26346a;box-shadow:inset 0 0 0 1px #8fa6ff}.sp-choice .tile:disabled{opacity:.45;cursor:default}
  .sp-choice .foot{display:flex;align-items:center;gap:12px;margin-top:6px}.sp-choice .keep{background:#8fa6ff;color:#0b1022;border-color:#8fa6ff;font-weight:700;padding:8px 18px}
  .sp-choice .levels-note{margin:0 0 10px;color:#aab4cf;font-size:13px}
  .sp-choice a{color:#aab4cf;font-size:13px;cursor:pointer;text-decoration:underline}.sp-choice .later-line{color:#8d97b3;font-size:12px;margin-left:auto}`;
  (doc.head || doc.documentElement).append(css);
  const layer = el('div', 'sp-show'), shield = el('div', 'sp-shield'), curtain = el('div', 'sp-curtain'), cap = el('div', 'sp-cap'), prog = el('div', 'sp-prog'), ctl = el('div', 'sp-ctl');
  const ghost = el('div', 'sp-ghost'), ring = el('div', 'sp-ring'), book = el('div', 'sp-book');
  curtain.append(el('b', '', 'Spellspeed'), el('span', '', SCENES[0].caption));
  layer.setAttribute('role', 'region'); layer.setAttribute('aria-label', 'Spellspeed showcase');
  const button = (label, title, run) => { const b = el('button', '', label); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); b.addEventListener('click', event => { event.stopPropagation(); run(); }); return b; };
  const pauseBtn = button('Pause', 'Pause (Space)', () => pause(!paused));
  // Buttons, progress marks and arrow keys go the same way: stills under reduced motion (audit-b #9).
  const nav = i => (STILL ? stills(i) : go(i));
  ctl.append(button('Back', 'Back (←)', () => nav(Math.max(1, at - 1))), pauseBtn, button('Next', 'Next (→)', () => nav(at + 1)), button('Skip to the choice', 'Skip to the choice (Esc)', () => choose()));
  SCENES.forEach((s, i) => { if (!i) return; const t = el('i'); t.title = s.caption; t.addEventListener('click', () => nav(i)); prog.append(t); });
  layer.append(shield, prog, ring, ghost, cap, ctl, curtain);
  doc.body.append(book, layer);

  // ---------- Time: every wait knows the scene run it belongs to ----------
  let run = 0, paused = false, at = 0;
  const STOP = Symbol('stopped');
  const waits = new Set();
  const frame = () => new Promise(r => requestAnimationFrame(() => r()));
  function wait(ms, mine) {
    return new Promise((resolve, reject) => {
      let left = ms, timer = null, since = 0;
      function update() {
        if (timer !== null) {
          clearTimeout(timer); timer = null;
          left -= performance.now() - since;
        }
        if (mine !== run) { waits.delete(update); reject(STOP); }
        else if (!paused) {
          if (left <= 0) { waits.delete(update); resolve(); }
          else { since = performance.now(); timer = setTimeout(update, left); }
        }
      }
      waits.add(update); update();
    });
  }
  function nextRun() { run++; for (const update of waits) update(); return run; }
  function pause(on) {
    if (paused === on) return;
    paused = on; pauseBtn.textContent = on ? 'Play' : 'Pause'; pauseBtn.title = on ? 'Play (Space)' : 'Pause (Space)';
    for (const update of waits) update();
    syncMeasure();
  }

  // ---------- The sample book stage (Act 1): DuelingBook's places, drawn by us, marked "Sample duel" ----------
  const P = B()?.bookPlaces?.() || {};
  let stageBox = null, bookParts = null;
  function stageRect() {
    const n = doc.getElementById('content'), r = n?.getBoundingClientRect(), w = n?.offsetWidth;
    if (r && w && r.width) return { x: r.left, y: r.top, k: r.width / w };
    const k = Math.min(innerWidth / 1024, innerHeight / 640); return { x: (innerWidth - 1024 * k) / 2, y: (innerHeight - 640 * k) / 2, k };
  }
  function buildBook() {
    const s = stageRect(), u = v => `${Math.round(v * s.k)}px`; stageBox = s; book.replaceChildren();
    const st = el('div', 'st'); Object.assign(st.style, { left: `${s.x}px`, top: `${s.y}px`, width: u(1024), height: u(640) }); book.append(st);
    const box = (cls, x, y, w, h) => { const n = el('div', cls); Object.assign(n.style, { left: u(x), top: u(y), width: u(w), height: u(h) }); st.append(n); return n; };
    for (const [spot, [x, y]] of Object.entries(P)) { if (/-l[lr]$/.test(spot)) continue; const pile = /-(?:deck|extra|grave|banished)$/.test(spot), w = pile ? 59.4 : 92, h = pile ? 86.6 : 92; box('z', x - w / 2, y - h / 2, w, h); }
    const ph = box('ph', 372, 282, 300, 22); for (const p of ['DP', 'SP', 'M1', 'BP', 'M2', 'EP']) { const i = el('i', '', p); i.dataset.p = p; ph.append(i); }
    const lpMe = box('lp', 12, 604, 170, 28), lpOpp = box('lp', 12, 8, 170, 28); lpMe.append('You', el('b')); lpOpp.append('Rival', el('b'));
    const panel = box('panel', 12, 44, 170, 552), log = box('logbox', 852, 44, 162, 552), tag = box('tag', 470, 6, 96, 18); tag.textContent = 'Sample duel';
    const sigMe = box('sig', 190, 600, 30, 30), sigOpp = box('sig', 190, 8, 30, 30);
    bookParts = { ph, lpMe: lpMe.lastChild, lpOpp: lpOpp.lastChild, panel, log, sigMe, sigOpp };
    readCard(null); paintBook(O()?.position ?? 0);
  }
  function paintBook(pos) {
    if (!bookParts) return;
    const s = model.states[Math.min(pos, model.states.length - 1)];
    for (const i of bookParts.ph.children) i.classList.toggle('on', i.dataset.p === s.phase);
    bookParts.lpMe.textContent = String(s.players[0].lp); bookParts.lpOpp.textContent = String(s.players[1].lp);
    const lines = model.plays.slice(0, pos).map(p => [p.username, [].concat(p.log || [])[0]?.public_log]).filter(([, t]) => t).slice(-9);
    bookParts.log.replaceChildren(...lines.map(([who, t]) => el('div', '', `${who}: ${t}`)));
  }
  function readCard(key) {
    if (!bookParts) return;
    const r = key && D.DEFS[key];
    bookParts.panel.replaceChildren(...(r ? [Object.assign(el('img'), { src: `https://images.duelingbook.com/low-res/${Number(r.id)}.jpg`, alt: '' }), el('b', '', r.name), el('div', '', r.effect)] : [el('div', '', 'Point at a card to read it here.')]));
  }
  function signal(who, text) { const n = who === D.OPP ? bookParts?.sigOpp : bookParts?.sigMe; if (!n) return; n.textContent = text; n.classList.add('on'); setTimeout(() => n.classList.remove('on'), 1800); }
  function setBook(on) { book.hidden = !on; try { B()?.book?.(on); } catch (error) { warn(error); } if (on && !bookParts) buildBook(); }
  addEventListener('resize', () => { if (!book.hidden) buildBook(); });

  // ---------- The pointer ghost, the ring around a place, the card menu pose ----------
  const rectOf = target => { const n = typeof target === 'string' ? doc.querySelector(target) : target; const r = n?.getBoundingClientRect?.(); return r && r.width ? r : null; };
  const cardSel = id => `.dblite-own .od-card[data-card-id="${id}"]`, spotSel = spot => `.dblite-own .od-cell[data-spot="${spot}"]`;
  function ghostTo(target, mine) {
    const r = rectOf(target); if (!r) return Promise.resolve();
    ghost.classList.add('on'); ghost.style.setProperty('--x', `${Math.round(r.left + r.width * 0.55)}px`); ghost.style.setProperty('--y', `${Math.round(r.top + r.height * 0.5)}px`);
    return wait(STILL ? 0 : 600, mine);
  }
  async function press(mine) { ghost.classList.add('press'); await wait(140, mine); ghost.classList.remove('press'); }
  function ringAround(target) {
    const r = typeof target === 'object' && 'left' in target && !(target instanceof Element) ? target : rectOf(target);
    if (!r) { ring.classList.remove('on'); return; }
    Object.assign(ring.style, { left: `${r.left - 6}px`, top: `${r.top - 6}px`, width: `${r.width + 12}px`, height: `${r.height + 12}px` }); ring.classList.add('on');
  }
  const union = (...sels) => { const rs = sels.map(rectOf).filter(Boolean); if (!rs.length) return null; const l = Math.min(...rs.map(r => r.left)), t = Math.min(...rs.map(r => r.top)); return { left: l, top: t, width: Math.max(...rs.map(r => r.right)) - l, height: Math.max(...rs.map(r => r.bottom)) - t }; };
  let menu = null;
  function menuAt(target, rows, lit) {
    menu?.remove(); const r = rectOf(target); if (!r) return;
    menu = el('div', 'sp-menu'); for (const row of rows) menu.append(el('div', row === lit ? 'lit' : '', row));
    layer.append(menu); const h = menu.offsetHeight; Object.assign(menu.style, { left: `${Math.round(r.right + 8)}px`, top: `${Math.round(Math.max(8, r.bottom - h))}px` });
  }
  const unmenu = () => { menu?.remove(); menu = null; };

  // ---------- Levels and the table, tried ----------
  let levelNow = '', tableOn = false;
  function level(name) {
    if (name === levelNow) return; levelNow = name;
    try { C()?.tryMotion?.({ show: name }); } catch (error) { warn(error); }
    const full = name === 'full' && C()?.webgl?.() !== false;
    try { if (full && !tableOn) T()?.tryTable?.(D.FULL_TABLE); else if (!full && tableOn) T()?.tryTable?.(null); tableOn = full; } catch (error) { warn(error); }
  }
  const glide = c => T()?.glide ? T().glide(c.to, STILL ? 0 : c.ms) : Promise.resolve();

  // Show the real Watcher for this scene, including its tab on a compact board.
  let watcherBefore = null;
  function showWatcher(on) {
    const watch = window.DBLiteWatch;
    if (!watch || on === !!watcherBefore) return;
    const board = doc.querySelector('.dblite-own'), log = board?.querySelector('.od-log');
    if (on) watcherBefore = { tab: !!log?.classList.contains('od-w-tab'), drawer: watch.drawerRequested() };
    const key = 'dblite-watch', saved = kept.local[key];
    const previousLevel = ['off', 'sheet'].includes(saved) ? saved : 'marks';
    const level = on ? 'sheet' : previousLevel;
    const compact = board?.dataset.mode === 'compact' && board.dataset.layout !== 'db';
    log?.classList.toggle('od-w-tab', (on && compact) || watcherBefore.tab);
    if (watch.level() !== level) {
      watch.setLevel(level);
      // setLevel also saves the preference. Keep this trial on this page, including for a first visit with no saved key.
      try { if (saved === undefined) localStorage.removeItem(key); else localStorage.setItem(key, saved); } catch {}
    }
    watch.drawer((on && board?.dataset.layout === 'db') || watcherBefore.drawer);
    if (!on) watcherBefore = null;
  }

  // ---------- The scenes ----------
  const step = async (mine, gap) => {
    const pos = O().position, next = pos + 1;
    if (next > model.plays.length) return;
    const play = model.plays[pos];
    O().seekTo(next, true); paintBook(next);
    if (play.play === 'Thinking') signal(play.username, '🤔'); else if (play.play === 'Good') signal(play.username, '👍');
    await wait(gap, mine);
  };
  const HOOKS = {
    async table(s, mine) {
      for (const target of [union('.dblite-own .od-hand'), union(spotSel('me-m1'), spotSel('me-s5')), union(spotSel('me-deck'), spotSel('me-grave')), rectOf(bookParts?.log)]) { ringAround(target); await wait(950, mine); }
      ring.classList.remove('on'); await step(mine, 200);
    },
    async drag(s, mine) {
      await ghostTo(cardSel(D.IDS.celtic), mine); await press(mine); readCard('celtic');
      const go = ghostTo(spotSel('me-m3'), mine); go.catch(() => {}); await wait(300, mine); await step(mine, 0); await go; await wait(1400, mine);
    },
    async menu(s, mine) {
      await ghostTo(cardSel(D.IDS.pot), mine); await press(mine); readCard('pot'); await wait(900, mine);
      await press(mine); menuAt(cardSel(D.IDS.pot), ['Activate', 'Set', 'To Graveyard', 'Banish', 'Reveal'], null); await wait(600, mine);
      menuAt(cardSel(D.IDS.pot), ['Activate', 'Set', 'To Graveyard', 'Banish', 'Reveal'], 'Activate'); await wait(500, mine); unmenu();
      for (let i = 0; i < s.steps; i++) await step(mine, 520);
    },
    async piles(s, mine) {
      // The Deck list is not opened: the replay path shows a Deck only with both hands shown, and the Rival's hand stays hidden here.
      // The card taken from the Deck shows itself as it comes to the hand; the Graveyard list opens and closes.
      await ghostTo(spotSel('me-deck'), mine); await press(mine); await step(mine, 1600);
      await ghostTo(spotSel('me-grave'), mine); await press(mine); try { V()?.openViewer?.('me-grave'); } catch {} await wait(1500, mine); try { V()?.closeViewer?.(); } catch {}
    },
    async bridge(s, mine) { ghost.classList.remove('on'); setBook(false); await wait(700, mine); for (let i = 0; i < s.steps; i++) await step(mine, 230); },
    async rarity(s, mine) {
      for (const r of s.rarities) { try { T()?.tryTable?.({ ...T().get(), rarity: r }); } catch (error) { warn(error); } await wait(1300, mine); }
      try { T()?.tryTable?.({ ...T().get(), rarity: 'common' }); } catch {}
    }
  };
  async function scene(i, mine) {
    const s = SCENES[i]; at = i; sceneNow = s.id;
    [...prog.children].forEach((t, j) => { t.classList.toggle('done', j + 1 < i); t.classList.toggle('now', j + 1 === i); });
    if (s.book !== undefined && s.id !== 'bridge') setBook(s.book);
    level(s.level);
    showWatcher(s.id === 'watcher');
    cap.classList.remove('on'); await frame(); await wait(0, mine); cap.textContent = s.caption; cap.classList.add('on');
    const t0 = performance.now(), camera = (async () => { for (const c of s.camera || []) { if (mine !== run) return; await glide(c); if (c.hold) await wait(c.hold, mine).catch(() => {}); } })();
    if (HOOKS[s.id]) await HOOKS[s.id](s, mine);
    else { const gap = Math.max(380, Math.min(1400, (s.ms - 400) / Math.max(1, s.steps))); for (let n = 0; n < s.steps; n++) await step(mine, gap); }
    await camera;
    await wait(Math.max(0, s.ms - (performance.now() - t0)), mine);
  }
  // A scene from its first position, then the rest in order.
  async function go(i) {
    if (choosing) return;
    i = Math.max(1, Math.min(SCENES.length - 1, i)); const mine = nextRun(); pause(false); unmenu(); ring.classList.remove('on');
    const s = SCENES[i]; setBook(s.id === 'bridge' || !!s.book); level(s.level); O().seekTo(s.from, false); paintBook(s.from);
    try { for (let n = i; n < SCENES.length; n++) await scene(n, mine); choose(); } catch (error) { if (error !== STOP) { warn(error); choose(); } }
  }
  // Reduced motion: each scene's last position, its caption, Next / Back, no timer, no glide (A5).
  async function stills(i) {
    if (choosing) return run;
    const mine = nextRun(); i = Math.max(1, Math.min(SCENES.length - 1, i)); at = i; const s = SCENES[i];
    setBook(!!s.book && s.id !== 'bridge'); level(s.level === 'full' ? 'full' : s.level); O().seekTo(s.to, false); paintBook(s.to);
    showWatcher(s.id === 'watcher');
    if (s.camera?.length && T()?.glide) await T().glide({ tilt: 24, yaw: -18, zoom: 1 }, 0);
    cap.textContent = s.caption; cap.classList.add('on'); [...prog.children].forEach((t, j) => { t.classList.toggle('done', j + 1 < i); t.classList.toggle('now', j + 1 === i); });
    return mine;
  }

  // ---------- The choice (A7) ----------
  let choosing = false, pick = { ...D.FIRST_CHOICE }, choiceBox = null;
  function choose() {
    if (choosing) return; choosing = true; nextRun(); syncMeasure(); measureObserver?.disconnect();
    showWatcher(false);
    unmenu(); ring.classList.remove('on'); ghost.classList.remove('on'); cap.classList.remove('on'); ctl.hidden = true; curtain.classList.add('off');
    try { lastPosition(); } catch (error) { warn(error); }
    const box = choiceBox = el('div', 'sp-choice'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Which one do you keep?');
    const tile = (group, value, title, words) => { const b = button('', title, () => { pick[group] = value; const allowed = group === 'layout' ? D.levelsFor(value, C()?.webgl?.() !== false) : null; if (allowed?.length && !allowed.includes(pick.level)) pick.level = 'calm'; preview(); }); b.className = 'tile'; b.dataset.group = group; b.dataset.value = value; b.append(el('b', '', title), el('span', '', words)); return b; };
    const rows = [el('div', 'row'), el('div', 'row')];
    rows[0].append(tile('layout', 'book', 'DuelingBook layout', 'Our cards on the screen you know.'), tile('layout', 'spellspeed', 'Spellspeed view', 'Our own table, with every level.'));
    rows[1].append(tile('level', 'calm', 'Calm', 'Quiet moves, nothing rises.'), tile('level', 'vivid', 'Vivid', 'Monsters rise from their cards.'), tile('level', 'full', 'Full show', 'The 3D table and standing figures.'));
    rows[1].dataset.levels = '';
    // The DuelingBook look goes with DuelingBook's animations: no show level is offered there (M'boss, 2026-11-28).
    const note = el('div', 'levels-note', 'Show levels are part of the Spellspeed look.');
    const keep = button('Keep this', 'Keep this and reload DuelingBook', () => finish(D.choicePlan({ ...pick, webgl: C()?.webgl?.() !== false })));
    keep.className = 'keep';
    const later = button('Decide later', 'Change nothing for now', () => finish(D.laterPlan())), classic = el('a', '', 'DuelingBook as it was'); classic.tabIndex = 0;
    classic.addEventListener('click', () => finish(D.choicePlan({ classic: true }))); classic.addEventListener('keydown', e => { if (e.key === 'Enter') finish(D.choicePlan({ classic: true })); });
    const foot = el('div', 'foot'); foot.append(keep, later, classic, el('span', 'later-line', 'Change it later: toolbar menu → Spellspeed duel view and Customize.'));
    box.append(el('h2', '', 'Which one do you keep?'), rows[0], rows[1], note, foot); layer.append(box); preview(); keep.focus({ preventScroll: true });
  }
  // The board behind the choice: the duel's last position (once the duel is started).
  function lastPosition() { const last = SCENES[SCENES.length - 1]; if (started && O().position < last.to) O().seekTo(last.to, false); }
  function preview() {
    const webgl = C()?.webgl?.() !== false, allowed = D.levelsFor(pick.layout, webgl), levels = allowed.length > 0;
    const row = choiceBox.querySelector('[data-levels]'); row.hidden = !levels; choiceBox.querySelector('.levels-note').hidden = levels;
    for (const b of choiceBox.querySelectorAll('.tile')) { b.setAttribute('aria-pressed', String(pick[b.dataset.group] === b.dataset.value)); if (b.dataset.group === 'level') { b.disabled = !allowed.includes(b.dataset.value); b.title = b.disabled ? (webgl ? 'Full show needs the Spellspeed view' : 'The 3D table needs WebGL') : b.querySelector('b').textContent; } }
    setBook(pick.layout === 'book'); levelNow = ''; level(levels ? pick.level : 'calm');
    if (T()?.glide && levels && pick.level === 'full') T().glide({ tilt: 12, yaw: 0, zoom: 0.92, px: 0, py: 0 }, 0);
  }
  function finish(plan) {
    if (ended) return; ended = true; nextRun();
    showWatcher(false);
    // The trials end first, or the showcase's camera would be what is kept; then the page's own keys as they were.
    try { T()?.tryTable?.(null); } catch {} try { C()?.tryMotion?.(null); } catch {} try { B()?.book?.(false); } catch {}
    putBack();
    if (plan.layout !== undefined && plan.layout !== null) try { B()?.choose?.(plan.layout); } catch (error) { warn(error); }
    // The level's own moves, the player's other motion settings kept; never choose(), which also switches Guess which effect.
    if (plan.level) try { const g = C().get(); C().use({ opp: g.opp, size: g.size, attribute: g.attribute, speed: g.speed, show: plan.level }); } catch (error) { warn(error); }
    if (plan.table) try { T()?.use?.({ ...T().get(), ...plan.table }); } catch (error) { warn(error); }
    // The DuelingBook look's own animations, whatever was chosen for it before.
    if (plan.animations) try { V()?.animations?.set?.(plan.animations, 'db'); } catch (error) { warn(error); }
    window.postMessage(plan.message, location.origin);
    choiceBox?.querySelectorAll('button').forEach(b => { b.disabled = true; });
    // The duel view is read when a page loads: one reload into the chosen setup, once the settings are written.
    const to = location.pathname + location.search; window.SpellspeedShowcase.leaving = to;
    setTimeout(() => location.replace(to), 900);
  }

  // ---------- Keys, a hidden tab ----------
  addEventListener('keydown', event => {
    if (ended || event.ctrlKey || event.altKey || event.metaKey) return;
    const keys = choosing ? {} : { Escape: () => choose(), ' ': () => (STILL ? null : pause(!paused)), ArrowRight: () => nav(at + 1), ArrowLeft: () => nav(Math.max(1, at - 1)) };
    const fn = keys[event.key]; if (!fn) { if (!choosing) { event.stopImmediatePropagation(); } return; }
    event.preventDefault(); event.stopImmediatePropagation(); fn();
  }, true);
  let hiddenAt = -1;
  doc.addEventListener('visibilitychange', () => {
    syncMeasure();
    if (choosing || STILL) return;
    if (doc.hidden) { hiddenAt = at; pause(true); }
    else if (hiddenAt >= 0) { const i = hiddenAt; hiddenAt = -1; go(i); }
  });

  // ---------- The curtain: the duel built, pictures decoded, the 3D table built once, then scene 1 ----------
  let started = false;
  async function begin() {
    const t0 = performance.now();
    for (let i = 0; i < 100 && !(O()?.start && V()); i++) await new Promise(r => setTimeout(r, 50));
    if (!O()?.start) { cap.textContent = 'The showcase could not start.'; cap.classList.add('on'); curtain.classList.add('off'); return; }
    O().start(JSON.stringify(D.recording())); started = true;
    // The choice opened under the curtain (Escape): the start stops here, the choice's own preview stays (audit-b #12).
    const chosen = () => { if (!choosing && !ended) return false; curtain.classList.add('off'); if (!ended) { try { lastPosition(); preview(); } catch (error) { warn(error); } } return true; };
    if (chosen()) return;
    setBook(true); level('calm');
    const pics = Object.values(D.DEFS).map(r => { const img = new Image(); img.src = `https://images.duelingbook.com/low-res/${Number(r.id)}.jpg`; return img.decode ? img.decode().catch(() => null) : null; });
    await Promise.race([Promise.all(pics), new Promise(r => setTimeout(r, 4000))]);
    if (chosen()) return;
    if (!STILL && C()?.webgl?.() !== false && T()?.tryTable) { try { T().tryTable(D.FULL_TABLE); await frame(); await frame(); T().tryTable(null); } catch (error) { warn(error); } }
    if (chosen()) return;
    O().seekTo(SCENES[1].from, false); paintBook(SCENES[1].from);
    const left = (STILL ? 600 : 2500) - (performance.now() - t0); if (left > 0) await new Promise(r => setTimeout(r, left));
    if (chosen()) return;
    statOf('curtain').ms = Math.round(performance.now() - t0);
    curtain.classList.add('off');
    if (STILL) { pauseBtn.hidden = true; stills(1); } else go(1);
  }
  window.SpellspeedShowcase = { stats: () => JSON.parse(JSON.stringify(stats)), faults: () => faults.slice(), scene: () => SCENES[at]?.id, go, choose, choosing: () => choosing, pick: () => ({ ...pick }), finish };
  syncMeasure();
  begin().catch(warn);
})();
