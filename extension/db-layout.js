// The DuelingBook look of Spellspeed's duel view (user, 2026-11-27: "The layout we should recreate is not Spell Speed DB, it's DB DB ...
// everything is redrawn by us, so it looks perfect"). Design: docs/spellspeed-own-duel-layout.md, "Two looks". Off unless chosen
// (Customize → Layout, `dblite-own-layout` = db); comes with the option `looks`.
// Our view covers the page; DuelingBook's own screen keeps running the duel underneath, hidden. Its surroundings (field outlines,
// phases, Life Points, avatars, chat, buttons, pile counts) are our live copies of its own nodes (db-mirror.js), styled by its own
// stylesheet, and their clicks reach it. Cards, the hand, menus and lists are Spellspeed's (drag and drop, motion, speed), laid where
// DuelingBook lays its own: its zones from its player objects, its hand by its own rule, all in its 1024 × 640 units on a stage
// placed as DuelingBook places its own (scaled to the window, centred, at the top).
// Not on a phone browser. Replays too since 2026-12-02 (above Spellspeed's timeline bar; own-duel.js replayDbParts draws the replay's
// Life Points, phase, TURN light and chat over the copies of DuelingBook's paused replay page). Between games (Rock-Paper-Scissors,
// first or second, siding) and in DuelingBook's boxes the own view's screens and dialogs show, in Spellspeed's style for now.
(() => {
  'use strict';
  if (window.DBLiteDbLayout) return;
  const KEY = 'dblite-own-layout', RATIO = 1185 / 813, CARD = 59.4, ZONE = 92, PILE_FRAME = 68, WIDTH = 1024, HEIGHT = 640;
  // DuelingBook's hand (its organizeHand, client v939): cards 100 × 145 centred on y 603 (so they hang below its stage), up to five
  // 100 apart around x 485, more spread from 272 to 704; the opponent's the other way round, on y -21. A hovered card rises 30 there, 18
  // here (user, 2026-11-28: a little less), and stays up while its menu is open (own-duel.js, .od-held).
  const HAND_W = 100, HAND_H = 145, HAND_Y = 603, OPP_HAND_Y = -21, RAISE = 18;
  const TABLE_BEFORE = 'spellspeed-table-before-dblook';
  const WATCH_GAP = 8;
  const NIGHT_KEY = 'spellspeed-dblook-night';
  const nightOn = () => { try { return localStorage.getItem(NIGHT_KEY) === 'on'; } catch { return false; } };
  // On the view's root (its copies, Solo buttons, lists, boxes) and on the page (the menus open on the body).
  function markNight(root, on) {
    const html = document.documentElement.classList;
    if (html.contains('dblite-own-dbnight') !== on) html.toggle('dblite-own-dbnight', on);
    if (!root) return;
    if (on && root.dataset.dbNight !== '') root.dataset.dbNight = '';
    else if (!on && 'dbNight' in root.dataset) delete root.dataset.dbNight;
  }
  let chosen = '', style = null, rootNow = null, sheet = '', key = '', host = null, made = '';
  // This tab drew the look (and so may give the saved table back): another tab's siding or first-player screen called off() and used up
  // the table this one saved (audit A #9).
  let drew = false;
  let fin = null; // the card panel's picture in its finish (finishShow, below)
  try { chosen = localStorage.getItem(KEY) === 'db' ? 'db' : ''; } catch {}
  const number = v => typeof v === 'number' && Number.isFinite(v) && v !== 0;
  const point = (p, x, y) => number(p?.[x]) && number(p?.[y]) ? [p[x], p[y]] : null;
  // Centres of our spots in DuelingBook's units, from its players; null when it has none (then our own layout stays).
  // The board DuelingBook draws (rules.js duelBoard; without it, as before: links) and what it has.
  const boardKind = (w = window) => window.DBLiteRules?.duelBoard?.(w) || 'links';
  const shapeOf = kind => window.DBLiteRules?.boardShape?.(kind) || { zones: 5, emz: true, pendulum: 'st', skill: false, banished: true };
  function places(w = window) {
    const me = w.player1, opp = w.player2, out = {}, shape = shapeOf(boardKind(w));
    if (!me || !opp) return null;
    for (const [who, p] of [['me', me], ['opp', opp]]) {
      // Rush and Speed: 3 zones a side (DuelingBook's Speed set-up leaves m4X / m5X at the 5-zone board's numbers).
      for (let i = 1; i <= shape.zones; i++) { out[`${who}-m${i}`] = point(p, `m${i}X`, `m${i}Y`); out[`${who}-s${i}`] = point(p, `s${i}X`, `s${i}Y`); }
      out[`${who}-deck`] = point(p, 'deckX', 'deckY'); out[`${who}-extra`] = point(p, 'extraX', 'extraY'); out[`${who}-grave`] = point(p, 'graveX', 'graveY');
      out[`${who}-banished`] = point(p, 'banishedX', 'banishedY'); out[`${who}-f`] = point(p, 'fieldSpellX', 'fieldSpellY');
      // The Classic board's Pendulum Zones and a Speed Duel's Skill card, where DuelingBook puts them.
      if (shape.pendulum === 'apart') { out[`${who}-pl`] = point(p, 'pendulumLeftX', 'pendulumY'); out[`${who}-pr`] = point(p, 'pendulumRightX', 'pendulumY'); }
      if (shape.skill) out[`${who}-skill`] = point(p, 'skillCardX', 'skillCardY');
    }
    if (Object.values(out).some(v => !v)) return null;
    // The Extra Monster Zones stand on the columns of Zones 2 and 4, between the two Monster rows (only the links board has them).
    if (shape.emz) {
      const y = (out['me-m1'][1] + out['opp-m1'][1]) / 2;
      for (const who of ['me', 'opp']) { out[`${who}-ll`] = [out['me-m2'][0], y]; out[`${who}-lr`] = [out['me-m4'][0], y]; }
    }
    return out;
  }
  // DuelingBook's stage on the window, as DuelingBook places it: as large as fits, centred both ways (a tall window leaves room above,
  // measured 2026-11-27 at 1100 × 900, 960 × 900 and 900 × 1300).
  // The Android app (whole: true) leaves room for the whole hand under the field instead: DuelingBook's hand row hangs 35.5 units below
  // its stage (to y 675.5), so the stage is made as large as fits with the hand ending 2 px above the window's foot (round 9: lifting the
  // hand alone left it over the lower half of your Spell & Trap row on the phone, 869 x 400). The hand then starts 7 units under that row.
  const HAND_FOOT = HAND_Y + HAND_H / 2;
  function stage(W = innerWidth, H = innerHeight, whole = false) {
    if (!W || !H) return { waiting: true };
    const k = whole ? Math.min(W / WIDTH, H / HEIGHT, (H - 2) / HAND_FOOT) : Math.min(W / WIDTH, H / HEIGHT);
    const y = whole ? Math.min((H - HEIGHT * k) / 2, H - 2 - HAND_FOOT * k) : (H - HEIGHT * k) / 2;
    return k > 0.2 && k < 8 ? { x: (W - WIDTH * k) / 2, y, k } : null;
  }
  // The centres of a hand's cards in DuelingBook's units.
  function centres(n, opp = false) {
    const out = [];
    for (let i = 0; i < n; i++) out.push(n <= 5 ? 485 + (opp ? -1 : 1) * 100 * (i - (n - 1) / 2) : opp ? 704 - 432 * i / (n - 1) : 272 + 432 * i / (n - 1));
    return out;
  }
  const px = v => `${Math.round(v * 2) / 2}px`;
  // DuelingBook's choosable spots (#m1_select…: zone choice, attack targets): white dashes 2.2 x 7.8 along the zone's edge, eight a side
  // (its SVG, measured 2026-11-28), drawn exactly rather than as a dashed outline (Chrome's dashes are shorter, and round with the corners).
  function dashes(k) {
    // Its box is 93 wide, 0.8 right of the zone's centre (ours 92, centred): the dashes go on a layer half a unit out on each side, over the card in the zone.
    const own = 'html.dblite-own-dblook .dblite-own[data-look=db]', t = `${2.2 * k}px`, d = (93 / 8) * k, on = 7.8 * k, gap = (d - on) / 2;
    const run = deg => `repeating-linear-gradient(${deg}deg,transparent 0 ${gap}px,#fff ${gap}px ${gap + on}px,transparent ${gap + on}px ${d}px)`;
    return `${own} .od-cell.lit{outline:none!important}${own} .od-cell.lit::after{content:"";position:absolute;inset:${-0.5 * k}px;translate:${0.8 * k}px 0;z-index:4;pointer-events:none;opacity:1;animation:none;border-radius:0;box-shadow:none;background:${run(90)} 0 0/100% ${t} no-repeat,${run(90)} 0 100%/100% ${t} no-repeat,${run(180)} 0 0/${t} 100% no-repeat,${run(180)} 100% 0/${t} 100% no-repeat}`;
  }
  // The field's outlines and the player's theme colours on DuelingBook's board (user, 2026-11-29).
  // DuelingBook draws its outlines as two pictures over its whole stage, field_zones2.svg (the Monster and Spell & Trap rows, the Extra
  // Monster Zones, Field, GY and banished; its Pendulum gems in the outer Spell & Trap Zones) and field_decks2.svg (Deck and Extra Deck), in
  // its 1024 x 640 units, a 2.5 stroke with round corners (radius 6) in its gradients, the floors black at 30 % (the Decks' 20 %); these
  // boxes are read from those pictures (v939). "DuelingBook" with no theme: its pictures untouched. Otherwise our drawing of the same boxes
  // takes field_decks2's place (a picture of the whole stage too) and field_zones2 shows only its gems: "Soft" thin 1 px lines, light at
  // 35 % (the player's colours with a theme), rounded 4 px, a gap between neighbours; "Medium" 1.5 px with a brighter line; "None" the floors alone; "DuelingBook" with a
  // theme its strokes in the player's colour and the opponent's. A theme (a look the player picked; not DBuddy's, which dresses DuelingBook
  // its own way) also tints the board's background with the table colour (30 %, its hue only: the circuit keeps its light) and gives
  // each Life Points bar its player's colour, darker toward its white count on the right. Card pictures and text are never touched.
  const ZONES_KEY = 'spellspeed-dblook-zones', TABLE_ZONES_KEY = 'spellspeed-table-zones';
  const ZONE_STYLES = ['soft', 'medium', 'none'];
  function zoneStyle(look = 'db') {
    try {
      const value = localStorage.getItem(look === 'db' ? ZONES_KEY : TABLE_ZONES_KEY);
      if (ZONE_STYLES.includes(value)) return value;
    } catch {}
    return look === 'db' ? 'db' : 'theme';
  }
  const hex = v => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '');
  // [x, y, width, height, whose ('me' or 'opp'), floor opacity, a grid cell]
  const FIELD = (() => {
    const out = [], cell = 463 / 5;
    for (const [who, ys] of [['opp', [60, 152]], ['me', [339, 431]]]) for (const y of ys) for (let i = 0; i < 5; i++) out.push([288 + i * cell, y, cell, 92, who, 0.3, true]);
    out.push([381, 246, 91, 91, 'opp', 0.3], [567, 246, 91, 91, 'me', 0.3], [207, 246, 64, 91, 'opp', 0.3], [769, 246, 64, 91, 'me', 0.3],
      [221.5, 339, 64, 91, 'me', 0.3], [753.5, 339, 64, 91, 'me', 0.3], [221.5, 153, 64, 91, 'opp', 0.3], [753.5, 153, 64, 91, 'opp', 0.3],
      [207, 463.5, 64, 91, 'me', 0.2], [768, 463.5, 64, 91, 'me', 0.2], [207, 28.5, 64, 91, 'opp', 0.2], [768, 28.5, 64, 91, 'opp', 0.2]);
    return out;
  })();
  // DuelingBook's Pendulum gems in field_zones2 (S1 and S5 of each side), kept when its strokes give way to ours.
  const GEMS = [[332.7, 105.5], [705, 105.5], [332.7, 477.5], [705, 477.5]];
  function decoNow() {
    // Only a look the player picked (a tile, a look of their own): a field background's proposed theme, tried before any pick, is not
    // theirs (picked() reads the store, so only when a look is in use at all).
    const L = window.DBLiteLooks, cur = L?.current?.() || null, look = cur && L.picked?.() ? cur : null, style = zoneStyle(), c = look?.colours || {};
    const theme = look && hex(c.me) && hex(c.opp) && hex(c.table) ? { me: hex(c.me), opp: hex(c.opp), table: hex(c.table) } : null;
    return style === 'db' && !theme ? null : { style, theme };
  }
  const mix = (c, to, t) => `#${[1, 3, 5].map(i => Math.round(parseInt(c.slice(i, i + 2), 16) * (1 - t) + to * t).toString(16).padStart(2, '0')).join('')}`;
  const SVG = 'http://www.w3.org/2000/svg';
  // Every other board (Goat / Edison / Genesys, Classic, Speed, Rush): its boxes from DuelingBook's own numbers for it. Its pictures for
  // those boards (field_zones, field_zones1, 3 and 4 with field_decks, read 2026-11-30) draw a box around each of those centres: 91 x 91
  // for a Monster or Spell & Trap Zone, 64 x 91 for the rest (Field, GY, banished, Deck, Extra Deck, the Classic board's Pendulum Zones, a
  // Skill card), the Decks' floors at 20 %. The Classic board's Pendulum gems sit in its Pendulum Zones.
  function fieldOf(spots) {
    return Object.entries(spots).map(([spot, [x, y]]) => {
      const zone = /-[ms]\d$/.test(spot), w = zone ? 91 : 64;
      return [x - w / 2, y - 45.5, w, 91, spot.startsWith('opp-') ? 'opp' : 'me', /-(?:deck|extra)$/.test(spot) ? 0.2 : 0.3, zone];
    });
  }
  const gemsOf = spots => ['me-pl', 'me-pr', 'opp-pl', 'opp-pr'].filter(spot => spots[spot]).map(spot => spots[spot]);
  function fieldSvg(deco, k, field = FIELD, gemList = GEMS, drawGems = false) {
    const soft = deco.style === 'soft', medium = deco.style === 'medium', custom = soft || medium, lines = deco.style !== 'none', f = v => +v.toFixed(2);
    const native = deco.style === 'native', colour = who => native ? `url(#${who})` : (deco.theme ? deco.theme[who] : '#ffffff');
    const gradients = native ? [['opp', '#00b400', '#ff8f00'], ['me', '#ff0000', '#9900ff']].map(([id, a, b]) =>
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="207" x2="833"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`).join('') : '';
    // The floors as DuelingBook's, but not under its gems, whose own picture keeps the floor there.
    const floors = field.map(([x, y, w, h, , floor]) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="6" fill-opacity="${floor}"/>`).join('');
    const holes = drawGems ? '' : gemList.map(([x, y]) => `<rect x="${f(x - 27)}" y="${f(y - 21)}" width="54" height="42"/>`).join('');
    const gems = drawGems && lines ? gemList.map(([x, y]) => {
      const red = (x > WIDTH / 2) === (y > HEIGHT / 2), fill = red ? '#9a253a' : '#216088';
      return `<g transform="translate(${x} ${y})"><path d="M-21 0 0-15 21 0 0 15Z" fill="${fill}"/><path d="M-21 0 0-15-5 0Z" fill="#fff" opacity=".3"/><path d="M-5 0 21 0 0 15Z" fill="#000" opacity=".35"/></g>`;
    }).join('') : '';
    const strokes = lines ? field.map(([x, y, w, h, who, , grid]) => {
      const inset = custom ? (grid ? 3 : 1.5) : 0, r = custom ? 4 / k : 6;
      const width = custom ? `stroke-width="${medium ? 1.5 : 1}" vector-effect="non-scaling-stroke"` : 'stroke-width="2"';
      const opacity = medium ? (deco.theme ? 0.85 : 0.72) : soft ? (deco.theme ? 0.6 : 0.35) : 1;
      return `<rect x="${f(x + inset)}" y="${f(y + inset)}" width="${f(w - 2 * inset)}" height="${f(h - 2 * inset)}" rx="${f(r)}" stroke="${colour(who)}" stroke-opacity="${opacity}" ${width}/>`;
    }).join('') : '';
    return `<svg xmlns="${SVG}" width="1024" height="640" viewBox="0 0 1024 640" preserveAspectRatio="none"><defs>${gradients}</defs><mask id="g"><rect width="1024" height="640" fill="#fff"/><g fill="#000">${holes}</g></mask><g fill="#000" mask="url(#g)">${floors}</g><g fill="none">${strokes}</g>${gems}</svg>`;
  }
  // Replay state can be far ahead of the paused native page. Its frame can still be hidden or its image a 1px placeholder.
  // Paint one field at the model's stage coordinates. Upgrade the default outlines only once both matching SVGs have decoded.
  const replayImages = new Map(), replayBoards = { classic: '', goat: '1', links: '2', speed: '3', rush: '4' };
  function replayField(root, board, deco) {
    const variant = replayBoards[board], wanted = variant !== undefined && !deco ? board : '';
    if ((root.dataset.rpField || '') === wanted) return;
    root.style.removeProperty('--db-rp-field');
    if (!wanted) { delete root.dataset.rpField; return; }
    root.dataset.rpField = wanted;
    if (!replayImages.has(board)) {
      const base = 'https://images.duelingbook.com/svg/field_', urls = [`${base}zones${variant}.svg`, `${base}decks${variant ? '2' : ''}.svg`];
      replayImages.set(board, Promise.all(urls.map(url => new Promise(resolve => {
        const img = new Image();
        img.onload = () => resolve(img.naturalWidth > 1 && img.naturalHeight > 1);
        img.onerror = () => resolve(false);
        img.src = url;
      }))).then(ready => ready.every(Boolean) ? urls.map(url => `url("${url}")`).join(',') : ''));
    }
    replayImages.get(board).then(image => { if (image && root.dataset.rpField === board) root.style.setProperty('--db-rp-field', image); });
  }
  function replayFieldCss(own, at, board, spots, deco) {
    if (!board) return '';
    const fields = board === 'links' ? FIELD : fieldOf(Object.fromEntries(Object.entries(spots).filter(([spot]) => board !== 'rush' || !spot.endsWith('-banished'))));
    const fallback = fieldSvg(deco || { style: 'native' }, at.k, fields, board === 'links' ? GEMS : gemsOf(spots), true);
    const r = `${own}.od-rp`;
    return `${r}>.od-dbc :is([data-db-id^=duel_start],[data-db-id^=tp_start]).duel_frame{display:none!important}
      ${r} .od-stage::before{content:"";display:block;position:absolute;inset:auto;left:${at.x}px;top:${at.y}px;width:${WIDTH * at.k}px;height:${HEIGHT * at.k}px;pointer-events:none;border:0;box-shadow:none;background:transparent;background-image:var(--db-rp-field,url("data:image/svg+xml,${encodeURIComponent(fallback)}"));background-size:100% 100%;background-repeat:no-repeat;opacity:1;transform:none}`;
  }
  function fieldDeco(at, deco, links = true, spots = null) {
    if (!deco) return '';
    const own = 'html.dblite-own-dblook .dblite-own[data-look=db]>.od-dbc', k = at.k, out = [];
    // The links board: its measured boxes (FIELD, GEMS). Every other board: its boxes from its spots (fieldOf), its gems in its Pendulum Zones.
    const other = !links && spots, gemList = other ? gemsOf(spots) : GEMS;
    // Our outlines in the Decks picture's place; the zones picture cut down to its gems (none: nothing of it shows).
    const zonesURL = `data:image/svg+xml,${encodeURIComponent(fieldSvg(deco, k, other ? fieldOf(spots) : FIELD, gemList))}`;
    // (Both pictures lie on db-mirror.js's stage of 1024 x 640, zoomed to the window: their own sizes and this path are in its units.)
    const gems = gemList.map(([x, y]) => `M${x - 27} ${y - 21}h54v42h-54z`).join('');
    const cut = gems ? `clip-path:path("${gems}")` : 'clip-path:inset(50%)';
    if (links) out.push(`${own} img[data-db-id=field_decks2]{content:url("${zonesURL}")}${own} img[data-db-id=field_zones2]{${cut}}`);
    // Which of its pictures DuelingBook shows on the other boards (field_decks or field_decks2, field_zones / 1 / 3 / 4) is not assumed:
    // the one it shows carries our drawing, every zones picture keeps only its gems.
    else if (other) out.push(`${own} img:is([data-db-id=field_decks],[data-db-id=field_decks2]){content:url("${zonesURL}")}${own} img[data-db-id^=field_zones]{${cut}}`);
    const t = deco.theme;
    if (t) out.push(`${own} [data-db-id=greenlines]::after{content:"";position:absolute;inset:0;background:${t.table};mix-blend-mode:color;opacity:.3;pointer-events:none}`,
      `${own} [data-db-id=lifepoints1] .life_bar{background:linear-gradient(90deg,${t.me},${mix(t.me, 0, 0.55)})!important}${own} [data-db-id=lifepoints2] .life_bar{background:linear-gradient(90deg,${t.opp},${mix(t.opp, 0, 0.55)})!important}`);
    return out.join('\n');
  }
  // The phase buttons (user, 2026-11-29: "in our look make them not overlap, it doesn't look good"). DuelingBook's own are 56 units
  // round, two by two at its left offsets, top 247: DP over the opponent's banished, M1 / BP and M2 over the Extra Monster Zones, EP over
  // your banished (plain DuelingBook too, measured at 1584 wide). Ours: the same buttons drawn at 40 units (scaled, so its own style),
  // each pair centred in a free gap of the middle row (FIELD: 271-381, 472-567, 658-769), 4 apart, their centres on y 276, which keeps
  // them above its die, coin, Life Points box and End Turn (from y 307).
  const PHASE_D = 40, PHASE_Y = 276;
  function phaseButtons(own) {
    const gaps = [[271, 381, 'dp', 'sp'], [472, 567, 'm1', 'bp'], [658, 769, 'm2', 'ep']], half = (PHASE_D + 4) / 2, out = [];
    for (const [a, b, first, second] of gaps) {
      const c = (a + b) / 2;
      for (const [id, x] of [[first, c - half], [second, c + half]]) out.push(`${own}>.od-dbc .phase[data-db-id=${id}]{left:${x - 28}px!important;top:${PHASE_Y - 28}px!important}`);
    }
    return `${out.join('')}${own}>.od-dbc .phase[data-db-id]{scale:${+(PHASE_D / 56).toFixed(4)}}`;
  }
  // Spellspeed's + on your Deck (user, 2026-11-29: "on top of the deck we could still have the + button ... milling or banishing face-down X
  // cards"): its Deck actions wheel (Draw X, Mill X, Banish X, Banish X FD, View, Shuffle), shown while the pointer is over the Deck as in the
  // Spellspeed look (own-duel.js, always on touch screens); its Draw stays DuelingBook's own (its hover menu). Drawn as DuelingBook's .button
  // (gray 1 px edge, corners 4, its gradient, black), 18 units square at the Deck's top, clear of the count in its middle.
  function dock(k) {
    const own = 'html.dblite-own-dblook .dblite-own[data-look=db]', u = v => px(v * k);
    return `${own} .od-cell>.od-dock{left:50%;top:${u(4)};bottom:auto;translate:-50% 0;margin:0!important;gap:0;z-index:4}${own} .od-dock>.od-draw:not(.plus){display:none}
${own} .od-dock>.od-draw.plus{width:${u(18)};height:${u(18)};box-sizing:border-box;margin:0;padding:0;border:1px solid gray;border-radius:${u(4)};background:linear-gradient(0deg,#aaaaaa80,#ffffffb3);color:#000;font:bold ${u(13)}/${px(18 * k - 2)} Arial,sans-serif;text-align:center;text-shadow:none;box-shadow:none;cursor:pointer}
${own} .od-dock>.od-draw.plus:hover{background:linear-gradient(0deg,#bbbbbb99,#ffffffd9);color:#000}
html.dblite-dbuddy-theme${own.slice(4)} .od-dock>.od-draw.plus{background:var(--dbt-raised,#2b1b2e);border-color:var(--dbt-border,#47304b);color:var(--dbt-text,#fff)}`;
  }
  // Our card and pile menus drawn as DuelingBook's own card menu (#card_menu, measured on its page 2026-11-27, in its units): as wide
  // as the card, rows 14 high, no gap; each row its card_menu_btn_up.svg (white at 69 % with a white top edge); "Arial Rounded MT Bold"
  // 11, black, centred; pointer over #ff8484 and pressed #ff5353, both at 69 %. No title, no groups.
  function menus(at) {
    const m = 'html.dblite-own-dblook:not(.dblite-own-ssmenu) .od-menu.od-list', u = v => px(v * at.k);
    return `
${m}{background:none;border:0;border-radius:0;padding:0;box-shadow:none;gap:0;width:max-content;overflow-x:hidden;min-width:${u(59)};max-width:calc(100vw - 16px);font:${u(11)}/normal "Arial Rounded MT Bold",Arial,sans-serif;color:#000;text-align:center}
${m}.od-dbmenu{max-width:calc(100vw - 16px)}
${m} :is(.od-acts,.od-group,.od-act,.od-col){display:flex;flex-direction:column;flex-wrap:nowrap;gap:0}
${m} .od-btn{display:block;width:100%;box-sizing:border-box;min-height:${u(14)};height:auto;min-width:0;margin:0;padding:0;border:0;border-radius:${u(1.25)} ${u(1.25)} 0 0;background:#ffffffb0;box-shadow:inset 0 1px #ffffffa6;color:#000;font:inherit;line-height:${u(14)};font-variant-caps:normal;letter-spacing:normal;text-align:center;text-shadow:none;white-space:normal;overflow-wrap:anywhere;cursor:pointer}
${m} .od-btn:is(:hover,:focus-visible):not(:disabled){background:#ff8484b0;color:#000;outline:none}${m} .od-btn:active:not(:disabled){background:#ff5353b0}
${m} :is(.od-head,.od-hint){width:0;min-width:100%;box-sizing:border-box}${m} .od-head{justify-content:center;padding:${u(1)} ${u(4)} ${u(2)}}${m} .od-head b{font:inherit;font-size:${u(12)};color:#fff;text-shadow:0 0 2px #000}
${m} .od-gt{box-sizing:border-box;margin:0;padding:${u(3)} ${u(4)} ${u(1)};font:inherit;font-size:${u(9)};color:#fff;text-shadow:0 0 2px #000}
${m} .od-hint{margin:0;padding:${u(2)} ${u(4)};font:inherit;color:#fff;text-shadow:0 0 2px #000}
html.dblite-dbuddy-theme.dblite-own-dblook:not(.dblite-own-ssmenu) .od-menu.od-list .od-btn{background:var(--dbt-raised);box-shadow:inset 0 -1px var(--dbt-border);color:var(--dbt-text)}
html.dblite-dbuddy-theme.dblite-own-dblook:not(.dblite-own-ssmenu) .od-menu.od-list .od-btn:is(:hover,:focus-visible):not(:disabled){background:color-mix(in srgb,var(--dbt-accent) 50%,var(--dbt-raised));color:var(--dbt-text)}html.dblite-dbuddy-theme.dblite-own-dblook:not(.dblite-own-ssmenu) .od-menu.od-list .od-btn:active:not(:disabled){background:color-mix(in srgb,var(--dbt-accent) 70%,var(--dbt-raised))}`;
  }
  // DuelingBook's own list (#view, measured 2026-11-27): a green window (#006600, corners 12 12 5 5) at 220, 58, 599 × 280, its title in
  // white "Arial Rounded MT Bold" 20, a red X, a pane of white at 75 % from 7, 33 (585 × 240), cards 59.4 wide, 8 a row, 70.5 apart.
  function lists(at) {
    const own = 'html.dblite-own-dblook .dblite-own[data-look=db]', u = v => px(v * at.k), x = v => px(at.x + v * at.k), y = v => px(at.y + v * at.k);
    return `
${own} .od-stage>.od-viewer{position:fixed!important;inset:auto!important;left:${x(220)}!important;top:${y(58)}!important;width:${u(599)};height:${u(280)};box-sizing:border-box;padding:${u(33)} ${u(7)} ${u(7)};border:0;border-radius:${u(12)} ${u(12)} ${u(5)} ${u(5)};background:#006600;box-shadow:none;z-index:15}
${own} .od-viewer-head{position:absolute;left:0;top:0;right:0;height:${u(33)};padding:0 ${u(6)};border:0;gap:${u(6)};justify-content:flex-end}
${own} .od-viewer-head .t{position:absolute;left:${u(9)};right:${u(40)};top:${u(4)};text-align:center;font:${u(20)}/${u(23)} "Arial Rounded MT Bold",Arial,sans-serif;color:#fff;font-variant-caps:normal;letter-spacing:normal;pointer-events:none;white-space:nowrap;overflow:hidden}
${own} .od-viewer-head .od-btn:not([data-act=close-viewer]){position:relative;height:${u(20)};min-height:0;padding:0 ${u(6)};font:${u(11)} Arial,sans-serif;color:#000;background:linear-gradient(0deg,#aaaaaa80,#ffffffb3);border:1px solid gray;border-radius:${u(4)};letter-spacing:normal;font-variant-caps:normal}
${own} .od-viewer-head [data-act=close-viewer]{position:relative;width:${u(25)};height:${u(25)};min-width:0;min-height:0;padding:0;border:0;background:url("https://images.duelingbook.com/svg/exit_btn_up.svg") center/100% no-repeat;font-size:0;color:transparent}
${own} .od-viewer-head [data-act=close-viewer]:hover{background-image:url("https://images.duelingbook.com/svg/exit_btn_over.svg")}
${own} .od-viewer-head .od-hint{display:none}
${own}:not(.peek):not(.drag-viewer) .od-stage>.od-viewer:not(.aside){opacity:var(--od-alpha,1)}
${own} .od-viewer-head{cursor:move;touch-action:none}${own} .od-viewer-head .od-alpha{position:relative;width:${u(64)};height:${u(14)};margin:0;accent-color:#9fe09f;cursor:pointer}
${own} .od-viewer-grid{background:#ffffffbf;padding:${u(12)} ${u(5)} ${u(10)} ${u(10)};gap:${u(10)} ${u(11.1)};justify-content:start;grid-template-columns:repeat(8,var(--vw))}
html.dblite-dbuddy-theme.dblite-own-dblook .dblite-own[data-look=db] .od-stage>.od-viewer{background:var(--dbt-raised,#006600)}html.dblite-dbuddy-theme.dblite-own-dblook .dblite-own[data-look=db] .od-viewer-head .t{color:var(--dbt-text,#fff)}
html.dblite-dbuddy-theme.dblite-own-dblook .dblite-own[data-look=db] .od-viewer-grid{background:color-mix(in srgb,var(--dbt-surface,#fff) 55%,transparent)}`;
  }
  // DuelingBook's own boxes (#msg, #confirm, #input, #combo; measured 2026-11-29 at 1584 x 805 and 944 x 445, the same in its units): a
  // 600 x 300 msg_background.svg centred on its stage at 212, 170, no dimming around it (it covered the hand and the piles); the title in
  // white "Arial Rounded MT Bold" 36 at 71, 17.5 (458 wide), the text 25 at 71, 81; the buttons its own pictures, 153.4 x 78.7 (Cancel
  // 235), centred on y 211.5, 20.6 apart (15 with a text field), Yes and OK first; the field 450 x 35.8 at 74.7, 141.5. Our answers stay ours.
  function dialogs(at) {
    const m = 'html.dblite-own-dblook .dblite-own[data-look=db]>.od-modal', u = v => px(v * at.k), x = v => px(at.x + v * at.k), y = v => px(at.y + v * at.k);
    // Its own pictures, each address written out (network-allowlist.test.cjs proves every address statically).
    const PICS = {
      ok: ['url("https://images.duelingbook.com/svg/ok_btn_up.svg")', 'url("https://images.duelingbook.com/svg/ok_btn_over.svg")', 'url("https://images.duelingbook.com/svg/ok_btn_down.svg")'],
      yes: ['url("https://images.duelingbook.com/svg/yes_btn_up.svg")', 'url("https://images.duelingbook.com/svg/yes_btn_over.svg")', 'url("https://images.duelingbook.com/svg/yes_btn_down.svg")'],
      no: ['url("https://images.duelingbook.com/svg/no_btn_up.svg")', 'url("https://images.duelingbook.com/svg/no_btn_over.svg")', 'url("https://images.duelingbook.com/svg/no_btn_down.svg")'],
      cancel: ['url("https://images.duelingbook.com/svg/cancel_btn_up.svg")', 'url("https://images.duelingbook.com/svg/cancel_btn_over.svg")', 'url("https://images.duelingbook.com/svg/cancel_btn_down.svg")']
    };
    const pic = (answer, w) => { const [up, over, down] = PICS[answer]; return `${m} .od-row>.od-btn[data-answer=${answer}]{width:${u(w)};background:${up} center/100% 100% no-repeat!important}${m} .od-row>.od-btn[data-answer=${answer}]:is(:hover,:focus-visible){background-image:${over}!important}${m} .od-row>.od-btn[data-answer=${answer}]:active{background-image:${down}!important}`; };
    return `
${m}{background:none;display:block}
${m}>.od-dlg{position:fixed;left:${x(212)};top:${y(170)};width:${u(600)};height:${u(300)};max-height:none;box-sizing:border-box;display:block;overflow:visible;gap:0;padding:0;border:0;border-radius:0;box-shadow:none;background:url("https://images.duelingbook.com/svg/msg_background.svg") center/100% 100% no-repeat;color:#fff;font:${u(25)}/1.15 "Arial Rounded MT Bold",Arial,sans-serif}
${m} h2{position:absolute;left:${u(71)};top:${u(17.5)};width:${u(458)};height:${u(42)};margin:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;text-align:center;font:${u(36)}/${u(42)} "Arial Rounded MT Bold",Arial,sans-serif;color:#fff}
${m} p{position:absolute;left:${u(71)};top:${u(81)};width:${u(458)};height:${u(130)};margin:0;overflow:auto;font:inherit;color:#fff}
${m}[data-dialog=input] p,${m}[data-dialog=combo] p{height:${u(60)}}
${m} .od-row{position:absolute;left:0;right:0;top:${u(211.5)};height:${u(78.7)};display:flex;flex-wrap:nowrap;justify-content:center;gap:${u(20.6)}}
${m}:is([data-dialog=input],[data-dialog=combo]) .od-row{gap:${u(15)}}
${m} .od-row>.od-btn{flex:none;height:${u(78.7)};min-height:0;min-width:0;margin:0;padding:0;border:0!important;border-radius:0;box-shadow:none!important;font-size:0!important;color:transparent!important;cursor:pointer;outline:none}
${pic('ok', 153.4)}${pic('yes', 153.4)}${pic('no', 153.4)}${pic('cancel', 235)}
${m} .od-row>.od-btn:is([data-answer=ok],[data-answer=yes]){order:-1}
${m} input{position:absolute;left:${u(74.7)};top:${u(141.5)};width:${u(450)}!important;height:${u(35.8)};box-sizing:border-box;padding:0 ${u(3)};background:#fff!important;border:2px inset #767676!important;border-radius:0;color:#000!important;font:${u(25)}/${u(28)} "Arial Rounded MT Bold",Arial,sans-serif}
${m} .choices{position:absolute;left:${u(74.7)};top:${u(141.5)};width:${u(450)};max-height:${u(64)};overflow:auto;display:flex;flex-wrap:wrap;gap:${u(3)}}
${m} .choices>.od-mi{min-height:0;height:${u(30)};padding:0 ${u(8)};border:1px solid gray;border-radius:${u(3)};background:linear-gradient(0deg,#aaa,#fff);color:#000;font:${u(16)} Arial,sans-serif}
${m} .choices>.od-mi.on{background:linear-gradient(0deg,#ff8484,#fff)}`;
  }
  // Night mode (night() below): DuelingBook's white and light-grey surfaces of this look dark; its cards, pictures, field, Life Points
  // bars and avatars as they are. Each rule needs the look's class and the night class (on the page: the menus open on the body), so
  // nothing reaches the Spellspeed look or DuelingBook's own screen. Text #e6e8ee on #1d2027 is about 13:1, #a9b0bf 7:1, #6fb3ff 7.5:1.
  // DuelingBook writes chat names as <font color="#FF0000|#0000FF|#000000"> (its client, v939), and the replay's chat (own-duel.js replayDbParts, black text, #555555 for watchers) the same: lighter here
  // (#ff7a7a 6:1, #7ab8ff 8:1). Its lines without a name (the match score "(0-0-0)") are #777777 (3.6:1 here): the muted grey; its
  // purple #660099 and black written as an inline style (watchers, likes) too.
  // Its OK and Cancel pictures are grey with black words: inverted, as dark buttons; Yes and No keep their colours.
  function nightCss(at) {
    // A DBuddy theme wins over Night (user, 2026-12-02): the night rules stand aside while one is on.
    const h = 'html.dblite-own-dbnight.dblite-own-dblook:not(.dblite-dbuddy-theme)', n = `${h} .dblite-own[data-look=db][data-db-night]`, c = `${n}>.od-dbc`;
    const m = `${h}:not(.dblite-own-ssmenu) .od-menu.od-list`;
    return `
${h}{--dbn-panel:#1d2027;--dbn-raised:#2a2f3a;--dbn-border:#3a4150;--dbn-text:#e6e8ee;--dbn-muted:#a9b0bf;--dbn-link:#6fb3ff;--dbn-hover:#343b4a;--dbn-sel:#3d4a63}
${c}{color-scheme:dark}
${c} :is([data-db-id=watchers],.textarea,.cout_txt,.textinput,.scrollpane,.list,.users,textarea,input:not([type=checkbox]):not([type=radio]),select){background-color:var(--dbn-panel)!important;background-image:none!important;color:var(--dbn-text)!important;border-color:var(--dbn-border)!important}
${c} :is(.button,.button.proxy,[data-db-id$=_btn].button){background:var(--dbn-raised)!important;border-color:var(--dbn-border)!important;color:var(--dbn-text)!important;text-shadow:none!important}
${c} .button:hover{background:var(--dbn-hover)!important}
${c} .dblite-card-ref,${c} .dblite-card-ref:hover{color:var(--dbn-link)!important}
${n}>.od-rpchat{color:var(--dbn-text)}
${n}>:is(.od-dbc,.od-rpchat) font:is([color="#FF0000" i],[color=red i]){color:#ff7a7a}${n}>:is(.od-dbc,.od-rpchat) font:is([color="#0000FF" i],[color=blue i]){color:#7ab8ff}
${n}>:is(.od-dbc,.od-rpchat) font:is([color="#000000" i],[color=black i]){color:var(--dbn-text)}${n}>:is(.od-dbc,.od-rpchat) font:is([color="#555555" i],[color="#777777" i]){color:var(--dbn-muted)}
${n}>:is(.od-dbc,.od-rpchat) font[color="#660099" i]{color:#c38bff}
${c} :is(.cout_txt,[data-db-id=watchers],.textarea) :is([style*="color:#000000" i],[style*="color: #000000" i],[style*="color:black" i],[style*="color: black" i],[style*="color: rgb(0, 0, 0)"]){color:var(--dbn-text)!important}
${c} :is(.cout_txt,[data-db-id=watchers],.textarea) [style*="#660099" i]{color:#c38bff!important}
${n}>.od-modal .od-row>.od-btn:is([data-answer=ok],[data-answer=cancel]){filter:invert(1) hue-rotate(180deg) brightness(1.15)}
${c} .os-scrollbar .os-scrollbar-track{background-color:#ffffff12!important}${c} .os-scrollbar .os-scrollbar-handle{background:#5a6274!important}
${n} :is(.od-dbtools,.od-dbsolo)>button,${n}>.od-dbsolo button,${n}>.od-dbquick,${n} .od-dock>.od-draw.plus,${n} .od-viewer-head .od-btn:not([data-act=close-viewer]){background:var(--dbn-raised)!important;border-color:var(--dbn-border)!important;color:var(--dbn-text)!important}
${n} :is(.od-dbtools,.od-dbsolo)>button:hover,${n}>.od-dbsolo button:hover:not(:disabled),${n}>.od-dbquick:hover,${n} .od-dock>.od-draw.plus:hover{background:var(--dbn-hover)!important}
${n} .od-viewer-grid{background:#1d2027e6}
${n}>.od-modal input{background:var(--dbn-panel)!important;border-color:var(--dbn-border)!important;color:var(--dbn-text)!important}
${n}>.od-modal .choices>.od-mi{background:var(--dbn-raised);border-color:var(--dbn-border);color:var(--dbn-text)}${n}>.od-modal .choices>.od-mi.on{background:var(--dbn-sel)}
${m} .od-btn{background:#2a2f3ae6;box-shadow:inset 0 1px #ffffff14,inset 0 -1px var(--dbn-border);color:var(--dbn-text)}
${m} .od-btn:is(:hover,:focus-visible):not(:disabled){background:var(--dbn-hover);color:#fff}${m} .od-btn:active:not(:disabled){background:var(--dbn-sel)}
${m} .od-btn:disabled{color:var(--dbn-muted)}
${n},${h} .od-menu{scrollbar-color:#4a5266 transparent}${c} :is(.textarea,.cout_txt,.scrollpane,textarea),${n} .od-viewer-grid,${h} .od-menu{scrollbar-width:thin}`;
  }
  // (Above: with a DBuddy theme on, our menus and lists take its colours as it gives DuelingBook's own (its #card_menu buttons: --dbt-raised,
  // 50 % accent on hover, 70 % pressed, --dbt-text; #view: --dbt-raised, --dbt-surface at 55 %; read from DBuddy 2.2.3's rules).)
  const COUNT_IDS = { deck: 'cid', grave: 'cig', banished: 'cib', extra: 'cie' };
  function countSpot(spot) {
    const [who, kind] = spot.split('-'), e = document.getElementById(`${COUNT_IDS[kind]}${who === 'me' ? 1 : 2}_txt`);
    const l = parseFloat(e?.style.left), tp = parseFloat(e?.style.top);
    return Number.isFinite(l) && Number.isFinite(tp) ? [l, tp] : null;
  }
  // Card names in DuelingBook's card text and log (content.js's .dblite-card-ref): no italic here, a dotted underline, a muted blue that
  // reads on its white panels (DBuddy's accent on its themes); the full log's chat lines upright too (user, 2026-11-29: the italic
  // "doesn't look right" in this look).
  function css(at, spots, hand, deco = null, replayBoard = '') {
    const own = 'html.dblite-own-dblook .dblite-own[data-look=db]', cells = [], k = at.k;
    // The links board (its Extra Monster Zones placed): our phase buttons. Every other board keeps DuelingBook's own (its
    // setupDuelField* puts its phase buttons in one row between the banished piles there, none overlapping).
    const links = !!spots['me-ll'];
    // DuelingBook's Life Points field: its setupDuelFieldLinks puts it at 501 (25 wide), every other board's setupDuelField at 523 (31
    // wide, read live on the Goat board); its white box (.textinput) goes with it (seen live 2026-11-30: on the Classic board the copy's box stood at 497, over "LP:").
    const life = links ? [501, 25] : [523, 31];
    for (const [spot, [x, y]] of Object.entries(spots)) {
      const pile = /-(?:deck|extra|grave|banished)$/.test(spot), w = (pile ? CARD : ZONE) * k, h = (pile ? CARD * RATIO : ZONE) * k;
      // A pile as DuelingBook stacks it: each card 0.292 outward (right of the middle: right) and 0.102 toward its owner (measured, v939).
      // Unrounded: px() rounded both to 0 at 960 x 540 before the count multiplies them (audit A #15).
      const right = x > WIDTH / 2, down = !spot.startsWith('opp-'), ax = (0.292 * k).toFixed(3), ay = (0.102 * k).toFixed(3);
      const stack = pile ? `;--db-px:${right ? '' : '-'}${ax}px;--db-py:${down ? '' : '-'}${ay}px;--db-ax:${ax}px;--db-ay:${ay}px;--db-ex:${right ? 0 : 100}%;--db-ey:${down ? 0 : 100}%` : '';
      cells.push(`${own} .od-cell[data-spot="${spot}"]{left:${px(at.x + x * k - w / 2)}!important;top:${px(at.y + y * k - h / 2)}!important;width:${px(w)};height:${px(h)}${stack}}`);
      // The cards under the top one, as DuelingBook draws them (each a card): only their edges show, swept from the bottom card (the
      // cell) to the top one. The side band repeats the edge column of the picture, the top (or bottom) band its edge row; each is cut to
      // the slanted strip between the two cards (user, 2026-11-29: a second sleeve stood out under the top one).
      if (pile) {
        const same = right === down, dx = 'var(--db-dx)', dy = 'var(--db-dy)';
        cells.push(`${own} .od-cell[data-spot="${spot}"].sp-pile::before{${right ? 'left:0' : 'right:0'}!important;top:${down ? '0' : `calc(-1 * ${dy})`}!important;clip-path:${same ? `polygon(0 0,100% ${dy},100% 100%,0 calc(100% - ${dy}))` : `polygon(0 ${dy},100% 0,100% calc(100% - ${dy}),0 100%)`}!important}`);
        cells.push(`${own} .od-cell[data-spot="${spot}"].sp-pile::after{${down ? 'top:0' : 'bottom:0'}!important;left:${right ? '0' : `calc(-1 * ${dx})`}!important;clip-path:${same ? `polygon(0 0,calc(100% - ${dx}) 0,100% 100%,${dx} 100%)` : `polygon(${dx} 0,100% 0,calc(100% - ${dx}) 100%,0 100%)`}!important}`);
      }
      // The count where DuelingBook puts its own (#cid1_txt…, 59 x 27 at fixed stage spots: the Graveyard's sits 1.5 higher than the Deck's).
      const num = pile && countSpot(spot);
      if (num) cells.push(`${own} .od-cell[data-spot="${spot}"]>.od-count{left:${px((num[0] - x + CARD / 2) * k)};right:auto;width:${px(59 * k)};top:${px((num[1] - y + CARD * RATIO / 2) * k)}}`);
    }
    return `
${own}{display:block;padding:0;background:#000!important;pointer-events:auto;z-index:2147481000;overflow:hidden}
${own}>:is(.od-left,.od-log,.od-top,.od-bottom){display:none!important}${own}:not(.od-wdb)>.od-w{display:none!important}
${own}>.od-w{width:${at.drawerWidth}px}
${own}>.od-dbscene{position:absolute;inset:0;overflow:hidden;pointer-events:none}${own}>.od-dbscene>*{pointer-events:none!important}
${own}>.od-dbc{position:absolute;inset:0;overflow:hidden;font:12px Arial,sans-serif;color:#000}
${own}>.od-dbc :is(div,span,img,input,select,textarea,svg){position:absolute}
${own}>.od-dbc{line-height:normal;letter-spacing:normal;text-transform:none;font-variant:normal}${own}>.od-dbc,${own}>.od-dbc :where(:not([data-db-id=preview_txt] *)){box-sizing:content-box}
${own}>.od-dbc :is(input,textarea,select,button){box-sizing:revert}
${links ? phaseButtons(own) : ''}
${own}>.od-dbc [data-db-id=field_content]>[data-db-id=life_txt]{left:${life[0]}px!important;width:${life[1]}px!important}${own}>.od-dbc [data-db-id=field_content]>[data-db-id=life_txt]+.textinput{left:${life[0]}px!important}
${own}>.od-dbc .dblite-card-ref,${own}>.od-dbc .dblite-card-ref:hover{color:#4a6788!important;font-style:normal!important;text-decoration:underline dotted 1px!important;text-underline-offset:2px}${own}>.od-dbc .dblite-card-ref:hover{text-decoration-style:solid!important}
html.dblite-dbuddy-theme.dblite-own-dblook .dblite-own[data-look=db]>.od-dbc .dblite-card-ref,html.dblite-dbuddy-theme.dblite-own-dblook .dblite-own[data-look=db]>.od-dbc .dblite-card-ref:hover{color:var(--dbt-accent,#9fd3ff)!important}
${own} .od-fl.chat span{font-style:normal}
${own}>.od-dbc [data-db-id=preview_txt]>.os_viewport,${own}>.od-dbc [data-db-id=preview_txt] .dblite-preview-more{background-color:inherit!important}`
    // (Above: the Archetypes line under the card text keeps the colour content.js gave it on DuelingBook's own panel, which can be dark
    // there (Night, a DBuddy theme): on our copy of the panel it takes the copy's own colour, white or DBuddy's, through its scroll pane.)
    + `
${own}[data-feel] :is(.od-cell.pile,.od-btn,.od-draw):active{filter:none!important;scale:none!important}
${own}>.od-dbc>.dbm-stage>[data-db-id=duel]>:not([data-db-id^=tp_start]):not([data-db-id^=duel_start]):not([data-db-id=field]):not([data-db-id=field_spell_pic]):not([data-db-id^=ss_]):not(.preview),${own}>.od-dbc>.dbm-stage>:not([data-db-id=duel]):not([data-db-id=circuit_board]):not([data-db-id=circuit_cover]):not([data-db-id=greenlines]){z-index:2}
${own} .od-cell.pile:is(.opened,.looked){outline:none}
${own} .od-stage{position:fixed;inset:0;background:none!important;pointer-events:none;z-index:1}
${own} .od-stage::before{display:none}
${own} :is(canvas.od-fx,.od-util,.od-medal,.od-tcell,.od-life,.od-actions,.od-signal,.od-pop-signal,.od-zn,.od-cell.blank,.od-handtools,.od-eye){display:none!important}
${dock(k)}
html.dblite-own-dblook .od-quick{display:none!important}
${own} .od-board{display:block;position:absolute!important;left:0!important;top:0!important;width:0;height:0;margin:0;padding:0;border:0;background:none!important;box-shadow:none!important;transform:none!important}
${own} .od-cell{position:absolute;background:none!important;box-shadow:none!important;border:0!important;outline:none;border-radius:${px(3 * k)}}
${own} .od-cell.pile>.od-count{left:0;right:0;top:${px((CARD * RATIO / 2 - 15.5) * k)};bottom:auto;translate:none;margin:0;padding:0;border:0;border-radius:0;background:none;text-align:center;font:${px(23 * k)}/${px(27 * k)} "Arial Rounded MT Bold",Arial,sans-serif;color:#fff;text-shadow:0 0 ${px(3 * k)} #000;box-shadow:none;outline:0;pointer-events:none;z-index:3}
${own} .od-cell .od-fstat{left:calc(50% - ${px(40.25 * k)})!important;top:${px((ZONE / 2 + 21.5) * k)};bottom:auto;width:${px(80.5 * k)};translate:none!important;display:block;margin:0;padding:0;background:none;text-align:center;font:${px(16 * k)}/normal "Arial Rounded MT Bold",Arial,sans-serif;font-variant-numeric:normal;letter-spacing:normal;color:#fff;text-shadow:0 0 ${px(3 * k)} #000}
${own} .od-cell .od-fstat :is(b,i){font:inherit;opacity:1;margin:0}
${own} .od-cell[data-spot^=opp-] .od-fstat{top:${px((ZONE / 2 - 45.5) * k)}}
${dashes(k)}${own} .od-cell.hot{background:#6fe39a38!important}
/* Legal zones, by drag or by a menu's zone choice: a soft outline; the one under the pointer glows green (user, 2026-12-01: "the little green thing", not DuelingBook's dashes). DuelingBook's own screen keeps its dashes. */
${own} .od-cell.lit::after{background:#ffffff0f!important;border:${px(2 * k)} solid #ffffff5c;border-radius:${px(4 * k)};inset:${px(3 * k)};translate:none;transition:border-color .08s,background-color .08s,box-shadow .08s}
${own} .od-cell.hot{background:none!important}
html.dblite-own-dblook:has(.dblite-own[data-look=db].od-dragging .od-cell.lit.hot) .dblite-own-ghost{scale:.72!important;opacity:.92;transition:scale .08s,opacity .08s}
${own} .od-cell.lit.hot::after,${own}.od-choosing .od-cell.lit:hover::after{inset:${px(-8 * k)};border:${px(3 * k)} solid #8dffb4;border-radius:${px(6 * k)};background:#8dffb42e!important;box-shadow:0 0 ${px(16 * k)} #8dffb4b3,inset 0 0 ${px(14 * k)} #8dffb459}
${own} .od-hand{position:absolute!important;left:${hand.left}px!important;top:${hand.top}px!important;width:${px(WIDTH * k)};height:${px(HAND_H * k)};overflow:visible}
${own} .od-opphand{position:absolute!important;left:${at.x}px!important;top:${at.y}px!important;width:${px(WIDTH * k)};height:${px(HAND_H * k)};clip-path:none!important;overflow:visible}
${own}{--db-raise:${px(RAISE * k)}}
${own} :is(.od-hand,.od-opphand) .od-card,${own} .od-cell.pile>.od-card{border:0!important}
/* The hover rise is instant, as DuelingBook's own (its showMenu sets the card's top, no tween), so the rise is drawn whole in the first
   frame after the pointer reaches the card, whatever runs after that frame (the card panel, the menu). A 70 ms rise showed nothing in
   that frame, and its next frames waited for that work: 58 ms from the pointer to the first moved frame, 426 ms at 4x CPU; 8-13 and
   47-61 ms now (fix-hover 2026-12-02). */
${own}:not([data-mode=phone]) .od-hand>.od-card{transition-duration:.3s,0s,.12s}
${own}:not([data-mode=phone]) .od-hand .od-card:is(:hover,.od-held){translate:0 ${px(-RAISE * k)}!important;--od-lift:${px(RAISE * k)}}
${own}>:not(.od-figs),${own} .od-stage>:not(.od-board):not(.od-hand):not(.od-opphand):not(canvas),${own} .od-card,${own} .od-cell.pile,${own} .od-cell>*{pointer-events:auto}
${own}>.od-figs{pointer-events:none!important}
${own}>.od-stage,${own} .od-cell>:is(.od-lb,.od-used){pointer-events:none}
${own}.od-dragging :is(.od-cell,.od-hand,.od-opphand),${own}.od-choosing .od-cell,${own} .od-cell.lit{pointer-events:auto}
${own} .od-stage>:is(.od-arc,.od-viewer,.od-fan).aside,${own}.drag-viewer .od-stage>:is(.od-arc,.od-viewer,.od-fan),${own}.drag-viewer .od-stage>:is(.od-arc,.od-viewer,.od-fan) .od-card{pointer-events:none!important}
${own} .od-stage>.od-arc{background:rgb(10 16 36 / var(--od-alpha,.75));box-shadow:0 12px 28px #000b,0 0 0 1px #2e3960}
${own}>.dblite-look-editor{position:absolute!important;left:8px;top:8px;bottom:8px;width:min(300px,92vw);z-index:40}
${own}>.od-dbtools{position:fixed;display:flex;flex-direction:column;gap:6px;width:96px;z-index:30;pointer-events:auto}
${own}>.od-dbtools>button{box-sizing:border-box;height:26px;margin:0;padding:0 8px;border:1px solid gray;border-radius:4px;background:linear-gradient(0deg,#aaa,#fff);color:#000;font:12px Arial,sans-serif;text-align:left;white-space:nowrap;cursor:pointer}
${own}>.od-dbtools>button:hover{background:linear-gradient(0deg,#ccc,#fff)}${own}>.od-dbtools>button[hidden]{display:none}
${own}>.od-dbtools.narrow{flex-direction:row;width:auto;gap:2px}${own}>.od-dbtools.narrow>button{width:22px;height:22px;padding:0;font-size:0;text-align:center}${own}>.od-dbtools.narrow>button::before{content:attr(data-icon);font-size:13px;line-height:20px}
${own} .od-cell.sp-pile{--db-n:calc(var(--sp-n,1) - 1);--db-dx:calc(var(--db-n) * var(--db-ax,0px));--db-dy:calc(var(--db-n) * var(--db-ay,0px));--db-edge:var(--sp-pile-img,none)}
${own} .od-cell.sp-pile:is([data-spot$="-deck"],[data-spot$="-extra"]){--db-edge:var(--od-back,var(--sp-pile-img,none))}
${own} .od-cell.sp-pile::before,${own} .od-cell.sp-pile::after{content:""!important;display:block!important;position:absolute!important;inset:auto!important;transform:none!important;translate:none!important;border-radius:0!important;box-shadow:none!important;filter:none!important;opacity:1!important;animation:none!important;outline:0!important;pointer-events:none;z-index:0!important}
${own} .od-cell.sp-pile::before{width:var(--db-dx)!important;height:calc(100% + var(--db-dy))!important;background:var(--db-edge) var(--db-ex,0%) 0/10000% 100% no-repeat,var(--sp-pile-colour,#212427)!important}
${own} .od-cell.sp-pile::after{width:calc(100% + var(--db-dx))!important;height:var(--db-dy)!important;background:var(--db-edge) 0 var(--db-ey,0%)/100% 10000% no-repeat,var(--sp-pile-colour,#212427)!important}
${own} .od-cell.sp-pile>.od-card{left:calc(var(--db-n) * var(--db-px,0px))!important;top:calc(var(--db-n) * var(--db-py,0px))!important;z-index:1;outline:0!important;box-shadow:none!important;border-radius:0!important}
${menus(at)}
${lists(at)}
${dialogs(at)}
${soloCss(at)}
${nightCss(at)}
${fieldDeco(at, deco, links, spots)}
${replayFieldCss(own, at, replayBoard, spots, deco)}
${own}>.od-dbfinish{position:fixed;z-index:2;pointer-events:none;overflow:hidden}${own}>.od-dbfinish>.face{position:absolute;inset:0;overflow:hidden;border-radius:inherit;pointer-events:none}
${own}>.od-dbfinish>.face>.cardfront{position:absolute!important;left:0!important;top:0!important;width:813px!important;height:1185px!important;margin:0!important;transform-origin:0 0!important;scale:none!important;translate:none!important;opacity:1!important}
${own}>.od-dbfinish>.face>.cardfront :is(div,span,img){position:absolute;box-sizing:content-box}
${own}>.od-dbc [data-db-id=preview] .points,${own}>.od-dbfinish>.face>.cardfront .points{left:auto!important;bottom:auto!important;right:1.5%!important;top:1.5%!important;transform-origin:top right!important;transform:scale(.3)!important}
${cells.join('\n')}`;
  }
  // DuelingBook's surroundings, as our copies (db-mirror.js), behind our cards.
  function mirror(root, at) {
    const M = window.DBLiteDbMirror;
    if (!M) return;
    if (!host) { host = document.createElement('div'); host.className = 'od-dbc'; }
    if (host.parentNode !== root) { root.prepend(host); M.start(host, {}); }
    M.place(at.x, at.y, at.k); M.refresh(false); // only what changed (a full read cost ~3.5 ms a hover, 2026-11-28)
    const log = M.copyOf?.(document.getElementById('log_btn'));
    if (log && log.tabIndex < 0) { log.tabIndex = 0; log.setAttribute('role', 'button'); log.setAttribute('aria-label', 'Full duel log'); }
    scene(root);
    tools(root, at);
    soloTools(root);
    finishPlace(at);
  }
  // DBuddy's backdrop (its body>#dbte-skin-* layers and the page colour of its theme) sits under our opaque root: copies of those
  // layers go first in the root, its colour becomes the root's (db-mirror.js imports DBuddy's rules for [data-db-id]), live on a
  // theme change. Without DBuddy, nothing changes: DuelingBook's black.
  let backdrop = null, backdropWatch = null, backdropFrame = 0;
  function scene(root) {
    const layers = () => [...document.body.children].filter(n => /^dbte-skin-/.test(n.id));
    if (!backdrop) {
      if (!document.getElementById('dbte-root') && !layers().length) return;
      backdrop = document.createElement('div'); backdrop.className = 'od-dbscene'; backdrop.setAttribute('aria-hidden', 'true');
      const sync = () => {
        backdropFrame = 0;
        const copies = layers().map(n => { const c = n.cloneNode(true); c.removeAttribute('id'); c.dataset.dbId = n.id; return c; });
        backdrop.replaceChildren(...copies);
        const bg = getComputedStyle(document.body).backgroundColor;
        backdrop.style.backgroundColor = copies.length && bg && !/^rgba\(0, 0, 0, 0\)$|^transparent$/.test(bg) ? bg : '';
      };
      const soon = () => { if (!backdropFrame) backdropFrame = (window.requestAnimationFrame || setTimeout)(sync); };
      const ours = n => /^dbte-/.test((n?.nodeType === 1 ? n : n?.parentNode)?.id || '');
      backdropWatch = new MutationObserver(records => { if (records.some(r => ours(r.target) || [...r.addedNodes, ...r.removedNodes].some(ours))) soon(); });
      backdropWatch.observe(document.body, { childList: true });
      backdropWatch.observe(document.head, { childList: true, subtree: true, characterData: true });
      for (const n of layers()) backdropWatch.observe(n, { attributes: true, childList: true, subtree: true, characterData: true });
      backdrop.sync = sync; sync();
    }
    if (backdrop.parentNode !== root) root.prepend(backdrop);
  }
  function unscene() {
    backdropWatch?.disconnect(); backdropWatch = null;
    if (backdropFrame) { window.cancelAnimationFrame?.(backdropFrame); backdropFrame = 0; }
    backdrop?.remove(); backdrop = null;
  }
  // Spellspeed's own buttons on the left (user, 2026-11-28: Find a card is worth keeping; Customize is the way back to the other
  // look): in the space left of DuelingBook's stage when there is room, else small over the top left of its card panel.
  const TOOLS_KEY = 'spellspeed-dblook-find';
  let toolsBox = null;
  const findShown = () => { try { return localStorage.getItem(TOOLS_KEY) !== 'off'; } catch { return true; } };
  const watcherShown = () => { try { return localStorage.getItem('spellspeed-dblook-watcher') === 'on'; } catch { return false; } };
  const soloWatcher = () => !!window.solo && window.duelist !== false && !window.replay && !!window.DBLiteWatch?.openSolo;
  const watcherAvailable = () => soloWatcher() || watcherShown() && window.DBLiteWatch?.drawer && window.DBLiteWatch.level?.() === 'sheet';
  function markRoot(root, name, on) {
    if (root.classList.contains(name) !== on) root.classList.toggle(name, on);
  }
  // The Watcher button is a switch: it says what a click does (player, 2026-12-02: "it didn't close it").
  function watchState(watch) {
    const open = !watch.hidden && !!window.DBLiteWatch?.drawerOpen?.();
    if (watch.getAttribute('aria-pressed') === String(open)) return;
    watch.setAttribute('aria-pressed', String(open));
    watch.title = open ? 'Close the Watcher' : 'Open the Watcher';
    watch.setAttribute('aria-label', watch.title);
  }
  function tools(root, at) {
    if (!toolsBox) {
      toolsBox = document.createElement('div'); toolsBox.className = 'od-dbtools';
      const make = (label, title, run, cls) => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = label; b.title = title; b.dataset.icon = label[0]; b.setAttribute('aria-label', title); b.addEventListener('click', event => { run(event); if (cls === 'watch') watchState(b); }); return b; };
      toolsBox.append(make('⌕ Find card', 'Find a card', () => document.querySelector('.dblite-find-card')?.click(), 'find'),
        make('⚙ Customize', 'Customize: look, card menu, card text', () => window.DBLiteAppearance?.show(), 'look'),
        make('◉ Watcher', 'Open the Watcher', () => { if (soloWatcher()) window.DBLiteWatch.openSolo(); else window.DBLiteWatch?.drawer?.(); }, 'watch'));
      // (Back to deck stands in Quit's place in DuelingBook's column now: soloTools().)
    }
    if (toolsBox.parentNode !== root) root.append(toolsBox);
    const wide = at.x - (at.drawerWidth ? at.drawerWidth + WATCH_GAP : 0) >= 112;
    const customize = toolsBox.querySelector('.look'), lite = !!window.DBLiteSpace?.lowPower?.();
    const label = lite ? '⚙ Lite effects' : '⚙ Customize';
    if (customize.textContent !== label) {
      customize.textContent = label;
      customize.title = lite ? 'Lighter effects are active. Open Customize to see why or restore full effects.' : 'Customize: look, card menu, card text';
      customize.setAttribute('aria-label', customize.title);
    }
    const find = toolsBox.querySelector('.find'), watch = toolsBox.querySelector('.watch');
    find.hidden = !findShown() || !document.querySelector('.dblite-find-card');
    watch.hidden = !watcherAvailable();
    watchState(watch);
    markRoot(root, 'od-wdb', !watch.hidden);
    toolsBox.classList.toggle('narrow', !wide);
    Object.assign(toolsBox.style, wide ? { left: `${at.x - 104}px`, top: `${Math.round(at.y + 8)}px` } : { left: `${at.x + 2}px`, top: `${Math.round(at.y + 2)}px` });
    // Where these buttons end, from the numbers above (no layout read): the Android app's corner buttons stand just below them
    // (app-loader.js --od-dbtools-bottom). A column of 26 px buttons 6 apart; the narrow row is 22 px high.
    const shown = [...toolsBox.children].filter(b => !b.hidden).length;
    const bottom = `${Math.round(wide ? at.y + 8 + shown * 26 + Math.max(0, shown - 1) * 6 : at.y + 2 + 22)}px`, html = document.documentElement;
    if (html.style.getPropertyValue('--od-dbtools-bottom') !== bottom) html.style.setProperty('--od-dbtools-bottom', bottom);
    quickButton(root);
  }
  // Quick chat (user, 2026-11-29): the Spellspeed look's wheel, opened the same way, from a button just left of DuelingBook's chat field
  // (the field keeps DuelingBook's own size and place; the gap between the field and the board is free there, measured at both sizes).
  let quick = null;
  function quickButton(root) {
    const on = !!window.duelist && !window.replay && list(window.DBLiteQuickChat?.()).length > 0 && !!document.querySelector('#duel .cin_txt');
    if (!on) { quick?.remove(); return; }
    if (!quick) {
      quick = document.createElement('button'); quick.type = 'button'; quick.className = 'od-dbquick'; quick.textContent = '💬';
      quick.title = 'Quick chat'; quick.setAttribute('aria-label', 'Quick chat');
      quick.addEventListener('click', () => window.DBLiteOwnDuel?.quickChat?.(quick));
    }
    if (quick.parentNode !== root) root.append(quick);
  }
  const list = v => (Array.isArray(v) ? v : []);
  // Spellspeed's Solo buttons (workbench.js) in DuelingBook's column, in its button look (user, 2026-11-29). A Solo from the Deck
  // Constructor: Begin Siding, then the two restarts, New hand (Reset deck: shuffled, a new hand; a hand chosen in the constructor stays
  // chosen) and Same hand (↺: this game's opening hand again), sharing the row where DuelingBook's Reset Deck stands in any other Solo,
  // DuelingBook's own View Replay, and Back to deck in Quit's place (user, third round: "Back to deck should be instead of Quit"; its Quit
  // leaves a constructor Solo for the duel room, not the deck), so the column reads 540 Begin Siding, 565 the restarts, 590 View Replay,
  // 615 Back to deck (the stage ends at 640). No "▶ Replay" copy (it read as a restart and only opened this duel's replay, as View Replay
  // does). Any other Solo: ↺ beside DuelingBook's own Reset Deck, narrowed as on its screen, and its Quit. Each press is the original's;
  // they are rebuilt only when the originals change.
  const RESTARTS = { reset: ['New hand', 'Restart the Solo with a new hand'], same: ['Same hand', 'Restart the Solo with the same starting hand'] };
  let soloBox = null, soloWatch = null;
  function soloTools(root) {
    const session = document.querySelector('#duel .dblite-solo-session'), native = session ? null : document.querySelector('#duel .dblite-solo-same-native'), source = session || native;
    markRoot(root, 'od-csolo', !!session); markRoot(root, 'od-nsolo', !!native);
    if (!source) { soloWatch?.disconnect(); soloWatch = null; soloBox?.remove(); soloBox = null; return; }
    if (soloBox?.source !== source) {
      soloWatch?.disconnect(); soloBox?.remove();
      soloBox = document.createElement('div'); soloBox.source = source; soloBox.sig = '';
      const sync = () => {
        const items = session ? [[session.querySelector('.dblite-solo-reset-row>button:not(.dblite-solo-same)'), 'reset'], [session.querySelector('.dblite-solo-same'), 'same']] : [[native, 'same']];
        const back = session?.querySelector('.dblite-solo-back');
        const shown = items.filter(([node]) => node && !node.hidden), sig = JSON.stringify([...shown.map(([node, cls]) => [cls, node.textContent, node.title, !!node.disabled]), back ? ['back', back.title, !!back.disabled] : []]);
        if (sig === soloBox.sig) return;
        soloBox.sig = sig; soloBox.className = `od-dbsolo${session ? '' : ' native'}`;
        const make = (node, cls, label, title) => {
          const b = document.createElement('button'); b.type = 'button'; b.disabled = !!node.disabled; b.addEventListener('click', () => node.click());
          b.className = cls; b.textContent = label; if (title) { b.title = title; b.setAttribute('aria-label', title); }
          return b;
        };
        const row = document.createElement('div'); row.className = 'row';
        for (const [node, cls] of shown) row.append(make(node, cls, ...(session ? RESTARTS[cls] : [node.textContent, node.title])));
        soloBox.replaceChildren(row);
        if (back) soloBox.append(make(back, 'back', 'Back to deck', back.title || 'Back to the deck constructor'));
      };
      soloBox.sync = sync;
      soloWatch = new MutationObserver(sync);
      soloWatch.observe(source, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'disabled', 'href', 'title'] });
    }
    if (soloBox.parentNode !== root) root.append(soloBox);
    soloBox.sync();
  }
  // New hand and Same hand side by side in one row (47.5 units each): Arial at DuelingBook's 12 does not fit "Same hand" (5.1 em), so the
  // pair is set smaller, the whole label kept.
  const SOLO_HALF_FONT = 8.5;
  function soloCss(at) {
    const own = 'html.dblite-own-dblook .dblite-own[data-look=db]', u = v => px(v * at.k), x = v => px(at.x + v * at.k), y = v => px(at.y + v * at.k);
    // DuelingBook's .button (main.css v939): gray 1 px edge, corners 4, its gradient, Arial 12 in black; its column at 105, rows 22 high from
    // 540, 25 apart (measured at 1584 x 805 and 944 x 445).
    return `
${own}>.od-dbsolo{position:fixed;left:${x(105)};top:${y(565)};width:${u(98)};display:flex;flex-direction:column;gap:${u(3)};z-index:30;pointer-events:auto}
${own}>.od-dbsolo.native{left:${x(179)};width:${u(24)}}
${own}>.od-dbsolo>.row{display:flex;gap:${u(3)};height:${u(22)}}
${own}>.od-dbsolo button{flex:1 1 0;min-width:0;box-sizing:border-box;height:${u(22)};margin:0;padding:0;border:1px solid gray;border-radius:${u(4)};background:linear-gradient(0deg,#aaaaaa80,#ffffffb3);color:#000;font:${u(12)}/${px(22 * at.k - 2)} Arial,sans-serif;text-align:center;white-space:nowrap;overflow:hidden;cursor:pointer}
${own}>.od-dbsolo button:hover:not(:disabled){background:linear-gradient(0deg,#bbbbbb99,#ffffffd9)}${own}>.od-dbsolo button:disabled{opacity:.45;cursor:wait}
${own}>.od-dbsolo .row>button:not(:only-child){font-size:${u(SOLO_HALF_FONT)}}
${own}>.od-dbsolo>.back{position:absolute;left:0;top:${u(50)};width:100%;flex:none}
${own}>.od-dbsolo.native .same{flex:0 0 ${u(24)};font-size:${u(14)}}
html.dblite-dbuddy-theme${own.slice(4)}>.od-dbsolo button{background:var(--dbt-raised,#2b1b2e);border-color:var(--dbt-border,#47304b);border-radius:${u(12)};color:var(--dbt-text,#fff);box-shadow:inset 0 1px #ffffff14,inset 0 -2px #00000047,0 3px 8px -4px #000000b3}
html.dblite-dbuddy-theme${own.slice(4)}>.od-dbsolo button:hover:not(:disabled){background:color-mix(in srgb,var(--dbt-accent,#ff8ac2) 16%,var(--dbt-raised,#2b1b2e));border-color:var(--dbt-accent,#ff8ac2)}
${own}>.od-dbquick{position:fixed;left:${x(820)};top:${y(426)};width:${u(21)};height:${u(21)};box-sizing:border-box;margin:0;padding:0;border:1px solid gray;border-radius:${u(4)};background:linear-gradient(0deg,#aaaaaa80,#ffffffb3);font:${u(12)}/1 Arial,sans-serif;cursor:pointer;z-index:30;pointer-events:auto}
${own}>.od-dbquick:hover{background:linear-gradient(0deg,#bbbbbb99,#ffffffd9)}
${own}.od-csolo>.od-dbc :is([data-db-id=reset_btn],[data-db-id=reset_btn]+.button,[data-db-id=duel_quit_btn],[data-db-id=duel_quit_btn]+.button){display:none!important}
${own}.od-nsolo>.od-dbc [data-db-id=reset_btn]{width:71px!important}${own}.od-nsolo>.od-dbc [data-db-id=reset_btn]+.button{width:69px!important;overflow:hidden;white-space:nowrap}
html.dblite-own-dblook:not(.dblite-dbuddy-theme) .dblite-own[data-look=db]>.od-dbc [data-db-id=duel] .button.proxy{color:#000!important}
html.dblite-own-dblook:not(.dblite-dbuddy-theme) .dblite-own[data-look=db]>.od-dbc{color-scheme:light}`;
    // (Last rules: DuelingBook copies its input's colour into each button's own style; Spellspeed's dark theme of its screen had made that
    // light, and the copies kept it on DuelingBook's grey buttons. The page's dark colour scheme drew the chat field dark grey on our
    // copy, white on DuelingBook's.)
  }
  // The showcase's sample book stage (docs/spellspeed-onboarding-showcase.md A2): with no duel there are no player objects to read,
  // so the zone centres of DuelingBook's 1024 x 640 stage are this fixed table (read from player1/player2 of DuelingBook's v932 replay
  // page, 2026-11-27). On the showcase page the layout is used only while the book stage is on, whatever the player chose.
  const SHOWCASE = document.documentElement.dataset.spShowcase === '1';
  const BOOK = { me: { m: [332.7, 426.3, 519.9, 613, 705], my: 384.5, sy: 477.5, deck: [801, 508], extra: [239, 508], grave: [801, 384.5], banished: [734, 291.5], f: [239, 384.5] },
    opp: { m: [705, 613, 519.9, 426.3, 332.7], my: 199.5, sy: 105.5, deck: [239, 73], extra: [801, 73], grave: [239, 199.5], banished: [306, 291.5], f: [801, 199.5] } };
  let book = false;
  function bookPlaces() {
    const out = {};
    for (const [who, p] of Object.entries(BOOK)) {
      p.m.forEach((x, i) => { out[`${who}-m${i + 1}`] = [x, p.my]; out[`${who}-s${i + 1}`] = [x, p.sy]; });
      for (const k of ['deck', 'extra', 'grave', 'banished', 'f']) out[`${who}-${k}`] = [...p[k]];
    }
    const y = (out['me-m1'][1] + out['opp-m1'][1]) / 2;
    for (const who of ['me', 'opp']) { out[`${who}-ll`] = [out['me-m2'][0], y]; out[`${who}-lr`] = [out['me-m4'][0], y]; }
    return out;
  }
  // Every board's zone centres as DuelingBook's v932 sets them (2026-12-02: its player objects' initPlayer1 / initPlayer2, then
  // initPlayer1Links / Speed / Goat on top, in gotoDuel's order; Rush uses the Speed set-up), as fake players for places(). A replay
  // uses them, so it opens in this look before the replay page has made (or re-made) its own players for that board.
  const P1 = { deckX: 801, deckY: 531.5, extraX: 239, extraY: 531.5, graveX: 801, graveY: 338.5, banishedX: 734, banishedY: 291.5, fieldSpellX: 239, fieldSpellY: 338.5,
    pendulumLeftX: 254, pendulumRightX: 785, pendulumY: 431.5, m: [332.7, 426.3, 519.9, 613, 705], my: 384.5, sy: 477.5 };
  const P2 = { deckX: 239, deckY: 52.5, extraX: 801, extraY: 52.5, graveX: 239, graveY: 244.5, banishedX: 306, banishedY: 291.5, fieldSpellX: 801, fieldSpellY: 244.5,
    pendulumLeftX: 785, pendulumRightX: 254, pendulumY: 151.5, m: [705, 613, 519.9, 426.3, 332.7], my: 199.5, sy: 105.5 };
  const PILES1 = { deckY: 508, extraY: 508, graveY: 384.5, fieldSpellY: 384.5 }, PILES2 = { deckY: 73, extraY: 73, graveY: 199.5, fieldSpellY: 199.5 };
  const BOARD_AT = {
    classic: [{}, {}],
    links: [{ ...PILES1, graveX: 785, banishedX: 801, fieldSpellX: 254 }, { ...PILES2, graveX: 253.5, banishedX: 239, fieldSpellX: 785 }],
    goat: [{ ...PILES1, skillCardX: 734, skillCardY: 291.5 }, { ...PILES2, skillCardX: 306, skillCardY: 291.5 }],
    speed: [{ ...PILES1, banishedX: 801, skillCardX: 734, skillCardY: 291.5, m: [370, 520, 670, 613, 705] },
      { ...PILES2, banishedX: 239, skillCardX: 306, skillCardY: 291.5, m: [670, 520, 370, 426.3, 332.7] }]
  };
  const FLAGS = { classic: {}, links: { links: true }, goat: { duelFormat: 'gr' }, speed: { speed: true }, rush: { rush: true } };
  // A Goat-format duel (Goat, Edison, Genesys) with links on draws the links board, and gotoDuel runs initPlayer*Goat after Links: its
  // Graveyard and Field Zone go back to 801 / 239 (theirs 239 / 801), the banished pile stays the links board's (read 2026-12-02).
  const GOAT_FORMATS = ['gr', 'gu', 'er', 'eu', 'yr', 'yu'];
  function boardPlaces(board, format = '') {
    let set = BOARD_AT[board === 'rush' ? 'speed' : board];
    if (!set) return null;
    if (board === 'links' && GOAT_FORMATS.includes(String(format))) set = [{ ...set[0], graveX: 801, fieldSpellX: 239 }, { ...set[1], graveX: 239, fieldSpellX: 801 }];
    const player = (base, over) => {
      const p = { ...base, ...over };
      p.m.forEach((x, i) => { p[`m${i + 1}X`] = p[`s${i + 1}X`] = x; p[`m${i + 1}Y`] = p.my; p[`s${i + 1}Y`] = p.sy; });
      return p;
    };
    return places({ ...FLAGS[board], player1: player(P1, set[0]), player2: player(P2, set[1]) });
  }
  function off(root = rootNow) {
    stopRest(); hovered = null;
    const html = document.documentElement.classList;
    if (html.contains('dblite-own-dblook')) html.remove('dblite-own-dblook');
    markNight(root, false);
    if (host) { window.DBLiteDbMirror?.stop(); host.remove(); }
    finishOff();
    toolsBox?.remove(); unscene();
    soloWatch?.disconnect(); soloWatch = null; soloBox?.remove(); soloBox = null; quick?.remove();
    if (root) {
      replayField(root, '', null);
      if ('layout' in root.dataset) delete root.dataset.layout;
      if ('look' in root.dataset) delete root.dataset.look;
      for (const cls of ['od-csolo', 'od-nsolo', 'od-wdb']) markRoot(root, cls, false);
    }
    if (style) style.textContent = '';
    sheet = key = made = '';
    const gave = drew; drew = false;
    if (gave) try { const was = localStorage.getItem(TABLE_BEFORE); if (was != null) { localStorage.removeItem(TABLE_BEFORE); if (was && was !== 'plain') window.DBLiteLooks?.setTable?.(was); } } catch {}
  }
  // The look's sizes for the own view's drawing; null: not now, the Spellspeed look stays.
  // A replay (own-duel.js, 2026-12-02) gives `height`, the window above its timeline bar, and `board`, the replay's board: its zones
  // come from DuelingBook's own numbers for that board (boardPlaces), whatever players the replay page has made so far, so every
  // board (Speed and Rush too) opens in this look at once instead of drawing the Spellspeed look first.
  function lay(base, root, allowed, { height = innerHeight, board = '', format = '' } = {}) {
    rootNow = root;
    // The Android app (always landscape) keeps it on a phone too (2026-11-29, user: everything in the app); a phone browser does not.
    const html = document.documentElement.classList, app = html.contains('dbetter-app'), phone = base.mode === 'phone' && innerWidth < 600 || html.contains('dbetter-phone') && !app;
    const want = SHOWCASE ? book : chosen && allowed;
    // Reserve room beside the entire stage, including its preview, chat and control columns.
    // Keep the stage centred when the existing margin can already fit the drawer.
    const drawerWidth = want && !phone && watcherAvailable() && window.DBLiteWatch.drawerRequested?.()
      ? Math.min(300, Math.floor(innerWidth / 4)) : 0;
    const gutter = drawerWidth ? drawerWidth + WATCH_GAP : 0;
    const at = want && window.DBLiteLooks?.on() && !phone ? stage(innerWidth - gutter, height, app) : null;
    if (at?.waiting) return at;
    const spots = at && (SHOWCASE ? bookPlaces() : (board && boardPlaces(board, format)) || places());
    if (!spots) { if (root.dataset.layout) off(root); return null; }
    at.x = Math.max(gutter, at.x + gutter / 2);
    at.drawerWidth = drawerWidth;
    // The DuelingBook look draws on the plain table; the player's own table comes back when they leave it (a 3D table was lost: smoke 2026-11-28).
    drew = true;
    if (root.dataset.table !== 'plain') { try { localStorage.setItem(TABLE_BEFORE, root.dataset.table || ''); } catch {} window.DBLiteLooks.setTable('plain'); }
    const k = at.k, cw = Math.round(CARD * k), handW = HAND_W * k, handH = HAND_H * k; // DuelingBook's hand cards: 100 x 145, unrounded (125.8 x 182.4 at 1584 x 805)
    const hand = { left: at.x, top: at.y + (HAND_Y - HAND_H / 2) * k };
    // In the app a phone's window is short: DuelingBook's hand row left the lower 40 % of each card below it (Xiaomi, 869 x 400). The
    // stage leaves room for it (stage(…, whole)); this only guards against rounding.
    if (app) hand.top = Math.min(hand.top, height - handH - 2);
    // The field's own columns, for what opens over it.
    const half = spot => (/-(?:deck|extra|grave|banished|f)$/.test(spot) ? PILE_FRAME : ZONE) / 2, xs = Object.entries(spots);
    const field = [Math.round(at.x + Math.min(...xs.map(([s, p]) => p[0] - half(s))) * k), Math.round(at.x + Math.max(...xs.map(([s, p]) => p[0] + half(s))) * k)];
    // The sheet is made again only when the stage, a zone, the outlines or the theme colours changed (Codex review #9), not on every redraw.
    const deco = decoNow(), plan = [at.x, at.y, at.k, drawerWidth, board, JSON.stringify(spots), JSON.stringify(deco)].join('|'), next = plan === made ? sheet : css(at, spots, hand, deco, board);
    made = plan;
    if (next !== sheet) {
      sheet = next; key = String(next.length) + ':' + [at.x, at.y, at.k].map(v => v.toFixed(2)).join();
      if (!style) { style = document.createElement('style'); style.id = 'dblite-db-layout'; document.head.append(style); }
      style.textContent = next;
    }
    if (root.dataset.layout !== 'db') root.dataset.layout = 'db';
    if (root.dataset.look !== 'db') root.dataset.look = 'db';
    if (!html.contains('dblite-own-dblook')) html.add('dblite-own-dblook');
    markNight(root, nightOn());
    if (html.contains('dblite-own-under')) html.remove('dblite-own-under');
    // Spellspeed's themes of DuelingBook's screen stay off our copies of it (content.js puts them back when the look ends).
    for (const cls of ['dbetter-night', 'dbetter-dark-boxes', 'dblite-hide-screenshot']) if (html.contains(cls)) html.remove(cls);
    replayField(root, board, deco);
    mirror(root, at);
    // v932's organizeHand tweens round the card's centre in stage units before the whole stage is scaled.
    const slotX = c => ((board ? Math.round(c) : c) - HAND_W / 2) * k;
    return { ...base, mode: 'wide', db: true, ui: 1, left: 0, right: 0, top: 0, bottom: 0, cw, ch: Math.round(cw * RATIO), zw: Math.round(ZONE * k), gap: 4,
      boardW: Math.round(WIDTH * k), boardH: Math.round(HEIGHT * k), stageW: innerWidth, stageH: height, listTop: Math.max(0, Math.round(at.y)),
      handW, handH, handRoom: Math.round(WIDTH * k), ends: 0, endsAt: 0, place: key, field, listW: cw,
      // Where the hand strip stands on the stage (the view's own box, at the page's corner in this look): a card coming into the hand starts
      // from these, with no layout read in the redraw (own-duel.js handArrivals, fb5-draw).
      handAt: { left: hand.left, top: hand.top },
      slots: n => centres(n).map(c => ({ x: slotX(c) })),
      oppW: handW, oppH: board ? handH : 0, peekH: board ? (OPP_HAND_Y + HAND_H / 2) * k : Math.round(handH + (OPP_HAND_Y - HAND_H / 2) * k),
      oppSlots: n => { const c = centres(n, true); return { start: c.length ? (c[0] - HAND_W / 2) * k : 0, step: c.length > 1 ? (c[1] - c[0]) * k : 0, positions: board ? c.map(slotX) : null }; } };
  }
  function choose(id) {
    chosen = id === 'db' ? 'db' : '';
    try { if (chosen) localStorage.setItem(KEY, chosen); else localStorage.removeItem(KEY); } catch {}
    if (!chosen) off();
    window.DBLiteOwnDuel?.redraw(true);
  }
  // DuelingBook's card panel shows the card under the pointer, when you may see it: once the pointer rests on it a moment (drawing the
  // panel is slow, and sweeping over a list drew it for every card), once per card, never while a card is dragged.
  // Feel experiment "hovernow" (claude/night-feel): a pointer that is slowing down or still shows the card on the next frame; only a
  // sweep (faster than 0.35 px/ms) waits the 60 ms rest. localStorage 'spellspeed-feel-off' with 'hovernow' (or 'all') switches it off.
  const hoverNow = (() => { try { const off = String(localStorage.getItem('spellspeed-feel-off') || ''); return !/(^|,)\s*(all|hovernow)\s*(,|$)/.test(off); } catch { return true; } })();
  let moved = { x: 0, y: 0, t: 0, v: 1 };
  document.addEventListener('pointermove', event => { const t = event.timeStamp || performance.now(), dt = t - moved.t; if (dt > 0) moved = { x: event.clientX, y: event.clientY, t, v: Math.hypot(event.clientX - moved.x, event.clientY - moved.y) / Math.max(dt, 8) }; }, { capture: true, passive: true });
  // The wait ends when the pointer leaves the card (it fired after the pointer had left, then kept a later rest on that card from showing
  // it: Codex audit #10); the card shown is remembered with its duel, until the pointer leaves it.
  // The panel is drawn just after the next frame is painted, the last card's only (fb4-hover, 2026-11-28: DuelingBook's previewFront and its
  // mirror take 11-25 ms; from a 0 ms timer or inside the frame they held back the paint of the card the pointer had just reached:
  // pointerover to paint 72 ms on average inside the frame, 34-44 ms drawn after it, same window and load).
  let restTimer = 0, restTurn = 0, hovered = null, hoverKey = '';
  const stopRest = () => { clearTimeout(restTimer); restTimer = 0; restTurn++; };
  // Called as plain functions: the browser's requestAnimationFrame throws "Illegal invocation" on any other receiver.
  const inNextFrame = run => typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : setTimeout(run, 16);
  // A message posted from the frame is handled once that frame is painted (a timer would wait its own minimum).
  const afterPaint = (() => {
    const channel = typeof MessageChannel === 'function' ? new MessageChannel() : null, due = [];
    if (channel) channel.port1.onmessage = () => { const run = due.shift(); if (run) run(); };
    return run => { if (!channel) { setTimeout(run, 0); return; } due.push(run); channel.port2.postMessage(0); };
  })();
  document.addEventListener('pointerout', event => {
    const node = event.target?.closest?.('.dblite-own .od-card');
    if (!node || node !== hovered || node.contains(event.relatedTarget || null)) return;
    stopRest(); hovered = null; hoverKey = '';
  }, true);
  document.addEventListener('pointerover', event => {
    const node = rootNow?.dataset.layout === 'db' && !rootNow.hidden ? event.target?.closest?.('.dblite-own .od-card') : null, id = node?.dataset.cardId, O = window.DBLiteOwnDuel;
    if (!id || !O || typeof window.previewFront !== 'function') return;
    const key = `${window.duelId ?? ''}|${id}`;
    if (hovered === node && hoverKey === key) return;
    hovered = node; hoverKey = key;
    stopRest();
    const wait = hoverNow && (moved.v < 0.35 || (event.timeStamp || performance.now()) - moved.t > 50) ? 0 : 60;
    const turn = restTurn;
    const show = () => {
      if (turn !== restTurn || hovered !== node) return;
      hovered = null; // A blocked or still-unknown preview can be tried again.
      if (!node.isConnected || node.dataset.cardId !== id || key !== `${window.duelId ?? ''}|${id}` || rootNow?.dataset.layout !== 'db' || rootNow.hidden || rootNow.classList.contains('od-dragging')) return;
      try {
        const card = O.findCard(id), front = card && O.canSee(card) && replayFront(card, card.data('cardfront'));
        if (front) { window.previewFront(front); finishShow(node.dataset.rare || ''); hovered = node; }
      } catch (error) { console.warn('Spellspeed:', error.message); }
    };
    const later = () => { restTimer = 0; inNextFrame(() => { if (turn === restTurn) afterPaint(show); }); };
    if (wait) restTimer = setTimeout(later, wait); else later();
  }, true);
  // A replay's card (own-duel.js replayCard, `rp`) holds its record behind a stand-in with data() only; DuelingBook's previewFront also
  // calls jQuery's find on some cards ("find is not a function" on a replay's Graveyard card, 2026-12-02). It gets DuelingBook's own
  // front made from that record, once per record (records are kept per card state by the replay model).
  const replayFronts = new WeakMap();
  function replayFront(card, front) {
    if (!front || !card?.rp || typeof front.find === 'function' || typeof window.newCardFront !== 'function') return front;
    const record = front.data?.(); if (!record || typeof record !== 'object' || !record.name) return front;
    let made = replayFronts.get(record);
    if (!made) { made = window.newCardFront(); made.initializeFromData({ ...record }); replayFronts.set(record, made); }
    return made;
  }
  // The card panel's picture in the card's finish (user, 2026-11-29): DuelingBook's preview draws the plain card, while the card the
  // player pointed at wears its finish in the hand or on the field. A copy of DuelingBook's #preview, dressed by rarity.js as that card is
  // (its data-rare), lies over our copy of the panel's picture, as the Deck Constructor's preview does over its own; its light follows the
  // pointer over it, from pointer events only (nothing runs at rest, no frame loop). A plain card has none; a preview DuelingBook draws for
  // anything else (Find a card, a card named in the text) or hides takes the copy away. Its pictures are DuelingBook's, already loaded
  // by the preview: until they are decoded the copy stays unseen, the panel's own picture showing.
  const previewName = p => p.querySelector('.name_txt')?.textContent || '';
  const previewSig = p => `${previewName(p)}|${p.querySelector('img.pic')?.getAttribute('src') || ''}`;
  const previewGone = p => !p.isConnected || p.style.display === 'none' || p.style.opacity === '0';
  // The stage the panel's box was read for (finishPlace), and that box (finishShow).
  let finStage = '', finCache = null;
  function finishOff() { if (!fin) return; fin.watch.disconnect(); fin.stage.remove(); fin = null; }
  function finishShow(rare) {
    const R = window.DBLiteRarity, source = document.getElementById('preview'), root = rootNow;
    if (!R || !source || !root || root.dataset.layout !== 'db' || !rare || R.isPlain(rare) || previewGone(source)) { finishOff(); return; }
    const sig = previewSig(source);
    if (fin?.source === source && fin.sig === sig && fin.rare === rare) return;
    finishOff();
    // During a replay the visible panel is scaled to the space above the timeline. The hidden native stage uses the whole window.
    // The panel's box is read once per stage, window size and DuelingBook's own placing of its preview (its inline style, opacity
    // aside): read after each card's preview, it forced a layout of the whole page just after the hovered card was drawn (2 x 33 ms
    // a card at 4x CPU, fix-hover 2026-12-02).
    const stageNow = `${finStage}|${innerWidth}x${innerHeight}|${(source.getAttribute('style') || '').replace(/opacity:[^;]*;?/g, '')}`;
    let anchor = finCache?.key === stageNow && finCache.anchor.isConnected ? finCache.anchor : null, box = anchor ? finCache.box : null;
    if (!anchor) {
      window.DBLiteDbMirror?.flush?.();
      anchor = window.DBLiteDbMirror?.copyOf?.(source) || source;
      box = anchor.getBoundingClientRect(); if (!box.width || !box.height) return;
      finCache = { key: stageNow, anchor, box };
    }
    R.install();
    const stage = document.createElement('div'), face = document.createElement('div'), copy = source.cloneNode(true), name = source.querySelector('.name_txt')?.textContent.trim() || '';
    stage.className = 'od-dbfinish sp-rare-card'; stage.setAttribute('aria-hidden', 'true'); stage.setAttribute('aria-label', name); face.className = 'face';
    copy.removeAttribute('id'); copy.removeAttribute('style'); copy.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    face.append(copy); stage.append(face);
    // Its box is the one just read or kept for this stage (at), so the next redraw's finishPlace does not read it again.
    fin = { stage, copy, source, anchor, sig, rare, name: previewName(source), at: finStage, box: null, lit: false };
    // DuelingBook sets the card's picture a moment after the rest (seen live): the same card is copied again; another card ends it.
    fin.watch = new MutationObserver(() => {
      if (!fin) return;
      if (previewGone(source) || previewName(source) !== fin.name) finishOff(); else if (previewSig(source) !== fin.sig) finishShow(fin.rare);
    });
    fin.watch.observe(source, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['src', 'style'] });
    finishBox(box);
    const dbc = root.querySelector(':scope>.od-dbc');
    root.insertBefore(stage, dbc ? dbc.nextSibling : root.firstChild);
    R.decorate(stage, rare, { face, name });
    const late = [...copy.getElementsByTagName('img')].filter(img => { img.removeAttribute('loading'); return !img.complete; });
    if (late.length) { stage.style.visibility = 'hidden'; Promise.all(late.map(img => img.decode?.().catch(() => {}))).then(() => { if (fin?.stage === stage) stage.style.visibility = ''; }); }
  }
  function finishBox(box) {
    const { stage, copy } = fin;
    fin.box = { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
    Object.assign(stage.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    stage.style.setProperty('--cw', `${box.width}px`);
    copy.style.transform = `scale(${(box.width / 813).toFixed(5)},${(box.height / 1185).toFixed(5)})`;
  }
  // The stage moved (a resize): the copy follows the panel; read only when it did.
  function finishPlace(at) {
    const key = [at.x, at.y, at.k].map(v => v.toFixed(2)).join();
    if (finStage !== key) { finStage = key; finCache = null; }
    if (!fin) return;
    if (fin.at === key) return;
    const box = fin.anchor.getBoundingClientRect(); if (!box.width) { finishOff(); return; } finishBox(box);
    fin.at = key;
  }
  document.addEventListener('pointermove', event => {
    if (!fin || event.pointerType === 'touch') return;
    const b = fin.box, inside = event.clientX >= b.left && event.clientX < b.right && event.clientY >= b.top && event.clientY < b.bottom;
    if (inside) {
      fin.lit = true;
      fin.stage.style.setProperty('--mx', `${Math.round((event.clientX - b.left) / b.width * 100)}%`);
      fin.stage.style.setProperty('--my', `${Math.round((event.clientY - b.top) / b.height * 100)}%`);
    } else if (fin.lit) { fin.lit = false; fin.stage.style.removeProperty('--mx'); fin.stage.style.removeProperty('--my'); }
  }, { capture: true, passive: true });
  // The showcase's book stage on or off (only on the showcase page).
  const bookOn = on => { if (!SHOWCASE) return false; book = on === true; if (!book) off(); window.DBLiteOwnDuel?.redraw(true); return book; };
  // Each duel look keeps its own choice. The native and theme defaults follow their original artwork.
  function zones(value, look = 'db') {
    const key = look === 'db' ? ZONES_KEY : TABLE_ZONES_KEY, fallback = look === 'db' ? 'db' : 'theme';
    if (value === fallback || ZONE_STYLES.includes(value)) {
      try { if (value === fallback) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch {}
      window.DBLiteOwnDuel?.redraw(true);
    }
    return zoneStyle(look);
  }
  // Night mode (user, 2026-12-02: "a night mode is something people would like"): this look's panels and menus dark, the board
  // DuelingBook's. Off by default; one class and one attribute switch nightCss(), so a change shows at once, with no redraw.
  function night(value) {
    if (value === true || value === false) {
      try { if (value) localStorage.setItem(NIGHT_KEY, 'on'); else localStorage.removeItem(NIGHT_KEY); } catch {}
      if (rootNow?.dataset.look === 'db') markNight(rootNow, value);
    }
    return nightOn();
  }
  window.DBLiteDbLayout = { lay, off, choose, chosen: () => chosen, places, stage, centres, book: bookOn, booking: () => book, bookPlaces, zones, night };
})();
