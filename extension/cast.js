/* Spellspeed, GPL-3.0-only. See NOTICE.txt. */
// Monsters that rise from their cards in Spellspeed's own duel view, and the Show level that switches it all. Design:
// docs/spellspeed-night-direction.md, sections 2, 3 and 5. own-duel.js tells which nodes of its board a play touched (DBLiteCast.*,
// all optional); this file reads and sends nothing of the duel, and is never told a card the viewer may not read.
// A figure is one small bitmap (the picture through its mask, with a paper edge); only its transform and opacity move, by the browser:
// no code of ours runs between two plays. Off until chosen (Show level Calm).
(() => {
  'use strict';
  if (window.DBLiteCast) return;
  const L = window.DBLiteLooks, KEY = 'dblite-motion';
  let config = {};
  try { config = JSON.parse(document.currentScript?.dataset.settings || '{}'); } catch {}
  // The extension's own folder, for the packaged masks (the Android app's: its packaged files, src/app/android).
  const BASE = (() => { try { const src = document.currentScript?.src || ''; return /^(?:(?:chrome|moz)-extension:\/\/[^/]+\/|https:\/\/appassets\.androidplatform\.net\/dbetter\/)/.test(src) ? new URL('.', src).href : ''; } catch { return ''; } })();
  const num = (v, min, max, or) => typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : or;
  const word = (v, words, or) => typeof v === 'string' && words.includes(v) ? v : or;
  const flag = (v, or) => typeof v === 'boolean' ? v : or;

  // ---------- The settings: listed words and bounded numbers, whatever was stored or shared ----------
  const LEVELS = {
    calm: { rise: 'off', marks: 'ring', watcher: 'marks', recap: false },
    vivid: { rise: 'summon', marks: 'full', watcher: 'sheet', recap: true },
    full: { rise: 'standing', marks: 'full', watcher: 'sheet', recap: true },
  };
  const SPEED = { brisk: 0.75, normal: 1, slow: 1.25 };
  // How far a figure comes out of its card (user, 2026-11-27): Off, none rises; Medium is the night's own amount.
  const LIFT = { off: 0, low: 0.5, medium: 1, full: 1.5 };
  function clean(raw) {
    const v = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}, show = word(v.show, Object.keys(LEVELS), 'calm'), d = LEVELS[show];
    return { show, rise: word(v.rise, ['off', 'summon', 'standing'], d.rise), opp: flag(v.opp, true), size: Math.round(num(v.size, 80, 140, 100)), marks: word(v.marks, ['off', 'ring', 'full'], d.marks), attribute: flag(v.attribute, true),
      speed: word(v.speed, Object.keys(SPEED), 'normal'), watcher: word(v.watcher, ['off', 'marks', 'sheet'], d.watcher), recap: flag(v.recap, d.recap),
      lift: word(v.lift, Object.keys(LIFT), 'medium'), colour: word(v.colour, ['attribute', 'summon'], 'attribute'),
      // The opponent's figures: upright for this player (user, 2026-11-29, the default), or turned their way round as their card lies.
      oppWay: word(v.oppWay, ['face', 'card'], 'face') };
  }
  // Beside them, for this player alone (never in a preset file): something chosen at all, Standing chosen by hand, the table before
  // Full show, the toolbar menu's motion preset last seen, and Customize opened once.
  let set = clean(null), mine = { chosen: false, hand: false, before: null, motion: '', seen: false }, trial = null;
  function read(text) {
    let v = null; try { v = JSON.parse(text || 'null'); } catch {}
    const b = v?.before; set = clean(v);
    mine = { chosen: v?.chosen === true, hand: v?.hand === true, before: b && typeof b === 'object' ? { on: b.on === true, tilt: num(b.tilt, 0, 60, 24), table: typeof b.table === 'string' ? b.table.slice(0, 16) : 'walnut', moves: word(b.moves, ['full', 'quiet', 'off'], 'full') } : null, motion: word(v?.motion, ['lively', 'calm', 'comfort'], ''), seen: v?.seen === true };
  }
  try { read(localStorage.getItem(KEY)); } catch { read(''); }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ ...set, ...mine })); } catch {} };
  // The toolbar menu says which one it is (loader.js keeps the word).
  const tellMenu = () => window.postMessage({ type: 'DBLITE_SHOW', show: set.show }, location.origin);
  const now = () => trial || set;
  const calmed = () => matchMedia?.('(prefers-reduced-motion: reduce)').matches === true || config.animations === false;
  // DuelingBook's animations chosen for the duel view's look (own-duel.js, DBM): none of this in the duel (the Deck Constructor's preview stays).
  const dbMotion = () => { try { return window.DBLiteOwnDuel?.dbMotion?.() === true; } catch { return false; } };
  const still = () => calmed() || dbMotion();

  // ---------- Where it plays ----------
  let root = null;
  const CSS = `
  .od-figs{position:absolute!important;inset:0;z-index:1;pointer-events:none;overflow:hidden;contain:layout style}
  .od-figs *,.od-fig *,.od-fig,.od-castmark,.od-castmark *{pointer-events:none!important;box-sizing:border-box}
  .od-fig{position:absolute;width:0;height:0}
  .od-fig>*{position:absolute;display:block}
  .od-card>.od-fighole{position:absolute;z-index:1;opacity:0;background:#080c1840;pointer-events:none}
  .od-fighole>canvas{position:absolute;left:0;top:0;width:100%;height:100%}
  .od-fig>.wash{background:radial-gradient(closest-side,var(--tint) 0,color-mix(in srgb,var(--tint) 55%,#0000) 45%,#0000 100%)}
  .od-fig>:is(.body,.shade)>canvas{position:absolute;left:0;top:0;width:100%;height:100%}
  .od-cell>:is(.od-fig,.od-castmark.ticks),.od-cell>.od-fig>.body{transform-style:preserve-3d}
  .od-cell>.od-fig>.body>canvas{backface-visibility:visible}
  /* Its card's numbers stay in front of what stands. */
  .dblite-own[data-space] .od-cell>.od-fstat{transition:transform .2s}
  .dblite-own[data-space] .od-cell:has(>.od-fig.stands)>.od-fstat{transform:translateZ(calc(var(--sp-tipz,0px) + 20px)) rotateZ(var(--un,0deg)) translateY(calc(var(--td,.44)*8px)) scale(.5)!important}
  .od-castmark.press{border-radius:10px;box-shadow:0 0 16px 5px #000b}
  html.dblite-low-power .od-castmark.press{box-shadow:none}
  .sp-rise{position:fixed;z-index:31;pointer-events:none!important;contain:layout style}.sp-rise *{pointer-events:none!important;box-sizing:border-box}
  .sp-rise>.od-fighole{position:absolute;z-index:1;opacity:0;background:#080c1840}.sp-rise>.od-fig{z-index:2}
  .od-fig.clip{overflow:hidden}
  .od-castmark{position:absolute;opacity:0}
  .od-castmark.ring{border:1.5px solid var(--tint);border-radius:50%}
  .od-castmark.ring.thin{border-width:1px}
  .od-castmark.ring.square{border-radius:16%}
  .od-cell>.od-castmark.ring{border-width:2px}
  .od-castmark i{position:absolute;left:50%;top:50%;width:1.5px;height:14px;margin:-7px 0 0 -.75px;border-radius:1px;background:var(--tint)}
  .od-castmark i.dot{width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%}
  .od-castmark.slab{border:1.5px solid var(--tint);border-radius:3px}
  .od-custdot{background-image:radial-gradient(circle at calc(100% - 6px) 6px,#ffbe3d 3px,#0000 3.8px)!important}
  .dblite-appearance .levels{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
  .dblite-appearance .level{display:flex;flex-direction:column;gap:5px;min-width:0;padding:7px;background:none;border:1px solid var(--ll);border-radius:6px;color:inherit;font:inherit;text-align:left;cursor:pointer}
  .dblite-appearance .level:hover{background:#ffffff12}.dblite-appearance .level[aria-pressed=true]{border-color:var(--la);background:var(--lg)}
  .dblite-appearance .level svg{display:block;width:100%;height:auto;fill:none;stroke:var(--li);stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}.dblite-appearance .level b{font-weight:600}.dblite-appearance .level small{font-size:11px;line-height:1.25;color:var(--ld)}
  .dblite-appearance .fine summary{cursor:pointer;padding:6px 0;color:var(--la)}
  .dblite-appearance input[type=checkbox]{accent-color:var(--la)}`;
  let style = null;
  const dress = () => { if (!style && document.head) { style = document.createElement('style'); style.id = 'dblite-cast'; style.textContent = CSS; document.head.append(style); } };
  // A window wide enough for figures and summon effects: the own view's wide mode, and in the Android app its compact mode too (a phone in
  // landscape, 2026-11-29, user: the full experience on the phone).
  const roomy = mode => mode === 'wide' || mode === 'compact' && document.documentElement.classList.contains('dbetter-app');
  // '' where nothing of this may be seen (phone, compact, no board); else 'flat', 'space' (the 3D table) or 'db' (DuelingBook's layout).
  function view(r = root) {
    if (!r?.isConnected || r.hidden || r.dataset.mode && !roomy(r.dataset.mode)) return '';
    return r.dataset.layout === 'db' ? 'db' : r.dataset.space ? 'space' : 'flat';
  }
  // A replay is shown when DBLiteOwnReplay.state() says so; its speed and scrubbing are in DBLiteOwnDuel.state(). Without them it plays at 1.
  const replay = () => {
    let on = null, s = null; try { on = window.DBLiteOwnReplay?.state?.(); s = on ? window.DBLiteOwnDuel?.state?.() : null; } catch {}
    return on ? { speed: num(Number(s?.speed), 0.1, 64, 1), away: s?.scrubbing === true } : null;
  };
  // Everything is this much slower or faster; 0: only the cards' own travel is shown.
  let plays = [];
  function pace(count = true) {
    const t = performance.now(), r = replay();
    plays = plays.filter(at => t - at < 400); if (count) plays.push(t);
    if (document.hidden || r && (r.away || r.speed >= 4) || plays.length >= 5) return 0;
    return SPEED[now().speed] * (r ? 1 / Math.min(2, Math.max(1, r.speed)) : 1) * (plays.length >= 3 ? 0.6 : 1);
  }
  const lowPower = () => window.DBLiteSpace?.lowPower?.() === true;
  // What *Monsters rise* does here: the lighter tier and DuelingBook's layout both return figures to their cards.
  const riseOff = () => now().rise === 'off' || now().lift === 'off' || dbMotion();
  const mode = (v = view()) => { const m = now().rise; return !v || riseOff() ? 'off' : m === 'standing' && (v === 'db' || lowPower()) ? 'summon' : m; };
  const amount = () => LIFT[now().lift] ?? 1;
  const wanted = info => now().opp || info.player !== 'opp';

  // ---------- The pictures: the art window of a card, and the mask that cuts it out ----------
  // Fractions of the card's face. A Pendulum's window is wider and shows the top of its picture.
  const WINDOWS = { std: { x: 32 / 268, y: 71 / 391, w: 205 / 268, h: 205 / 391 }, pend: { x: 17 / 268, y: 70 / 391, w: 234 / 268, h: 173 / 391 } };
  const isPend = info => { const p = info?.record?.pendulum; return p === true || p === 1 || p === '1'; };
  const isToken = info => info?.kind === 'Summon token' || info?.record?.monster_color === 'Token';
  const isMonster = info => !info?.record?.card_type || info.record.card_type === 'Monster';
  // The picture's own number: what the mask was made from. DuelingBook's own card pictures are in low-res/, or in card-pics/ (High)
  // or small/ (Low) by its card image setting; a replay names low-res/ (user report, 2026-11-27: no cut-outs in Solo, in replays yes).
  const PICTURE = /\/(?:low-res|card-pics|small)\/(\d+)\.jpg(?:$|\?)/;
  const picture = info => Number(PICTURE.exec(info?.art || '')?.[1]) || 0;
  // A figure is cut from the picture its mask was fitted to: DuelingBook's low-res one, whichever quality the page shows.
  const artOf = info => String(info?.art || '').replace(/\/(?:card-pics|small)\/(\d+\.jpg)(?:\?.*)?$/, '/low-res/$1');
  // The packaged masks (scripts/cutouts/README.md): cut-index.bin, cut-NNN.bin and the depth maps cut-dNNN.bin, read when first
  // wanted; not there: no masks, or no maps.
  let index = null, noDepth = false;
  const shards = new Map();
  async function bytes(name) { const url = BASE && /^cut-(?:index|d?\d{3})\.bin$/.test(name) ? new URL(name, BASE).href : ''; if (!url) throw Error('no masks'); const r = await fetch(url); if (!r.ok) throw Error('no masks'); return r.arrayBuffer(); }
  async function openIndex() {
    const buf = await bytes('cut-index.bin'), v = new DataView(buf), N = v.getUint32(8, true), D = v.getUint32(12, true), at = 20 + 16 * N;
    if (v.getUint32(0, true) !== 0x4f435353 || v.getUint16(4, true) !== 1 || v.getUint16(6, true) !== 256 || buf.byteLength < at + 6 * D) throw Error('other masks');
    const passcodes = v.getUint32(16, true), tail = at + 6*D + 2*(D%2) + 6*passcodes + 2*(passcodes%2);
    // New packs append the two measured silhouette fractions. Older packs measure on first use.
    const endMeasures = tail + 4 + 8*N;
    const measures = endMeasures <= buf.byteLength && v.getUint32(tail, true) === 0x314d5353 ? tail + 4 : 0;
    const reviewed = measures && buf.byteLength === endMeasures + 4 + Math.ceil(N / 8) &&
      v.getUint32(endMeasures, true) === 0x31565353 ? new Uint8Array(buf, endMeasures + 4) : null;
    return { v, N, measures, reviewed, ids: new Uint32Array(buf, at, D), nums: new Uint16Array(buf, at + 4 * D, D) };
  }
  async function packed(id) {
    if (!BASE) return null;
    const x = await (index ||= openIndex().catch(() => null)); if (!x) return null;
    let low = 0, high = x.ids.length - 1; while (low < high) { const mid = low + high >> 1; if (x.ids[mid] < id) low = mid + 1; else high = mid; }
    const n = x.ids[low] === id ? x.nums[low] : x.N; if (!(n < x.N)) return null;
    const e = 20 + 16 * n, from = x.v.getUint32(e, true), size = x.v.getUint16(e + 4, true), a = i => x.v.getUint8(e + 8 + i) / 255, k = n >> 8;
    const file = name => { if (!shards.has(name)) { shards.set(name, bytes(`cut-${name}.bin`).catch(() => null)); if (shards.size > 16) shards.delete(shards.keys().next().value); } return shards.get(name); };
    const part = String(k).padStart(3, '0'), [shard, deep] = await Promise.all([file(part), noDepth ? null : file('d' + part)]); if (!shard || from + size > shard.byteLength) return null;
    const picture = (buf, at, length) => createImageBitmap(new Blob([new Uint8Array(buf, at, length)], { type: 'image/webp' })), alpha = await picture(shard, from, size);
    if (!deep) noDepth = true;
    let depth = null;
    try { if (deep) { const d = new DataView(deep), i = n & 255, at = d.getUint32(4 + 4 * i, true), end = d.getUint32(8 + 4 * i, true); if (i < d.getUint16(0, true) && end > at && end <= deep.byteLength) depth = await picture(deep, at, end - at); } } catch {}
    const m = x.measures && x.measures + n*8;
    const reviewedOutline = !!(x.reviewed && (x.reviewed[n >> 3] & (1 << (n % 8))));
    return { alpha, depth, reviewedOutline, cover: m ? x.v.getFloat32(m,true) : undefined, edgeCover: m ? x.v.getFloat32(m+4,true) : undefined, box: { x: a(0), y: a(1), w: a(2) - a(0), h: a(3) - a(1) }, foot: { x: a(4), y: a(5) } };
  }
  // The one place masks come from. window.DBLiteCutouts (another source, may be absent) answers for a picture number:
  //   maskFor(id) -> Promise of null or { alpha, box: {x, y, w, h}, foot: {x, y}, cover?, depth? }
  // alpha: a canvas or ImageBitmap of the whole art window (its alpha counts, not its colour); box: what it covers, foot: the middle of
  // its lowest edge, both in fractions of the window; cover: 0-1; depth: a small picture of the window, the lighter the nearer.
  async function maskFor(id) {
    const packs = window.DBLiteCutouts;
    if (!(id > 0)) return null;
    try { return usable(await (typeof packs?.maskFor === 'function' ? packs.maskFor(id) : packed(id))); } catch { return null; }
  }
  function usable(m) {
    if (!m?.alpha?.width || !m.alpha.height) return null;
    const box = m.box, fit = box && [box.x, box.y, box.w, box.h].every(Number.isFinite) && box.w > 0 && box.h > 0;
    let cover = m.cover, edgeCover = m.edgeCover;
    if (!fit || !Number.isFinite(cover)) {
      // Its own pixels, not the art's: they may be read.
      const c = document.createElement('canvas'), n = 64; c.width = c.height = n;
      const g = c.getContext('2d', { willReadFrequently: true }); if (!g) return null;
      g.drawImage(m.alpha, 0, 0, n, n);
      const p = g.getImageData(0, 0, n, n).data; let x0 = n, y0 = n, x1 = -1, y1 = -1, sum = 0, rim = 0;
      for (let i = 0; i < n * n; i++) { const a = p[i * 4 + 3]; sum += a; const x = i % n, y = i / n | 0; if (x < 2 || y < 2 || x >= n-2 || y >= n-2) rim += a; if (a > 100) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
      if (x1 < 0) return null;
      edgeCover = rim / (255 * (n*n - (n-4)*(n-4)));
      cover = sum / 255 / n / n; m = { ...m, box: fit ? box : { x: x0 / n, y: y0 / n, w: (x1 - x0 + 1) / n, h: (y1 - y0 + 1) / n } };
    }
    if (cover > 0.85 || cover < 0.06) return null;
    const foot = m.foot && Number.isFinite(m.foot.x) && Number.isFinite(m.foot.y) ? m.foot : { x: m.box.x + m.box.w / 2, y: m.box.y + m.box.h };
    return { alpha: m.alpha, depth: m.depth?.width && m.depth.height ? m.depth : null, box: m.box, cover, edgeCover, reviewedOutline: m.reviewedOutline === true, foot: { x: num(foot.x, 0, 1, 0.5), y: num(foot.y, 0, 1, 1) } };
  }
  // The art: DuelingBook's own picture, drawn only, never read back (it comes from another host).
  const arts = new Map();
  function art(url) {
    const safe = window.DBLiteRules?.pageImage(url) || '';
    if (!safe) return null;
    let img = arts.get(safe);
    if (!img) { img = new Image(); img.decoding = 'async'; img.src = safe; arts.set(safe, img); if (arts.size > 48) arts.delete(arts.keys().next().value); }
    return img;
  }
  const loaded = img => !!img && img.complete !== false && (img.naturalWidth || img.width) > 0;
  // The picture, decoded (img.decode). Never turned into an ImageBitmap: an ImageBitmap made from DuelingBook's cross-origin card
  // picture crashed the tab (access violation in the renderer, Chromium 1254) some 15 s or more after a duelingbook.com page loaded,
  // once Vivid or Full show baked or raised a figure: 3 of 3 runs with it, 0 of 3 without (2026-11-27).
  // The cost: the first drawImage of a picture decodes it for the canvas (about 20 ms on a cold summon, headless, 3D table).
  async function ready(url) {
    const img = art(url); if (img && !loaded(img)) { try { await img.decode?.(); } catch {} }
    return loaded(img) ? img : null;
  }
  // The part of the picture its window shows.
  function crop(img, pend) {
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    return [0, 0, w, pend ? Math.min(h, w * 173 / 234) : h];
  }
  function sheet(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); const g = c.getContext('2d'); if (g) { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; } return g ? { c, g } : null; }
  function copySheet(from, w, h) {
    if (!from) return null;
    const copy = lowPower() ? sheet(Math.min(from.width, w), Math.min(from.height, h)) : sheet(from.width, from.height);
    copy?.g.drawImage(from, 0, 0, copy.c.width, copy.c.height);
    return copy;
  }
  const PAPER = '#f4efe2';
  // The side wall of a figure on the 3D table, at k (0 just behind its paper face, 1 its back): card stock, darker towards the back.
  const wall = k => { const m = (a, b) => Math.round(a + (b - a) * k); return `rgb(${m(196, 104)},${m(186, 95)},${m(160, 78)})`; };
  // Where a figure is near: up to three outlines, each inside the one before, soft at their edges. Without a depth map: by how far
  // inside the figure a place is. Read from the mask and the map alone.
  function bands(mask) {
    const n = 48, h = Math.max(8, Math.round(n * mask.alpha.height / mask.alpha.width));
    const pixels = draw => { const t = sheet(n, h); if (!t) return null; draw(t.g); return t.g.getImageData(0, 0, n, h).data; };
    const a = pixels(g => g.drawImage(mask.alpha, 0, 0, n, h)), small = sheet(12, Math.round(h / 4));
    small.g.drawImage(mask.alpha, 0, 0, small.c.width, small.c.height);
    const d = mask.depth ? pixels(g => g.drawImage(mask.depth, 0, 0, n, h)) : pixels(g => g.drawImage(small.c, 0, 0, n, h)), at = i => (mask.depth ? d[i * 4] / 255 : (d[i * 4 + 3] / 255) ** 2);
    const inside = []; for (let i = 0; i < n * h; i++) if (a[i * 4 + 3] > 110) inside.push(at(i));
    if (inside.length < 40) return [];
    inside.sort((x, y) => x - y);
    const out = []; let last = -1;
    for (const part of [0.34, 0.6, 0.83]) {
      const q = inside[Math.floor(part * inside.length)], share = inside.filter(v => v > q).length / inside.length;
      // Nothing much in front, or the same as the one behind it.
      if (q - last < 0.08 || share < 0.06) continue;
      last = q;
      const t = sheet(n, h), im = t.g.createImageData(n, h);
      for (let i = 0; i < n * h; i++) { const x = Math.max(0, Math.min(1, (at(i) - q + 0.04) / 0.08)); im.data[i * 4 + 3] = 255 * x * x * (3 - 2 * x); }
      t.g.putImageData(im, 0, 0); out.push(t.c);
    }
    return out;
  }
  // The mask at w x h, blurred by r (a canvas filter; drawn as it is where there is none).
  function softly(from, w, h, r) { const t = sheet(w, h); if (!t) return null; if (r) t.g.filter = `blur(${r.toFixed(2)}px)`; t.g.drawImage(from, 0, 0, w, h); return t.c; }
  const coloured = (from, w, h, colour) => { const t = sheet(w, h); if (!t) return null; t.g.drawImage(from, 0, 0, w, h); t.g.globalCompositeOperation = 'source-in'; t.g.fillStyle = colour; t.g.fillRect(0, 0, w, h); return t.c; };
  // A figure: the art through its mask on a thin paper edge, shaded towards the feet, its nearer parts over the ones behind them;
  // without a mask the whole window as a paper tile. Made in steps (each `yield` a few ms of canvas work): `bake` runs them at once,
  // `baked` lets the page breathe between two (a whole bake took 20-45 ms in headless Chromium, more on a busy page).
  const bake = (...a) => { const run = baking(...a); let r = run.next(); while (!r.done) r = run.next(); return r.value; };
  async function baked(...a) { const run = baking(...a); let r = run.next(); while (!r.done) { await breathe(); r = run.next(); } return r.value; }
  // One task each (a message: no timer clamp), so frames and input come in between and a summon's figure is still ready on its card's way.
  const turns = typeof MessageChannel === 'function' ? new MessageChannel() : null, waiting = [];
  if (turns) turns.port1.onmessage = () => waiting.shift()?.();
  const breathe = () => new Promise(done => { let over = false; const go = () => { if (!over) { over = true; done(); } }; if (turns) { waiting.push(go); turns.port2.postMessage(0); } setTimeout(go, turns ? 4 : 0); });
  function* baking(img, mask, pend, cw = 0, simple = lowPower()) {
    const W = pend ? WINDOWS.pend : WINDOWS.std, src = crop(img, pend), w = Math.round(Math.min(256, src[2], src[2] / src[3] * 256)), h = Math.round(w * (W.h * 391) / (W.w * 268));
    // Pixels of this picture for one on the screen, at rest.
    const fine = num(w / ((cw || parseFloat(root?.style.getPropertyValue('--cw')) || 100) * W.w * 1.12), 1, 4, 2), RIM = 0.95 * fine, LINE = 0.4 * fine, PAD = Math.ceil(RIM + LINE) + 5;
    const at = mask ? mask.box : { x: 0, y: 0, w: 1, h: 1 }, x0 = Math.floor(at.x * w) - PAD, y0 = Math.floor(at.y * h) - PAD, ow = Math.ceil((at.x + at.w) * w) + PAD - x0, oh = Math.ceil((at.y + at.h) * h) + PAD - y0, out = sheet(ow, oh), cut = sheet(w, h), edge = sheet(ow, oh), full = simple ? null : sheet(ow, oh);
    if (!out || !cut || !edge || (!simple && !full)) return null;
    const g = out.g, c = cut.g, foot = mask ? mask.foot : { x: 0.5, y: 1 }, round = (ctx, x, y, a, b, r) => { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, a, b, r); else ctx.rect(x, y, a, b); };
    // Its edge, feathered evenly all round by about a screen pixel: every mask, the player's own drawn ones too (here only, the
    // pack's masks stay as they are). `soft` is the mask from here on.
    const SOFT = 0.45 * fine, soft = mask ? softly(mask.alpha, w, h, simple ? 0 : SOFT) : null;
    if (mask && !soft) return null;
    // The rim, line and outline share `soft`. Each is grown by a different radius, then softened once to smooth its edge.
    const grown = (ctx, colour, r) => {
      if (!mask) { round(ctx, -x0 - r, -y0 - r, w + r * 2, h + r * 2, 5 + r); ctx.fillStyle = colour; ctx.fill(); return; }
      const t = coloured(soft, w, h, colour), d = sheet(ow, oh); if (!t || !d) return;
      for (let i = 0; i < 16; i++) d.g.drawImage(t, Math.cos(i * Math.PI / 8) * r - x0, Math.sin(i * Math.PI / 8) * r - y0); d.g.drawImage(t, -x0, -y0);
      if (!simple) ctx.filter = `blur(${(SOFT * 0.6).toFixed(2)}px)`;
      ctx.drawImage(d.c, 0, 0); if (!simple) ctx.filter = 'none';
    };
    grown(edge.g, PAPER, RIM + LINE); yield;
    if (full) { grown(full.g, '#000', RIM * 0.7 + LINE); yield; }
    g.globalAlpha = 0.85; g.drawImage(edge.c, 0, 0); g.globalAlpha = 1;
    const line = sheet(ow, oh); grown(line.g, '#241d12', LINE); g.globalAlpha = 0.6; g.drawImage(line.c, 0, 0); g.globalAlpha = 1;
    if (mask) { c.drawImage(img, ...src, 0, 0, w, h); c.globalCompositeOperation = 'destination-in'; c.drawImage(soft, 0, 0); } else { round(c, 0, 0, w, h, 5); c.clip(); c.drawImage(img, ...src, 0, 0, w, h); }
    const tone = c.createLinearGradient(0, at.y * h, 0, foot.y * h);
    tone.addColorStop(0, 'rgba(0,0,0,0)'); tone.addColorStop(1, 'rgba(0,0,0,.3)'); c.globalCompositeOperation = 'source-atop'; c.fillStyle = tone; c.fillRect(0, 0, w, h);
    g.drawImage(cut.c, -x0, -y0);
    const figure = { canvas: out.c, ink: { alpha: soft, w, h, fine }, tile: !mask, foot, top: at.y, bottom: at.y + at.h, wide: at.w, long: mask ? Math.max(mask.alpha.width, mask.alpha.height) : 1e4, at: { x: x0 / w, y: y0 / h, w: ow / w, h: oh / h } };
    if (simple) return figure;
    // What is nearer throws a soft shade on what is behind it, down and to the right.
    yield; let near = []; try { near = mask ? bands(mask) : []; } catch { near = []; } yield;
    const shaded = (ctx, band) => { const t = coloured(band, w, h, '#05070d'); ctx.globalCompositeOperation = 'source-atop'; ctx.globalAlpha = 0.13; for (const r of [1, 1.8, 2.6]) ctx.drawImage(t, r * fine * 0.8 - x0, r * fine * 1.3 - y0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; };
    if (near.length) {
      const layer = sheet(ow, oh); if (!layer) return null;
      shaded(g, near[0]);
      for (const [i, band] of near.entries()) {
        const ctx = layer.g;
        ctx.clearRect(0, 0, ow, oh);
        ctx.drawImage(cut.c, -x0, -y0);
        ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(band, -x0, -y0, w, h); ctx.globalCompositeOperation = 'source-over';
        if (near[i + 1]) shaded(ctx, near[i + 1]);
        g.drawImage(layer.c, 0, 0);
      }
    }
    yield;
    // Its shadow: the same outline, small and so soft, darkest at the feet. Its thickness: the outline again, behind it.
    const dim = sheet(Math.max(12, ow / 6), Math.max(12, oh / 6)); if (!dim) return null;
    dim.g.drawImage(full.c, 0, 0, dim.c.width, dim.c.height);
    const heel = dim.g.createRadialGradient?.((foot.x * w - x0) / ow * dim.c.width, (foot.y * h - y0) / oh * dim.c.height, 0, (foot.x * w - x0) / ow * dim.c.width, (foot.y * h - y0) / oh * dim.c.height, dim.c.width * 0.42);
    if (heel) { const t = sheet(dim.c.width, dim.c.height), tone2 = t.g.createLinearGradient(0, 0, 0, dim.c.height); tone2.addColorStop(0, 'rgba(0,0,0,.35)'); tone2.addColorStop(1, '#000'); t.g.drawImage(dim.c, 0, 0); t.g.globalCompositeOperation = 'source-in'; t.g.fillStyle = tone2; t.g.fillRect(0, 0, t.c.width, t.c.height); t.g.globalCompositeOperation = 'source-over'; heel.addColorStop(0, 'rgba(0,0,0,.85)'); heel.addColorStop(1, 'rgba(0,0,0,0)'); dim.g.clearRect(0, 0, dim.c.width, dim.c.height); dim.g.drawImage(t.c, 0, 0); dim.g.save(); dim.g.translate(0, (foot.y * h - y0) / oh * dim.c.height * 0.84); dim.g.scale(1, 0.16); dim.g.fillStyle = heel; dim.g.fillRect(0, -dim.c.height, dim.c.width, dim.c.height * 8); dim.g.restore(); }
    return { ...figure, outline: full.c, shadow: dim.c };
  }
  // The place it left in its picture: its outline cut out, dark, the paper's edge lit on the far side of the light (upper left).
  // The hole of a shape for a card turned this far, drawn once.
  function inkFor(f, turn) { const had = (f.inks ||= new Map()); if (!had.has(turn)) { had.set(turn, inkOf(f, turn)); if (had.size > 4) had.delete(had.keys().next().value); } return had.get(turn); }
  function inkOf(f, turn) {
    const { alpha, w, h, fine } = f.ink, out = sheet(w, h), dark = sheet(w, h); if (!out || !dark) return null;
    const fill = (g, colour, r, dx = 0, dy = 0) => { if (!alpha) { g.fillStyle = colour; g.fillRect(dx, dy, w, h); return; } const t = coloured(alpha, w, h, colour); g.drawImage(t, dx, dy); if (r) for (let i = 0; i < 8; i++) g.drawImage(t, Math.cos(i * Math.PI / 4) * r + dx, Math.sin(i * Math.PI / 4) * r + dy); };
    const q = -turn * Math.PI / 180, x = -fine * (Math.cos(q) - Math.sin(q)), y = -fine * (Math.sin(q) + Math.cos(q)), grow = 0.7 * fine;
    fill(out.g, '#59627c', grow); fill(dark.g, '#0a0d16', grow, x * 0.8, y * 0.8);
    out.g.globalCompositeOperation = 'source-atop'; out.g.drawImage(dark.c, 0, 0);
    const last = sheet(w, h); last.g.globalAlpha = 0.92; last.g.drawImage(out.c, 0, 0); return last.c;
  }
  // The last 16 prints, with their parts about 8 MB.
  const figures = new Map();
  const printOf = info => `${lowPower()}|${info.art}|${isPend(info) ? 'p' : ''}`;
  const keepFigure = (key, f) => { figures.delete(key); figures.set(key, f); while (figures.size > 16) figures.delete(figures.keys().next().value); return f; };
  // Only a card this viewer reads, face-up.
  const open = info => !!info && info.id != null && !!info.name && info.faceUp !== false && !!info.art;
  // The cut-out of a print, baked once; its paper tile when first needed; null when the art cannot be had.
  async function figureOf(info) {
    if (!open(info)) return null;
    const simple = lowPower(), key = printOf(info), had = figures.get(key);
    if (had) return keepFigure(key, had);
    return keepFigure(key, (async () => {
      try {
        // A Spell or Trap uses the packed mask too (its declaration, `declare`), unless the mask is nearly the whole picture (a scene).
        const [img, mask] = await Promise.all([ready(artOf(info)), isToken(info) ? null : cutMask(info)]);
        if (img) { const cut = mask ? await baked(img, mask, isPend(info), 0, simple) : null; if (cut) { await breathe(); inkFor(cut, 0); } return { img, cut, simple, tile: null }; }
      } catch {}
      figures.delete(key); return null;
    })());
  }
  async function cutMask(info) { const mask = await maskFor(picture(info)); return mask && (isMonster(info) || !wholeArt(mask)) ? mask : null; }
  const within = (promise, ms) => Promise.race([promise, new Promise(done => setTimeout(done, ms, null))]);
  const tileOf = (f, info) => (f.tile ||= bake(f.img, null, isPend(info), 0, f.simple));
  // The same tile, made in steps so that the page breathes between them (a declaration waits for it only a moment).
  const tileSoon = (f, info) => (f.tileBake ||= baked(f.img, null, isPend(info), 0, f.simple).then(t => (f.tile ||= t), () => null));
  const soon = fn => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 60));
  // Baked once seen, in idle time, if it is still seen then: `still` (own-duel.js) says whether the viewer still reads that copy with
  // that picture; without it, only a card still standing where it was told.
  function warm(info, still) {
    if (riseOff() || !open(info) || !(isMonster(info) || declares(info)) || !wanted(info) || figures.has(printOf(info))) return;
    const seen = typeof still === 'function' ? still : () => known.get(info.key) === info.zone;
    // A Spell or Trap too (its declaration lifts its cut-out a little, `declare`). The paper tile when that is what it will show (a card
    // without a mask): baked in idle time, never when it is played (a bake took 100-300 ms there: seen live).
    soon(() => { let ok = false; try { ok = seen() === true; } catch {} if (!ok || riseOff()) return; figureOf(info).then(f => { if (f && !f.cut) soon(() => { try { if (seen() === true) { if (isMonster(info)) tileOf(f, info); else tileSoon(f, info); } } catch {} }); }); });
  }

  // ---------- Where a card stands ----------
  let layer = null;
  function layerOf() {
    dress();
    if (!layer?.isConnected || layer.parentElement !== root) { layer?.remove(); layer = document.createElement('div'); layer.className = 'od-figs'; layer.setAttribute('aria-hidden', 'true'); root.append(layer); }
    return layer;
  }
  // Once nothing stands or is drawn in it, the layer goes (made again when wanted): nothing of it is left over DuelingBook's controls.
  function tidy() { if (layer && !layer.childElementCount) { layer.remove(); layer = null; } }
  const CSS_ESC = v => window.CSS?.escape ? window.CSS.escape(v) : String(v).replace(/["\\]/g, '');
  const cellOf = node => node?.closest?.('.od-cell') || null;
  const cellAt = spot => root?.querySelector(`.od-board [data-spot="${CSS_ESC(spot)}"]`) || null;
  const cardOf = (cell, id) => [...(cell?.children || [])].find(n => n.classList.contains('od-card') && !n.classList.contains('under') && (id == null || n.dataset.cardId === String(id))) || null;
  // The card's art window, in the units of what the figure is drawn into (the layer, or the cell on the 3D table).
  function seat(node, info, v = view()) {
    const cell = cellOf(node);
    if (!cell) return null;
    let cw = node.offsetWidth, ch = node.offsetHeight, x, y, k = 1, up = 1, cellBox;
    if (!cw || !ch) return null;
    const own = name => parseFloat(node.style.getPropertyValue(name)) || 0;
    if (v === 'space') {
      x = node.offsetLeft + own('--nx'); y = node.offsetTop + own('--ny'); cellBox = { x: 0, y: 0, w: cell.offsetWidth, h: cell.offsetHeight };
    } else {
      const host = layerOf().getBoundingClientRect(), r = cell.getBoundingClientRect(); k = cell.offsetWidth ? r.width / cell.offsetWidth : 1; up = cell.offsetHeight ? r.height / cell.offsetHeight : 1;
      cellBox = { x: r.left - host.left, y: r.top - host.top, w: r.width, h: r.height };
      x = cellBox.x + node.offsetLeft * k; y = cellBox.y + node.offsetTop * up; cw *= k; ch *= up;
    }
    const W = isPend(info) ? WINDOWS.pend : WINDOWS.std, def = node.classList.contains('def'), theirs = node.classList.contains('theirs'), turn = (theirs ? 180 : 0) + (def ? -90 : 0), s = def ? parseFloat(root?.style.getPropertyValue('--defs')) || 1 : 1, b = (node.clientLeft || 0) * k;
    // The window's middle turns with the card; the figure itself is upright for its own player: the opponent's is turned their way round
    // as their card is (user, 2026-11-29), in either position, where it lies in the card's plane (see theirWay()).
    const iw = cw - 2 * b, ih = ch - 2 * b, ox = (W.x + W.w / 2 - 0.5) * iw * s, oy = (W.y + W.h / 2 - 0.5) * ih * s, q = turn * Math.PI / 180, mx = x + cw / 2, my = y + ch / 2;
    const w = W.w * iw * s, h = W.h * ih * s, cx = mx + ox * Math.cos(q) - oy * Math.sin(q), cy = my + ox * Math.sin(q) + oy * Math.cos(q);
    // On the 3D table it turns a little towards the middle of the board.
    const board = cell.parentElement, side = v === 'space' && board?.offsetWidth ? num((cell.offsetLeft + cell.offsetWidth / 2) / board.offsetWidth * 2 - 1, -1, 1, 0) * -9 : 0;
    // On the 3D table the card lies this high over the mat (space.js: the steeper the table, the higher): what stands is above it.
    const z = v === 'space' ? num(parseFloat(board?.style.getPropertyValue('--sp-lift')), 0, 20, 2) : 0;
    return { v, cell, node, side, boss: boss(info), cw, ch, mx, my, x: cx - w / 2, y: cy - h / 2, w, h, turn: turn + (v === 'space' ? own('--nr') : 0), def, theirs, cellBox, z };
  }
  // The opponent's figure turned their way round, as their card lies, when Customize says so (Opponent's figures: Turn like the card):
  // flat on the board and in DuelingBook's layout, and on the 3D table where it stays in the card's plane (a paper tile). A figure
  // standing on the 3D table still faces the player. Face you (the default, user 2026-11-29): upright for this player everywhere.
  const theirWay = s => !!s?.theirs && now().oppWay === 'card' && (s.v !== 'space' || !!s.plane);
  // Where its top is in the window as it is seen (turned: its lowest point is uppermost).
  const topOf = (s, f) => (theirWay(s) ? 1 - (f.bottom ?? 1) : f.top);
  // How far above its cell a figure may go: 12 % of the card, nothing where a control or a card's numbers stand above.
  function roomAbove(s) {
    const me = s.cell.getBoundingClientRect(), mid = me.left + me.width / 2;
    let above = null, low = -Infinity;
    for (const c of s.cell.parentElement?.children || []) { if (c === s.cell) continue; const r = c.getBoundingClientRect(); if (r.width && r.left <= mid && r.right >= mid && r.bottom <= me.top + 4 && r.bottom > low) { above = c; low = r.bottom; } }
    return above && (above.querySelector('.od-fstat') || !above.dataset.spot && above.childElementCount) ? 0 : 0.12;
  }
  // The large ones: from the Extra Deck, Level or Rank 7 and more, Link 3 and more.
  function boss(info) { const r = info?.record || {}, l = Number(r.level) || 0; return /^(?:Fusion|Synchro|Xyz|Link)$/.test(r.monster_color) || l >= 7 || r.monster_color === 'Link' && l >= 3; }
  // What of it the pointer is over, so that a large figure may pass its zone for a moment or not.
  let pointer = { x: -1, y: -1 };
  function freeAbove(s) { const r = s.cell.getBoundingClientRect(); return !(pointer.x > r.left - 8 && pointer.x < r.right + 8 && pointer.y < r.top + 4 && pointer.y > r.top - s.ch * 0.6); }
  // The poses of the choreography: lifted by (in card heights) and scaled by; at the top, held, and standing at rest.
  function poses(s, f) {
    const tile = f.tile ? 0.6 : 1, size = now().size / 100, A = amount(), p = s.v === 'space' ? (s.def ? [[0, 1.04], [0, 1], [0, 1]] : [[0, 1.25], [0, 1.18], [0, 1.18]]) : s.def ? [[0.115, 1.02], [0.1, 1], [0.1, 1]] : [[0.24, 1.26], [0.22, 1.22], [0.16, 1.12]];
    const widest = s.cellBox.w / Math.max(1, s.w * f.wide), limit = s.v === 'space' ? 0 : s.cellBox.y - roomAbove(s) * s.ch;
    // Larger for a large one, as far as its mask goes; while it is held up (600 ms) over what stands above it, at rest never.
    const more = s.boss && s.v !== 'db' && !f.tile ? Math.max(1, Math.min(1.35, most(s, f) / (p[0][1] * size))) : 1, pass = more > 1 && s.v === 'flat' && freeAbove(s) ? s.ch * 0.45 : 0;
    return p.map(([l, k], i) => {
      l *= tile * (more > 1 && i < 2 ? 1.2 : 1); k *= more; k = (1 + (k - 1) * tile) * (s.v === 'db' ? 1 : size);
      if (s.v === 'db') { l = Math.min(0.06, l); k = Math.min(1.1, k); }
      // Rise Low, Medium or Full: as far up, and as much larger, as that share of the night's own poses (DuelingBook's layout too).
      l *= A; k = 1 + (k - 1) * A;
      k = Math.min(k, Math.max(0.8, widest));
      if (s.v === 'space') return [s.plane && lowPower() ? A * (i === 0 ? 0.12 : 0.1) : l, k];
      const top = topOf(s, f), start = s.y + top * s.h, gone = l * s.ch - (top - 0.5) * s.h * (k - 1), fit = gone > 0 ? Math.max(0, Math.min(1, (start - limit + (i < 2 ? pass : 0)) / gone)) : 1;
      return [l * fit, 1 + (k - 1) * fit];
    });
  }
  // Choose the print at the card's layout size. The camera scales card and cut-out together;
  // a rotated zone's viewport bounding box includes its height and is not the card's magnification.
  function most(s, f) { return f.long * 1.5 / Math.max(1, s.w, s.h); }

  // ---------- One figure on the board ----------
  const standing = new Map();
  let rises = 0;
  const px = v => `${Math.round(v * 100) / 100}px`;
  const table = () => { const t = window.DBLiteSpace?.get?.() || {}; return { yaw: num(t.yaw, -180, 180, 0), tilt: num(t.tilt, 0, 60, 24) }; };
  // On the 3D table the browser draws each layer at its own size and stretches it: the figure is laid out twice as large.
  const FINE = 2;
  // How it stands there: upright enough for its top to clear the card (Full show: by 55 % of the card's height), not quite turned to
  // the player when the board is turned, and as deep as `up` of it.
  function stance(s) {
    // Rise Low stands up half as far; Full halfway further towards upright (55 degrees past the table's tilt, never past 85).
    const t = table(), tall = Math.max(20, s.tall || s.h), blend = num((t.tilt - 10) / 10, 0, 1, 0);
    const far = s.low ? 0 : 6 + 8 * blend, want = strong() && !s.low ? blend * Math.asin(Math.min(0.94, 0.55 * s.ch / tall)) * 180 / Math.PI : 0;
    const A = amount(), base = Math.max(t.tilt + far, Math.min(t.tilt + 40, want));
    const lean = A <= 1 ? base * A : base + Math.max(0, Math.min(85, t.tilt + 55) - base) * (A - 1);
    return { yaw: t.yaw, lean, tall: Math.min(1.3, 1 / Math.cos((lean - t.tilt) * Math.PI / 180)), side: s.low ? 0 : s.side - 24 * Math.sin(t.yaw * Math.PI / 180) };
  }
  function poseOf(s, lift, scale, up = 1, more = 0) {
    // Turned in the transform itself, about the window's middle: the lift stays up the screen, and sway and a hit (the rotate and
    // translate properties) add to it.
    const turn = theirWay(s) ? ' rotate(180deg)' : '';
    if (s.v !== 'space') return `translateY(${px(-lift * s.ch)}) scale(${scale.toFixed(4)})${turn}`;
    // A paper tile (no mask) lies in its card's plane on the 3D table: it lifts off the card and never stands up.
    if (s.plane) { const k = (scale / (lowPower() ? 1 : FINE)).toFixed(4); return `translateZ(${px((s.z ?? 2) + 1 + lift * s.ch)}) scale3d(${k},${k},1)${turn}`; }
    const t = stance(s), k = scale / FINE;
    return `translateZ(${px((s.z ?? 2) + (up ? 5 + lift * s.ch : 1))}) rotateZ(${(-t.yaw * up).toFixed(2)}deg) rotateX(${(-t.lean * up * (1 + more)).toFixed(2)}deg) rotateY(${(t.side * up).toFixed(2)}deg) scale3d(${k.toFixed(4)},${(k * (1 + (t.tall - 1) * up)).toFixed(4)},${up ? 1 : 0.02})`;
  }
  const box = (n, x, y, w, h) => { n.style.left = px(x); n.style.top = px(y); n.style.width = px(w); n.style.height = px(h); };
  function make(s, f, info, tint) {
    dress();
    const simple = lowPower();
    if (simple && s.v === 'space') s.plane = true;
    const el = document.createElement('div'), part = cls => { const n = document.createElement('div'); n.className = cls; n.style.opacity = '0'; el.append(n); return n; };
    el.className = 'od-fig'; el.setAttribute('aria-hidden', 'true'); el.style.setProperty('--tint', tint);
    const fig = { key: info.key, info, f, el, simple, anims: new Set(), state: 'new', zone: info.zone, def: s.def, clip: null, hole: document.createElement('div'), wash: part('wash'), shade: part('shade'), body: part('body'), keep: false, until: Infinity };
    fig.hole.className = 'od-fighole'; fig.hole.setAttribute('aria-hidden', 'true');
    place(fig, s);
    const zoom = (s.v === 'space' ? Math.max(1, window.DBLiteSpace?.camera?.()?.s || 1) : 1);
    const scale = zoom * Math.max(1, ...fig.p.map(([, k]) => k)) * (s.v === 'space' && !s.plane ? 1.3 : 1);
    const put = (n, from, z = 0) => {
      const copy = copySheet(from, f.at.w * s.w * scale, f.at.h * s.h * scale);
      if (!copy) return;
      if (z) copy.c.style.transform = `translateZ(${px(z)})`;
      n.append(copy.c); return copy;
    };
    const ink = copySheet(inkFor(f, s.turn), s.w * zoom, s.h * zoom); if (ink) fig.hole.append(ink.c);
    if (!simple) put(fig.shade, f.shadow);
    if (s.v === 'space' && !simple && !s.thin) {
      // One paper figure with a thickness: its outline again behind it, a pixel apart and darker further back, so its side reads as
      // one solid wall. No copies of the art stand off it (they read as the same picture stacked up, user 2026-11-30); its nearer
      // parts are shaded on the figure itself. Thinner when many stand.
      const few = standing.size > 6, thick = few ? 2 : Math.round(num(s.ch * 0.035, 3, 6, 4));
      for (let i = thick; i >= 1; i--) { const back = put(fig.body, f.outline, -i); if (back) { back.c.className = 'back'; back.g.globalCompositeOperation = 'source-in'; back.g.fillStyle = wall(i / thick); back.g.fillRect(0, 0, back.c.width, back.c.height); } }
    }
    put(fig.body, f.canvas);
    clear(fig); guardSoon();
    return fig;
  }
  // What fades for the figure itself: on the 3D table each of its layers (a see-through parent would flatten them).
  const faces = fig => (fig.s.v === 'space' ? [...fig.body.children] : [fig.body]);
  // Its paper thickness is seen only behind a figure that is not see-through: there or not, never in between.
  const veil = (n, frames) => (n.className !== 'back' ? frames : frames.map(([at, p], i) => [at, { opacity: p.opacity < 1 ? 0 : 1 }, p.opacity < 1 ? 'step-end' : frames[i + 1]?.[1].opacity < 1 ? 'step-start' : 'linear']));
  const parts = fig => [fig.hole, fig.wash, fig.shade, ...faces(fig)];
  function seated(fig, s) {
    if (s.v === 'space' && fig.s?.plane) s.plane = true;
    fig.s = s; s.low = s.def || fig.f.tile; s.tall = (fig.f.foot.y - fig.f.top) * s.h * 1.18;
  }
  // Puts the parts where the card is now; nothing moves by this.
  function place(fig, s) {
    const { el, f } = fig, up = s.v === 'space';
    seated(fig, s); fig.p = poses(s, f);
    let parent = up ? s.cell : layerOf();
    if (s.v === 'db') {
      // DuelingBook's own controls are around its zones: clipped to its own.
      const c = fig.clip ||= Object.assign(document.createElement('div'), { className: 'od-fig clip' }); box(c, s.cellBox.x, s.cellBox.y, s.cellBox.w, s.cellBox.h);
      if (c.parentElement !== parent) parent.append(c); parent = c;
    } else if (fig.clip) { fig.clip.remove(); fig.clip = null; }
    if (el.parentElement !== parent) parent.append(el);
    // Lower rows over upper rows.
    (fig.clip || el).style.zIndex = up ? '' : String(1 + Math.max(0, Math.round(s.cellBox.y)));
    el.style.left = px(s.x - (fig.clip ? s.cellBox.x : 0)); el.style.top = px(s.y - (fig.clip ? s.cellBox.y : 0));
    // In the window's own units: 0,0 is its upper left corner.
    // The hole belongs to the card, and goes where the card goes.
    if (fig.hole.parentElement !== s.node) { const W = isPend(fig.info) ? WINDOWS.pend : WINDOWS.std; s.node.append(fig.hole); for (const [k, v] of [['left', W.x], ['top', W.y], ['width', W.w], ['height', W.h]]) fig.hole.style[k] = `${(v * 100).toFixed(3)}%`; }
    // Hinged at its foot on the 3D table; else it grows from the window's middle (and turns about it: the opponent's, theirWay()).
    const flip = theirWay(s), hinge = up && !flip, hx = hinge ? f.foot.x : 0.5, hy = hinge ? f.foot.y : 0.5, ox = (hx - f.at.x) * s.w, oy = (hy - f.at.y) * s.h;
    for (const [n, k] of [[fig.body, up && !fig.simple ? FINE : 1], [fig.shade, 1]]) { box(n, hx * s.w - ox * k, hy * s.h - oy * k, f.at.w * s.w * k, f.at.h * s.h * k); n.style.transformOrigin = `${px(ox * k)} ${px(oy * k)}`; }
    // The light under its feet, where its feet are as it is seen.
    const fx = (flip ? 1 - f.foot.x : f.foot.x) * s.w, fy = (flip ? 1 - f.foot.y : f.foot.y) * s.h;
    box(fig.wash, fx - s.cw * 0.6, fy - s.ch * 0.13, s.cw * 1.2, s.ch * 0.26);
    fig.wash.style.transform = up ? 'translateZ(3px)' : '';
    if (fig.state === 'rest') { clear(fig); rest(fig); }
  }
  // What holds its last frame is kept, to be let go of with the figure or at rest.
  function track(fig, anim) { if (!anim) return anim; fig.anims.add(anim); const off = () => { if (!/both|forwards/.test(anim.effect?.getTiming?.().fill || 'both')) fig.anims.delete(anim); }; anim.finished?.then?.(off, off); return anim; }
  const after = (anim, run) => { if (anim?.finished?.then) anim.finished.then(run, () => {}); else run(); };
  // Frames by the clock: [[ms, properties, easing]]. One animation, one timeline, held at both ends.
  function play(node, frames, total, S, delay = 0, fill = 'both') {
    if (typeof node?.animate !== 'function') return null;
    return node.animate(frames.map(([at, props, easing]) => ({ ...props, offset: Math.min(1, at / total), ...(easing ? { easing } : {}) })), { duration: Math.max(1, total * S), delay, fill });
  }
  const OUT = 'cubic-bezier(.2,.8,.2,1)', IN = 'cubic-bezier(.6,0,1,.7)', IO = 'cubic-bezier(.4,0,.2,1)';
  // The shadow: where the figure left the card, away from the light at the upper left.
  function shadeAt(s, out) {
    if (s.v !== 'space' || s.plane) return `translate(${px(s.cw * 0.05 * out)},${px(s.ch * 0.07 * out)}) scale(${0.94 + 0.06 * out})${theirWay(s) ? ' rotate(180deg)' : ''}`;
    // Lying on the mat from its feet, behind it, as long as it stands high.
    const t = stance(s), long = 0.5 + 0.34 * Math.sin(t.lean * Math.PI / 180);
    return `translateZ(3.3px) rotateZ(${(-t.yaw * out).toFixed(2)}deg) skewX(${-33 * out}deg) scale(${(1 + 0.1 * out).toFixed(2)},${(1 - (1 - long) * out).toFixed(2)})`;
  }
  const DARK = { shade: 0.3, low: 0.2, wash: 0.12 };
  const washed = () => now().marks !== 'off';
  // What may not be covered at rest: the phase circle, Life Points, tools and turn on the board, the other player's hand and signs over it.
  const GUARDED = '.od-board .od-util:not([data-act=empty])>*,.od-opphand>*,.od-signal,.od-actions,.od-handtools';
  // How much smaller than its rest pose it stands so that, as it is seen, none is: worked out as it settles and once the table
  // has been turned, never in between. The controls are read once, then every figure is put in its rest pose (writes), measured
  // (reads) and put back (writes); the scale comes from those bounds: it grows from its foot, so a smaller one is the same shape.
  function clear(fig) { clearAll([fig]); }
  function clearAll(figs) {
    const todo = figs.filter(fig => { fig.cap = 1; return fig.s.v === 'space' && mode() === 'standing' && !!root && !!fig.body.querySelector('canvas') && ![...fig.anims].some(a => a.effect?.target === fig.body); });
    if (!todo.length) return;
    const kept = [...root.querySelectorAll(GUARDED)].map(n => n.getBoundingClientRect()).filter(r => r.width > 1 && r.height > 1); if (!kept.length) return;
    const was = todo.map(fig => { const t = fig.body.style.transform; fig.body.style.transform = poseOf(fig.s, fig.p[2][0], fig.p[2][1]); return t; });
    const seen = todo.map(fig => { const b = [...fig.body.children].map(n => n.getBoundingClientRect()); return { left: Math.min(...b.map(x => x.left)), right: Math.max(...b.map(x => x.right)), top: Math.min(...b.map(x => x.top)), bottom: Math.max(...b.map(x => x.bottom)) }; });
    todo.forEach((fig, i) => { fig.body.style.transform = was[i]; fig.cap = capFor(seen[i], kept); });
  }
  function capFor(whole, kept) {
    const mid = (whole.left + whole.right) / 2, at = c => ({ left: mid - (mid - whole.left) * c, right: mid + (whole.right - mid) * c, top: whole.bottom - (whole.bottom - whole.top) * c, bottom: whole.bottom });
    let cap = 1;
    for (let i = 0; i < 4; i++) {
      const r = at(cap), tall = r.bottom - r.top;
      const low = Math.max(-Infinity, ...kept.filter(k => { const a = (r.right - r.left) * 0.14, b = k.width * 0.1; return k.left + b < r.right - a && k.right - b > r.left + a && k.bottom > r.top && k.top < r.bottom - 4; }).map(k => k.bottom));
      if (!(low > r.top) || tall < 2) break;
      const k = Math.max(0.55, (r.bottom - low - 2) / tall); if (cap * k <= 0.55 || k >= 0.999) { cap = Math.max(0.55, cap * k); break; }
      cap *= k;
    }
    return cap;
  }
  const low = fig => [fig.p[2][0], fig.p[2][1] * (fig.cap || 1)];
  // The rest pose, set and not moved to.
  function rest(fig) {
    const { s } = fig, p = low(fig); fig.state = 'rest'; fig.el.classList.toggle('stands', s.v === 'space' && !s.plane);
    fig.body.style.transform = poseOf(s, p[0], p[1]); fig.body.style.opacity = '1'; for (const n of fig.body.children) n.style.opacity = ''; fig.hole.style.opacity = '1';
    fig.shade.style.opacity = String(s.def ? DARK.low : DARK.shade); fig.shade.style.transform = shadeAt(s, 1); fig.wash.style.opacity = String(washed() ? DARK.wash : 0);
  }
  const stop = fig => { for (const a of [...fig.anims]) { try { a.cancel(); } catch {} } fig.anims.clear(); };
  function forget(fig) { if (fig.state === 'rising') rises--; fig.state = 'gone'; if (standing.get(fig.key) === fig) standing.delete(fig.key); }
  function drop(fig) { forget(fig); stop(fig); fig.hole.remove(); fig.el.remove(); fig.clip?.remove(); tidy(); }
  // Out where it stands; down: back into its card.
  function fade(fig, ms = 90, down = false) {
    if (fig.state === 'gone') return;
    forget(fig);
    if (still() || document.hidden || typeof fig.body.animate !== 'function') { drop(fig); return; }
    // Its card is whole again at once (it may be on its way already).
    fig.hole.remove(); fig.el.dataset.fading = '1'; setTimeout(() => { if (fig.el.isConnected) { stop(fig); fig.el.remove(); fig.clip?.remove(); tidy(); } }, ms * 4 + 400);
    let last = null;
    for (const n of parts(fig)) { if (n === fig.hole) continue; if (n.className === 'back') { n.remove(); continue; } const o = getComputedStyle(n).opacity, sink = down && (n === fig.body || n.parentElement === fig.body); last = n.animate([{ opacity: o, ...(sink ? { translate: '0 0' } : {}) }, { opacity: 0, ...(sink ? { translate: `0 ${px(fig.s.ch * 0.12)}` } : {}) }], { duration: ms, easing: 'linear', fill: 'both' }); }
    const end = () => { stop(fig); fig.el.remove(); fig.clip?.remove(); tidy(); };
    if (last?.finished?.then) last.finished.then(end, end); else end();
  }
  // The rise itself. keep: it stays (Standing); else it goes back into its window.
  function rise(fig, { keep, S, wait = 0, slow = 0, dark = false }) {
    const { s, body } = fig, [top, held] = fig.p, settle = low(fig), up = s.v === 'space', T = keep ? 540 + slow : 1120, a = 50, b = 233 + slow, c = b + 67, flat = poseOf(s, 0, 1, 0), settled = poseOf(s, held[0], held[1]);
    const go = (n, frames) => track(fig, play(n, frames, T, S, wait)), deep = s.def ? DARK.low : 0.42, from = shadeAt(s, 0), to = shadeAt(s, 1);
    fig.state = 'rising'; rises++; fig.keep = !!keep;
    // Calm and Vivid: back in its card by the end of the show, whatever happens (the watchdog removes it 250 ms after at the latest).
    fig.until = keep ? Infinity : performance.now() + wait + T * S + 250; guardSoon();
    const main = go(body, [[0, { transform: flat }], [a, { transform: flat }, OUT], [b, { transform: poseOf(s, top[0], top[1], 1, up ? 0.1 : 0) }, IO], [c, { transform: settled }, keep ? IO : 'linear'], ...(keep ? [[T, { transform: poseOf(s, settle[0], settle[1]) }]] : [[900, { transform: settled }, IN], [1053, { transform: flat }], [T, { transform: flat }]])]);
    if (up) body.style.opacity = '1';
    // The figure covers the picture before the hole opens under it, and until it has closed.
    for (const n of faces(fig)) go(n, veil(n, [[0, { opacity: 0 }], [30, { opacity: 1 }], ...(keep ? [] : [[1087, { opacity: 1 }]]), [T, { opacity: keep ? 1 : 0 }]]));
    go(fig.hole, [[0, { opacity: 0 }], [22, { opacity: 0 }], [a, { opacity: 1 }], ...(keep ? [] : [[1053, { opacity: 1 }], [1085, { opacity: 0 }]]), [T, { opacity: keep ? 1 : 0 }]]);
    if (!fig.simple) go(fig.shade, [[0, { opacity: 0, transform: from }], [a, { opacity: 0, transform: from }, OUT], [b, { opacity: deep, transform: to }], ...(keep ? [[T, { opacity: s.def ? DARK.low : DARK.shade, transform: to }]] : [[900, { opacity: deep, transform: to }, IN], [T, { opacity: 0, transform: from }]])]);
    if (!fig.simple && washed()) go(fig.wash, [[0, { opacity: 0 }], [c, { opacity: 0 }], [c + 90, { opacity: 0.28 }], [c + 220, { opacity: DARK.wash }], ...(keep ? [[T + 1, { opacity: DARK.wash }]] : [[900, { opacity: DARK.wash }], [T, { opacity: 0 }]])].filter(([t], i, all) => t <= T || i === all.length - 1));
    if (dark && !fig.simple && body.lastElementChild) {
      // From the Graveyard or banished: its own silhouette first, clearing.
      const face = body.lastElementChild, sil = copySheet(face, face.width, face.height);
      if (sil) { sil.c.className = 'sil'; if (up) sil.c.style.transform = 'translateZ(1px)'; sil.g.globalCompositeOperation = 'source-in'; sil.g.fillStyle = '#05070d'; sil.g.fillRect(0, 0, sil.c.width, sil.c.height); body.append(sil.c); after(track(fig, play(sil.c, [[0, { opacity: 1 }], [a, { opacity: 1 }], [a + 200, { opacity: 0 }]], a + 200, S, wait)), () => sil.c.remove()); }
    }
    // Cancelled from elsewhere (a redraw, the next play): never left out where it was; Standing settles, else it goes.
    if (main?.finished?.then) main.finished.then(() => { if (fig.state !== 'rising') return; if (keep) settleAt(fig); else drop(fig); }, () => { if (fig.state !== 'rising') return; if (keep && mode() === 'standing' && guardOk(fig)) settleAt(fig); else drop(fig); });
    else if (keep) settleAt(fig); else drop(fig);
  }
  function settleAt(fig) { if (fig.state === 'rising') rises--; rest(fig); stop(fig); fig.body.querySelectorAll('.sil').forEach(n => n.remove()); }
  // Back where its card landed, or a third one at once: there, with a short fade and no show.
  function appear(fig, ms, S) {
    rest(fig); const p = low(fig);
    track(fig, play(fig.body, [[0, { transform: poseOf(fig.s, p[0] * 0.6, p[1] * 0.96) }, OUT], [ms, { transform: poseOf(fig.s, p[0], p[1]) }]], ms, S, 0, 'backwards'));
    for (const n of parts(fig)) track(fig, play(n, veil(n, [[0, { opacity: 0 }], [ms, { opacity: n.style.opacity || 1 }]]), ms, S, 0, 'backwards'));
  }
  // Input wins: what plays on this card is over at once, and the truth is shown.
  function finish(fig) { if (fig.state !== 'rising') { for (const a of [...fig.anims]) { try { a.finish(); } catch {} } } else if (mode() === 'standing') settleAt(fig); else fade(fig); }
  // The cut-out, or the paper tile: a token, no good mask, or too large on the screen for its mask.
  function shapeOf(s, info, f) { return f.cut && !isToken(info) && poses(s, f.cut)[0][1] <= most(s, f.cut) + 0.001 ? f.cut : tileOf(f, info); }

  // ---------- The Deck Constructor's preview ----------
  // The monster of the card in the big preview rises out of its art once, as in Vivid show, at the preview's size (user, 2026-11-27):
  // at: where the card is on the screen (viewport pixels); info as for a summon ({ id, name, art, record }). Its own layer over the
  // card, made only once the cut-out is there; a print without a usable cut-out or a token shows nothing. stop()
  // ends it at once and takes the layer away; alive() is asked after every step of the bake. Nothing here reads the art's pixels.
  const previews = new Map(), activePreviews = new Set();
  // Large swords, wings and limbs may touch all four sides while leaving most of the rim
  // open. Reject a broad silhouette as a tile only when it also carries much of the rim.
  // The checked blade or spell may legitimately fill the rim as well as the centre.
  const wholeArt = mask => !mask.reviewedOutline && mask.box.w >= .95 && mask.box.h >= .95 && mask.cover >= .55 && (mask.edgeCover ?? 1) >= .45;
  async function previewMask(info) {
    if (calmed() || !open(info) || isToken(info)) return null;
    const type = info.record?.card_type;
    if (type && !['Monster', 'Spell', 'Trap'].includes(type)) return null;
    const mask = await maskFor(picture(info));
    return mask && !wholeArt(mask) ? mask : null;
  }
  async function previewFigure(info, cw, over, knownMask) {
    const key = `${printOf(info)}|${Math.round(cw / 20)}`;
    if (previews.has(key)) { const f = previews.get(key); previews.delete(key); previews.set(key, f); return f; }
    const [img, mask] = await Promise.all([ready(artOf(info)), knownMask || previewMask(info)]);
    if (!img || !mask || over()) return null;
    const run = baking(img, mask, isPend(info), cw); let r = run.next();
    while (!r.done) { await breathe(); if (over()) return null; r = run.next(); }
    const f = r.value; if (!f) return null;
    await breathe(); if (over()) return null;
    inkFor(f, 0); previews.set(key, f); while (previews.size > 8) previews.delete(previews.keys().next().value);
    return f;
  }
  function preview(at, info, { alive = () => true, tag = '', mask = null } = {}) {
    let host = null, over = false;
    const simpleAtStart = lowPower(), anims = [], ended = () => over || !alive() || simpleAtStart !== lowPower();
    const stop = () => { over = true; activePreviews.delete(stop); for (const a of anims) { try { a.cancel(); } catch {} } anims.length = 0; host?.remove(); host = null; };
    const done = (async () => {
      if (calmed() || !open(info) || isToken(info) || !(at?.width > 20) || !(at.height > 20) || !picture(info)) return false;
      const f = await previewFigure(info, at.width, ended, mask).catch(() => null);
      if (!f || ended()) return false;
      dress();
      const W = isPend(info) ? WINDOWS.pend : WINDOWS.std, cw = at.width, ch = at.height, w = W.w * cw, h = W.h * ch;
      host = document.createElement('div'); host.className = 'sp-rise'; host.setAttribute('aria-hidden', 'true'); if (tag) host.dataset.card = String(tag);
      Object.assign(host.style, { left: px(at.left), top: px(at.top), width: px(cw), height: px(ch) });
      const simple = lowPower();
      const hole = document.createElement('div'); hole.className = 'od-fighole';
      const ink = copySheet(inkFor(f, 0), w, h); if (ink) hole.append(ink.c);
      for (const [k, v] of [['left', W.x], ['top', W.y], ['width', W.w], ['height', W.h]]) hole.style[k] = `${(v * 100).toFixed(3)}%`;
      const el = document.createElement('div'), part = cls => { const n = document.createElement('div'); n.className = cls; n.style.opacity = '0'; el.append(n); return n; };
      el.className = 'od-fig'; el.style.setProperty('--tint', tintOf(info)); el.style.left = px(W.x * cw); el.style.top = px(W.y * ch);
      const wash = part('wash'), shade = part('shade'), body = part('body');
      const ox = (0.5 - f.at.x) * w, oy = (0.5 - f.at.y) * h;
      for (const n of [body, shade]) { box(n, 0.5 * w - ox, 0.5 * h - oy, f.at.w * w, f.at.h * h); n.style.transformOrigin = `${px(ox)} ${px(oy)}`; }
      box(wash, f.foot.x * w - cw * 0.6, f.foot.y * h - ch * 0.13, cw * 1.2, ch * 0.26);
      // Vivid show's poses on a card of this size, held under the top of the window.
      const widest = Math.max(0.8, cw / Math.max(1, w * f.wide)), start = at.top + W.y * ch + f.top * h;
      const [top, held] = [[0.24, 1.26], [0.22, 1.22]].map(([l, k]) => { k = Math.min(k, widest); const gone = l * ch - (f.top - 0.5) * h * (k - 1), fit = gone > 0 ? Math.max(0, Math.min(1, (start - 4) / gone)) : 1; return [l * fit, 1 + (k - 1) * fit]; });
      const scale = Math.max(1, top[1], held[1]), put = (n, from) => {
        const copy = copySheet(from, f.at.w * w * scale, f.at.h * h * scale); if (copy) n.append(copy.c);
      };
      if (!simple) put(shade, f.shadow);
      put(body, f.canvas);
      const pose = (l, k) => `translateY(${px(-l * ch)}) scale(${k.toFixed(4)})`, flat = pose(0, 1);
      const shadeAt_ = out => `translate(${px(cw * 0.05 * out)},${px(ch * 0.07 * out)}) scale(${0.94 + 0.06 * out})`;
      host.append(hole, el); document.body.append(host); activePreviews.add(stop);
      const T = 1120, S = SPEED[now().speed] || 1, go = (n, frames) => { const a = play(n, frames, T, S); if (a) anims.push(a); return a; };
      const main = go(body, [[0, { transform: flat }], [50, { transform: flat }, OUT], [233, { transform: pose(top[0], top[1]) }, IO], [300, { transform: pose(held[0], held[1]) }, 'linear'], [900, { transform: pose(held[0], held[1]) }, IN], [1053, { transform: flat }], [T, { transform: flat }]]);
      go(body, [[0, { opacity: 0 }], [30, { opacity: 1 }], [1087, { opacity: 1 }], [T, { opacity: 0 }]]);
      go(hole, [[0, { opacity: 0 }], [22, { opacity: 0 }], [50, { opacity: 1 }], [1053, { opacity: 1 }], [1085, { opacity: 0 }], [T, { opacity: 0 }]]);
      if (!simple) go(shade, [[0, { opacity: 0, transform: shadeAt_(0) }], [50, { opacity: 0, transform: shadeAt_(0) }, OUT], [233, { opacity: 0.42, transform: shadeAt_(1) }], [900, { opacity: 0.42, transform: shadeAt_(1) }, IN], [T, { opacity: 0, transform: shadeAt_(0) }]]);
      if (!simple && washed()) go(wash, [[0, { opacity: 0 }], [300, { opacity: 0 }], [390, { opacity: 0.28 }], [520, { opacity: DARK.wash }], [900, { opacity: DARK.wash }], [T, { opacity: 0 }]]);
      const end = () => { if (!over) stop(); };
      if (main?.finished?.then) main.finished.then(end, end); else end();
      return true;
    })();
    return { stop, done };
  }

  // ---------- The watchdog ----------
  // Player report, 2026-11-26: a figure stayed out of its card. Whatever interrupted its show, every 250 ms while any is out: a
  // figure whose card is no longer its card's current node, a figure past its end without Standing, a figure at rest outside Full show,
  // and any figure or hole the board no longer knows of, go at once. A hidden tab sends the shows home too.
  function guardOk(fig) {
    const node = fig.hole.parentElement;
    if (!node?.isConnected || fig.info?.id != null && cardOf(cellOf(node), fig.info.id) !== node) return false;
    return fig.s?.v === 'space' ? fig.el.parentElement === cellOf(node) : fig.el.isConnected;
  }
  let guardTimer = 0;
  function guard() {
    guardTimer = 0;
    const t = performance.now(), m = mode(), live = new Set();
    for (const fig of [...standing.values()]) {
      const stays = fig.keep && m === 'standing';
      if (!guardOk(fig) || !stays && (fig.state === 'rest' || t > fig.until)) { drop(fig); continue; }
      live.add(fig.el); live.add(fig.hole);
    }
    for (const n of root?.querySelectorAll?.('.od-fig:not(.clip),.od-fighole') || []) if (!live.has(n) && !n.dataset?.fading) n.remove();
    for (const c of root?.querySelectorAll?.('.od-fig.clip') || []) if (!c.querySelector('.od-fig')) c.remove();
    tidy();
    guardSoon();
  }
  // Polled only while a show is out (a figure at rest in Full show is checked by every sync instead).
  const showing = () => [...standing.values()].some(fig => !fig.keep || fig.state === 'rising' || mode() !== 'standing');
  function guardSoon() { if (!guardTimer && showing()) guardTimer = setTimeout(guard, 250); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) return; for (const fig of [...standing.values()]) if (!fig.keep || mode() !== 'standing') drop(fig); });

  // ---------- A declared Spell or Trap ----------
  // A Spell or Trap that is declared on its zone in public (own-duel.js playEffect: an activation, an effect declared, a Trap turned up
  // and activated) lifts its art a little out of its card, with the view's own activation (swell and sweep, 600 ms) as it is. With the
  // packed mask it is the cut-out; without a usable one (none packed, or nearly the whole picture) the whole art window as a paper tile
  // at the same small amplitude (docs/spellspeed-night-direction.md section 3, fallback). Never a figure that stands, never the
  // table's camera (no `felt`), and nothing at all in Calm show, in the lighter tier, for reduced motion, for a card this viewer may not
  // read, or when the picture is not ready in a moment: a late figure is not shown.
  // The one switch of the paper fallback; off, only a card with a packed mask lifts.
  const PAPER_FALLBACK = true;
  const spellTrap = info => !!pick(TYPE, info?.record?.card_type);
  // Off for 0.9.5 (user, 2026-12-02): on the 3D table a declared card's art once went dark, and the paper lift of a card with no
  // usable mask felt wrong. Kept in the code for a later round; while off, a Spell or Trap is never prepared nor lifted.
  // Only the test suite can turn it on (a hook read once at load); players have no way to.
  const SPELL_TRAP_LIFT = globalThis.DBLiteCastTest?.spellTrapLift === true;
  const declares = info => SPELL_TRAP_LIFT && spellTrap(info) && !lowPower();
  // Those out, and those waiting for their picture.
  let waitingDeclared = 0;
  const declaring = () => { let n = waitingDeclared; for (const fig of standing.values()) if (fig.decl) n++; return n; };
  // Its amplitude: about a third of a monster's held pose (6 % of the card: night-direction), a paper tile less again; on the 3D table
  // it stays in its card's plane, lifted off it by a little.
  const GENTLE = 0.3;
  function gentle(s, f) {
    const held = poses(s, f)[1];
    return [s.v === 'space' ? 0.07 * amount() * (f.tile ? 0.6 : 1) : held[0] * GENTLE, 1 + (held[1] - 1) * GENTLE];
  }
  function seatDeclared(node, info, v) {
    const s = seat(node, info, v); if (!s) return null;
    s.thin = true; if (v === 'space') s.plane = true;
    return s;
  }
  function showDeclared(fig, delay) {
    const { s, body } = fig, [lift, k] = gentle(s, fig.f), T = 600, flat = poseOf(s, 0, 1, 0), lifted = poseOf(s, lift, k, 1);
    const go = (n, frames) => track(fig, play(n, frames, T, 1, delay));
    fig.state = 'declaring'; fig.decl = true; fig.until = performance.now() + T + delay + 250; guardSoon();
    go(body, [[0, { transform: flat }], [60, { transform: flat }, OUT], [168, { transform: lifted }, IO], [420, { transform: lifted }, IO], [570, { transform: flat }], [T, { transform: flat }]]);
    let last = null;
    for (const n of faces(fig)) last = go(n, veil(n, [[0, { opacity: 0 }], [30, { opacity: 1 }], [570, { opacity: 1 }], [T, { opacity: 0 }]]));
    go(fig.hole, [[0, { opacity: 0 }], [22, { opacity: 0 }], [50, { opacity: 1 }], [570, { opacity: 1 }], [596, { opacity: 0 }], [T, { opacity: 0 }]]);
    if (last) after(last, () => drop(fig)); else drop(fig);
  }
  function declare(node, info) {
    const v = view(), spot = cellOf(node)?.dataset.spot;
    if (!v || !spot || !declares(info) || still() || document.hidden || !wanted(info) || mode(v) === 'off' || rises >= 2 || declaring() >= 2) return;
    if (!pace()) return;
    const began = performance.now(), old = standing.get(info.key); if (old) drop(old);
    const card = () => { const c = cardOf(cellAt(spot), info.id); return c && !c.classList.contains('down') ? c : null; };
    const ok = () => view() === v && !still() && !document.hidden && mode(v) !== 'off' && !lowPower() && !!card();
    waitingDeclared++;
    (async () => {
      const f = await within(figureOf(info), 200); if (!f || !ok() || f.simple !== lowPower()) return;
      if (!f.cut && !f.tile && PAPER_FALLBACK) await within(tileSoon(f, info), 160);
      if (!ok() || standing.has(info.key)) return;
      const late = performance.now() - began, at = card(), s = at && seatDeclared(at, info, v); if (!s || late > 260) return;
      const shape = f.cut && poses(s, f.cut)[0][1] <= most(s, f.cut) + 0.001 ? f.cut : PAPER_FALLBACK ? f.tile : null; if (!shape) return;
      const fig = make(s, shape, info, tintOf(info)); standing.set(info.key, fig);
      showDeclared(fig, -late);
    })().catch(() => {}).finally(() => { waitingDeclared--; });
  }
  // A redraw built its card again: the figure goes to the new one for the rest of its show, or ends (its card went).
  function keepDeclared(fig) {
    const node = cardOf(cellAt(fig.zone), fig.info.id);
    if (!node || node.classList.contains('down')) { drop(fig); return; }
    if (node === fig.hole.parentElement && fig.el.isConnected) return;
    const s = seatDeclared(node, fig.info, view()); if (s) place(fig, s); else drop(fig);
  }

  // ---------- Ink: rings, ticks and the mark of a kind of Summon ----------
  const ATTRIBUTE = { LIGHT: '#ffe27a', DARK: '#b07bff', FIRE: '#ff7a3d', WATER: '#4fb4ff', EARTH: '#d9a15a', WIND: '#6fe39a', DIVINE: '#ffd25a' }, TYPE = { Spell: '#35d0b4', Trap: '#e35bb0' };
  const pick = (map, key) => typeof key === 'string' && Object.hasOwn(map, key) ? map[key] : '';
  // Summon colour By summon type (user, 2026-11-27): the card frame's own colour, bright enough to be seen on the board.
  const FRAME = { Fusion: '#b27ce8', Synchro: '#f2f4f8', Xyz: '#b8963e', Link: '#3f8cff', Ritual: '#8cc4ff', Pendulum: '#38cfae', Normal: '#ffc94a' };
  // An Extra Deck or Ritual frame first (a Synchro Pendulum is white), then Pendulum, then Normal and Effect (and tokens) gold.
  const frameTint = info => { const k = info.record?.monster_color; return pick(FRAME, k === 'Normal' || k === 'Pendulum' ? '' : k) || (isPend(info) ? FRAME.Pendulum : FRAME.Normal); };
  function tintOf(info) {
    const c = L?.current?.()?.colours || L?.colours || {};
    if (!now().attribute) return info.player === 'opp' ? c.opp || '#f2604e' : c.me || '#ffbe3d';
    const own = pick(TYPE, info.record?.card_type) || (now().colour === 'summon' ? frameTint(info) : pick(ATTRIBUTE, info.record?.attribute)) || '#ffd25a';
    return L?.tint?.(own) || own;
  }
  const marks = new Set(), rings = [];
  // At most 12 drawn things at once; a fifth ring ends the oldest.
  function mark(s, cls, w, h, tint, dx = 0, dy = 0) {
    if (marks.size >= 12 || !s) return null;
    dress();
    const n = document.createElement('div'), up = s.v === 'space'; n.className = `od-castmark ${cls}`; n.setAttribute('aria-hidden', 'true'); n.style.setProperty('--tint', tint);
    box(n, s.mx - w / 2 + dx, s.my - h / 2 + dy, w, h); if (!up) n.style.zIndex = String(Math.max(0, Math.round(s.cellBox.y)));
    n.lay = up ? 'translateZ(3.4px) ' : '';
    (up ? s.cell : layerOf()).append(n); marks.add(n);
    if (/\bring\b/.test(cls)) { rings.push(n); if (rings.length > 4) clearMark(rings[0]); }
    return n;
  }
  function clearMark(n) { marks.delete(n); const i = rings.indexOf(n); if (i >= 0) rings.splice(i, 1); n.remove(); tidy(); }
  const until = (n, anim) => { const end = () => clearMark(n); if (anim?.finished?.then) anim.finished.then(end, end); else end(); };
  // Moved by one animation, faded by another (ink fades evenly).
  function draw(n, frames, ms, S, wait = 0, fades = [{ opacity: 0.8 }, { opacity: 0 }]) {
    if (!n) return;
    const time = { duration: ms * S, delay: wait * S, fill: 'both' };
    n.animate?.(frames.map(f => ({ ...f, transform: `${n.lay}${f.transform}` })), { ...time, easing: OUT });
    until(n, n.animate?.(fades, { ...time, fill: 'forwards', easing: 'linear' }));
  }
  function ring(s, tint, S, wait = 0, { from = 0.9, to = 1.35, cls = '', ms = 360 } = {}) { const d = s.ch * 0.98 * (s.boss && now().marks === 'full' ? 1.3 : 1); draw(mark(s, `ring ${cls}`, d, d, tint), [{ transform: `scale(${from})` }, { transform: `scale(${to})` }], ms, S, wait); }
  // Small strokes around the card, each Attribute's own way.
  function ticks(s, tint, S, wait, attribute, only = null, count = 0) {
    const n = count || (attribute === 'LIGHT' || attribute === 'DIVINE' ? 8 : 6), angles = only?.length ? only : Array.from({ length: n }, (_, i) => i * 360 / n), R = s.ch * 0.56, host = mark(s, 'ticks', R * 2 + 60, R * 2 + 60, tint);
    if (!host) return;
    host.style.opacity = '1'; if (host.lay) host.style.transform = host.lay;
    let last = null;
    for (const q of angles) {
      const i = document.createElement('i'), at = r => `rotate(${q}deg) translateY(${px(-r)})`, fall = y => `translateY(${px(y)}) ${at(R)}`; host.append(i);
      const [a, b] = attribute === 'DARK' ? [at(R + 16), at(R)] : attribute === 'FIRE' ? [fall(0), `${fall(-18)} scaleX(.4)`] : attribute === 'EARTH' ? [fall(0), fall(6)] : [at(R), at(R + 16)];
      i.style.opacity = '0'; last = i.animate?.([{ transform: a, opacity: 0.8 }, { transform: b, opacity: 0 }], { duration: 500 * S, delay: wait * S, easing: OUT, fill: 'forwards' });
    }
    if (attribute === 'WIND') host.animate?.([{ rotate: '0deg' }, { rotate: '40deg' }], { duration: 500 * S, delay: wait * S, easing: OUT, fill: 'both' });
    until(host, last);
  }
  const level = info => Number(info.record?.level) || 0, special = info => info.kind !== 'Normal Summon' && info.kind !== 'Flip Summon';
  // DuelingBook writes Link Arrows as eight digits, clockwise from the upper left.
  const arrows = info => { const a = info.record?.arrows, bits = typeof a === 'string' ? [...a] : Array.isArray(a) ? a : []; return bits.length === 8 ? bits.map((b, i) => (String(b) === '1' || b === true ? (i * 45 + 315) % 360 : -1)).filter(q => q >= 0) : []; };
  function ink(s, info, tint, S, at) {
    const full = now().marks === 'full', attribute = now().attribute ? info.record?.attribute : '', sp = special(info), kind = /^OL /.test(info.kind) ? 'Xyz' : sp ? String(info.record?.monster_color || '') : '', large = s.boss && full, d = s.ch * 0.98 * (large ? 1.3 : 1);
    if (large) { s.node.animate?.([{ translate: '0 0' }, { translate: '0 2px' }, { translate: '0 0' }], { duration: 160 * S, delay: at * S, easing: IO }); draw(mark(s, 'press', (s.def ? s.ch : s.cw) * 0.96, (s.def ? s.cw : s.ch) * 0.96, tint), [{ transform: 'scale(.94)' }, { transform: 'scale(1.06)' }], 260, S, at, [{ opacity: 0 }, { opacity: 0.6, offset: 0.35 }, { opacity: 0 }]); }
    else if (!sp && level(info) >= 5 || full && attribute === 'EARTH') s.node.animate?.([{ translate: '0 0' }, { translate: '0 1.5px' }, { translate: '0 0' }], { duration: 120 * S, delay: at * S, easing: IO });
    if (now().marks === 'off') return;
    if (full && kind === 'Fusion') { for (const side of [-1, 1]) draw(mark(s, 'ring', d, d, tint), [{ transform: `translateX(${side * 5}px) scale(1)` }, { transform: 'translateX(0) scale(1)', offset: 0.5 }, { transform: 'translateX(0) scale(1.3)' }], 500, S, at); }
    else if (full && kind === 'Synchro') {
      const n = mark(s, 'ring', d, d, tint), count = Math.min(12, level(info));
      if (n) { for (let i = 0; i < count; i++) { const q = i / count * Math.PI * 2, dot = document.createElement('i'); dot.className = 'dot'; dot.style.transform = `translate(${px(Math.sin(q) * d / 2)},${px(-Math.cos(q) * d / 2)})`; n.append(dot); } draw(n, [{ transform: 'scale(.95) rotate(0deg)' }, { transform: 'scale(1.3) rotate(30deg)' }], 500, S, at); }
    } else if (full && kind === 'Ritual') ring(s, tint, S, at, { cls: 'square', from: 0.95, to: 1.3, ms: 500 });
    else if (full && attribute === 'DARK') ring(s, tint, S, at, { from: 1.4, to: 0.9 });
    else ring(s, tint, S, at);
    if (isToken(info)) return;
    if (full && kind === 'Xyz') { const n = Math.min(4, s.cell.querySelectorAll('.od-card.under').length || 2); for (let i = 0; i < n; i++) draw(mark(s, 'slab', s.cw, s.ch, tint), [{ transform: `translate(${px((i + 1) * 9)},${px((i + 1) * 5)})` }, { transform: 'translate(0,0)' }], 420, S, at + i * 60); }
    if (full && (attribute === 'WATER' || attribute === 'DIVINE')) ring(s, tint, S, at + 120);
    else if (sp) ring(s, tint, S, at + 90, { cls: 'thin', to: 1.6 });
    if (full && sp && attribute !== 'WATER') ticks(s, tint, S, at, attribute, kind === 'Link' ? arrows(info) : null, kind === 'Link' ? Math.max(1, Math.min(8, level(info))) : 0);
  }

  // ---------- What own-duel.js tells ----------
  // The rest of the card's own way to its zone: everything starts as it touches down (on the 3D table it settles for the last fifth).
  function flight(node, v) {
    let left = 0;
    for (const a of node?.getAnimations?.() || []) { const end = Number(a.effect?.getComputedTiming?.().endTime) * (v === 'space' ? 0.8 : 1), at = Number(a.currentTime); if (a.playState === 'running' && Number.isFinite(end) && Number.isFinite(at)) left = Math.max(left, end - at); }
    return Math.min(420, Math.max(0, left));
  }
  const shows = new Map();
  // A redraw can cancel a flight and continue it on the card's replacement node.
  async function awaitLanding(here) {
    for (;;) {
      const flights = (here()?.getAnimations?.() || []).filter(a => a.playState === 'running' &&
        Number.isFinite(a.effect?.getComputedTiming?.().endTime) && a.finished &&
        a.effect.getKeyframes?.().some(frame => 'translate' in frame || 'transform' in frame) !== false);
      if (!flights.length) return;
      await Promise.allSettled(flights.map(a => a.finished));
    }
  }
  // A Summon arrived. True: all of it is drawn here (rings too), or nothing is to be.
  function summon(node, info) {
    root = node?.closest?.('.dblite-own') || root;
    const v = view(), spot = cellOf(node)?.dataset.spot;
    if (!v || !spot || still() || !open(info)) return false;
    const S = pace(), show = { waiting: !!S && wanted(info) && mode(v) !== 'off' }; shows.set(info.key, show);
    if (!S) { if (mode(v) === 'standing' && wanted(info)) stand({ ...info, node }); return true; }
    const old = standing.get(info.key); if (old) drop(old);
    const tint = tintOf(info), figure = wanted(info) && mode(v) !== 'off' ? figureOf(info) : null;
    // In the next turn: the card's own flight has started by then.
    setTimeout(async () => {
      const here = () => {
        const card = shows.get(info.key) === show && view() === v ? cardOf(cellAt(spot), info.id) : null;
        return card?.classList.contains('down') ? null : card;
      };
      let at = here(); if (!at) { show.waiting = false; return; }
      if (show.waiting) await awaitLanding(here);
      const wait = (show.waiting ? 0 : flight(at, v)) + (info.kind === 'Flip Summon' ? 260 * S : 0), down = performance.now() + wait;
      // A picture still loading may take as long as the card's way and 120 ms more; then there are only rings.
      // The settings and the view are read again after the wait: Rise turned off meanwhile leaves only the rings (audit-b #10).
      let f = figure && await within(figure, wait + 120);
      show.waiting = false;
      const m = wanted(info) ? mode(v) : 'off';
      if (m === 'off') f = null;
      at = here(); if (!at || still()) return;
      if (document.hidden) { if (m === 'standing') stand({ ...info, node: at }); return; }
      const s = seat(at, info, v); if (!s) return;
      const left = Math.max(0, down - performance.now()), shape = f && shapeOf(s, info, f), tile = !!shape?.tile, slow = s.boss ? 70 : level(info) >= 5 && info.kind === 'Normal Summon' ? 60 : 0;
      if (v === 'space') setTimeout(() => window.DBLiteSpace?.felt?.(at, tint, special(info)), left);
      else { const k = Number(getComputedStyle(at).scale) || 1; at.animate?.([{ scale: String(k * 1.06) }, { scale: String(k * 0.99), offset: 0.65 }, { scale: String(k) }], { duration: 220 * S, delay: left, easing: OUT }); }
      // Two rise at once; a third is simply there.
      if (!shape || rises >= 2) {
        ink(s, info, tint, S, left / S);
        // A cold print can miss the cue's deadline. Let Standing use it when ready, even without another board redraw.
        if (figure && !tile && m === 'standing') stand({ ...info, node: at }, 120);
        return;
      }
      const had = standing.get(info.key); if (had) drop(had);
      // A paper tile (no mask): only the brief lift, in its card's plane; it does not stay standing.
      if (tile && v === 'space') s.plane = true;
      const fig = make(s, shape, info, tint); standing.set(info.key, fig);
      rise(fig, { keep: m === 'standing' && !tile, S, wait: left, slow, dark: /(?:^|-)(?:GY|grave|banished)$/i.test(String(info.from || '')) });
      ink(s, info, tint, S, left / S + 300 + slow);
    }, 0);
    return true;
  }
  // Standing, without a show: at rest at once, or after a short fade.
  async function stand(p, ms = 0) {
    const show = shows.get(p.key);
    if (show?.waiting) return;
    const spot = p.zone || cellOf(p.node)?.dataset.spot;
    const here = () => cardOf(cellAt(spot), p.id), f = await figureOf(p);
    if (!document.hidden && !still()) await awaitLanding(here);
    if (!f || show !== shows.get(p.key) || f.simple !== lowPower() || mode() !== 'standing' || standing.has(p.key)) return;
    const node = here();
    if (!node || node.classList.contains('down') || !cellOf(node)) return;
    const s = seat(node, p), shape = s && shapeOf(s, p, f); if (!shape || shape.tile) return; // no standing paper tile
    const fig = make(s, shape, p, tintOf(p)); fig.keep = true; standing.set(p.key, fig);
    if (!ms || still() || document.hidden) rest(fig); else appear(fig, ms, SPEED[now().speed]);
  }
  function leave(node, info) {
    if (!info) return;
    shows.delete(info.key);
    const fig = standing.get(info.key); if (!fig) return;
    // Turned face-down where it stood: back into its card; else out, and the card goes alone.
    const down = info.to === fig.zone; fade(fig, down ? 120 : 90, down);
  }
  let known = new Map(), first = true, told = false, lastSync = 0;
  function sync(r, placed) {
    root = r || root;
    const since = lastSync; lastSync = Date.now();
    const list = Array.isArray(placed) ? placed : [];
    if (!told && mine.chosen && window.DBLiteWatch) { told = true; tellWatch(); }
    for (const fig of [...standing.values()]) if (fig.decl && view()) keepDeclared(fig);
    if (!list.length || !view()) {
      for (const fig of [...standing.values()]) if (!fig.decl || !view()) drop(fig);
      for (const n of [...marks]) clearMark(n);
      known = new Map(); if (!list.length) shows.clear(); first = !view();
      return;
    }
    const m = mode(), before = known; known = new Map(list.map(p => [p.key, p.zone]));
    let entries;
    for (const fig of [...standing.values()]) if (!known.has(fig.key) && !fig.decl) fade(fig);
    for (const p of list) {
      warm(p);
      const fig = standing.get(p.key);
      if (fig && fig.zone === p.zone && wanted(p) && m !== 'off') {
        const s = seat(p.node, p);
        if (!s) drop(fig);
        else if (s.v !== fig.s.v) { drop(fig); if (m === 'standing') stand(p); }
        // ATK and Defense Position cross-fade.
        else if (s.def !== fig.def) { fade(fig, 140); if (m === 'standing') stand(p, 140); }
        // The same place: put back into a cell that was built again, or where the board's size moved it; nothing is played.
        else if (!fig.el.isConnected || fig.hole.parentElement !== s.node || s.v === 'space' && fig.el.parentElement !== s.cell || Math.abs(s.x - fig.s.x) + Math.abs(s.y - fig.s.y) + Math.abs(s.w - fig.s.w) > 0.4) place(fig, s);
        // A card with numbers came or went above it: it stands as high as it may.
        else { const p = poses(s, fig.f); seated(fig, s); if (Math.abs(p[2][0] - fig.p[2][0]) + Math.abs(p[2][1] - fig.p[2][1]) > 0.002) { fig.p = p; if (fig.state === 'rest') rest(fig); } }
        continue;
      }
      if (fig) fade(fig);
      if (m === 'off' || !wanted(p)) continue;
      // Already there when the board is first shown: no movement. Reduced motion allows only an explicitly chosen Standing.
      if (first || still() || document.hidden) {
        if (m === 'standing' && (!still() || mine.hand)) stand(p);
        continue;
      }
      const { key, zone } = p, seenAt = shows.get(key);
      // endAction can log a summon before the redraw has built its card, so playEffect had no node to tell us about.
      if (!seenAt && !before.has(key) && !replay()) {
        entries ??= window.DBLiteOwnDuel?.entries?.() || [];
        const note = entries.findLast(e => e.key === key && e.at >= since);
        if (note?.id === String(p.id) && /^(?:Normal Summon|Flip Summon|SS (?:ATK|DEF)|OL (?:ATK|DEF)|Summon token)$/.test(note.play)) {
          const from = note.from && `${note.from.who}-${note.from.zone}`;
          if (summon(p.node, { ...p, kind: note.play, from })) continue;
        }
      }
      if (m === 'standing') setTimeout(() => { if (known.get(key) === zone && !standing.has(key) && shows.get(key) === seenAt) stand(p, 140); }, before.has(key) ? 240 : 520);
    }
    first = false;
    // Whatever stands sits on its card's node now, or goes.
    clearTimeout(guardTimer); guardTimer = 0; guard();
  }
  // An attack: the figure leads its card; what it strikes recoils.
  // `info.strike` (own-duel.js, its 2D looks): the way and the pace of its card's own lunge, { x, y, lift, at, T } in px and ms.
  // The figure goes the same way at the same pace, 10 px ahead (seen live 2026-11-28: it went for the opponent's hand, 18 % of the
  // way, while its card lunged 62 % of the way to the Life Points, leaving the card's cut-out hole bare).
  function attack(from, to, info) {
    const v = view();
    if (!v || still() || !info || !from || !to || mode(v) === 'off') return;
    // A card the viewer may not read comes as its place only ({ zone, getBoundingClientRect }): its cell is found by the zone.
    const strike = v !== 'space' && info.strike && [info.strike.x, info.strike.y, info.strike.T].every(Number.isFinite) && info.strike.T > 0 ? info.strike : null;
    const paced = pace(), S = strike ? strike.T / 540 : paced, cell = cellOf(from), node = from.matches?.('.od-card') ? from : cardOf(cell), space = v === 'space', hit = cellOf(to) || (typeof to.zone === 'string' && to.zone ? cellAt(to.zone) : null); if (!paced || !S || !cell || !node) return;
    const mid = r => [r.left + r.width / 2, r.top + r.height / 2], [ax, ay] = mid(cell.getBoundingClientRect()), [bx, by] = mid((hit || to).getBoundingClientRect());
    let dx = strike ? strike.x : bx - ax, dy = strike ? strike.y : by - ay;
    if (space) { const D = window.DBLiteSpace, p = D?.place?.(cell), q = hit ? D?.place?.(hit) : null, H = D?.camera?.()?.H || 400; if (!p) return; dx = q ? q.x - p.x : -p.x; dy = q ? p.y - q.y : info.player === 'opp' ? p.y + H * 0.05 : p.y - H * 1.04; }
    // With its card's lunge: lifted at 80 ms, struck at 280 ms, home at 540 ms (own-duel.js attackTrail), times S.
    const far = Math.hypot(dx, dy) || 1, ux = dx / far, uy = dy / far, T = strike ? 540 : 520, hitAt = strike ? 280 : 230;
    // `late`: a figure whose picture came later joins its card's lunge where it is by now (a negative delay), never behind it.
    const began = performance.now(), late = () => (strike ? -Math.min(strike.T, Math.max(0, performance.now() - began)) : 0);
    const lead = (fig, delay = 0) => {
      const at = (k, out, scale, z) => ({ translate: `${px(dx * k + ux * out)} ${px(dy * k + uy * out)}${z ? ` ${px(z)}` : ''}`, scale: String(scale) }), up = Math.max(1, 1.2 / fig.p[2][1]);
      track(fig, play(fig.body, space ? [[0, at(0, 0, 1), OUT], [90, at(-0.06 * 0.82, 0, 1, 40), IN], [230, at(0.82, 10, up, 30), OUT], [330, at(0.4 * 0.82, 0, 1, 30), OUT], [T, at(0, 0, 1)]]
        : strike ? [[0, at(0, 0, 1), OUT], [80, at(0, 0, up), IN], [280, at(1, 10, up), OUT], [T, at(0, 0, 1)]]
          : [[0, at(0, 0, 1), OUT], [90, at(-0.06, 0, 1), IN], [230, at(0.18, 10, up)], [320, at(0.18, 8, up), OUT], [T, at(0, 0, 1)]], T, S, delay, 'none'));
    };
    const here = standing.get(info.key);
    if (here?.state === 'rest') { lead(here); sway(here, S); }
    // DuelingBook's layout keeps a figure inside its own zone (place: clipped there): it could not lead its card out of it, and the
    // card would strike with a bare cut-out hole (seen live 2026-11-28). There the card strikes whole, no figure comes out.
    else if (!here && v !== 'db' && wanted(info) && open(info) && rises < 2) (async () => {
      // On summon: it comes out for the attack alone.
      const f = await within(figureOf(info), 60); if (!f || f.simple !== lowPower() || !node.isConnected || standing.has(info.key)) return;
      // Its board hidden, another view, or Rise turned off while the picture loaded: no figure (audit-b #10).
      if (view() !== v || mode(v) === 'off' || !wanted(info) || still()) return;
      const s = seat(node, info, v), shape = s && shapeOf(s, info, f); if (!shape) return;
      if (shape.tile && v === 'space') s.plane = true;
      const fig = make(s, shape, info, tintOf(info)), out = n => [[0, { opacity: 0 }], [60, { opacity: n.style.opacity || 1 }], [T - 90, { opacity: n.style.opacity || 1 }], [T, { opacity: 0 }]]; standing.set(info.key, fig); rest(fig); fig.wash.style.opacity = '0';
      // Out for this attack only, not at rest: the watchdog (guard, run by every redraw) dropped a figure at rest that may not stand,
      // so the redraw that follows the play cut it after one frame (seen live 2026-11-28: its parts cancelled 6-15 ms after they began).
      // It goes when its attack is over, at the latest 250 ms after.
      const d = late(); fig.state = 'striking'; fig.until = performance.now() + d + T * S + 250;
      if (!fig.simple) track(fig, play(fig.shade, out(fig.shade), T, S, d));
      track(fig, play(fig.hole, [[0, { opacity: 0 }], [40, { opacity: 0 }], [80, { opacity: 1 }], [T - 130, { opacity: 1 }], [T - 95, { opacity: 0 }], [T, { opacity: 0 }]], T, S, d));
      lead(fig, d); let last = null; for (const n of faces(fig)) last = track(fig, play(n, veil(n, out(n)), T, S, d)); after(last, () => drop(fig));
    })();
    const other = info.target?.key != null ? standing.get(info.target.key) : null;
    if (other?.state === 'rest') track(other, play(other.body, [[0, { translate: '0 0', rotate: '0deg' }, OUT], [70, { translate: `${px(ux * 6)} ${px(uy * 6)}`, rotate: `${ux < 0 ? -3 : 3}deg` }, IO], [180, { translate: '0 0', rotate: '0deg' }]], 180, S, hitAt * S, 'none'));
    const struck = hit && now().marks === 'full' ? cardOf(hit) : null, s = struck && seat(struck, info.target || info, v);
    if (s) ticks(s, tintOf(info), S, hitAt, '', null, 6);
  }
  const SVG = 'http://www.w3.org/2000/svg';
  function drawn(path, size = '0 0 20 20') { const svg = document.createElementNS(SVG, 'svg'), p = document.createElementNS(SVG, 'path'); svg.setAttribute('viewBox', size); svg.setAttribute('aria-hidden', 'true'); p.setAttribute('d', path); svg.append(p); return svg; }
  // A card on the field is declared: the view draws its own activation (own-duel.js; user, 2026-11-26: the look from before this
  // file). Here a monster's standing figure lifts with it, for as long as the card swells, and a Spell or Trap lifts its cut-out a
  // little (`declare`). Always false: the swell and the sweep are still the view's.
  function activate(node, info) {
    root = node?.closest?.('.dblite-own') || root;
    if (!view() || still() || !open(info)) return false;
    if (spellTrap(info)) { try { declare(node, info); } catch {} return false; }
    const fig = standing.get(info.key), S = fig?.state === 'rest' ? pace() : 0;
    if (S) track(fig, play(fig.body, [[0, { translate: '0 0' }, 'ease-in-out'], [168, { translate: '0 -6px' }], [360, { translate: '0 -6px' }, 'ease-in-out'], [600, { translate: '0 0' }]], 600, S, 0, 'none'));
    return false;
  }
  // Once, at a moment of its own (Full show): it leans to one side and back.
  const strong = () => now().show === 'full';
  function sway(fig, S, delay = 0) { if (strong() && S && fig?.state === 'rest') track(fig, play(fig.body, [[0, { rotate: '0deg' }, IO], [70, { rotate: '3deg' }, IO], [150, { rotate: '-2deg' }, IO], [220, { rotate: '0deg' }]], 220, S, delay, 'none')); }
  // A player's turn starts.
  function turnStart(player) { if (still() || document.hidden || !strong()) return; const S = pace(false); [...standing.values()].filter(f => f.info.player === player && f.state === 'rest').slice(0, 5).forEach((f, i) => sway(f, S, i * 40)); }
  function target(node, info) {
    const fig = info && standing.get(info.key), S = !still() && fig?.state === 'rest' ? pace(false) : 0;
    if (S) track(fig, play(fig.body, [[0, { scale: '1' }, IO], [100, { scale: '1.036' }, IO], [200, { scale: '1' }]], 200, S, 0, 'none'));
    sway(fig, S);
  }
  // The 3D table was turned: standing figures go on facing the player.
  function turned(going) {
    const figs = [...standing.values()].filter(fig => fig.s.v === 'space' && fig.state === 'rest');
    if (!going) { for (const fig of figs) fig.p = poses(fig.s, fig.f); clearAll(figs); }
    for (const fig of figs) rest(fig);
  }

  // ---------- The pointer: input wins, figures yield ----------
  const figAt = node => { const cell = node?.closest?.('.od-board .od-cell'); return cell ? [...standing.values()].find(f => f.s.cell === cell || f.zone === cell.dataset.spot) : null; };
  document.addEventListener('pointerdown', event => { const fig = standing.size ? figAt(event.target) : null; if (fig) finish(fig); }, { capture: true, passive: true });
  function yieldTo(fig, on) {
    if (fig.ducked === on || !fig.ducked && !on || fig.state !== 'rest' && !(fig.s.boss && fig.state === 'rising')) return;
    fig.ducked = on; try { fig.duck?.cancel(); } catch {} fig.duck = null;
    if (still()) { fig.body.style.opacity = on ? '.25' : '1'; return; }
    const low = { opacity: 0.25, scale: '.9' }, high = { opacity: 1, scale: '1' };
    fig.duck = fig.body.animate?.(on ? [high, low] : [low, high], { duration: on ? 90 : 160, easing: OUT, fill: on ? 'forwards' : 'none' });
  }
  let over = null, ducked = false, duckTimer = 0, movedAt = 0;
  document.addEventListener('pointermove', event => {
    pointer = { x: event.clientX, y: event.clientY };
    if (!standing.size || event.timeStamp - movedAt < 40) return;
    movedAt = event.timeStamp;
    if (event.buttons > 0 && document.querySelector('.dblite-own-ghost,.od-card.dragging')) { clearTimeout(duckTimer); duckTimer = 0; ducked = true; for (const fig of standing.values()) yieldTo(fig, fig.s.cell.matches('.lit,.hot') || near(fig, event)); return; }
    if (ducked) { duckTimer ||= setTimeout(() => { duckTimer = 0; ducked = false; for (const fig of standing.values()) yieldTo(fig, false); }, 160); return; }
    for (const fig of standing.values()) yieldTo(fig, near(fig, event));
    const fig = event.pointerType === 'touch' || still() ? null : figAt(event.target) || null;
    if (fig === over) return;
    if (over?.hover) { try { over.hover.cancel(); } catch {} over.hover = null; }
    if (fig?.state === 'rest' && !fig.ducked) fig.hover = fig.body.animate?.([{ translate: '0 0' }, { translate: '0 -4px' }], { duration: 90, easing: OUT, fill: 'forwards' });
    over = fig;
  }, { passive: true });
  // Where it passes its own zone, and the 40 px over it: what is there can be seen and reached.
  function near(fig, event) {
    if (fig.s.v !== 'flat' || figAt(event.target) === fig || !layer) return false;
    const host = layer.getBoundingClientRect(), p = fig.p[fig.state === 'rising' ? 1 : 2], x = event.clientX - host.left, y = event.clientY - host.top, top = fig.s.y + fig.s.h / 2 + (fig.f.top - 0.5) * fig.s.h * p[1] - p[0] * fig.s.ch;
    return top < fig.s.cellBox.y - 1 && x > fig.s.x && x < fig.s.x + fig.s.w && y > top - 40 && y < fig.s.cellBox.y;
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) return; for (const fig of [...standing.values()]) if (fig.state === 'rising') { if (mode() === 'standing') settleAt(fig); else drop(fig); } for (const n of [...marks]) clearMark(n); });
  window.addEventListener('dblite-low-power', () => {
    shows.clear();
    for (const stop of activePreviews) stop();
    refresh();
  });

  // ---------- Show level, and the settings behind it ----------
  function tellWatch() { try { window.DBLiteWatch?.setLevel?.(set.watcher); } catch {} try { window.DBLiteWatch?.setRecap?.(set.recap); } catch {} }
  function refresh() {
    for (const fig of [...standing.values()]) drop(fig);
    for (const n of [...marks]) clearMark(n);
    first = true; known = new Map(); window.DBLiteOwnDuel?.redraw?.(true); window.DBLiteAppearance?.redraw?.();
  }
  function change(patch) {
    trial = null; set = clean({ ...set, ...patch }); mine.chosen = true;
    if ('rise' in patch) mine.hand = set.rise === 'standing';
    save(); if ('watcher' in patch || 'recap' in patch) tellWatch(); refresh();
  }
  let gl = null;
  const webgl = () => { try { gl ??= !!document.createElement('canvas').getContext('webgl'); } catch { gl = false; } return gl; };
  // Full show needs the 3D table; where there is none it is Vivid.
  const tableless = () => { const r = L?.root?.(); return !window.DBLiteSpace || r?.dataset.layout === 'db' || !roomy(r?.dataset.mode || 'wide') || !webgl(); };
  const FULL = { on: true, table: 'walnut', tilt: 24, moves: 'full' };
  const onFull = () => { const t = window.DBLiteSpace?.get?.(); return !!t && Object.entries(FULL).every(([k, v]) => t[k] === v); };
  const guess = on => { config.effectGuess = on === true; window.postMessage({ type: 'DBLITE_QUICK', effectGuess: on === true }, location.origin); };
  let tableTimer = 0;
  function choose(name, reset = false) {
    if (!Object.hasOwn(LEVELS, name)) return;
    const D = window.DBLiteSpace; trial = null;
    // The 3D table is switched after the choice itself has been drawn (its first build is a long task of space.js: 270 ms seen on a
    // fresh page), so the pressed tile and the menu answer at once.
    // One timer for both ways: a quicker choice replaces the one still waiting (review #14: Full, Calm, Full within 30 ms, then Calm
    // left the 3D table on).
    const later = fn => { clearTimeout(tableTimer); tableTimer = setTimeout(() => { tableTimer = 0; try { fn(); } catch {} }, 30); };
    if (name === 'full' && D && webgl()) {
      // The table as it was is kept until a restoration has really run, so Full again in between still knows it.
      if (!mine.before && !onFull()) { const { on, table: kind, tilt, moves } = D.get(); mine.before = { on, table: kind, tilt, moves }; }
      if (mine.before || tableTimer) later(() => { if (set.show === 'full' && !onFull()) D.use({ ...D.get(), ...FULL }); });
    }
    // Back from Full show: the table as it was before it, unless it was changed since.
    else if (name !== 'full' && mine.before) { const back = mine.before; later(() => { if (set.show === 'full' || mine.before !== back) return; if (onFull()) D?.use({ ...D.get(), ...back }); mine.before = null; }); }
    // Guess which effect is the player's own setting, no longer switched by the show level (a player's review, 2026-11-27).
    set = clean({ ...(reset ? {} : set), show: name, ...LEVELS[name] }); mine.hand = false; mine.chosen = true; save(); tellMenu();
    tellWatch(); refresh();
  }
  const changed = () => { const d = LEVELS[set.show]; return Object.keys(d).some(k => set[k] !== d[k]) || !set.opp || set.size !== 100 || !set.attribute || set.speed !== 'normal' || set.lift !== 'medium' || set.colour !== 'attribute' || set.oppWay !== 'face' || set.show === 'full' && !tableless() && !onFull(); };
  // What a preset file may carry.
  const toShare = () => { const { show, ...motion } = set; return mine.chosen && (show !== 'calm' || JSON.stringify(set) !== JSON.stringify(clean(null))) ? { show, motion } : null; };
  const tryMotion = v => { if (!v && !trial) return; trial = v ? clean(v) : null; refresh(); };
  function use(v) { trial = null; set = clean(v); mine.chosen = true; mine.hand = false; save(); tellMenu(); tellWatch(); refresh(); }
  // The toolbar menu's Calm and Easy on the eyes are Calm here too.
  function follow() {
    const motion = word(config.motion, ['lively', 'calm', 'comfort'], ''), was = mine.motion; if (!motion || motion === was) return;
    mine.motion = motion;
    if (motion !== 'lively' && mine.chosen && set.show !== 'calm') choose('calm'); else save();
  }
  window.addEventListener('message', event => { if (event.source !== window || event.data?.type !== 'DBLITE_SETTINGS') return; config = { ...config, ...event.data.settings }; follow(); if (still()) for (const n of [...marks]) clearMark(n); });
  addEventListener('storage', event => { if (event.key === KEY) { read(event.newValue); refresh(); } });
  follow();
  function seen() { if (!mine.seen) { mine.seen = true; save(); } document.querySelectorAll('.od-custdot').forEach(n => n.classList.remove('od-custdot')); }
  window.DBLiteCast = { summon, leave, attack, sync, activate, target, turned, maskFor, warm, preview, previewMask, get: () => clean(set), set: change, use, choose, changed, tryMotion, toShare, clean, levels: () => Object.keys(LEVELS), tableless, webgl, guess, guessing: () => config.effectGuess === true, seen, isNew: () => !mine.seen, dress, drawn, strong, turn: turnStart, speed: () => SPEED[now().speed], busy: () => ({ figures: standing.size, rises, marks: marks.size, rings: rings.length }) };
})();
