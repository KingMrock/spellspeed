// Spellspeed's own duel view, v2 "the table" (opt-in with the setting ownDuelView; off by default).
// DuelingBook's stage keeps running underneath as the engine: this file only reads its state (player1/player2 slots and
// piles, linkLeft/linkRight, turn and phase globals) and draws its own screen over the window. Plays go through
// DuelingBook's own functions (cardMenuE for the menu entries, cardMenuClicked, chooseZone, attackCard, overlayCard, the
// phase, OK, Thinking, Life Points and chat functions), like Spellspeed's drag, so the server sees normal plays. It never
// touches TweenMax: redraws follow endAction/duelResponse (wrapped, original first) and a cheap state poll. The duel log
// is built from duelResponse (what was played, from where), the state after the action (to where), duelChatPrint
// (chat) and addLine (DuelingBook's own system lines). Anything it does not draw (DuelingBook's lists other than its own
// pile viewer, DuelingBook's zone choice, dialogs, attack targeting) falls back to DuelingBook's screen until that step
// is over. The turn, the phase medallion and OK / Think / End turn sit on the board's middle row; a Graveyard or
// banished pile of up to 10 cards fans out over the board (opened and closed through DuelingBook's own viewGY…/exitViewing
// like the grid viewer); one WebGL canvas (no library) draws ambient motes, landing bursts and attack trails, and does
// nothing without WebGL or under reduced motion. Design: docs/spellspeed-own-duel-v2.md (v1: docs/spellspeed-own-duel-client.md).
(() => {
  'use strict';
  if (window.DBLiteOwnDuel) return;
  let config = {};
  try { config = JSON.parse(document.currentScript?.dataset.settings || '{}'); } catch {}
  // Feel experiments (branch claude/night-feel, 2026-11-26 night; docs/spellspeed-feel-experiments.md). Each is on here; to compare,
  // localStorage 'spellspeed-feel-off' lists the ones switched off, comma-separated ('all' for every one), then reload.
  const FEEL = ['press', 'drawdown', 'phasenow', 'signalnow'];
  const feelOff = (() => { try { return new Set(String(localStorage.getItem('spellspeed-feel-off') || '').split(',').map(s => s.trim()).filter(Boolean)); } catch { return new Set(); } })();
  const feel = name => !feelOff.has('all') && !feelOff.has(name);
  // Packaged table art (od-<table>-<surface|backdrop>.webp, web_accessible): only ever from this extension's own folder
  // (the Android app's: its packaged files, src/app/android).
  const BASE = (() => {
    try { const src = document.currentScript?.src || ''; return /^(?:(?:chrome|moz)-extension:\/\/[^/]+\/|https:\/\/appassets\.androidplatform\.net\/dbetter\/)/.test(src) ? new URL('.', src).href : ''; } catch { return ''; }
  })();
  const TABLES = [['plain', 'Base'], ['crystal', 'Crystal'], ['workshop', 'Workshop'], ['astrolabe', 'Astrolabe']];
  const themeAsset = name => BASE && /^od-(?:crystal|workshop|astrolabe)-(?:surface|backdrop)$/.test(name) ? new URL(`${name}.webp`, BASE).href : '';
  // The base layout: flat, no backdrop, no effects but the attack trail. The 3D tables keep their own look.
  let table = 'plain';
  const flat = () => table === 'plain';
  try { const saved = localStorage.getItem('dblite-own-table'); if (TABLES.some(([id]) => id === saved)) table = saved; } catch {}

  // ---------- Pure part: state snapshot, layout, log entries, drop rules (tested in JSDOM) ----------
  const MONSTER_PLAYS = ['Normal Summon', 'Set monster', 'SS ATK', 'SS DEF'];
  const SPELL_PLAYS = ['Activate ST', 'Set ST', 'To ST'];
  // The card menu (a player's review, 2026-11-27): DuelingBook's own plays in DuelingBook's own order, then Spellspeed's extras;
  // Customize → Card menu reorders them, hides some (they wait under More ▸) and adds group titles. MENU_PLAYS: every play of
  // DuelingBook's card menu that is not one card's own event, in the order its cardMenuE pushes them (its client, 2026-11-24): the
  // hand's plays, then the general block. No one list fits every card (a field monster gets Declare right after To Graveyard and
  // Set after To DEF; a hand card Set after Normal Summon and Declare after To S/T): this one follows the hand. Each has a name that
  // tells the same DuelingBook label apart (Set, Activate); card events (Resolve Effect, Look at cards…: every entry whose code is
  // not listed here; every other code cardMenuE pushes, client of 2026-11-24, is) are not customizable and come first, in their own group at the
  // top, whatever the order (the user, 2026-11-28: "custom actions are at the very top"). DuelingBook's showMenu reverses cardMenuE's
  // list, so those late entries sit near its top; the few generic plays pushed after them (Detach, Attach, Swap, the Skill and
  // other-side Field Spell plays, To Opponent's Hand) stay above them there, below them here. With nothing saved the rest keeps
  // DuelingBook's order as it comes, never this list's.
  const MENU_KEY = 'spellspeed-card-menu';
  const MENU_PLAYS = [['Attack', 'Attack'], ['Attack directly', 'Attack Directly'], ['Activate Pendulum', 'Activate (Pendulum)'],
    ['Activate Pendulum Left', 'Activate Left (Pendulum)'], ['Activate Pendulum Right', 'Activate Right (Pendulum)'],
    ['Activate ST', 'Activate (Spell/Trap)'], ['Set ST', 'Set (Spell/Trap)'], ['Activate Field Spell', 'Activate (Field Spell)'],
    ['Set Field Spell', 'Set (Field Spell)'], ['Normal Summon', 'Normal Summon'], ['Set monster', 'Set (monster)'], ['OL ATK', 'OL ATK (Xyz)'],
    ['OL DEF', 'OL DEF (Xyz)'], ['SS ATK', 'S. Summon ATK'], ['SS DEF', 'S. Summon DEF'], ['Remove Token', 'Remove (Token)'], ['To GY', 'To Graveyard'],
    ['Flip Summon', 'Flip Summon'], ['Flip', 'Flip'], ['To ATK', 'To ATK'], ['To DEF', 'To DEF'], ['To hand', 'To Hand'], ['Banish', 'Banish'],
    ['Banish FD', 'Banish FD'], ['To ED', 'To Extra Deck'], ['To ED FU', 'To Extra Deck FU'], ['To T Deck', 'To Top of Deck'], ['To B Deck', 'To Bottom of Deck'],
    ['Target', 'Target'], ['Move', 'Move'], ['Overlay', 'Overlay'], ['To ST', 'To S/T'], ['Declare', 'Declare'],
    ['Reveal', 'Reveal'], ['Stop revealing', 'Stop Revealing'], ['Stay revealed', 'Stay Revealed'], ['To T Deck FU', 'To Top of Deck face-up'],
    ['To hand 2', 'To Opponent’s Hand'], ['Set Field Spell 2', 'Set to other side (Field Spell)'],
    ['Activate Field Spell 2', 'Activate to other side (Field Spell)'], ['Detach', 'Detach'], ['Activate Skill', 'Activate (Skill)'],
    ['Set Skill', 'Set (Skill)'], ['Swap', 'Swap'], ['Attach', 'Attach'],
    // Spellspeed's own, after DuelingBook's.
    ['SS ATK across', 'Summon to their field (ATK)'], ['SS DEF across', 'Summon to their field (DEF)'], ['Add counter', 'Add counter'],
    ['Remove counter', 'Remove counter']];
  // One order for Monsters, one for Spells and Traps (the player, 2026-11-27: "it's not the same one for Spell/Trap and Monster"). Each
  // lists only the plays DuelingBook's cardMenuE can offer that kind of card (its client, v932): a Monster never gets a Field Spell's or
  // a Skill's plays; a Spell or Trap never gets the summons, battle, position, Pendulum, Extra Deck, Overlay or Token plays. A Monster
  // placed in a Spell & Trap Zone (Artifacts, Pendulum Scales) keeps Activate and Set (Spell/Trap). Skill cards go with Spells/Traps.
  const MONSTER_ONLY = new Set(['Attack', 'Attack directly', 'Activate Pendulum', 'Activate Pendulum Left', 'Activate Pendulum Right', 'Normal Summon',
    'Set monster', 'OL ATK', 'OL DEF', 'SS ATK', 'SS DEF', 'Remove Token', 'Flip Summon', 'Flip', 'To ATK', 'To DEF', 'To ED', 'To ED FU', 'Overlay',
    'SS ATK across', 'SS DEF across']);
  const SPELL_ONLY = new Set(['Activate Field Spell', 'Set Field Spell', 'Activate Field Spell 2', 'Set Field Spell 2', 'Activate Skill', 'Set Skill']);
  const MENU_KINDS = ['monster', 'spell'];
  const menuKind = kind => (kind === 'spell' ? 'spell' : 'monster');
  const kindPlays = kind => (kind == null ? MENU_PLAYS : MENU_PLAYS.filter(([play]) => !(menuKind(kind) === 'monster' ? SPELL_ONLY : MONSTER_ONLY).has(play)));
  // The list a card's menu takes: a Spell, Trap or Skill card the Spell/Trap one; a Monster (or a card not read yet) the Monster one.
  const kindOf = card => (/^(?:Spell|Trap|Skill)$/.test(String(fdata(card, 'card_type') || '')) ? 'spell' : 'monster');
  const MENU_DEFAULT = kind => kindPlays(kind).map(([play]) => ({ play, shown: true }));
  // Stored as { v: 2, monster: [...] | null, spell: [...] | null }, each [{ play, shown } | { title }]; the single order of v1
  // ({ v: 1, items }) is read for both, each keeping its own plays. Anything else, a malformed item or a play listed twice: null
  // (DuelingBook's order). Plays this version does not know, or that this kind never has, are dropped; known plays the list lacks are
  // added at its end, shown.
  function cleanList(list, kind) {
    if (!Array.isArray(list) || list.length > 300) return null;
    const known = new Set(kindPlays(kind).map(([play]) => play)), seen = new Set(), items = [];
    for (const item of list) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      if ('title' in item) { if (typeof item.title !== 'string' || 'play' in item) return null; items.push({ title: item.title.replace(/\s+/g, ' ').slice(0, 40) }); continue; }
      if (typeof item.play !== 'string' || typeof item.shown !== 'boolean' || seen.has(item.play)) return null;
      seen.add(item.play); if (known.has(item.play)) items.push({ play: item.play, shown: item.shown });
    }
    for (const [play] of kindPlays(kind)) if (!seen.has(play)) items.push({ play, shown: true });
    return items;
  }
  function cleanMenu(raw, kind = 'monster') {
    if (!raw || typeof raw !== 'object') return null;
    if (raw.v === 1) return cleanList(raw.items, menuKind(kind));
    if (raw.v === 2) return raw[menuKind(kind)] == null ? null : cleanList(raw[menuKind(kind)], menuKind(kind));
    return null;
  }
  const plainMenu = (items, kind) => !items || JSON.stringify(items) === JSON.stringify(MENU_DEFAULT(menuKind(kind)));
  const storedMenu = () => { try { const text = localStorage.getItem(MENU_KEY); return text == null ? null : JSON.parse(text); } catch { return null; } };
  // The player's order for that kind, or null when there is none (or it is DuelingBook's).
  function readMenu(kind = 'monster') {
    const items = cleanMenu(storedMenu(), kind);
    return plainMenu(items, kind) ? null : items;
  }
  // Saves one kind's order (the other kept as it is); a v1 store is turned into v2 on the way. null: that kind back to DuelingBook's.
  function saveMenu(items, kind = 'monster') {
    kind = menuKind(kind);
    const raw = storedMenu(), next = { v: 2 };
    for (const k of MENU_KINDS) { const list = k === kind ? (items == null ? null : cleanList(items, k)) : cleanMenu(raw, k); next[k] = plainMenu(list, k) ? null : list; }
    try { if (!next.monster && !next.spell) localStorage.removeItem(MENU_KEY); else localStorage.setItem(MENU_KEY, JSON.stringify(next)); } catch {}
    return next[kind];
  }
  function resetMenu(kind) {
    if (kind == null) { try { localStorage.removeItem(MENU_KEY); } catch {} return null; }
    return saveMenu(null, kind);
  }
  // A card's own event (Resolve Effect, Look at cards, Banish top 3 cards…): any code that is not one of MENU_PLAYS.
  const MENU_CODES = new Set(MENU_PLAYS.map(([play]) => play));
  const cardEvent = code => !MENU_CODES.has(code);
  // rows: [{ code, … }] in DuelingBook's order, Spellspeed's extras after. The card's own events first, in their own group (key
  // 'events'), in DuelingBook's order and never hidden; then shown rows by the player's order, each run of them under its title (a
  // title with no shown row for this card is left out); plays the list does not name after them in DuelingBook's order; hidden plays
  // in `more`.
  function arrangeMenu(rows, items) {
    const events = rows.filter(row => cardEvent(row.code)), plays = rows.filter(row => !cardEvent(row.code));
    const groups = events.length ? [{ key: 'events', title: '', rows: events }] : [];
    if (!items) { if (plays.length) groups.push({ title: '', rows: plays }); return { groups, more: [] }; }
    rows = plays;
    const at = new Map(); let title = null;
    items.forEach((item, index) => { if ('title' in item) title = item; else at.set(item.play, { index, title, shown: item.shown }); });
    const more = [], rest = rows.filter(row => !at.has(row.code));
    for (const row of rows.filter(row => at.has(row.code)).sort((a, b) => at.get(a.code).index - at.get(b.code).index)) {
      const spot = at.get(row.code);
      if (!spot.shown) { more.push(row); continue; }
      const last = groups[groups.length - 1];
      if (last && last.key === spot.title) last.rows.push(row); else groups.push({ key: spot.title, title: spot.title?.title.trim() || '', rows: [row] });
    }
    if (rest.length) groups.push({ key: 'rest', title: '', rows: rest });
    return { groups, more };
  }
  const PHASES = [['DP', 'enterDPE', 'Draw Phase'], ['SP', 'enterSPE', 'Standby Phase'], ['M1', 'enterM1E', 'Main Phase 1'],
    ['BP', 'enterBPE', 'Battle Phase'], ['M2', 'enterM2E', 'Main Phase 2'], ['EP', 'enterEPE', 'End Phase']];
  const CHIP_LABELS = { 'SS ATK': 'S. Summon ATK', 'SS DEF': 'DEF', 'Normal Summon': 'Normal', 'Set monster': 'Set',
    'Activate ST': 'Activate', 'Set ST': 'Set', 'To ST': 'Place' };
  // DuelingBook's play names as the log says them. A draw is "Drew" (user, 2026-11-29: the log read like an add to the hand, a search).
  const VERBS = { 'Normal Summon': 'Normal Summon', 'Set monster': 'Set', 'SS ATK': 'Special Summon', 'SS DEF': 'Special Summon in DEF',
    'Activate ST': 'Activate', 'Set ST': 'Set', 'To ST': 'Place', 'Activate Field Spell': 'Activate', 'Set Field Spell': 'Set',
    'To GY': 'Send to GY', Banish: 'Banish', 'Banish FD': 'Banish face-down', 'To hand': 'Add to hand', 'To T Deck': 'Return to Deck (top)',
    'To B Deck': 'Return to Deck (bottom)', 'To ED': 'Return to Extra Deck', 'To ED FU': 'Add face-up to Extra Deck', 'Draw card': 'Drew',
    Attack: 'Attack', 'Attack directly': 'Attack directly', Move: 'Move', Attach: 'Attach', Overlay: 'Overlay', 'OL ATK': 'Xyz Summon',
    'OL DEF': 'Xyz Summon in DEF', Detach: 'Detach', 'Flip Summon': 'Flip Summon', Flip: 'Flip', 'To ATK': 'Change to ATK', 'To DEF': 'Change to DEF',
    Activate: 'Activate', Reveal: 'Reveal', Declare: 'Declare', Target: 'Target', Mill: 'Mill', 'Shuffle deck': 'Shuffle the Deck',
    'Summon token': 'Summon a token', 'Shuffle hand': 'Shuffle the hand', 'Edit stats': 'Change ATK/DEF',
    // Public: the whole Extra Deck shown to the opponent (a real duel left no row for it, 2026-11-26).
    'Show ED': 'Showed their Extra Deck', 'Show Extra Deck': 'Showed their Extra Deck' };
  // Plays that are not card moves of their own (chat comes from duelChatPrint, coins and dice from addLine, phases from
  // the phase globals).
  const SKIP = /^(?:Add counter|Remove counter|Typing|Good|Stop good|Thinking|Duel message|View|Stop viewing|Enter |End turn|Start turn|Coin|Die|Ping|Pong)/;
  // On a replay page the duel comes from the replay model (RP.world); everywhere else G is the page itself.
  // The first-launch showcase (docs/spellspeed-onboarding-showcase.md): a written recording played over the same stand-in world as
  // a replay, on a DuelingBook page with no duel; no timeline bar, no replay keys, driven by showcase.js.
  const SHOW = document.documentElement.dataset.spShowcase === '1';
  const REPLAY = SHOW || /^\/replay(?:\.php)?\/?$/.test(location.pathname);
  let RP = null;
  const BAR = SHOW ? 0 : 74;
  const G = !REPLAY ? window : new Proxy(window, { get: (t, k) => {
    if (RP?.world && k in RP.world) return RP.world[k];
    const v = t[k];
    return k === 'getComputedStyle' ? v.bind(t) : v;
  }, has: (t, k) => !!RP?.world && k in RP.world || k in t });
  const IMG = 'https://images.duelingbook.com/';
  const RATIO = 86 / 59;
  const data = (card, key) => { try { return card?.data?.(key); } catch { return undefined; } };
  const front = card => data(card, 'cardfront');
  const fdata = (card, key) => { const f = front(card); try { return f?.data?.(key); } catch { return undefined; } };
  const list = value => Array.isArray(value) ? value : [];
  const same = (a, b) => !!a && !!b && (a === b || (a[0] != null && a[0] === b[0]));
  const includes = (arr, card) => list(arr).some(item => same(item, card));
  const warn = error => { try { console.warn('Spellspeed own view:', error); } catch {} };

  function artOf(card) {
    if (card?.rp) { const n = Number(fdata(card, 'id')); return n > 0 ? `${IMG}low-res/${n}.jpg` : ''; }
    const node = card?.[0]?.querySelector?.('img.pic');
    const value = node?.getAttribute('src');
    if (value && !/blank\./.test(value)) return value;
    const id = fdata(card, 'id');
    return Number.isFinite(Number(id)) && Number(id) > 0 ? `${IMG}low-res/${Number(id)}.jpg` : '';
  }
  function backOf(card) {
    const sleeve = data(card, 'sleeve');
    return typeof sleeve === 'string' && /^[\w.-]+$/.test(sleeve) ? `${IMG}sleeves/${sleeve}` : `${IMG}sleeves/1.jpg`;
  }
  const artNamed = name => { const n = Number(cardCatalog().names.get(refKey(name))?.id); return n > 0 ? `${IMG}low-res/${n}.jpg` : ''; };
  const nameOf = card => String(fdata(card, 'name') || '');
  // What one card shows. `seen` is false for cards whose face this player may not see (the opponent's hand, face-down
  // cards of the opponent, Deck cards): only the sleeve is given then, never the name, the art or DuelingBook's card id.
  // A number per DuelingBook card element, only for cards whose id this view may use (never for the opponent's hidden cards).
  const cardKeys = new WeakMap();
  let lastCardKey = 0;
  const keyOf = card => { const node = card?.[0]; if (!node) return null; if (!cardKeys.has(node)) cardKeys.set(node, ++lastCardKey); return cardKeys.get(node); };
  // A replay's format and point values belong to the recording. The live catalogue can change between the duel and playback.
  const GENESYS = ['yr', 'yu'];
  function genesysOn(w = G) {
    if (RP) return GENESYS.includes(String(RP.json?.format || ''));
    try { if (typeof window.isGenesys === 'function') return window.isGenesys() === true; } catch {}
    return !!window.duelId && GENESYS.includes(String(window.duelFormat || ''));
  }
  // The board DuelingBook draws for this duel (rules.js duelBoard: Rush, Speed, links, Goat / Edison / Genesys, Classic) and what
  // it has. The Extra Monster Zones are there only on the links board: the same rule for the board, the zones offered and the drops
  // (review #9). Genesys plays on the Goat board (DuelingBook's isGoat()), with none; and none in Genesys even with links (no Link
  // Monsters there: the night build's rule, kept).
  const boardOf = (w = G) => window.DBLiteRules?.duelBoard?.(w) || (w.rush ? 'rush' : w.speed ? 'speed' : 'links');
  const shapeOf = (w = G) => window.DBLiteRules?.boardShape?.(boardOf(w)) || { zones: w.speed || w.rush ? 3 : 5, emz: !!w.links && !w.rush && !w.speed, pendulum: 'st', skill: false, banished: true };
  const emzOn = (w = G) => shapeOf(w).emz && !genesysOn(w);
  const pointsById = id => { let n = 0; try { n = Number(window.getPoints?.(id)) || 0; } catch {} return n > 0 ? n : 0; };
  function recordedPoints(value) {
    if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value.trim()))) return null;
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }
  function pointsOf(card) {
    const n = recordedPoints(fdata(card, 'points'));
    return n === null && !RP ? pointsById(fdata(card, 'id')) : n;
  }
  function referencePoints(record) {
    if (!RP) return recordedPoints(record.points) ?? pointsById(record.id);
    // A linked name can come from today's catalogue. Only visible records from this replay establish a historical value.
    for (const cs of seenCards(RP.model.states[RP.pos]).values()) {
      if (cs.front && cs.front.id === record.id) return recordedPoints(cs.front.points);
    }
    return null;
  }
  function cardView(card, { slot = '', seen = true, mine = false } = {}) {
    if (!card) return null;
    const faceDown = data(card, 'face_down') === true;
    const known = seen && fdata(card, 'initialized') !== false && !!fdata(card, 'name');
    // `mine` is the bottom side of the board; the copy of a card whose face is not shown is given only to the duelist it
    // belongs to, in their live duel (to drag it). A watcher's or a replay's sleeve has no number: its place keys it.
    const id = known || mine && !RP && !watching() ? data(card, 'id') ?? null : null;
    const view = { id, key: id == null ? null : keyOf(card), prev: id == null ? [] : list(data(card, 'prev_ids')).map(String), slot, mine, faceDown, back: backOf(card),
      def: data(card, 'inDEF') === true, known, name: '', art: '', kind: '', atk: '', defv: '', level: 0, materials: list(data(card, 'xyz_arr')).length, mats: list(data(card, 'xyz_arr')).slice(0, 5).map(m => String(data(m, 'id') ?? '')), counters: 0 };
    if (known) Object.assign(view, { name: nameOf(card), art: artOf(card), kind: String(fdata(card, 'card_type') || ''),
      atk: fdata(card, 'atk') ?? '', defv: fdata(card, 'def') ?? '', level: Number(fdata(card, 'level')) || 0,
      counters: faceDown ? 0 : Number(data(card, 'counters')) || 0, color: String(fdata(card, 'monster_color') || ''), link: !!fdata(card, 'is_link') || fdata(card, 'monster_color') === 'Link' });
    if (known && genesysOn()) view.gp = pointsOf(card);
    return view;
  }
  function currentStats(label, view) {
    let text = '';
    try { text = typeof label?.text === 'function' ? label.text() : label?.textContent || ''; } catch {}
    const m = /(-?\d+|\?)\s*(?:\/\s*(-?\d+|\?))?/.exec(String(text).trim());
    const atk = m ? m[1] : String(view.atk), def = m && m[2] != null ? m[2] : String(view.defv);
    return { atk, def };
  }
  // What a player signals now, as DuelingBook shows it on their avatar: thinking stays until their next play, OK for about
  // two seconds, a held OK ("Keep going") until they stop it.
  const signals = new WeakMap();
  // Not `visibility`: Spellspeed hides DuelingBook's small icon that way while the signal lasts (seen live).
  const shows = node => { try { if (!node?.isConnected) return false; const look = getComputedStyle(node); return look.display !== 'none' && Number(look.opacity === '' ? 1 : look.opacity) > 0.05; } catch { return false; } };
  function signalOf(p) {
    if (p.still_good === true) return 'keep';
    const last = signals.get(p);
    if (last?.kind === 'ok' && Date.now() - last.at < 2200) return 'ok';
    // A signal starts from DuelingBook's own call (hooked); its picture says when the thinking ends.
    return last?.kind === 'think' && (Date.now() - last.at < 400 || shows(p.thinking?.[0])) ? 'think' : '';
  }
  // "Viewing Graveyard", typing: DuelingBook's own lines beside the avatar.
  // DuelingBook shows its typing dots for a Thinking signal too (its Thinking handler calls typingE(player), 5 s; client
  // 2026-11-24); a real Typing calls typingE(player, data). Dots within 5.5 s of a Thinking, with no real Typing since, are the signal's.
  const typedAt = new WeakMap(), thoughtAt = new WeakMap();
  function typingFor(p) {
    const think = p && thoughtAt.get(p);
    return !think || Date.now() - think > 5500 || (typedAt.get(p) || 0) >= think;
  }
  function statusOf(n) {
    if (shows(document.getElementById(`bubbles${n}`)) && typingFor(G[`player${n}`])) return 'Typing\u2026';
    const line = document.getElementById(`status${n}`), text = String(line?.querySelector('.status_txt')?.textContent || '').replace(/\s+/g, ' ').trim();
    // Spellspeed may hide DuelingBook's "Viewing …" line (its eye replaces it): the text is what counts.
    return /^Viewing /.test(text) || shows(line) ? text : '';
  }
  function side(p, mine, links) {
    if (!p) return null;
    const own = RP ? RP.show === 2 || RP.show === 1 && mine : mine && !watching(); // a watcher sees neither hand, even a card that was shown once
    const slots = prefix => Array.from({ length: 5 }, (_, i) => {
      const card = p[`${prefix}${i + 1}`];
      const view = cardView(card, { slot: `${prefix}${i + 1}`, seen: own || data(card, 'face_down') !== true, mine });
      // The ATK/DEF DuelingBook shows on the field (its label `mN_txt`, kept up to date by its own handlers), against
      // the printed values: raised shows blue, lowered red.
      if (view && prefix === 'm' && view.known && !view.faceDown) view.cur = currentStats(p[`m${i + 1}_txt`], view);
      return view;
    });
    // DuelingBook keeps a pile's newest card at index 0 and paints it on top (seen live 2026-11-24, Graveyard).
    const pile = (arr, faceShown) => { const top = list(arr)[0]; return top ? cardView(top, { seen: faceShown(top), mine }) : null; };
    const m = slots('m'), s = slots('s');
    const any = list(p.all_cards_arr)[0] || list(p.main_arr)[0] || list(p.hand_arr)[0];
    // DuelingBook's opponent rows are mirrored: their Zone 1 is on the right as you look at the board.
    return {
      name: typeof p.username === 'string' ? p.username : '', lp: Number(p.lifepoints) || 0, good: p.still_good === true, signal: signalOf(p), status: RP ? '' : statusOf(mine ? 1 : 2), back: backOf(any),
      hand: list(p.hand_arr).map((card, i) => cardView(card, { slot: `h${i}`, seen: own || data(card, 'face_up') === true, mine })),
      m: mine ? m : m.reverse(), s: mine ? s : s.reverse(),
      field: cardView(p.fieldSpell, { slot: 'f', seen: own || data(p.fieldSpell, 'face_down') !== true, mine }),
      pendulum: [cardView(p.pendulumLeft, { slot: 'pl', mine }), cardView(p.pendulumRight, { slot: 'pr', mine })],
      // A Speed Duel's Skill card (DuelingBook's skillCard): its face only when shown, as a Set card.
      skill: cardView(p.skillCard, { slot: 'sk', seen: own || data(p.skillCard, 'face_down') !== true, mine }),
      deck: list(p.main_arr).length, extra: list(p.extra_arr).length, grave: list(p.grave_arr).length, banished: list(p.banished_arr).length,
      graveTop: pile(p.grave_arr, () => true),
      banishedTop: pile(p.banished_arr, card => own || data(card, 'face_down') !== true),
      extraTop: list(p.extra_arr).length && data(p.extra_arr[0], 'face_down') === false ? cardView(p.extra_arr[0], { mine }) : null,
      links, gpts: genesysOn() ? deckPoints(p, mine && !RP && !watching()) : null
    };
  }
  // A player's Genesys points: your own whole deck (its list as Spellspeed knows it), else what this viewer has seen of theirs.
  function deckPoints(p, own) {
    if (own) {
      const saved = savedPiles()[deckName()], names = [...list(saved?.main), ...list(saved?.extra)];
      if (names.length) return { n: names.reduce((sum, name) => sum + pointsById(cardCatalog().names.get(refKey(name))?.id), 0), all: true };
    }
    const n = list(p.all_cards_arr).filter(card => data(card, 'owner') === p && canSee(card) && data(card, 'face_down') !== true && nameOf(card)).reduce((sum, card) => sum + pointsOf(card), 0);
    return n ? { n, all: false } : null;
  }
  function isMyTurn(w = G) {
    const t = w.turn_player, p = w.player1;
    return !!t && !!p && (t === p || (typeof t.username === 'string' && t.username === p.username));
  }
  function snapshot(w = G) {
    const me = w.player1, opp = w.player2, links = !!w.links && !w.rush;
    // One card, one cell: DuelingBook may list a card in a Monster Zone and an Extra Monster Zone at once (seen spectating, after an
    // attack: the kept card then flew between the two cells at every redraw). Its own zones come first, as findPlace reads them.
    const inZone = card => [me, opp].some(p => p && Array.from({ length: 5 }, (_, i) => i + 1).some(i => same(p[`m${i}`], card) || same(p[`s${i}`], card)));
    const emz = [w.linkLeft, w.linkRight].map((card, i) => {
      if (!card || inZone(card) || i && same(w.linkLeft, card)) return null;
      const mine = data(card, 'controller') === me;
      const view = cardView(card, { slot: i ? 'lr' : 'll', mine, seen: mine && !watching() || data(card, 'face_down') !== true });
      let label = null;
      try { label = w.getStatsTextByCard?.(card); } catch {}
      if (view?.known && !view.faceDown && label?.length) view.cur = currentStats(label, view);
      return view;
    });
    const phase = typeof w.currentPhase === 'string' ? w.currentPhase : '';
    const turn = { n: turnNumber(w), phase, mine: isMyTurn(w), name: typeof w.turn_player?.username === 'string' ? w.turn_player.username : '',
      start: !phase && !!me && list(w.players)[0]?.username === me.username };
    const genesys = genesysOn(w), board = boardOf(w), shape = { ...shapeOf(w), emz: emzOn(w) };
    return { me: side(me, true, links), opp: side(opp, false, links), emz, links, genesys, board, shape, turn, solo: !!w.solo,
      inDuel: typeof w.currentLabel === 'string' && w.currentLabel.indexOf('duel_start') === 0 };
  }
  function signature(snap) {
    const cv = v => v ? `${v.id}:${v.faceDown ? 1 : 0}${v.def ? 1 : 0}${v.known ? 1 : 0}${v.materials}.${v.mats.join('+')}.${v.counters}:${v.gp ?? ''}${v.cur ? `:${v.cur.atk}/${v.cur.def}` : ''}` : '-';
    const sd = s => s ? [s.name, s.lp, s.good ? 1 : 0, s.signal, s.status, s.hand.map(cv), s.m.map(cv), s.s.map(cv), cv(s.field), s.pendulum.map(cv), cv(s.skill), s.deck, s.extra,
      s.grave, s.banished, cv(s.graveTop), cv(s.banishedTop), cv(s.extraTop)].join('|') : '';
    const t = snap.turn || {};
    return [snap.inDuel, snap.board, sd(snap.me), sd(snap.opp), snap.emz.map(cv), t.n, t.phase, t.mine ? 1 : 0, t.start ? 1 : 0].join('#');
  }
  // One of three arrangements from the window size (spec "Layout"); cards as large as the space allows. Card height is
  // 86/59 of its width. Wide: inspector + turn panel (22 %) | board | log (24 %). Compact: a turn bar on top, the log
  // beside (at least 240 px). Phone: a top line, the board and the hand, a bottom bar; the log is a sheet.
  // cols: the board's columns, 7 (Deck / Extra, five zones, Extra / Deck), or 9 when the Spellspeed look adds an outer column each side
  // (the Classic board's Pendulum Zones, a Speed Duel's Skill cards): those columns are zones too.
  function layout(width, height, grow = 0, cols = 7, columns = null) {
    const W = Math.max(280, Math.floor(width)), H = Math.max(320, Math.floor(height));
    const mode = W < 600 || H > W ? 'phone' : W >= 1100 && W / H > 1.15 ? 'wide' : 'compact';
    const phone = mode === 'phone';
    const pad = phone ? 4 : 8, gg = phone ? 0 : pad;
    const gap = phone ? 3 : Math.max(4, Math.min(8, Math.round(Math.min(W, H) / 120)));
    const db = !phone;
    const left = columns?.left ?? (mode === 'wide' ? Math.round(W * (db ? 0.18 : 0.22)) + grow : 0);
    const right = columns?.right ?? (mode === 'wide' ? Math.round(W * (db ? 0.21 : 0.24)) + grow : mode === 'compact' ? Math.max(240, Math.round(W * 0.26)) + grow * 2 : 0);
    const top = phone ? 36 : left < 100 && right < 100 ? 30 : 0, bottom = phone ? 56 : 0;
    const rightSpace = right || columns?.endRail || 0;
    const stageW = W - pad * 2 - left - rightSpace - (left ? gg : 0) - (rightSpace ? gg : 0);
    // Base (not on phones) keeps DuelingBook's own field: square zones, the controls between the Extra Monster Zones.
    // Compact has two grid rows (top bar, stage) and so one row gap even when the top row is 0 high (seen live at 640 x 360: the hand
    // ran 3 px past the stage, 5 px from the window's foot).
    const stageH = H - pad * 2 - top - bottom - (top || mode === 'compact' ? gg : 0) - (bottom ? gg : 0);
    // Opponent's hand peeking from the top (in card heights) and your hand (in card sizes).
    const peek = phone ? 0 : db ? 0.36 : 0.42, handScale = phone ? 1.45 : mode === 'wide' ? 1.12 : 1;
    const blocks = phone ? 1 : 2;
    const byWidth = (stageW - gap * (cols - 1)) / cols;
    const byHeight = (stageH - gap * (4 + blocks + 1)) / ((5 + peek + handScale) * RATIO);
    const cw = Math.max(20, Math.floor(Math.min(byWidth, byHeight)));
    const ch = Math.round(cw * RATIO);
    const zw = db ? Math.max(cw, Math.min(Math.round(ch * (mode === 'compact' ? 1.3 : 1)), Math.floor((stageW - (flat() ? 0 : 48) - cw * 2 - gap * (cols - 1)) / (cols - 2)))) : cw;
    const boardW = cw * 2 + zw * (cols - 2) + gap * (cols - 1), boardH = ch * 5 + gap * 4, peekH = Math.round(ch * peek);
    const handW = Math.max(phone ? 44 : 20, Math.floor(cw * handScale)), handH = Math.round(handW * RATIO);
    const free = stageH - peekH - boardH - handH - gap * (blocks + 1);
    // Base leaves the ends of the hand's row to the buttons (hand tools on the left, Thinking / OK and Shuffle on the right).
    // Wide: Show / Menu live in the left column and only Shuffle's glyph stands at the hand's end (polish #8, #9): the hand takes the room.
    const ends = mode === 'compact' ? 100 : 112, rowW = Math.min(stageW, boardW + (mode === 'wide' ? 90 : 0)), endsAt = Math.floor((stageW - rowW) / 2);
    // The hand never runs wider than the board (polish #1: its cards lay under the log column).
    const handRoom = phone ? stageW : db ? Math.min(boardW, Math.max(handW * 2, rowW - ends * 2)) : Math.min(stageW, boardW + cw * 2);
    const ui = mode === 'wide' ? Math.max(1, Math.min(1.45, Math.round(Math.min(W / 1600, H / 813) * 20) / 20)) : 1; // text beside the field, larger on a large window
    // The side columns stand closer to the board: half of the room between a column and the board goes to the column (player,
    // 2026-11-26), always leaving 36 px beside the board for the glyph at the hand's end.
    if (!grow && !phone && !columns) {
      const side = pad + gg + (stageW - boardW) / 2, take = Math.floor(Math.min(side / 2, (stageW - boardW) / 2 - 36));
      if (take > 0) return layout(width, height, take, cols);
    }
    return { mode, ui, W, H, pad, gg, gap, left, right, top, bottom, db, zw, cols, ends, endsAt, stageW, stageH, cw, ch, boardW, boardH, peekH, handW, handH, handRoom,
      handRowsMax: phone && free >= handH + gap ? 2 : 1, lpSize: phone ? 22 : 30, names: cw >= 64 };
  }
  // Where a hand card sits: overlap once the cards no longer fit the room.
  function handSteps(count, cardWidth, room, gap) {
    if (count <= 0) return { step: 0, start: 0 };
    const natural = count * cardWidth + (count - 1) * gap;
    const step = natural <= room ? cardWidth + gap : count > 1 ? (room - cardWidth) / (count - 1) : 0;
    const total = (count - 1) * step + cardWidth;
    return { step, start: Math.max(0, (room - total) / 2) };
  }
  // Rows for a hand: a second row (phones) once a card would show less than minStep pixels.
  function handPlan(count, cardWidth, room, gap, minStep = 0, maxRows = 1) {
    const fits = n => n <= 1 || Math.min(cardWidth + gap, (room - cardWidth) / (n - 1)) >= minStep;
    let rows = 1;
    while (rows < maxRows && !fits(Math.ceil(count / rows))) rows++;
    const per = Math.ceil(count / rows) || 0, positions = [];
    for (let r = 0; r < rows; r++) {
      const n = Math.max(0, Math.min(per, count - r * per));
      const { step, start } = handSteps(n, cardWidth, room, gap);
      for (let i = 0; i < n; i++) positions.push({ x: start + i * step, row: r });
    }
    return { rows, positions };
  }
  // Free zones for a play needing one, as DuelingBook's zone-choice slot names (m1…, s1…, ll, lr).
  function freeZones(play, card, w = G) {
    const p = w.player1;
    if (!p) return [];
    const count = w.duel_links || w.speed || w.rush ? 3 : 5;
    if (MONSTER_PLAYS.includes(play)) {
      const zones = Array.from({ length: count }, (_, i) => `m${i + 1}`).filter(z => !p[z]);
      const fromExtra = includes(p.extra_arr, card);
      if (emzOn(w) && fromExtra) { if (!w.linkLeft) zones.push('ll'); if (!w.linkRight) zones.push('lr'); }
      return zones;
    }
    if (SPELL_PLAYS.includes(play)) return Array.from({ length: count }, (_, i) => `s${i + 1}`).filter(z => !p[z]);
    return [];
  }
  const selectId = zone => zone === 'll' ? 'link_left_select' : zone === 'lr' ? 'link_right_select' : zone === 'f' ? 'field_spell1_select' : `${zone}_select`;
  const zoneName = zone => zone === 'll' ? 'EMZ L' : zone === 'lr' ? 'EMZ R' : String(zone).toUpperCase();
  // DuelingBook's own menu for a card, captured without showing it (same technique as Spellspeed's drag).
  function menuEntries(card, w = G) {
    if (typeof w.cardMenuE !== 'function' || typeof w.showMenu !== 'function' || !card?.find) return [];
    const original = w.showMenu, previousCard = w.menu_card, previousReason = w.menu_reason;
    let entries = [];
    w.showMenu = function (target, items) {
      if (target?.[0] === card[0] && Array.isArray(items)) entries = items
        .filter(item => item && typeof item.data === 'string')
        .map(item => ({ data: item.data, label: typeof item.label === 'string' && item.label ? item.label : item.data }));
    };
    w.menu_card = null;
    try { w.cardMenuE.call(card.find('.content:first')[0]); } catch (error) { entries = []; warn(error); }
    finally { w.showMenu = original; w.menu_card = previousCard; w.menu_reason = previousReason; }
    return window.DBLiteRules.addFieldZoneEntries(card, entries, w.player1);
  }
  // DuelingBook's Deck and Extra Deck pile menus (Show, Shuffle, Mill, View…), captured like Spellspeed's pileEntries:
  // DuelingBook builds them only while no list is open, so `viewing` is cleared for the call and always restored.
  function pileEntries(zone, w = G) {
    const build = ({ Deck: w.showDeckMenu, 'Extra Deck': w.showExtraDeckMenu })[zone];
    const pile = w.player1?.[zone === 'Deck' ? 'main_arr' : 'extra_arr'];
    if (typeof build !== 'function' || typeof w.showMenu !== 'function' || !list(pile).length) return [];
    const original = w.showMenu, previousCard = w.menu_card, previousReason = w.menu_reason, previousViewing = w.viewing;
    let choices = [];
    w.showMenu = function (target, entries) {
      if (same(target, pile[0]) && Array.isArray(entries)) choices = entries
        .filter(entry => entry && typeof entry.data === 'string')
        .map(entry => ({ data: entry.data, label: typeof entry.label === 'string' && entry.label ? entry.label : entry.data }));
    };
    w.menu_card = null; w.viewing = '';
    try { build(); } catch (error) { choices = []; warn(error); }
    finally { w.showMenu = original; w.menu_card = previousCard; w.menu_reason = previousReason; w.viewing = previousViewing; }
    return choices;
  }
  // Is DuelingBook still playing an action? Then a new play waits (the queue runs one action at a time).
  function busy(w = G, card) {
    if (list(w.actionsQueue).length || w.stopQueue === true) return 'DuelingBook is still playing the last action.';
    try { if (card && w.TweenMax?.isTweening?.(card)) return 'That card is still moving.'; } catch {}
    return '';
  }
  // Steps the own view does not draw: DuelingBook's screen is shown until they are over. `ownViewer` is the title of
  // the list our pile viewer opened through DuelingBook's opener; only that exact list stays in this view.
  function fallbackReason(w = G, zoneMode = false, ownViewer = '') {
    const d = w.document;
    // Hidden by its own style (DuelingBook's way): no computed style read, which forced a style pass in each redraw.
    const shown = node => { if (!node || node.style?.display === 'none') return false; const st = w.getComputedStyle?.(node);
      if (st?.display === 'none' || st?.visibility === 'hidden') return false;
      const r = node.getBoundingClientRect?.(); return !!r && r.width > 0 && r.height > 0; };
    // Solo setup (workbench.js) deals a chosen hand through DuelingBook's Deck list: the view stays (user, 2026-12-01: New hand
    // switched to DuelingBook's screen while dealing).
    const soloDealing = !!d.documentElement?.classList.contains('dblite-solo-dealing');
    if (!soloDealing && typeof w.viewing === 'string' && w.viewing && w.viewing !== ownViewer) return `DuelingBook's ${w.viewing} list`;
    if (RP && w === G) return '';
    // The end of a duel keeps this view in the look the player chose, for a duelist and a watcher: DuelingBook's "You Lose!" / "You
    // Win!" box (#msg), a rematch question (#confirm) and a watcher's "Duel Over" notice (#over) are drawn here like its other boxes
    // (player reports, 2026-11-27: its old screen came back at the end and looked bad; 2026-11-30: the same when watching).
    if (w.tag_duel) return 'a tag duel';
    if (w.attacking_card || w.overlaying_card) return 'a target choice';
    if (!zoneMode && [...(d.querySelectorAll?.('#select_zones > div') || [])].some(shown)) return "DuelingBook's zone choice";
    for (const id of ['token_select']) if (shown(d.getElementById?.(id))) return 'a DuelingBook dialog';
    return '';
  }
  // While a redraw runs nothing moves in DuelingBook's state: every card, its id and its place are looked up once for all of it
  // (each card's place and front used to be searched for from scratch, over 120 cards, dozens of times a redraw).
  let looked = null;
  function withBoard(run) { if (looked) return run(); looked = {}; try { return run(); } finally { looked = null; } }
  // Every card of both players DuelingBook knows about, materials included.
  function allCards(w = G) {
    if (looked && w === G) return looked.cards ||= collectCards(w);
    return collectCards(w);
  }
  function collectCards(w) {
    const out = new Set();
    const push = card => { if (card) out.add(card); };
    for (const p of [w.player1, w.player2]) {
      if (!p) continue;
      for (const key of ['hand_arr', 'grave_arr', 'banished_arr', 'extra_arr', 'main_arr', 'all_cards_arr']) list(p[key]).forEach(push);
      for (const key of ['m1', 'm2', 'm3', 'm4', 'm5', 's1', 's2', 's3', 's4', 's5', 'fieldSpell', 'pendulumLeft', 'pendulumRight', 'skillCard']) push(p[key]);
    }
    push(w.linkLeft); push(w.linkRight);
    for (const host of [...out]) list(data(host, 'xyz_arr')).forEach(push);
    return [...out];
  }
  // The card behind a DuelingBook card id, also when DuelingBook gave it a new id since (prev_ids).
  function findCard(id, w = G) {
    if (id == null || id === '') return null;
    const key = String(id);
    if (looked && w === G) {
      if (!looked.ids) {
        looked.ids = new Map(); const prev = new Map();
        for (const card of allCards(w)) { const own = String(data(card, 'id')); if (!looked.ids.has(own)) looked.ids.set(own, card); for (const p of list(data(card, 'prev_ids'))) if (!prev.has(String(p))) prev.set(String(p), card); }
        for (const [p, card] of prev) if (!looked.ids.has(p)) looked.ids.set(p, card);
      }
      return looked.ids.get(key) || null;
    }
    const pool = allCards(w);
    return pool.find(card => String(data(card, 'id')) === key) ||
      pool.find(card => list(data(card, 'prev_ids')).some(prev => String(prev) === key)) || null;
  }
  // The card a drawn card node stands for: by its own key first (tokens may share an id: audit A #6, a click on the second token
  // opened the first one's menu), else by its id.
  function nodeCard(node) {
    const id = node?.dataset?.cardId, key = node?.dataset?.key;
    if (id == null || id === '') return null;
    if (key && /^c\d+$/.test(key)) { const n = Number(key.slice(1)), hit = allCards(G).find(card => card?.[0] && cardKeys.get(card[0]) === n); if (hit) return hit; }
    return findCard(id);
  }
  // Where a card is: whose side and which zone, in the log's words.
  function locate(card, w = G) {
    if (!card) return null;
    if (looked && w === G) {
      const places = looked.places ||= new Map(), key = card[0] ?? card;
      if (!places.has(key)) places.set(key, findPlace(card, w));
      return places.get(key);
    }
    return findPlace(card, w);
  }
  function findPlace(card, w) {
    for (const [p, who] of [[w.player1, 'me'], [w.player2, 'opp']]) {
      if (!p) continue;
      for (let i = 1; i <= 5; i++) {
        if (same(p[`m${i}`], card)) return { who, zone: `M${i}` };
        if (same(p[`s${i}`], card)) return { who, zone: `S${i}` };
      }
      if (same(p.fieldSpell, card)) return { who, zone: 'Field' };
      if (same(p.pendulumLeft, card) || same(p.pendulumRight, card)) return { who, zone: 'Pendulum' };
      if (same(p.skillCard, card)) return { who, zone: 'Skill' };
      for (const [key, zone] of [['hand_arr', 'Hand'], ['grave_arr', 'GY'], ['banished_arr', 'Banished'], ['extra_arr', 'Extra Deck'], ['main_arr', 'Deck']])
        if (includes(p[key], card)) return { who, zone };
    }
    for (const [host, zone] of [[w.linkLeft, 'EMZ'], [w.linkRight, 'EMZ']])
      if (same(host, card)) return { who: data(card, 'controller') === w.player2 ? 'opp' : 'me', zone };
    for (const host of allCards(w)) if (includes(data(host, 'xyz_arr'), card)) {
      const at = locate(host, w);
      return at ? { who: at.who, zone: 'material' } : null;
    }
    return null;
  }
  // May the player see this card's face? Your own cards except the Deck (unless you are viewing it); the opponent's
  // Graveyard, face-up cards and revealed hand cards.
  // Someone else's duel: nothing to play, both hands hidden, chat goes to the watchers.
  const watching = (w = G) => w.duelist === false;
  function canSee(card, w = G) {
    const at = locate(card, w);
    if (!at) return false;
    if (RP) return at.zone === 'Hand' ? RP.show === 2 || RP.show === 1 && at.who === 'me' || data(card, 'face_up') === true : at.zone === 'Deck' ? false : RP.show === 2 || RP.show === 1 && at.who === 'me' || data(card, 'face_down') !== true || at.zone === 'GY';
    if (at.zone === 'material') return data(card, 'face_down') !== true || !watching(w) && data(card, 'owner') === w.player1;
    if (at.who === 'me' && !watching(w)) return at.zone !== 'Deck' || w.viewing === 'Deck';
    if (at.zone === 'Hand') return data(card, 'face_up') === true;
    if (at.zone === 'Deck') return false;
    if (at.zone === 'GY') return true;
    if (at.zone === 'Extra Deck') return data(card, 'face_down') === false;
    return data(card, 'face_down') !== true;
  }
  // Solo: you play both sides, so a card on your opponent's side of the field (one you gave them) is yours to play too, with DuelingBook's
  // own menu for it (Solo offers To GY, To hand, To ED FU, Move and the rest). In a real duel nothing of theirs is.
  function soloHeld(card, w = G) {
    const o = w.player2;
    if (!w.solo || RP || !card || !o || data(card, 'controller') !== o || watching(w)) return false;
    return Array.from({ length: 5 }, (_, i) => [o[`m${i + 1}`], o[`s${i + 1}`]]).flat().concat(o.fieldSpell, w.linkLeft, w.linkRight).some(item => same(item, card));
  }
  function cardInfo(card, w = G) {
    const f = front(card);
    const fd = key => { try { return f?.data?.(key); } catch { return undefined; } };
    const p = w.player1 || {};
    const field = Array.from({ length: 5 }, (_, i) => [p[`m${i + 1}`], p[`s${i + 1}`]]).flat();
    field.push(p.fieldSpell, p.pendulumLeft, p.pendulumRight, w.linkLeft, w.linkRight);
    const faceUpPendulum = data(card, 'face_down') === false && fd('card_type') === 'Monster' && !!fd('pendulum');
    return {
      onField: field.some(item => same(item, card)) || soloHeld(card, w),
      inMonsterZone: [...Array.from({ length: 5 }, (_, i) => p[`m${i + 1}`]), w.linkLeft, w.linkRight].some(item => same(item, card)) || soloHeld(card, w) && [...Array.from({ length: 5 }, (_, i) => w.player2[`m${i + 1}`]), w.linkLeft, w.linkRight].some(item => same(item, card)),
      link: fd('monster_color') === 'Link', xyz: fd('monster_color') === 'Xyz', trap: fd('card_type') === 'Trap', fieldSpell: fd('type') === 'Field',
      extra: includes(p.extra_arr, card), hand: includes(p.hand_arr, card),
      viewedExtra: includes(p.extra_arr, card) && w.viewing === 'Extra Deck',
      faceUpExtraPendulum: includes(p.extra_arr, card) && faceUpPendulum,
      viewedDeck: includes(p.main_arr, card) && w.viewing === 'Deck',
      faceUpBanished: includes(p.banished_arr, card) && !data(card, 'face_down'),
      monster: fd('card_type') === 'Monster', pendulum: !!fd('pendulum'), name: fd('name') || 'Card'
    };
  }
  // Text from DuelingBook's chat or log HTML. DOMParser documents are inert: no script runs and no image loads.
  function plain(value) {
    const text = typeof value === 'string' ? value : value == null ? '' : String(value);
    if (!/[<&]/.test(text)) return text;
    try { return new DOMParser().parseFromString(text, 'text/html').body.textContent || ''; } catch { return text.replace(/<[^>]*>/g, ''); }
  }
  function whoOf(username, w = G) {
    if (typeof username !== 'string' || !username) return '';
    if (username === w.player1?.username) return 'me';
    if (username === w.player2?.username) return 'opp';
    return '';
  }
  const refId = value => value == null || value === '' ? null : typeof value === 'object' ? (value.id ?? (typeof value.data === 'function' ? data(value, 'id') : null) ?? null) : value;
  const signed = n => `${n < 0 ? '\u2212' : '+'}${Math.abs(n)}`;
  // Before DuelingBook handles a server echo: what was played, by whom, and where its card was.
  const handMove = play => /^To hand(?: 2| from (?:deck|field|grave|Extra|banished))?$/.test(play);
  let liveBanished = new WeakMap();
  const handNotes = new WeakMap(); // Native reveal callbacks receive the same action object as duelResponse.
  const publicMoveLines = d => [].concat(d.log || []).filter(line => typeof line?.public_log === 'string' &&
    (!line.type || line.type === 'duel') && (!line.username || line.username === d.username));
  function namedHandMove(lines) {
    // DuelingBook quotes the moved card and sometimes its position. Preserve literal angle brackets in card names.
    for (const { public_log } of lines) {
      const line = plain(public_log.replace(/</g, '&lt;')).trim();
      const added = /^(?:Added|Returned|Moved)\s+(?:banished\s+)?["\u201c](.+?)["\u201d](?=\s+(?:\(\d+\/\d+\)\s+)?(?:from|to)\b|[.!]?$)/i.exec(line);
      if (added) return added[1];
    }
    return '';
  }
  function noteBefore(d, w = G, banished = liveBanished) {
    if (!d || typeof d !== 'object' || typeof d.play !== 'string' || SKIP.test(d.play)) return null;
    const who = whoOf(d.username, w);
    const note = { play: d.play, who, user: typeof d.username === 'string' ? d.username : '', time: Date.now() };
    const owner = who === 'opp' ? w.player2 : w.player1;
    if (d.play === 'Life points') { note.amount = Number(d.amount) || 0; note.lpBefore = Number(owner?.lifepoints) || 0; return note; }
    if (d.play === 'Draw card') note.handBefore = list(owner?.hand_arr).slice();
    // Seen live (2026-11-24): `data.id` is the card's id in this duel; `data.card` is its database record, whose `id`
    // is the card number (Mulcharmy Fuwalos 15722), not this copy.
    // An attack echo (seen live 2026-11-24) names both cards by id: `attacking_id`, `attacked_id`.
    const id = d.id != null && typeof d.id !== 'object' ? d.id : d.attacking_id != null ? d.attacking_id
      : typeof d.card !== 'object' ? refId(d.card) ?? refId(d.attacking_card) : refId(d.attacking_card);
    const lines = publicMoveLines(d);
    note.publicLog = plain(lines[0]?.public_log || '').slice(0, 200);
    if (handMove(d.play)) {
      const told = namedHandMove(lines);
      if (told) note.told = told;
    }
    const card = id != null ? findCard(id, w) : null;
    note.id = id; note.card = card; note.from = card ? locate(card, w) : null;
    if (handMove(d.play) && note.from?.zone === 'Banished' && data(card, 'face_down')) {
      const known = banished.get(card[0]);
      if (known && known.id === id && known.game === (RP?.game ?? liveGame) && known.player === (note.from.who === 'me' ? w.player1 : w.player2) && known.watching === watching(w)) note.remembered = known.name;
    }
    note.down = !!card && data(card, 'face_down') === true && /^(?:[MS]\d|Field|EMZ)$/.test(note.from?.zone || '');
    // A card put on others (Xyz Summon, Attach) comes as `start_id`: for the effect guesses.
    if (id == null && d.start_id != null) { note.moving = d.play === 'Attach top card from Deck 2' ? d.end_id : d.start_id; note.movedFrom = locate(findCard(note.moving, w), w); } note.seen = !!card && canSee(card, w);
    // A declared card is turned up for both players, whatever pile it is in (DuelingBook's declare()).
    if (/^(?:Declare|Reveal)$/.test(d.play) && !d.discreet && typeof d.card?.name === 'string') note.told = d.card.name;
    note.name = note.seen ? nameOf(card) : ''; note.art = note.seen ? artOf(card) : '';
    // Seen live (2026-11-24): the echo of a stat change carries the new values as `atk` and `def`.
    note.record = note.seen ? fxRecord(card) : null;
    if (d.play === 'Edit stats' && (d.atk != null || d.def != null)) note.stats = `${d.atk ?? '?'} / ${d.def ?? '?'}`;
    if (d.play === 'Attack') {
      const target = findCard(d.attacked_id ?? refId(d.attacked_card), w);
      note.target = target ? { at: locate(target, w), name: canSee(target, w) ? nameOf(target) : '', id: String(data(target, 'id')) } : null;
    }
    return note;
  }
  // Has the action of a note visibly happened (its card left the place it was, the Life Points changed)?
  function moved(note, w = G) {
    if (note.play === 'Life points') return (Number((note.who === 'opp' ? w.player2 : w.player1)?.lifepoints) || 0) !== note.lpBefore;
    if (note.handBefore) return list((note.who === 'opp' ? w.player2 : w.player1)?.hand_arr).some(card => !note.handBefore.includes(card));
    if (note.id == null) return true; // nothing to wait for: the verb alone
    if (!note.from) return false;
    const at = locate(findCard(note.id, w), w);
    return !at || at.who !== note.from.who || at.zone !== note.from.zone;
  }
  function zoneText(at, actor) {
    if (!at) return '';
    if (!actor || at.who === actor) return at.zone;
    const named = watching() && (at.who === 'me' ? G.player1 : G.player2)?.username;
    return `${named ? `${named}’s` : at.who === 'me' ? 'your' : 'opp.'} ${at.zone}`;
  }
  // The log entry once the action is over: from → to, and a name only for a card the player may see.
  // ---------- Guess which effect (opt-in): effect-infer.js reads a declaration from the plays around it ----------
  const FX_ZONES = { Hand: 'hand', GY: 'gy', Banished: 'banished', 'Extra Deck': 'extra', Deck: 'deck', Pendulum: 'pendulum', material: 'material' };
  const fxZone = at => (!at ? {} : /^M\d|EMZ/.test(at.zone) ? { zone: 'field', slot: 'monster' } : /^S\d|^Field/.test(at.zone) ? { zone: 'field', slot: 'st' } : { zone: FX_ZONES[at.zone] });
  const guessing = () => config.effectGuess === true && !!window.SpellspeedInfer && !!window.SpellspeedEffects;
  const FX_KEYS = ['name', 'effect', 'pendulum_effect', 'card_type', 'type', 'monster_color', 'pendulum', 'attribute', 'level', 'atk', 'def', 'ability', 'treated_as', 'is_effect'];
  const fxRecord = card => { const f = front(card); if (!f?.data || f.data('initialized') === false || !f.data('name')) return null; const d = {}; for (const k of FX_KEYS) d[k] = f.data(k); return d; };
  function fxEvent(note, w = G) {
    const id = note.id ?? note.moving, from = note.from || note.movedFrom,
      // The hand is numbered anew when a card joins it: the copy that moved is followed, not its old number.
      card = note.card && note.play !== 'Draw card' && locate(note.card, w) ? note.card : id != null ? findCard(id, w) : null,
      a = fxZone(from), b = /^To hand/.test(note.play) && from && !(card && locate(card, w)?.zone === 'Hand') ? { zone: 'hand' } : fxZone(card ? locate(card, w) : from), record = card && (note.seen || canSee(card, w) || note.told) ? fxRecord(card) : null;
    return { play: note.play, player: note.user, turn: turnNumber(w), turnPlayer: w.turn_player?.username, phase: w.currentPhase || '', cardId: card ? keyOf(card) : id ?? null, name: record?.name || note.name || note.told || '', record, from: a.zone, to: b.zone, fromSlot: a.slot, slot: b.slot, controller: data(card, 'controller')?.username };
  }
  function fxLabel(effect, option) {
    const said = option ? { action: option.text.replace(/^●\s*/, '').replace(/^[^:;]*\bactivates [^:;]*: /i, '') } : effect;
    return (t => (t.length > 64 ? `${t.slice(0, 63).trimEnd()}…` : t))(String(said.action || said.text || '').replace(/\s+/g, ' ').replace(/^(?:you can|you may)\s+/i, '').split(/(?<=[a-z0-9)"])\.\s/i)[0].replace(/\.$/, '').trim());
  }
  // The guess for the declaration at i, or null.
  function fxGuess(events, i) {
    const d = events[i], E = window.SpellspeedEffects;
    if (!d?.record) return null;
    const parts = E.split(d.record);
    const I = window.SpellspeedInfer, ctx = I.context(events, i), fresh = d.play !== 'Declare', own = E.declarable(parts);
    // An activated Spell or Trap is its activation: only its part is in question (user: Verre Magic - Lacrima of Light).
    const only = fresh ? own.find(e => e.kind === 'activation') : own.length === 1 ? own[0] : null;
    if ((fresh || own.length < 2) && !only?.options) return null;
    const r = only ? { n: only.n, confidence: 'sure', why: '' } : I.infer(parts, ctx);
    const effect = r.n != null && r.confidence !== 'unknown' && parts.effects.find(e => e.n === r.n);
    if (!effect) return null;
    const p = I.inferPart(effect, ctx), option = p.part && effect.options.find(o => o.key === p.part), asks = effect.optionMode === 'choose' && !!effect.options;
    if (only && !option) return null;
    return { n: r.n, part: option ? p.part : '', open: asks && p.confidence !== 'sure', sure: r.confidence === 'sure' && (!option || p.confidence === 'sure'), nSure: r.confidence === 'sure', why: [r.why, p.why].filter(Boolean).join('; '), label: fxLabel(effect, option) };
  }
  const fxNumber = g => `${g.n <= 20 ? String.fromCharCode(0x245f + g.n) : g.n}${g.part || ''}`;
  const fxText = g => `${g.sure ? '' : '≈ '}${fxNumber(g)} ${g.label}`;
  // ---------- Effects nobody declared: effect-cause.js names the card and effect behind a play ----------
  const FX_CAUSED = /^(?:Detach|Draw card|Reveal|Target card|Summon Token|Life points|SS |Special Summon|To hand|To GY|Mill|Banish|To ST)/;
  const fxPrints = new Map(), fxSplits = new WeakMap(); // one record per print, so its split is made once
  const fxSplit = record => fxSplits.get(record) || (fxSplits.set(record, window.SpellspeedEffects.split(record)), fxSplits.get(record));
  function fxPrint(card) {
    const name = fdata(card, 'name'), known = fxPrints.get(name);
    if (known && known.effect === fdata(card, 'effect')) return known;
    const record = fxRecord(card);
    if (record) fxPrints.set(name, record);
    return record;
  }
  // The cards the viewer knows before a play: both fields, GYs, banished, face-up Extra Deck cards, and the actor's hand.
  function fxBoard(play, user, w = G) {
    if (!guessing() || !window.SpellspeedCause || !FX_CAUSED.test(play)) return null;
    const out = [], put = (card, zone, slot) => {
      if (!card) return;
      const down = zone !== 'hand' && data(card, 'face_down') === true, onField = zone === 'field' || zone === 'pendulum';
      const record = !down && (onField || canSee(card, w)) ? fxPrint(card) : null;
      if (record || onField) out.push({ card, cardId: keyOf(card), name: record?.name || null, record, zone, slot, controller: data(card, 'controller')?.username, owner: data(card, 'owner')?.username, faceDown: down });
    };
    put(w.linkLeft, 'field', 'monster'); put(w.linkRight, 'field', 'monster');
    for (const p of [w.player1, w.player2]) {
      if (!p) continue;
      for (let i = 1; i <= 5; i++) { put(p[`m${i}`], 'field', 'monster'); put(p[`s${i}`], 'field', 'st'); }
      put(p.fieldSpell, 'field', 'st'); put(p.pendulumLeft, 'pendulum', 'st'); put(p.pendulumRight, 'pendulum', 'st');
      for (const card of list(p.grave_arr)) put(card, 'gy');
      for (const card of list(p.banished_arr)) put(card, 'banished');
      for (const card of list(p.extra_arr)) if (data(card, 'face_down') === false) put(card, 'extra');
      if (p.username === user) for (const card of list(p.hand_arr)) put(card, 'hand');
    }
    return out;
  }
  // The cause of the play at i, or null. A card the play itself showed (discarded from the opponent's hand) counts as known.
  function fxCause(events, i, board) {
    const e = events[i];
    if (!board || !e) return null;
    if (e.from === 'hand' && e.record && !board.some(c => c.cardId === e.cardId)) board = [...board, { cardId: e.cardId, name: e.name, record: e.record, zone: 'hand', controller: e.player, owner: e.player, faceDown: false }];
    const c = window.SpellspeedCause.explain(events, i, board, fxSplit);
    if (c.n == null) return null;
    const source = board.find(x => x.cardId === c.cardId), effect = source && fxSplit(source.record).effects.find(x => x.n === c.n);
    if (!effect) return null;
    const own = c.cardId === e.cardId, part = c.part || '', label = fxLabel(effect, part && effect.options?.find(o => o.key === part));
    return { n: c.n, part, label, sure: c.confidence === 'sure', plays: c.plays, name: c.name, id: c.cardId, card: source.card, user: source.controller, record: source.record,
      text: `≈ ${own ? '' : `${c.name} `}${fxNumber({ n: c.n, part })}${own ? ` ${label}` : ''}`, why: `${c.why} (not declared)${own ? '' : `. ${label}`}` };
  }
  const fxTold = (g, tier, name, user, key) => ({ n: g.n, part: g.part || '', tier, why: g.why || '', name: name || '', user: user || '', key: key ?? null });
  function fxShow(entry, text, why, g = null) {
    entry.fx = text; entry.fxWhy = why; if (g) entry.g = g; else delete entry.g;
    saveLog(); watchNote();
    const line = fxLines.get(entry);
    if (!line?.isConnected) return;
    line.querySelector('.q.fx')?.remove();
    if (text) { const q = el('div', 'q fx guess', text); q.title = `Guessed: ${why}`; line.querySelector('.txt')?.append(q); }
  }
  // Live: a cause is shown once the next play, or 1.5 s, shows that no declaration follows, and taken back if one still does.
  let fxWaiting = [];
  const fxDone = new Set(); // card, effect and play already explained: one line for the plays of one effect
  const fxReal = e => !/^(?:Duel message|Good|Stop good|Thinking|Stop thinking|Stop viewing|View |Show |Shuffle |Permission )/.test(e.play);
  function fxCauses() {
    for (const o of [...fxWaiting]) {
      const after = fxEvents.slice(o.i + 1).filter(fxReal), age = Date.now() - o.at;
      const closed = after.length >= 4 || age > 25000 || after.some(x => /^(?:Start turn|Enter |End turn)/.test(x.play));
      if (!o.g && (closed || after.length || age > 1400)) {
        const g = fxCause(fxEvents, o.i, o.board);
        if (g && !g.plays.some(k => fxDone.has(`${g.id}|${g.n}|${k}`))) {
          o.g = g;
          for (const k of g.plays) fxDone.add(`${g.id}|${g.n}|${k}`);
          fxShow(o.entry, g.text, g.why, fxTold(g, 'derived', g.name, g.user, g.id));
        }
      }
      const said = o.g && after.slice(0, 3).some(x => /^(?:Declare$|Activate)/.test(x.play) && x.player === o.g.user && x.cardId === o.g.id);
      if (said) fxShow(o.entry, '', '');
      if (!closed && !said) continue;
      fxWaiting.splice(fxWaiting.indexOf(o), 1);
      const card = o.g?.sure && !said && (o.g.card || findCard(o.id));
      if (card) window.DBLiteEffects?.guessed?.(card, o.g.user, o.g.n, o.g.part);
    }
  }
  const fxAsks = (note, ev) => note.play === 'Declare' || /^Activate/.test(note.play) && ev.record?.card_type && ev.record.card_type !== 'Monster' && window.SpellspeedEffects.split(ev.record).effects.some(e => e.kind === 'activation' && e.optionMode === 'choose');
  let fxEvents = [], fxOpen = [], fxDuel = null;
  function fxLive(note, entry) {
    if (!guessing() || REPLAY) return;
    if (fxDuel !== G.duelId) { fxDuel = G.duelId; fxEvents = []; fxOpen = []; fxWaiting = []; fxDone.clear(); }
    const i = fxEvents.push(fxEvent(note)) - 1;
    if (entry && fxAsks(note, fxEvents[i])) fxOpen.push({ i, at: Date.now(), id: note.id, entry, user: note.user });
    if (entry && note.board) { fxWaiting.push({ i, at: Date.now(), id: note.id, entry, board: note.board }); setTimeout(() => { try { fxCauses(); } catch (error) { warn(error); } }, 1500); }
    note.board = null;
    fxSettle();
    fxCauses();
    if (fxEvents.length > 400 && !fxOpen.length && !fxWaiting.length) { fxEvents = fxEvents.slice(-120); fxDone.clear(); }
  }
  function fxMark(play) { if (!guessing() || REPLAY) return; fxEvents.push({ play, player: G.turn_player?.username, turn: turnNumber(G), turnPlayer: G.turn_player?.username, phase: G.currentPhase || '' }); fxSettle(); fxCauses(); }
  // A declaration is settled at once when it is sure, else when the next one, a new phase, seven plays or 25 s close it.
  function fxSettle() {
    for (const o of [...fxOpen]) {
      const after = fxEvents.slice(o.i + 1), closed = after.length >= 7 || Date.now() - o.at > 25000 || after.some(e => /^(?:Declare$|Activate|Start turn|Enter |End turn)/.test(e.play)), g = fxGuess(fxEvents, o.i);
      if (!(g && g.sure && !g.open) && !closed) continue;
      fxOpen.splice(fxOpen.indexOf(o), 1);
      if (!g) continue;
      if (g.nSure) fxEvents[o.i].n = g.n;
      if (g.sure) fxEvents[o.i].part = g.part;
      const card = findCard(o.id); if (card) window.DBLiteEffects?.guessed?.(card, o.user, g.n, g.part);
      if (card && g.part && g.sure) popPart(data(card, 'id'), g.n, g.part);
      fxShow(o.entry, fxText(g), g.why, fxTold(g, g.sure ? 'sure' : 'likely', o.entry.hidden ? '' : o.entry.name, o.user, o.entry.key));
    }
  }
  const fxLines = new WeakMap(); // log entry -> its line
  // Shuffle the hand after a draw (menu option, this browser): once, when the draws are over.
  let autoShuffle = false, shuffleTimer = 0;
  try { autoShuffle = localStorage.getItem('dblite-own-autoshuffle') === 'on'; } catch {}
  function shuffleSoon(tries = 0) {
    clearTimeout(shuffleTimer);
    if (!autoShuffle || !G.duelist || REPLAY) return;
    const duel = G.duelId;
    shuffleTimer = setTimeout(() => {
      if (!autoShuffle || G.duelId !== duel || !shownView || list(G.player1?.hand_arr).length < 2) return;
      if (playQ.out || playQ.q.length || drag || busy(G) || G.viewing) { if (tries < 30) shuffleSoon(tries + 1); return; }
      call('shuffleHandE');
    }, 600);
  }
  const logSpot = at => (at ? { who: at.who, zone: at.zone } : null);
  function printedRecord(name) { const c = cardCatalog().names.get(refKey(name)); if (!c) return null; const d = {}; for (const k of FX_KEYS) d[k] = c[k]; return d; }
  function resolveEntry(note, w = G, banished = liveBanished) {
    if (!note) return null;
    const actor = note.who || 'sys';
    if (note.play === 'Life points') {
      const p = note.who === 'opp' ? w.player2 : w.player1;
      const lp = Number(p?.lifepoints) || 0, amount = note.amount || lp - note.lpBefore;
      return { type: 'lp', who: actor, player: note.user, verb: 'Life Points', text: `${signed(amount)} \u2192 ${lp}`, amount, lp };
    }
    // A play with no card of its own (Shuffle hand…): the verb alone; an unknown one is left to DuelingBook's own line.
    if (note.id == null && !note.handBefore || /^Show (?:ED|Extra Deck)$/.test(note.play)) return VERBS[note.play] ? { type: 'play', who: actor, player: note.user, play: note.play, verb: VERBS[note.play],
      name: '', hidden: false, id: null, art: '', route: note.publicLog || '' } : null;
    let card = note.id != null ? findCard(note.id, w) : null;
    if (!card && note.handBefore) card = list((note.who === 'opp' ? w.player2 : w.player1)?.hand_arr).find(item => !note.handBefore.includes(item)) || null;
    if (handMove(note.play) && note.card) card = note.card;
    const to = card ? locate(card, w) : null;
    const from = note.from || (note.handBefore ? { who: note.who || 'me', zone: 'Deck' } : null);
    const seenNow = !!card && canSee(card, w);
    const seen = note.seen || seenNow;
    // The banished pile stays ordered. Remember only a face observed on the way into that pile.
    if (card && same(card, note.card) && /^Banish\b/.test(note.play) && to?.zone === 'Banished') {
      banished.delete(card[0]);
      if (note.seen && note.name && data(card, 'face_down')) banished.set(card[0], {
        name: note.name, id: note.id, game: RP?.game ?? liveGame, player: to.who === 'me' ? w.player1 : w.player2, watching: watching(w)
      });
    }
    if (card && from?.zone === 'Banished' && to?.zone !== 'Banished') banished.delete(card[0]);
    // DuelingBook's own line for both players names some cards this view may not read (a card declared from the opponent's hand).
    const told = note.told || !seen && ['Declare', 'Reveal'].includes(note.play) && /^[^"“]*["“](.+)["”]/.exec(note.publicLog || '')?.[1] || '';
    // The name told is the card's own, whole: in a replay, where the card's print is known, a line naming another card names nothing.
    const said = told ? (note.told ? told : told.split(/["”] /)[0]) : '', printed = RP && card ? nameOf(card) : '', toldName = said && (!printed || printed === said) ? said : '';
    const visibleName = (note.seen && note.name) || (seenNow && nameOf(card));
    const remembered = !visibleName && !toldName && note.remembered;
    const name = visibleName || toldName || remembered || '';
    const setCard = !seen && !!to && /^(?:[MS]\d|Field|EMZ)$/.test(to.zone) && data(card, 'face_down') === true;
    let route = '';
    if (note.play === 'Attack') {
      const t = note.target;
      route = `${zoneText(from, actor)} \u2192 ${t ? t.name || (t.at ? `a Set monster (${zoneText(t.at, actor)})` : 'a monster') : 'a monster'}`;
    } else if (note.play === 'Attack directly') route = `${zoneText(from, actor)} \u2192 direct`;
    else if (from && to && (from.who !== to.who || from.zone !== to.zone)) route = `${zoneText(from, actor)} \u2192 ${zoneText(to, actor)}`;
    else if (from || to) route = zoneText(from || to, actor);
    if (note.stats) route = route ? `${route} · ATK/DEF ${note.stats}` : `ATK/DEF ${note.stats}`;
    // A card added to the hand may be listed late under a new id: its destination is known all the same.
    if (handMove(note.play) && from && from.zone !== 'Hand' && !/→/.test(route)) route = `${zoneText(from, actor)} → Hand`;
    // DuelingBook's own public line (what both players see) when our lookup found nothing.
    if (!route && note.publicLog) route = note.publicLog;
    if (remembered) route += ' (the card seen before)';
    const verb = handMove(note.play) ? VERBS['To hand'] : VERBS[note.play] || note.play;
    // "Set a card", not "Set a Set card".
    return { type: 'play', who: actor, player: note.user, play: note.play, verb,
      // The copy only while this viewer may follow it; the record as it was read, or by the name both players were told.
      key: seenNow ? keyOf(card) : null, record: name ? (seenNow ? fxRecord(card) : note.record) || printedRecord(name) : null,
      name: name || (setCard && !/^Set\b/.test(verb) ? 'a Set card' : 'a card'), hidden: !name, id: seenNow ? String(data(card, 'id')) : null,
      art: seen ? (seenNow ? artOf(card) : note.art) : name ? artNamed(name) : '', route,
      // A card drawn unseen shows its sleeve in the log, not an empty frame.
      ...(!name && note.play === 'Draw card' ? { back: card ? backOf(card) : `${IMG}sleeves/1.jpg` } : {}),
      from: logSpot(from), to: note.play === 'Attack' ? logSpot(note.target?.at) : logSpot(to) || (handMove(note.play) ? { who: from?.who || actor, zone: 'Hand' } : null), other: note.play === 'Attack' ? note.target?.name || '' : '' };
  }
  // DuelingBook attaches from the Graveyard or banished only: from elsewhere Spellspeed banishes the card first. Onto an Xyz
  // Monster only, and a card you own.
  const viaBanish = (source, target, actions, w = G) => !!target.xyz && actions.includes('Banish') && data(source.card, 'owner') === w.player1;
  const needsBanish = source => ['field', 'hand_arr', 'main_arr', 'extra_arr'].includes(source);
  // Where a card of yours is dragged from, or null when it may not be dragged.
  function sourceFrom(card, w = G) {
    const p = w.player1;
    if (!card || !p || data(card, 'controller') !== p && !soloHeld(card, w) || data(card, 'fake_card')) return null;
    const info = cardInfo(card, w);
    let from = info.onField ? 'field' : ['hand_arr', 'grave_arr', 'banished_arr', 'extra_arr', 'main_arr'].find(key => includes(p[key], card)) || null;
    if (!from && allCards(w).some(host => data(host, 'controller') === p && includes(data(host, 'xyz_arr'), card))) return { kind: 'card', card, from: 'xyz_arr', id: String(data(card, 'id')) };
    if (!from) return null;
    if (from === 'main_arr' && w.viewing !== 'Deck') return null;
    if (from === 'extra_arr' && w.viewing !== 'Extra Deck' && !(same(list(p.extra_arr)[0], card) && info.faceUpExtraPendulum)) return null;
    return { kind: 'card', card, from, id: String(data(card, 'id')) };
  }
  const deckSource = (w = G) => list(w.player1?.main_arr).length ? { kind: 'deck', card: w.player1.main_arr[0], from: 'deck', id: 'deck' } : null;
  // Drop targets for a card, keyed like the board's spots, in the shape DBLiteRules.dropAction reads (as content.js).
  function dropTargets(source, w = G) {
    const p = w.player1, o = w.player2, out = [];
    if (!p || !source) return out;
    if (source.kind === 'deck') return [{ key: 'me-hand', kind: 'hand', occupied: false, occupant: null, zone: false }];
    const card = source.card, info = cardInfo(card, w);
    const count = w.duel_links || w.speed || w.rush ? 3 : 5;
    // DuelingBook offers Attach only while you control an Xyz Monster; the dropped card itself does not count.
    const anyXyz = [...Array.from({ length: 5 }, (_, i) => p[`m${i + 1}`]), w.linkLeft, w.linkRight]
      .some(item => item && data(item, 'controller') === p && !same(item, card) && fdata(item, 'monster_color') === 'Xyz');
    const add = (key, kind, occupant, nodeId = '') => {
      const overlayEligible = kind === 'monster' && !!occupant && !same(occupant, card) && data(occupant, 'controller') === p &&
        data(occupant, 'face_down') !== true && !data(occupant, 'fake_card') && !!front(occupant) && fdata(occupant, 'monster_color') !== 'Token';
      out.push({ key, kind, occupant: occupant || null, occupied: !!occupant, zone: !!nodeId, nodeId, overlayEligible, anyXyz,
        xyz: fdata(occupant, 'monster_color') === 'Xyz' });
    };
    for (let i = 1; i <= count; i++) { add(`me-m${i}`, 'monster', p[`m${i}`], `m${i}_select`); add(`me-s${i}`, 'spell', p[`s${i}`], `s${i}_select`); }
    if (emzOn(w)) {
      if ((info.extra || info.onField || w.linkLeft) && data(w.linkLeft, 'controller') !== o) add('me-ll', 'monster', w.linkLeft, 'link_left_select');
      if ((info.extra || info.onField || w.linkRight) && data(w.linkRight, 'controller') !== o) add('me-lr', 'monster', w.linkRight, 'link_right_select');
    }
    add('me-f', 'field', p.fieldSpell, 'field_spell1_select');
    for (const [key, kind] of [['me-grave', 'grave'], ['me-banished', 'banished'], ['me-deck', 'deck'], ['me-extra', 'extra'], ['me-hand', 'hand']]) add(key, kind, null);
    if (o) {
      add('opp-hand', 'opponentHand', null);
      for (let i = 1; i <= count; i++) { if (o[`m${i}`]) add(`opp-m${i}`, 'opponentMonster', o[`m${i}`]); else if (doc.getElementById(`m${i}_select2`)) add(`opp-m${i}`, 'opponentZone', null, `m${i}_select2`); }
      for (const [key, occupant] of [['opp-ll', w.linkLeft], ['opp-lr', w.linkRight]])
        if (w.links && occupant && data(occupant, 'controller') === o) add(key, 'opponentMonster', occupant);
    }
    return out;
  }
  // The play a drop does (DBLiteRules.dropAction, Spellspeed's drag rules and modifiers), or null. Left out here:
  // reordering the hand, moves onto an opponent's zone, and Attach from a place that must be banished first (content.js
  // does those as two-step jobs).
  function targetAction(source, target, mods = {}, actions = [], w = G) {
    if (!source || !target) return null;
    if (source.kind === 'deck') return target.kind === 'hand' && actions.includes('Draw card') ? 'Draw card' : null;
    if (target.kind === 'hand' && source.from === 'hand_arr') return null;
    const action = w.DBLiteRules?.dropAction?.(cardInfo(source.card, w), target, !!mods.shift, actions, !!mods.ctrl, !!mods.alt) || null;
    if (action === 'Attach' && needsBanish(source.from) && !viaBanish(source, target, actions, w)) return null;
    return action;
  }
  // The plays a phone offers after a drop on an empty monster or S/T zone, the default first highlighted.
  function chipChoices(source, target, actions, w = G) {
    if (!source || source.kind !== 'card' || source.from !== 'hand_arr' || !target || target.occupied) return [];
    const link = cardInfo(source.card, w).link;
    if (target.kind === 'monster') return ['SS ATK', 'SS DEF', 'Normal Summon', 'Set monster'].filter(a => actions.includes(a) && !(link && a === 'SS DEF'));
    if (target.kind === 'spell') return ['Activate ST', 'Set ST', 'To ST'].filter(a => actions.includes(a));
    return [];
  }

  // ---------- DOM layer ----------
  const doc = document;
  const rules = window.DBLiteRules;
  let root = null, style = null, toggle = null, notice = null, shell = null, layer = null;
  // `enabled`: the setting (the feature is on); `wanted`: the view the player chose for this duel (Codex audit #3: the setting
  // switched off hid the toggle once, and the next redraw offered it again).
  let enabled = config.ownDuelView !== false, wanted = enabled, shownView = false, lastSig = '', lastMode = '', lastLay = null;
  let handOrder = [], pair = null;
  let zoneMode = null, inspect = null, viewer = null, drag = null, press = null;
  let savedEase = null, redrawQueued = false, suppressClickUntil = 0;
  const acks = new Map();
  // The log: entries in order, notes waiting for their action to finish, follow-scroll.
  let entries = [], pendingNotes = [], follow = true, logFilter = 'plays', lastTurnSeen = null, lastPhaseSeen = null;
  const NONE = {};
  let lastDuelId = NONE;
  let viewedDuel = null;

  // DBuddy's floating controls (its #dbte-root shadow host) are lifted above the duel surface by a rule below.
  const CSS = `
  .dblite-own{position:fixed;inset:0;z-index:2147483600;background:#0f1426;color:#dfe5f2;font:13px/1.3 Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif;
    font-variant-numeric:tabular-nums;display:grid;gap:var(--gg);padding:var(--pad);box-sizing:border-box;user-select:none;-webkit-user-select:none;
    -webkit-touch-callout:none;touch-action:none;overflow:hidden}
  .dblite-own[hidden],.dblite-own [hidden],.dblite-own-toast[hidden],.dblite-own-toggle[hidden]{display:none!important}
  html.dblite-own-on .dbetter-rotate{display:none!important}
  .dblite-own *,.dblite-own-sheet *,.dblite-own-pop *{box-sizing:border-box}
  .dblite-own[data-mode=wide]{grid-template-columns:var(--lw) minmax(0,1fr) var(--rw);grid-template-rows:minmax(0,1fr);grid-template-areas:"left stage log"}
  .dblite-own[data-mode=compact]{grid-template-columns:minmax(0,1fr) var(--rw);grid-template-rows:var(--top) minmax(0,1fr);grid-template-areas:"top log" "stage log"}
  .dblite-own[data-mode=phone]{grid-template-columns:minmax(0,1fr);grid-template-rows:var(--top) minmax(0,1fr) var(--bot);grid-template-areas:"top" "stage" "bottom"}
  .od-left{grid-area:left;display:none;flex-direction:column;gap:10px;min-height:0;border-right:1px solid #252e50;padding-right:var(--pad)}
  .dblite-own[data-mode=wide] .od-left{display:flex}
  .dblite-own[data-resize-cols]{column-gap:0;grid-template-columns:var(--lw) var(--lg) minmax(0,1fr) var(--rg) var(--rw);grid-template-areas:"left . stage . log"}
  .dblite-own[data-resize-cols][data-mode=compact]{grid-template-areas:"left . top . log" "left . stage . log"}
  .dblite-own[data-resize-cols] :is(.od-left,.od-log){min-width:0;overflow:clip}
  .dblite-own[data-resize-cols] .od-left{display:flex}
  .dblite-own[data-resize-cols] .od-col-closed{display:none}
  .od-col-handle{display:none;position:absolute;top:var(--pad);bottom:var(--pad);width:6px;padding:0;border:0;background:none;z-index:7;cursor:col-resize;touch-action:none}
  .dblite-own[data-resize-cols]>.od-col-handle{display:block}
  .od-col-handle[data-side=left]{left:calc(var(--pad) + var(--lw) - 3px)}
  .od-col-handle[data-side=right]{right:calc(var(--pad) + var(--rw) - 3px)}
  .od-col-handle:is(:hover,[data-dragging])::after{content:"";position:absolute;inset:0 2px;background:#a5b0cc66}
  .od-top{grid-area:top;display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden;white-space:nowrap}
  .dblite-own[data-mode=wide] .od-top,.od-bottom{display:none}
  .dblite-own[data-mode=phone] .od-top{padding:0 4px;border-bottom:1px solid #252e50}
  .dblite-own[data-mode=phone] .od-bottom{grid-area:bottom;display:flex;align-items:center;gap:6px;padding:0 6px;border-top:1px solid #252e50}
  .od-stage{grid-area:stage;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:var(--g);min-width:0;min-height:0;
    background:radial-gradient(ellipse 58% 52% at 50% 50%,#18201c,#0f1426 78%)}
  .dblite-own[data-mode=phone] .od-stage{justify-content:flex-end;padding-bottom:var(--g)}
  .od-ticker{flex:1 1 0;min-height:0;width:100%;overflow:hidden;display:flex;flex-direction:column;justify-content:flex-end;padding:0 4px;cursor:pointer;
    -webkit-mask-image:linear-gradient(transparent,#000 40%);mask-image:linear-gradient(transparent,#000 40%)}
  .od-ticker .od-e{pointer-events:none}
  /* DuelingBook's own stylesheet has .chat{width:200px;height:549px}, which caught our chat lines (seen live). */
  .od-e.chat{width:100%;height:auto}
  .od-ticker-empty{color:#6d7899;font-size:11px;font-variant-caps:all-small-caps;letter-spacing:.08em;text-align:center;padding-bottom:8px}
  .dblite-own[data-mode=phone] [data-act=lp]{min-height:44px;min-width:64px}
  .od-board{display:grid;grid-template-columns:var(--cw) repeat(5,var(--zw)) var(--cw);grid-auto-rows:var(--ch);gap:var(--g)}.od-board[data-cols="9"]{grid-template-columns:var(--zw) var(--cw) repeat(5,var(--zw)) var(--cw) var(--zw)}
  /* Tables (Crystal, Workshop, Astrolabe): a backdrop around the board, the board tilted away from you on its own
     surface, slots styled per material. The hands stay flat. Plain keeps the v2 mat. */
  .dblite-own:not([data-table=plain]) .od-stage{background:#0b0d10 var(--od-backdrop) center/cover no-repeat}
  .dblite-own:not([data-table=plain]) .od-stage::before{content:"";position:absolute;inset:0;pointer-events:none;
    background:radial-gradient(ellipse 72% 68% at 50% 58%,#0000 40%,#000b 100%)}
  .dblite-own:not([data-table=plain]) .od-stage>:not(.od-viewer):not(.od-fan):not(.od-fx):not(.od-banner):not(.od-actions):not(.od-handtools):not(.od-signal):not(.od-pop-signal):not(.od-throw):not(.od-arc){position:relative;z-index:1}
  /* The tilt foreshortens the board: it grows back from its near edge into the room it leaves above it. */
  .dblite-own:not([data-table=plain]){--tilt:18deg;--grow:1.04}
  .dblite-own[data-mode=compact]:not([data-table=plain]){--tilt:14deg;--grow:1}
  .dblite-own[data-mode=phone]:not([data-table=plain]){--tilt:13deg;--grow:1}
  .dblite-own:not([data-table=plain]) .od-board{padding:calc(var(--g) * 1.6);margin:calc(var(--g) * -1.6) 0 0;border-radius:12px;
    background:#151515 var(--od-surface) center/cover no-repeat;transform:perspective(1500px) rotateX(var(--tilt)) scale(var(--grow));transform-origin:50% 100%;
    box-shadow:0 34px 46px -12px #000e}
  .dblite-own:not([data-table=plain]) .od-board .od-card{box-shadow:0 5px 7px #000c}
  .dblite-own:not([data-table=plain]) .od-lb{color:#ffffff73}
  .dblite-own[data-table=crystal] .od-board{box-shadow:0 34px 46px -12px #000e,inset 0 0 0 1px #ffffff2e,inset 0 2px 0 #ffffff3d}
  .dblite-own[data-table=crystal] .od-cell{box-shadow:inset 0 0 0 1px #cfd8e0aa,0 0 8px #cfd8e033;background:#ffffff08}
  .dblite-own[data-table=crystal] .od-cell[data-spot^="me-"]{box-shadow:inset 0 0 0 1px #ffcf6bcc,0 0 10px #ffbe3d66;background:#ffbe3d0f}
  .dblite-own[data-table=crystal] .od-cell[data-spot^="opp-"]{box-shadow:inset 0 0 0 1px #ff7b69cc,0 0 10px #f2604e66;background:#f2604e0f}
  .dblite-own[data-table=crystal] .od-cell.pile{box-shadow:inset 0 0 0 2px #ffffff40,inset 0 0 14px #ffffff22}
  .dblite-own[data-table=workshop] .od-board{border:9px solid #3a2415;box-shadow:0 34px 46px -12px #000e,inset 0 0 0 2px #c9a25a55,inset 0 0 40px #0008}
  .dblite-own[data-table=workshop] .od-cell{box-shadow:inset 0 0 0 1px #d4ad62bb;background:#0000001c}
  .dblite-own[data-table=workshop] .od-cell.pile{background:#00000026
    linear-gradient(#c89a4c,#c89a4c) 0 0/12px 3px no-repeat,linear-gradient(#c89a4c,#c89a4c) 0 0/3px 12px no-repeat,
    linear-gradient(#c89a4c,#c89a4c) 100% 0/12px 3px no-repeat,linear-gradient(#c89a4c,#c89a4c) 100% 0/3px 12px no-repeat,
    linear-gradient(#c89a4c,#c89a4c) 0 100%/12px 3px no-repeat,linear-gradient(#c89a4c,#c89a4c) 0 100%/3px 12px no-repeat,
    linear-gradient(#c89a4c,#c89a4c) 100% 100%/12px 3px no-repeat,linear-gradient(#c89a4c,#c89a4c) 100% 100%/3px 12px no-repeat}
  .dblite-own[data-table=astrolabe] .od-board{box-shadow:0 0 0 3px #8d6a3a,0 0 0 6px #22170e,0 34px 46px -12px #000e,inset 0 0 50px #0009}
  .dblite-own[data-table=astrolabe] .od-cell{box-shadow:inset 0 0 0 1px #c9a061,inset 0 0 0 3px #0007,inset 0 0 0 4px #8d6a3acc;background:#0000002a}
  .od-cell.land::after{content:"";position:absolute;inset:-2px;border-radius:5px;pointer-events:none;opacity:0;
    box-shadow:0 0 0 2px var(--glow,#ffbe3d),0 0 26px var(--glow,#ffbe3d);animation:od-land .75s ease-out}
  .od-cell[data-spot^="opp-"]{--glow:#f2604e}
  @keyframes od-land{0%{opacity:1;inset:-2px}100%{opacity:0;inset:-12px}}
  .od-cell{position:relative;border-radius:3px;box-shadow:inset 0 0 0 1px #2e3960;display:flex;align-items:center;justify-content:center}
  .od-board>.od-cell.blank{visibility:hidden}
  .dblite-own:not([data-layout=db])[data-zone-outline=soft]{--od-outline-width:1px;--od-outline-colour:#d7dfed59}
  .dblite-own:not([data-layout=db])[data-zone-outline=medium]{--od-outline-width:1.5px;--od-outline-colour:#d7dfedb8}
  .dblite-own:not([data-layout=db])[data-zone-outline=none]{--od-outline-width:0px;--od-outline-colour:transparent}
  .dblite-own:not([data-layout=db]):is([data-zone-outline=soft],[data-zone-outline=medium],[data-zone-outline=none]) .od-board>.od-cell[data-spot]:not(.lit):not(.hot):not(.opened):not(.looked){
    box-shadow:inset 0 0 0 var(--od-outline-width) var(--od-outline-colour)!important;background-image:none!important}
  .od-lb{font-size:10px;letter-spacing:.08em;font-variant-caps:all-small-caps;color:#6d7899;pointer-events:none}
  /* No dark box over the pile's card (a player's trial, 2026-11-27): the digits keep their colour with a dark outline, the chip only its outline. */
  /* A pile's count: outlined digits, no box (user, trial), on the pile's bottom edge, off the card's art (user, 2026-12-01: the corner box looked odd). */
  .od-count{position:absolute;left:0;right:0;top:auto;bottom:0;width:max-content;margin-inline:auto;translate:0 45%;font-weight:700;font-size:max(14px,calc(var(--cw) * .22));line-height:1;padding:0 4px;background:none;border:0;box-shadow:none;color:#fff;-webkit-text-stroke:4px #080c18;paint-order:stroke fill;text-shadow:0 1px 4px #000c;pointer-events:none;z-index:2;font-variant-numeric:tabular-nums;white-space:nowrap}
  .dblite-own:not([data-layout=db],[data-space]) .od-cell.thick>.od-count{bottom:var(--thick)}
  /* The 3D label rotates from where its top meets the pile's front edge. */
  .dblite-own[data-space]:not([data-layout=db]) .od-cell.pile>.od-count{top:100%;bottom:auto;translate:none;transform-origin:50% 0}
  .dblite-own[data-mode=phone] .od-count{font-size:11px;padding:2px 3px}
  .od-cell.lit,.od-opphand.lit,.od-hand.lit,.od-oppline.lit{outline:1.5px dashed #ffbe3d;outline-offset:-2px}
  .od-cell.lit.atk,.od-opphand.lit,.od-oppline.lit{outline-color:#f2604e}
  .od-cell.hot{background:#ffbe3d1f}.od-cell.atk.hot{background:#f2604e26}
  .dblite-own{--t-1:90ms;--t-2:160ms;--t-3:240ms;--t-4:360ms;--t-5:560ms;--t-6:900ms;--e-out:cubic-bezier(.2,.8,.2,1);--e-in:cubic-bezier(.6,0,1,.7);--e-io:cubic-bezier(.4,0,.2,1);--e-settle:cubic-bezier(.22,1.1,.36,1)}
  .od-card{contain:layout style;position:relative;width:var(--cw);height:var(--ch);border-radius:3px;border:1px solid #070908;box-shadow:0 2px 0 #0007;flex:none;
    background:#1a2240 center/cover no-repeat;overflow:hidden;cursor:pointer;touch-action:none;transition:translate .12s,rotate .12s,opacity .12s}
  .od-card .art{position:absolute;inset:0;background:center/cover no-repeat}
  :is(.face,.od-minihost)>.cardfront{color:#000}
  .od-card>.face{contain:strict;container-type:size;position:absolute;inset:0;overflow:hidden;border-radius:inherit;pointer-events:none}
  /* The picture fills its face exactly: the face lies inside the card's border, so a scale from the card's own width (--s) drew it about
     2 px too large and cut its right and bottom edges, and a finish laid over the face stopped short of them (user, 2026-11-29). The
     face's own box decides (container units; tan(atan2()) gives the ratio as a number); --s stays where those are not read. */
  .od-card>.face>.cardfront{position:absolute!important;left:0!important;top:0!important;width:813px!important;height:1185px!important;margin:0!important;
    transform:scale(var(--s))!important;transform:scale(tan(atan2(100cqw,813px)),tan(atan2(100cqh,1185px)))!important;transform-origin:top left!important;display:block!important;visibility:visible!important;opacity:1!important}
  .od-card>.face>.cardfront :is(div,span,img){position:absolute;box-sizing:content-box}
  .od-card.down>.face{filter:brightness(.5) saturate(.6)}
  .od-fstat{position:absolute;left:50%;bottom:-3px;translate:-50% 0;z-index:3;white-space:nowrap;pointer-events:none;color:#fff;
    font:700 max(11px,calc(var(--cw) * .21))/1 Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif;font-variant-numeric:tabular-nums;
    text-shadow:-1px -1px 0 #000,1px -1px 0 #000,-1px 1px 0 #000,1px 1px 0 #000,0 0 4px #000,0 0 6px #000;padding:1px .2em;border-radius:3px}
  .od-card.sent~.od-fstat,.od-card.sent~.od-used{opacity:0}
  /* Opposing cards face away from the viewer. Keep the readout upright, at their printed stat end. */
  .dblite-own:not([data-layout=db]):not([data-mode=phone]) .od-cell:has(>.od-card.theirs:not(.under,.od-under))>.od-fstat{top:-3px;bottom:auto;transform-origin:50% 0}
  .od-fstat i{font-style:normal;opacity:.75;margin:0 .06em}
  .od-fstat .up{color:#6fd0ff}.od-fstat .down{color:#ff8070}
  .od-card.down .art{filter:brightness(.5) saturate(.6)}
  .od-card .set{position:absolute;right:0;top:0;font-size:10px;line-height:1;padding:2px 3px 3px;background:#0f1426;color:#ffbe3d;border-bottom-left-radius:3px;
    font-variant-caps:all-small-caps;letter-spacing:.06em}
  .od-card .nm{position:absolute;left:0;right:0;top:0;padding:2px 3px;font-size:10px;line-height:1.2;background:#0f1426d9;color:#f2f5fb;white-space:nowrap;
    overflow:hidden;text-overflow:ellipsis}
  .od-card .stat{position:absolute;left:0;right:0;bottom:0;display:flex;justify-content:center;gap:.3em;padding:1px 2px;font-size:10px;line-height:1.2;
    background:#0f1426eb;color:#f2f5fb;white-space:nowrap}
  .od-card .stat.tight{flex-direction:column;align-items:center;gap:0}
  .od-card .mat{position:absolute;left:2px;bottom:16px;font-size:10px;line-height:1;padding:2px 3px;background:#0f1426e6;color:#ffbe3d;border-radius:2px}
  .od-card.def{rotate:-90deg;scale:var(--defs,.74)}
  .dblite-own:not([data-mode=phone]) .od-card.theirs{rotate:180deg}.dblite-own:not([data-mode=phone]) .od-card.theirs.def{rotate:90deg}
  .od-card.ack{translate:0 -3px;opacity:.72}
  .od-card.sel{outline:2px solid #ffbe3d;outline-offset:1px}
  .od-card.linked{outline:2px solid #f2f5fb;outline-offset:1px}
  .od-card.dragging{opacity:.3}
  .od-opphand{position:relative;width:var(--bw);height:var(--peek);overflow:hidden;flex:none}
  .od-opphand .od-card{position:absolute;cursor:default}
  .od-hand{position:relative;flex:none}
  .dblite-own.od-rp-hand-snap :is(.od-hand,.od-opphand)>.od-card{transition-property:opacity!important}
  .od-hand .od-card{position:absolute;width:var(--hw);height:var(--hh);rotate:var(--r,0deg);transform-origin:50% 120%}
  .dblite-own:not([data-mode=phone]) .od-hand .od-card:hover{translate:0 -14%;rotate:0deg;z-index:60!important}
  .od-hand .od-card.sel{translate:0 -10%;rotate:0deg;z-index:61!important}
  .od-btn{background:none;border:1px solid #3d4a78;color:#cdd5e6;border-radius:3px;padding:3px 8px;font:inherit;font-size:13px;font-variant-caps:all-small-caps;
    letter-spacing:.06em;cursor:pointer;min-height:26px;white-space:nowrap}
  .od-btn:hover:not(:disabled){border-color:#ffbe3d;color:#ffbe3d}
  .od-btn:disabled{opacity:.32;cursor:default}
  .od-btn.on{border-color:#ffbe3d;color:#ffbe3d}
  .dblite-own[data-mode=phone] .od-btn,.dblite-own-sheet .od-btn{min-height:44px;padding:4px 10px}
  .od-pl{display:flex;align-items:baseline;gap:8px;min-width:0;padding-left:8px;border-left:2px solid var(--ink)}
  .od-pl.me{--ink:#ffbe3d}.od-pl.opp{--ink:#f2604e}
  .od-pl .nm{color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
  .od-pl .lp,.od-lpbtn{font-size:var(--lp);line-height:1;font-weight:600;color:#f2f5fb;font-variant-numeric:tabular-nums}
  .od-lpbtn{background:none;border:0;border-bottom:1px dashed #3d4a78;padding:0;cursor:pointer;font-family:inherit}
  .od-lpbtn:hover{color:#ffbe3d;border-bottom-color:#ffbe3d}
  .od-pl .hc{color:#8693b4;font-size:12px;white-space:nowrap}
  .od-turn{display:flex;flex-direction:column;gap:10px;flex:none}
  .od-tn{color:#94a0bf;font-size:12px;font-variant-caps:all-small-caps;letter-spacing:.08em}
  .od-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
  .od-phases{display:flex;gap:3px;flex-wrap:nowrap}
  .od-phases .od-btn{padding:3px 5px}
  .od-sep{flex:1}
  .od-insp{flex:1;min-height:0;overflow:hidden auto;display:flex;flex-direction:column;gap:6px;touch-action:pan-y}
  /* DuelingBook's card picture is the artwork crop, about square: show it whole, without letterbox bands. */
  .od-insp .big,.dblite-own-pop .big,.dblite-own-sheet .big{width:100%;height:auto;max-height:52vh;aspect-ratio:auto;object-fit:cover;border-radius:3px;flex:none}
  .dblite-own-pop .big{max-height:160px}
  .od-insp h3,.dblite-own-pop h3,.dblite-own-sheet h3{margin:0;font-size:14px;font-weight:600;color:#f2f5fb}
  .od-stats{color:#a5b0cc;font-size:12px}
  .od-text{font-size:12px;line-height:1.45;white-space:pre-wrap;color:#cdd5e6;user-select:text;-webkit-user-select:text}
  .od-hint{color:#6d7899;font-size:12px;margin:0}
  .od-log{grid-area:log;display:flex;flex-direction:column;min-height:0;border-left:1px solid #252e50;padding-left:var(--pad)}
  .dblite-own[data-mode=phone] .od-log{position:fixed;left:0;right:0;bottom:0;height:75%;z-index:8;background:#0f1426;border:0;border-top:1px solid #2e3960;padding:6px 8px;
    visibility:hidden;translate:0 100%;transition:translate .18s,visibility 0s .18s}
  .dblite-own[data-mode=phone].log-open .od-log{visibility:visible;translate:0 0;transition:translate .18s}
  .od-log-head{display:flex;align-items:center;gap:8px;padding:2px 0 6px;border-bottom:1px solid #252e50}
  .od-log-title{color:#94a0bf;font-size:12px;font-variant-caps:all-small-caps;letter-spacing:.08em;flex:1}
  .od-tab{background:none;border:0;color:#8693b4;font:inherit;font-size:12px;padding:2px 4px;cursor:pointer;font-variant-caps:all-small-caps;letter-spacing:.06em}
  .od-tab.on{color:#ffbe3d;box-shadow:inset 0 -1px 0 #ffbe3d}
  .od-log-close{display:none}
  .dblite-own[data-mode=phone] .od-log-close{display:inline-block}
  .od-log-body{position:relative;flex:1;min-height:0;display:flex;flex-direction:column}
  /* "New ↓" has its own lane under the lines (it covered the last ones: seen at 2560×1305); the list gives it the room. */
  .od-log-list{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y;padding:4px 0;user-select:text;-webkit-user-select:text}
  .od-new{position:static;flex:none;align-self:center;margin:3px 0 4px;background:#0f1426;border:1px solid #ffbe3d;color:#ffbe3d;border-radius:3px;font:inherit;font-size:12px;
    padding:2px 8px;cursor:pointer}
  .od-e{width:100%;box-sizing:border-box;display:grid;grid-template-columns:2px 20px minmax(0,1fr) auto;gap:7px;align-items:start;padding:4px 2px 4px 0;font-size:12px;border-radius:2px}
  .od-log-list,.od-talk{contain:layout paint style}
  .od-e.me{--ink:#ffbe3d}.od-e.opp{--ink:#f2604e}.od-e.sys{--ink:#3d4a78}.od-e.watch{--ink:#8fb7ff}
  .od-e::before{content:"";align-self:stretch;background:var(--ink)}
  .od-e>.txt:first-child{grid-column:3}
  .od-e>.chip{width:20px;height:29px;border-radius:2px;background:#1a2240 center/cover no-repeat;box-shadow:0 1px 0 #0007}
  .od-e[data-card-id]{cursor:pointer}.od-e[data-card-id]:hover{background:#ffffff08}
  .od-e b{font-weight:600;color:#f2f5fb}
  .od-e .cn.hidden{color:#a5b0cc;font-style:italic}
  .od-e .q{color:#8693b4;font-size:11px;margin-top:1px}
  .od-e .who{color:var(--ink)}
  .od-e .msg{color:#dfe5f2;white-space:pre-wrap;word-break:break-word}
  .od-e.sys .msg{color:#a5b0cc}
  .od-e time{color:#6d7899;font-size:10px;padding-top:2px}
  /* The log: pictures (default) or words. */
  .od-end{display:flex;flex-direction:column;align-items:flex-end;gap:2px}
  .od-way{display:flex;align-items:center;gap:4px;height:18px}
  .od-way-i{width:16px;height:16px;flex:none;fill:none;stroke:var(--ink);stroke-width:1.3;stroke-linejoin:round;stroke-linecap:round}
  .od-way-i.do{width:13px;height:13px;stroke:#dfe5f2}
  .od-way b{font-size:11px}
  .od-way-z{min-width:18px;height:18px;box-sizing:border-box;padding:0 2px;border:1.3px solid var(--ink);border-radius:2px;color:var(--ink);font-size:10px;line-height:15.4px;text-align:center;font-variant-numeric:tabular-nums}
  .od-way :is(.me){--ink:#ffbe3d}.od-way :is(.opp){--ink:#f2604e}
  .dblite-own[data-watch] .od-way .me{--ink:#6cb8ff}.dblite-own[data-watch] .od-way .opp{--ink:#ff7b69}
  .od-lpn{font-weight:600;font-size:14px;color:#ff8a78;font-variant-numeric:tabular-nums}.od-lpn.up{color:#7ed08a}.od-lpn i{margin-left:6px;font-style:normal;font-weight:400;font-size:11px;color:#8693b4}
  .dblite-own[data-log=words] :is(.od-way,.od-lpn,.od-e .q.other){display:none}
  .dblite-own[data-log=pictures] .od-e:is(.play,.lp){grid-template-columns:2px 30px minmax(0,1fr) auto;align-items:center;padding:3px 4px 3px 0}
  .dblite-own[data-log=pictures] .od-e:is(.play,.lp)>.chip{width:30px;height:30px}
  .dblite-own[data-log=pictures] .od-e:is(.play,.lp) :is(.txt>b,.q.route),.dblite-own[data-log=pictures] .od-e.lp .q{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  .dblite-own[data-log=pictures] .od-e.bare .txt>b,.dblite-own[data-log=pictures] .od-e.play.drew .txt>b{position:static;width:auto;height:auto;clip-path:none;font-weight:400;color:#8693b4}
  .dblite-own[data-log=pictures] .od-e.play .cn{font-weight:600;color:#f2f5fb;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;line-height:1.25}
  .dblite-own[data-log=pictures] .od-e.play .cn.hidden{font-weight:400;color:#8693b4;font-style:normal}
  .dblite-own[data-log=pictures] .od-e.drew .txt{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;line-height:1.25}.dblite-own[data-log=pictures] .od-e.drew .cn{display:inline}
  .dblite-own[data-log=pictures] .od-e .q.fx{font-size:11px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1;overflow:hidden}
  .dblite-own[data-log=pictures] .od-e.play:hover .q.fx{-webkit-line-clamp:4}
  .dblite-own[data-log=pictures] .od-e :is(time){font-size:9px;padding:0}
  .dblite-own[data-log=pictures] .od-e.play.major{grid-template-columns:2px 38px minmax(0,1fr) auto;padding:4px 4px 4px 0}.dblite-own[data-log=pictures] .od-e.play.major>.chip{width:38px;height:38px}.dblite-own[data-log=pictures] .od-e.play.major .cn{font-size:13.5px}
  .dblite-own[data-log=pictures] .od-e.play.minor{grid-template-columns:2px 18px minmax(0,1fr) auto;padding:1px 4px 1px 0;opacity:.82}.dblite-own[data-log=pictures] .od-e.play.minor>.chip{width:18px;height:18px}.dblite-own[data-log=pictures] .od-e.play.minor .cn{font-size:11px;font-weight:400;-webkit-line-clamp:1}
  .dblite-own[data-log=pictures] .od-e.play.minor .od-end{flex-direction:row-reverse;align-items:center;gap:6px}.dblite-own[data-log=pictures] .od-e.play.minor .od-way{height:14px;scale:.85}
  .dblite-own[data-log=pictures] .od-e.sig{display:inline-grid;width:auto;grid-template-columns:2px 18px auto;margin-right:6px}
  .dblite-own[data-log=pictures] .od-e.sig :is(time,.who){display:none}.dblite-own[data-log=pictures] .od-e.sig .msg{color:#8693b4;font-size:11px}
  .od-turnh{margin:12px 0 4px;padding-bottom:3px;border-bottom:1px solid #2e3960;font-size:12px;font-variant-caps:all-small-caps;letter-spacing:.08em;color:var(--ink)}
  .od-turnh.me{--ink:#ffbe3d}.od-turnh.opp{--ink:#f2604e}
  .od-ph{display:flex;align-items:center;gap:6px;margin:4px 0;color:#6d7899;font-size:10px;letter-spacing:.08em;font-variant-caps:all-small-caps}
  .od-ph::before,.od-ph::after{content:"";flex:1;border-top:1px solid #252e50}
  .od-log[data-filter=plays] .od-log-list .od-e.chat,.od-log[data-filter=chat] .od-e:not(.chat),.od-log[data-filter=chat] .od-turnh,.od-log[data-filter=chat] .od-ph{display:none}
  .od-log[data-filter=chat] .od-log-body{display:none}.od-log[data-filter=chat] .od-talk{flex:1;max-height:none}
  .od-talk{flex:none;max-height:min(30%,220px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;margin-top:6px;padding:4px;border-radius:6px;background:#080d1ecc;box-shadow:inset 0 0 0 1px #2e3960;user-select:text;-webkit-user-select:text}
  .od-card .set.up{background:#ffbe3d!important;color:#121a30!important}.od-card.up{box-shadow:0 0 0 2px #ffbe3d}
  .dblite-own.od-rp{padding-bottom:calc(74px + var(--pad))!important}
  .dblite-own.od-rp :is(.od-social,form.od-chat,.od-time){display:none}
  .od-go{cursor:pointer}.od-e.od-go:hover{background:#ffffff0d}.od-e.now{background:#ffbe3d1f;box-shadow:inset 2px 0 #ffbe3d}.od-log-list>[hidden],.od-talk>[hidden]{display:none!important}
  .od-bar{position:fixed;left:0;right:0;bottom:0;height:74px;box-sizing:border-box;z-index:6;display:flex;align-items:center;gap:16px;padding:8px 16px;background:#0b1022;border-top:1px solid #2e3960;font:13px/1.2 Bahnschrift,"Segoe UI",system-ui,sans-serif}
  .od-bar .ctl{display:flex;gap:4px;flex:none}
  .dblite-own .od-bb{min-width:36px;height:34px;padding:0 9px;border:1px solid #2e3960;border-radius:6px;background:#151c36;color:#dfe5f2;font:600 13px/1 Bahnschrift,"Segoe UI",system-ui,sans-serif;cursor:pointer;white-space:nowrap}
  .dblite-own .od-bb:hover{background:#26305a;color:#ffcf6b}.dblite-own .od-bb[data-rp=play]{min-width:48px;background:#2c5f47;color:#eafff2}.dblite-own .od-bb.on{background:#ffbe3d;color:#121a30}
  .od-bar .mid{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}
  .od-bar .top{display:flex;align-items:center;gap:10px;min-width:0;height:18px}.od-bar .games{display:flex;gap:4px;flex:none}.dblite-own .od-bar .games .od-bb{height:18px;min-width:0;padding:0 8px;font-size:11px}.od-bar .where{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#c6cfe4}
  .od-bar .track{position:relative;height:30px;border-radius:5px;background:#111831;cursor:pointer;touch-action:none;outline-offset:2px}
  .od-bar .bands{position:absolute;inset:0;overflow:hidden;border-radius:5px;pointer-events:none}.od-bar .band{position:absolute;top:0;bottom:0;background:#2c3765}.od-bar .band.me{background:#4d4021}.od-bar .band.opp{background:#4a2730}.od-bar .band span{position:absolute;left:4px;top:3px;font-size:10px;font-weight:600;color:#ffffffa6}
  .od-bar .gm{position:absolute;top:0;bottom:0;width:3px;margin-left:-1px;background:#f2f5fb}
  .od-bar svg.lp{position:absolute;inset:0;width:100%;height:100%;z-index:1;pointer-events:none}.od-bar svg.lp path{fill:none;stroke-width:1.6;vector-effect:non-scaling-stroke}.od-bar svg.lp .me{stroke:#ffbe3d}.od-bar svg.lp .opp{stroke:#ff7b69}
  .od-bar .fill{position:absolute;left:0;top:0;bottom:0;background:#ffffff1c;border-radius:5px 0 0 5px;pointer-events:none;z-index:1}.od-bar .thumb{position:absolute;top:-3px;bottom:-3px;width:4px;margin-left:-2px;border-radius:2px;background:#fff;box-shadow:0 0 0 2px #0b1022;pointer-events:none;z-index:2}
  .od-bar .tip{position:absolute;bottom:calc(100% + 8px);translate:-50% 0;z-index:5;max-width:340px;padding:6px 10px;border-radius:6px;background:#080c18f2;box-shadow:0 0 0 1px #3d4a78;pointer-events:none;white-space:nowrap}.od-bar .tip[hidden]{display:none}.od-bar .tip b{display:block;color:#f2f5fb}.od-bar .tip span{color:#ffcf6b}
  .od-bar{z-index:30;--ssp-panel:#141a30;--ssp-panel-2:#1b2444;--ssp-line:#3d4a78;--ssp-text:#dfe5f2;--ssp-muted:#94a0bf;--ssp-accent:#ffbe3d;--ssp-you:#8fb7ff;--ssp-on-accent:#121a30}
  .od-bar .tip{padding:8px!important;max-width:none!important}.od-bar .tip{left:0!important;translate:none!important;will-change:transform}.od-bar .tip .wd{width:336px}.od-bar .tip .wd :is(b,span){display:block;height:18px;line-height:18px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .od-minihost{position:fixed;left:-4000px;top:0;width:813px;height:1185px;visibility:visible;pointer-events:none;contain:strict}.od-minihost>.cardfront{position:absolute!important;left:0!important;top:0!important;margin:0!important;transform:none!important;display:block!important}
  .od-minihost>.cardfront :is(div,span,img){position:absolute;box-sizing:content-box}
  .od-bar .mini i>canvas{display:none;width:100%;height:100%;border-radius:inherit}.od-bar .mini i.full>canvas{display:block}
  .od-bar .mini{width:400px;contain:layout paint;margin-bottom:6px;font-size:11px}.od-bar .mini .ln{display:flex;gap:10px;padding:2px 0;color:#a5b0cc}.od-bar .mini .ln b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.od-bar .mini .opp b,.od-bar .mini .opp .lp{color:#ff7b69!important}.od-bar .mini .me b,.od-bar .mini .me .lp{color:#ffbe3d!important}.od-bar .mini .ln span{color:#a5b0cc}.od-bar .mini .lp{font-weight:700}
  .od-bar .mini .gr{display:grid;grid-template-columns:repeat(7,1fr);gap:2px}.od-bar .mini .c{position:relative;height:58px;border-radius:2px;background:#4d402133;box-shadow:inset 0 0 0 1px #6b592a66;display:flex;align-items:center;justify-content:center}.od-bar .mini .c.opp{background:#4a273033;box-shadow:inset 0 0 0 1px #7a3a4266}.od-bar .mini .c.emz{background:#2d246055;box-shadow:inset 0 0 0 1px #6a55c066}.od-bar .mini .c.no{background:none;box-shadow:none}
  .dblite-own[data-watch] .od-bar .mini .me :is(b,.lp){color:#6cb8ff!important}
  .od-bar .mini .c.no i{display:none}.od-bar .tip{background:#080c18!important;zoom:var(--ui,1)}
  .od-bar .mini i{width:38px;height:55px;border-radius:2px;background:#1a2240 center/cover no-repeat;box-shadow:0 1px 2px #000a}.od-bar .mini i[hidden]{display:none}.od-bar .mini i.def{rotate:-90deg;scale:.9}.dblite-own:not([data-mode=phone]) .od-bar .mini i.theirs{rotate:180deg}.dblite-own:not([data-mode=phone]) .od-bar .mini i.theirs.def{rotate:90deg}.od-bar .mini i.down:not(.back){filter:brightness(.45)}.od-bar .mini i.token{background:#8a8f9c}
  .od-bar .mini em{position:absolute;right:1px;bottom:1px;padding:0 3px;border-radius:3px;background:#080c18e0;color:#f2f5fb;font:700 10px/13px "Segoe UI",system-ui,sans-serif}.od-bar .mini em:empty{display:none}
  .od-between{position:absolute;left:50%;top:50%;translate:-50% -50%;z-index:5;display:flex;flex-direction:column;align-items:center;gap:6px;padding:18px 34px;border-radius:12px;background:#0a1024ee;box-shadow:0 14px 34px #000a,0 0 0 1px #3d4a78;pointer-events:none}.od-between b{font-size:24px;color:#ffcf6b}.od-between span{color:#dfe5f2;font-size:15px}
  html.dblite-own-record #dblite-record{z-index:2147483640!important;bottom:auto!important;left:50%!important;transform:translateX(-50%);top:8px!important;right:auto!important;--ssp-panel:#141a30;--ssp-panel-2:#1b2444;--ssp-line:#3d4a78;--ssp-text:#dfe5f2}
  html.dblite-recording .dblite-own.od-rp :is(.od-bar,.od-handtools){visibility:hidden!important}
  .od-bar .track .dblite-notes-pins{z-index:3}.od-bar .track .dblite-notes-pin{top:15px!important;text-shadow:0 0 3px #000,0 0 3px #000}
  .od-talk:empty{display:none}
  .od-say{position:relative;overflow:hidden;margin:0 0 4px;padding:5px 8px;border-radius:6px;background:#1b2444;border-left:3px solid var(--ink);font-size:14px;line-height:1.35;overflow-wrap:anywhere;--ink:#8693b4}
  .od-say.me{--ink:#ffbe3d}.od-say.opp{--ink:#ff7b69}.od-say.watch{--ink:#8fb7ff}
  .od-say b{color:var(--ink);font-weight:600;margin-right:6px}.od-say b::after{content:":"}.od-say .msg{color:#f2f5fb}.od-say time{float:right;margin-left:8px;color:#6d7899;font-size:10px;padding-top:3px}
  .od-say.fresh{animation:od-say 1.6s ease-out}
  @keyframes od-say{0%{background:var(--ink);translate:0 6px;opacity:0}12%{opacity:1;translate:0 0}40%{background:color-mix(in srgb,var(--ink) 45%,#1b2444)}100%{background:#1b2444}}
  .od-typing{flex:none;margin-top:6px;padding:5px 9px;border-radius:6px;background:#2a3358;color:#f2f5fb;font-size:13px;font-weight:600;animation:od-typing 1.1s ease-in-out infinite alternate}.od-typing[hidden]{display:none}
  @keyframes od-typing{from{opacity:.65}to{opacity:1}}
  @media (prefers-reduced-motion:reduce){.od-say.fresh,.od-typing{animation:none}}
  .dblite-own .od-quickchat{flex:none;width:34px;padding:0!important;display:flex;align-items:center;justify-content:center}.dblite-own.od-rp .od-quickchat,.dblite-own[data-watch] .od-quickchat{display:none}
  .od-chat{display:flex;gap:6px;padding-top:6px;border-top:1px solid #252e50}
  .od-signal.me{height:max(34px,var(--peek))!important;align-items:center!important;top:auto!important;bottom:calc(var(--hh) + 2px)}
  .od-plate.can{cursor:pointer;border-radius:4px}.od-plate.can:hover{background:#ffffff0a}
  .od-social{flex:none;padding:5px 0;border-bottom:1px solid #252e50}
  .od-social .row{display:flex;gap:6px}
  .dblite-own .od-sb{flex:1;min-width:0;background:#151c36;border:1px solid #2e3960;border-radius:4px;color:#c6cfe4;font:inherit;font-size:12px;padding:5px 6px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .dblite-own .od-sb:hover{border-color:#5a6aa6;color:#f2f5fb}.dblite-own .od-sb.on{border-color:#ffbe3d;color:#ffcf6b}
  .dblite-own .od-sb.unread{background:#4b3d1c;border-color:#ffbe3d;color:#ffe0a0}
  .od-names{display:flex;flex-wrap:wrap;gap:2px 10px;max-height:38px;overflow-y:auto;padding-top:6px;font-size:12px;scrollbar-width:thin}
  .od-names[hidden],.od-ends[hidden]{display:none}.od-ends{flex-wrap:wrap;padding-top:6px}
  .od-names button{background:none;border:0;padding:0;font:inherit;color:#a5b0cc;cursor:pointer}.od-names button:hover{color:#ffcf6b}
  .od-people{flex:1;min-height:0;display:flex;flex-direction:column;gap:6px;padding-top:6px}
  .od-log.panel>:is(.od-log-head,.od-log-body,.od-talk,.od-typing,form.od-chat){display:none}
  .od-phead{display:flex;align-items:center;gap:8px;min-width:0}.od-phead b{flex:1;min-width:0;font-size:14px;color:#f2f5fb;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .od-dot{width:8px;height:8px;border-radius:50%;background:#56617f;flex:none}.od-dot.in{background:#56c98a}.od-dot.away{background:#d6a23e}
  .od-plist,.od-msgs{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin}
  .dblite-own .od-pr{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;background:none;border:0;border-radius:3px;color:#dfe5f2;font:inherit;font-size:13px;text-align:left;padding:5px 6px;cursor:pointer}
  .dblite-own .od-pr:hover{background:#ffffff0f}.od-pr .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.od-pr .tag{font-size:11px;color:#8693b4}.od-pr.unread .nm{color:#ffcf6b;font-weight:600}
  .od-msgs{padding:2px 4px;font-size:13px;line-height:1.4;user-select:text;-webkit-user-select:text}
  .od-msgs p{margin:0 0 4px;overflow-wrap:anywhere}.od-msgs p b{color:#ff8f7d;font-weight:600}.od-msgs p.me b{color:#ffbe3d}.od-msgs p.note{color:#8693b4}
  .dblite-own .od-people input{background:#0a0e1c!important;border:1px solid #3d4a78!important;color:#dfe5f2!important;border-radius:3px;height:32px;width:100%!important;box-sizing:border-box;padding:0 8px;font:inherit;box-shadow:none!important}
  .od-more{display:flex;flex-direction:column;gap:6px;min-width:190px}.od-mg+.od-mg{border-top:1px solid #2e3960;padding-top:6px}
  .od-mi{display:block;width:100%;box-sizing:border-box;background:none;border:0;border-radius:3px;color:#dfe5f2;font:inherit;font-size:13px;text-align:left;padding:7px 8px;cursor:pointer}
  .od-mi:hover,.od-mi:focus-visible{background:#26305a;outline:none}.od-mi.on{color:#ffcf6b}
  .od-mi.sub::after{content:"\\203a";float:right;color:#8693b4}.od-mi.sub[aria-expanded=true]::after{rotate:90deg}
  .od-sub{padding-left:12px;border-left:1px solid #3d4a78;margin-left:8px}.od-sub[hidden]{display:none}
  .dblite-own-sheet .od-mi{min-height:44px}
  .od-chat textarea{flex:1;min-width:0;background:#0a0e1c;border:1px solid #2e3960;color:#dfe5f2;border-radius:3px;padding:6px 8px;font:inherit;user-select:text;
    -webkit-user-select:text;touch-action:manipulation}
  .od-chat textarea:focus{outline:none;border-color:#ffbe3d}
  .dblite-own .od-chat textarea{background:#0a0e1c!important;border:1px solid #3d4a78!important;color:#dfe5f2!important;height:34px;box-shadow:none!important}
  .dblite-own .od-chat textarea::placeholder{color:#6f7d76;opacity:1}
  .od-banner{position:absolute;left:50%;top:6px;translate:-50% 0;z-index:6;display:flex;gap:8px;align-items:center;white-space:nowrap;background:#0f1426;
    border:1px solid #ffbe3d;color:#dfe5f2;border-radius:3px;padding:4px 4px 4px 10px}
  .od-viewer{position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;background:color-mix(in srgb,#0f1426 calc(var(--od-alpha,.75) * 100%),transparent);border:1px solid #2e3960;border-radius:3px;transition:opacity .12s}
  .od-viewer.dbgrid{inset:auto;box-sizing:border-box;box-shadow:0 12px 28px #000b}.od-viewer.dbgrid .od-viewer-grid{min-height:0}
  .dblite-own.drag-viewer .od-viewer{opacity:.12;pointer-events:none}
  .od-viewer-head{display:flex;align-items:center;gap:8px;padding:6px 8px;border-bottom:1px solid #252e50}
  .od-viewer-head .t{flex:1;color:#94a0bf;font-variant-caps:all-small-caps;letter-spacing:.08em}
  .od-viewer-grid{flex:1;overflow-y:auto;touch-action:pan-y;display:grid;grid-template-columns:repeat(auto-fill,var(--vw));grid-auto-rows:calc(var(--vw) * 86 / 59);
    gap:var(--g);padding:8px;align-content:start;justify-content:center}
  .od-viewer-grid .od-card{width:var(--vw);height:calc(var(--vw) * 86 / 59);touch-action:pan-y}
  /* A list's cards share one size, known from the list's own numbers (--vw in the grid, --fw and --fh in the fan, arcFan()): their pictures
     are scaled from it, the face lying inside the card's 1 px border, not from a size container per card (one more style pass per card:
     opening the Deck list took 39 passes instead of 7 with the containers, measured 2026-11-29). */
  .od-viewer-grid .od-card>.face,.od-arc .od-card>.face{container-type:normal}
  .od-viewer-grid .od-card>.face>.cardfront{transform:scale(tan(atan2(calc(var(--vw) - 2px),813px)),tan(atan2(calc(var(--vw) * 86 / 59 - 2px),1185px)))!important}
  .od-arc .od-card>.face>.cardfront{transform:scale(tan(atan2(calc(var(--fw) - 2px),813px)),tan(atan2(calc(var(--fh) - 2px),1185px)))!important}
  .od-oppline{display:flex;align-items:baseline;gap:8px;flex:1;min-width:0;height:100%;align-items:center}
  .od-bottom .od-btn{flex:1;min-width:0}
  .od-bottom .od-lpbtn{font-size:var(--lp);flex:none;padding:0 6px}
  .od-me{display:flex;flex-direction:column;align-items:flex-start;gap:2px;flex:none;max-width:30%;min-width:0;padding-left:6px;border-left:2px solid #ffbe3d}
  .od-me .nm{color:#ffbe3d;font-size:11px;line-height:1;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .od-bottom .od-me .od-lpbtn{padding:0}
  .dblite-own-sheet{position:fixed;inset:0;z-index:2147483610;background:#000a;display:flex;align-items:flex-end;justify-content:center;
    font:13px/1.3 Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif;color:#dfe5f2}
  .od-sheet-box{background:#141a30;border-top:1px solid #2e3960;width:min(480px,100%);max-height:82%;overflow:auto;touch-action:pan-y;padding:12px;
    border-radius:6px 6px 0 0;display:flex;flex-direction:column;gap:10px}
  .od-menu{position:fixed;z-index:2147483610;background:#141a30;border:1px solid #2e3960;border-radius:3px;padding:6px;min-width:190px;max-width:300px;max-height:72vh;
    overflow:auto;box-shadow:0 3px 0 #0006;display:flex;flex-direction:column;gap:6px;font:13px/1.3 Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif;color:#dfe5f2}
  .od-head{display:flex;gap:10px;align-items:center}
  .od-head .chip{width:44px;height:64px;border-radius:3px;background:#1a2240 center/cover no-repeat;flex:none;box-shadow:0 2px 0 #0007}
  .od-head b{font-size:14px;font-weight:600;color:#f2f5fb}
  .od-gt{color:#8693b4;font-size:11px;font-variant-caps:all-small-caps;letter-spacing:.08em;margin-top:2px}
  .od-group{display:flex;flex-direction:column;gap:4px}
  .od-group.move,.od-group.other{flex-direction:row;flex-wrap:wrap}
  .od-group .od-gt{width:100%}
  .od-act{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
  .od-more-list[hidden]{display:none!important}
  .od-menu .od-group.play .od-btn{width:100%;text-align:left}
  .od-menu.od-list.od-scaled-menu{max-width:clamp(300px,calc(var(--cw) * 4.2),420px)}
  .od-scaled-menu .od-btn{font-size:clamp(13px,calc(var(--cw) * .2),20px);min-height:clamp(26px,calc(var(--cw) * .43),42px)}
  .dblite-own-sheet.od-scaled-menu .od-btn{min-height:44px}
  .od-menu.two{max-width:min(600px,calc(100vw - 16px))}.od-menu.two .od-cols{display:flex;gap:10px;align-items:flex-start}.od-menu.two .od-col{flex:1 1 0;min-width:150px;display:flex;flex-direction:column;gap:6px}
  .dblite-own-sheet .od-group.play .od-act>.od-btn{flex:1 1 140px;text-align:left}
  .od-mini{display:flex;gap:4px}
  .od-mini .od-btn{min-width:44px;padding:4px 6px}
  .od-pad{display:flex;flex-direction:column;gap:8px;min-width:220px}
  .od-pad .now{font-size:22px;font-weight:600;color:#f2f5fb}
  .od-pad input{background:#0a0e1c;border:1px solid #2e3960;color:#dfe5f2;border-radius:3px;padding:6px 8px;font:inherit;width:100%}
  .od-pad input:focus{outline:none;border-color:#ffbe3d}
  .dblite-own-chips{position:fixed;inset:0;z-index:2147483612}
  .od-chips{position:fixed;display:flex;gap:4px;background:#141a30;border:1px solid #2e3960;border-radius:3px;padding:4px;box-shadow:0 3px 0 #0006;
    font:13px/1.3 Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif}
  .od-chips .od-btn{min-height:44px}
  .od-chips .od-btn.on{background:#ffbe3d;color:#0f1426;border-color:#ffbe3d}
  .dblite-own-pop{position:fixed;z-index:2147483605;width:230px;background:#141a30;border:1px solid #2e3960;border-radius:3px;padding:8px;pointer-events:none;
    display:flex;flex-direction:column;gap:5px;font:13px/1.3 Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif;color:#dfe5f2;box-shadow:0 3px 0 #0006}
  .dblite-own-pop[hidden]{display:none}
  .dblite-own-ghost{position:fixed;z-index:2147483615;pointer-events:none;border-radius:3px;border:1px solid #070908;background:#1a2240 center/cover no-repeat;
    box-shadow:0 8px 0 #0005;scale:1.08}
  .dblite-own-fx{position:fixed;z-index:2147483601;pointer-events:none;margin:0}
  .dblite-own-toast{position:fixed;left:50%;bottom:72px;translate:-50% 0;z-index:2147483620;background:#141a30;color:#dfe5f2;border:1px solid #3d4a78;border-radius:3px;
    padding:6px 12px;font:13px Bahnschrift,"Segoe UI",system-ui,sans-serif;pointer-events:none;max-width:90vw}
  .od-toasts{position:fixed;left:50%;bottom:72px;translate:-50% 0;z-index:2147483620;display:flex;flex-direction:column;align-items:center;gap:6px;pointer-events:none;width:max-content;max-width:min(640px,92vw)}
  .od-toasts>.dblite-own-toast{position:static;translate:none;max-width:100%;padding:9px 16px;font-size:16px;line-height:1.3;text-align:center;border-color:#5a6aa6;box-shadow:0 6px 18px #000a}
  .dblite-own-toggle{position:fixed;left:50%;top:4px;translate:-50% 0;z-index:2147483630;border:1px solid #ffbe3d;background:#0f1426e6;color:#ffbe3d;border-radius:3px;
    padding:4px 12px;font:12px Bahnschrift,"Segoe UI",system-ui,sans-serif;font-variant-caps:all-small-caps;letter-spacing:.06em;cursor:pointer}
  /* The board's middle row: turn, phase medallion and OK/Think/End drawn as cells of the board (they tilt with it). */
  .dblite-own .od-board .od-util{box-shadow:none;background:none;flex-direction:column;gap:3px;text-align:center;min-width:0}
  .od-tcell .tn{font-size:max(10px,calc(var(--cw) * .16));letter-spacing:.06em;font-variant-caps:all-small-caps;color:#b8c0b9;line-height:1.1}
  .od-tcell .tw{font:700 max(11px,calc(var(--cw) * .22))/1.1 Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif;color:#a5b0cc;text-shadow:0 1px 2px #000}
  .od-tcell.me .tw{color:#ffcf6b}.od-tcell.opp .tw{color:#ff7b69}
  .od-medal{position:relative;width:min(calc(var(--cw) * .98),calc(var(--ch) * .9));aspect-ratio:1;border-radius:50%;flex:none;display:flex;flex-direction:column;
    align-items:center;justify-content:center;gap:2px;cursor:pointer;color:#f2f5fb;background:radial-gradient(circle at 50% 32%,#2c2619,#0f1426 72%);
    box-shadow:0 0 0 1.5px #ffbe3d,0 0 14px #ffbe3d55,inset 0 0 12px #000b;outline:none}
  .od-medal:focus-visible{box-shadow:0 0 0 2.5px #ffcf6b,0 0 16px #ffbe3d88,inset 0 0 12px #000b}
  .od-medal .code{font:700 max(14px,calc(var(--cw) * .32))/1 Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif;letter-spacing:.02em;text-shadow:0 1px 3px #000}
  .od-medal .pn{font-size:max(8px,calc(var(--cw) * .1));line-height:1.05;color:#c9b88f;max-width:84%;font-variant-caps:all-small-caps;letter-spacing:.04em}
  /* The phase shown is never the darker one (a player's trial, 2026-11-27): off your turn, its ring turns the opponent's red, as on the
     base table, instead of the whole medallion going grey and dark. */
  .od-medal.off{cursor:default;box-shadow:0 0 0 1.5px #ff7b69,inset 0 0 12px #000b}
  .od-next{position:absolute;right:-8%;top:50%;translate:0 -50%;min-width:max(22px,calc(var(--cw) * .3));height:max(22px,calc(var(--cw) * .3));padding:0 .3em;
    border-radius:999px;border:1px solid #ffbe3d;background:#0f1426;color:#ffbe3d;font:700 max(11px,calc(var(--cw) * .18))/1 Bahnschrift,"Segoe UI",system-ui,sans-serif;
    cursor:pointer;box-shadow:0 2px 4px #000a}
  .od-next:hover:not(:disabled){background:#ffbe3d;color:#0f1426}
  .od-next:disabled{opacity:.35;cursor:default}
  .od-ctl{justify-content:center;align-items:stretch!important;padding:1px}
  .dblite-own[data-mode=phone] .od-ctl .sub,.dblite-own[data-mode=phone] .od-next{display:none}
  .dblite-own[data-mode=compact] .od-ctl .sub,.dblite-own[data-mode=compact] .od-medal .pn,.dblite-own[data-mode=compact] .od-next{display:none}
  .dblite-own[data-mode=phone] .od-bottom .od-btn{flex:1 1 0;min-height:44px;padding:0 4px}
  .dblite-own .od-ctl .od-btn{min-height:0;min-width:0;padding:0 2px;margin:0;background:#0f1426d9;line-height:1;overflow:hidden;text-overflow:ellipsis}
  .dblite-own .od-ctl [data-act=ok]{flex:1.6 1 0;font:700 max(13px,calc(var(--cw) * .27))/1 Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif;
    border-color:#ffbe3d;color:#ffcf6b;letter-spacing:.04em}
  .dblite-own .od-ctl [data-act=ok].on{background:#ffbe3d;color:#0f1426}
  .od-ctl .sub{flex:1 1 0;display:flex;gap:3px;min-height:0}
  .dblite-own .od-ctl .sub .od-btn{flex:1 1 0;font-size:max(10px,calc(var(--cw) * .14))}
  .dblite-own[data-mode=phone] .od-ctl [data-act=ok]{flex:2.4 1 0;min-height:min(44px,calc(var(--ch) * .58))}
  .od-menu.od-field-actions:not(.touch) .od-btn{font-size:clamp(12px,1vw,15px);min-height:26px}
  .od-menu.touch .od-btn{min-height:44px}
  .od-menu.od-phasemenu{max-width:calc(100vw - 16px)}
  .od-phasepick .od-row{flex-wrap:nowrap;gap:4px}
  .od-menu .od-phasepick .od-row .od-btn{width:auto;min-width:38px;text-align:center}
  .od-menu.od-scaled-menu .od-phasepick .od-row .od-btn{font-size:clamp(14px,calc(var(--cw) * .23),24px);min-height:clamp(44px,calc(var(--cw) * .65),72px);min-width:clamp(38px,calc(var(--cw) * .62),64px)}
  .od-phasepick .od-row .od-btn.turn{margin-left:8px;white-space:nowrap}
  .od-menu.touch.od-phasemenu{width:min(374px,calc(100vw - 16px));box-sizing:border-box}
  .od-menu.touch.od-phasemenu .od-row .od-btn{flex:1 1 0;min-width:0;padding:4px 2px}
  .od-menu.touch.od-phasemenu .od-row .od-btn.turn{flex-basis:auto;min-width:48px;margin-left:4px}
  /* The pile fan: a flat layer above the tilted board; the cards keep their own place. */
  .od-fan{position:absolute;inset:0;z-index:5;transition:opacity .12s}
  .od-fan .od-card{position:absolute;box-shadow:0 8px 14px #000c,0 0 0 1px #ffffff26;transition:translate .12s}
  .dblite-own:not([data-mode=phone]) .od-fan .od-card:hover{translate:0 -6px}
  .dblite-own.drag-viewer .od-fan{opacity:.12;pointer-events:none}
  .od-stage>.od-fx{position:absolute;left:0;top:0;width:100%;height:100%;z-index:3;pointer-events:none}
  /* Spellspeed's VFX slider sat over the Send button. */
  html.dblite-own-on #dblite-vfx-volume{display:none!important}
  html.dblite-own-on #dblite-replay-rate{display:none!important}
  /* Base: one flat surface, one frame, nothing that glows. */
  .dblite-own[data-table=plain] .od-stage{background:#0f1426}
  .dblite-own[data-table=plain] :is(.od-opphand,.od-board,.od-hand){position:relative}
  .dblite-own[data-table=plain] .od-board .od-cell:not(.od-util){background:#171e38}
  .dblite-own[data-table=plain] .od-cell[data-spot^="opp-"]:not(.lit){box-shadow:inset 0 0 0 1px #573a35}
  .dblite-own[data-table=plain] .od-cell[data-spot^="me-"]:not(.lit){box-shadow:inset 0 0 0 1px #4f452c}
  .dblite-own .od-zn{position:absolute;left:50%;top:50%;translate:-50% -50%;z-index:0;font-size:max(13px,calc(var(--cw) * .2));font-weight:600;line-height:1;color:#c9d2ea5c}
  .od-cell:has(>.od-card:not(.sent))>.od-zn{display:none}
  .dblite-own[data-table=plain] .od-medal{background:#171e38;box-shadow:inset 0 0 0 2px #ffbe3d}
  .dblite-own[data-table=plain] .od-medal.off{filter:none;box-shadow:inset 0 0 0 2px #ff7b69;color:#f2f5fb}
  .dblite-own[data-table=plain] .od-medal:not(.off):hover{background:#221e14}
  .dblite-own[data-table=plain] :is(.od-medal .code,.od-tcell .tw){text-shadow:none}
  .dblite-own[data-table=plain] .od-cell.land::after{box-shadow:0 0 0 1px var(--glow,#ffbe3d);animation-duration:.3s}
  /* A raised hand card stays inside its own row, clear of the buttons above. */
  .dblite-own[data-table=plain]:not([data-mode=phone]) .od-hand .od-card:is(.sel,:hover){translate:0 -6px}
  .dblite-own[data-table=plain][data-mode=compact] .od-fstat{display:flex;flex-direction:column;align-items:center;font-size:10px;padding:1px 3px}
  .dblite-own[data-table=plain][data-mode=compact] .od-fstat>i{display:none}
  .dblite-own[data-table=plain] .od-hand{isolation:isolate}
  .dblite-own[data-table=plain] .od-top .od-btn{min-width:72px}
  .dblite-own[data-table=plain] .od-fstat{font-size:min(max(11px,calc(var(--cw) * .21)),max(10px,calc((var(--cw) - 6px) * .19)))}
  .dblite-own[data-table=plain][data-mode=phone] .od-me .od-lpbtn{min-height:40px}
  /* Base on a desktop: DuelingBook's own arrangement. */
  .dblite-own .od-tools{justify-content:space-evenly}
  .od-tools .grid{display:grid;grid-template-columns:auto auto;gap:calc(var(--ch) * .06) calc(var(--ch) * .1)}
  .od-ib{display:inline-flex;align-items:center;justify-content:center;padding:0;border:0;border-radius:6px;background:none;color:#dfe5f2;cursor:pointer;
    width:calc(var(--ch) * .38);height:calc(var(--ch) * .38);opacity:.8}
  .od-ib:hover{background:#ffffff12;opacity:1}
  .od-ib .od-em{height:80%;max-width:88%;font-size:20px}
  .od-em{object-fit:contain;line-height:1;pointer-events:none;user-select:none;-webkit-user-drag:none}
  .od-ib[data-act=counter]{cursor:grab;touch-action:none}
  .dblite-own .od-life{align-items:center;justify-content:center;gap:calc(var(--ch) * .05)}
  .dblite-own .od-life .lp{font:700 calc(var(--ch) * .27)/1 Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif;font-variant-numeric:tabular-nums;border:0}
  .dblite-own .od-life .lp.opp{color:#ff8472}.dblite-own .od-life .lp.me{color:#ffcb57}
  .dblite-own .od-life .lp.me:hover{color:#ffe0a0}
  .od-life .mid{font-size:max(10px,calc(var(--ch) * .11));line-height:1;font-weight:600;color:#ff7b69}.od-life .mid.me{color:#ffcb57}
  .od-actions,.od-handtools{position:absolute;bottom:0;z-index:2;width:calc(var(--ends) - 10px);height:var(--hh);display:flex;flex-direction:column;gap:6px;justify-content:center}
  .od-actions{right:max(2px,calc(var(--ea) - 30px))}.od-handtools{left:var(--ea)}
  /* The tiles take the hand's end as before the polish round (ends - 10 px), never wider: the hand stops short of them. */
  .od-acts [hidden]{display:none!important}
  .dblite-own .od-new{height:22px;padding:0 8px;line-height:20px}
  .dblite-own[data-mode=compact] :is(.od-actions,.od-handtools){gap:3px}
  .dblite-own :is(.od-actions,.od-handtools) .od-btn{min-height:0;height:calc(var(--hh) * .2);padding:0 4px;font-size:max(10px,min(calc(var(--hh) * .1),calc((var(--ends) - 10px) * .17)));line-height:1;flex:none}
  /* The label keeps to the tile's width, which stays (ends - 10 px) on big windows while the hand grows (user, 2026-12-02: "Show hand"
     ran out of its button at 2560 px). */
  .dblite-own .od-stage>.od-handtools .od-btn{min-height:calc(1em + 3px);min-width:max-content}
  .od-actions .od-row{flex-wrap:nowrap}
  .dblite-own .od-actions :is([data-act=ok],[data-act=think]){flex:1;height:calc(var(--hh) * .4);padding:0;display:flex;align-items:center;justify-content:center;border-radius:6px}
  .dblite-own .od-actions [data-act=think]{background:#4b3d1c;border-color:#8a7038}
  .dblite-own .od-actions [data-act=ok]{background:#1f4630;border-color:#4d8a63}
  .dblite-own .od-actions [data-act=think]:hover{background:#655326}.dblite-own .od-actions [data-act=ok]:hover{background:#2b5f41}
  .dblite-own .od-actions [data-act=think].on{background:#c99a2e!important;border-color:#f0c860}.dblite-own .od-actions [data-act=ok].on{background:#3a9a5f!important;border-color:#8fe0ac}
  .dblite-own .od-actions .od-btn .od-em{height:72%;max-width:80%;font-size:24px}
  .od-actions .od-btn:active{scale:.95}
  .od-signal{position:absolute;left:50%;top:0;translate:-50% 0;z-index:4;display:flex;align-items:center;gap:8px;height:max(30px,var(--peek));box-sizing:border-box;padding:3px 16px 3px 8px;border-radius:999px;
    pointer-events:none;white-space:nowrap;background:#1a2240f2;border:2px solid var(--sig);box-shadow:0 2px 10px #000a;color:#f2f4ef}
  .od-signal[hidden]{display:none}
  [data-sig]{--sig:#4fc07c}[data-sig=think]{--sig:#e0b040}.od-signal[data-sig=look]{--sig:#ff7b69}.od-signal.me[data-sig=look]{--sig:#6cb8ff}
  .od-signal[data-sig=look] .od-eyeic{font-size:22px;line-height:1}
  .od-signal .od-em{height:100%;font-size:28px}
  .od-signal b{font-size:17px;font-weight:700;color:var(--sig)}.od-signal .nm{font-size:12px;color:#a5b0cc}
  .od-pop-signal{position:absolute;z-index:4;translate:-50% -50%;pointer-events:none;width:min(120px,calc(var(--ch) * 1.1));aspect-ratio:1;border-radius:50%;background:#0f1426d9;display:flex;align-items:center;justify-content:center;
    box-shadow:0 0 0 3px var(--sig),0 8px 24px #000c}
  .od-pop-signal .od-em{height:66%;font-size:72px}
  .od-result{position:absolute;left:50%;top:50%;translate:-50% -50%;z-index:6;pointer-events:none;background:#0f1426f2;border:1px solid #ffbe3d;border-radius:8px;padding:12px 20px;font-size:18px;font-weight:600;color:#f2f4ef;white-space:nowrap}
  .od-cnt{position:absolute;right:4px;top:4px;pointer-events:none;min-width:1.5em;box-sizing:border-box;text-align:center;font:700 max(11px,calc(var(--cw) * .2))/1.5 Bahnschrift,"Segoe UI",system-ui,sans-serif;border-radius:999px;background:#2b6fc4;color:#fff;
    box-shadow:0 0 0 2px #080c18;z-index:2}
  .od-cghost{position:fixed;z-index:2147483615;pointer-events:none;translate:-50% -50%;opacity:.7}.od-cghost .od-em{width:34px;height:34px;font-size:30px}.od-cghost.can{opacity:1;scale:1.2}
  .od-plate{display:flex;align-items:center;gap:12px;padding:6px 2px;flex:none;--ink:#ffbe3d}.od-plate.opp{--ink:#ff7b69;border-bottom:1px solid #252e50}.od-plate.me{border-top:1px solid #252e50}
  .od-plate .av{position:relative;width:40px;height:40px;flex:none;border-radius:6px;background:#1a2240;box-shadow:0 0 0 2px var(--ink);display:flex;align-items:center;justify-content:center;font-size:22px;color:#94a0bf}
  .dblite-own[data-mode=compact] .od-plate .av{width:36px;height:36px}
  .dblite-own .od-plate .av>img{width:100%;height:100%;object-fit:cover;border-radius:6px}
  .od-plate .od-mark{position:absolute;right:-8px;bottom:-6px;width:38px;height:38px;border-radius:50%;background:#0f1426;box-shadow:0 0 0 2px var(--sig);display:flex;align-items:center;justify-content:center}
  .od-plate .od-mark .od-em{height:28px;font-size:24px}
  .od-plate .tx{display:flex;flex-direction:column;gap:2px;flex:1;min-width:0}
  .od-plate .nm{color:var(--ink);font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .od-plate .sub{color:#8693b4;font-size:12px;min-height:1.3em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.od-plate .sub.live{color:#f2f5fb}
  .od-plate .hc{color:#8693b4;font-size:12px;white-space:nowrap}
  .od-side{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding-top:8px;border-top:1px solid #252e50}
  .od-dock{position:absolute;left:50%;bottom:5px;translate:-50% 0;display:flex;gap:4px;z-index:2}
  /* + / Draw only while the pointer is over the Deck (user, 2026-11-27); always on touch screens. */
  @media (hover:hover){.od-dock{opacity:0;transition:opacity .1s}.od-cell:hover>.od-dock,.od-dock:focus-within{opacity:1}}
  /* Feel experiment "press": what is pressed answers on the press itself (buttons give a little; cards and piles brighten). Only the
     individual scale property and a filter: the cards' own transform (their place in the hand) is never touched. */
  .dblite-own[data-feel~=press] :is(.od-btn,.od-bb,.od-sb,.od-draw,.od-medal,.od-next,.od-tab):active:not(:disabled){scale:.94;filter:brightness(1.18);transition:scale 40ms ease-out,filter 40ms ease-out}
  .dblite-own[data-feel~=press] .od-cell.pile:active{filter:brightness(1.22) saturate(1.08);transition:filter 30ms ease-out}
  /* On the 3D table neither: a scale on the phase medallion and a filter on a pile (which flattens its 3D cards) moved the press off
     its control in Chrome's hit test, so the pointer went up on the cell or card under it and the click never reached the medallion
     or the Deck's + / Draw (live QA 2026-11-28: a real click on the medallion did nothing; a synthetic .click() worked). */
  html.dblite-sp .dblite-own[data-feel~=press] .od-board :is(.od-btn,.od-bb,.od-sb,.od-draw,.od-medal,.od-next,.od-tab):active:not(:disabled){scale:none}
  html.dblite-sp .dblite-own[data-feel~=press] .od-board .od-cell.pile:active{filter:none}
  @media (prefers-reduced-motion:reduce){.dblite-own[data-feel~=press] :is(.od-btn,.od-bb,.od-sb,.od-draw,.od-medal,.od-next,.od-tab):active{scale:none}}
  .od-draw{border:1px solid #ffbe3d;border-radius:4px;background:#0f1426e6;color:#ffcf6b;font:600 max(10px,min(12px,calc(var(--cw) * .17)))/1 Bahnschrift,"Segoe UI",system-ui,sans-serif;padding:5px calc(var(--cw) * .08);cursor:pointer}
  .od-draw:hover{background:#ffbe3d;color:#0f1426}
  .od-panes{display:flex;gap:12px;flex:1;min-height:0}
  .od-pane{flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:6px;overflow:hidden auto}
  .od-pane+.od-pane{border-left:1px solid #252e50;padding-left:12px}
  .od-pane h3{margin:0;font-size:15px;font-weight:600;color:#f2f4ef;line-height:1.2}.od-pane .od-text{font-size:13px}
  .od-pane .top{display:flex;gap:6px;align-items:flex-start}.od-pane .top h3{flex:1}
  /* The card read on the left fits its column (fitPanel): the name on one line, smaller, else on two; the text smaller down to a
     readable size, else its own box scrolls under the picture (user, 2026-12-02: the text and long names did not fit). */
  .od-pane .top h3{min-width:0;overflow-wrap:anywhere}.od-pane h3.od-1line{white-space:nowrap;overflow:hidden}
  .od-panes:not(.two)>.od-pane>.od-text{flex:1 1 auto;min-height:4.4em;overflow:hidden auto;overscroll-behavior:contain}
  :is(.od-pane,.od-pane>.od-text){scrollbar-width:thin;scrollbar-color:color-mix(in srgb,currentColor 38%,transparent) transparent}
  /* A Pendulum card's two effects on their own lines under their titles in the printed text too (the split text's style did it only
     once Split had been shown: "Pendulum EffectYou can…"). */
  .od-pane .od-fxtext>span{display:block}.od-pane .od-fxtext>span+span{margin-top:10px}.od-pane .od-fxtext>span>b{display:block;color:#8693b4;font-weight:600;font-size:12px}
  .od-x{border:0;background:none;color:#94a0bf;font-size:18px;line-height:1;cursor:pointer;padding:0 4px}.od-x:hover{color:#f2f4ef}
  .od-ref{color:#8fc7ff;cursor:pointer;text-decoration:underline dotted #8fc7ff80;text-underline-offset:2px}.od-ref:hover{color:#c5e2ff}
  .od-reflist{display:flex;flex-direction:column;gap:2px}.od-reflist button{display:flex;align-items:center;gap:10px;border:0;border-radius:5px;background:none;color:#cdd5e6;font:inherit;text-align:left;padding:4px;cursor:pointer}.od-reflist button:hover{background:#ffffff12;color:#fff}.od-reflist .tx{display:flex;flex-direction:column;min-width:0}.od-reflist b{font-weight:600}.od-reflist small{color:#8693b4;font-size:11px}
  .od-peekcard .st.row{display:flex;align-items:center;gap:8px}.od-peekcard .st .od-thumb{width:28px;height:28px}
  .od-log .od-e.play:not(.od-go):hover{background:#ffffff0a}
  /* Watching: neither player is you. Blue and red, on the board, the Life Points and the log. */
  .dblite-own[data-watch] :is(.od-pl.me,.od-e.me,.od-turnh.me,.od-say.me,.od-plate.me,.od-fl.me){--ink:#6cb8ff}
  .dblite-own[data-watch] :is(.od-pl.opp,.od-e.opp,.od-turnh.opp,.od-say.opp,.od-plate.opp,.od-fl.opp){--ink:#ff7b69}
  .dblite-own[data-watch] :is(.od-e.watch,.od-say.watch){--ink:#b9a7e8}
  .dblite-own[data-watch] :is(.od-tcell.me .tw,.od-life .lp.me,.od-life .mid.me,.od-picks.me .nm){color:#6cb8ff}
  .dblite-own[data-watch] .od-log-list .od-e.me{background:#6cb8ff14}.dblite-own[data-watch] .od-log-list .od-e.opp{background:#ff7b6914}.dblite-own[data-watch] .od-log-list .od-e{margin-bottom:2px;border-radius:4px}
  .dblite-own[data-watch] .od-e.play .txt>b:first-child{color:var(--ink)}
  .dblite-own[data-watch][data-table=plain] .od-board .od-cell[data-spot^="me-"]:not(.lit){background:#4aa3ff1a;box-shadow:inset 0 0 0 1.5px #3f7fc4}
  .dblite-own[data-watch][data-table=crystal] .od-cell[data-spot^="me-"]{box-shadow:inset 0 0 0 1px #6cb8ffcc,0 0 10px #4aa3ff66;background:#4aa3ff14}
  .dblite-own[data-watch] .od-eye[data-who=me]{box-shadow:0 0 0 2px #6cb8ff}
  .dblite-own[data-watch] .od-bar .band.me{background:#22406b}.dblite-own[data-watch] .od-bar svg.lp .me{stroke:#6cb8ff}
  .od-wheel{position:fixed;filter:drop-shadow(0 8px 16px #0009)}.od-wheel svg{display:block}
  .od-wheel g{cursor:pointer;outline:none}.od-wheel path{fill:#1a2240f5;stroke:#ffbe3d;stroke-width:1}.od-wheel g:is(:hover,:focus-visible) path{fill:#4b3d1c}
  .od-wheel text{fill:#f2f4ef;font:600 13px Bahnschrift,'Segoe UI',system-ui,sans-serif;text-anchor:middle;pointer-events:none}
  .od-wheel-x{position:absolute;left:50%;top:50%;translate:-50% -50%;width:48px;height:48px;border-radius:50%;border:1px solid #3d4a78;background:#0f1426;color:#dfe5f2;font-size:20px;cursor:pointer}
  html.dblite-own-on #dblite-lag-warning{z-index:2147483618!important;left:50%!important;right:auto!important;top:8px!important;bottom:auto!important;translate:-50% 0}
  html.dblite-own-on #dbte-root{z-index:2147483625!important}
  /* DuelingBook's own cards under this view are never seen, but its observer (watch.min.js → onRotate) re-reads each card's rotation
     and refits its name and text on every style change: 238 layouts to open a Deck list (CPU ×4: 5.5 s of work, 742 ms tasks).
     Not displayed, those reads cost nothing (7 layouts, 2.4 s, 144 ms; measured 2026-12-01). When the view steps aside (DuelingBook's
     zone or target choice, its own list, the view off) html loses dblite-own-on and they show again. */
  html.dblite-own-on #duel #field>.card,html.dblite-own-on:not(.dblite-solo-dealing) #duel #view{display:none!important}
  .dblite-own:not([data-mode=phone]) .od-card.sel{outline:none}
  .dblite-own:not([data-mode=phone]) .od-card.ack{translate:none;opacity:1}
  .dblite-own[data-table]:not([data-mode=phone]) .od-hand .od-card.sel:not(:hover){translate:none;z-index:var(--od-z)!important}
  .dblite-own:not([data-mode=phone]) .od-hand .od-card{left:0;top:0;transform-origin:50% 50%;transition:transform .3s cubic-bezier(.22,1.1,.36,1),translate .14s ease-out,opacity .12s}
  .dblite-own .arriving,.od-coming,.dblite-own-fx{will-change:transform,translate}
  .dblite-own:not([data-mode=phone]) .od-hand .od-card.dragging{opacity:0;transition:none}
  /* A hand shuffle: no slide of its own while it is shuffled (a redraw's CSS transition wins over the shuffle's animation); your own cards
     keep their hover lift and fade, in the places of the sheet's three durations (handArrivals' list). */
  .dblite-own .od-hand>.od-card[data-shuf]{transition-property:--od-flying,translate,opacity!important}
  .dblite-own .od-opphand>.od-card[data-shuf]{transition-property:none!important}
  .od-quick{position:fixed;z-index:2147483606;display:flex;gap:3px;padding:3px;border-radius:999px;background:#0a1024f2;box-shadow:0 2px 8px #000a,0 0 0 1px #3d4a78}
  .od-qb{border:0;border-radius:999px;background:#1b2444;color:#dfe5f5;font:600 11px/1 Bahnschrift,"Segoe UI",system-ui,sans-serif;padding:6px 9px;cursor:pointer}
  .od-qb:hover{background:#ffbe3d;color:#0f1426}
  .od-time{border:1px solid #3d4a78!important;border-radius:999px;padding:2px 8px!important;font-size:11px}
  .od-e time{font-variant-numeric:tabular-nums}
  .od-e.sig .sigpic{width:20px;height:20px;display:flex;align-items:center;justify-content:center}.od-e.sig .sigpic .od-em{width:20px;height:20px;font-size:16px}
  .od-e.sig{align-items:center}
  .od-card.sent{opacity:0!important;visibility:hidden!important;transition:none!important;background:none!important;box-shadow:none!important}
  .face>canvas{display:block;width:100%;height:100%}.face{transition:opacity .12s}.face.loading{opacity:0;transition:none}.od-card.od-wait{background:linear-gradient(#0000 18%,#0b0e18cc 18% 68%,#0000 68%),var(--frame)!important}
  /* Lifted from its lower edge, so it never leaves the pointer that lifted it. */
  .dblite-own:not([data-mode=phone]) .od-fan .od-card:hover{translate:none!important;scale:1.06;transform-origin:50% 100%}
  .dblite-own:not([data-mode=phone]) .od-hand .od-card{overflow:visible}
  .dblite-own:not([data-mode=phone]) .od-hand .od-card:hover{translate:0 -10px!important;scale:1;rotate:none!important}
  .dblite-own:not([data-mode=phone]) .od-hand .od-card{rotate:none!important}
  /* The hovered hand card is on top of the fan (the others at their place in it, --od-z), and it is hovered by its own strip of the fan
     as it lay before it rose and a few pixels either side, but not past the fan's two ends (::after: --od-hl from its left edge, --od-hw
     wide, set by placeHand), down to its foot before it rose; and over its whole width in the band it rose into, above the other cards
     (::before: the way to its menu, as before). The card itself lets the pointer through. So the pointer goes to the next card once it is
     clearly on that card's strip, never back and forth at the edge between two cards, and the rise never takes the card from under the
     pointer (trial 2, 2026-11-28: cards under the others, hover flipping between two cards). Its rise is --od-lift. */
  .dblite-own:not([data-mode=phone]) .od-hand .od-card:hover{z-index:60!important;pointer-events:none;--od-lift:10px}
  .dblite-own:not([data-mode=phone]) .od-hand .od-card:hover::after{content:"";position:absolute;pointer-events:auto;top:0;bottom:calc(-1 * var(--od-lift) - 4px);left:calc(-1 * var(--od-hl,0px));width:var(--od-hw,100%)}
  .dblite-own:not([data-mode=phone]) .od-hand .od-card:hover::before{content:"";position:absolute;pointer-events:auto;left:0;right:0;top:0;height:calc(var(--od-lift) + var(--od-hb,0px))}
  .dblite-own-ghost.sent{scale:1;box-shadow:0 4px 10px #0009;z-index:2147483604}
  /* Already sent (pendTick): a play of this card waits for DuelingBook's answer. A thin pulsing ring and three dots in a corner chip. */
  .od-pend{position:absolute;inset:0;border-radius:inherit;pointer-events:none;z-index:6;box-shadow:inset 0 0 0 1.5px var(--pend,#ffbe3d),0 0 7px color-mix(in srgb,var(--pend,#ffbe3d) 55%,transparent);animation:od-pend 1.4s ease-in-out infinite alternate}
  .od-pend>b{position:absolute;top:3px;right:3px;display:flex;gap:2px;padding:2px 3px;border-radius:5px;background:#0b1020d9;box-shadow:0 0 0 1px var(--pend,#ffbe3d)}
  .od-pend>b>i{width:3px;height:3px;border-radius:50%;background:var(--pend,#ffbe3d);animation:od-pend-dot 1s ease-in-out infinite}
  .od-pend>b>i:nth-child(2){animation-delay:.16s}.od-pend>b>i:nth-child(3){animation-delay:.32s}
  @keyframes od-pend{from{opacity:.45}to{opacity:1}}
  @keyframes od-pend-dot{0%,60%,100%{opacity:.3}30%{opacity:1}}
  .od-pendpill{position:fixed;z-index:2147483619;pointer-events:none;padding:3px 10px;border-radius:999px;background:#141a30eb;color:#dfe5f2;border:1px solid var(--pend,#ffbe3d);
    font:12px/1.3 Bahnschrift,"Segoe UI",system-ui,sans-serif;white-space:nowrap;box-shadow:0 3px 10px #0008}
  .od-pendpill[hidden]{display:none}
  @media (prefers-reduced-motion:reduce){.od-pend,.od-pend>b>i{animation:none}}
  .od-fxaim{position:fixed;z-index:2147483604;pointer-events:none;filter:drop-shadow(0 0 5px var(--fx))}.od-fxaim .aim{position:absolute;inset:0}
  .od-fxaim i{position:absolute;width:30%;height:22%;border:3px solid var(--fx);box-sizing:border-box}
  .od-fxaim .tl{left:0;top:0;border-right:0;border-bottom:0}.od-fxaim .tr{right:0;top:0;border-left:0;border-bottom:0}.od-fxaim .bl{left:0;bottom:0;border-right:0;border-top:0}.od-fxaim .br{right:0;bottom:0;border-left:0;border-top:0}
  .dblite-own :is(.od-left,.od-log)>.od-handtools,.dblite-own.od-controls-header>.od-handtools{
    position:static;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(88px,100%),1fr));gap:4px;
    align-content:start;flex:none;width:auto;height:auto;margin-top:auto;padding-top:6px;border-top:1px solid #252e50}
  .dblite-own :is(.od-left,.od-log)>.od-handtools .od-btn,.dblite-own.od-controls-header>.od-handtools .od-btn{
    min-width:0;width:100%;height:28px;padding:0 3px;font-size:12px;line-height:1;white-space:nowrap}
  .od-handtools .od-power-status{display:none}
  html.dblite-low-power .od-handtools .od-power-status{display:block;grid-column:1/-1;color:#a8b2cb;font-size:11px;text-align:center}
  .dblite-own.od-controls-header[data-mode=wide]{grid-template-rows:var(--top) minmax(0,1fr);grid-template-areas:"left . top . log" "left . stage . log"}
  .dblite-own.od-controls-header>.od-handtools{grid-area:top;justify-self:start;display:flex;flex-direction:row;align-items:center;margin:0;padding:0;border:0}
  .dblite-own.od-controls-header>.od-handtools .od-btn{width:88px}
  .od-fstat.edit{pointer-events:auto;cursor:pointer}.od-fstat.edit:hover{background:#ffbe3d;color:#121a30;text-shadow:none}
  .od-fstat.edit:hover b{color:inherit}
  .dblite-own .od-stat input,.od-stat input{width:76px!important}.od-stat .lab{width:34px}.od-stat .od-row{flex-wrap:nowrap}
  .dblite-own:not([data-mode=phone]) .od-opphand{overflow:visible;clip-path:inset(0 -100vw -100vh -100vw)}
  .dblite-own:not([data-mode=phone]) .od-opphand .od-card{transition:translate .32s cubic-bezier(.2,.9,.25,1)}
  .od-cell.thick>.od-card{translate:0 calc(0px - var(--thick));z-index:1}
  .od-cell.thick>:is(.od-dock,.od-eye){z-index:2;margin-top:calc(0px - var(--thick))}
  .od-cell.thick::before{content:"";position:absolute;z-index:0;width:calc(var(--cw) - 1px);height:calc(var(--thick) + 6px);left:calc(50% - var(--cw) / 2);top:calc(50% + var(--ch) / 2 - var(--thick) - 6px);border-radius:0 0 3px 3px;
    background:repeating-linear-gradient(#efe6cf 0 1px,#a8997a 1px 2px);box-shadow:0 7px 9px #000b,inset 5px 0 5px -4px #0007,inset -5px 0 5px -4px #0007}
  .od-tokens{position:fixed;left:50%;top:50%;translate:-50% -50%;z-index:2147483607;width:min(640px,92vw);max-height:72vh;display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:14px;background:#0a1024f7;box-shadow:0 18px 40px #000c,0 0 0 1px #3d4a78}
  .od-tokens .head{display:flex;gap:8px;align-items:center}.od-tokens .head b{color:#ffcf6b;font-size:15px}
  .dblite-own .od-tokens input{flex:1;height:30px;box-sizing:border-box;margin:0;padding:0 10px;border-radius:8px;border:1px solid #3d4a78!important;background:#0a0e1c!important;color:#dfe5f2!important;font:inherit}
  .od-tokens .grid{overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(86px,1fr));gap:8px;min-height:120px}
  .od-tokens .tk{display:flex;flex-direction:column;gap:4px;align-items:center;border:1px solid transparent;border-radius:8px;background:#151c38;color:#cdd5e6;font:11px/1.2 Bahnschrift,"Segoe UI",system-ui,sans-serif;padding:6px 4px;cursor:pointer}
  .od-tokens .tk:hover{border-color:#ffbe3d;color:#fff}.od-tokens .tk.on{border-color:#6fe39a}
  .dblite-own .od-tokens .tk img{width:72px;height:72px;object-fit:cover;border-radius:6px}
  .od-fxback{position:fixed;z-index:2147483603;pointer-events:none;border-radius:4px;border:1px solid #080c18;background:#1a2240 center/cover no-repeat;box-shadow:0 2px 6px #0009}
  .od-lpcount{position:fixed;z-index:2147483603;pointer-events:none;margin:0;padding:0;white-space:nowrap;overflow:visible}
  .dblite-own[data-lpc~="me"] [data-db-id="lifepoints1"] .life_txt,.dblite-own[data-lpc~="opp"] [data-db-id="lifepoints2"] .life_txt{visibility:hidden!important}
  .od-rpchat{display:none}
  ${(() => {
    // A replay in the DuelingBook look (replayDbParts): its numbers, lights and chat from the replay's position over the copies of
    // DuelingBook's paused replay page, as its own client v932 draws them; its own player's buttons and hand radios hidden.
    const R = '.dblite-own.od-rp[data-look=db]', on = 'radial-gradient(circle,#ff0066 20%,#ff0020 51%,#770000 63%,#000000 75%)', blue = 'radial-gradient(circle,#336efd 42%,#0000ff 63%,#000000 75%)';
    const own = ['play_btn', 'pause_replay_btn', 'fast_btn', 'next_btn', 'backward_btn', 'next_game_btn', 'show_rb', 'show1_rb', 'show2_rb'].map(id => `[data-db-id=${id}]`).join(',');
    const lit = ['dp', 'sp', 'm1', 'bp', 'm2', 'ep'].map(id => `${R}[data-rp-turn=me][data-rp-phase=${id}]>.od-dbc .phase[data-db-id=${id}] .phase_inner{background:${on}!important}${R}[data-rp-turn=opp][data-rp-phase=${id}]>.od-dbc .phase[data-db-id=${id}] .phase_inner{background:${blue}!important}${R}[data-rp-phase=${id}]>.od-dbc .phase[data-db-id=${id}] .phase_txt{color:#fff!important}`).join('');
    // DuelingBook's pile counts (cid / cie / cig / cib 1-2) stay at its paused moment: the view's own counts stand there instead.
    const counts = ['cid', 'cie', 'cig', 'cib'].flatMap(c => [1, 2].map(n => `[data-db-id=${c}${n}_txt]`)).join(',');
    // Its Duel Log window too (the paused page's lines): the Log button opens the full log of the play shown (replayLogButton).
    return `${R}>.od-dbc :is(${own}),${R}>.od-dbc :is(${own})+*,${R}>.od-dbc :is([data-db-id=show_lbl],[data-db-id=show1_lbl],[data-db-id=show2_lbl],[data-db-id=duel_log],${counts}){display:none!important}`
      + [1, 2].map(n => `${R}>.od-dbc [data-db-id=lifepoints${n}] .life_txt{visibility:hidden!important}${R}>.od-dbc [data-db-id=lifepoints${n}] .life_txt::after{content:var(--rp-lp${n},"");visibility:visible;position:absolute;inset:0;text-align:inherit}${R}>.od-dbc [data-db-id=lifepoints${n}] .black_bar{width:var(--rp-lpb${n},0px)!important}`).join('')
      + `${R}[data-lpc~="me"]>.od-dbc [data-db-id=lifepoints1] .life_txt::after,${R}[data-lpc~="opp"]>.od-dbc [data-db-id=lifepoints2] .life_txt::after{visibility:hidden!important}`
      // The replay page keeps #duel_content / #field_content hidden (v932, seen offline): in a live duel they show the phase row and
      // TURN light, the only parts of them copied (its cards, effects and lists are not).
      + `${R}>.od-dbc :is([data-db-id=duel_content],[data-db-id=field_content]){display:block!important}`
      + `${R}>.od-dbc .phase[data-db-id] .phase_inner{background:none!important}${R}>.od-dbc .phase[data-db-id] .phase_txt{color:#555555!important}${lit}`
      + `${R}[data-rp-turn=me]>.od-dbc [data-db-id=turn] .red{display:block!important}${R}:not([data-rp-turn=me])>.od-dbc [data-db-id=turn] .red{display:none!important}`
      + `${R}>.od-dbc .cout_txt>*{visibility:hidden!important}`
      + `${R}>.od-rpchat{display:block;position:fixed;z-index:3;overflow:hidden auto;overscroll-behavior:contain;scrollbar-width:thin;box-sizing:border-box;padding:2px 4px;margin:0;color:#000;font-family:Arial,sans-serif;line-height:1.15;text-align:left;white-space:normal;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text;background:none}${R}>.od-rpchat b{font-weight:bold}`;
  })()}
  .od-fxlp{position:fixed;z-index:2147483604;pointer-events:none;display:flex;align-items:center;justify-content:center;font:800 30px/1 Bahnschrift,"Segoe UI",system-ui,sans-serif;color:var(--fx);text-shadow:0 2px 0 #080c18,0 0 8px #080c18}
  .od-fxturn{position:fixed;z-index:2147483602;pointer-events:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;background:linear-gradient(90deg,#0000,#0a1024f0 22% 78%,#0000);border-block:1px solid var(--fx);border-image:linear-gradient(90deg,#0000,var(--fx),#0000) 1;font-family:Bahnschrift,"Segoe UI",system-ui,sans-serif}
  .od-fxturn b{font-size:30px;color:var(--fx);letter-spacing:.04em}.od-fxturn span{font-size:13px;color:#cdd5e6}
  .od-fxring{position:fixed;z-index:2147483603;pointer-events:none;border-radius:50%;border:3px solid var(--fx);box-sizing:border-box}
  .od-fxring.thin{border-width:1.5px}
  .od-fxlight{position:fixed;z-index:2147483602;pointer-events:none;border-radius:50%;background:radial-gradient(closest-side,var(--fx),#0000);mix-blend-mode:screen}
  .od-slash{position:fixed;z-index:2147483604;pointer-events:none;overflow:visible}
  .od-fxdmg{position:fixed;z-index:2147483605;pointer-events:none;display:flex;align-items:center;justify-content:center;color:var(--fx);font:800 20px/1 Bahnschrift,"Segoe UI",system-ui,sans-serif;font-variant-numeric:tabular-nums;text-shadow:0 2px 0 #080c18,0 0 6px #080c18}
  .od-inkline{position:fixed;z-index:2147483603;pointer-events:none;background:var(--fx);transform-origin:0 50%}
  .od-fxsweep{position:fixed;z-index:2147483603;pointer-events:none;overflow:hidden;border-radius:4px;box-shadow:0 0 0 2px var(--fx),0 0 12px var(--fx)}
  .od-fxsweep i{position:absolute;inset:-20%;background:linear-gradient(110deg,#0000 38%,#fff9 50%,#0000 62%);mix-blend-mode:screen}
  /* On a card of the 3D table: in the card itself, over its face. */
  .od-card>.od-fxon{position:absolute;z-index:6}
  .od-fxin{position:absolute;inset:0;transition:opacity 90ms}.od-fxin.dim{opacity:.18}
  .od-fxshow{box-shadow:0 18px 44px #000d,0 0 0 3px var(--fx),0 0 30px color-mix(in srgb,var(--fx) 55%,#0000)!important}
  .od-fxshow .what{position:absolute;right:0;bottom:0;padding:5px 10px;border-radius:8px 0 0 0;background:#080c18ee;color:var(--fx);font:700 13px/1 Bahnschrift,"Segoe UI",system-ui,sans-serif}
  .od-hand-search{position:fixed;z-index:2147483604;text-align:center;pointer-events:none}
  .od-hand-search span{display:inline-block;max-width:100%;box-sizing:border-box;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-radius:4px;padding:3px 8px;background:#10131df2;color:#fff;font:600 12px/16px system-ui,sans-serif}
  .od-fxcard{position:fixed;z-index:2147483604;pointer-events:none;border-radius:6px;overflow:hidden;box-shadow:0 12px 26px #000b,0 0 0 1px var(--fx)}
  .od-fxcard .face{position:absolute;inset:0;overflow:hidden}.od-fxcard .face>.cardfront{position:absolute!important;left:0!important;top:0!important;width:813px!important;height:1185px!important;margin:0!important;transform:scale(var(--s))!important;transform-origin:top left!important;display:block!important;visibility:visible!important;opacity:1!important}
  .od-fxcard .face>.cardfront :is(div,span,img){position:absolute;box-sizing:content-box}
  .dblite-own.peek :is(.od-arc,.od-fan,.od-viewer){opacity:.1}
  .dblite-own.peek :is(.od-arc,.od-fan,.od-viewer,.od-arc *,.od-fan *,.od-viewer *){pointer-events:none!important}
  .od-arc-head{cursor:move;touch-action:none}
  :is(.od-arc,.od-viewer).empty{visibility:hidden}
  .od-tools [data-act=coin]{position:relative}
  .od-coinface{position:relative;display:block;width:calc(var(--cw) * .44);max-width:100%;aspect-ratio:1;border-radius:50%;background:center/cover no-repeat}
  .od-coinface>b{position:absolute;right:-2px;bottom:-2px;min-width:12px;height:12px;padding:0 2px;border-radius:6px;background:#0f1426db;color:#ffcf6b;font:700 9px/12px Bahnschrift,"Segoe UI",system-ui,sans-serif;text-align:center}
  .od-coinlbl{position:absolute;left:50%;top:100%;translate:-50% 4px;z-index:6;white-space:nowrap;pointer-events:none;padding:2px 6px;border-radius:4px;background:#0f1426db;color:#e8ecf6;font:600 11px/1.2 Bahnschrift,"Segoe UI",system-ui,sans-serif;opacity:0;transition:opacity var(--t-1)}
  .od-coinlbl.fresh,[data-act=coin]:hover>.od-coinlbl{opacity:1}
  .od-card.od-turn{background-color:transparent!important;background-image:none!important;border-color:transparent!important;box-shadow:none!important}
  .dblite-own-ghost>.od-turndim{position:absolute;inset:0;z-index:5;border-radius:inherit;background:#000;opacity:0;pointer-events:none}
  .od-card>.od-turnback{position:absolute;inset:0;z-index:5;border-radius:inherit;background:center/cover no-repeat;pointer-events:none}
  .dblite-own-ghost>.od-turnback{position:absolute;inset:0;z-index:5;border-radius:inherit;background:center/cover no-repeat;pointer-events:none}
  .od-card>.od-gp{position:absolute;right:3%;top:3%;z-index:4;display:grid;place-items:center;container-type:inline-size;width:24%;aspect-ratio:1.7;border-radius:30%;background:#0a1024e8;color:#ffcf6b;box-shadow:inset 0 0 0 1px #ffcf6b99;pointer-events:none}
  .od-card>.od-gp>b{position:static;font:700 49cqw/1 Bahnschrift,"Segoe UI",system-ui,sans-serif}
  :is(.od-card,.od-pane,.od-minihost) .cardfront .points{display:none!important}
  .od-plate .od-gpts{color:#ffcf6b;font-size:12px;white-space:nowrap}
  .od-arc-head .od-btn,.od-arc-head .od-x{cursor:pointer}
  .od-bigcard{position:relative;flex:none;border-radius:6px;overflow:hidden;align-self:center}
  .od-bigcard>.face,.dblite-own-ghost>.face{position:absolute;inset:0;overflow:hidden;border-radius:inherit;pointer-events:none;container-type:size}
  :is(.od-bigcard,.dblite-own-ghost)>.face>.cardfront{position:absolute!important;left:0!important;top:0!important;width:813px!important;height:1185px!important;margin:0!important;
    transform:scale(var(--s))!important;transform:scale(tan(atan2(100cqw,813px)),tan(atan2(100cqh,1185px)))!important;transform-origin:top left!important;display:block!important;visibility:visible!important;opacity:1!important}
  :is(.od-bigcard,.dblite-own-ghost)>.face>.cardfront :is(div,span,img){position:absolute;box-sizing:content-box}
  .od-insert{position:absolute;top:-6px;bottom:-6px;width:4px;margin-left:-2px;border-radius:2px;background:#ffd25a;box-shadow:0 0 10px #ffbe3d;z-index:90;pointer-events:none}
  .dblite-own .od-board .od-cell{isolation:isolate}
  .od-cell.stack>.od-card:not(.under){margin-right:calc(var(--ms) * var(--mn))}
  .od-card.under{position:absolute!important;left:calc(50% - (var(--cw) + var(--ms) * var(--mn)) / 2 + var(--i) * var(--ms));top:calc(50% - var(--ch) / 2);z-index:calc(0 - var(--i));filter:brightness(.86)}
  .od-card.under:hover{filter:brightness(1.12)}
  .od-mats{position:absolute;left:3px;bottom:3px;z-index:3;min-width:20px;height:20px;padding:0 5px;border-radius:10px;border:1px solid #ffbe3d;background:#0b1020e6;color:#ffd98a;font:700 12px/1 Bahnschrift,"Segoe UI",system-ui,sans-serif;cursor:pointer}
  .od-mats:hover{background:#ffbe3d;color:#0f1426}
  .od-btn.dim{opacity:.45}
  .od-amount input{width:84px!important}.od-amount .od-hint{margin:0}.od-amount .od-btn{min-width:34px}
  .od-panes.two{flex-direction:column;gap:10px}.od-panes.two .od-pane{display:block}.od-panes.two .od-pane+.od-pane{border-left:0;padding-left:0;border-top:1px solid #3d4a78;padding-top:10px}
  .od-panes.two .od-bigcard{float:left;margin:2px 12px 6px 0}.od-panes.two .od-stats{margin:4px 0 6px}.od-panes.two .od-text{clear:left}
  .od-thumb{width:38px;height:38px;flex:none;object-fit:cover;border-radius:4px;background:#0a0e1c}
  .od-throw{position:absolute;left:50%;top:50%;z-index:6;translate:-50% -50%;pointer-events:none;display:flex;flex-direction:column;align-items:center;gap:18px;perspective:700px;animation:od-out .35s 3s ease-in both}
  .od-throw .hop{animation:od-hop 1.5s cubic-bezier(.2,.7,.3,1) both;filter:drop-shadow(0 18px 14px #000a)}
  .od-throw .say{font-size:22px;font-weight:700;color:#fff;background:#0b1020e6;border:2px solid #ffbe3d;border-radius:999px;padding:6px 18px;white-space:nowrap;opacity:0;animation:od-say .25s 1.4s ease-out both}
  @keyframes od-hop{0%{transform:translateY(var(--from)) scale(.5)}55%{transform:translateY(-60px) scale(1.15)}78%{transform:translateY(0) scale(1)}88%{transform:translateY(-16px)}100%{transform:none}}
  @keyframes od-say{from{opacity:0;scale:.8}to{opacity:1;scale:1}}
  @keyframes od-out{to{opacity:0}}
  .od-throw .cube{position:relative;width:84px;height:84px;transform-style:preserve-3d}
  .od-throw .side{position:absolute;inset:0;box-sizing:border-box;padding:11px;border-radius:14px;background:linear-gradient(140deg,#fff,#d9dde8);box-shadow:inset 0 0 0 1px #aab,inset 0 0 14px #0002;display:grid;grid-template:repeat(3,1fr)/repeat(3,1fr);gap:4px}
  .od-throw .pip{border-radius:50%;background:#1a2038;box-shadow:inset 0 2px 2px #0008}
  .od-throw .s1{transform:translateZ(42px)}.od-throw .s6{transform:rotateY(180deg) translateZ(42px)}.od-throw .s2{transform:rotateY(90deg) translateZ(42px)}.od-throw .s5{transform:rotateY(-90deg) translateZ(42px)}
  .od-throw .s3{transform:rotateX(90deg) translateZ(42px)}.od-throw .s4{transform:rotateX(-90deg) translateZ(42px)}
  .od-throw .s1 .pip{background:#d8322c}
  .od-throw .disc{position:relative;width:120px;height:120px;transform-style:preserve-3d}
  .od-throw .f{position:absolute;inset:0;border-radius:50%;background:center/contain no-repeat;backface-visibility:hidden;display:flex;align-items:center;justify-content:center;font-size:56px;color:#ffd25a}
  .od-throw .f.tails{transform:rotateX(180deg)}
  /* Base colours: deep blue table, gold for you, red for the opponent, violet Extra Monster Zones. */
  .dblite-own[data-table=plain] .od-stage{background:radial-gradient(ellipse 70% 60% at 50% 52%,#1d2a55,#0d1228 82%)!important}
  .dblite-own[data-table=plain] .od-board .od-cell[data-spot^="me-"]:not(.lit){background:#ffbe3d14;box-shadow:inset 0 0 0 1.5px #c9952f}
  .dblite-own[data-table=plain] .od-board .od-cell[data-spot^="opp-"]:not(.lit){background:#ff5a4a14;box-shadow:inset 0 0 0 1.5px #b9453b}
  .dblite-own[data-table=plain] .od-board .od-cell:is([data-spot$="-ll"],[data-spot$="-lr"]):not(.lit){background:#9a6bff1f;box-shadow:inset 0 0 0 1.5px #8a62e6}
  .dblite-own[data-table=plain] .od-cell.lit{outline:1.5px solid #6fe39a99}
  .dblite-own[data-table=plain] .od-cell.lit.atk{outline-color:#ff6a5599}
  .dblite-own[data-table=plain] .od-cell.hot{background:#6fe39a38!important;outline:2px solid #6fe39a!important}
  .dblite-own .od-actions [data-act=shuffle],.dblite-own .od-handtools .od-btn{background:#1b2444;border-color:#3d4a78;color:#dfe5f5}
  .od-arc{position:absolute;left:50%;top:0;translate:calc(-50% + var(--ax,0px)) var(--ay,0px);z-index:5;border-radius:0 0 14px 14px;border-radius:14px!important;background:color-mix(in srgb,#0a1024 calc(var(--od-alpha,.75) * 100%),transparent);box-shadow:0 12px 28px #000b,inset 0 -2px 0 #ffbe3d}
  .od-arc-head{position:absolute;left:12px;right:8px;top:0;height:32px;display:flex;align-items:center;gap:10px}.od-arc-head .t{flex:1;font-size:14px;font-weight:600;color:#ffcf6b}
  .dblite-own .od-arc-head .od-btn{min-height:0;height:24px}
  .od-arc .od-card{position:absolute;box-shadow:-3px 2px 6px #0009;transition:translate .1s,scale .1s}
  .od-arc .od-card:hover{translate:0 -16px;z-index:999!important}
  .od-arc .od-card{transition:translate .1s,scale .1s,opacity .14s}.od-arc.gather .od-card{opacity:0}
  .dblite-own[data-space] .od-arc{box-shadow:0 12px 28px #000b,0 0 0 1px #2e3960}.dblite-own[data-space] .od-arc::after{content:"";position:absolute;left:var(--notch,-99px);bottom:-5px;width:10px;height:10px;translate:-50% 0;rotate:45deg;background:#0a1024;border:solid #2e3960;border-width:0 1px 1px 0;clip-path:polygon(100% 0,100% 100%,0 100%)}
  .od-viewer-grid .od-card{content-visibility:auto}
  .od-arc.wait .od-card{cursor:pointer}
  .od-arc.aside,.od-viewer.aside,.dblite-own.drag-viewer .od-arc{opacity:.12;pointer-events:none}
  .od-cell.looked,.od-hand.looked{--look:#ff7b69;outline:4px solid var(--look);outline-offset:2px;border-radius:4px;box-shadow:0 0 18px 5px color-mix(in srgb,var(--look) 55%,transparent)}
  :is(.od-cell,.od-hand).looked[data-looked-by=me]{--look:#6cb8ff}
  .od-cell.opened{outline:3px solid #ffd27a;outline-offset:2px;border-radius:4px}.od-cell.opened>.od-card{filter:brightness(1.12)}
  .od-eye{position:absolute;left:50%;top:50%;translate:-50% -50%;z-index:4;width:44px;height:44px;border-radius:50%;background:#0b1020e6;box-shadow:0 0 0 3px var(--look,#ff7b69);display:flex;align-items:center;justify-content:center;font-size:22px;pointer-events:none}
  html.dblite-own-on .dblite-effect-pick{z-index:2147483606!important}
  .od-peekcard{position:fixed;z-index:2147483606;width:226px;box-sizing:border-box;max-height:92vh;overflow:hidden;padding:8px;display:flex;flex-direction:column;gap:5px;border-radius:8px;background:#141a30;box-shadow:0 14px 34px #000c,0 0 0 1px #3d4a78;pointer-events:none;color:#dfe5f2;font:12px/1.4 Bahnschrift,"Segoe UI",system-ui,sans-serif}.od-peekcard b{color:#f2f5fb;font-size:14px}.od-peekcard .st{color:#94a0bf}.od-peekcard .tx{white-space:pre-wrap;color:#cdd5e6}
  .dblite-own[data-mode=wide] :is(.od-insp,.od-log){zoom:var(--ui,1)}
  .od-bar{zoom:1}
  .dblite-own .od-alpha{width:clamp(38px,4vw,68px);min-width:0;accent-color:#ffbe3d}
  .od-arc-grip{position:absolute;right:2px;bottom:2px;width:20px;height:20px;z-index:500;cursor:nwse-resize;pointer-events:auto;background:linear-gradient(135deg,#0000 55%,#8693b4 55% 62%,#0000 62% 74%,#8693b4 74% 81%,#0000 81%)}
  .od-partpop{position:fixed;z-index:2147483606;pointer-events:none;display:flex;align-items:center;justify-content:center;border-radius:50%;background:#080c18e6;box-shadow:0 0 0 2px var(--fx);color:var(--fx);font:700 26px/1 Bahnschrift,"Segoe UI",system-ui,sans-serif}
  /* DuelingBook's animations (DBM): its moves (0.3 s) as smooth ease-out curves, never longer; the hover lift stays Spellspeed's. */
  .dblite-own[data-motion=db] .od-board .od-card{transition:translate .12s,rotate .3s var(--e-out),opacity .12s}
  .dblite-own[data-motion=db]:not([data-mode=phone]) .od-hand .od-card{transition:transform .3s var(--e-out),translate .14s ease-out,opacity .12s}
  .dblite-own[data-motion=db]:not([data-mode=phone]) .od-opphand .od-card{transition:translate .3s var(--e-out)}
  .dblite-own[data-motion=db] .od-coming{transition:translate .3s var(--e-out)}
  .od-fxdb{position:fixed;z-index:2147483604;pointer-events:none;margin:0;background:center/contain no-repeat}.od-fxdb>svg{position:absolute;left:0;top:0;width:100%;height:100%}.od-fxdb>.pic{position:absolute;inset:0;background:center/100% 100% no-repeat}
  .od-coming{transition:translate var(--t-3) var(--e-settle);position:fixed;z-index:30;border-radius:4px;background:#1a2240 center/cover no-repeat;box-shadow:0 4px 12px #0007;pointer-events:none}
  .od-used b.parts{display:flex;gap:3px;align-items:center}.od-used b.parts i{font-style:normal;opacity:.38}.od-used b.parts i.on{opacity:1;padding:0 2px;border-radius:3px;background:var(--fx);color:#080c18}
  .od-fxtext .dblite-fx-part.used{color:#8f98b0}.od-fxtext .dblite-fx-part.used::before{padding:0 3px;margin-left:-3px;border-radius:3px;background:var(--fx,#ffcf6b);color:#080c18!important}
  .od-used{position:absolute;left:3px;top:3px;z-index:3;display:flex;gap:2px;pointer-events:none}.od-used b{min-width:18px;padding:1px 3px;box-sizing:border-box;border-radius:9px;background:#080c18;box-shadow:0 0 0 1.5px var(--fx);color:var(--fx);font:700 14px/1.1 "Segoe UI",system-ui,sans-serif;text-align:center}
  .dblite-own .dblite-opt-badge{display:none!important}
  .dblite-own:not([data-mode=phone]) .od-card.theirs>.od-used{rotate:180deg;top:auto;left:auto;right:3px;bottom:3px}
  .od-chain{position:absolute;right:3px;top:3px;z-index:3;min-width:16px;height:16px;box-sizing:border-box;padding:0 3px;border-radius:2px;background:#080c18db;color:#f2f5fb;font:700 11px/16px "Segoe UI",system-ui,sans-serif;text-align:center;pointer-events:none}.od-card.dragging>.od-chain{display:none}
  .dblite-own:not([data-mode=phone]) .od-card.theirs>.od-chain{rotate:180deg;top:auto;right:auto;left:3px;bottom:3px}
  .od-recap{padding:2px 4px 2px 9px;color:#8693b4;font-size:12px;line-height:18px}.od-recap>summary{cursor:pointer;list-style:none}.od-recap>div{padding-left:10px;color:#c3cce0}
  .od-e .q.fx{color:#ffcf6b}.od-e .q.fx.guess{color:#9fc4ff}
  .od-ico{width:16px;height:16px;flex:none;fill:none;stroke:#8fa0d0;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round;margin-right:9px;vertical-align:-3px}
  .od-mi:hover .od-ico{stroke:#ffcf6b}.od-mi:disabled{opacity:.42;cursor:default}.od-mi:disabled:hover{background:none}
  .od-full .rows{overflow:auto;min-height:220px;height:56vh;user-select:text;-webkit-user-select:text}
  .od-full .od-log-ref{display:inline;padding:0;border:0;background:none;color:#a8d7ff;font:inherit;text-decoration:underline dotted;text-underline-offset:2px;cursor:pointer}
  .od-full .od-log-ref:focus-visible{outline:2px solid currentColor;outline-offset:2px}
  .od-full .od-log-preview{position:absolute;z-index:1;right:8px;top:48px;display:grid;gap:6px;box-sizing:border-box;width:min(240px,calc(100% - 16px));max-height:min(65vh,540px);overflow:auto;padding:12px;border:1px solid #49577b;border-radius:8px;background:#141a30;color:#e6ebf7;box-shadow:0 6px 24px #0009;pointer-events:none}
  .od-full .od-log-preview[hidden]{display:none}.od-full .od-log-preview.pinned{pointer-events:auto}
  .od-log-preview .od-bigcard{justify-self:center}.od-log-preview>.od-thumb{max-width:100%;max-height:150px;justify-self:center}
  .od-log-preview .od-x{position:absolute;right:4px;top:4px}.od-log-preview .tx{white-space:pre-wrap;font-size:13px}
  @media(min-width:1180px){.od-full .od-log-preview{right:calc(100% + 8px);top:0}}
  /* Opaque, as the Watcher's drawer: it opens over the field (a player's screenshot, 2026-11-27: hard to read over the cards). */
  .dblite-own .od-tokens.od-full{background:#0a1024}
  /* Three columns: time, name, and the text in all the room left. The text broke letter by letter under a long name (a player's
     screenshot, 2026-11-27: "I did right there" one letter a line beside "Christopher1121"): a word now breaks only when it is longer
     than its column. */
  /* A chat row has the class chat, and DuelingBook's own stylesheet has .chat{width:200px;height:549px} (as for the log's .od-e.chat):
     the row was 200 px wide, its text column 62 px (live pass, 2026-11-27). */
  .dblite-own .od-fl{width:auto;height:auto;max-width:none;min-width:0;box-sizing:border-box;display:grid;grid-template-columns:44px auto minmax(0,1fr);align-items:baseline;gap:10px;margin:0;padding:3px 4px;font-size:13px;line-height:1.35;border-bottom:1px solid #ffffff0a;--ink:#8693b4}.od-fl.me{--ink:#ffbe3d}.od-fl.opp{--ink:#ff7b69}
  .dblite-own .od-fl time{display:block;width:auto;text-align:right;color:#6d7899;font-size:12px}.dblite-own .od-fl b{display:block;min-width:0;max-width:min(130px,28vw);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink);font-weight:600}.dblite-own .od-fl span{display:block;min-width:0;width:auto;color:#e6ebf7;white-space:normal;word-break:normal;overflow-wrap:break-word}.od-fl.chat span{font-style:italic}
  .od-modal{position:fixed;inset:0;z-index:2147483609;display:flex;align-items:center;justify-content:center;background:#050813b8}
  .od-modal .od-dlg{width:min(440px,92vw);max-height:80vh;overflow:auto;display:flex;flex-direction:column;gap:14px;padding:22px;border-radius:12px;background:#141a30;box-shadow:0 22px 60px #000d,0 0 0 1px #3d4a78;color:#dfe5f2;font:15px/1.45 Bahnschrift,"Segoe UI",system-ui,sans-serif}
  .od-modal h2{margin:0;font-size:20px;color:#ffcf6b}.od-modal p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.od-modal .od-row{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end}
  .dblite-own .od-modal .od-btn{min-height:38px;min-width:84px;font-size:13px}
  .dblite-own .od-modal input{height:38px;width:100%!important;box-sizing:border-box;padding:0 10px;background:#0a0e1c!important;border:1px solid #3d4a78!important;border-radius:4px;color:#f2f5fb!important;font:inherit}
  /* The end of a watched duel (#over): a card at the side, never over the field (user, 2026-12-02). */
  .od-endcard{flex:none;margin:8px 0 2px;padding:10px 12px 12px;border-radius:8px;background:#1a2240;border:1px solid #ffbe3d;box-shadow:0 0 0 3px #ffbe3d26,0 10px 26px #0008;color:#f2f5fb;display:flex;flex-direction:column;gap:8px;animation:od-endcard .3s cubic-bezier(.2,.8,.2,1)}
  .od-endcard[data-at=rail]{grid-area:log;align-self:start;min-width:0;max-height:100%;overflow:auto}
  @keyframes od-endcard{from{opacity:0;transform:translateY(-10px) scale(.97)}}
  .od-endcard .od-endhead{display:flex;align-items:center;gap:8px}.od-endcard .od-endhead b{flex:1;min-width:0;font-size:16px;color:#ffcf6b}
  .od-endcard p{margin:0;font-size:13px;line-height:1.4;white-space:pre-line;overflow-wrap:anywhere}
  .dblite-own .od-endcard .od-endgo{min-height:44px;width:100%;border:0;border-radius:6px;background:#ffbe3d;color:#121a30;font:inherit;font-size:16px;font-weight:700;letter-spacing:.02em;cursor:pointer}
  .dblite-own .od-endcard .od-endgo:hover,.dblite-own .od-endcard .od-endgo:focus-visible{filter:brightness(1.1);outline:2px solid #f2f5fb;outline-offset:2px}
  .dblite-own .od-endcard .od-endx{flex:none;width:28px;height:28px;padding:0;border:1px solid transparent;border-radius:4px;background:none;color:#8693b4;font:20px/1 Arial,sans-serif;cursor:pointer}
  .dblite-own .od-endcard .od-endx:hover,.dblite-own .od-endcard .od-endx:focus-visible{color:#f2f5fb;border-color:#2e3960}
  .od-endcard:is([data-at=top],[data-at=db]){position:fixed;z-index:40;box-sizing:border-box;margin:0}
  .od-endcard[data-at=top]{top:56px;left:12px;right:12px;max-width:360px;margin:0 auto}
  .dblite-own[data-look=db] .od-endcard{background:#fff;border:1px solid #000;border-radius:4px;box-shadow:0 6px 18px #0007;color:#000;font-family:Arial,Helvetica,sans-serif}
  .dblite-own[data-look=db] .od-endcard .od-endhead b{color:#000}.dblite-own[data-look=db] .od-endcard .od-endx{color:#555}.dblite-own[data-look=db] .od-endcard .od-endx:hover{color:#000;border-color:#999}
  .dblite-own[data-look=db] .od-endcard .od-endgo{background:#1f6fd1;color:#fff;border-radius:4px}.dblite-own[data-look=db] .od-endcard .od-endgo:focus-visible{outline-color:#000}
  html.dblite-own-dbnight.dblite-own-dblook:not(.dblite-dbuddy-theme) .dblite-own[data-look=db][data-db-night] .od-endcard{background:var(--dbn-panel);border-color:var(--dbn-border);color:var(--dbn-text)}
  html.dblite-own-dbnight.dblite-own-dblook:not(.dblite-dbuddy-theme) .dblite-own[data-look=db][data-db-night] .od-endcard :is(.od-endhead b,.od-endx){color:var(--dbn-text)}
  html.dblite-own-dbnight.dblite-own-dblook:not(.dblite-dbuddy-theme) .dblite-own[data-look=db][data-db-night] .od-endcard .od-endgo{background:var(--dbn-link);color:#0b0f17}
  html.dblite-dbuddy-theme .dblite-own[data-look=db] .od-endcard{background:var(--dbt-raised,#2b1b2e);border-color:var(--dbt-border,#47304b);color:var(--dbt-text,#fff)}
  html.dblite-dbuddy-theme .dblite-own[data-look=db] .od-endcard :is(.od-endhead b,.od-endx){color:var(--dbt-text,#fff)}
  html.dblite-dbuddy-theme .dblite-own[data-look=db] .od-endcard .od-endgo{background:var(--dbt-accent,#9fd3ff);color:#000}
  .dblite-own.od-endcard-on>.od-dbc [data-db-id=over]{display:none!important}
  @media (prefers-reduced-motion:reduce){.od-endcard{animation:none}}
  .dblite-own .od-btn.od-go{background:#2c5f47;border-color:#4fa97a;color:#eafff2}.dblite-own .od-btn.od-go:hover{background:#3a7a5b}.dblite-own .od-btn.od-go:disabled{background:#1b2444;border-color:#2e3960;color:#6d7899}
  .od-screen{position:absolute;inset:0;display:flex;flex-direction:column;min-height:0;color:#dfe5f2}
  .od-screen h2{margin:0;font-size:24px;font-weight:700;color:#f2f5fb}
  .od-screen:is(.rps,.first){align-items:center;justify-content:center;gap:26px}
  .od-picks{display:flex;align-items:center;gap:22px}.od-picks .nm{width:120px;text-align:right;color:#a5b0cc;overflow:hidden;text-overflow:ellipsis}.od-picks.opp .nm{color:#ff7b69}.od-picks.me .nm{color:#ffbe3d}.od-picks:not(.first .od-picks)::after{content:"";width:120px}
  .dblite-own .od-pick{width:min(168px,15vw);display:flex;flex-direction:column;align-items:center;gap:8px;padding:10px;border:2px solid #3d4a78;border-radius:12px;background:#151c36;color:#f2f5fb;font:600 15px/1 Bahnschrift,"Segoe UI",system-ui,sans-serif;cursor:pointer;transition:translate .16s,border-color .16s,opacity .2s}
  .od-pick img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:7px}.od-pick:disabled{cursor:default}
  .dblite-own .od-pick:not(:disabled):hover{translate:0 -8px;border-color:#ffbe3d}.dblite-own .od-pick.on{box-shadow:0 0 0 4px #ffbe3d,0 12px 26px #0009;translate:0 -6px}.dblite-own .od-pick.off{filter:grayscale(1) brightness(.45)}
  .od-picks.opp .od-pick{scale:.82}.dblite-own .od-picks.opp .od-pick.on{box-shadow:0 0 0 4px #ff7b69,0 12px 26px #0009}.od-screen.first .od-pick{width:min(230px,20vw)}
  .od-screenmenu{position:absolute;left:8px;bottom:8px}.dblite-own[data-screen=siding]:has(.od-sidebar) .od-screenmenu{display:none}
  .od-sidebar{display:flex;align-items:center;gap:8px;min-height:44px;padding:0 4px}.od-sidebar h2{font-size:20px}.od-sidenote{color:#a5b0cc;font-size:13px;margin-right:6px}.od-sidebar :is(.od-ready,.od-sidenote){white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.od-sidebar .od-sep{flex:1}.od-ready{color:#d6a23e;font-size:13px}.od-ready.in{color:#56c98a}
  .od-deck{padding:2px 4px}.od-deck h3{margin:0;height:24px;line-height:24px;font-size:13px;font-weight:600;color:#ffbe3d;white-space:pre}.od-deck.extra h3{color:#c79bff}.od-deck.side h3{color:#7fc4ff}
  .od-deck .grid{display:grid;gap:4px;justify-content:center}
  .dblite-own .od-sidecard{position:relative;padding:0;border:0;border-radius:3px;background:#1a2240;overflow:hidden;cursor:pointer;touch-action:none;box-shadow:0 1px 3px #0009;transition:translate .12s}
  .od-sidecard .face{position:absolute;inset:0;text-align:left;overflow:hidden;pointer-events:none}.od-sidecard .face>.cardfront{position:absolute!important;left:0!important;top:0!important;width:813px!important;height:1185px!important;margin:0!important;transform:scale(var(--s))!important;transform-origin:0 0!important}
  .od-sidecard .face>.cardfront :is(div,span,img){position:absolute;box-sizing:content-box}
  .dblite-own .od-sidecard:hover{translate:0 -4px}.od-sidecard.out::after{content:"";position:absolute;inset:0;background:#ff7b6945;box-shadow:inset 0 0 0 3px #ff7b69;border-radius:3px}.od-deck.side .od-sidecard.out::after{background:#56c98a40;box-shadow:inset 0 0 0 3px #56c98a}
  .od-sidecard .mark{position:absolute;left:50%;bottom:6px;translate:-50% 0;z-index:2;padding:3px 8px;border-radius:9px;background:#080c18ee;color:#ff9d8f;font:700 12px/1 Bahnschrift,"Segoe UI",system-ui,sans-serif}.od-deck.side .mark{color:#7fe0ab}
  .od-sidecard.hot{outline:3px solid #ffbe3d;outline-offset:1px;z-index:3}.dblite-own .od-sideghost{position:fixed;z-index:2147483608;pointer-events:none;opacity:.94;box-shadow:0 12px 26px #000c;transition:none}
  html.dblite-own-on .dblite-duel-side{z-index:2147483608!important;--ssp-panel:#141a30;--ssp-panel-2:#1b2444;--ssp-line:#3d4a78;--ssp-text:#dfe5f2;--ssp-muted:#94a0bf;--ssp-accent:#ffbe3d;--ssp-on-accent:#121a30;--ssp-input:#0a0e1c;color-scheme:dark}
  html.dblite-own-on :is(.dblite-card-search,.dblite-effect-pick){--ssp-panel:#141a30!important;--ssp-panel-2:#1b2444!important;--ssp-line:#3d4a78!important;--ssp-text:#dfe5f2!important;--ssp-muted:#94a0bf!important;--ssp-accent:#ffbe3d!important;--ssp-on-accent:#121a30!important;--ssp-input:#0a0e1c!important;background:#141a30!important;border-color:#3d4a78!important;color:#dfe5f2!important;font-family:Bahnschrift,"Segoe UI",system-ui,sans-serif!important;border-radius:8px!important}
  html.dblite-own-on .dblite-card-search :is(input,input[type=search]){background:#0a0e1c!important;border-color:#3d4a78!important;color:#f2f5fb!important}
  html.dblite-own-on .dblite-search-fields{background:#0a0e1c!important}html.dblite-own-on .dblite-search-fields button{color:#a5b0cc!important;background:transparent!important}html.dblite-own-on .dblite-search-fields button[aria-pressed=true]{background:#ffbe3d!important;color:#121a30!important}
  html.dblite-own-on .dblite-card-search{z-index:2147483606!important}
  @media (min-width:1100px){html.dblite-own-on .dblite-card-search{left:8px!important;top:auto!important;bottom:8px!important;width:min(18vw,300px)!important;max-height:46vh!important}}
  html.dblite-own-on .dblite-card-search *{color-scheme:dark}
  .od-btn[data-act=ok].on{background:#ffbe3d;color:#0f1426!important}
  @media (prefers-reduced-motion:reduce){.dblite-own *,.dblite-own-sheet *{transition:none!important;animation:none!important}}`;

  function el(tag, cls, text) { const node = doc.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; }
  function btn(label, onClick, cls = 'od-btn') {
    const node = el('button', cls, label); node.type = 'button';
    if (onClick) node.addEventListener('click', event => { event.stopPropagation(); onClick(event, node); });
    return node;
  }
  // Written only when it changes: a class, attribute or style set again to the same value is a change for the page all the same.
  const mark = (node, cls, on) => { if (node.classList.contains(cls) !== !!on) node.classList.toggle(cls, !!on); };
  const hide = (node, off) => { if (node.hidden !== !!off) node.hidden = !!off; };
  const word = (node, value) => {
    const text = node.firstChild;
    if (value && text?.nodeType === 3 && !text.nextSibling) {
      if (text.data !== value) text.data = value;
    } else if (node.textContent !== value) node.textContent = value;
  };
  const tag = (node, key, value) => { if (node.dataset[key] !== String(value)) node.dataset[key] = String(value); };
  const styles = new WeakMap();
  function styled(node, key, value) {
    let had = styles.get(node); if (!had) styles.set(node, had = new Map());
    if (had.get(key) === value) return false;
    had.set(key, value);
    if (key.startsWith('--')) node.style.setProperty(key, value); else node.style[key] = value;
    return true;
  }
  // Every picture goes through these two: DuelingBook's hosts (and data:/blob:) only, per rules.pageImage.
  function personalBack(node, back) {
    if (setBg(node, back)) {
      node.classList.add('sp-personal-back');
      node.style.setProperty('--sp-original-back', node.style.backgroundImage);
    }
  }
  function setBg(node, value) {
    const safe = window.DBLiteRules?.pageImage(value) || '';
    if (safe) node.style.backgroundImage = `url("${safe}")`;
    return !!safe;
  }
  // Every picture of ours is unseen until it has loaded, and stays unseen if it fails: never a white box with the broken-image sign
  // (one was reported over the whole stage). DuelingBook's own pictures copied into the view are covered by imgGuard below.
  function setImg(img, value) {
    const safe = window.DBLiteRules?.pageImage(value) || '';
    if (!safe) return false;
    if ((img.getAttribute?.('src') ?? img.src) !== safe) { img.src = safe; if (img.style && typeof img.addEventListener === 'function' && !(img.complete && img.naturalWidth)) { img.style.visibility = 'hidden'; img.addEventListener('load', () => { img.style.visibility = ''; }, { once: true }); } }
    return true;
  }
  // A picture that fails anywhere in our parts (the view, its menus, ghosts and sheets) is hidden, not drawn broken.
  const OURS = '.dblite-own,.od-menu,.dblite-own-sheet,.dblite-own-ghost,.dblite-own-fx,.od-fxcard,.od-bubbles';
  function imgGuard(event) { const img = event.target; if (img?.tagName === 'IMG' && img.closest?.(OURS)) img.style.visibility = 'hidden'; }
  try { doc.addEventListener('error', imgGuard, true); } catch {}
  // A message for the player (user, 2026-11-29: a quick draw's message went before it could be read, and was small): larger, at least
  // 3 s and longer for a longer text, kept while the pointer is on it. Several stack, newest at the bottom; the same text again is not a
  // second one, its time starts over. The pointer is followed with a passive listener: the toasts let clicks through to the board.
  let toastBox = null, pointerAt = [-1, -1];
  try { doc.addEventListener('pointermove', event => { pointerAt = [event.clientX, event.clientY]; }, { capture: true, passive: true }); } catch {}
  const toastTime = text => Math.min(9000, 3000 + Math.max(0, String(text).length - 32) * 70);
  function clearToasts() {
    if (!toastBox) return;
    for (const node of toastBox.children) clearTimeout(node.dbliteEnd);
    toastBox.remove(); toastBox = null; pointerAt = [-1, -1];
  }
  function toast(text) {
    if (!shownView || !doc.body) return;
    if (!toastBox?.isConnected) { toastBox = el('div', 'od-toasts'); toastBox.setAttribute('role', 'status'); doc.body.append(toastBox); }
    let node = [...toastBox.children].find(n => n.textContent === String(text));
    if (node) { clearTimeout(node.dbliteEnd); toastBox.append(node); } else { node = el('div', 'dblite-own-toast', text); toastBox.append(node); }
    const end = () => {
      const r = node.getBoundingClientRect(), [x, y] = pointerAt;
      if (r.width && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) { node.dbliteEnd = setTimeout(end, 400); return; }
      node.remove(); if (toastBox && !toastBox.children.length) { toastBox.remove(); toastBox = null; }
    };
    node.dbliteEnd = setTimeout(end, toastTime(text));
  }
  // ---------- Motion (docs/spellspeed-night-direction.md, section 2): six durations, four curves, one formula for a card's way ----------
  // Only transform and opacity move; colours, shadows and masks are drawn once. The same numbers as the sheet's --t-n and --e-n.
  const M = { t1: 90, t2: 160, t3: 240, t4: 360, t5: 560, t6: 900, out: 'cubic-bezier(.2,.8,.2,1)', in: 'cubic-bezier(.6,0,1,.7)', io: 'cubic-bezier(.4,0,.2,1)', settle: 'cubic-bezier(.22,1.1,.36,1)' };
  const travel = far => Math.min(dbMotion() ? DBM.move : 320, Math.max(140, Math.min(320, 110 + 0.28 * far)));
  // ---------- DuelingBook animations (Customize → Motion → Animations; user, 2026-11-28: "deliver them the same thing in a pretty package") ----------
  // DuelingBook's own motion, read in its client (duel.js v939 of 2026-11-24, de-obfuscated; work/db-client-2026-11-24):
  //   a card that moves (draw, summon, set, activate, to the GY, hand, Deck or Extra Deck, banish): one TweenMax.to of 0.3 s (easeSeconds),
  //     Linear.easeNone, a straight line, its scale and rotation in the same tween; a mill and a Field Spell 0.25 s (easeSecondsBanish).
  //   a position change or a flip: its rotation only, 0.3 s linear. The hand: organizeHand, 0.3 s linear; a hand shuffle 0.25 s to the
  //     middle (x 485) and 0.25 s back. A Deck shuffle: its cards jump up to 24 sideways every 42 ms, 11 times.
  //   Special Summon (and a Token): once the card is there, #ss_glow and #ss_spiral from scale 0.1 to 6 in 0.7 s, turning -250° / +250°,
  //     fading out in 1 s; the queue goes on meanwhile.
  //   Declare: the spark (an SVG animation, 110 × 110, 24 fps) on the card; the next play 0.8 s later (1.8 s for a card in a pile).
  //   An effect applied: the shine (400 × 580, the card's size) for 0.8 s. A target: its mark blinks every 100 ms (4 times) and stays ~0.6 s.
  //   Attack: no lunge. The sword flies from the attacker to its target in 0.3 s (Circ.easeInOut) while the stream grows along the way in
  //     0.3 s; both stay 1.5 s. Life Points: the bar in 1 s (Expo.easeOut), the number counted every 42 ms.
  //   Nothing else: no arcs, fades, landing flashes, particles, rising figures or Summon colours.
  // What we show is DuelingBook's look of each (its paths, what moves, its pictures) with our own timing where smoother (user, 2026-11-28:
  // "it doesn't need to be the exact same time ... it can be more fluid"): ease-out curves instead of its linear and stepped tweens, none of
  // its waits between steps, and never longer than its own times (a card's way: Spellspeed's 140-320 ms by distance, at most 300 ms).
  const DBM = { move: 300, quick: 250, glow: 700, glowFade: 1000, spark: 800, shine: 800, blink: 100, aim: 1200, attack: 300, hold: 1500, lp: 1000, shuffle: 250, step: 42, steps: 11, jitter: 24, card: 59.4 };
  // The player's choice, one per look (DuelingBook's look starts with DuelingBook's animations, Spellspeed's with its own); kept in
  // this browser only, never in a preset.
  const ANIM_KEY = 'spellspeed-animations';
  let animChoice = null;
  const readAnim = () => { let v = null; try { v = JSON.parse(localStorage.getItem(ANIM_KEY) || 'null'); } catch {} return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };
  const lookNow = () => (root?.dataset.layout === 'db' ? 'db' : 'spellspeed');
  function animFor(look = lookNow()) { const v = (animChoice ||= readAnim())[look]; return v === 'db' || v === 'spellspeed' ? v : look === 'db' ? 'db' : 'spellspeed'; }
  function setAnim(value, look = lookNow()) {
    if (value !== 'db' && value !== 'spellspeed') return;
    animChoice = { ...readAnim(), [look]: value }; try { localStorage.setItem(ANIM_KEY, JSON.stringify(animChoice)); } catch {}
    stopAttack(); if (root) { lastSig = ''; redraw(true); }
  }
  addEventListener('storage', event => { if (event.key === ANIM_KEY) { animChoice = null; lastSig = ''; schedule(); } });
  const dbMotion = () => animFor() === 'db';
  // The 3D table's own moves are Spellspeed's: none under DuelingBook's animations.
  const space = () => (dbMotion() ? null : window.DBLiteSpace);
  const moveEase = (own = M.out) => (dbMotion() ? M.out : own);
  // Plays close together: from the third within 0.4 s everything is shorter, from the fifth cards travel and nothing else.
  let lately = [];
  const near4 = () => { const now = performance.now(); lately = lately.filter(t => now - t < 400); return lately.length; };
  // A new play, a jump or DuelingBook's own screen: the whole last attack stops at once (the attacker home, the target's recoil and
  // the ink slash gone: review #12, a moved target recoiled in its new cell while the slash showed at its old place).
  // `attacks`: the last attack's time, its attacker's lunge and everything else it runs; `began`: when its strike began.
  const attacks = { at: 0, began: 0, lunge: null, hit: null, runs: [] };
  function stopAttack() {
    const runs = attacks.lunge ? [attacks.lunge, ...attacks.runs] : attacks.runs;
    attacks.lunge = null; attacks.runs = [];
    for (const run of runs) { try { run.cancel(); } catch {} }
  }
  // Only a play that came after the strike began snaps it home: an attack of ours strikes before its own echo and before the plays
  // still waiting to be logged (strikeAhead), which must not cut it short.
  const playNoted = note => { near4(); lately.push(performance.now()); if (!note || !(note.struck || note.time < attacks.began)) stopAttack(); };
  const scrubbing = () => !!RP && Object.values(RP.scrub || {}).some(Boolean);
  // Every duration is multiplied by this: the player's Speed, the replay's, a burst. 0: nothing moves.
  function speed() {
    // DuelingBook's animations are never slower than DuelingBook's own (Slow keeps its pace).
    const own = Math.min(dbMotion() ? 1 : 2, { brisk: 0.75, slow: 1.25 }[ask(() => window.DBLiteCast?.get?.().speed, '')] || 1) * (near4() >= 3 ? 0.6 : 1);
    return !RP ? own : RP.speed >= 8 || scrubbing() ? 0 : RP.speed >= 4 ? own * 0.25 : own / (RP.speed || 1);
  }
  const decorated = () => near4() < 5 && !(RP && (RP.speed >= 4 || scrubbing()));
  let motionPreference;
  const reduced = () => { try { return !!(motionPreference ||= window.matchMedia?.('(prefers-reduced-motion: reduce)'))?.matches; } catch { return false; } };
  const phoneMode = () => lastLay?.mode === 'phone';
  const hasInspector = () => lastLay?.columnMax ? lastLay.left > 0 : lastLay?.mode === 'wide';
  function call(name, ...args) {
    const fn = window[name];
    if (typeof fn !== 'function') { toast('DuelingBook does not offer that here.'); return false; }
    try { fn(...args); } catch (error) { warn(error); }
    schedule();
    return true;
  }
  function ackCard(card) { const id = data(card, 'id'); if (id != null) acks.set(String(id), Date.now()); }
  // New hand (Solo; a player's trial, 2026-11-27): the same deck, a fresh shuffled hand, without the trip to the Deck Constructor.
  // Spellspeed's Solo restart (workbench.js: its ⚙ starting hand for a Solo from the constructor), else DuelingBook's own Reset.
  const canNewHand = () => !!G.solo && !RP && !watching() && !!G.duelist;
  function newHand() {
    if (!canNewHand()) return;
    closeLayer(); zoneMode = null; if (viewer) closeViewer(false);
    handOrder = [];
    const why = window.DBLiteSolo?.newHand ? window.DBLiteSolo.newHand() : (call('resetDeckE') ? '' : 'DuelingBook does not offer that here.');
    if (why) toast(why);
    schedule();
  }

  // ---------- Card nodes and the board ----------
  // A face-up card's front, copied from DuelingBook's card element (images from DuelingBook's hosts, as rendered there).
  // Only for cards the player may see; DBuddy's foil layers and canvases are stripped like in the card fan.
  // One copy per DuelingBook front and place, kept between redraws while the front is unchanged (no reload, no flicker).
  const faces = new WeakMap(), versions = new WeakMap(), listFaces = new Map();
  function rememberListFace(key, front, entry) {
    if (listFaces.size >= 160 && !listFaces.has(key)) listFaces.delete(listFaces.keys().next().value);
    listFaces.set(key, { front, entry });
  }
  // A number per DuelingBook front that moves on when DuelingBook changes it (comparing its whole HTML cost 8 ms a redraw).
  let lastVersion = 0;
  function versionOf(front) {
    let v = versions.get(front);
    if (!v) {
      v = { n: ++lastVersion }; versions.set(front, v);
      v.watch = new MutationObserver(() => { v.n = ++lastVersion; lastSig = ''; schedule(); });
      v.watch.observe(front, { subtree: true, childList: true, characterData: true, attributes: true });
    }
    if (v.watch.takeRecords().length) v.n = ++lastVersion;
    return v.n;
  }
  const scaled = (face, width) => styled(face, '--s', String(Math.max(0.01, width / 813)));
  // A kept card at another size: its faces' scale and its plate's text (the rest follows the view's own sizes).
  const fitted = new WeakMap();
  function fit(node, width) {
    if (!node || fitted.get(node) === width) return node;
    const first = !fitted.has(node); fitted.set(node, width);
    if (first) return node;
    touched++;
    for (const part of node.children) { if (part.classList.contains('face')) scaled(part, width); else if (part.classList.contains('od-np')) part.style.fontSize = `${Math.max(9, Math.round(width * 0.115))}px`; }
    return node;
  }
  // A card of the table or of a list waits for its pictures however long they take, behind its plate (seen with slow pictures:
  // a whole list blank, then half-drawn faces after 1.5 s). `limit`: places without a plate show what there is by then.
  function whenReady(box, late, spinner, limit = 0) {
    box.classList.add('loading');
    const all = Promise.all(late.map(img => img.decode?.().catch(() => {}))), waits = [spinner ? new Promise(done => setTimeout(done, 4000)).then(() => all) : all];
    if (limit) waits.push(new Promise(done => setTimeout(done, limit)));
    Promise.race(waits).then(() => { box.classList.remove('loading'); setTimeout(() => unplate(box), 160); });
  }
  // Pictures decoded off the page (Image objects, never in it): a list's cards once it is open, a card about to fly. By address.
  const offPage = new Map();
  function decodeOff(src) {
    const safe = window.DBLiteRules?.pageImage(src) || '';
    if (!safe) return Promise.resolve();
    if (!offPage.has(safe)) { const img = new Image(); img.decoding = 'async'; img.src = safe; offPage.set(safe, Promise.resolve(img.decode?.()).catch(() => {}).then(() => img)); if (offPage.size > 160) offPage.delete(offPage.keys().next().value); }
    return offPage.get(safe);
  }
  const latePics = box => [...(box?.querySelectorAll('img') || [])].filter(img => img.getAttribute('src') && !/blank\.|loading\.gif/.test(img.getAttribute('src')) && !img.complete);
  // An open list: the pictures of its cards are decoded while the page is idle, so a card taken from it flies and lands whole.
  function warmList(nodes) {
    if (!viewer || viewer.warmed || !nodes.length) return;
    viewer.warmed = true;
    const idle = fn => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 600 }) : setTimeout(fn, 30));
    idle(() => { for (const node of nodes) for (const img of latePics(node)) decodeOff(img.getAttribute('src')); });
  }
  function unplate(box) {
    const card = box.parentElement;
    if (!card?.classList.contains('od-wait') || box.classList.contains('loading')) return;
    card.classList.remove('od-wait'); card.querySelector(':scope>.od-np')?.remove();
  }
  // A hand card turning over -> its turn ended at once. A card played before its turn finished took its face to the board still
  // edge-on (review #10: a blank cell until the pictures decoded); a face that moves on ends the turn of the card it leaves.
  const turnEnds = new WeakMap();
  function settled(face) { const end = face?.parentElement && turnEnds.get(face.parentElement); if (end) end(); return face; }
  function faceCopy(view, width, where, offscreen = false) {
    const card = view.id != null ? findCard(view.id) : null;
    const front = card?.[0]?.querySelector?.('.cardfront');
    if (!front) return null;
    // Hand, board and piles show a card once: one face moves between them, so its pictures never load again.
    const once = /^(?:hand|board|pile)$/.test(where);
    if (once) where = 'main';
    const kept = faces.get(front) || {}, html = versionOf(front);
    const listKey = where === 'viewer' ? `${view.id}|${width}` : null;
    // The engine may replace a Deck card's native front on reopen. Reuse its detached display
    // copy only when the replacement has exactly the same print, art and fitted text.
    if (listKey && !kept.viewer) {
      const cached = listFaces.get(listKey);
      if (cached && faces.get(cached.front)?.viewer === cached.entry && !cached.entry.box.isConnected && cached.entry.text === front.innerHTML) {
        delete faces.get(cached.front).viewer;
        kept.viewer = { ...cached.entry, html };
      }
    }
    const same = kept[where], free = once || !same?.box.isConnected;
    // DuelingBook touches its fronts on every shuffle: the same content keeps its face, and a new one waits for its pictures
    // while the old face of the same card stays (a rebuilt face was blank for a few frames: seen live).
    // The front's markup is read only when a version changed or a donor needs comparing (a face kept as it was serialized the whole
    // front every time: Codex audit #11).
    let text = null; const textOf = () => (text ??= front.innerHTML);
    const name = nameOf(card);
    if (same && same.html !== html && same.text === textOf()) same.html = html;
    if (same && same.html !== html && same.name === name && same.wait !== html && same.ready !== html) {
      const fresh = front.cloneNode(true), pics = [...fresh.querySelectorAll('img')].filter(img => img.getAttribute('src') && !/blank\./.test(img.getAttribute('src')));
      const blank = [...front.querySelectorAll('img')].some(img => /blank\./.test(img.getAttribute('src') || '') && !same.blank);
      if (blank || pics.some(img => !img.complete)) {
        same.wait = html; same.hold = Date.now() + 8000;
        Promise.race([Promise.all(pics.map(img => img.decode?.().catch(() => {}))), new Promise(done => setTimeout(done, 7500))]).then(() => { same.hold = 0; const v = versions.get(front); if (v) v.n = ++lastVersion; same.wait = null; same.ready = v?.n; lastSig = ''; schedule(); });
      }
    }
    if (same && same.hold > Date.now() && same.name === name && free) { scaled(same.box, width); return settled(same.box); }
    // Hand, board or pile for the first time (a card taken from a list, flown to its zone): a face of the same front already drawn
    // (the list's, the flying one) is taken over, not a new copy that would wait behind its plate (seen live: 140 ms of plate).
    if (once && !same) {
      const donor = Object.entries(kept).find(([k, e]) => k !== where && e?.box && !e.box.classList.contains('loading') && (e.html === html || e.text === textOf()) && e.box.parentElement?.closest?.('.od-viewer,.od-arc,.dblite-own-ghost'));
      if (donor) { delete kept[donor[0]]; kept[where] = { ...donor[1], html }; faces.set(front, kept); scaled(donor[1].box, width); return settled(donor[1].box); }
    }
    if (same && same.html === html && free) {
      if (listKey) { faces.set(front, kept); rememberListFace(listKey, front, same); }
      scaled(same.box, width);
      return settled(same.box);
    }
    let clone;
    try { clone = window.DBLiteRules?.cleanFanClone ? window.DBLiteRules.cleanFanClone(front.cloneNode(true)) : front.cloneNode(true); } catch { return null; }
    clone.removeAttribute('id'); clone.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
    clone.querySelectorAll('img').forEach(img => { img.loading = 'eager'; img.decoding = offscreen ? 'async' : 'sync'; img.removeAttribute('srcset'); });
    clone.setAttribute('aria-hidden', 'true');
    fitPrintSoon(clone);
    const box = el('div', 'face');
    scaled(box, width);
    box.append(clone);
    // Its pictures are not there yet: the sleeve shows through until they are (a black picture box flashed: seen live).
    const late = [...clone.querySelectorAll('img')].filter(img => img.getAttribute('src') && !/blank\./.test(img.getAttribute('src')) && !img.complete), spinner = !!clone.querySelector('img.pic[src*="loading.gif"]');
    if (late.length || spinner) whenReady(box, late, spinner, /^(?:main|viewer|peek|guess)/.test(where) ? 0 : 1500);
    kept[where] = { html, box, text: textOf(), name, blank: /blank\./.test(textOf()) }; faces.set(front, kept);
    if (listKey) rememberListFace(listKey, front, kept[where]);
    return box;
  }
  // What stands in for a card while it moves (its dragged copy, the card on its way, a card flying to a pile) wears the card's finish
  // (trial 2, 2026-11-28: a foil card was plain while dragged or flying, then foil again). `from`: the card's element it leaves, whose
  // finish is what the player saw (space.js dresses the cards of the view); else the finish its name wears. `own`: the face is that
  // element's own (dressed already: only the marks are copied). A copy outside the view takes the view's light and its own size.
  const FINISH_MARKS = ['rare', 'spArt', 'spCard', 'spTitle'];
  function dressLike(ghost, card, from, own = false) {
    const R = window.DBLiteRarity;
    if (!R || !ghost) return;
    const face = ghost.querySelector(':scope>.face'), theirs = !!card && data(card, 'controller') === G.player2;
    const id = !face ? '' : from ? from.dataset.rare || '' : card && canSee(card) ? window.DBLiteSpace?.finishFor?.(nameOf(card), theirs) || '' : '';
    for (const k of FINISH_MARKS) delete ghost.dataset[k];
    ghost.classList.toggle('sp-rare-card', !!id);
    if (!id) { if (!own && face) R.strip(ghost); return; }
    if (own && from) { for (const k of FINISH_MARKS) if (from.dataset[k]) ghost.dataset[k] = from.dataset[k]; }
    else { R.strip(ghost); R.decorate(ghost, id, { face, name: nameOf(card) || from?.getAttribute('aria-label') || '' }); }
    if (!root.contains(ghost)) {
      for (const k of ['--sp-light-x', '--sp-light-y', '--sp-rim', '--sp-name-size', '--sp-gold-lines', '--sp-gold-pendulum-lines']) { const v = root.style.getPropertyValue(k); if (v) ghost.style.setProperty(k, v); }
      if (ghost.style.width) ghost.style.setProperty('--cw', ghost.style.width);
    }
  }
  // ATK/DEF under a face-up monster on the field: white as printed, blue when raised, red when lowered.
  function statNode(view) {
    if (!view?.known || view.faceDown || view.kind !== 'Monster' || !/^(?:m\d|ll|lr)$/.test(view.slot)) return null;
    const cur = view.cur || { atk: String(view.atk), def: String(view.defv) };
    // A token whose ATK and DEF nobody entered has none to show.
    if (view.color === 'Token' && !/\d|\?/.test(`${cur.atk}${cur.def}`)) return null;
    const tone = (now, base) => { const a = Number(now), b = Number(base); return Number.isFinite(a) && Number.isFinite(b) && a !== b ? (a > b ? 'up' : 'down') : ''; };
    const box = el('div', 'od-fstat');
    if (view.mine && view.id != null && G.duelist) {
      box.classList.add('edit'); box.title = 'Change ATK / DEF';
      // A touch on it is a touch on the monster (phone report, 2026-12-02: on a small field card the numbers take much of the card, and a tap
      // to open the card's menu brought up the pad and the keyboard over the board). Touch: its card's menu, where Change ATK/DEF is.
      let touched = false;
      box.addEventListener('pointerdown', event => { touched = event.pointerType === 'touch' || event.pointerType === 'pen'; });
      box.addEventListener('click', event => {
        event.stopPropagation();
        const touch = touched || event.pointerType === 'touch' || event.pointerType === 'pen' || event.dbetterTouch === true;
        touched = false;
        if (Date.now() < suppressClickUntil) return;
        if (!touch) { statPad(view.id, box); return; }
        const cards = [...shell.stage.querySelectorAll('.od-card[data-card-id]')].filter(node => node.dataset.cardId === String(view.id));
        const card = cards.find(node => node.dataset.key === `c${view.key}`) || (cards.length === 1 && view.color !== 'Token' ? cards[0] : null);
        if (card) tapCard(card, true);
      });
    }
    box.append(el('b', `${tone(cur.atk, view.atk)}${view.def && !view.link ? ' off' : ''}`.trim(), cur.atk));
    if (!view.link) box.append(el('i', '', '/'), el('b', `${tone(cur.def, view.defv)}${view.def ? '' : ' off'}`.trim(), cur.def));
    return box;
  }
  // The colour of a card's frame: what stands in for a face while its pictures load. Never a sleeve, which reads as a
  // face-down card (user, 2026-11-25: a monster from the Extra Deck was first seen face-down).
  const FRAMES = { Normal: '#b8965a', Effect: '#a8623a', Ritual: '#4d6da3', Fusion: '#774a8c', Synchro: '#c9ccd0', Xyz: '#23252c', Link: '#235f92', Token: '#85888c', Spell: '#1b7f73', Trap: '#9a3a70' };
  const pendingFaces = new WeakMap();
  function putCardFace(node, view, width, where, offscreen = false) {
    // The real card face: a copy of DuelingBook's own rendered front (as Spellspeed's card fan does), scaled to fit.
    // A replay knows every card beforehand: one picture of the whole face, drawn once (about 30 pictures and texts else).
    const picture = view.guess == null ? drawnFace(view, where) : null;
    let face = picture;
    if (!face) {
      if (view.guess == null) face = faceCopy(view, width, where, offscreen);
      else if (nameOf(findCard(view.id)) === view.name) face = faceCopy(view, width, `guess${view.guess}`, offscreen);
      else face = catalogFace(cardCatalog().names.get(refKey(view.name)), width, true, offscreen);
    }
    if (face) {
      node.prepend(face);
      if (face.classList.contains('loading')) {
        node.classList.add('od-wait'); node.style.setProperty('--frame', FRAMES[view.color] || FRAMES[view.kind] || FRAMES.Effect);
        const plate = el('div', 'od-np', view.name); plate.style.fontSize = `${Math.max(9, Math.round(width * 0.115))}px`; face.before(plate);
      }
    }
    else { const art = el('div', 'art'); setBg(art, view.art); node.prepend(art); if (width >= 64) art.after(el('div', 'nm', view.name)); }
  }
  function cardNode(view, lay, where = 'board', offscreen = false) {
    const node = el('div', 'od-card');
    if (view.guess != null) node.dataset.key = `guess${view.guess}`;
    else if (view.id != null) {
      node.dataset.cardId = String(view.id);
      node.dataset.key = `${where === 'viewer' ? 'v' : 'c'}${view.key ?? view.id}`;
    } else node.dataset.key = `${view.mine ? 'me' : 'opp'}-${view.slot || where}`;
    if (view.slot) node.dataset.slot = view.slot;
    if (view.def && where === 'board') node.classList.add('def');
    if (!view.mine && (where === 'board' || where === 'pile' || where === 'peek')) node.classList.add('theirs');
    const width = where === 'hand' ? lay.handW : where === 'peek' ? (lay.oppW || lay.cw * 0.9) : where === 'viewer' ? lay.viewerW : lay.cw;
    const showFace = view.known && (!view.faceDown || (RP ? view.known : view.mine && !watching()));
    if (showFace) {
      if (offscreen) pendingFaces.set(node, target => {
        if (view.guess == null) {
          const card = findCard(view.id);
          // The server can move or conceal a card between the redraw and the idle callback.
          if (!card || !canSee(card) || nameOf(card) !== view.name) { lastSig = ''; schedule(); return; }
        }
        putCardFace(target, view, fitted.get(target) || width, where, true);
      });
      else putCardFace(node, view, width, where);
      if (view.gp > 0) { const gp = el('span', 'od-gp'); gp.append(el('b', '', String(view.gp))); gp.title = `${view.gp} Genesys point${view.gp === 1 ? '' : 's'}`; node.append(gp); }
      const extraList = where === 'viewer' && /extra$/.test(viewer?.key || '');
      if (extraList && !view.faceDown) { node.classList.add('up'); node.append(el('span', 'set up', 'Face-up')); }
      else if (view.faceDown && !extraList) { node.classList.add('down'); node.append(el('span', 'set', 'Set')); }
      node.setAttribute('aria-label', view.name);
    } else { if (view.mine) personalBack(node, view.back); else setBg(node, view.back); node.setAttribute('aria-label', view.faceDown ? 'Set card' : 'Card'); }
    if (view.id != null) {
      const id = String(view.id);
      if (inspect?.id === id) node.classList.add('sel');
      if (acks.has(id)) node.classList.add('ack');
      if (drag && drag.id === id) node.classList.add('dragging');
    }
    return node;
  }
  function decorate(node) {
    const key = node.dataset.spot;
    if (!key) return;
    const lit = !!(zoneMode?.zones.includes(key) || drag?.lit.has(key));
    mark(node, 'lit', lit); mark(node, 'atk', lit && key.startsWith('opp-'));
  }
  // Nodes kept between redraws: a cell or hand card is built again only when what it shows changed, so cards that stay
  // put are never taken out of the page (no lost hover, no cut animation, little to lay out).
  let keptNodes = new Map(), nextKept = new Map();
  function drawnFace(view, where) { const cs = RP && view.id != null ? RP.model.states[RP.pos]?.cards[view.id] : null; return cs ? drawnBox(cs, where) : null; }
  // Hand, board and piles show a card once: its picture is copied once and moves between them (a copy per redrawn zone before).
  function drawnBox(cs, where) {
    const made = miniGot(miniKey(cs));
    if (!made) return null;
    const faces = RP.faces ||= new Map(), once = /^(?:hand|board|pile|peek)$/.test(where), slot = `${cs.key}|${miniKey(cs)}|${once ? '' : where}`, had = faces.get(slot);
    if (had && (once || !had.isConnected)) { faces.delete(slot); faces.set(slot, had); return had; }
    const box = el('div', 'face'), copy = doc.createElement('canvas');
    copy.width = FACE_W; copy.height = FACE_H;
    const g = copy.getContext?.('2d'); if (!g) return null;
    g.drawImage(made, 0, 0); copy.foilNameMask = made.foilNameMask; box.append(copy);
    faces.set(slot, box);
    if (faces.size > 72) for (const [key, old] of faces) { if (!old.isConnected) { faces.delete(key); break; } }
    return box;
  }
  const frontIds = new WeakMap(); let lastFront = 0;
  function frontOf(view) {
    // In a replay: the record itself, without building DuelingBook's front for a card that has its picture.
    if (RP) {
      const cs = view?.id != null ? RP.model.states[RP.pos]?.cards[view.id] : null;
      if (!cs?.front) return 0;
      if (!frontIds.has(cs.front)) frontIds.set(cs.front, ++lastFront);
      return minis.has(miniKey(cs)) ? -frontIds.get(cs.front) : frontIds.get(cs.front);
    }
    return liveFrontOf(view);
  }
  function liveFrontOf(view) { const front = view?.id != null ? findCard(view.id)?.[0]?.querySelector?.('.cardfront') : null; return front ? versionOf(front) : 0; }
  // How many things a redraw built, replaced or moved: none, and there is nothing to animate.
  let touched = 0;
  function keep(key, parts, make) {
    const sig = JSON.stringify(parts), old = keptNodes.get(key);
    const same = !!old && old.sig === sig, node = same ? old.node : make();
    if (!same) touched++;
    nextKept.set(key, { sig, node });
    return node;
  }
  const cardSig = (view, where, width) => [view, where, width, frontOf(view)];
  // Marks that change often are set on the kept node instead of building it again.
  function markCard(node) {
    const card = node.matches('.od-card') ? node : node.querySelector('.od-card'), id = card?.dataset.cardId;
    if (!id) return node;
    mark(card, 'sel', inspect?.id === id); mark(card, 'ack', acks.has(id)); mark(card, 'dragging', !!drag && drag.id === id);
    return node;
  }
  function refresh(node) { mark(node, 'hot', false); decorate(node); return markCard(node); }
  // Which of these, already in this parent, have to be taken out and put back to reach this order: as few as possible, for that
  // cuts a node's transitions (the longest run that is in order already stays; the rest moves).
  function reseated(parent, nodes) {
    // Appends and removals preserve the order of the surviving siblings.
    let sibling = parent.firstElementChild, ordered = true;
    for (const node of nodes) {
      if (node.parentNode !== parent) continue;
      while (sibling && sibling !== node) sibling = sibling.nextElementSibling;
      if (!sibling) { ordered = false; break; }
      sibling = sibling.nextElementSibling;
    }
    if (ordered) return new Set();
    const at = new Map([...parent.children].map((child, i) => [child, i])), stay = nodes.filter(node => at.has(node)), tails = [], prev = new Map(), out = new Set();
    for (const node of stay) {
      let lo = 0, hi = tails.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (at.get(tails[mid]) < at.get(node)) lo = mid + 1; else hi = mid; }
      prev.set(node, tails[lo - 1] ?? null); tails[lo] = node;
    }
    if (tails.length === stay.length) return out;
    const run = new Set(); for (let node = tails[tails.length - 1] ?? null; node; node = prev.get(node)) run.add(node);
    for (const node of stay) if (!run.has(node)) out.add(node);
    return out;
  }
  // Our own children of a cell, in this order; what others put there (the 3D table) stays.
  const ownOf = new WeakMap();
  function setOwn(parent, nodes) {
    const had = ownOf.get(parent) || [];
    if (had.length === nodes.length && nodes.every((node, i) => node === had[i] && node.parentNode === parent)) return;
    touched++; ownOf.set(parent, nodes);
    const stay = new Set(nodes);
    for (const node of had) if (!stay.has(node) && node.parentNode === parent) node.remove();
    let after = null;
    for (const node of nodes) { if (node.parentNode !== parent || after && !(after.compareDocumentPosition(node) & 4)) { if (after) after.after(node); else parent.prepend(node); } after = node; }
  }
  // Puts these children in this order, touching only the ones that differ. What the 3D table put there (its mat on the board, its
  // canvas on the stage) stays where it is: taken out at each change of the board, it was made again and drawn black for a frame
  // (user, 2026-11-27: zones and side elements flickered black as cards moved; measured: mat and canvas out and in twice a move).
  const FOREIGN = '.sp-mat,.sp-canvas';
  function setChildren(parent, nodes, moved = null) {
    if (parent.childElementCount === nodes.length && nodes.every((node, i) => parent.children[i] === node)) return;
    const own = [...parent.children].filter(child => !child.matches(FOREIGN));
    const same = own.length === nodes.length && nodes.every((node, i) => own[i] === node);
    if (same) return;
    touched++;
    const moves = moved || reseated(parent, nodes), stay = new Set(nodes);
    for (const child of own) if (!stay.has(child) || moves.has(child)) child.remove();
    let after = null;
    for (const node of nodes) {
      if (node.parentNode !== parent || after && !(after.compareDocumentPosition(node) & 4)) {
        if (after) after.after(node); else parent.insertBefore(node, [...parent.children].find(child => !child.matches(FOREIGN)) || null);
      }
      after = node;
    }
  }
  let stageSeat = '', buildSeat = ''; // buildSeat: the places of the stage's rows as last built (boardStamp)
  let handClearance = null;
  function fitHand(hand, lay, tools, actions) {
    // Keep the row's height fixed so its controls don't move as the cards get smaller.
    const buttons = [...(tools?.querySelectorAll('button') || []), ...(actions?.querySelectorAll('button') || []), ...shell.stage.querySelectorAll('.od-dock button')];
    const key = [lay.left, lay.right, lay.stageW, lay.stageH, lay.boardW, lay.handRoom, lay.handH, lay.endsAt, lay.gap, !!root.dataset.space, table].join();
    if (handClearance?.key !== key || buttons.length !== handClearance.buttons.length || buttons.some((button, i) => button !== handClearance.buttons[i])) {
      const box = hand.getBoundingClientRect();
      let start = 0, end = lay.handRoom;
      if (box.width >= lay.handW) for (const button of buttons) {
        const b = button.getBoundingClientRect();
        if (!b.width || !b.height || b.bottom <= box.top - 10 || b.top >= box.bottom + lay.handH * .06) continue;
        if (b.left + b.width / 2 < box.left + box.width / 2) start = Math.max(start, Math.ceil(b.right - box.left + 8));
        else end = Math.min(end, Math.floor(b.left - box.left - 8));
      }
      handClearance = { key, buttons, box, start, span: Math.max(0, end - start) };
    }
    const { start, span } = handClearance, count = hand.children.length + drawsAt.length;
    lay.handStart = start;
    lay.handSpan = span;
    lay.handOrigin = handClearance.box;
    // Keep a small exposed strip per card when there is room to buy it by shrinking the cards.
    const width = Math.max(Math.ceil(lay.handW * .85), Math.min(lay.handW, span - Math.max(0, count - 1) * 8));
    for (const node of hand.children) if (!fitted.has(node)) fit(node, lay.handW);
    if (width !== lay.handW) {
      const height = Math.round(width * RATIO);
      lay.handLift = lay.handH - height;
      lay.handW = width; lay.handH = height;
    }
    styled(hand, '--hw', `${lay.handW}px`);
    styled(hand, '--hh', `${lay.handH}px`);
    for (const node of hand.children) fit(node, lay.handW);
  }
  let mountedTools = null;
  function buildStage(snap, lay) {
    const stage = shell.stage;
    const fitOwnHand = lay.db && !dbLook();
    nextKept = new Map();
    const parts = [], room = `${lay.mode}:${table}`;
    const holder = (key, cls) => keep(`holder:${key}`, [lay.mode, table], () => el('div', cls));
    const { me, opp } = snap, looked = lookedAt(snap);
    const backMe = me.back, backOpp = opp?.back || backMe;
    if (lay.mode === 'phone') {
      // The room above the board on a tall phone shows the latest plays (the log stays one tap away).
      const recent = entries.filter(e => e.type === 'play' || e.type === 'lp' || e.type === 'chat').slice(-6);
      parts.push(keep('ticker', recent.map(e => [e.at, e.type, e.verb, e.name, e.text, e.fx]), () => {
        const ticker = el('div', 'od-ticker'); ticker.dataset.act = 'ticker'; ticker.title = 'Open the duel log';
        for (const e of recent) ticker.append(entryNode(e));
        if (!recent.length) ticker.append(el('div', 'od-ticker-empty', 'Plays appear here.'));
        ticker.addEventListener('click', event => { event.stopPropagation(); root.classList.add('log-open'); scrollLog(); });
        return ticker;
      }));
    }
    if (lay.mode !== 'phone') {
      const strip = holder('opphand', 'od-opphand'); tag(strip, 'zone', 'opp-hand'); tag(strip, 'spot', 'opp-hand');
      const hand = opp?.hand || [], w = lay.oppH ? lay.oppW : Math.round(lay.oppW || lay.cw * 0.9), h = lay.oppH || Math.round(w * RATIO);
      const { step, start, positions } = lay.oppSlots ? lay.oppSlots(hand.length) : handSteps(hand.length, w, lay.boardW, Math.max(2, Math.round(lay.gap / 2)));
      const backs = hand.map((v, i) => {
        const node = fit(keep(`opphand:${i}`, cardSig({ ...v, key: 0 }, 'peek', room), () => cardNode(v, lay, 'peek')), lay.oppW || lay.cw * 0.9);
        for (const [k, to] of [['left', '0px'], ['top', '0px'], ['width', `${w}px`], ['height', `${h}px`], ['zIndex', String(i + 1)]]) styled(node, k, to);
        const x = positions?.[i] ?? Math.round(start + i * step);
        if (styled(node, 'translate', `${x}px ${lay.peekH - h}px`)) touched++; // not transform: the card is turned around its own centre
        return node;
      });
      const had = oppShown; oppShown = hand.length;
      setChildren(strip, backs);
      if (had >= 0 && hand.length > had && lay.db) {
        const gained = hand.length - had, cards = list(G.player2?.hand_arr);
        // A visible searched card can already occupy its shuffled slot. Hidden sleeves disclose only the count change.
        const known = backs.filter((node, i) => hand[i].known && wasAt.has(cards[i]?.[0]) && wasAt.get(cards[i][0]) !== 'opp-hand');
        const remaining = gained - known.length;
        const sleeves = backs.filter((node, i) => !hand[i].known);
        oppArrivals = known.length ? known.concat(remaining > 0 ? sleeves.slice(-remaining) : []) : backs.slice(had);
      }
      const said = hand.length ? `${hand.length} card(s) in your opponent's hand` : ''; if (strip.title !== said) strip.title = said;
      mark(strip, 'hot', false); decorate(strip); parts.push(strip);
    }
    const cells = [], board = holder('board', 'od-board');
    let blanks = 0;
    const blank = () => keep(`blank:${blanks++}`, [], () => el('div', 'od-cell blank'));
    // The cell stays; of what stands in it only what changed is made again (a new ATK is a new number, not a new card; a draw
    // changes the Deck's count, not its Draw button).
    const zoneCell = (view, label, key) => {
      const node = keep(key, [room, label], () => { const cell = el('div', 'od-cell'); cell.dataset.zone = key; cell.dataset.spot = key; return cell; }), inside = [];
      if (view) {
        const { cur, counters, materials, mats, atk, defv, level, ...face } = view;
        inside.push(fit(keep(`${key}:card`, cardSig(face, 'board', room), () => cardNode(view, lay, 'board')), lay.cw));
        // Xyz Materials peek out beside their monster, as on DuelingBook's field.
        if (lay.db) view.mats.forEach((id, i) => { const m = findCard(id), own = m && !watching() && data(m, 'owner') === G.player1, v = m && cardView(m, { slot: 'mat', mine: own, seen: own || data(m, 'face_down') !== true }); if (!v) return; inside.push(fit(keep(`${key}:mat${i}`, [cardSig(v, 'board', room), view.mine], () => { const under = cardNode(v, lay, 'board'); under.classList.add('under'); under.classList.toggle('theirs', !view.mine); under.title = 'Xyz Material (double-click: the list)'; under.style.setProperty('--i', String(i + 1)); return under; }), lay.cw)); });
        if (view.materials) inside.push(keep(`${key}:mats`, [view.materials, view.id], () => { const b = btn(String(view.materials), () => materialsOf(view.id), 'od-mats'); b.dataset.act = 'materials'; b.title = `${view.materials} Xyz Material(s): click to see them`; return b; }));
        const stat = keep(`${key}:stat`, [view.id, view.slot, view.kind, view.known, view.faceDown, view.mine, !!G.duelist, view.color, view.link, view.def, cur, atk, defv], () => statNode(view)); if (stat) inside.push(stat);
        if (view.counters) inside.push(keep(`${key}:cnt`, [view.counters], () => { const c = el('span', 'od-cnt', String(view.counters)); c.title = `${view.counters} counter(s)`; return c; }));
      }
      // The group is centred, so each material shows enough of itself to hover and click.
      const n = lay.db && view ? view.mats.length : 0; mark(node, 'stack', n > 0);
      if (n) { styled(node, '--ms', `${view.def ? 6 : Math.max(6, Math.floor(Math.min(20, (lay.zw - lay.cw - 4) / n)))}px`); styled(node, '--mn', String(n)); }
      const zn = /^(?:me|opp)-([ms][1-5])$/.exec(key)?.[1]?.toUpperCase();
      if (zn) inside.push(keep(`${key}:zn`, [], () => el('span', 'od-lb od-zn', zn)));
      setOwn(node, inside);
      return refresh(node);
    };
    const pileCell = (label, count, top, back, key) => {
      count += aheadOn(key); // a copy sent ahead lying on it counts (carry)
      const node = keep(key, [room, label], () => { const cell = el('div', 'od-cell pile'); cell.dataset.pile = key; cell.dataset.spot = key; return cell; }), inside = [];
      // The sleeve, for the DuelingBook look's stack edges under the top card (db-layout.js), a face-up Extra Deck's too.
      if (root?.dataset.layout === 'db') { const safe = window.DBLiteRules?.pageImage(back || '') || ''; styled(node, '--od-back', safe ? `url("${safe}")` : ''); }
      if (top) inside.push(fit(keep(`${key}:card`, cardSig(top, 'pile', room), () => cardNode(top, lay, 'pile')), lay.cw));
      else if (count && back) inside.push(keep(`${key}:sleeve`, [back], () => { const sleeve = el('div', `od-card${key.startsWith('opp-') ? ' theirs' : ''}`); if (key.startsWith('me-')) personalBack(sleeve, back); else setBg(sleeve, back); return sleeve; }));
      // The DuelingBook look counts empty piles too (0), as DuelingBook does: yours always, the opponent's outside Solo (seen 2026-11-27).
      if (count || root?.dataset.look === 'db') { // DuelingBook shows 0 on every empty pile, the opponent's in Solo too (measured, v939)
        const n = keep(`${key}:count`, [], () => el('span', 'od-count'));
        word(n, String(count)); inside.push(n);
      }
      const said = `${label}: ${count}`; if (node.title !== said) node.title = said;
      mark(node, 'thick', !!count && !flat()); if (count && !flat()) styled(node, '--thick', `${Math.max(2, Math.min(22, Math.round(count * 0.42 + 1)))}px`);
      mark(node, 'looked', looked.includes(key)); if (looked.includes(key)) tag(node, 'lookedBy', looked.by[key]); else if (node.dataset.lookedBy) delete node.dataset.lookedBy;
      if (looked.includes(key)) inside.push(keep(`${key}:eye`, [looked.by[key], watching()], () => { const eye = el('span', 'od-eye', '\u{1F441}'); eye.dataset.who = looked.by[key]; eye.title = watching() ? 'A player is looking here' : 'Your opponent is looking here'; return eye; }));
      if (key === 'me-deck' && lay.db && count && !watching()) inside.push(keep(`${key}:dock`, [], () => { const b = btn('Draw', () => { if (Date.now() - drewOnPress < 900) return; draw(); }, 'od-draw'); b.dataset.act = 'draw';
        // Feel experiment "drawdown": the draw starts on the press, not on the release (a click's press-to-release is ~80-150 ms).
        b.addEventListener('pointerdown', event => { if (!feel('drawdown') || event.button || event.ctrlKey || event.shiftKey) return; drewOnPress = Date.now(); draw(); });
        const plus = btn('\uFF0B', () => deckWheel(node), 'od-draw plus'); plus.dataset.act = 'deck-actions'; plus.title = 'Deck actions';
        const dock = el('div', 'od-dock'); dock.append(plus, b); return dock; }));
      setOwn(node, inside);
      return refresh(node);
    };
    // DuelingBook's board for this duel (rules.js duelBoard): Rush and Speed have 3 Monster and 3 Spell & Trap Zones a side, on
    // the columns of Zones 1, 3 and 5 (DuelingBook spreads them evenly over the same width); Rush draws no banished pile; only the
    // links board has Extra Monster Zones; Classic has Pendulum Zones of their own and Speed a Skill card. In the DuelingBook look
    // both stand where DuelingBook draws them (db-layout.js places them); in the Spellspeed look they take an outer column each side
    // (layout cols 9, round 9): the Pendulum Zones at the ends of the Spell & Trap rows, a Skill card beside its Field Zone; the
    // opponent's side mirrored (their left Scale on the right as you look).
    const shape = snap.shape || { zones: 5, emz: !!snap.links, pendulum: 'st', skill: false, banished: true };
    const outer = lay.cols === 9 && !dbLook(), apart = shape.pendulum === 'apart';
    tag(board, 'cols', outer ? '9' : '7');
    // An outer cell: the one made in a 9-column board (an empty place without one); nothing in a 7-column board.
    const edge = make => { if (outer) cells.push(make ? make() : blank()); };
    const row = (views, mine, kind, label) => {
      const at = shape.zones === 3 ? [1, null, 2, null, 3] : [1, 2, 3, 4, 5];
      for (const n of at) {
        if (n == null) { cells.push(blank()); continue; }
        // The opponent's rows are mirrored: their Zone 1 on the right as you look at the board.
        const zone = mine ? n : shape.zones + 1 - n, v = views[mine ? zone - 1 : 5 - zone];
        cells.push(zoneCell(v, label ? `${label}${zone}` : '', `${mine ? 'me' : 'opp'}-${kind}${zone}`));
      }
    };
    if (opp) {
      edge(apart && (() => zoneCell(opp.pendulum[1], '', 'opp-pr')));
      cells.push(pileCell('Deck', opp.deck, null, backOpp, 'opp-deck'));
      row(opp.s, false, 's', '');
      cells.push(pileCell('Extra', opp.extra, opp.extraTop, backOpp, 'opp-extra'));
      edge(apart && (() => zoneCell(opp.pendulum[0], '', 'opp-pl')));
      edge();
      cells.push(pileCell('GY', opp.grave, opp.graveTop, null, 'opp-grave'));
      row(opp.m, false, 'm', '');
      cells.push(zoneCell(opp.field, '', 'opp-f'));
      edge(shape.skill && (() => zoneCell(opp.skill, '', 'opp-skill')));
    } else for (let i = 0; i < (outer ? 18 : 14); i++) cells.push(blank());
    // Extra Monster Zones: columns of Zones 2 and 4, banished piles at the ends; between them the turn, the phase
    // medallion and OK / Think / End turn.
    const banishedCell = (s, back, key) => !shape.banished && !s.banished ? blank() : pileCell('Banished', s.banished, s.banishedTop, back, key);
    edge();
    cells.push(opp ? banishedCell(opp, backOpp, 'opp-banished') : blank());
    cells.push(lay.db ? (watching() ? emptyCell() : toolCell()) : turnCell(snap));
    snap.emz.forEach((v, i) => {
      // No Extra Monster Zones where the duel has none (every board but links): an empty place keeps the middle row's columns.
      if (!v && !shape.emz) cells.push(keep(`noemz:${i}`, [], () => el('div', 'od-cell blank od-noemz')));
      else cells.push(zoneCell(v, shape.emz ? 'EMZ' : '', `${v && !v.mine ? 'opp' : 'me'}-${i ? 'lr' : 'll'}`));
      if (!i) cells.push(medalCell(snap));
    });
    cells.push(lay.db ? lifeCell(snap) : controlCell(snap));
    cells.push(banishedCell(me, backMe, 'me-banished'));
    edge();
    edge(shape.skill && (() => zoneCell(me.skill, 'Skill', 'me-skill')));
    cells.push(zoneCell(me.field, 'Field', 'me-f'));
    row(me.m, true, 'm', 'M');
    cells.push(pileCell('GY', me.grave, me.graveTop, null, 'me-grave'));
    edge();
    edge(apart && (() => zoneCell(me.pendulum[0], 'Scale', 'me-pl')));
    cells.push(pileCell('Extra', me.extra, me.extraTop, backMe, 'me-extra'));
    // On the links board DuelingBook keeps a Pendulum Scale in S1 / S5 itself; pendulumLeft / Right are the Classic board's own zones.
    row(me.s, true, 's', 'S');
    cells.push(pileCell('Deck', me.deck, null, backMe, 'me-deck'));
    edge(apart && (() => zoneCell(me.pendulum[1], 'Scale', 'me-pr')));
    // The DuelingBook look draws the Classic board's Pendulum Zones and a Speed Duel's Skill card on DuelingBook's own spots (no grid there).
    if (dbLook()) {
      if (shape.pendulum === 'apart') for (const [s, who] of [[me, 'me'], ...(opp ? [[opp, 'opp']] : [])]) { cells.push(zoneCell(s.pendulum[0], '', `${who}-pl`)); cells.push(zoneCell(s.pendulum[1], '', `${who}-pr`)); }
      if (shape.skill) for (const [s, who] of [[me, 'me'], ...(opp ? [[opp, 'opp']] : [])]) cells.push(zoneCell(s.skill, '', `${who}-skill`));
    }
    setChildren(board, cells);
    // Your hand: a fan on desktop, rising on hover; on phones one or two rows of large cards.
    const hand = holder('hand', 'od-hand'); tag(hand, 'zone', 'me-hand'); tag(hand, 'spot', 'me-hand');
    // fitHand overrides the strip dimensions on the Spellspeed desktop. Other layouts inherit their own
    // dimensions from the root, including the native hand slots when switching looks on the same replay.
    if (!fitOwnHand && hand.style.getPropertyValue('--hw')) {
      hand.style.removeProperty('--hw'); hand.style.removeProperty('--hh');
    }
    const plan = handPlan(me.hand.length, lay.handW, lay.handRoom, lay.gap, lay.mode === 'phone' ? 44 : 0, lay.handRowsMax);
    styled(hand, 'width', `${lay.handRoom}px`);
    styled(hand, 'height', `${plan.rows * lay.handH + (plan.rows - 1) * lay.gap}px`);
    const fan = !flat() && lay.mode !== 'phone' && plan.rows === 1, n = me.hand.length, mid = (n - 1) / 2;
    // Recorded hand order belongs to the position being viewed, regardless of which position the viewer last visited.
    const recordedHand = RP && !SHOW;
    if (!recordedHand) {
      newGameOrder();
      if (lay.db) { keepShownOrder(); takeCarriedOrder(); }
    }
    const handCards = [], shownHand = recordedHand ? me.hand : orderedHand(me.hand);
    if (!recordedHand) noteShownOrder();
    // Where each card is on screen right now, read before anything moves (moving a node in the page would cut its transition).
    const was = new Map();
    shownHand.forEach((v, i) => {
      const card = lay.db ? keepHand(v.key != null ? `hand:k${v.key}` : v.id != null ? `hand:i${v.id}` : `hand:s${i}`, v, room, lay) : keep(`hand:${v.id ?? i}`, cardSig(v, 'hand', room), () => cardNode(v, lay, 'hand'));
      const node = markCard(fitOwnHand ? card : fit(card, lay.handW)), at = plan.positions[i] || { x: 0, row: 0 };
      let top = at.row * (lay.handH + lay.gap), lean = '';
      if (fan && n > 1) {
        const k = i - mid;
        lean = `${(k * Math.min(2.4, 16 / n)).toFixed(2)}deg`;
        top += fanDrop(i, n, lay.handH);
      }
      styled(node, '--r', lean); tag(node, 'top', top);
      if (!lay.db) for (const [k, to] of [['left', `${Math.round(at.x)}px`], ['top', `${top}px`], ['zIndex', String(i + 1)]]) if (styled(node, k, to) && k !== 'zIndex') touched++;
      handCards.push(node);
    });
    // Only the cards the new order takes out and puts back are read and held where they are: the others' motion goes on by itself.
    const moved = lay.db ? reseated(hand, handCards) : new Set();
    for (const node of moved) { try { const m = new DOMMatrix(getComputedStyle(node).transform); was.set(node, [m.m41, m.m42]); } catch {} }
    setChildren(hand, handCards, lay.db ? moved : null);
    if (lay.db) {
      for (const [node, [x, y]] of was) { node.style.transition = 'none'; styled(node, 'transform', `translate(${x}px,${y}px)`); }
      if (was.size) { void hand.offsetWidth; for (const node of was.keys()) node.style.transition = ''; }
      if (!fitOwnHand) placeHand(hand, lay);
    }
    mark(hand, 'hot', false); mark(hand, 'looked', looked.includes('me-hand')); if (looked.includes('me-hand')) tag(hand, 'lookedBy', looked.by['me-hand']); else if (hand.dataset.lookedBy) delete hand.dataset.lookedBy; decorate(hand);
    parts.push(board);
    parts.push(hand);
    const tools = lay.db ? handTools(snap, lay) : null;
    const toolsHost = tools && !lay.place ? (lay.left >= 100 ? shell.left : lay.right >= 100 ? shell.log : root) : null;
    const actions = lay.db && !watching() ? actionGroup(snap, lay) : null;
    if (lay.db) parts.push(...(toolsHost ? [] : [tools]), actions || signalPill(snap, 'me'), signalPill(snap, 'opp'));
    // What lies over the board comes after the passing effects, and stays in the page from one redraw to the next (an open list
    // used to be taken out and put back each time: its cards' motion was cut and their pictures were laid out again).
    const over = [];
    if (RP) {
      const st = RP.model.states[RP.pos];
      if (st.stage !== 'duel') {
        const score = st.score || [], g = [...RP.games].reverse().find(x => x.pos <= RP.pos), ended = RP.pos >= RP.total;
        const title = ended ? 'End of the replay' : st.stage === 'siding' ? 'Siding' : st.stage === 'over' ? 'Game over' : `Game ${g?.game || 1}`, line = st.stage === 'first' || st.stage === 'rps' ? (st.turnPlayer ? 'Choosing who goes first' : '') : `${RP.model.players[0]} ${score[0] ?? 0} \u2013 ${score[1] ?? 0} ${RP.model.players[1]}`;
        over.push(keep('between', [title, line], () => { const card = el('div', 'od-between'); card.append(el('b', '', title), el('span', '', line)); return card; }));
      }
    }
    if (zoneMode) {
      const text = zoneMode.text || `Choose a zone for ${zoneMode.name}`;
      over.push(keep('banner', [text], () => {
        const banner = el('div', 'od-banner'); banner.append(el('span', '', text));
        const cancel = btn('Cancel', () => { zoneMode = null; redraw(true); }); cancel.dataset.act = 'cancel-zone';
        banner.append(cancel); return banner;
      }));
    }
    if (viewer) {
      const shown = arcShown() ? arcFan(lay) : viewerPanel(lay), peek = root.classList.contains('peek');
      if (shown.hasAttribute('inert') !== peek) shown.toggleAttribute('inert', peek);
      mark(shown, 'aside', !!zoneMode); over.push(shown);
    }
    const canvas = [...stage.children].find(node => node.matches('canvas.od-fx'));
    const passing = [...stage.children].filter(node => node.matches('.od-pop-signal,.od-throw,.dblite-video-flight-layer,.dblite-video-captions'));
    const seat = [lay.mode, table, lay.place || '', lay.stageW, lay.stageH, lay.boardW, lay.boardH, lay.peekH, lay.gap, lay.handRoom, hand.style.height, parts.length].join();
    buildSeat = seat;
    if (flat() && seat !== stageSeat) for (const node of [board, hand]) { node.style.removeProperty('left'); node.style.removeProperty('top'); }
    setChildren(stage, [...parts, ...(canvas ? [canvas] : []), ...over, ...passing]);
    if (mountedTools !== tools) mountedTools?.remove();
    if (toolsHost && tools.parentNode !== toolsHost) toolsHost.append(tools);
    mountedTools = tools;
    mark(root, 'od-controls-header', toolsHost === root);
    if (!flat()) { if (stageSeat) for (const node of [board, hand]) { node.style.removeProperty('left'); node.style.removeProperty('top'); } stageSeat = ''; }
    else if (seat !== stageSeat) { stageSeat = seat; snapToPixels(stage); touched++; }
    if (fitOwnHand) {
      fitHand(hand, lay, toolsHost ? null : tools, actions);
      placeHand(hand, lay);
    } else handClearance = null;
    keptNodes = nextKept;
    fx.attach(stage);
  }

  // ---------- The pile viewer ----------
  // DuelingBook's own openers, so its menu entries for the listed cards exist and the opponent sees "viewing" as usual.
  const VIEWERS = {
    'me-grave': { title: 'Graveyard', label: 'Your Graveyard', pile: w => w.player1?.grave_arr, fn: 'viewGY' },
    'me-banished': { title: 'Banished', label: 'Your banished cards', pile: w => w.player1?.banished_arr, fn: 'viewBanished' },
    'me-extra': { title: 'Extra Deck', label: 'Your Extra Deck', pile: w => w.player1?.extra_arr, play: 'View ED' },
    'me-deck': { title: 'Deck', label: 'Your Deck', pile: w => w.player1?.main_arr, play: 'View deck' },
    materials: { title: 'Xyz Materials', label: 'Xyz Materials', pile: w => data(w.viewing_card_with_materials, 'xyz_arr'), own: true },
    'opp-grave': { title: "Opponent's Graveyard", label: "Opponent's Graveyard", pile: w => w.player2?.grave_arr, fn: 'viewGY2' },
    'opp-banished': { title: "Opponent's Banished", label: "Opponent's banished cards", pile: w => w.player2?.banished_arr, fn: 'viewBanished2' },
    'opp-extra': { title: "Opponent's Extra Deck", label: "Opponent's Extra Deck", pile: w => w.player2?.extra_arr, fn: 'viewED2' }
  };
  function viewLabel(key) {
    const m = watching() && /^(me|opp)-(\w+)$/.exec(key);
    return m ? `${(m[1] === 'me' ? G.player1 : G.player2)?.username || 'Player'}: ${{ grave: 'Graveyard', banished: 'banished cards', extra: 'Extra Deck', deck: 'Deck' }[m[2]]}` : VIEWERS[key].label;
  }
  function materialsOf(id) {
    const host = findCard(id);
    if (!list(data(host, 'xyz_arr')).length) return;
    if (viewer) closeViewer(false);
    const wait = busy(G);
    if (wait || G.viewing || typeof G.viewMaterials !== 'function') { toast(wait || 'Close the open list first.'); return; }
    closeLayer(); zoneMode = null;
    viewer = { key: 'materials', title: 'Xyz Materials', since: Date.now(), seen: false, animated: false };
    try { G.viewMaterials(list(data(host, 'xyz_arr'))[0]); } catch (error) { warn(error); }
    redraw(true);
  }
  function openViewer(key) {
    const spec = VIEWERS[key];
    if (!spec || spec.own) return false;
    if (RP ? key === 'me-deck' || /extra$/.test(key) && RP.show !== 2 : watching() && /^(?:me-deck|me-extra|opp-extra)$/.test(key)) { toast(RP ? 'Show both hands to open that pile.' : 'Watchers cannot open that pile.'); return false; }
    const pile = list(spec.pile(G));
    if (!pile.length) { toast('That pile is empty.'); return false; }
    const opener = spec.fn ? G[spec.fn] : G.cardMenuClicked;
    if (typeof opener !== 'function') { toast('DuelingBook does not offer that list here.'); return false; }
    if (viewer) closeViewer(false);
    if (G.viewing) { toast('Close the open list first.'); return false; }
    closeLayer(); zoneMode = null;
    // Set before the opener runs: DuelingBook may set `viewing` at once (Graveyard) or on the server's echo (Deck).
    viewer = { key, title: spec.title, since: Date.now(), seen: false, animated: false };
    const mine = viewer, until = Date.now() + 6000, duel = G.duelId;
    const go = () => {
      if (viewer !== mine || G.duelId !== duel) return;
      if (busy(G)) { if (Date.now() < until) setTimeout(go, 60); else { viewer = null; toast(busy(G)); redraw(true); } return; }
      mine.since = Date.now();
      const first = list(spec.pile(G))[0];
      try {
        if (spec.fn) opener();
        else if (first) { mine.requested = true; opener(first, spec.play); }
      } catch (error) { warn(error); }
      if (G.viewing === mine.title) mine.seen = true;
      schedule();
    };
    go();
    redraw(true);
    return true;
  }
  const closedLists = new Map(); // cancelled Deck and Extra Deck requests, by native title
  // A list this view closed (or closed again when DuelingBook's answer opened it late) and DuelingBook still shows: a draw waits for it
  // to go instead of being refused (user, 2026-11-29: quick clicks on the Deck and Draw drew nothing, "Close the open list first.").
  let listClosing = null;
  const ourListClosing = () => !!G.viewing && listClosing?.title === G.viewing && Date.now() - listClosing.at < 3000;
  // A list of ours asked for and closed again before DuelingBook's answer: the answer still opens it (syncViewer then closes it). A draw
  // waits for that (2.5 s at most): sent in between, DuelingBook dropped it and kept its list open (live, 2026-11-29: a Deck click, then
  // Draw at once: "DuelingBook did not take that play: Draw." 4 s later, the Deck list open).
  let listAsked = null;
  const listAnswerDue = () => !!listAsked && Date.now() - listAsked.at < 2500;
  function closeViewer(paint = true) {
    const open = viewer; viewer = null;
    if (root) mark(root, 'peek', false);
    if (open?.requested && !open.seen && G.viewing !== open.title) closedLists.set(open.title, { at: Date.now(), scope: playScope() });
    if (open) listClosing = { title: open.title, at: Date.now() };
    if (open && G.viewing === open.title && typeof G.exitViewing === 'function') { try { G.exitViewing(); } catch (error) { warn(error); } }
    if (paint) redraw(true);
  }
  function syncViewer(w = G) {
    // Solo setup (workbench.js) opens DuelingBook's Deck list itself and picks the chosen hand from it: leave that list alone.
    if (doc.documentElement.classList.contains('dblite-solo-dealing')) return;
    // Close a cancelled response before it can displace the newer viewer. If the player reopened the same pile, its list is wanted.
    const closed = closedLists.get(w.viewing);
    if (closed && samePlayScope(closed.scope) && Date.now() - closed.at < 6000) {
      closedLists.delete(w.viewing);
      if (listAsked?.title === w.viewing) listAsked = null;
      if (viewer?.title !== w.viewing) {
        listClosing = { title: w.viewing, at: Date.now() };
        try {
          w.exitViewing?.();
          if (viewer?.seen && !w.viewing) {
            const restoring = viewer, spec = VIEWERS[restoring.key], first = viewerPile(w)[0];
            restoring.seen = false; restoring.since = Date.now();
            if (spec.fn) w[spec.fn]?.();
            else if (spec.own && first) w.viewMaterials?.(first);
            else if (first) w.cardMenuClicked?.(first, spec.play);
            if (w.viewing === restoring.title) restoring.seen = true;
          }
        } catch (error) { warn(error); }
        return;
      }
    }
    // A list DuelingBook opened another way (its menus, a key) shows in this view too.
    if (!viewer && shownView && w.viewing) {
      const key = Object.keys(VIEWERS).find(k => k !== 'opp-extra' && VIEWERS[k].title === w.viewing);
      if (key) viewer = { key, title: w.viewing, since: Date.now(), seen: true, animated: false };
    }
    if (!viewer) return;
    if (viewer.key === 'materials' && viewer.seen && !viewerPile(w).length) { closeViewer(false); return; }
    if (w.viewing === viewer.title) viewer.seen = true;
    else if (viewer.seen || Date.now() - viewer.since > 6000) { if (!viewer.seen) toast('DuelingBook did not open that list.'); viewer = null; return; }
    // A fanned pile that emptied closes (its layer would otherwise take every tap on the board).
    if (viewer.key !== 'me-deck' && !viewerPile(w).length) closeViewer(false);
  }
  // The listed cards as this player may see them (the same rules for the grid and the fan).
  function pileViews(pile) {
    return pile.map((card, i) => {
      const mine = data(card, 'owner') === G.player1 || data(card, 'controller') === G.player1;
      return cardView(card, { slot: `v${i}`, seen: canSee(card), mine: mine && canSee(card) });
    }).filter(Boolean);
  }
  // The DuelingBook look's list window moves by its title bar and has an opacity of its own (user, 2026-11-28), both kept in this browser.
  let dbView = { dx: 0, dy: 0, alpha: 0.75 };
  try { const v = JSON.parse(localStorage.getItem('spellspeed-dblook-view') || 'null'); if (v && typeof v === 'object') dbView = { dx: Number(v.dx) || 0, dy: Number(v.dy) || 0, alpha: Math.min(1, Math.max(0.3, Number(v.alpha) || 1)) }; } catch {}
  let moving = null;
  // The offset as shown: the title bar stays at least 60 px inside the window, whatever window the offset was saved in (Codex review #5).
  function viewAt(box = shell?.stage?.querySelector('.od-viewer')) {
    const r = box?.getBoundingClientRect(), t = (parseFloat(box?.style.translate) || 0), u = parseFloat(String(box?.style.translate || '').split(' ')[1]) || 0;
    if (!r?.width) return [dbView.dx, dbView.dy];
    const left = r.left - t, top = r.top - u;
    return [Math.round(Math.max(60 - left - r.width, Math.min(innerWidth - 60 - left, dbView.dx))), Math.round(Math.max(-top, Math.min(innerHeight - 30 - top, dbView.dy)))];
  }
  const saveView = () => { try { localStorage.setItem('spellspeed-dblook-view', JSON.stringify(dbView)); } catch {} };
  function opacityControl(box) {
    const alpha = el('input', 'od-alpha'); alpha.type = 'range'; alpha.min = '30'; alpha.max = '100'; alpha.step = '5'; alpha.value = String(Math.round(dbView.alpha * 100));
    alpha.title = 'Opacity'; alpha.setAttribute('aria-label', 'List opacity');
    alpha.addEventListener('input', () => { dbView.alpha = Number(alpha.value) / 100; box.style.setProperty('--od-alpha', String(dbView.alpha)); });
    alpha.addEventListener('change', saveView);
    box.style.setProperty('--od-alpha', String(dbView.alpha));
    return alpha;
  }
  function dbViewControls(box, head, close) {
    head.title = 'Drag to move; double-click to put it back';
    head.addEventListener('dblclick', event => { if (event.target.closest('button,input')) return; dbView.dx = dbView.dy = 0; box.style.translate = ''; saveView(); });
    head.addEventListener('pointerdown', event => {
      if (event.button || event.target.closest('button,input') || moving != null) return;
      event.preventDefault();
      moving = event.pointerId;
      const x0 = event.clientX - dbView.dx, y0 = event.clientY - dbView.dy;
      head.setPointerCapture?.(event.pointerId);
      const move = e => { if (e.pointerId !== moving) return; dbView.dx = Math.round(e.clientX - x0); dbView.dy = Math.round(e.clientY - y0); const [dx, dy] = viewAt(box); box.style.translate = `${dx}px ${dy}px`; };
      const up = e => { if (e.pointerId !== moving) return; moving = null; for (const type of ['pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) head.removeEventListener(type, type === 'pointermove' ? move : up); [dbView.dx, dbView.dy] = viewAt(box); saveView(); };
      head.addEventListener('pointermove', move); for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) head.addEventListener(type, up);
    });
  }
  function viewerPanel(lay) {
    const spec = VIEWERS[viewer.key], pile = list(spec.pile(G)), open = G.viewing === viewer.title;
    // The look's own list (opacity, moving title bar: lay.listW) is another panel (audit A #13: kept from the Spellspeed look).
    const panel = keep(`panel:${viewer.key}`, [lay.mode, lay.db, !!lay.listW], () => {
      const box = el('div', 'od-viewer'); box.dataset.viewer = viewer.key;
      const head = el('div', 'od-viewer-head'), hint = el('span', 'od-hint', 'Opening\u2026');
      head.append(el('span', 't')); if (lay.db) head.append(...(sortable(viewer.key) ? [sortSwitch()] : []), fanSwitch());
      const close = btn('Close', () => closeViewer()); close.dataset.act = 'close-viewer'; head.append(hint, pileActionsButton(), close);
      head.insertBefore(opacityControl(box), head.querySelector('[data-act=list-look]')?.nextSibling || close);
      if (lay.listW) dbViewControls(box, head, close);
      box.append(head, el('div', 'od-viewer-grid'));
      return box;
    });
    if (lay.listW) { const [dx, dy] = viewAt(); styled(panel, 'translate', dx || dy ? `${dx}px ${dy}px` : ''); styled(panel, '--od-alpha', String(dbView.alpha)); }
    // The DuelingBook look titles it as DuelingBook does ("Viewing Deck").
    word(panel.querySelector('.t'), root?.dataset.look === 'db' ? `Viewing ${VIEWERS[viewer.key]?.title || viewLabel(viewer.key)}` : `${viewLabel(viewer.key)} \u00b7 ${pile.length}`); hide(panel.querySelector('.od-hint'), open);
    hide(panel.querySelector('[data-act="pile-actions"]'), !viewerPileActions().length);
    lay.viewerW = lay.listW || Math.max(48, Math.round(lay.cw * 1.05));
    // The grid stands where the fan would (in DuelingBook's layout over the field's columns), with the fan's card size, and scrolls
    // inside (a player's trial, 2026-11-27: the Extra Deck's grid covered the whole screen). The fan's sizes as arcFan() computes them.
    // Not on a phone (lay.db is false there), where the grid is the only look.
    const dbBox = lay.db && !lay.listW ? (() => {
      const fieldW = lay.field ? lay.field[1] - lay.field[0] : 0, W = Math.max(Math.min(320, fieldW || 320), Math.min(fieldW || lay.stageW - 16, (lay.field && fieldW ? fieldW : lay.boardW + 120) * arcSize));
      const H = Math.min(lay.stageH - 8, (lay.peekH + lay.ch * 2 + lay.gap * 3) * arcSize), rows = Math.max(1, Math.min(4, Math.ceil(pile.length / 16))), room = H - 36 - 34;
      const h = Math.min(Math.round(lay.ch * 1.15 * arcSize), Math.floor(rows > 1 ? room / (1 + (rows - 1) * 0.62) : room));
      return { left: lay.field ? lay.field[0] : Math.round((lay.stageW - W) / 2), width: Math.round(W), top: lay.listTop || 0, height: Math.max(160, Math.round(H)), w: Math.max(40, Math.round(h / RATIO)) };
    })() : null;
    if (dbBox) lay.viewerW = dbBox.w;
    mark(panel, 'dbgrid', !!dbBox);
    for (const [key, to] of [['left', dbBox ? `${dbBox.left}px` : ''], ['top', dbBox ? `${dbBox.top}px` : ''], ['width', dbBox ? `${dbBox.width}px` : ''], ['height', dbBox ? `${dbBox.height}px` : '']]) styled(panel, key, to);
    styled(panel, '--vw', `${lay.viewerW}px`);
    const sortGrid = panel.querySelector('[data-act="list-sort"]'); if (sortGrid) word(sortGrid, sortLabel());
    let views = listViews(pile, open, open ? null : fanGuess(viewer.key));
    // Sorted as the fan is (Sort in its header), not on a phone (no Sort there).
    if (lay.db && sortable(viewer.key) && fanSort === 'type') views = [...views].sort(fanOrder);
    mark(panel, 'empty', !views.length);
    const grid = panel.querySelector('.od-viewer-grid');
    // The native-look grid is eight across and shows part of its third row. Other grids use a
    // conservative upper bound from their layout, including the partially visible last row.
    const columns = Math.max(1, Math.floor((dbBox?.width || lay.stageW) / lay.viewerW));
    const rows = Math.ceil((dbBox?.height || lay.stageH) / (lay.viewerW * 86 / 59));
    let first = 0, end = views.length;
    if (viewer.key === 'me-deck') {
      end = lay.listW ? 24 : columns * rows;
      const scroll = grid.scrollTop;
      if (scroll > 0) {
        // Sorting or resizing an open grid keeps its scroll position. Read its tracks once before building.
        const css = getComputedStyle(grid), across = css.gridTemplateColumns.split(' ').length;
        const pitch = parseFloat(css.gridAutoRows) + parseFloat(css.rowGap), height = grid.clientHeight;
        if (pitch > 0 && height > 0) {
          const y = Math.max(0, scroll - (parseFloat(css.paddingTop) || 0));
          first = across * Math.floor(y / pitch);
          end = across * Math.ceil((y + height) / pitch);
        } else end = views.length;
      }
    }
    const nodes = listCards(views, [table, 'grid'], lay, first, end);
    // The fan places its cards by hand (the same elements): those places go when they come into the grid.
    for (const node of nodes) { const had = styles.get(node); if (had) for (const key of FAN_PLACE) if (had.get(key)) styled(node, key, ''); }
    setChildren(grid, nodes); warmList(nodes);
    fillGrid(grid, nodes);
    return panel;
  }
  function finishListFace(node) {
    const build = pendingFaces.get(node);
    if (build) { pendingFaces.delete(node); build(node); }
  }
  function fillGrid(grid, nodes) {
    const pending = nodes.filter(node => pendingFaces.has(node)), mine = viewer;
    grid.onscroll = null;
    if (!pending.length) return;
    const confirmed = G.viewing === mine.title, player = G.player1, duel = G.duelId;
    const current = () => viewer === mine && G.duelId === duel && G.player1 === player && (G.viewing === mine.title) === confirmed && shownView && grid.isConnected && grid.onscroll === onScroll;
    const onScroll = () => {
      if (!current()) return;
      const bounds = grid.getBoundingClientRect();
      // Read the newly exposed rows together, before installing any fronts.
      const visible = pending.filter(node => {
        if (!pendingFaces.has(node)) return false;
        const box = node.getBoundingClientRect();
        return box.bottom > bounds.top && box.top < bounds.bottom;
      });
      withBoard(() => visible.forEach(finishListFace));
    };
    grid.onscroll = onScroll;
    let at = 0;
    const idle = fn => window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 200 }) : setTimeout(fn, 16);
    const slice = deadline => {
      if (!current()) return;
      withBoard(() => {
        const end = performance.now() + Math.min(6, deadline?.timeRemaining() ?? 6);
        for (let n = 0; at < pending.length && n < 4 && (!n || performance.now() < end); n++) finishListFace(pending[at++]);
      });
      if (at < pending.length) idle(slice); else grid.onscroll = null;
    };
    idle(slice);
  }
  function viewerPile(w = G) { return viewer ? list(VIEWERS[viewer.key]?.pile(w)) : []; }
  // ---------- The sorted fan: rows of overlapping cards over the opponent's half, so your zones and hand stay free to drop on ----------
  let listLook = 'fan';
  const FAN_PLACE = ['left', 'top', 'width', 'height', 'rotate', 'zIndex'];
  try { if (localStorage.getItem('dblite-own-list') === 'grid') listLook = 'grid'; } catch {}
  // The DuelingBook look opens DuelingBook's own list by default (user, 2026-11-27: "a list like old DuelingBook's"); the fan stays a choice.
  let dbList = 'grid';
  try { if (localStorage.getItem('dblite-own-list-db') === 'fan') dbList = 'fan'; } catch {}
  const fanNow = () => (root?.dataset.look === 'db' ? dbList : listLook) === 'fan';
  const arcShown = () => !!viewer && !!lastLay?.db && fanNow();
  function fanSwitch() {
    const b = btn(fanNow() ? 'Grid' : 'Fan', () => { const next = fanNow() ? 'grid' : 'fan'; if (root?.dataset.look === 'db') { dbList = next; try { localStorage.setItem('dblite-own-list-db', next); } catch {} } else { listLook = next; try { localStorage.setItem('dblite-own-list', next); } catch {} } redraw(true); });
    b.dataset.act = 'list-look'; return b;
  }
  // The fan of your Deck and Extra Deck: by type (Monsters, Spells, Traps, then kind, Level and name) or as in the pile (DuelingBook's
  // own order); a player's trial, 2026-11-27. Kept in this browser.
  let fanSort = 'type';
  try { if (localStorage.getItem('spellspeed-fan-sort') === 'pile') fanSort = 'pile'; } catch {}
  function sortSwitch() {
    const b = btn(sortLabel(), () => { fanSort = fanSort === 'type' ? 'pile' : 'type'; try { localStorage.setItem('spellspeed-fan-sort', fanSort); } catch {} lastSig = ''; redraw(true); });
    b.dataset.act = 'list-sort'; b.title = 'Click: by type, or in the pile’s own order'; return b;
  }
  // The order shown now, as a choice (the player, 2026-11-27).
  const sortLabel = () => `Sort: ${fanSort === 'type' ? 'By type' : 'As in pile'} ▾`;
  const sortable = key => key === 'me-deck' || key === 'me-extra';
  const FAN_KINDS = ['Monster', 'Spell', 'Trap'], FAN_COLOURS = ['Normal', 'Effect', 'Ritual', 'Fusion', 'Synchro', 'Xyz', 'Link'];
  const fanOrder = (a, b) => FAN_KINDS.indexOf(a.kind) - FAN_KINDS.indexOf(b.kind) || FAN_COLOURS.indexOf(a.color) - FAN_COLOURS.indexOf(b.color) || b.level - a.level || a.name.localeCompare(b.name) || Number(a.id) - Number(b.id);
  // Your Deck before DuelingBook's answer: every card you own in this duel as of the last time you looked, minus those now
  // elsewhere. Sorted, so it says nothing about the order; only when the count matches exactly, and it takes no clicks.
  let deckSeen = null;
  const ownNames = cards => cards.filter(card => data(card, 'owner') === G.player1 && !['Token', 'Fusion', 'Synchro', 'Xyz', 'Link'].includes(fdata(card, 'monster_color'))).map(nameOf);
  const outside = () => ownNames(allCards(G).filter(card => { const at = locate(card); return at && !(at.who === 'me' && at.zone === 'Deck'); }));
  function noteDeck() {
    if (G.viewing !== 'Deck' || viewer?.key !== 'me-deck') return;
    const main = list(G.player1?.main_arr), names = main.map(nameOf);
    if (!main.length || names.some(name => !name)) return;
    const fronts = new Map();
    for (const card of main) fronts.set(nameOf(card), cardView(card, { seen: true, mine: true }));
    deckSeen = { duel: G.duelId, names: [...names, ...outside()], views: new Map([...(deckSeen?.duel === G.duelId ? deckSeen.views : []), ...fronts]) };
    rememberDeck(deckSeen.names); rememberPile('main', deckSeen.names);
  }
  // The list of a deck you played before, kept in this browser and recognised by its Extra Deck, so your Deck opens at
  // once the first time too. Only a first picture: DuelingBook's own list takes its place a moment later.
  const DECKS_KEY = 'dblite-own-decks';
  const savedDecks = () => { try { const all = JSON.parse(localStorage.getItem(DECKS_KEY) || '[]'); return Array.isArray(all) ? all.filter(d => d && typeof d.key === 'string' && Array.isArray(d.names)) : []; } catch { return []; } };
  function extraKey() {
    const names = allCards(G).filter(card => data(card, 'owner') === G.player1 && (['Fusion', 'Synchro', 'Xyz', 'Link'].includes(fdata(card, 'monster_color')))).map(nameOf).filter(Boolean).sort();
    return names.length ? names.join('|') : '';
  }
  function rememberDeck(names) {
    const key = extraKey(), sorted = [...names].sort();
    if (!key || names.some(name => !name)) return;
    const all = savedDecks(), old = all.find(d => d.key === key);
    if (old && old.names.join('|') === sorted.join('|') && all[0] === old) return;
    try { localStorage.setItem(DECKS_KEY, JSON.stringify([{ key, names: sorted }, ...all.filter(d => d.key !== key)].slice(0, 8))); } catch {}
  }
  function viewOfName(name) {
    const c = cardCatalog().names.get(refKey(name));
    return c ? { id: null, key: null, prev: [], slot: 'v', mine: true, faceDown: false, back: '', def: false, known: true, name: c.name, art: '', kind: String(c.card_type || ''), atk: c.atk ?? '', defv: c.def ?? '', level: Number(c.level) || 0, materials: 0, mats: [], counters: 0, color: String(c.monster_color || ''), link: !!c.is_link } : null;
  }
  // The list that fits: its names, and what is left of it once the cards seen elsewhere are taken out.
  function deckTry() {
    const seen = deckSeen?.duel === G.duelId ? deckSeen : null;
    const tries = seen ? [seen.names] : Number(window.games) > 1 ? [] : [savedDecks().find(d => d.key === extraKey())?.names, savedPiles()[deckName()]?.main];
    for (const names of tries) {
      if (!Array.isArray(names)) continue;
      const left = [...names]; let fits = true;
      for (const name of outside()) { const i = left.indexOf(name); if (i >= 0) left.splice(i, 1); else if (name) fits = false; }
      if (!fits || left.length !== list(G.player1?.main_arr).length) continue;
      const views = left.map(name => seen?.views.get(name) || viewOfName(name));
      if (views.every(Boolean)) return { names, views };
    }
    return null;
  }
  const deckGuess = () => deckTry()?.views.map((view, i) => ({ ...view, guess: i })) || null;
  // Your Extra Deck as of the last time it was open with this deck (its name), as the Deck's list: a first picture only.
  const PILES_KEY = 'dblite-own-piles', deckName = () => { try { return String(window.DBLiteDeckName?.() || ''); } catch { return ''; } };
  const savedPiles = () => { try { const all = JSON.parse(localStorage.getItem(PILES_KEY) || '{}'); return all && typeof all === 'object' ? all : {}; } catch { return {}; } };
  function rememberPile(kind, names) {
    const deck = deckName(), all = savedPiles();
    if (!deck || !names.length || names.some(name => !name)) return;
    const sorted = [...names].sort(), old = all[deck]?.[kind];
    if (old && old.join('|') === sorted.join('|')) return;
    const next = { [deck]: { ...all[deck], [kind]: sorted }, ...Object.fromEntries(Object.entries(all).filter(([key]) => key !== deck).slice(0, 7)) };
    try { localStorage.setItem(PILES_KEY, JSON.stringify(next)); } catch {}
  }
  let extraSeen = null;
  function noteExtra() {
    const names = list(G.player1?.extra_arr).map(nameOf);
    if (G.viewing !== 'Extra Deck' || viewer?.key !== 'me-extra' || !names.length || names.some(name => !name)) return;
    if (!extraSeen || extraSeen.duel !== G.duelId || extraSeen.names.length < names.length) { extraSeen = { duel: G.duelId, names }; rememberPile('extra', names); }
  }
  function extraGuess() {
    const pile = list(G.player1?.extra_arr), names = Number(window.games) > 1 && extraSeen?.duel !== G.duelId ? null : savedPiles()[deckName()]?.extra;
    if (!Array.isArray(names) || names.length !== pile.length) return null;
    const views = names.map(viewOfName);
    return views.every(Boolean) ? views.map((view, i) => ({ ...view, guess: i })) : null;
  }
  const listGuess = key => (RP ? null : key === 'me-deck' ? deckGuess() : key === 'me-extra' ? extraGuess() : null);
  // The cards of an open list. DuelingBook fills them in a moment after it opens: until each of yours has its face, what was
  // shown before stays, or nothing (never a row of sleeves turning over).
  // The fan in the pile's own order shows no guessed list first: a guess is sorted by name, and the cards would change places when
  // DuelingBook's list comes.
  const fanGuess = key => (fanSort === 'pile' && sortable(key) && lastLay?.db ? null : listGuess(key));
  function listViews(pile, open, guess) {
    if (guess) return viewer.lastViews = guess;
    const views = pileViews(pile), own = !RP && /^me-/.test(viewer.key), ready = !own || views.every(v => v.known || v.faceDown && viewer.key === 'me-banished');
    if (ready) return viewer.lastViews = views;
    const waited = open ? Date.now() - (viewer.openAt ||= Date.now()) : 0;
    awaitList(pile, waited < 1500 ? 50 : 250);
    if (waited < 1500) { const before = viewer.lastViews?.length === pile.length ? viewer.lastViews : null; return fanGuess(viewer.key) || before || []; }
    return views;
  }
  // Looks again whether the list's cards have come, and draws only once something has (it used to draw everything every 50 ms).
  function awaitList(pile, ms) {
    const mine = viewer, filled = () => list(VIEWERS[mine.key]?.pile(G)).reduce((n, card) => n + (fdata(card, 'initialized') !== false && nameOf(card) ? 1 : 0), 0), at = `${filled()}|${G.viewing}`;
    if (mine.poll) return;
    const look = () => {
      mine.poll = 0;
      if (viewer !== mine) return;
      const late = mine.openAt && Date.now() - mine.openAt >= 1500;
      if (`${filled()}|${G.viewing}` !== at || late && !mine.late) { mine.late = late; lastSig = ''; schedule(); }
      else if (Date.now() - mine.since < 20000) mine.poll = setTimeout(look, late ? 250 : ms);
    };
    mine.poll = setTimeout(look, ms);
  }
  // The pictures of your own cards, loaded when the duel starts, so a list never waits for them.
  let warmedDuel = null, warmedHand = new WeakSet(), pictureRun = 0;
  // The pictures of the deck this duel or Solo is played with, as the Deck Constructor last showed it (constructor.js keeps them by deck
  // name): loaded and decoded when it starts, a few at a time while the page is idle and never in its first frames, at low priority, so a
  // card drawn shows its face at once (M'boss review of trial 2: a first draw waited 70-170 ms for its picture). The deck: the Solo's, else
  // DuelingBook's duel deck (default_deck); again if that name changes (a Solo's own is known a moment after it starts).
  let deckPicturesFor = '';
  function warmDeckPictures() {
    const name = deckName(), key = `${G.duelId}|${name}`;
    if (!name || deckPicturesFor === key) return;
    deckPicturesFor = key;
    // DuelingBook's own list of the deck (its deckData, there once the deck was loaded: the Deck Constructor, the default deck), then the
    // pictures the Deck Constructor showed for it (constructor.js).
    const own = (Array.isArray(window.decks) ? window.decks : []).find(d => d?.data === name && d.deckData)?.deckData || (window.deck?.data === name ? window.deck.deckData : null);
    const ids = own && typeof own === 'object' ? [...list(own.main), ...list(own.extra)].map(c => Number(c?.id)).filter(id => id > 0) : [];
    let kept = []; try { kept = JSON.parse(localStorage.getItem('spellspeed-deck-pictures') || '{}')?.[name] || []; } catch {}
    const all = [...new Set([...ids.map(id => `${IMG}low-res/${id}.jpg`), ...(Array.isArray(kept) ? kept : [])])];
    const todo = all.filter(src => typeof src === 'string' && src.startsWith('https://images.duelingbook.com/') && !pics.has(src)).slice(0, 120);
    if (!todo.length && !ids.length && !list(kept).length) return;
    const idle = fn => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 60));
    const run = pictureRun;
    let at = 0, textures = false;
    const slice = () => {
      if (pictureRun !== run || deckPicturesFor !== key) return;
      // First the card textures its kinds of card need (frames, attribute and Spell/Trap icons: a first draw waited 104 ms for
      // card/counter.webp), read from one DuelingBook front per kind of card.
      if (!textures) { textures = true; try { for (const src of deckTextures(ids, kept)) warmPicture(src); } catch (error) { warn(error); } }
      for (let n = 0; n < 8 && at < todo.length; n++, at++) warmPicture(todo[at]);
      if (at < todo.length) idle(slice);
    };
    setTimeout(() => idle(slice), 250);
  }
  // DuelingBook's card textures (images.duelingbook.com/card/…) for the deck's kinds of card: one front made per kind (type, frame,
  // attribute, Spell/Trap property, Pendulum, Link), its pictures under card/ kept. The deck's cards by id (its list) or by the id in a
  // kept picture's address (low-res/<id>.jpg).
  function deckTextures(ids, kept) {
    if (typeof window.newCardFront !== 'function') return [];
    const byId = new Map(list(window.Cards).map(c => [Number(c?.id), c])), seen = new Set(), out = new Set();
    const all = [...ids, ...list(kept).map(src => Number(/\/low-res\/(\d+)\.jpg$/.exec(String(src))?.[1]))].filter(id => id > 0);
    for (const id of all) {
      const record = byId.get(id); if (!record) continue;
      const kind = JSON.stringify([record.card_type, record.monster_color, record.attribute, record.type, record.pendulum, record.is_link, record.ability]);
      if (seen.has(kind) || seen.size >= 24) continue;
      seen.add(kind);
      const front = window.newCardFront(); front.initializeFromData({ ...record });
      for (const img of front[0]?.querySelectorAll?.('img') || []) { const src = img.getAttribute('src') || ''; if (/^https:\/\/images\.duelingbook\.com\/card\//.test(src) && !/blank\.|loading\./.test(src)) out.add(src); }
    }
    return [...out];
  }
  function warmPicture(src) {
    const safe = window.DBLiteRules?.pageImage(src) || '';
    if (!safe || pics.has(src)) return;
    const img = new Image(); img.decoding = 'async'; try { img.fetchPriority = 'low'; } catch {}
    keepPic(src, { img, ready: true }); img.src = safe; img.decode?.().catch(() => {});
  }
  function warmOwn() {
    if (window.DBLiteCast?.warm) for (const card of list(G.player1?.hand_arr)) { if (!card?.[0] || warmedHand.has(card[0])) continue; const info = actorInfo(card); if (!info?.name) continue; warmedHand.add(card[0]); try { window.DBLiteCast.warm(info, () => { const now = actorInfo(card); return !!now?.name && now.key === info.key && now.art === info.art; }); } catch (error) { warn(error); } }
    if (!RP && !watching()) warmDeckPictures();
    if (RP || warmedDuel === G.duelId || typeof window.newCardFront !== 'function' || watching()) return;
    const kept = savedPiles()[deckName()]; if (!kept) return;
    warmedDuel = G.duelId;
    const run = pictureRun;
    const names = [...new Set([...(kept.extra || []), ...(kept.main || [])])], idle = () => new Promise(done => (window.requestIdleCallback ? window.requestIdleCallback(done, { timeout: 2000 }) : setTimeout(done, 80)));
    // The artworks first, all at once (pictures only, no work on the page): a card drawn early showed its sleeve 30-170 ms more while
    // its artwork came, the fronts below being made one idle moment at a time (up to 2 s each on a busy computer; M'boss review of trial 2).
    for (const name of names) { const record = cardCatalog().names.get(refKey(name)); if (Number(record?.id) > 0) pic(`${IMG}low-res/${Number(record.id)}.jpg`); }
    (async () => {
      for (const name of names) {
        const record = cardCatalog().names.get(refKey(name)); if (!record) continue;
        await idle(); if (pictureRun !== run || warmedDuel !== G.duelId) return;
        try { const f = window.newCardFront(); f.initializeFromData({ ...record }); await Promise.all([...f[0].querySelectorAll('img')].map(img => img.getAttribute('src') || '').filter(src => src && !/blank\.|loading\.gif/.test(src)).concat(Number(record.id) > 0 ? `${IMG}low-res/${Number(record.id)}.jpg` : []).map(pic)); } catch (error) { warn(error); }
      }
    })();
  }
  // The faces of your Deck and Extra Deck lists, made in idle time once the duel is shown (8 a slice): the first opening of the
  // Deck then reuses them instead of copying about 40 fronts at once (long tasks of 89 and 107 ms seen at 1600 and 2560 px).
  let warmedLists = null;
  function warmLists() {
    if (RP || watching() || !lastLay?.db || warmedLists === `${G.duelId}|${liveGame}` || typeof window.newCardFront !== 'function') return;
    // Your own Deck and Extra Deck only (DuelingBook gives you their fronts; nothing of it goes in the page before you open them):
    // the guessed lists drawn while DuelingBook opens its list, then that list's own copies. Their width is set again when shown.
    const run = pictureRun, mine = warmedLists = `${G.duelId}|${liveGame}`, w = lastLay.viewerW || Math.round(lastLay.cw * 1.15) || 80;
    const own = [...list(G.player1?.main_arr), ...list(G.player1?.extra_arr)].map(card => ({ id: data(card, 'id') })).filter(v => v.id != null);
    let guessed = []; try { guessed = [...(deckGuess() || []), ...(extraGuess() || [])].filter(v => v?.name); } catch (error) { warn(error); }
    const cards = [...guessed, ...own];
    const idle = fn => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 3000 }) : setTimeout(fn, 120));
    let at = 0;
    const slice = deadline => {
      if (pictureRun !== run || warmedLists !== mine || !shownView) return;
      const until = performance.now() + Math.min(8, deadline?.timeRemaining?.() ?? 8);
      for (let n = 0; at < cards.length && (n < 1 || n < 8 && performance.now() < until); at++, n++) {
        const item = cards[at];
        try { if (item.guess != null) { if (nameOf(findCard(item.id)) === item.name) faceCopy(item, w, `guess${item.guess}`); else { const record = cardCatalog().names.get(refKey(item.name)); if (record) catalogFront(record); } } else faceCopy(item, w, 'viewer', true); } catch (error) { warn(error); }
      }
      if (at < cards.length) idle(slice);
    };
    idle(slice);
  }
  // A press on a card of a list that is still opening counts: it is taken up by the same card as soon as the list is open.
  let earlyPress = null;
  function pressEarly(event) {
    const node = event.target.closest?.('.od-arc.wait .od-card');
    if (!node || event.button) return;
    earlyPress = { name: node.getAttribute('aria-label'), x: event.clientX, y: event.clientY, viewer, up: false, pointerType: event.pointerType, pointerId: event.pointerId, at: Date.now() };
    const up = () => { if (earlyPress) earlyPress.up = true; window.removeEventListener('pointerup', up, true); };
    window.addEventListener('pointerup', up, true);
  }
  function takeEarlyPress() {
    const p = earlyPress;
    if (!p) return;
    if (p.viewer !== viewer || Date.now() - p.at > 2500) { earlyPress = null; return; }
    const box = shell.stage.querySelector('.od-arc:not(.wait)');
    if (!box || !viewer || G.viewing !== viewer.title) return;
    if (busy(G)) { setTimeout(takeEarlyPress, 40); return; }
    earlyPress = null;
    const at = n => { const r = n.getBoundingClientRect(); return Math.hypot(r.left + r.width / 2 - p.x, r.top + r.height / 2 - p.y); };
    const node = [...box.querySelectorAll('.od-card')].filter(n => n.getAttribute('aria-label') === p.name).sort((a, b) => at(a) - at(b))[0];
    if (!node) return;
    if (p.up) tapCard(node, touchLike(p)); else onPointerDown({ target: node, button: 0, clientX: p.x, clientY: p.y, pointerType: p.pointerType, pointerId: p.pointerId });
  }
  // The fan's own place: dragged by its bar, kept for the next lists.
  let arcAt = [0, 0];
  try { const at = JSON.parse(localStorage.getItem('dblite-own-fan-at') || 'null'); if (Array.isArray(at) && at.every(Number.isFinite)) arcAt = at; } catch {}
  let arcSize = 1;
  try { const n = Number(localStorage.getItem('dblite-own-fan-size')); if (n >= 0.5 && n <= 2) arcSize = n; } catch {}
  function setArcSize(n) {
    const size = Math.round(Math.max(0.5, Math.min(2, n)) * 50) / 50;
    if (size === arcSize) return;
    arcSize = size; try { localStorage.setItem('dblite-own-fan-size', String(size)); } catch {}
    redraw(true);
  }
  // The corner of the fan, dragged: the fan and its cards grow or shrink together.
  function sizeArc(event) {
    if (event.button) return;
    event.preventDefault(); event.stopPropagation();
    const b = event.currentTarget.parentElement.getBoundingClientRect(), cx = b.left + b.width / 2, start = arcSize, from = Math.max(40, event.clientX - cx);
    let queued = 0;
    const on = e => {
      if (e.pointerId !== event.pointerId) return;
      if (e.type === 'pointermove') { const n = start * Math.max(40, e.clientX - cx) / from; if (!queued) queued = requestAnimationFrame(() => { queued = 0; setArcSize(n); }); return; }
      for (const type of ['pointermove', 'pointerup', 'pointercancel']) window.removeEventListener(type, on);
    };
    for (const type of ['pointermove', 'pointerup', 'pointercancel']) window.addEventListener(type, on);
  }
  function moveArc(event) {
    if (event.button || event.target.closest('button,input')) return;
    event.preventDefault(); event.stopPropagation();
    const box = event.currentTarget.parentElement, [x0, y0] = arcAt, s = shell.stage.getBoundingClientRect(), b = box.getBoundingClientRect();
    const go = eachFrame(e => {
      const dx = Math.max(s.left - b.left - b.width / 2, Math.min(s.right - b.right + b.width / 2, e.clientX - event.clientX)), dy = Math.max(s.top - b.top, Math.min(s.bottom - b.top - 60, e.clientY - event.clientY));
      arcAt = [Math.round(x0 + dx), Math.round(y0 + dy)];
      styled(box, '--ax', `${arcAt[0]}px`); styled(box, '--ay', `${arcAt[1]}px`);
    });
    const on = e => {
      if (e.type === 'blur') { for (const type of ['pointermove', 'pointerup', 'pointercancel', 'blur']) window.removeEventListener(type, on); return; }
      if (e.pointerId !== event.pointerId) return;
      go(e);
      if (e.type === 'pointermove') return;
      go.flush();
      for (const type of ['pointermove', 'pointerup', 'pointercancel', 'blur']) window.removeEventListener(type, on);
      try { localStorage.setItem('dblite-own-fan-at', JSON.stringify(arcAt)); } catch {}
    };
    for (const type of ['pointermove', 'pointerup', 'pointercancel', 'blur']) window.addEventListener(type, on);
  }
  function arcFan(lay) {
    const spec = VIEWERS[viewer.key], pile = viewerPile(), open = G.viewing === viewer.title, sorted = viewer.key === 'me-deck' || viewer.key === 'me-extra';
    if (open) { noteDeck(); noteExtra(); }
    const guess = !open ? fanGuess(viewer.key) : null;
    let views = listViews(pile, open, guess);
    if (sorted && fanSort === 'type') views = [...views].sort(fanOrder);
    const H = Math.min(lay.stageH - 8, (lay.peekH + lay.ch * 2 + lay.gap * 3) * arcSize), fieldW = lay.field ? lay.field[1] - lay.field[0] : 0, W = Math.max(Math.min(320, fieldW || 320), Math.min(fieldW || lay.stageW - 16, (lay.db && fieldW ? fieldW : lay.boardW + 120) * arcSize)), boxLeft = lay.field ? Math.round((lay.field[0] + lay.field[1] - W) / 2) : null, inSpace = !!root.dataset.space, rows = Math.max(1, Math.min(4, Math.ceil(views.length / 16)));
    const head = 36, room = H - head - 34, h = Math.min(Math.round(lay.ch * 1.15 * arcSize), Math.floor(rows > 1 ? room / (1 + (rows - 1) * 0.62) : room)), w = Math.round(h / RATIO), per = Math.ceil(views.length / rows) || 1;
    lay.viewerW = w;
    const layer = keep(`arc:${viewer.key}`, [], () => {
      const box = el('div', 'od-arc'); box.dataset.viewer = viewer.key;
      const bar = el('div', 'od-arc-head'); bar.append(el('span', 't'), el('span', 'od-hint', 'Opening\u2026'));
      const close = btn('\u00d7', () => closeViewer(), 'od-x'); close.dataset.act = 'close-viewer'; close.title = 'Close';
      bar.title = 'Drag to move. Space: see through.';
      bar.addEventListener('pointerdown', moveArc);
      const grip = el('span', 'od-arc-grip'); grip.title = 'Drag to resize. Double click: usual size.'; grip.addEventListener('pointerdown', sizeArc); grip.addEventListener('dblclick', event => { event.stopPropagation(); setArcSize(1); });
      bar.append(...(sorted ? [sortSwitch()] : []), fanSwitch(), opacityControl(box), pileActionsButton(), close); box.append(bar, grip);
      return box;
    });
    const sortB = layer.querySelector('[data-act="list-sort"]'); if (sortB) word(sortB, sortLabel());
    const said = `${viewLabel(viewer.key)} \u00b7 ${pile.length}`;
    if (layer.getAttribute('aria-label') !== said) layer.setAttribute('aria-label', said);
    word(layer.querySelector('.t'), said); hide(layer.querySelector('.od-hint'), open || views.length); mark(layer, 'wait', !open);
    hide(layer.querySelector('[data-act="pile-actions"]'), !viewerPileActions().length);
    // No card yet (DuelingBook answers the Deck in about a second): the list is not shown at all, never as an empty dark panel; its pile
    // stays outlined meanwhile.
    mark(layer, 'empty', !views.length);
    styled(layer, 'left', boxLeft == null ? '' : `${Math.round(boxLeft + W / 2)}px`);
    // DuelingBook's layout: from the top of its screen (centred in a tall window); a drag saved in another window stays on this one
    // (Codex review #5).
    const boxH = Math.min(H, Math.round(head + 4 + (rows - 1) * h * 0.62 + h + 34)), top0 = lay.listTop || 0;
    if (lay.listTop != null) arcAt = [arcAt[0], Math.max(-top0, Math.min(arcAt[1], Math.round(innerHeight - top0 - boxH)))];
    styled(layer, 'top', lay.listTop != null ? `${top0}px` : '');
    for (const [key, to] of [['width', `${W}px`], ['height', `${boxH}px`], ['--ax', `${arcAt[0]}px`], ['--ay', `${arcAt[1]}px`], ['--fw', `${w}px`], ['--fh', `${h}px`]]) styled(layer, key, to);
    const nodes = listCards(views, [table, 'fan'], lay); warmList(nodes);
    nodes.forEach((node, i) => {
      const row = Math.floor(i / per), n = row === rows - 1 ? views.length - per * (rows - 1) : per, k = i - row * per;
      const inset = Math.ceil(h * 0.09) + 10, step = n > 1 ? Math.min(w + 4, (W - w - inset * 2) / (n - 1)) : 0, start = (W - (n - 1) * step - w) / 2, t = n > 1 ? k / (n - 1) - 0.5 : 0;
      for (const [key, to] of [['left', `${Math.round(start + k * step)}px`], ['top', `${Math.round(head + 4 + row * h * 0.62 + t * t * 22)}px`], ['width', `${w}px`], ['height', `${h}px`], ['rotate', `${(t * 8).toFixed(2)}deg`], ['zIndex', String(row * 100 + k + 1)]]) styled(node, key, to);
    });
    setChildren(layer, [layer.firstElementChild, layer.children[1], ...nodes]);
    if (open) setTimeout(takeEarlyPress, 0);
    viewer.born ||= Date.now();
    // The cards came after the list (DuelingBook's answer, pictures still loading): they stand in their places at once, each behind
    // its plate until its picture is there, instead of flying out half drawn or waiting unseen.
    if (!viewer.animated && views.length && !RP && (Date.now() - viewer.born > 180 || !!layer.querySelector('.face.loading'))) viewer.animated = true;
    if (inSpace) {
      const at = [arcAt.join(), W, layer.style.height, lay.stageW, lay.stageH].join();
      if (viewer.notchAt !== at) {
        viewer.notchAt = at;
        const p = spotNode(viewer.key)?.getBoundingClientRect(), s = shell.stage.getBoundingClientRect(), left = s.left + (s.width - W) / 2 + arcAt[0], foot = s.top + arcAt[1] + parseFloat(layer.style.height);
        styled(layer, '--notch', p && p.top + p.height / 2 > foot ? `${Math.round(Math.max(20, Math.min(W - 20, p.left + p.width / 2 - left)))}px` : '-99px');
      }
    }
    if (!viewer.animated && views.length) {
      viewer.animated = true;
      // The list comes in whole, its cards in their places (user, 2026-11-26): its panel never shows empty while cards fly out of the pile
      // (traced live: 3 frames of a dark empty panel, then the cards).
      if (!reduced()) layer.animate?.([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: M.t2, easing: M.out });
    }
    return layer;
  }
  // ---------- Turn panel, top line, bottom bar ----------
  function playerBlock(s, who) {
    const node = el('div', `od-pl ${who}`);
    node.append(el('span', 'nm', s?.name || (who === 'me' ? 'You' : 'Opponent')));
    if (who === 'me' && !watching()) {
      const lp = btn(String(s?.lp ?? ''), (event, b) => lpPad(b), 'od-lpbtn');
      lp.dataset.act = 'lp'; lp.title = 'Change your Life Points'; node.append(lp);
    } else node.append(el('b', 'lp', String(s?.lp ?? '')));
    if (who === 'opp' && s) node.append(el('span', 'hc', `${s.hand.length} in hand`));
    return node;
  }
  // As on DuelingBook's own screen: after a turn ends the phase is blank and its phase buttons are unbound; Solo has no
  // End turn at all (sent anyway, it leaves Solo with no phase and no way on: seen live 2026-11-24).
  // DuelingBook's own M1 button tells when the phase is still blank (a tag turn's deck swap: buttons on before the phase).
  const phaseBound = () => { try { const m1 = doc.getElementById('m1'); return !!(m1 && window.$?._data?.(m1, 'events')?.click); } catch { return false; } };
  const canPhase = snap => !watching() && snap.turn.mine && (!!snap.turn.phase || phaseBound());
  const canEnd = snap => canPhase(snap) && !snap.solo;
  function phaseButtons(snap, cls = 'od-phases') {
    const row = el('div', cls);
    for (const [code, , title] of PHASES) {
      const b = btn(code, () => phase(code)); b.dataset.phase = code; b.title = title;
      const off = !canPhase(snap);
      // A disabled button takes no right-click: on a desktop it only looks off, its click does nothing.
      if (lastLay?.db) { b.setAttribute('aria-disabled', String(off)); b.classList.toggle('dim', off); b.title = `${title} (right-click: announce)`; b.addEventListener('contextmenu', event => { event.preventDefault(); event.stopPropagation(); closeLayer(); announcePhase(code); }); }
      else b.disabled = off;
      if (snap.turn.phase === code) b.classList.add('on');
      row.append(b);
    }
    return row;
  }
  // Spellspeed's phase announcements (right-click on a phase), word for word.
  function announcePhase(code) {
    const title = PHASES.find(([c]) => c === code)?.[2];
    if (!title || !G.duelist || typeof window.Send !== 'function') return;
    const t = snapshot().turn, message = !t.mine ? `in ${title}` : t.phase === code ? `End of ${title}` : `${title} ?`;
    try { window.Send({ action: 'Duel', play: 'Duel message', message, html: 0 }); } catch (error) { warn(error); }
  }
  function turnButton(snap) {
    if (snap.turn.start) { const b = btn('Start turn', () => call('startTurnE')); b.dataset.act = 'start'; return b; }
    const b = btn('End turn', () => endTurn()); b.dataset.act = 'end'; b.disabled = !canEnd(snap); if (snap.solo) b.title = 'Solo has no End turn'; return b;
  }
  function okButton(snap) {
    const b = btn('OK', null); b.dataset.act = 'ok'; b.title = 'OK (hold: keep going)';
    if (snap.me.good) b.classList.add('on');
    let timer = 0, held = false;
    b.addEventListener('pointerdown', () => { held = false; clearTimeout(timer); timer = setTimeout(() => { held = true; holdOk(); }, 450); });
    for (const type of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(type, () => clearTimeout(timer));
    b.addEventListener('click', event => { event.stopPropagation(); if (held) { held = false; return; } if (call('allGoodE', { button: 0 })) signalNow('ok'); });
    return b;
  }
  function holdOk() {
    if (typeof window.Send !== 'function' || !G.duelist) return;
    try { window.Send({ action: 'Duel', play: 'Good', long: true }); } catch (error) { warn(error); }
  }
  // Feel experiment "signalnow": Thinking and OK light on the press; DuelingBook's echo (about 100 ms later) keeps them lit, else they
  // go out after 1.5 s.
  let signalAhead = null;
  // Its time over, the board is drawn again (the signature does not hold it: audit A #8), and a timer clears only its own press.
  function signalNow(kind) { if (!feel('signalnow')) return; const mine = signalAhead = { kind, until: Date.now() + 1500 }; setTimeout(() => { if (signalAhead !== mine) return; signalAhead = null; lastSig = ''; schedule(); }, 1550); redraw(true); }
  const signalShown = snap => snap.me.signal || (signalAhead && Date.now() < signalAhead.until ? signalAhead.kind : '');
  function thinkButton(label = 'Thinking') { const b = btn(label, () => { if (call('thinkingE')) signalNow('think'); }); b.dataset.act = 'think'; return b; }
  // The same button opens and closes its menu.
  let moreLayer = null;
  function moreButton() { const b = btn('More', (event, node) => { if (layer && layer === moreLayer) { closeLayer(); return; } moreMenu(node); moreLayer = layer; }); b.dataset.act = 'more'; return b; }
  function turnText(snap) { return snap.turn.n ? `Turn ${snap.turn.n}${snap.turn.name ? ` \u00b7 ${snap.turn.name}` : ''}` : 'Before the first turn'; }
  // ---------- The board's middle row: turn, phase medallion, OK / Think / End turn ----------
  function turnCell(snap) {
    const t = snap.turn;
    return keep('turncell', [t.n, t.mine, t.name, watching()], () => {
    const node = el('div', `od-cell od-util od-tcell ${t.n ? (t.mine ? 'me' : 'opp') : ''}`.trim());
    node.dataset.act = 'turn-info';
    node.append(el('span', 'tn', t.n ? `Turn ${t.n}` : 'Turn \u2014'), el('span', 'tw', t.n ? (watching() ? t.name || '' : t.mine ? 'You' : 'Opponent') : ''));
    node.title = turnText(snap);
    return node;
    });
  }
  // The play the medallion's "\u203a" makes: the next phase on your turn (End turn after EP), Start turn when offered.
  function nextStep(snap) {
    const t = snap.turn;
    if (t.start) return { label: '\u203a', title: 'Start turn', run: () => call('startTurnE') };
    if (!t.mine) return null;
    const index = PHASES.findIndex(([code]) => code === t.phase);
    if (t.phase === 'EP' && !canEnd(snap)) return null;
    if (t.phase === 'EP') return { label: 'End', title: 'End turn', end: true, run: () => endTurn() };
    // No phase yet (and no Start turn offered): nothing to move to.
    if (index < 0) return null;
    const [code, , title] = PHASES[index + 1];
    return { label: '\u203a', title, run: () => phase(code) };
  }
  function medalCell(snap) {
    const t = { ...snap.turn, phase: phaseShown(snap.turn) };
    return keep('medal', [t.n, t.phase, t.mine, t.start, snap.solo, watching(), !!lastLay?.db, flat(), t.phase ? '' : phaseBound()], () => {
    const cell = el('div', 'od-cell od-util od-mcell');
    const active = t.mine || t.start;
    const medal = el('div', `od-medal${active ? '' : ' off'}`); medal.dataset.act = 'phase-medallion';
    const entry = PHASES.find(([code]) => code === t.phase);
    medal.setAttribute('role', 'button'); medal.tabIndex = 0;
    medal.title = active ? 'Phases' : 'Phases change on your turn';
    medal.setAttribute('aria-label', `${entry ? entry[2] : 'No phase'}. ${medal.title}`);
    medal.append(el('span', 'code', entry ? entry[0] : '\u2014'), el('span', 'pn', entry ? entry[2] : t.start ? 'Start turn' : ''));
    const open = event => { event.stopPropagation(); if (watching()) return; if (!active && !lastLay?.db) { toast('Phases change on your turn.'); return; } phasePicker(medal); };
    medal.addEventListener('click', open);
    medal.addEventListener('keydown', event => { if (event.target !== medal) return; if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(event); } });
    const step = nextStep(snap);
    const next = btn(step ? step.label : '\u203a', () => { const now = watching() ? null : nextStep(snapshot()); if (now) now.run(); }, `od-next${step?.end ? ' end' : ''}`);
    next.dataset.act = 'next-phase'; next.title = step ? step.title : 'Next phase';
    next.disabled = !step || watching();
    if (!lastLay?.db) { if (!flat()) medal.append(next); }
    else { medal.title = 'Click: choose a phase. Right-click: announce this one.'; medal.addEventListener('contextmenu', event => { event.preventDefault(); event.stopPropagation(); if (entry && !watching()) announcePhase(entry[0]); }); if (watching()) medal.title = entry ? entry[2] : ''; }
    cell.append(medal);
    return cell;
    });
  }
  // Base: one row of equal buttons, the same on every size.
  function actionButtons(snap, phone) {
    const think = thinkButton('Think'), ok = okButton(snap), turn = turnButton(snap);
    if (phone) { turn.textContent = snap.turn.start ? 'Start' : 'End'; turn.title = snap.turn.start ? 'Start turn' : 'End turn'; }
    return [think, ok, turn];
  }
  // DuelingBook's own pictures for these (from its page), or the same sign as text.
  const EMOJI = { ok: ['#good_btn img', '\u{1F44D}'], keep: ['#good_btn img', '\u{1F44D}'], think: ['#think_btn img', '\u{1F914}'], die: ['#die_btn img', '⚅'],
    coin: ['#coin_btn img', '◎'], token: ['#duel .token_btn img', '❖'], counter: ['#counter_btn img', '◉'] };
  const emojiUrl = kind => { const src = doc.querySelector(EMOJI[kind][0])?.getAttribute('src') || ''; return src && !/blank\./.test(src) ? src : ''; };
  function emoji(kind) {
    const img = el('img', 'od-em'); img.alt = ''; img.draggable = false;
    const url = emojiUrl(kind);
    return url && setImg(img, url) ? img : el('span', 'od-em', EMOJI[kind][1]);
  }
  // The pile the opponent is looking at (their "Viewing …" line), as a spot on our board.
  const LOOKS = { Deck: 'opp-deck', 'Extra Deck': 'opp-extra', Graveyard: 'opp-grave', Banished: 'opp-banished', "Opponent's Graveyard": 'me-grave', "Opponent's Banished": 'me-banished', "Opponent's Extra Deck": 'me-extra', "Opponent's Deck": 'me-deck', "Opponent's Hand": 'me-hand' };
  function lookedAt(snap) {
    const out = []; out.by = {};
    const read = (status, flip) => {
      const text = String(status || '').replace(/^Viewing /, '');
      const key = text === status ? '' : Object.keys(LOOKS).sort((a, b) => b.length - a.length).find(name => text.startsWith(name));
      if (!key) return;
      const spot = flip ? LOOKS[key].replace(/^(me|opp)/, who => (who === 'me' ? 'opp' : 'me')) : LOOKS[key];
      out.push(spot); out.by[spot] = flip ? 'me' : 'opp';
    };
    read(snap.opp?.status, false);
    if (watching()) read(snap.me?.status, true);
    return out;
  }
  const SIGNALS = { think: 'Thinking…', ok: 'OK', keep: 'Keep going' };
  // Die, coin, token and counter, and the Life Points box, where DuelingBook has them.
  const emptyCell = () => keep('notools', [], () => { const none = el('div', 'od-cell od-util'); none.dataset.act = 'empty'; return none; });
  function toolCell() {
    return keep('tools', [...['die', 'coin', 'token', 'counter'].map(emojiUrl), coinRest?.side, coinRest?.at], () => {
      const cell = el('div', 'od-cell od-util od-tools'), grid = el('div', 'grid');
      for (const [key, title, run] of [['die', 'Roll a die', () => call('dieE')], ['coin', 'Flip a coin', () => call('coinE')],
        ['token', 'Summon a token', () => tokenZones()], ['counter', 'Counter: drag it onto one of your face-up cards', () => toast('Drag the counter onto one of your face-up cards.')]]) {
        const b = btn('', run, 'od-ib'); b.dataset.act = key; b.title = title; b.setAttribute('aria-label', title);
        if (key === 'coin' && coinRest) {
          // The resting coin: its face, H or T on it; its line for 2.4 s, then on hover.
          const face = el('span', `od-coinface ${coinRest.side}`), src = doc.querySelector(`#coin .${coinRest.side}`)?.getAttribute('src') || `${IMG}coin_${coinRest.side}.webp`;
          if (!setBg(face, /blank\./.test(src) ? `${IMG}coin_${coinRest.side}.webp` : src)) face.textContent = coinRest.side[0].toUpperCase();
          face.append(el('b', '', coinRest.side === 'heads' ? 'H' : 'T')); b.append(face); b.dataset.res = coinRest.side; b.title = `${coinRest.said} (click: flip again)`;
          const said = el('span', 'od-coinlbl', coinRest.said); if (Date.now() - coinRest.at < 2400) { said.classList.add('fresh'); setTimeout(() => said.classList.remove('fresh'), Math.max(0, 2400 - (Date.now() - coinRest.at))); } b.append(said);
        } else b.append(emoji(key));
        if (key === 'counter') b.addEventListener('pointerdown', counterDrag);
        if (key === 'token') { b.title = 'Summon a token (right-click: choose its picture)'; b.addEventListener('contextmenu', event => { event.preventDefault(); event.stopPropagation(); tokenPicker(); }); }
        grid.append(b);
      }
      cell.append(grid);
      return cell;
    });
  }
  // Both players' Life Points, large, between the Extra Monster Zones. Yours opens the pad.
  function lifeCell(snap) {
    const { me, opp } = snap;
    return keep('life', [me.lp, opp?.lp, snap.turn.n, snap.turn.mine, watching()], () => {
      const cell = el('div', 'od-cell od-util od-life');
      const line = (s, who) => {
        const own = who === 'me' && !watching(), value = own ? btn(String(s?.lp ?? ''), (event, b) => lpPad(b), `lp me od-lpbtn`) : el('b', `lp ${who}`, String(s?.lp ?? ''));
        if (own) { value.dataset.act = 'lp'; value.title = 'Change your Life Points'; } else value.title = `${s?.name || 'Opponent'}'s Life Points`;
        return value;
      };
      const mid = el('span', `mid${snap.turn.mine ? ' me' : ' opp'}`, snap.turn.n ? `Turn ${snap.turn.n}` : ''); mid.title = turnText(snap);
      cell.append(line(opp, 'opp'), mid, line(me, 'me'));
      return cell;
    });
  }
  // Right of the hand, under your Deck: Think, OK, End turn (DuelingBook's place and pictures).
  // Right of the hand: Thinking and OK as the tiles they were before the polish round (DuelingBook's 🤔 and 👍; player, 2026-11-26:
  // the glyphs at the avatar could not be found, and the old icons were to be kept), Shuffle under them.
  function actionGroup(snap, lay) {
    const lit = signalShown(snap);
    return keep('actions', [lay.mode, lit, !!snap.me.good, emojiUrl('ok'), emojiUrl('think')], () => {
      const box = el('div', 'od-actions'), row = el('div', 'od-row');
      const think = thinkButton(''), ok = okButton(snap);
      think.title = 'Thinking'; think.setAttribute('aria-label', 'Thinking'); think.append(emoji('think'));
      ok.textContent = ''; ok.setAttribute('aria-label', 'OK'); ok.append(emoji('ok'));
      think.classList.toggle('on', lit === 'think'); ok.classList.toggle('on', !!snap.me.good || lit === 'ok');
      const shuffle = btn('Shuffle', () => { call('shuffleHandE'); }); shuffle.dataset.act = 'shuffle'; shuffle.title = 'Shuffle your hand';
      const show = btn('Show hand', () => call('showHandE')); show.dataset.act = 'show'; show.title = 'Show your hand';
      row.append(think, ok); box.append(row, shuffle, show);
      return box;
    });
  }
  // Your own order of the hand (or a timed hold, keepShownOrder), kept by DuelingBook's card elements (ids change): only how this view draws it.
  function orderedHand(views) {
    const nodes = list(G.player1?.hand_arr).map(card => card?.[0]);
    const rule = shownRule();
    if (!rule.length || nodes.length !== views.length) return views;
    const rank = i => { const at = rule.indexOf(nodes[i]); return at < 0 ? 1000 + i : at; };
    return views.map((v, i) => [rank(i), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  }
  const nodeOf = id => list(G.player1?.hand_arr).find(card => String(data(card, 'id')) === String(id))?.[0];
  function sortHand() {
    const kinds = ['Monster', 'Spell', 'Trap'];
    handOrder = [...list(G.player1?.hand_arr)].sort((a, b) => kinds.indexOf(fdata(a, 'card_type')) - kinds.indexOf(fdata(b, 'card_type')) || nameOf(a).localeCompare(nameOf(b))).map(card => card[0]);
    redraw(true);
  }
  // Every hand card to its slot. `gap`: a slot left open for the card being dragged over the hand or on its way to it.
  let handGap = null, handFrom = new Map(), handSeen = new Set(), turning = new Map(); // turning: card key -> shown in place (its sleeve was up)
  function heldAway(node) {
    for (const c of carried.values()) if (c.from === 'me:Hand' && String(keyOf(c.card)) === node.dataset.key?.slice(1)) return true;
    return false;
  }
  function fanDrop(index, count, height) {
    const k = index - (count - 1) / 2;
    return Math.round(Math.min(height * 0.06, k * k * 0.9));
  }
  function handSlotTop(index, count, lay) {
    // The row keeps its original height when fitHand shrinks the cards.
    const lift = lay.handLift || 0;
    return lift + (flat() ? 0 : fanDrop(index, count, lay.handH + lift));
  }
  // The DuelingBook look places the hand by DuelingBook's own rule (db-layout.js).
  function handSlots(count, lay) {
    if (lay.slots) return lay.slots(count);
    const { step, start } = handSteps(count, lay.handW, Math.max(lay.handW, lay.handSpan ?? lay.handRoom), lay.gap);
    return Array.from({ length: count }, (_, i) => ({ x: (lay.handStart || 0) + start + i * step, row: 0 }));
  }
  function handGapNow() {
    if (handGap != null) return handGap;
    if (drawsAt.length && drawsAt[0].duel === G.duelId && drawsAt[0].game === liveGame && Date.now() < drawsAt[0].until) return drawsAt[0].at;
    const c = [...carried.values()].find(item => item.handAt != null && placeOf(item.card) !== 'me:Hand');
    return c ? c.handAt : null;
  }
  function placeHand(hand, lay) {
    const away = drag?.source?.from === 'hand_arr' ? String(drag.id) : null;
    const cards = [...hand.querySelectorAll(':scope>.od-card')], here = cards.filter(node => node.dataset.cardId !== away && !heldAway(node)), gap = handGapNow();
    // Every card still to come has its slot, not only the next one: none of them moves on when one arrives.
    const open = gap == null ? 0 : handGap == null && drawsAt.length ? drawsAt.length : 1, slots = handSlots(here.length + open, lay);
    const at = i => slots[gap != null && i >= gap ? i + open : i] || { x: 0 };
    here.forEach((node, i) => {
      const slot = at(i), lean = node.style.getPropertyValue('--r'), top = (Number(node.dataset.top) || 0) + (lay.handLift || 0);
      const to = `translate(${RP && lay.slots ? slot.x : Math.round(slot.x)}px,${top}px)${lean ? ` rotate(${lean})` : ''}`;
      if (styled(node, 'transform', to)) touched++;
      // Its depth is its place in the fan (--od-z: the 3D table's tilt writes its own --z on the card under the pointer, which took this
      // one's place and sent the hovered card under all the others); its strip of the fan, where the next card does not lie over it,
      // is where it is hovered (CSS above).
      const strip = Math.max(1, Math.min(lay.handW || 0, i + 1 < here.length ? Math.round(at(i + 1).x) - Math.round(slot.x) : Infinity) || lay.handW || 1);
      // Its band reaches down to the next card's top where that one sits lower in the curved fan (there the card is seen whole).
      const m = Math.max(2, Math.min(6, Math.round(strip / 4))), left = i ? m : 0, right = i + 1 < here.length ? m : 0, below = i + 1 < here.length ? Math.max(0, (Number(here[i + 1].dataset.top) || 0) - (Number(node.dataset.top) || 0)) : 0;
      styled(node, 'zIndex', String(i + 1)); styled(node, '--od-z', String(i + 1)); styled(node, '--od-hl', `${left}px`); styled(node, '--od-hw', `${strip + left + right}px`); styled(node, '--od-hb', `${below}px`); tag(node, 'x', Math.round(slot.x));
    });
    if (here.length !== cards.length) for (const node of cards) if (!here.includes(node)) styled(node, 'zIndex', '0');
    if (handGap == null) drawsAt.forEach((d, i) => {
      const index = gap + i, slot = slots[index];
      if (!d.node || !slot) return;
      const origin = lay.handAt || lay.handOrigin;
      if (origin && d.geo) rebaseDraw(d, lay, origin);
      styled(d.node, 'translate', `${Math.round(slot.x)}px ${handSlotTop(index, slots.length, lay)}px`);
    });
    return slots;
  }
  // A waiting draw's sleeve after a new layout (a resize): the new hand's corner and card size; its flight, if still on, ends in its slot
  // (audit A #14: it kept the old window's place and size, only its slot followed).
  function rebaseDraw(d, lay, origin) {
    const w = lay.handW, h = lay.handH, left = Math.round(origin.left), top = Math.round(origin.top);
    if (d.geo.left === left && d.geo.top === top && d.geo.w === w && d.geo.h === h) return;
    try { d.geo.run?.cancel?.(); } catch {}
    Object.assign(d.node.style, { left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${h}px` });
    d.geo = { ...d.geo, left, top, w, h, dx: 0, dy: 0, from: 1, to: 1, run: null };
  }
  function handIndexAt(x, lay = lastLay, b = shell.stage.querySelector('.od-hand').getBoundingClientRect()) {
    const hand = shell.stage.querySelector('.od-hand'), away = drag?.source?.from === 'hand_arr' ? String(drag.id) : null;
    const count = [...hand.querySelectorAll(':scope>.od-card')].filter(node => node.dataset.cardId !== away && !heldAway(node)).length;
    const centres = handSlots(count + 1, lay).map(slot => b.left + slot.x + lay.handW / 2);
    let best = 0;
    centres.forEach((c, i) => { if (Math.abs(c - x) < Math.abs(centres[best] - x)) best = i; });
    return best;
  }
  function setHandGap(at) {
    if (handGap === at) return;
    handGap = at;
    const hand = shell?.stage?.querySelector('.od-hand');
    if (hand && lastLay?.db) placeHand(hand, lastLay);
  }
  // The same element for the same card while it is in the hand: its id or face may change, its place on screen does not jump.
  function keepHand(key, v, room, lay) { return keepCard(key, v, 'hand', room, lay); }
  const PASSING = ['arriving', 'sent', 'sp-tip', 'linked'];
  // A drawn card turning over is not built again before its turn ends: DuelingBook touches the card's front as it draws it, and building
  // the card again half way took its sleeve and its turn away, so its plate showed until the face's pictures came (trial 2, 2026-11-28:
  // the face shown late after a draw; traced: the turn cut 28-35 ms after the answer). It is built after its turn if it still needs it.
  const turnLater = new WeakSet();
  function keepCard(key, v, where, room, lay, offscreen = false) {
    const front = v.guess == null ? frontOf(v) : 0, sig = JSON.stringify([{ ...v, id: 0, prev: 0, slot: 0 }, room, front]), old = keptNodes.get(key), list = where === 'viewer';
    let node = old?.node;
    const later = !!node && old.sig !== sig && turnEnds.has(node) && v.id != null && old.name === v.name;
    if (later) turnLater.add(node);
    let sleeved = false;
    if (!node) { node = cardNode(v, lay, where, offscreen); touched++; }
    else if (old.sig !== sig && !later) {
      touched++;
      // A hand card shown as its back that now shows its face (DuelingBook named a drawn card only a moment after drawing it) keeps its back
      // as a sleeve until its face's pictures are there (M'boss smoke of try-all2: a loading plate for ~80 ms after the sleeve).
      sleeved = where === 'hand' && !node.querySelector(':scope>.face,:scope>.art') && !!v.known;
      const fresh = cardNode(v, lay, where, offscreen), keepOn = PASSING.filter(cls => node.classList.contains(cls)), same = node.getAttribute('aria-label') === fresh.getAttribute('aria-label');
      if (offscreen && pendingFaces.has(fresh)) pendingFaces.set(node, pendingFaces.get(fresh));
      else pendingFaces.delete(node);
      // The face it had stays under the new one until that is ready.
      const had = same && node.querySelector(':scope>.face:not(.loading):not(.old)'), next = fresh.querySelector(':scope>.face.loading');
      node.className = fresh.className; node.classList.add(...keepOn); node.style.backgroundImage = fresh.style.backgroundImage;
      if (fresh.classList.contains('sp-personal-back')) node.style.setProperty('--sp-original-back', fresh.style.backgroundImage);
      else node.style.removeProperty('--sp-original-back'); node.style.setProperty('--frame', fresh.style.getPropertyValue('--frame'));
      node.setAttribute('aria-label', fresh.getAttribute('aria-label') || ''); node.replaceChildren(...fresh.childNodes);
      if (had && next) {
        node.querySelector(':scope>.od-np')?.remove(); node.classList.remove('od-wait'); had.classList.add('old'); next.before(had);
        const drop = () => { if (!next.isConnected) had.remove(); else if (next.classList.contains('loading')) setTimeout(drop, 120); else setTimeout(() => had.remove(), 160); };
        setTimeout(drop, 120);
      }
      // A card that is no longer to be read keeps nothing of its identity (review #2).
      if (v.id == null) { delete node.dataset.cardId; node.removeAttribute('data-card-id'); }
      if (list && v.guess != null) tag(node, 'key', `guess${v.guess}`);
    }
    if (v.id != null && v.guess == null) { tag(node, 'cardId', v.id); tag(node, 'key', `${list ? 'v' : 'c'}${v.key ?? v.id}`); }
    if (!list) tag(node, 'slot', v.slot);
    if (sleeved && !turnEnds.has(node)) turnOver(node, speed(), true);
    nextKept.set(key, { sig: later ? old.sig : sig, node, name: v.name });
    return node;
  }
  // The cards of an open list, each by its name (the second copy of a name is its second): DuelingBook's answer, a card taken or
  // put back changes those cards only.
  function listCards(views, room, lay, first = 0, end = views.length) {
    const seen = new Map();
    return views.map((v, i) => {
      const base = v.known || v.guess != null ? `n:${v.name}` : 'hidden', n = (seen.get(base) || 0) + 1; seen.set(base, n);
      const visible = i >= first && i < end;
      const node = markCard(fit(keepCard(`list:${viewer.key}:${base}#${n}`, v, 'viewer', room, lay, !visible), lay.viewerW));
      if (visible) finishListFace(node);
      return node;
    });
  }
  // A card you put into the hand keeps the place you chose for it, whatever order DuelingBook gives it.
  // The card being drawn is shown at once, sleeve up, on its way to its place in the hand; DuelingBook's answer turns it over.
  let drawsAt = [], drewOnPress = 0;
  function expectDraw(at, from) {
    if (!lastLay?.db || !shell?.stage) return;
    const hand = shell.stage.querySelector('.od-hand'), count = hand?.querySelectorAll(':scope>.od-card').length ?? 0, waiting = drawsAt.length;
    const d = { at: Math.max(0, Math.min(at ?? count + waiting, count + waiting)), r: null, until: Infinity, had: new Set(list(G.player1?.hand_arr).map(c => c?.[0])), deck: new Set(list(G.player1?.main_arr).map(c => c?.[0])), duel: G.duelId, game: liveGame, sent: false, placed: at != null && at < count + waiting };
    drawsAt.push(d);
    if (!hand || reduced()) return;
    const deck = spotNode('me-deck');
    let start = from || (root.dataset.space && deck?.querySelector(':scope>.od-card') || deck)?.getBoundingClientRect();
    const total = count + waiting + 1, b = handBox(hand), slot = handSlots(total, lastLay)[d.at];
    if (!start?.width || !slot) return;
    start = startOf(start, lastLay.handW);
    const w = lastLay.handW, h = lastLay.handH, node = el('div', 'od-coming'), x = Math.round(b.left) + Math.round(slot.x);
    const top = Math.round(b.top), dySlot = handSlotTop(d.at, total, lastLay), y = top + dySlot;
    Object.assign(node.style, { left: `${Math.round(b.left)}px`, top: `${top}px`, width: `${w}px`, height: `${h}px` });
    styled(node, 'translate', `${Math.round(slot.x)}px ${dySlot}px`);
    personalBack(node, backOf(list(G.player1?.main_arr)[0])); root.append(node); d.node = node;
    const dx = start.left + start.width / 2 - x - w / 2, dy = start.top + start.height / 2 - y - h / 2, k = Math.min(start.width, start.height) / w;
    const run = node.animate?.([{ transform: `translate(${dx}px,${dy}px) scale(${k.toFixed(3)})` }, { transform: 'none' }], { duration: Math.min(300, travel(Math.hypot(dx, dy))) * (speed() || 1), easing: moveEase() });
    // Where it is drawn is worked out from these when DuelingBook answers, not read from the page (sleeveRect).
    d.geo = { left: Math.round(b.left), top, w, h, dx, dy, from: k, to: 1, run };
    placeHand(hand, lastLay);
  }
  // Where a flying copy (the draw's sleeve, a card on its way to the hand) is drawn now, from its own place and its flight's progress, with no
  // layout read: read in the redraw that builds the new card, it forced a layout of the whole page (fb5-draw, 2026-11-28: 12-16 ms in the
  // frame that first shows a drawn card's face). `geo`: its resting box (left/top plus its `translate`), the flight's start offset and scales.
  function flyingRect(node, geo) {
    if (!node || !geo) return null;
    const shift = String(node.style.translate || '').split(/\s+/).map(v => parseFloat(v) || 0);
    let p = 1;
    if (geo.run && geo.run.playState === 'running') { const t = geo.run.effect?.getComputedTiming?.(); if (t && typeof t.progress === 'number') p = t.progress; }
    const s = geo.from + (geo.to - geo.from) * p, cx = geo.left + (shift[0] || 0) + geo.w / 2 + geo.dx * (1 - p), cy = geo.top + (shift[1] || 0) + geo.h / 2 + geo.dy * (1 - p), w = geo.w * s, h = geo.h * s;
    return { left: cx - w / 2, top: cy - h / 2, width: w, height: h, right: cx + w / 2, bottom: cy + h / 2 };
  }
  // A draw the server did not answer: its card goes, and the hand closes (it stayed, and the next ones came farther and farther out).
  function dropDraw(d) {
    const i = drawsAt.indexOf(d);
    if (i < 0) return;
    drawsAt.splice(i, 1); d.node?.remove();
    for (const later of drawsAt) if (later.at > d.at) later.at--;
    const hand = shell?.stage?.querySelector('.od-hand');
    if (hand && lastLay?.db) placeHand(hand, lastLay);
  }
  function sentDraw(d) { d.sent = true; d.until = Date.now() + 3000; setTimeout(() => dropDraw(d), 3050); }
  function takeCarriedOrder() {
    for (const d of drawsAt) if (d.duel !== G.duelId || d.game !== liveGame || Date.now() >= d.until) d.node?.remove();
    drawsAt = drawsAt.filter(d => d.duel === G.duelId && d.game === liveGame && Date.now() < d.until);
    // Every card new in the hand: one drawn from your Deck (or a card not seen anywhere before) takes the first draw's place; one
    // that was elsewhere (back from the Graveyard, the field, banished) or that another play moved takes none, and no later draw
    // takes it for its own.
    while (drawsAt.length) {
      const d = drawsAt[0], fresh = list(G.player1?.hand_arr).filter(c => c?.[0] && !d.had.has(c[0]));
      if (!fresh.length) break;
      const drawn = c => { const was = wasAt.get(c[0]); return (d.deck.has(c[0]) || !was || was === 'me-deck') && !pendingNotes.some(n => n.play !== 'Draw card' && n.id != null && String(n.id) === String(data(c, 'id'))); };
      const card = fresh.find(drawn) || null;
      for (const c of fresh) if (!drawn(c)) for (const other of drawsAt) other.had.add(c[0]);
      if (!card) break;
      drawsAt.shift();
      for (const other of drawsAt) other.had.add(card[0]);
      // Dropped at a place in the hand: your own order; else it goes where DuelingBook puts it (last).
      if (d.placed) { const shown = orderedNodes().filter(node => node !== card[0]); shown.splice(Math.min(d.at, shown.length), 0, card[0]); handOrder = shown; }
      // Its sleeve gives way to its face where it is, landed or still on its way (it goes on to its slot with its face): the face whole by
      // the answer and a frame (M'boss review of trial 2; a turn of any length showed it later).
      if (d.node) { handFrom.set(`c${keyOf(card)}`, d.r || flyingRect(d.node, d.geo) || d.node.getBoundingClientRect()); turning.set(`c${keyOf(card)}`, true); d.node.remove(); }
    }
    for (const c of carried.values()) {
      if (c.handAt == null || placeOf(c.card) !== 'me:Hand') continue;
      const shown = orderedNodes().filter(node => node !== c.card[0]);
      shown.splice(Math.min(c.handAt, shown.length), 0, c.card[0]);
      handOrder = shown; c.handAt = null;
    }
  }
  // The rule (user, 2026-11-29): your hand shows DuelingBook's order. Two exceptions only:
  // - your own order: Sort hand, a drag that reorders the hand, a card dropped at a place in the hand (`handOrder`). Spellspeed never
  //   writes DuelingBook's hand_arr (its updateIDs without `prev` gives the server's ids by place, so a local order could send the wrong
  //   card); any DuelingBook shuffle (shuffleHand, shuffleHand2) or a new game clears it;
  // - a timed hold (`held`, HOLD ms, then DuelingBook's order): when DuelingBook numbers its hand anew in another order, or a card that
  //   left the hand a moment ago (a Reveal: DuelingBook takes it out, shows it, puts it back last) comes back, the cards shown stay put
  //   for that long, so a reorder DuelingBook takes back at once never shows; a lasting one is shown after it (duo.mjs, 2026-11-29: the
  //   view kept 2,1,3,4,5 for a whole duel against DuelingBook's 1,2,3,4,5).
  // DuelingBook's shuffle after a card came to the hand (shuffleHand: new ids, a new order) shows as the shuffle it is (hook below).
  const BACK_WITHIN = 4000, HOLD = 1200;
  let shownOrder = [], shownIds = new Map(), shuffledAt = 0, leftHand = new Map(), held = null, shownGame = ''; // leftHand: card element -> its place and when it left
  const gameKey = () => `${G.duelId}|${liveGame}`;
  const shownRule = () => handOrder.length ? handOrder : held && Date.now() < held.until ? held.order : [];
  function forgetShownOrder() { shownOrder = []; leftHand = new Map(); held = null; }
  // A new duel or game: nothing seen before counts (the last duel's hand, left a moment ago, put the deal's second card first).
  function newGameOrder() {
    if (shownGame === gameKey()) return;
    shownGame = gameKey(); handOrder = []; forgetShownOrder();
  }
  function keepShownOrder() {
    if (held && Date.now() >= held.until) held = null;
    if (handOrder.length || held || !shownOrder.length || Date.now() - shuffledAt < 1500) return;
    const cards = list(G.player1?.hand_arr).filter(card => card?.[0]), nodes = cards.map(card => card[0]), had = shownOrder.filter(node => nodes.includes(node));
    const back = nodes.filter(node => !had.includes(node) && Date.now() - (leftHand.get(node)?.at ?? -Infinity) < BACK_WITHIN);
    const now = nodes.filter(node => had.includes(node));
    const renumbered = cards.filter(card => shownIds.has(card[0]) && String(data(card, 'id')) !== shownIds.get(card[0])).length;
    const anew = had.length >= 2 && now.some((node, i) => node !== had[i]) && renumbered * 2 >= had.length;
    if (!back.length && !anew) return;
    const order = [...had];
    for (const node of back.sort((a, b) => leftHand.get(a).index - leftHand.get(b).index)) { order.splice(Math.min(leftHand.get(node).index, order.length), 0, node); leftHand.delete(node); }
    const kept = [...order, ...nodes.filter(node => !order.includes(node))];
    if (kept.every((node, i) => node === nodes[i])) return;
    held = { order: kept, until: Date.now() + HOLD };
    setTimeout(() => { try { if (shownView) redraw(true); } catch (error) { warn(error); } }, HOLD + 20);
  }
  function noteShownOrder() {
    const now = orderedNodes(), t = Date.now();
    shownOrder.forEach((node, i) => { if (node && !now.includes(node)) leftHand.set(node, { index: i, at: t }); });
    for (const [node, left] of leftHand) if (t - left.at > BACK_WITHIN) leftHand.delete(node);
    shownOrder = now; shownIds = new Map(list(G.player1?.hand_arr).filter(card => card?.[0]).map(card => [card[0], String(data(card, 'id'))]));
  }
  const orderedNodes = () => { const nodes = list(G.player1?.hand_arr).map(card => card?.[0]), rule = shownRule(), rank = node => { const i = rule.indexOf(node); return i < 0 ? 1000 + nodes.indexOf(node) : i; }; return rule.length ? [...nodes].sort((a, b) => rank(a) - rank(b)) : nodes; };
  let oppShown = -1, oppArrivals = [];
  function moveOppArrivals(before) {
    const nodes = oppArrivals.filter(node => node.isConnected); oppArrivals = [];
    const strip = shell.stage.querySelector('.od-opphand');
    if (!before || !strip || reduced()) return;
    const b = strip.getBoundingClientRect(), arr = list(G.player2?.hand_arr), all = [...strip.children];
    const starts = nodes.map(node => {
      const spot = wasAt.get(arr[all.indexOf(node)]?.[0]), from = handSource(before, spot && spot !== 'opp-hand' ? spot : 'opp-deck');
      if (!from) return null;
      const w = node.offsetWidth;
      return [node, startOf(from, w, before), node.style.translate, w, node.offsetHeight];
    }).filter(Boolean);
    for (const [node, from, , w, h] of starts) { node.style.transition = 'none'; node.style.translate = `${from.left + from.width / 2 - b.left - w / 2}px ${from.top + from.height / 2 - b.top - h / 2}px`; styled(node, 'zIndex', '90'); }
    if (!starts.length) return;
    void strip.offsetWidth;
    for (const [node, , to] of starts) { node.style.transition = ''; node.style.translate = to; setTimeout(() => styled(node, 'zIndex', String([...(node.parentElement?.children || [])].indexOf(node) + 1)), 330); }
  }
  // Where a card sets out from, when its pile is out of sight or shown far larger than a card (a 3D table moved or zoomed):
  // from just outside the field and near its own size, so a farther pile does not mean a wilder flight.
  function startOf(r, w, before = null) {
    const s = stageBox(before), x0 = r.left + r.width / 2, y0 = r.top + r.height / 2, size = Math.min(r.width, r.height);
    if (!s.width || !w || !size) return r;
    const k = Math.max(0.5, Math.min(1.35, size / w)) * w / size, x = Math.max(s.left - w, Math.min(s.right + w, x0)), y = Math.max(s.top - w, Math.min(s.bottom + w, y0));
    if (k === 1 && x === x0 && y === y0) return r;
    return { left: x - r.width * k / 2, top: y - r.height * k / 2, width: r.width * k, height: r.height * k, right: x + r.width * k / 2, bottom: y + r.height * k / 2 };
  }
  // The boxes a card's flight into the hand is worked out from, with no layout read in the redraw that builds the card (fb5-draw): the
  // DuelingBook look's stage is the page (db-layout.js: the view's box at the page's corner, as large as the window, its hand strip at
  // `handAt`); Spellspeed's look uses the boxes read before the build (measure(), which reads the page anyway), else reads them.
  function stageBox(before = null) {
    if (lastLay?.handAt && lastLay.stageW) return { left: 0, top: 0, right: lastLay.stageW, bottom: lastLay.stageH, width: lastLay.stageW, height: lastLay.stageH };
    return before?.get('stage')?.r || shell.stage.getBoundingClientRect();
  }
  function handBox(hand, before = null) { return lastLay?.handAt || lastLay?.handOrigin || before?.get('hand:me')?.r || hand.getBoundingClientRect(); }
  function handSource(before, spot) {
    const source = before.get(`spot:${spot}`);
    return source?.deckTop || source?.r;
  }
  // Cards that came into the hand glide in from where they were, over the others, and settle at their own depth. The flight is the card's
  // own animation (transform only) from where it set out to its place, with nothing read from the page: started by a CSS transition, it
  // needed the page laid out twice in the frame that first shows the card (its box, then a flush between start and end; fb5-draw, 2026-11-28).
  function handArrivals(before, cards) {
    const hand = shell.stage.querySelector('.od-hand');
    if (!hand) return;
    const b = handBox(hand, before), now = new Set(), starts = [], S = speed();
    for (const node of hand.querySelectorAll(':scope>.od-card')) {
      const key = node.dataset.key, card = cards.get(node.dataset.cardId), held = card && carried.get(card[0]);
      now.add(key);
      let from = handFrom.get(key) || null, drawn = false, piled = false;
      if (held && placeOf(card) !== held.from) { from = flyingRect(held.ghost, held.geo) || held.ghost.getBoundingClientRect(); held.ghost.remove(); carried.delete(card[0]); node.classList.remove('sent'); }
      else if (!from && before && !handSeen.has(key)) {
        const spot = card && wasAt.get(card[0]);
        drawn = !spot || spot === 'me-deck';
        from = before.get(`v${key.slice(1)}`)?.r || (spot && spot !== 'me-hand' && before.get(key)?.r) || null;
        if (!from) { piled = true; from = (spot && spot !== 'me-hand' && handSource(before, spot)) || handSource(before, 'me-deck') || null; }
      }
      const landed = turning.get(key);
      if (turning.delete(key)) drawn = true;
      if (from && S && !reduced()) starts.push([node, piled ? startOf(from, lastLay.handW, before) : from, drawn, landed === true]);
      // Our draw's sleeve gives way to the face in place whatever moves are shown (none when plays come close together, or with reduced
      // motion): its face never shows unloaded (M'boss smoke of try-all2: a loading plate after the sleeve).
      else if (landed === true || drawn) turnOver(node, S, true);
    }
    handSeen = now; handFrom = new Map();
    // DuelingBook's animations: their time by the way's length (DBM); Spellspeed's: 0.34 s, settling. None on a phone's layout (as before).
    const db = dbMotion(), still = root.dataset.mode === 'phone';
    for (const [node, from, drawn, landed] of starts) {
      const k = Math.min(from.width, from.height) / (lastLay.handW || 1), sx = from.left + from.width / 2 - b.left - lastLay.handW / 2, sy = from.top + from.height / 2 - b.top - lastLay.handH / 2;
      if (!still && typeof node.animate === 'function') {
        const ms = db ? Math.round(Math.max(60, Math.min(300, travel(Math.hypot(sx - (Number(node.dataset.x) || 0), sy))) * S * (RP?.pace < 1 ? RP.pace : 1))) : Math.round(340 * (RP?.pace < 1 ? RP.pace : 1));
        // From where it set out to its place in the fan: the end is the card's own transform (its slot), so a slot that changes on the way (another
        // card coming) is followed. The hand's own slide (a CSS transition on transform) would override the flight: off for this card meanwhile,
        // its hover lift and fade kept (the list keeps the rule's three places: transform, translate, opacity).
        node.classList.add('arriving'); node.style.transitionProperty = '--od-flying, translate, opacity';
        // The one keyframe is the start (offset 0); the end is the card's own transform. Without the offset a lone keyframe is the END: the
        // card flew from its slot back to where it came from, then jumped home (since c23786d; seen on a card from the opponent's field).
        const run = node.animate([{ transform: `translate(${sx}px,${sy}px) scale(${k.toFixed(3)})`, offset: 0 }], { duration: ms, easing: db ? M.out : 'cubic-bezier(.2,.85,.25,1)' });
        const done = () => { if (run && node.getAnimations?.().includes(run)) return; node.classList.remove('arriving'); node.style.removeProperty('transition-property'); };
        if (run?.finished) run.finished.then(done, done); else setTimeout(done, ms + 40);
      }
      if (drawn) turnOver(node, S, landed);
    }
  }
  // A drawn card shows its face as soon as DuelingBook says which card it is (trial 2, 2026-11-28: the face came late after a draw; M'boss:
  // the face whole by the answer and a frame). Its sleeve, held at its slot while DuelingBook answers, stays up only until the face's
  // pictures are decoded; the card's own plate is see-through meanwhile, so no frame is blank and its size never changes. The draw's
  // sleeve gives way to the face in place, at once (`inPlace`); a card drawn with no sleeve before it (DuelingBook's own draws) turns over
  // in TURN ms on its way from the Deck, the face showing from half way (polish #3 turned it in 160 ms).
  const TURN = 80;
  function turnOver(node, S, inPlace = false) {
    const card = node.dataset.cardId ? findCard(node.dataset.cardId) : null, back = el('div', 'od-turnback'), half = TURN / 2 * S;
    if (!card || (!inPlace && typeof node.animate !== 'function')) return;
    const late = latePics(node), ready = () => !node.querySelector(':scope>.face.loading'), giveUp = Date.now() + 1500;
    if (inPlace && !late.length && ready()) return; // its face is there: shown this frame
    if (data(card, 'owner') === G.player1) personalBack(back, backOf(card)); else setBg(back, backOf(card));
    node.append(back); node.classList.add('od-turn');
    const parts = [...node.children].filter(part => part !== back);
    if (!inPlace) for (const part of parts) part.style.rotate = 'y 90deg';
    let done = false;
    const end = () => {
      if (done) return; done = true; turnEnds.delete(node);
      for (const a of back.getAnimations?.() || []) a.cancel();
      back.remove(); node.classList.remove('od-turn');
      // In place, the face shows whole at once, not fading in over the plate (its own 0.12 s fade after loading showed as a placeholder).
      if (inPlace) for (const face of node.querySelectorAll(':scope>.face')) { face.style.transition = 'none'; setTimeout(() => { face.style.transition = ''; }, 200); }
      for (const part of parts) { part.style.rotate = ''; for (const a of part.getAnimations?.() || []) a.cancel(); }
      if (turnLater.delete(node)) { lastSig = ''; schedule(); } // built now, as it was not during its turn
    };
    turnEnds.set(node, end);
    let started = false, watching = null;
    const go = () => {
      if (done || started) return;
      // The face itself shown first (it is see-through until its pictures are decoded): the sleeve goes in the same task as the face's
      // `loading` (a class watch), so no frame has neither.
      const loading = node.isConnected && Date.now() < giveUp ? node.querySelector(':scope>.face.loading') : null;
      if (loading) {
        if (!watching && typeof MutationObserver === 'function') { watching = new MutationObserver(() => { if (!loading.classList.contains('loading') || !loading.isConnected) { watching.disconnect(); watching = null; go(); } }); watching.observe(loading, { attributes: true, attributeFilter: ['class'] }); }
        setTimeout(() => { watching?.disconnect(); watching = null; go(); }, Math.max(0, giveUp - Date.now()) + 10);
        return;
      }
      started = true;
      if (!node.isConnected || inPlace || !half) { end(); return; }
      back.animate([{ rotate: 'y 0deg' }, { rotate: 'y -90deg' }], { duration: half, easing: M.in, fill: 'forwards' });
      let last = null;
      for (const part of parts) last = part.animate([{ rotate: 'y 90deg' }, { rotate: 'y 0deg' }], { duration: half, delay: half, easing: M.out, fill: 'forwards' });
      if (last) last.onfinish = end;
      setTimeout(end, half * 2 + 160);
    };
    if (!late.length) { go(); return; }
    Promise.race([Promise.all(late.map(img => img.decode?.().catch(() => {}))), new Promise(ok => setTimeout(ok, 1500))]).then(go);
  }
  function reorderHand(id, at) {
    const node = nodeOf(id), shown = orderedNodes().filter(item => item !== node);
    if (!node) return;
    shown.splice(at, 0, node);
    handOrder = shown;
  }
  function handTools(snap, lay) {
    const appearance = ask(() => window.DBLiteAppearance?.on?.(), false) && window.DBLiteAppearance;
    const soloWatch = !!(snap.solo && !RP && !watching() && window.DBLiteWatch?.openSolo);
    const sheet = soloWatch || lay.place && ask(() => window.DBLiteWatch?.level?.(), '') === 'sheet';
    const watchOpen = !!sheet && ask(() => window.DBLiteWatch?.isOpen?.() ?? window.DBLiteWatch?.drawerOpen?.(), false);
    return keep('handtools', [lay.mode, watching(), !!appearance, !!sheet, soloWatch, canNewHand(), !!watchOpen], () => {
      const box = el('div', 'od-handtools');
      const launcher = appearance && ask(() => appearance.launcher(), null);
      const looks = launcher?.nodeType === 1 ? [launcher] : [];
      const add = (key, label, title, run) => { const b = btn(label, run); b.dataset.act = key; b.title = title; box.append(b); };
      // Opening the Watcher's drawer closes our menus: it would stand under them.
      const done = () => {
        if (sheet) {
          add('watcher', 'Watcher', watchOpen ? 'Close the Watcher' : 'Open the Watcher', () => { closeLayer(); if (soloWatch) window.DBLiteWatch.openSolo(); else window.DBLiteWatch.drawer(); });
          box.lastChild.setAttribute('aria-pressed', watchOpen ? 'true' : 'false');
        }
        if (launcher) { const status = el('span', 'od-power-status', 'Lighter effects on'); status.title = 'Open Customize to see why or restore full effects'; box.append(status); }
        return box;
      };
      if (RP) { const menu = moreButton(); menu.textContent = 'Menu'; menu.title = 'Menu'; box.append(menu, ...looks); return done(); }
      if (watching()) {
        const menu = moreButton(); menu.textContent = 'Menu'; menu.title = 'Menu';
        add('quit', 'Quit', 'Stop watching', quitDuelView);
        box.append(menu, ...looks); return done();
      }
      const more = moreButton(); more.textContent = 'Menu'; more.title = 'Menu'; box.append(more, ...looks);
      // Solo: a fresh hand from the same deck, beside Customize.
      if (canNewHand()) add('newhand', 'New hand', 'New hand: the same deck, shuffled, and a fresh opening hand', newHand);
      return done();
    });
  }
  // The opponent's signal on their side of the field, large for a moment, then over their hand for as long as it lasts (restored with
  // the field pop, the avatar mark, the words under the name and every log row: player, 2026-11-26, a signal must be very visible).
  function signalPill(snap, who) {
    const kind = (who === 'opp' ? snap.opp : snap.me)?.signal || '', name = (who === 'opp' ? snap.opp?.name : snap.me?.name) || 'Opponent';
    const view = kind ? '' : viewingText(snap, who);
    return keep(`signal:${who}`, [kind, name, view], () => {
      const box = el('div', `od-signal ${who}`); box.dataset.sig = kind || (view ? 'look' : ''); box.setAttribute('role', 'status'); box.hidden = !kind && !view;
      if (kind) box.append(emoji(kind), el('b', '', SIGNALS[kind]), el('span', 'nm', name));
      else if (view) box.append(el('span', 'od-eyeic', '\u{1F441}'), el('b', '', `${name} is viewing ${view}`));
      return box;
    });
  }
  // What a player is viewing (DuelingBook's "Viewing Graveyard" line), in words for the pill: "your Graveyard", "their Extra Deck".
  const VIEW_PILES = { deck: 'Deck', extra: 'Extra Deck', grave: 'Graveyard', banished: 'banished cards', hand: 'hand' };
  function viewingText(snap, who) {
    if (RP) return '';
    const looked = lookedAt(snap), spot = looked.find(key => looked.by[key] === who);
    if (!spot) return '';
    const [owner, pile] = spot.split('-'), what = VIEW_PILES[pile] || pile;
    const whose = owner === who ? 'their' : watching() ? `${(owner === 'me' ? snap.me?.name : snap.opp?.name) || 'the other player'}'s` : 'your';
    return `${whose} ${what}`;
  }
  function popSignal(kind, who = 'opp') {
    const board = shell?.stage?.querySelector('.od-board');
    if (!board || !lastLay?.db || reduced() || typeof board.animate !== 'function') return;
    shell.stage.querySelectorAll('.od-pop-signal').forEach(node => node.remove());
    const pop = el('div', 'od-pop-signal'); pop.dataset.sig = kind; pop.append(emoji(kind));
    const b = board.getBoundingClientRect(), s = shell.stage.getBoundingClientRect();
    Object.assign(pop.style, { left: `${Math.round(b.left - s.left + b.width / 2)}px`, top: `${Math.round(who === 'me' ? b.bottom - s.top - lastLay.ch - lastLay.gap / 2 : b.top - s.top + lastLay.ch + lastLay.gap / 2)}px` });
    shell.stage.append(pop);
    pop.animate([{ scale: 0.4, opacity: 0 }, { scale: 1.15, opacity: 1, offset: 0.22 }, { scale: 1, opacity: 1, offset: 0.34 }, { scale: 1, opacity: 1, offset: 0.72 }, { scale: 0.7, opacity: 0 }], { duration: M.t6, easing: M.out }).onfinish = () => pop.remove();
    setTimeout(() => pop.remove(), 1400);
  }
  function signalled(p, kind) {
    if (!p || typeof p !== 'object') return;
    signals.set(p, { kind, at: Date.now() }); if (kind === 'think') thoughtAt.set(p, Date.now());
    const who = sideOf(p);
    if (who) pushEntry({ type: 'sig', who, kind, name: typeof p.username === 'string' ? p.username : '', text: SIGNALS[kind] });
    if (shownView && (p === G.player2 || watching() && p === G.player1)) popSignal(kind, who);
    setTimeout(() => schedule(), 2300); // an OK ends by itself
    schedule();
  }
  // A token: its zone on our board, then DuelingBook's own zone handler (as Spellspeed's token drag). Right-click: its picker.
  function tokenZones() {
    if (typeof window.Card !== 'function' || typeof window.chooseZone !== 'function') { call('tokenE', tokenEvent()); return; }
    const count = window.speed || window.rush ? 3 : 5, zones = Array.from({ length: count }, (_, i) => `m${i + 1}`).filter(zone => !G.player1?.[zone] && doc.getElementById(selectId(zone)));
    if (!zones.length) { toast('No free monster zone.'); return; }
    zoneMode = { zones: zones.map(zone => `me-${zone}`), text: 'Choose a zone for the token', run: key => queuePlay({ label: 'Summon token', send: () => {
      const node = doc.getElementById(selectId(key.slice(3))), p = G.player1;
      if (!node || p?.[key.slice(3)] || window.awaiting_token) { toast('Try again in a moment.'); return false; }
      const before = [window.summoning_card, window.summoning_play, p.temp_arr];
      try { window.summoning_card = new window.Card(); window.summoning_play = 'Summon token'; p.temp_arr = []; window.awaiting_token = true; window.chooseZone.call(node); const duel = G.duelId; setTimeout(() => { if (window.awaiting_token && G.duelId === duel) window.awaiting_token = false; }, 5000); }
      catch (error) { window.awaiting_token = false; warn(error); }
      finally { [window.summoning_card, window.summoning_play, p.temp_arr] = before; }
      return true;
    } }) };
    redraw(true);
  }
  // Which token: DuelingBook's own list and its own message, then the zone. Tokens made by cards of yours in this duel come first.
  function tokenPicker() {
    const all = list(window.Tokens);
    if (!all.length || !shell?.stage || typeof window.Send !== 'function') { call('showTokens'); return; }
    closeLayer(); zoneMode = null;
    const mine = new Set(allCards(G).filter(card => data(card, 'owner') === G.player1).map(nameOf).filter(Boolean)), ofMine = t => [].concat(t.cards || []).some(name => mine.has(name));
    const items = [...all.filter(ofMine), ...all.filter(t => !ofMine(t))].flatMap(t => [].concat(t.id).map(id => ({ id: String(id), name: String(t.name || 'Token'), cards: [].concat(t.cards || []) })));
    for (const id of list(window.custom_tokens_arr)) items.push({ id: String(id), name: 'Custom token', cards: [] });
    const panel = el('div', 'od-tokens'), head = el('div', 'head'), grid = el('div', 'grid'), input = el('input');
    input.placeholder = 'Token or card name'; input.setAttribute('aria-label', 'Search tokens');
    const close = btn('\u00d7', closeLayer, 'od-x'); close.title = 'Close';
    head.append(el('b', '', 'Token'), input, close); panel.append(head, grid);
    const render = () => {
      const q = input.value.trim().toLowerCase();
      grid.replaceChildren(...items.filter(t => !q || t.name.toLowerCase().includes(q) || t.cards.some(name => String(name).toLowerCase().includes(q))).slice(0, 260).map(t => {
        const b = btn('', () => { closeLayer(); chooseToken(t.id); }, 'tk'), img = el('img');
        img.alt = ''; img.loading = 'lazy'; b.dataset.token = t.id; b.title = t.cards.join(', ');
        setImg(img, `${list(window.TOKEN_IDS).some(id => String(id) === t.id) ? window.CARD_TOKENS_START || `${IMG}tokens/` : window.TOKEN_START || `${IMG}tokens/`}${t.id}.jpg`);
        if (String(window.selectedToken) === t.id) b.classList.add('on');
        b.append(img, el('span', '', t.name)); return b;
      }));
    };
    input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape') closeLayer(); });
    input.addEventListener('input', render);
    panel.addEventListener('pointerdown', event => event.stopPropagation()); panel.addEventListener('click', event => event.stopPropagation());
    render(); root.append(panel); layer = panel; input.focus();
  }
  function chooseToken(id) {
    if (!G.duelist) return;
    try { window.selectedToken = id; window.Send({ action: 'Duel', play: 'Change Token', token: id }); } catch (error) { warn(error); return; }
    tokenZones();
  }
  // A counter dragged from its button onto one of your face-up cards, as on DuelingBook's field (same message).
  const canCounter = card => { const at = locate(card); return !!G.duelist && data(card, 'face_down') !== true && (data(card, 'controller') === G.player1 || !!G.solo) && !!at && !['Hand', 'Deck', 'Extra Deck', 'GY', 'Banished'].includes(at.zone) && (cardInfo(card).onField || data(card, 'controller') !== G.player1); };
  function counterTarget(x, y) {
    const id = doc.elementFromPoint?.(x, y)?.closest?.('.od-board .od-card')?.dataset.cardId, card = id ? findCard(id) : null;
    return card && canCounter(card) ? card : null;
  }
  function sendCounter(card, play) {
    queuePlay({ label: playName(play, card), card, send: () => {
      if (!canCounter(card) || typeof window.Send !== 'function') return false;
      try { window.Send({ action: 'Duel', play, card: data(card, 'id') }); } catch (error) { warn(error); }
      return true;
    } });
  }
  function counterDrag(event) {
    if (event.button) return;
    event.preventDefault(); event.stopPropagation();
    const ghost = el('div', 'od-cghost'), types = ['pointermove', 'pointerup', 'pointercancel', 'blur'];
    ghost.append(emoji('counter'));
    let moved = false;
    const follow = eachFrame(e => {
      const can = !!counterTarget(e.clientX, e.clientY);
      if (!ghost.isConnected) doc.body.append(ghost);
      ghost.style.left = `${e.clientX}px`; ghost.style.top = `${e.clientY}px`; mark(ghost, 'can', can);
    });
    const on = e => {
      if (e.pointerId != null && e.pointerId !== event.pointerId) return;
      if (e.type === 'pointermove') {
        if (!moved && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 5) return;
        moved = true; follow(e);
        return;
      }
      types.forEach(type => window.removeEventListener(type, on));
      follow.drop(); ghost.remove();
      if (!moved) return;
      suppressClickUntil = Date.now() + 350;
      const card = e.type === 'pointerup' && shownView ? counterTarget(e.clientX, e.clientY) : null;
      if (card) sendCounter(card, 'Add counter');
    };
    types.forEach(type => window.addEventListener(type, on));
  }
  // One player beside the log: avatar, name, rating, what they are doing; their signal sits on the avatar as on DuelingBook.
  const avatarUrl = n => { const pic = doc.querySelector(`#avatar${n} .image`)?.src || ''; return /blank\.|loading\./.test(pic) || shows(doc.querySelector(`#avatar${n} .nsfw`)) ? '' : pic; };
  const ratingText = n => { const text = doc.querySelector(`#avatar${n} .rating_txt`)?.textContent.trim() || ''; return /^rating/i.test(text) ? '' : text; };
  function plate(s, who, had = null) {
    const n = who === 'me' ? 1 : 2, node = el('div', `od-plate ${who}`), face = el('div', 'av'), url = s?.name ? avatarUrl(n) : '', safe = url ? window.DBLiteRules?.pageImage(url) || '' : '';
    // The same picture: its decoded element moves into the new plate (a new <img> showed the empty plate for a frame or two).
    const img = had && safe && had.src === safe ? had : el('img');
    img.alt = '';
    if (img === had) face.append(img); else if (url && setImg(img, url)) face.append(img); else face.append(el('span', '', (s?.name || '?').slice(0, 1).toUpperCase()));
    if (s?.signal) { const mark = el('div', 'od-mark'); mark.dataset.sig = s.signal; mark.append(emoji(s.signal)); face.append(mark); }
    const text = el('div', 'tx'), live = s?.signal ? SIGNALS[s.signal] : s?.status === 'Typing…' && (who === 'opp' || watching()) ? '' : s?.status || '';
    text.append(el('b', 'nm', s?.name || (who === 'me' ? 'You' : 'Opponent')));
    if (s?.gpts) { const t = el('span', 'od-gpts', `Genesys ${s.gpts.n} pt${s.gpts.n === 1 ? '' : 's'}${s.gpts.all ? '' : ' seen'}`); t.title = s.gpts.all ? 'Genesys points of the whole deck' : 'Genesys points of the cards seen so far'; text.append(t); }
    if (live) text.append(el('span', 'sub live', live));
    node.title = s?.name ? ratingText(n) : '';
    if (s?.name && s.name !== window.username && !G.solo) {
      node.classList.add('can'); node.tabIndex = 0; node.setAttribute('role', 'button');
      const open = event => { event.stopPropagation(); event.preventDefault(); plateMenu(s.name, n, node); };
      node.addEventListener('click', open);
      node.addEventListener('keydown', event => { if (event.target === node && (event.key === 'Enter' || event.key === ' ')) open(event); });
    }
    node.append(face, text);
    return node;
  }
  const plateSeen = {};
  function renderPlates(snap, lay) {
    for (const who of ['opp', 'me']) {
      const old = shell.log.querySelector(`.od-plate.${who}`);
      if (!lay.db || (who === 'opp' && snap.solo)) { old?.remove(); continue; }
      const n = who === 'me' ? 1 : 2, s = who === 'me' ? snap.me : snap.opp, seen = plateSeen[n] && Date.now() - plateSeen[n].at < 400 ? plateSeen[n] : plateSeen[n] = { at: Date.now(), face: avatarUrl(n), rating: ratingText(n) };
      const sig = JSON.stringify([s?.name, s?.signal, s?.good, s?.status, seen.face, seen.rating, s?.gpts, watching()]);
      if (old?.dataset.sig === sig) continue;
      const node = plate(s, who, old?.querySelector(':scope>.av>img')); node.dataset.sig = sig;
      if (old) old.replaceWith(node); else if (who === 'opp') shell.log.prepend(node); else shell.log.querySelector('form.od-chat').before(node);
    }
  }
  // main.js binds #duel_quit_btn to exitDuelE, including the confirmation in an active duel.
  function quitDuelView() { if (typeof window.exitDuelE === 'function') call('exitDuelE'); else pressDb(doc.getElementById('duel_quit_btn')); }
  function runDuelButton(node) {
    if (node.id === 'duel_quit_btn' || /^quit$/i.test(duelLabel(node))) quitDuelView();
    else if (watching() && node.id === 'draw_btn') viewWatchedReplay();
    else if (/^view replay$/i.test(duelLabel(node))) viewReplay(node);
    else node.click();
  }
  const duelLabel = node => (node.textContent || node.value || '').trim();
  const watchers = () => [...doc.querySelectorAll('#watchers .cell>span:first-of-type')].map(node => node.textContent.trim()).filter(Boolean);
  // ---------- Watchers, people online and private messages ----------
  // DuelingBook's own lists and its private chat (hidden) do the work; this only draws them beside the duel.
  const social = { panel: '', who: '', names: true, sig: '', msgSig: '', unread: -1, box: null, opened: new Set() };
  try { social.names = localStorage.getItem('dblite-own-watchers') !== 'off'; } catch {}
  const dmCells = () => [...doc.querySelectorAll('#private_chat .users .cell')];
  const dmName = cell => cell.textContent.trim();
  const dmUnread = cell => { try { return cell.classList.contains('glowing') || window.$?.(cell).data('new_msg') === true && !social.opened.has(dmName(cell)); } catch { return cell.classList.contains('glowing'); } };
  const onlineUsers = () => list(window.online_users_data).map(u => ({ name: String(u.username || u.u || ''), away: !!u.away, admin: Number(u.admin) || 0 })).filter(u => u.name && u.name !== window.username);
  function showNames(on) {
    social.names = on; social.sig = '';
    try { localStorage.setItem('dblite-own-watchers', on ? 'on' : 'off'); } catch {}
    updateSocial();
  }
  function socialStrip() {
    const box = el('div', 'od-social'), row = el('div', 'row'), add = (key, title, run) => { const b = btn('', run, 'od-sb'); b.dataset.social = key; b.title = title; row.append(b); };
    add('watchers', 'Show or hide the watchers’ names', () => showNames(!social.names));
    add('people', 'Everyone online: pick someone to message', () => openPanel(social.panel === 'people' ? '' : 'people'));
    add('dms', 'Your private messages', () => openPanel(social.panel === 'dms' ? '' : 'dms'));
    const names = el('div', 'od-names'); names.hidden = true;
    const ends = el('div', 'row od-ends'); ends.hidden = true;
    box.append(row, names, ends);
    return box;
  }
  function updateSocial() {
    const box = shell?.log?.querySelector('.od-social');
    if (!box) return;
    const here = window.replay ? [] : watchers(), online = list(window.online_users_data).length, unread = dmCells().filter(dmUnread).length;
    // The duel is over: what DuelingBook offers next, without opening the menu.
    const ends = G.duel_active === false && !G.solo ? duelButtons() : [];
    const sig = JSON.stringify([here, online, unread, social.names, social.panel, watching(), ends.map(duelLabel)]);
    if (sig !== social.sig) {
      social.sig = sig;
      // Each part is written only when it changed (the online count changes every second or so: the whole strip was written again).
      const part = key => box.querySelector(`[data-social=${key}]`), w = part('watchers'), off = (!!G.solo && !watching()) || !!window.replay;
      hide(w, off); if (w.style.display !== (off ? 'none' : '')) w.style.display = off ? 'none' : '';
      word(w, `Watching ${here.length}`); mark(w, 'on', social.names && here.length > 0); if (w.getAttribute('aria-pressed') !== String(social.names)) w.setAttribute('aria-pressed', String(social.names));
      word(part('people'), online ? `Online ${online}` : 'Online'); mark(part('people'), 'on', social.panel === 'people');
      word(part('dms'), unread ? `Messages ${unread}` : 'Messages'); mark(part('dms'), 'unread', unread > 0); mark(part('dms'), 'on', social.panel === 'dms' || social.panel === 'dm');
      const names = box.querySelector('.od-names'), namesSig = JSON.stringify([here, window.username]);
      hide(names, !social.names || !here.length);
      if (names.dataset.sig !== namesSig) { names.dataset.sig = namesSig; names.replaceChildren(...here.map(name => { const b = btn(name, () => { if (name !== window.username) openDm(name); }, ''); b.title = name === window.username ? 'You' : `Message ${name}`; return b; })); }
      const end = box.querySelector('.od-ends'), endSig = JSON.stringify(ends.map(duelLabel)); hide(end, !ends.length);
      if (end.dataset.sig !== endSig) { end.dataset.sig = endSig; end.replaceChildren(...ends.map(node => { const b = btn(duelLabel(node), () => runDuelButton(node), 'od-sb'); b.dataset.end = duelLabel(node); return b; })); }
      const hint = watching() ? 'Message the watchers' : 'Message';
      if (shell.input && shell.input.placeholder !== hint) shell.input.placeholder = hint;
    }
    const typists = [[G.player1, 1], [G.player2, 2]].filter(([p, n]) => p?.username && p.username !== window.username && statusOf(n) === 'Typing…').map(([p]) => p.username), say = typists.length ? `${typists.join(' and ')} ${typists.length > 1 ? 'are' : 'is'} typing…` : '';
    if (shell.typing.textContent !== say) { shell.typing.textContent = say; shell.typing.hidden = !say; }
    if (social.unread >= 0 && unread > social.unread && social.panel !== 'dm' && social.panel !== 'dms') {
      const from = dmCells().filter(dmUnread).map(dmName);
      toast(`Message from ${from.join(', ')}`);
    }
    social.unread = unread;
    if (social.panel === 'people' || social.panel === 'dms') fillPeople();
    else if (social.panel === 'dm') fillMessages();
  }
  function openPanel(panel) {
    social.panel = panel; social.msgSig = ''; social.sig = '';
    social.box?.remove(); social.box = null;
    shell.log.classList.toggle('panel', !!panel);
    if (panel) {
      const box = social.box = el('div', 'od-people'), head = el('div', 'od-phead');
      box.dataset.panel = panel;
      const close = btn('×', () => openPanel(''), 'od-x'); close.title = 'Back to the duel log';
      if (panel === 'dm') {
        const back = btn('‹', () => openPanel('people'), 'od-x'); back.title = 'Everyone online';
        const form = el('form', 'od-chat od-dm'), input = el('textarea'), send = el('button', 'od-btn', 'Send');
        head.append(back, el('span', 'od-dot'), el('b', '', social.who), close);
        input.rows = 1; input.maxLength = 500; input.placeholder = `Message ${social.who}`; input.setAttribute('aria-label', `Message ${social.who}`);
        input.addEventListener('keydown', event => {
          event.stopPropagation();
          if (event.key === 'Escape') input.blur();
          if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true })); }
        });
        form.addEventListener('submit', event => { event.preventDefault(); if (sendDm(social.who, input.value)) input.value = ''; });
        send.type = 'submit'; form.append(input, send);
        box.append(head, el('div', 'od-msgs'), form);
      } else {
        head.append(el('b', '', panel === 'dms' ? 'Messages' : 'Online'), close); box.append(head);
        if (panel === 'people') {
          const input = el('input'); input.placeholder = 'Find a player'; input.setAttribute('aria-label', 'Find a player');
          input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape') openPanel(''); });
          input.addEventListener('input', () => { social.msgSig = ''; fillPeople(); });
          box.append(input);
        }
        box.append(el('div', 'od-plist'));
      }
      (shell.log.querySelector('.od-plate.me') || shell.log.querySelector('form.od-chat')).before(box);
    }
    updateSocial();
    if (!phoneMode()) social.box?.querySelector('textarea,input')?.focus();
  }
  function fillPeople() {
    const node = social.box?.querySelector('.od-plist');
    if (!node) return;
    const online = onlineUsers(), state = new Map(online.map(u => [u.name, u])), cells = dmCells().map(cell => ({ name: dmName(cell), unread: dmUnread(cell) }));
    const q = (social.box.querySelector('input')?.value || '').trim().toLowerCase();
    let groups;
    if (social.panel === 'dms') groups = [['', cells]];
    else {
      const blocked = new Set(list(window.blocked_arr)), friends = new Set(list(window.friends_arr)), follows = new Set(list(window.following_arr)), ok = online.filter(u => !blocked.has(u.name) && (!q || u.name.toLowerCase().includes(q)));
      const close = ok.filter(u => friends.has(u.name) || follows.has(u.name)), rest = ok.filter(u => !friends.has(u.name) && !follows.has(u.name)).sort((a, b) => (q ? Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)) : 0) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
      groups = [['Friends and followed', close.map(u => ({ name: u.name, tag: friends.has(u.name) ? 'Friend' : 'Followed' }))], ['Online', rest.map(u => ({ name: u.name }))]].filter(([, people]) => people.length);
    }
    const sig = JSON.stringify([q, groups.map(([t, people]) => [t, people]), online.filter(u => u.away).length]);
    if (sig === social.msgSig) return;
    social.msgSig = sig;
    const top = node.scrollTop, out = [];
    for (const [title, people] of groups) {
      if (title) out.push(el('div', 'od-gt', `${title} · ${people.length}`));
      for (const person of people) {
        const b = btn('', () => openDm(person.name), `od-pr${person.unread ? ' unread' : ''}`), u = state.get(person.name), dot = el('span', `od-dot${u ? (u.away ? ' away' : ' in') : ''}`);
        dot.title = u ? (u.away ? 'Away' : 'Online') : 'Offline'; b.title = `Message ${person.name}`; b.dataset.name = person.name;
        b.append(dot, el('span', 'nm', person.name)); if (person.tag || person.unread) b.append(el('span', 'tag', person.unread ? 'New' : person.tag));
        out.push(b);
      }
    }
    if (!out.length) out.push(el('p', 'od-hint', social.panel === 'dms' ? 'No conversation yet. Pick someone under Online.' : q ? 'Nobody online by that name.' : 'DuelingBook has not sent the list yet.'));
    node.replaceChildren(...out); node.scrollTop = top;
  }
  // DuelingBook's own private chat, left hidden: opening a conversation selects its line there (and marks it read).
  function selectDm(name) {
    const cell = dmCells().find(node => dmName(node) === name);
    try {
      if (cell && typeof window.$ === 'function') window.$(cell).trigger('click');
      if (!cell && typeof window.openPrivate === 'function') window.openPrivate(name);
    } catch (error) { warn(error); }
    social.opened.add(name);
    dmCells().find(node => dmName(node) === name)?.classList.remove('glowing');
    return dmName(doc.querySelector('#private_chat .users .cell.selected') || el('i')) === name;
  }
  function openDm(name) {
    if (!name || name === window.username) return;
    if (typeof window.openPrivate !== 'function' || typeof window.privateMessage !== 'function') { toast('Private chat is not available here.'); return; }
    closeLayer();
    if (!selectDm(name)) { toast('DuelingBook did not open that conversation.'); return; }
    if (phoneMode()) root.classList.add('log-open');
    social.who = name; openPanel('dm');
  }
  function sendDm(name, text) {
    const value = String(text ?? '').trim(), input = doc.querySelector('#private_chat .cin_txt');
    if (!value || !input) return false;
    if (window.locked) { toast('One message at a time: try again in a moment.'); return false; }
    if (!selectDm(name)) { toast('DuelingBook did not open that conversation.'); return false; }
    input.value = value;
    try { window.privateMessage({ currentTarget: input }); } catch (error) { warn(error); return false; }
    return input.value === '';
  }
  function fillMessages() {
    const node = social.box?.querySelector('.od-msgs'), out = doc.querySelector('#private_chat .cout_txt');
    if (!node || !out) return;
    const cell = dmCells().find(item => dmName(item) === social.who);
    // A message that came while this conversation is open here.
    if (cell && (cell.classList.contains('glowing') || !cell.classList.contains('selected'))) selectDm(social.who);
    const dot = social.box.querySelector('.od-dot'), u = onlineUsers().find(item => item.name === social.who);
    dot.className = `od-dot${u ? (u.away ? ' away' : ' in') : ''}`; dot.title = u ? (u.away ? 'Away' : 'Online') : 'Offline';
    // Only the conversation selected in DuelingBook is drawn, and only as text.
    if (!dmCells().some(item => dmName(item) === social.who && item.classList.contains('selected'))) return;
    const spans = [...out.querySelectorAll('span')].filter(item => !item.parentElement.closest('span') || item.parentElement === out), sig = `${social.who}§${out.textContent}`;
    if (sig === social.msgSig) return;
    social.msgSig = sig;
    const atEnd = nearBottom(node) || !node.childElementCount, lines = [];
    const earlier = btn('Load earlier messages', () => { try { window.loadPrivateChat?.(); } catch (error) { warn(error); } }, 'od-btn'); earlier.dataset.act = 'dm-earlier';
    for (const item of spans) {
      const text = item.textContent.trim();
      if (!text) continue;
      const day = item.querySelector(':scope>font>i'), head = item.querySelector(':scope>b,:scope>font>b'), who = head?.textContent.replace(/:\s*$/, '').trim() || '', line = el('p');
      if (day) lines.push(el('p', 'note', day.textContent.trim()));
      if (head && /:\s*$/.test(head.textContent)) {
        if (who === window.username) line.className = 'me';
        line.append(el('b', '', `${who}: `), doc.createTextNode(text.slice(text.indexOf(head.textContent.trim()) + head.textContent.trim().length).trim()));
      } else { line.className = 'note'; line.textContent = text; }
      lines.push(line);
    }
    node.replaceChildren(earlier, ...lines);
    if (atEnd) node.scrollTop = node.scrollHeight;
  }
  function plateMenu(name, n, anchor) {
    const box = el('div', 'od-more'), add = (label, run) => { const b = btn(label, () => { closeLayer(); run(); }, 'od-mi'); b.dataset.plate = label; box.append(b); };
    box.append(el('div', 'od-gt', `${name}${ratingText(n) ? ` · ${ratingText(n)}` : ''}`));
    add('Message', () => openDm(name));
    // Spellspeed's own profile button on DuelingBook's avatar (it leaves the duel you watch and offers the way back).
    const profile = watching() && doc.querySelector(`#avatar${n} .dblite-profile-button`);
    if (profile) add('Profile', () => profile.click());
    showLayer(box, anchor, phoneMode(), '', 'above');
  }
  function findCardPanel() { doc.querySelector('.dblite-find-card')?.click(); }
  // Centring leaves half pixels, which blur every line and card: shift each block to whole pixels.
  function snapToPixels(stage) {
    const read = [...stage.children].filter(node => node.matches('.od-opphand,.od-board,.od-hand')).map(node => [node, node.getBoundingClientRect()]);
    for (const [node, b] of read) {
      const dx = Math.round(b.left) - b.left, dy = Math.round(b.top) - b.top;
      if (dx) node.style.left = `${dx}px`;
      if (dy) node.style.top = `${dy}px`;
    }
  }
  function controlCell(snap) {
    if (flat() || lastLay?.db || watching()) return emptyCell();
    return keep('controls', [snap.turn.mine, snap.turn.start, canEnd(snap), snap.solo, snap.me.good], () => {
    const cell = el('div', 'od-cell od-util od-ctl');
    const ok = okButton(snap);
    const sub = el('div', 'sub'); sub.append(thinkButton('Think'));
    if (snap.turn.mine || snap.turn.start) {
      const turn = turnButton(snap); turn.textContent = snap.turn.start ? 'Start' : 'End'; turn.title = snap.turn.start ? 'Start turn' : 'End turn';
      sub.append(turn);
    }
    cell.append(ok, sub);
    return cell;
    });
  }
  const turnKey = snap => [snap.turn.n, snap.turn.phase, snap.turn.mine, snap.turn.start].join();
  // The compact phase picker under the medallion: DuelingBook's phases and End turn / Start turn.
  function phasePicker(anchor) {
    const snap = snapshot(), box = el('div', 'od-group play od-phasepick');
    box.append(el('div', 'od-gt', turnText(snap)));
    // One row: the six phases, then End turn (or Start turn) after a gap.
    const row = phaseButtons(snap, 'od-row');
    const turn = turnButton(snap); turn.classList.add('turn');
    if (phoneMode() && !snap.turn.start) { turn.textContent = 'End'; turn.title = 'End turn'; }
    row.append(turn);
    for (const b of row.children) b.addEventListener('click', () => closeLayer());
    box.append(row);
    // Above the medallion: to its right it covered Think and End turn in the middle row (visual review, v4).
    showLayer(box, anchor, false, `od-phasemenu${phoneMode() ? ' touch' : ''}`, phoneMode() ? 'side' : 'above');
    layer.dataset.turn = turnKey(snap);
  }
  let barSig = '';
  function renderTurn(snap, lay) {
    const { me, opp } = snap;
    if (lay.mode !== 'phone') for (const bar of [shell.turn, shell.top, shell.bottom]) if (bar.firstChild) { bar.replaceChildren(); barSig = ''; }
    // Phases, End turn, OK and Thinking live on the board's middle row; the bars keep names, Life Points and More.
    renderPlates(snap, lay);
    if (lay.db) { return; }
    if (lay.mode === 'wide') {
      const row = el('div', 'od-row'); row.append(el('span', 'od-sep'), moreButton());
      shell.turn.append(playerBlock(opp, 'opp'), el('div', 'od-tn', turnText(snap)), row, playerBlock(me, 'me'));
    } else if (lay.mode === 'compact') {
      // Compact: the middle-row cells are too narrow for Think and End turn (seen live at 960 x 453: "T…", "E…"), so they
      // sit in the top bar, as on a phone.
      const think = thinkButton('Think'); think.dataset.act = 'think-bar';
      const turn = turnButton(snap); turn.dataset.act = turn.dataset.act === 'start' ? 'start-bar' : 'end-bar';
      shell.top.append(playerBlock(opp, 'opp'), playerBlock(me, 'me'), el('span', 'od-sep'), ...(flat() ? actionButtons(snap, false) : [think, turn]), moreButton());
    } else {
      const watchOpen = !!snap.solo && !!ask(() => window.DBLiteWatch?.isOpen?.(), false);
      const sig = JSON.stringify([me.name, me.lp, me.good, me.signal, opp?.name, opp?.lp, opp?.hand.length, snap.turn, snap.solo, watching(), table, watchOpen]);
      if (sig === barSig && shell.top.firstChild) { decorate(shell.top.firstElementChild); mark(shell.top.firstElementChild, 'hot', false); return; }
      barSig = sig; for (const bar of [shell.turn, shell.top, shell.bottom]) bar.replaceChildren();
      const line = el('div', 'od-oppline'); line.dataset.spot = 'opp-hand';
      line.append(playerBlock(opp, 'opp'), el('span', 'od-sep'));
      if (!flat()) line.append(el('span', 'od-tn', snap.turn.n ? `Turn ${snap.turn.n}` : ''));
      decorate(line); shell.top.append(line);
      // Your name over your Life Points, as the opponent's line shows theirs.
      const lp = watching() ? el('b', 'od-lpbtn', String(me.lp)) : btn(String(me.lp), (event, b) => lpPad(b), 'od-lpbtn'); lp.dataset.act = 'lp'; lp.title = 'Change your Life Points';
      const mine = el('div', 'od-me'); mine.append(el('span', 'nm', me.name || 'You'), lp);
      const log = btn('Log', () => { root.classList.toggle('log-open'); scrollLog(); }); log.dataset.act = 'log';
      const watcher = snap.solo && !RP && !watching() && window.DBLiteWatch?.openSolo ? btn('Watcher', window.DBLiteWatch.openSolo) : null;
      if (watcher) {
        watcher.dataset.act = 'watcher'; watcher.setAttribute('aria-pressed', watchOpen ? 'true' : 'false'); watcher.title = watchOpen ? 'Close the Watcher' : 'Open the Watcher';
        shell.top.append(watcher);
      }
      // Phone: Think and End turn are too small inside the board's middle-row cell (seen live, ~20 px), so they sit in
      // the thumb bar; the board keeps OK and the phase medallion (a tap opens the phase picker).
      const think = thinkButton('Think'); think.dataset.act = 'think-bar';
      const turn = turnButton(snap); turn.dataset.act = turn.dataset.act === 'start' ? 'start-bar' : 'end-bar';
      shell.bottom.append(mine, ...(watching() ? [] : flat() ? actionButtons(snap, true) : [think, turn]), log, moreButton());
    }
  }
  // Feel experiment "phasenow": the chosen phase shows on the medallion at once; DuelingBook's answer confirms it (about 100 ms later),
  // or after 1.5 s without it the medallion goes back to DuelingBook's phase.
  let phaseAhead = null;
  const phaseShown = t => (phaseAhead && Date.now() < phaseAhead.until && phaseAhead.from === G.currentPhase && phaseAhead.turn === t.n ? phaseAhead.code : t.phase);
  function phase(code) {
    if (!canPhase(snapshot())) { toast('Phases change on your turn.'); return; }
    const entry = PHASES.find(([c]) => c === code);
    if (!entry) return;
    // Shown ahead only when the play really left (DuelingBook's function was there to send it).
    const from = G.currentPhase, turn = snapshot().turn.n;
    if (!call(entry[1]) || !feel('phasenow') || code === from) return;
    const mine = phaseAhead = { code, from, turn, until: Date.now() + 1500 }; setTimeout(() => { if (phaseAhead !== mine) return; phaseAhead = null; lastSig = ''; schedule(); }, 1550); // audit A #8, as signalNow
    redraw(true);
  }
  function endTurn() { if (G.solo) { toast('Solo has no End turn.'); return; } if (!canEnd(snapshot())) { toast('That is for your turn.'); return; } call('endTurnE'); }
  function tokenEvent() {
    const target = doc.querySelector('#duel .token_btn') || doc.body;
    return { type: 'click', button: 0, which: 1, pageX: 0, pageY: 0, clientX: 0, clientY: 0, target, currentTarget: target,
      preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} };
  }
  // ---------- Before and between games, and DuelingBook's dialogs, in this view ----------
  // DuelingBook's own screens stay underneath and do the work: a click here is a click on its card or button.
  const screenOf = (w = G) => {
    if (REPLAY) return '';
    const label = typeof w.currentLabel === 'string' ? w.currentLabel : '';
    if (!w.player1 || w.tag_duel || w.replay) return '';
    return label === 'siding' ? 'siding' : label === 'rps_start' && !w.solo ? 'rps' : label.startsWith('tp_start') ? 'first' : '';
  };
  let rpsResult = null, screenSig = '', sideDrag = null;
  const IMGS = () => (typeof window.IMAGES_START === 'string' ? window.IMAGES_START : 'https://images.duelingbook.com/');
  function pressDb(node) { const n = node?.[0] || node; if (!n) return false; try { if (typeof window.$ === 'function') window.$(n).trigger('click'); else n.click(); } catch (error) { warn(error); return false; } schedule(); setTimeout(() => redraw(true), 60); return true; }
  const playerName = p => (typeof p?.username === 'string' ? p.username : '');
  function choiceCard(label, pic, opts = {}) {
    const b = btn('', opts.run || null, 'od-pick'), img = el('img'); img.alt = ''; img.draggable = false;
    if (pic && setImg(img, pic)) b.append(img);
    b.append(el('b', '', label)); b.dataset.pick = label.toLowerCase();
    b.disabled = !opts.run; b.classList.toggle('on', !!opts.on); b.classList.toggle('off', !!opts.off);
    return b;
  }
  function rpsScreen() {
    const box = el('div', 'od-screen rps'), kinds = [['Rock', 'rock1'], ['Paper', 'paper1'], ['Scissors', 'scissors1']], me = playerName(G.player1), opp = playerName(G.player2);
    const mine = !watching(), open = mine && window.pickedRPS === false, done = rpsResult && rpsResult.duel === G.duelId && Date.now() - rpsResult.at < 3600;
    box.append(el('h2', '', done ? (rpsResult.winner ? `${rpsResult.winner === window.username ? 'You win' : `${rpsResult.winner} wins`}` : 'A tie: again') : open ? 'Rock, Paper, Scissors' : mine ? `Waiting for ${opp || 'your opponent'}…` : 'Rock, Paper, Scissors'));
    const row = (who, pick, run) => { const line = el('div', `od-picks ${who}`); line.append(el('span', 'nm', who === 'me' ? me : opp));
      for (const [label, key] of kinds) line.append(choiceCard(label, `${IMGS()}card/${label.toLowerCase()}.webp`, { run: run ? () => pressDb(window[key]) : null, on: pick === label, off: !!pick && pick !== label })); return line; };
    box.append(row('opp', done ? rpsResult.opp : '', false));
    const chosen = done ? rpsResult.me : !open && mine ? kinds.find(([, key]) => window.bottomChoice && same(window.bottomChoice, window[key]))?.[0] || '' : '';
    box.append(row('me', chosen, open));
    return box;
  }
  function firstScreen() {
    const box = el('div', 'od-screen first'), winner = typeof window.rpsWinner === 'string' ? window.rpsWinner : '';
    const ready = node => { try { return !watching() && winner === window.username && !!window.first?.hasClass?.('tp_card') && !!node; } catch { return false; } };
    const can = ready(window.first);
    box.append(el('h2', '', winner === window.username && !watching() ? 'You choose' : winner ? `${winner} chooses…` : 'Who goes first?'));
    const row = el('div', 'od-picks');
    for (const [label, key, pic] of [['Go first', 'first', 'first'], ['Go second', 'second', 'second']]) row.append(choiceCard(label, `${IMGS()}card/${pic}.webp`, { run: can ? () => pressDb(window[key]?.find?.('.content')) : null }));
    box.append(row);
    return box;
  }
  const SIDE_DECKS = [['main', 'deck', 'Main Deck'], ['extra', 'extra', 'Extra Deck'], ['side', 'side', 'Side Deck']];
  const sideList = key => list(window[`${key}_filled_arr`]);
  const isOut = card => { try { return card?.data?.('clicked') === true; } catch { return false; } };
  function markSide(key, i) {
    const front = list(window[`${key}_arr`])[i]?.[0];
    if (!front || typeof window.sidingClick !== 'function' || watching()) return false;
    try { window.sidingClick.call(front); } catch (error) { warn(error); return false; }
    redraw(true); return true;
  }
  const nativeOn = node => { try { return !!node && node.disabled !== true && !(window.$?.(node).data('proxy')?.hasClass?.('disabled')); } catch { return !!node && !node.disabled; } };
  const nativeShown = node => !!node && getComputedStyle(node).display !== 'none';
  function sidingScreen(lay) {
    const box = el('div', 'od-screen siding');
    if (watching() || !sideList('deck').length) {
      box.append(el('h2', '', watching() ? 'The players are siding' : 'Siding'));
      for (const [n, p] of [[1, G.player1], [2, G.player2]]) box.append(el('p', 'od-hint', `${playerName(p)}: ${nativeShown(doc.getElementById(`done_siding${n}`)) ? 'ready' : 'siding…'}`));
      return box;
    }
    const count = key => sideList(key).filter(isOut).length, outs = count('deck') + count('extra'), ins = count('side');
    const bar = el('div', 'od-sidebar'), tool = (key, label, title, run, on = true) => { const b = btn(label, run, 'od-btn'); b.dataset.side = key; b.title = title; b.disabled = !on; bar.append(b); return b; };
    bar.append(el('h2', '', 'Siding'), el('span', 'od-sidenote', outs || ins ? `Out ${outs} · In ${ins}` : 'Drag a card onto one in your Side Deck, or click both.'));
    const swap = doc.getElementById('swap_btn'), done = doc.getElementById('done_siding_btn');
    tool('swap', outs && outs === ins ? `Swap ${outs}` : 'Swap', 'Swap the marked cards', () => { if (!nativeOn(doc.getElementById('swap_btn'))) return; try { window.swapCardsE?.(); } catch (error) { warn(error); } redraw(true); }, nativeOn(swap) && typeof window.swapCardsE === 'function').classList.toggle('od-go', nativeOn(swap));
    const plan = doc.querySelector('.dblite-duel-side-button');
    if (plan) tool('plan', 'Side plan', 'Your saved siding patterns', () => { plan.click(); raisePlan(); });
    tool('sort', 'Sort', 'Sort the Deck', () => pressDb(doc.querySelector('#duel .sort_btn')));
    tool('reset', 'Reset', 'Back to the deck as you registered it', () => pressDb(doc.getElementById('reset_btn')), nativeOn(doc.getElementById('reset_btn')));
    const oppReady = nativeShown(doc.getElementById('done_siding2'));
    const menu = moreButton(); menu.textContent = 'Menu'; bar.append(menu, el('span', 'od-sep'));
    if (!G.solo) bar.append(el('span', `od-ready${oppReady ? ' in' : ''}`, `${playerName(G.player2) || 'Opponent'}: ${oppReady ? 'ready' : 'siding…'}`));
    tool('done', 'Done siding', 'Ready for the next game', () => pressDb(done), nativeShown(done) && nativeOn(done)).classList.add('od-go');
    box.append(bar);
    // Side and Extra Deck: one row each, cards as wide as that allows; the Main Deck takes the rest of the height.
    const W = lay.stageW - 24, H = lay.stageH - 64, n = key => Math.max(1, sideList(key).length), gap = 4;
    const rowCols = Math.max(15, n('side'), n('extra')), small = Math.floor(Math.min((W - gap * (rowCols - 1)) / rowCols, H * 0.17 / RATIO)), left = H - 2 * (Math.round(small * RATIO) + gap + 30) - 30;
    let best = { cw: 24, cols: 15 };
    for (let cols = 8; cols <= 24; cols++) {
      const rows = Math.ceil(n('deck') / cols), cw = Math.floor(Math.min((W - gap * (cols - 1)) / cols, (left - gap * rows) / rows / RATIO));
      if (cw > best.cw) best = { cw, cols };
    }
    for (const [, key, title] of SIDE_DECKS) {
      const { cw, cols } = key === 'deck' ? best : { cw: small, cols: rowCols }, ch = Math.round(cw * RATIO);
      const cards = sideList(key), part = el('section', `od-deck ${key}`), grid = el('div', 'grid');
      const kinds = kind => cards.filter(c => { try { return c.data('card_type') === kind; } catch { return false; } }).length;
      part.append(el('h3', '', `${title} · ${cards.length}${key === 'deck' ? `   Monsters ${kinds('Monster')} · Spells ${kinds('Spell')} · Traps ${kinds('Trap')}` : ''}`));
      grid.style.gridTemplateColumns = `repeat(${cols},${cw}px)`;
      cards.forEach((card, i) => {
        let info = {}; try { info = card.data() || {}; } catch {}
        const node = el('button', `od-sidecard${isOut(card) ? ' out' : ''}`), known = cardCatalog().names.get(refKey(info.name)) || info, face = catalogFace(known, cw);
        node.type = 'button'; node.style.width = `${cw}px`; node.style.height = `${ch}px`; node.dataset.deck = key; node.dataset.i = String(i); node.title = info.name || ''; node.setAttribute('aria-label', info.name || 'Card'); node.setAttribute('aria-pressed', String(isOut(card)));
        if (face) node.append(face); else node.append(el('span', 'nm', info.name || ''));
        if (isOut(card)) node.append(el('span', 'mark', key === 'side' ? 'In' : 'Out'));
        node.addEventListener('mouseenter', () => { if (lastLay?.mode === 'wide' && known.name) { inspect = null; pair = { a: { data: known }, b: null }; inspectorContent(shell.insp); } });
        node.addEventListener('pointerdown', event => startSide(event, node, key, i, cw, ch));
        node.addEventListener('click', event => { event.stopPropagation(); if (event.detail === 0) markSide(key, i); }); // keyboard; the pointer goes through startSide
        grid.append(node);
      });
      part.append(grid); box.append(part);
    }
    return box;
  }
  function raisePlan() { for (const node of doc.querySelectorAll('.dblite-duel-side')) node.style.setProperty('z-index', '2147483612', 'important'); }
  // A card dragged onto one of the other deck: both are marked and swapped at once.
  function startSide(event, node, key, i, cw, ch) {
    if (event.button) return;
    event.preventDefault(); event.stopPropagation();
    const held = sideList(key)[i]; sideDrag = { key, i, at: Date.now(), screen: screenOf() };
    const ghost = node.cloneNode(true); ghost.className = 'od-sidecard od-sideghost'; Object.assign(ghost.style, { width: `${cw}px`, height: `${ch}px` });
    let moved = false, over = null, overCard = null;
    const at = e => doc.elementFromPoint(e.clientX, e.clientY)?.closest?.('.od-sidecard:not(.od-sideghost)');
    const fits = target => !!target && (target.dataset.deck === 'side') !== (key === 'side') && sideKind(key, i) === sideKind(target.dataset.deck, Number(target.dataset.i));
    const follow = eachFrame(e => {
      const target = at(e);
      ghost.style.left = `${e.clientX - cw / 2}px`; ghost.style.top = `${e.clientY - ch / 2}px`;
      if (target !== over) { over?.classList.remove('hot'); over = fits(target) ? target : null; overCard = over ? sideList(over.dataset.deck)[Number(over.dataset.i)] : null; over?.classList.add('hot'); }
    });
    const on = e => {
      if (e.type !== 'blur' && e.pointerId != null && e.pointerId !== event.pointerId) return;
      if (e.type === 'pointermove') {
        if (!moved && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 6) return;
        if (!moved) { moved = true; root.append(ghost); }
        follow(e);
        return;
      }
      follow.flush();
      for (const type of ['pointermove', 'pointerup', 'pointercancel', 'blur']) window.removeEventListener(type, on);
      ghost.remove(); over?.classList.remove('hot'); sideDrag = null;
      // DuelingBook put another card there meanwhile (a swap's answer): nothing is marked.
      if (e.type !== 'pointerup' || screenOf() !== 'siding' || sideList(key)[i] !== held) { redraw(true); return; }
      if (!moved) { markSide(key, i); return; }
      const target = at(e), there = target && sideList(target.dataset.deck)[Number(target.dataset.i)];
      if (!fits(target) || over !== target || there !== overCard) { redraw(true); return; }
      // Only these two: marks of other cards are taken off first, and stay off.
      for (const [, k] of SIDE_DECKS) sideList(k).forEach((card, j) => { if (isOut(card)) markSide(k, j); });
      markSide(key, i); markSide(target.dataset.deck, Number(target.dataset.i));
      if (nativeOn(doc.getElementById('swap_btn'))) try { window.swapCardsE(); } catch (error) { warn(error); }
      redraw(true);
    };
    for (const type of ['pointermove', 'pointerup', 'pointercancel', 'blur']) window.addEventListener(type, on);
  }
  // Extra Deck cards swap only with Extra Deck cards of the Side Deck.
  function sideKind(key, i) { if (key === 'extra') return 'extra'; if (key === 'deck') return 'main'; try { return window.isExtraDeckCard?.(sideList(key)[i]) ? 'extra' : 'main'; } catch { return 'main'; } }
  function screenSignature(screen) {
    if (screen === 'siding') return JSON.stringify([SIDE_DECKS.map(([, key]) => sideList(key).map(card => { try { return `${card.data('object_id')}:${card.data('id')}${isOut(card) ? '*' : ''}`; } catch { return ''; } })), ['swap_btn', 'reset_btn', 'done_siding_btn', 'done_siding1', 'done_siding2'].map(id => { const n = doc.getElementById(id); return [nativeShown(n), nativeOn(n)]; }), !!doc.querySelector('.dblite-duel-side-button'), list(window.Cards).length]);
    if (screen === 'rps') return JSON.stringify([window.pickedRPS, ['rock1', 'paper1', 'scissors1'].findIndex(k => window.bottomChoice && same(window.bottomChoice, window[k])), rpsResult && [rpsResult.at, Date.now() - rpsResult.at < 3600], !!window.rock1, playerName(G.player2)]);
    let can = false; try { can = !!window.first?.hasClass?.('tp_card'); } catch {}
    return JSON.stringify([window.rpsWinner, can]);
  }
  function buildScreen(screen, lay) {
    const node = screen === 'siding' ? sidingScreen(lay) : screen === 'rps' ? rpsScreen() : firstScreen();
    const menu = el('div', 'od-screenmenu'); const more = moreButton(); more.textContent = 'Menu'; menu.append(more);
    shell.stage.replaceChildren(node, menu); keptNodes = new Map();
  }
  // DuelingBook's boxes, drawn here and answered through its own buttons. A watcher's "Duel Over" notice (#over) is the end card below,
  // in both looks (the DuelingBook look's copy of it is hidden meanwhile), never a box over the field; never on a replay page (the replay
  // view has its own end; DuelingBook's paused engine may show #over at the record's end).
  const DIALOGS = ['msg', 'over', 'confirm', 'input', 'combo'];
  function dialogNode() { return DIALOGS.map(id => doc.getElementById(id)).find(node => node && !(node.id === 'over' && (REPLAY || root?.dataset.look === 'db' || watching())) && nativeShown(node) && node.getBoundingClientRect().width); }
  // ---------- The end of a watched duel: a card at the side (user, 2026-12-02) ----------
  // Players sometimes go on after one admits defeat, so the field stays whole and usable: DuelingBook's Duel Over text, its View Replay
  // as the main action, and × answering its OK. In the Spellspeed look the card stands in the right column under the watchers' strip
  // or at the left when the log is closed. If neither column can hold it, reserve a narrow rail beside the field.
  // In the DuelingBook look it uses the card text panel; on a phone it goes at the top.
  const END_CARD_MIN = 160;
  let endCard = null, endDismissed = '';
  function updateEndCard() {
    if (!root) return;
    const over = doc.getElementById('over'), node = shownView && !REPLAY && watching() && over && nativeShown(over) && over.getBoundingClientRect().width ? over : null;
    const title = node?.querySelector('.title_txt')?.textContent.trim() || 'Duel Over', text = node ? dialogText(node).replace(/\n{2,}/g, '\n') : '';
    if (!node) endDismissed = '';
    const notice = title + text, shown = !!node && endDismissed !== notice;
    if (root.classList.contains('od-endcard-on') !== shown) root.classList.toggle('od-endcard-on', shown);
    if (!shown) {
      const rail = endCard?.box.dataset.at === 'rail';
      endCard?.box.remove(); endCard = null;
      if (rail) schedule();
      return;
    }
    const replay = replayButton();
    let at = 'log';
    if (root.dataset.look === 'db') at = 'db';
    else if (phoneMode()) at = 'top';
    else if (shell.log.classList.contains('od-col-closed')) at = lastLay.left >= END_CARD_MIN ? 'left' : 'rail';
    const sig = JSON.stringify([title, text, !!replay, at]);
    if (endCard?.sig !== sig) {
      endCard?.box.remove();
      const box = el('section', 'od-endcard'), head = el('div', 'od-endhead');
      box.setAttribute('role', 'status'); box.setAttribute('aria-label', title); box.dataset.at = at;
      const close = btn('\u00d7', () => { endDismissed = notice; updateEndCard(); pressDb(node.querySelector('.ok_btn')); }, 'od-endx');
      close.title = 'Dismiss'; close.setAttribute('aria-label', 'Dismiss'); close.dataset.act = 'end-dismiss';
      head.append(el('b', '', title), close); box.append(head);
      if (text) box.append(el('p', '', text));
      if (replay) { const go = btn('View replay', viewWatchedReplay, 'od-endgo'); go.dataset.act = 'view-replay'; box.append(go); }
      endCard = { box, sig, notice };
    }
    const box = endCard.box;
    if (at === 'log') { const strip = shell.log.querySelector('.od-social'); if (box.previousElementSibling !== strip || box.parentNode !== shell.log) { if (strip) strip.after(box); else shell.log.prepend(box); } }
    else if (at === 'left') { if (box.parentNode !== shell.left) shell.left.prepend(box); }
    else if (box.parentNode !== root) root.append(box);
    if (at === 'rail' && !lastLay.endRail) schedule();
    if (at === 'db') {
      // Over DuelingBook's card text box (our copy of #preview_txt): text to read, no control of DuelingBook's, Spellspeed's or DBuddy's.
      const r = root.querySelector('.od-dbc [data-db-id=preview_txt]')?.getBoundingClientRect(), ok = r && r.width >= 140 && r.height >= 60;
      const place = ok ? [r.left, r.top, r.width] : [8, 48, 260], css = { left: `${Math.round(place[0])}px`, top: `${Math.round(place[1])}px`, width: `${Math.round(place[2])}px` };
      for (const [k, v] of Object.entries(css)) if (box.style[k] !== v) box.style[k] = v;
    }
  }
  function clearPreviousEndCard() {
    if (!endCard) return;
    // The next game can start before DuelingBook removes the previous notice.
    endDismissed = endCard.notice;
    updateEndCard();
  }
  let dialogShown = null;
  const dialogText = node => { const body = node?.querySelector('.body_txt'); if (!body) return ''; const copy = body.cloneNode(true); copy.querySelectorAll('br').forEach(br => br.replaceWith('\n')); return copy.textContent.trim(); };
  function updateDialog() {
    updateEndCard();
    const node = shownView ? dialogNode() : null, id = node?.id || '';
    const sig = node ? JSON.stringify([id, node.querySelector('.title_txt')?.textContent, dialogText(node), [...(node.querySelector('select')?.options || [])].map(o => o.textContent)]) : '';
    if ((dialogShown?.sig || '') === sig) return;
    dialogShown?.box.remove(); dialogShown = null;
    if (!node) return;
    closeLayer();
    const box = el('div', 'od-modal'), card = el('div', 'od-dlg'), row = el('div', 'od-row'); box.dataset.dialog = id; card.setAttribute('role', 'dialog');
    card.append(el('h2', '', node.querySelector('.title_txt')?.textContent.trim() || 'DuelingBook'));
    const text = dialogText(node); if (text) card.append(el('p', '', text));
    let answered = false;
    const answer = cls => { if (answered || !nativeShown(node) || !node.getBoundingClientRect().width) return; answered = true; dialogShown?.box.remove(); dialogShown = null; pressDb(node.querySelector(cls)); setTimeout(updateDialog, 80); };
    let field = null;
    if (id === 'input') {
      const native = node.querySelector('.input_txt'); field = el('input'); field.type = native?.type === 'password' ? 'password' : 'text'; field.value = native?.value || ''; field.autocomplete = 'off';
      field.addEventListener('input', () => { if (native) native.value = field.value; });
      field.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); answer('.ok_btn'); } if (event.key === 'Escape') answer('.cancel_btn'); });
      card.append(field);
    }
    if (id === 'combo') {
      const native = node.querySelector('select'), choices = el('div', 'choices');
      [...(native?.options || [])].forEach((option, i) => { const b = btn(option.textContent, () => { native.selectedIndex = i; try { window.$?.(native).trigger('change'); } catch {} choices.querySelectorAll('button').forEach((x, j) => x.classList.toggle('on', j === i)); }, 'od-mi'); b.classList.toggle('on', native.selectedIndex === i); choices.append(b); });
      card.append(choices);
    }
    const add = (label, cls, go) => { const b = btn(label, () => answer(cls), `od-btn${go ? ' od-go' : ''}`); b.dataset.answer = label.toLowerCase(); row.append(b); return b; };
    let main;
    if (id === 'confirm') { add('No', '.no_btn'); main = add('Yes', '.yes_btn', true); }
    else if (id === 'input' || id === 'combo') { add('Cancel', '.cancel_btn'); main = add('OK', '.ok_btn', true); }
    else main = add('OK', '.ok_btn', true);
    card.append(row); box.append(card); root.append(box);
    box.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); answer(id === 'confirm' ? '.no_btn' : id === 'msg' || id === 'over' ? '.ok_btn' : '.cancel_btn'); } });
    dialogShown = { box, sig };
    (field || main).focus?.();
  }
  // DuelingBook's full log of this duel (its own record, yours included), searchable.
  function fullLog() {
    closeLayer();
    const panel = el('div', 'od-tokens od-full'), head = el('div', 'head'), rows = el('div', 'rows'), input = el('input'), chat = btn('Chat', () => { withChat = !withChat; chat.classList.toggle('on', withChat); render(); }, 'od-btn');
    let withChat = true, seen = -1; chat.classList.add('on');
    input.placeholder = 'Search the log'; input.setAttribute('aria-label', 'Search the log');
    const close = btn('×', closeLayer, 'od-x'); close.title = 'Close';
    head.append(el('b', '', 'Full duel log'), input, chat, close); panel.append(head, rows);
    const preview = el('aside', 'od-log-preview'); preview.hidden = true; panel.append(preview);
    let active = null, pinned = false;
    const dismiss = (restore = false) => {
      if (restore) active?.focus({ preventScroll: true });
      active?.setAttribute('aria-expanded', 'false'); active = null; pinned = false;
      preview.hidden = true; preview.replaceChildren(); preview.classList.remove('pinned');
    };
    const show = (button, pin = false) => {
      if (!button || pinned && !pin) return;
      const card = cardCatalog().names.get(refKey(button.textContent));
      if (!card) return;
      if (active !== button) {
        dismiss(); active = button;
        const width = 168, face = catalogFace(card, width);
        if (face) {
          const frame = el('div', 'od-bigcard'); Object.assign(frame.style, { width: `${width}px`, height: `${Math.round(width * RATIO)}px` });
          frame.append(face); preview.append(frame);
        } else preview.append(thumb(card));
        preview.append(el('strong', '', card.name), el('small', '', catalogStats(card)), el('div', 'tx', [card.pendulum_effect, card.effect].filter(Boolean).join('\n\n')));
        preview.setAttribute('aria-label', card.name); preview.hidden = false; button.setAttribute('aria-expanded', 'true');
      }
      if (pin && !pinned) {
        pinned = true; preview.classList.add('pinned');
        const closeCard = btn('×', () => dismiss(true), 'od-x'); closeCard.setAttribute('aria-label', 'Close card preview'); preview.append(closeCard); closeCard.focus({ preventScroll: true });
      }
    };
    const ref = target => target?.closest?.('.od-log-ref');
    rows.addEventListener('pointerover', e => { if (e.pointerType !== 'touch') show(ref(e.target)); });
    rows.addEventListener('focusin', e => show(ref(e.target)));
    rows.addEventListener('pointerout', e => { if (!pinned && active && !active.contains(e.relatedTarget) && active !== doc.activeElement) dismiss(); });
    rows.addEventListener('focusout', () => { if (!pinned) dismiss(); });
    rows.addEventListener('mousedown', e => { if (e.button === 1 && ref(e.target)) e.preventDefault(); });
    rows.addEventListener('auxclick', e => {
      const card = ref(e.target);
      if (e.button !== 1 || !card) return;
      e.preventDefault();
      if (pinned && card === active) dismiss(false); else show(card, true);
    });
    rows.addEventListener('click', e => show(ref(e.target), e.detail === 0 || e.pointerType === 'touch'));
    panel.dismissCard = () => { if (!active) return false; dismiss(true); return true; };
    const render = (append = false) => {
      const q = input.value.trim().toLowerCase(), all = list(G.duel_logs), end = nearBottom(rows) || !rows.childElementCount;
      const addOnly = append === true && seen >= 0 && seen <= all.length;
      if (!addOnly) { dismiss(); rows.replaceChildren(); } else rows.querySelector(':scope>.od-hint')?.remove();
      const start = addOnly ? seen : 0;
      seen = all.length;
      rows.append(...all.slice(start).map(e => {
        // A replay: your own private lines only while the hand setting shows your hand (audit A #2: Hands hidden named a Set card here).
        const own = e.username === window.username && (!RP || RP.show === 2 || RP.show === 1 && replayWho(e.username) === 'me'), text = plain(own && e.private_log || e.public_log || '').trim();
        if (!text || (e.type === 'chat' && !withChat) || (q && !`${e.username} ${text}`.toLowerCase().includes(q))) return null;
        const line = el('p', `od-fl ${whoOf(e.username) || 'sys'}${e.type === 'chat' ? ' chat' : ''}`), t = Math.max(0, Number(e.seconds) || 0);
        const words = el('span');
        let last = 0;
        for (const match of quotedNames(text)) {
          if (!cardCatalog().names.has(refKey(match[1]))) continue;
          words.append(text.slice(last, match.index + 1));
          const button = el('button', 'od-log-ref', match[1]); button.type = 'button'; button.setAttribute('aria-expanded', 'false'); words.append(button);
          last = match.index + match[0].length - 1;
        }
        words.append(text.slice(last));
        line.append(el('time', '', `${Math.floor(t / 60)}:${two(t % 60)}`), el('b', '', e.username || ''), words);
        return line;
      }).filter(Boolean));
      if (!rows.childElementCount) rows.append(el('p', 'od-hint', all.length ? 'Nothing found.' : 'DuelingBook has no log of this duel here.'));
      if (end) rows.scrollTop = rows.scrollHeight;
    };
    input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape') closeLayer(); });
    input.addEventListener('input', render);
    panel.addEventListener('pointerdown', event => event.stopPropagation()); panel.addEventListener('click', event => event.stopPropagation());
    render(); root.append(panel); layer = panel; rows.scrollTop = rows.scrollHeight; input.focus();
    const timer = setInterval(() => { if (layer !== panel) clearInterval(timer); else if (list(G.duel_logs).length !== seen) render(true); }, 700);
  }
  // Menu pictures: one line each, drawn here.
  const ICONS = { sort: 'M3 4h10M3 8h7M3 12h4', find: 'M7 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM10 10l4 4', table: 'M2 5l6-3 6 3-6 3zM2 9l6 3 6-3', options: 'M3 4h6M12 4h1M3 8h1M7 8h6M3 12h6M12 12h1M9 2.5v3M5 6.5v3M9 10.5v3', log: 'M4 2h8v12H4zM6 5h4M6 8h4M6 11h2', judge: 'M8 2v12M4 14h8M3 5h10M3 5l-1.5 4h3zM13 5l-1.5 4h3z', flag: 'M4 14V2l8 3-8 3', quit: 'M9 3H3v10h6M7 8h7M11 5l3 3-3 3', side: 'M3 5h9l-2-2M13 11H4l2 2', reset: 'M13 8a5 5 0 1 1-1.6-3.6M12 2v3h-3', draw: 'M3 8h10M5 5L2 8l3 3M11 5l3 3-3 3', replay: 'M5 3l8 5-8 5z', rematch: 'M3 7a5 5 0 0 1 9-2M13 9a5 5 0 0 1-9 2M12 2v3H9M4 14v-3h3', eye: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', clock: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 5v3l2 2', dot: 'M8 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z', back: 'M2 3h12v8H2zM6 14h4', look: 'M8 2a6 6 0 1 0 0 12c1.5 0 1.5-1.2 1-2s.2-2 1.5-2H12a2 2 0 0 0 2-2c0-3.3-2.7-6-6-6zM5 7.5h.01M7.5 5h.01M10.5 6h.01', sound: 'M2 6v4h3l4 3V3L5 6zM11.5 5.5a3.5 3.5 0 0 1 0 5' };
  const iconFor = label => ICONS[/^sort/i.test(label) ? 'sort' : /^find/i.test(label) ? 'find' : /^table/i.test(label) ? 'table' : /^options/i.test(label) ? 'options' : /^customize/i.test(label) ? 'look' : /^sounds:/i.test(label) ? 'sound' : /log$/i.test(label) ? 'log' : /judge|cancel call/i.test(label) ? 'judge' : /defeat|loss/i.test(label) ? 'flag' : /quit|back to/i.test(label) ? 'quit' : /siding/i.test(label) ? 'side' : /^(?:reset|new hand)/i.test(label) ? 'reset' : /rematch/i.test(label) ? 'rematch' : /draw$/i.test(label) ? 'draw' : /replay|^record/i.test(label) ? 'replay' : /^watcher/i.test(label) ? 'eye' : /^log times/i.test(label) ? 'clock' : /view$/i.test(label) ? 'back' : 'dot'];
  function icon(label) {
    const NS = 'http://www.w3.org/2000/svg', svg = doc.createElementNS(NS, 'svg'), path = doc.createElementNS(NS, 'path');
    svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('class', 'od-ico'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', iconFor(label)); svg.append(path);
    return svg;
  }
  // ---------- Replays: every position from the replay's own data (replay-model.js), DuelingBook's player left paused ----------
  // The model gives plain states; this makes them look like DuelingBook's players and cards, so the whole view reads them.
  const RATES = [1, 2, 4, 8], SILENT = /^(?:View|Stop viewing|Add watcher|Remove watcher|Rejoin duel|Left duel|Permission|Call admin|Cancel call|Resume |Pause |Stop good|Offer |Accept |Revoke )/;
  // A token's picture, from its number in the play (DuelingBook's own lists; its first token when the play has none).
  // A replay page may not have DuelingBook's token list: the basic tokens' folder is tried first, then the cards' tokens'.
  const tokenFound = new Map(), tokenImgs = new Map();
  function tokenPic(id, img = null) {
    const n = /^\d+$/.test(id ?? '') ? id : '1', basic = `${window.TOKEN_START || `${IMG}tokens/`}${n}.jpg`, named = `${window.CARD_TOKENS_START || `${IMG}card-tokens/`}${n}.jpg`;
    if (img) tokenImgs.set(n, [...(tokenImgs.get(n) || []), img]);
    if (list(window.TOKEN_IDS).length) return list(window.TOKEN_IDS).some(t => String(t) === n) ? named : basic;
    if (!tokenFound.has(n)) {
      tokenFound.set(n, basic);
      const probe = new Image();
      probe.onerror = () => { tokenFound.set(n, named); for (const shown of tokenImgs.get(n) || []) setImg(shown, named); lastSig = ''; schedule(); };
      setImg(probe, basic);
    }
    return tokenFound.get(n);
  }
  // The pictures of the cards this viewer sees where the replay stands, made while the page is idle, one card at a time. Nothing is
  // made ahead for a card not in sight there (a later Summon, a hidden hand): it is made when it is seen.
  const warmed = new Set();
  let warmRun = null;
  function warmAhead(pos) {
    if (!RP || typeof window.newCardFront !== 'function') return;
    const todo = [], seen = new Set(), soon = [], at = RP.model.states[pos];
    for (const cs of drawnCards(at)) {
      if (!cs.front) continue;
      soon.push(cs);
      const id = miniKey(cs);
      if (!id || seen.has(id) || warmed.has(id)) continue;
      seen.add(id); todo.push([id, cs]);
    }
    const run = warmRun = {}, idle = ms => new Promise(done => (window.requestIdleCallback ? window.requestIdleCallback(done, { timeout: ms }) : setTimeout(done, 12)));
    const next = () => {
      const job = run === warmRun && todo.shift();
      if (!RP || run !== warmRun) return;
      // Everything drawn: the cards of this position get their pictures on their own canvases now, so a step only moves them.
      if (!job) { if (!run.told) { run.told = true; idle(400).then(() => { if (run === warmRun && RP) for (const cs of soon) if (inSightNow(cs)) drawnBox(cs, 'board'); }); } return; }
      const [id, cs] = job;
      // Checked again when its turn comes: the replay may have moved, or the hands shown changed.
      if (!inSightNow(cs)) { setTimeout(next, 0); return; }
      warmed.add(id);
      miniCard(cs).then(() => setTimeout(next, 0));
    };
    for (let k = 0; k < 2; k++) setTimeout(next, 20 + 25 * k);
  }
  // The cards this viewer sees at a position, by key, under the hands shown (as canSee): a hand where it is shown or the card was
  // revealed, a face-down card where its player's hand is shown, a Graveyard always; never a Deck or an Extra Deck.
  const seenAt = new WeakMap();
  function seenCards(s) {
    let had = seenAt.get(s);
    if (had?.show === RP.show) return had.cards;
    const show = RP.show, cards = new Map(), me = RP.model.players[0];
    seenAt.set(s, had = { show, cards });
    const put = (id, ok) => { const cs = id != null ? s.cards[id] : null; if (cs && ok(cs)) cards.set(cs.key, cs); };
    for (const p of s.players) {
      const open = show === 2 || show === 1 && p.name === me, up = cs => open || cs.down !== true;
      p.hand.forEach(id => put(id, cs => open || cs.up === true)); p.grave.forEach(id => put(id, () => true));
      for (const z of ['banished', 'm', 's']) p[z].forEach(id => put(id, up));
      [p.field, p.pl, p.pr].forEach(id => put(id, up));
    }
    for (const id of [s.linkLeft, s.linkRight]) put(id, cs => show === 2 || show === 1 && cs.controller === me || cs.down !== true);
    return cards;
  }
  // Of those, what the board itself draws there: the hands, the zones and the top of each pile (an open list shows the rest with
  // DuelingBook's own fronts).
  function drawnCards(s) {
    const seen = seenCards(s), out = [], put = id => { const cs = id != null ? s.cards[id] : null; if (cs && seen.get(cs.key) === cs) out.push(cs); };
    for (const p of s.players) { p.hand.forEach(put); p.m.forEach(put); p.s.forEach(put); [p.field, p.pl, p.pr, p.grave[0], p.banished[0]].forEach(put); }
    put(s.linkLeft); put(s.linkRight);
    return out;
  }
  const inSightNow = cs => !!RP && seenCards(RP.model.states[RP.pos]).get(cs.key)?.front === cs.front;
  function replayCard(key) {
    let made = null, state = null, players = null;
    const node = doc.createElement('div'), find = node.querySelector.bind(node);
    const record = () => state?.front || null, face = { data: k => (k === undefined ? record() || {} : k === 'initialized' ? !!record() : record()?.[k]) };
    const card = { 0: node, length: 1, rp: true,
      data: k => { switch (k) {
        case 'id': return card.id; case 'cardfront': return face; case 'face_down': return state?.down === true; case 'face_up': return state?.up === true; case 'inDEF': return !!state?.def;
        case 'owner': return players?.[state?.owner]; case 'controller': return players?.[state?.controller]; case 'xyz_arr': return card.mats; case 'counters': return state?.counters || 0;
        case 'sleeve': return players?.[state?.owner]?.sleeve; case 'new_atk': return state?.cur?.atk; case 'new_def': return state?.cur?.def; case 'prev_ids': return [];
        default: return undefined; } },
      set(id, s, ps) { card.id = id; state = s; players = ps; } };
    // DuelingBook's own card face, made when it is first drawn.
    node.querySelector = sel => {
      if (record() !== made) { made = record(); node.replaceChildren(); try { const f = made && window.newCardFront?.(); if (f) { f.initializeFromData({ ...made }); f.addClass?.('cardfront'); if (state?.token) { const img = f[0].querySelector('img.pic'); if (img) setImg(img, tokenPic(state.tokenId, img)); } node.append(f[0]); } } catch (error) { warn(error); } }
      return find(sel);
    };
    return card;
  }
  function startReplay(text) {
    if (!REPLAY || !window.SpellspeedReplayModel) return;
    let json; try { json = JSON.parse(text); } catch { return; }
    if (!Array.isArray(json?.plays) || json.tag_duel || json.action === 'Error') return;
    let model; try { model = window.SpellspeedReplayModel.build(json); } catch (error) { warn(error); return; }
    if (model.states.length < 2) return;
    const [a, b] = model.players, known = new Map();
    for (const s of model.plays) { const c = s?.card; if (c?.name && !known.has(refKey(c.name))) known.set(refKey(c.name), c); }
    const players = { [a]: { username: a, sleeve: json.player1?.sleeve }, [b]: { username: b, sleeve: json.player2?.sleeve } };
    // One replay session: the same text again is the same replay; another one replaces it, its bar and its timers.
    if (RP?.text === text) return;
    if (RP) { clearTimeout(RP.timer); clearTimeout(RP.auto); RP.playing = false; bar?.remove(); bar = null; closeLayer(); clearToasts(); }
    miniForget();
    RP = { text, auto: 0, json, model, pos: -1, total: model.plays.length, cards: new Map(), players, catalog: [...known.values()], playing: false, speed: 1, timer: 0, world: null, show: 2, mine: '', log: [], turns: [], games: [{ pos: 0, game: 1 }], phases: [] };
    if (SHOW) RP.show = 1;
    else try { const s = localStorage.getItem('dblite-own-replay-hands'); if (s !== null && ['0', '1', '2'].includes(s)) RP.show = Number(s); } catch {}
    let turn = 0;
    model.plays.forEach((p, i) => {
      if (p.play === 'Begin next duel' || p.play === 'Back to RPS') { RP.games.push({ pos: i + 1, game: RP.games.length + 1 }); turn = 0; }
      else if (p.play === 'Pick first' || p.play === 'Start turn') RP.turns.push({ pos: i + 1, turn: ++turn, who: model.states[i + 1].turnPlayer || p.username, game: RP.games.length });
      else if (/^Enter (DP|SP|M1|BP|M2|EP)$/.test(p.play)) RP.phases.push({ pos: i + 1, phase: p.play.slice(6) });
    });
    ensureNodes(); RP.nodes = []; world(0); buildReplayLog();
    // The end of the first deal, not an empty table: DuelingBook shows the duel from there too.
    const first = RP.turns[0]?.pos || 0;
    if (SHOW) { seekReplay(0, false); root.classList.add('od-rp', 'od-show'); }
    else {
      buildBar(); seekReplay(first, false); root.classList.add('od-rp');
      // Autoplay after the start, unless the player paused, moved or left first (any transport call cancels it), or another replay came.
      const session = RP; RP.auto = setTimeout(() => { if (RP !== session || !session.auto) return; session.auto = 0; playReplay(true); }, 500);
      setTimeout(() => drawMinis().catch(warn), 1500);
    }
    // What both players could know, for the readers of the board: made in idle time from the start.
    if (window.DBLiteWatch && RP.show !== 0) replayLogSoon(0, () => watchSoon());
  }
  // The state after `pos` plays, as DuelingBook's globals.
  function world(pos) {
    const s = RP.model.states[pos], P = RP.players, byId = new Map(), gone = RP.game !== s.game ? null : RP.cards;
    RP.game = s.game;
    const card = id => {
      if (id == null || !s.cards[id]) return null;
      let c = byId.get(String(id)); if (c) return c;
      const cs = s.cards[id]; c = RP.cards.get(cs.key); if (!c) RP.cards.set(cs.key, c = replayCard(cs.key));
      byId.set(String(id), c); c.set(id, cs, P); c.mats = cs.mats.map(card).filter(Boolean);
      return c;
    };
    const all = ids => ids.map(card).filter(Boolean);
    s.players.forEach((p, i) => {
      const o = P[p.name]; Object.assign(o, { lifepoints: p.lp, hand_arr: all(p.hand), main_arr: all(p.deck), extra_arr: all(p.extra), grave_arr: all(p.grave), banished_arr: all(p.banished), fieldSpell: card(p.field), pendulumLeft: card(p.pl), pendulumRight: card(p.pr), skillCard: card(p.skill), still_good: false });
      for (let n = 1; n <= 5; n++) { const m = o[`m${n}`] = card(p.m[n - 1]); o[`s${n}`] = card(p.s[n - 1]); const cs = m && s.cards[m.id]; o[`m${n}_txt`] = { text: () => (cs?.cur ? `${cs.cur.atk}/${cs.cur.def}` : '') }; }
      o.all_cards_arr = Object.keys(s.cards).filter(id => s.cards[id].owner === p.name).map(card);
    });
    const [a, b] = RP.model.players, W = RP.world || (RP.world = {});
    Object.assign(W, { player1: P[a], player2: P[b], linkLeft: card(s.linkLeft), linkRight: card(s.linkRight), turn_player: P[s.turnPlayer] || null, players: [P[s.turnPlayer] || P[a]], currentPhase: s.phase || '', turnCount: s.turn, currentLabel: 'duel_start2',
      duel_active: true, duelId: `replay${RP.json.id ?? ''}`, duelist: false, solo: false, links: RP.json.links !== 0 && RP.json.links !== false, actionsQueue: [],
      // The replay's board, as DuelingBook's startDuel reads its format (rules.js duelBoard): Speed, Rush, Goat / Edison / Genesys.
      duelFormat: String(RP.json.format || ''), speed: ['su', 'sr'].includes(RP.json.format), rush: !!RP.json.rush || ['ru', 'rr'].includes(RP.json.format), stopQueue: false, attacking_card: null, overlaying_card: null, tag_duel: false,
      getStatsTextByCard: c => { const cs = c && s.cards[c.id]; return cs?.cur ? { length: 1, text: () => `${cs.cur.atk}/${cs.cur.def}` } : null; } });
    if (W.viewing === undefined) {
      W.viewing = '';
      // DuelingBook's own log up to here: put together when something asks for it, not at every step.
      let logsAt = -1, logs = [];
      Object.defineProperty(W, 'duel_logs', { configurable: true, get: () => { if (logsAt !== RP.pos) { logsAt = RP.pos; logs = RP.model.plays.slice(0, RP.pos).flatMap(p => [].concat(p.log || []).map(l => ({ ...l, seconds: p.seconds }))); } return logs; } });
      W.exitViewing = () => { W.viewing = ''; W.viewing_card_with_materials = null; };
      for (const [fn, title] of [['viewGY', 'Graveyard'], ['viewBanished', 'Banished'], ['viewGY2', "Opponent's Graveyard"], ['viewBanished2', "Opponent's Banished"], ['viewED2', "Opponent's Extra Deck"]]) W[fn] = () => { W.viewing = title; };
      W.cardMenuClicked = (c, play) => { W.viewing = play === 'View deck' ? 'Deck' : play === 'View ED' ? 'Extra Deck' : ''; };
      W.viewMaterials = m => { W.viewing_card_with_materials = allCards(G).find(c => includes(data(c, 'xyz_arr'), m)) || null; W.viewing = 'Xyz Materials'; };
    }
    RP.pos = pos;
    return s;
  }
  const replayWho = name => (name === RP.model.players[0] ? 'me' : name === RP.model.players[1] ? 'opp' : 'sys');
  // One entry per play, with the play's number: a click on a line goes there. Written as the viewer of `show` reads it (canSee
  // under that hand setting): a card that viewer cannot see at a play is not named, numbered or guessed at there. Made once per
  // hand setting; Hands hidden (0) is what both players could know, and is what the readers of the board are given.
  // Made in slices: `slice(ms)` goes on for about that long and gives the log once it is whole (null until then). Each slice puts
  // DuelingBook's globals back at the position shown, so the page may redraw between two slices.
  function logBuilder(show) {
    const banished = new WeakMap(), guess = guessing(), fxAll = [], fxAt = [], caused = [], log = [], uses = [], told = new Set();
    let i = 0, a = 0, c = 0;
    const one = (play, i) => {
      const at = (Number(play.seconds) || 0) * 1000 + 1, add = e => log.push({ ...e, at, pos: i + 1, game: RP.model.states[i + 1].game });
      const text = typeof play.message === 'string' ? plain(play.message).trim() : '';
      if (play.play === 'Duel message') { if (text) add({ type: 'chat', who: replayWho(play.username), name: play.username || '', text }); return; }
      if (play.play === 'Watcher message') { if (text) add({ type: 'chat', who: 'watch', name: play.username || '', text }); return; }
      if (SILENT.test(play.play)) return;
      const t = RP.turns.find(x => x.pos === i + 1);
      if (guess && (t || /^Enter /.test(play.play) || /^(?:Begin next duel|Back to RPS|Siding)$/.test(play.play))) { const st = RP.model.states[i + 1]; fxAll.push({ play: t ? 'Start turn' : play.play, player: play.username, game: st.game, turn: st.turn, turnPlayer: st.turnPlayer, phase: st.phase }); }
      if (t) { add({ type: 'turn', n: t.turn, name: t.who || '', who: replayWho(t.who) }); return; }
      if (/^Enter /.test(play.play)) { add({ type: 'phase', phase: play.play.slice(6) }); return; }
      if (play.play === 'Thinking' || play.play === 'Good') { add({ type: 'sig', who: replayWho(play.username), kind: play.play === 'Good' ? (play.long ? 'keep' : 'ok') : 'think', name: play.username || '', text: SIGNALS[play.play === 'Good' ? (play.long ? 'keep' : 'ok') : 'think'] }); return; }
      let e = null;
      try { world(i); const note = noteBefore(play, G, banished), board = guess && note ? fxBoard(note.play, note.user) : null; world(i + 1); e = note && resolveEntry(note, G, banished); if (guess && note) { const at = fxAll.push({ ...fxEvent(note, G), game: RP.model.states[i + 1].game }) - 1; if (e && fxAsks(note, fxAll[at])) fxAt.push([at, log.length]); else if (e && board) caused.push([at, log.length, board]); } } catch (error) { warn(error); }
      if (e) add(e);
      else { const l = [].concat(play.log || [])[0]; const line = plain(l?.public_log || text || '').trim(); if (line && !/^(?:End turn)$/.test(play.play)) add({ type: 'sys', who: 'sys', text: `${play.username ? `${play.username}: ` : ''}${line}` }); }
    };
    const guessed = (at, i) => { try { const g = fxGuess(fxAll, at); if (g) { log[i].fx = fxText(g); log[i].fxWhy = g.why; log[i].g = fxTold(g, g.sure ? 'sure' : 'likely', log[i].name, fxAll[at].player, log[i].key); if (g.nSure) fxAll[at].n = g.n; if (g.sure) fxAll[at].part = g.part; uses.push({ ...g, pos: log[i].pos, game: fxAll[at].game, turn: fxAll[at].turn, user: fxAll[at].player, name: fxAll[at].name, id: fxAll[at].cardId, record: fxAll[at].record }); } } catch (error) { warn(error); } };
    const cause = (at, i, board) => {
      try {
        const g = fxCause(fxAll, at, board);
        if (!g || g.plays.some(k => told.has(`${g.id}|${g.n}|${k}`))) return;
        for (const k of g.plays) told.add(`${g.id}|${g.n}|${k}`);
        log[i].fx = g.text; log[i].fxWhy = g.why; log[i].g = fxTold(g, 'derived', g.name, g.user, g.id);
        if (g.sure) uses.push({ n: g.n, part: g.part, label: g.label, pos: log[i].pos, game: fxAll[at].game, turn: fxAll[at].turn, user: g.user, name: g.name, id: g.id, record: g.record });
      } catch (error) { warn(error); }
    };
    return budget => {
      const until = performance.now() + budget, keep = RP.pos, was = RP.show, outer = looked;
      RP.show = show; looked = null;
      try {
        for (const plays = RP.model.plays; i < plays.length;) { one(plays[i], i); i++; if (performance.now() >= until) return null; }
        for (; a < fxAt.length;) { guessed(...fxAt[a]); a++; if (performance.now() >= until) return null; }
        for (; c < caused.length;) { cause(...caused[c]); c++; if (performance.now() >= until) return null; }
      } finally { RP.show = was; if (keep >= 0) world(keep); looked = outer; }
      return { log, uses };
    };
  }
  // The whole log for `show`, now (the first one of a replay, or a slow build finished at once).
  function replayLogAt(show) {
    const made = RP.logs ||= {};
    if (made[show]) return made[show];
    const job = RP.logJobs?.[show], out = (job ? job.slice : logBuilder(show))(Infinity);
    return logMade(show, out);
  }
  function logMade(show, out) {
    RP.logs[show] = out;
    const job = RP.logJobs?.[show];
    if (job) { delete RP.logJobs[show]; for (const fn of job.waiting) { try { fn(out); } catch (error) { warn(error); } } }
    return out;
  }
  // The log for `show` made while the page is idle, LOG_SLICE ms at a time; `done(made)` when it is whole (at once if it is).
  const LOG_SLICE = 8;
  function replayLogSoon(show, done = null) {
    const made = RP.logs ||= {}, jobs = RP.logJobs ||= {};
    if (made[show]) { done?.(made[show]); return made[show]; }
    let job = jobs[show];
    if (!job) {
      const mine = RP, slice = logBuilder(show), later = fn => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 250 }) : setTimeout(fn, 0));
      job = jobs[show] = { slice, waiting: [] };
      const step = () => { if (RP !== mine || jobs[show] !== job) return; let out = null; try { out = slice(LOG_SLICE); } catch (error) { warn(error); out = { log: [], uses: [] }; } if (out) logMade(show, out); else later(step); };
      later(step);
    }
    if (done) job.waiting.push(done);
    return null;
  }
  function buildReplayLog(made = replayLogAt(RP.show), show = RP.show) {
    RP.log = made.log; RP.fxUses = made.uses; RP.logShow = show;
    entries = []; shell.list.replaceChildren(); shell.talk.replaceChildren(); RP.nodes = [];
    for (const e of RP.log) {
      const line = entryNode(e); line.dataset.pos = String(e.pos); line.classList.add('od-go');
      line.__home = shell.list; if (e.pos <= RP.pos) shell.list.append(line); RP.nodes.push([e.pos, line]);
      if (e.type === 'chat') { const say = el('p', `od-say ${e.who}`); say.append(el('b', '', e.name), el('span', 'msg', e.text), timeNode(e.at)); say.__home = shell.talk; if (e.pos <= RP.pos) shell.talk.append(say); RP.nodes.push([e.pos, say]); }
    }
  }
  function showReplayLog() {
    // Only the lines between the last position and this one change.
    const nodes = RP.nodes, shownAs = RP.logAt ?? -2;
    // Lines of later positions are not in the page at all (a hidden row still held a future summon's name: review #4).
    const reset = shownAs === -2 || RP.logOf !== nodes;
    let next = reset ? 0 : RP.logNext;
    if (reset) {
      while (next < nodes.length && nodes[next][0] <= RP.pos) next++;
      for (let i = next; i < nodes.length; i++) if (nodes[i][1].parentNode) nodes[i][1].remove();
    } else if (RP.pos > shownAs) {
      // On a jump, attach each history's rows together. An ordinary step can append its single row directly.
      const batch = next + 1 < nodes.length && nodes[next + 1][0] <= RP.pos;
      const lines = batch ? doc.createDocumentFragment() : shell.list, chat = batch ? doc.createDocumentFragment() : shell.talk;
      while (next < nodes.length && nodes[next][0] <= RP.pos) {
        const node = nodes[next++][1];
        if (!node.isConnected) (node.__home === shell.talk ? chat : lines).append(node);
      }
      if (batch && lines.firstChild) shell.list.append(lines);
      if (batch && chat.firstChild) shell.talk.append(chat);
    } else {
      while (next > 0 && nodes[next - 1][0] > RP.pos) nodes[--next][1].remove();
    }
    RP.logMoved = RP.logMoved || RP.logNext !== next || RP.logOf !== nodes;
    RP.logAt = RP.pos; RP.logOf = nodes; RP.logNext = next;
    if (RP.logMoved) watchNote();
    let last = null;
    for (let i = next - 1; i >= 0 && !last; i--) if (nodes[i][1].parentNode === shell.list) last = nodes[i][1];
    if (RP.logNow !== last) { RP.logNow?.classList.remove('now'); last?.classList.add('now'); RP.logNow = last; }
  }
  // Scrolling lays the page out: after everything else of a step, and only when lines came or went.
  function scrollReplayLog() {
    if (!RP.logMoved) return;
    RP.logMoved = false;
    shell.list.scrollTop = 1e7; shell.talk.scrollTop = 1e7;
  }
  function seekReplay(pos, moving = true) {
    pos = Math.max(0, Math.min(RP.total, Math.round(pos)));
    if (viewer && !moving && !RP.playing) closeViewer(false);
    const from = RP.pos, step = moving && Math.abs(pos - from) <= 3, now = performance.now();
    // A recorded public flight already shows this movement. Silent bookkeeping may precede the
    // play. Leave other steps and their usual move / reveal animations alone.
    const filmed = step && recordingOwn && pos > from && window.DBETTERRecorder?.animates?.(RP.model.plays[pos - 1], pos - 1);
    if (!step || pos < from) clearReveals();
    RP.snapHand = !step || !!filmed;
    RP.pace = step ? Math.max(0.35, Math.min(1, (now - (RP.steppedAt ?? -1e4)) / 340)) : 1; RP.steppedAt = now;
    world(pos);
    // A step: the faces of what is seen here, made now from pictures decoded beforehand (predecode), are drawn whole in its first
    // frame. A jump leaves them to idle time (warmAhead).
    if (step && typeof window.newCardFront === 'function') for (const cs of drawnCards(RP.model.states[pos])) if (cs.front) miniNow(cs);
    if (!step) { lastMode = ''; wasAt = new Map(); oppShown = -1; flights.clear?.(); stopAttack(); }
    if (filmed) { lastMode = ''; oppShown = -1; }
    lpShown = step ? lpShown : null;
    // Where the cards are is read before anything is written; then log, bar and board are laid out once for all three.
    if (step && shownView && lastMode && !drag) measured = measure();
    showReplayLog(); renderBar();
    try { redraw(true); } finally { measured = null; }
    warmAhead(pos); predecode(pos);
    try { updateUsed(); } catch (error) { warn(error); }
    if (step && pos > from) { for (let i = from; i < pos; i++) replayEffect(RP.model.plays[i], i, filmed && i === pos - 1); for (const u of RP.fxUses || []) if (u.part && u.pos > from && u.pos <= pos) { const card = allCards(G).find(c => keyOf(c) === u.id); if (card) popPart(data(card, 'id'), u.n, u.part); } }
    tellReaders(RP.playing ? 'play' : 'position');
    scrollReplayLog();
  }
  // What a play looks like when it is played forward, one at a time.
  // Where a card lay in a position of the replay: { who, zone, down }.
  function replayPlace(s, id) {
    const cs = s && id != null ? s.cards[id] : null, has = ids => Array.isArray(ids) && ids.some(x => String(x) === String(id));
    if (!cs) return null;
    for (const [k, p] of s.players.entries()) {
      const at = has(p.hand) ? 'Hand' : has(p.grave) ? 'GY' : has(p.banished) ? 'Banished' : has(p.deck) ? 'Deck' : has(p.extra) ? 'Extra Deck' : has([p.field]) ? 'Field' : has(p.m) ? 'M' : has(p.s) || has([p.pl, p.pr]) ? 'S' : '';
      if (at) return { who: k ? 'opp' : 'me', zone: at, down: cs.down === true && /^(?:M|S|Field)$/.test(at) };
    }
    return has([s.linkLeft, s.linkRight]) ? { who: cs.controller === RP.model.players[1] ? 'opp' : 'me', zone: 'EMZ', down: cs.down === true } : null;
  }
  // The recorder draws on the board being recorded. Both layouts give their cells these physical
  // spot names; DuelingBook's camera does not use the Spellspeed layout's hand coordinates.
  function recordingSpot(state, id, material = true) {
    for (const [seat, p] of state.players.entries()) {
      const side = seat ? 'opp' : 'me';
      for (const zone of ['hand', 'deck', 'extra', 'grave', 'banished', 'm', 's']) {
        const index = p[zone].indexOf(id);
        if (index >= 0) return { spot: side + '-' + zone + (zone === 'm' || zone === 's' ? index + 1 : ''), index, count: p[zone].length };
      }
      for (const [key, zone] of [['field', 'f'], ['pl', 'pl'], ['pr', 'pr'], ['skill', 'skill']])
        if (p[key] === id) return { spot: side + '-' + zone };
    }
    for (const [key, zone] of [['linkLeft', 'll'], ['linkRight', 'lr']])
      if (state[key] === id) return { spot: (state.cards[id].controller === RP.model.players[1] ? 'opp-' : 'me-') + zone };
    if (material) {
      const host = Object.keys(state.cards).find(key => state.cards[key].mats?.includes(id));
      if (host != null) return recordingSpot(state, Number(host), false);
    }
    return null;
  }
  function recordingBox(place) {
    if (!place) return null;
    const { spot, index, count } = place;
    const cell = spotNode(spot) || (/-(ll|lr)$/.test(spot) && shell.stage.querySelector(`[data-spot$="-${spot.slice(-2)}"]`));
    const box = cell?.getBoundingClientRect();
    if (!box?.width || !box.height) return null;
    if (!spot.endsWith('-hand')) return { x: box.left, y: box.top, width: box.width, height: box.height };
    const opp = spot === 'opp-hand', lay = lastLay;
    // Concealed hands disclose their location, never which sleeve got a known card after a shuffle.
    const visible = RP.show === 2 || RP.show === 1 && !opp;
    const slot = visible ? index : Math.floor((count - 1) / 2);
    if (opp) {
      const width = lay.oppW || Math.round(lay.cw * .9), height = lay.oppH || Math.round(width * RATIO);
      if (cell.classList.contains('od-oppline')) return { x: box.left + (box.width - width) / 2, y: box.top + (box.height - height) / 2, width, height };
      const slots = lay.oppSlots ? lay.oppSlots(count) : handSteps(count, width, lay.boardW, Math.max(2, Math.round(lay.gap / 2)));
      return { x: box.left + (slots.positions?.[slot] ?? slots.start + slots.step * slot), y: box.top + lay.peekH - height, width, height };
    }
    const strip = handBox(cell), plan = lay.db ? handSlots(count, lay) : handPlan(count, lay.handW, lay.handRoom, lay.gap, lay.mode === 'phone' ? 44 : 0, lay.handRowsMax).positions;
    const position = plan[slot];
    if (!position) return null;
    const top = lay.mode === 'phone' ? position.row * (lay.handH + lay.gap) : handSlotTop(slot, count, lay);
    return { x: strip.left + position.x, y: strip.top + top, width: lay.handW, height: lay.handH };
  }
  function recordingMove(play, index, publicName) {
    if (!RP || !shownView || !lastLay || !Number.isInteger(index) || RP.model.plays[index] !== play || play?.id == null) return null;
    const before = RP.model.states[index], after = RP.model.states[index + 1], card = before.cards[play.id];
    if (!card || !after || before.game !== after.game) return null;
    // Replays renumber the whole hand on some searches. The model preserves the same physical
    // card's key through the shuffle, including when its old ID is immediately reused.
    const next = after.cards[play.id]?.key === card.key ? play.id : Number(Object.keys(after.cards).find(id => after.cards[id].key === card.key));
    const source = recordingSpot(before, play.id), destination = recordingSpot(after, next);
    if (!source || !destination || source.spot === destination.spot) return null;
    const from = recordingBox(source), to = recordingBox(destination);
    if (!from || !to) return null;
    // An event may contain private card data even for a face-down banish. Only the name actually
    // printed for the moved card in this action's PUBLIC line authorizes a picture in the recording.
    const named = typeof publicName === 'string' && publicName && [].concat(play.log || []).some(row =>
      row?.type === 'duel' && window.DBLiteRules.publicMoveName(row.public_log) === publicName);
    if (!named) return { from, to, image: null, kind: 'back' };
    // The recorder can hide the stationary copy during its flight. Resolve after the board
    // redraw, and only while this very card is visible in the expected hand or field slot.
    const arrival = () => {
      if (!RP || !shownView || !/-(?:hand|[ms][1-5]|f|pl|pr|ll|lr|skill)$/.test(destination.spot)) return null;
      const current = RP.model.states[RP.pos], face = current.cards[next];
      if (face?.key !== card.key || face.front?.name !== publicName || recordingSpot(current, next)?.spot !== destination.spot) return null;
      if (destination.spot.endsWith('-hand') ? !(RP.show === 2 || RP.show === 1 && destination.spot === 'me-hand') : face.down) return null;
      return spotNode(destination.spot)?.querySelector(`:scope > .od-card:not(.under)[data-card-id="${next}"]`) || null;
    };
    const known = [after.cards[next], card].find(c => c?.front?.name === publicName);
    const portrait = known && minis.get(miniKey(known));
    if (portrait) return { from, to, image: portrait, kind: 'card', arrival };
    // The mini cache can be cold after a seek or when a buried card has never been drawn on
    // this board. Build the print from the same authorized definition as the card overview.
    const record = known?.front || (play.card?.name === publicName ? play.card : cardCatalog().names.get(refKey(publicName)));
    if (record?.name === publicName && record.card_type) {
      try {
        const face = catalogFront({ ...record });
        if (face) { face.classList.add('cardfront'); return { from, to, image: face, kind: 'native', arrival }; }
      } catch (error) { warn(error); }
    }
    const print = Number(record?.id);
    return { from, to, image: print > 0 ? `${IMG}low-res/${print}.jpg` : artNamed(publicName) || null, kind: 'art', arrival };
  }
  // A replay record carries every card's name; only what this viewer's log names at that play may be shown (review #1: a card
  // banished face-down and returned to the hand showed its name although the log said "Returned banished card").
  function replayTold(d, i) {
    if (RP.logShow !== RP.show || !Array.isArray(RP.log) || typeof d?.card?.name !== 'string') return false;
    const at = i == null ? RP.pos : i + 1;
    return RP.log.some(e => e.pos === at && e.type === 'play' && !e.hidden && e.name === d.card.name);
  }
  function replayEffect(d, i = null, filmed = false) {
    playNoted();
    // After the frame that shows the play: the sound's own check of DuelingBook's mute button lays the page out.
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(() => replaySound(d), 0)); else replaySound(d);
    if (filmed) return;
    const p = RP.players[d.username], card = d.id != null ? findCard(d.id) : null;
    try {
      if (d.play === 'Declare') { revealDeclared(p, d); playEffect({ play: 'Declare', id: d.id }); }
      else if (d.play === 'Target card') targetEffect(p, d);
      else if (/^To hand/.test(d.play) || d.play === 'Reveal') { if (replayTold(d, i)) revealAdd(p, card, d); }
      else if (d.play === 'Shuffle deck') shuffleDeckEffect(p);
      else if (d.play === 'Shuffle hand') shuffleHandEffect(p);
      else if (d.play === 'Thinking' || d.play === 'Good') { const who = sideOf(p), kind = d.play === 'Good' ? 'ok' : 'think'; signals.set(p, { kind, at: Date.now() }); if (who) popSignal(kind, who); setTimeout(() => redraw(true), 2300); }
      else if (d.play === 'Die') rollDie(p, d);
      else if (d.play === 'Coin') flipCoin(p, d);
      else if (d.play === 'Attack' || d.play === 'Attack directly') attackTrail({ ...noteBefore(d, G), play: d.play });
      else if (/^Start turn|^Pick first/.test(d.play)) { const t = RP.turns.find(x => x.pos === RP.pos); if (t) turnEffect(t.who === RP.model.players[0], t.turn, t.who); }
      else if (/^Enter /.test(d.play)) phaseEffect();
      else { const was = i == null ? null : replayPlace(RP.model.states[i], d.id); playEffect({ play: d.play, id: d.id, from: was, down: was?.down }); }
    } catch (error) { warn(error); }
  }
  const silentPlay = i => { const p = RP.model.plays[i]; return !p || SILENT.test(p.play) || p.play === 'Duel message' || p.play === 'Watcher message'; };
  // Steps asked for within one frame are drawn once, at the last of them: fast clicks never queue up behind the drawing.
  let stepsDue = 0, stepQueued = false;
  const keepTransport = () => { if (RP?.auto) { clearTimeout(RP.auto); RP.auto = 0; } };
  function stepReplay(n) {
    keepTransport();
    stepsDue += n;
    if (stepQueued) return;
    stepQueued = true;
    const run = () => { stepQueued = false; const due = stepsDue; stepsDue = 0; if (due && RP) stepBy(due); };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run); else run();
  }
  function stepBy(due) {
    const n = due > 0 ? 1 : -1;
    for (let k = Math.abs(due); k > 1; k--) { let pos = RP.pos + n; while (pos > 0 && pos < RP.total && silentPlay(pos - (n > 0 ? 1 : 0))) pos += n; world(Math.max(0, Math.min(RP.total, pos))); }
    let pos = RP.pos;
    if (n > 0) { pos++; while (pos < RP.total && silentPlay(pos - 1)) pos++; }
    else { pos--; while (pos > 0 && silentPlay(pos - 1)) pos--; }
    const jump = Math.abs(pos - RP.pos) > 3;
    if (jump && Math.abs(pos - RP.pos) < 40) { world(n > 0 ? pos - 1 : pos + 1); }
    seekReplay(pos);
  }
  function turnReplay(n) {
    keepTransport();
    const t = n < 0 ? RP.turns.filter(x => x.pos < RP.pos - (RP.playing ? 1 : 0)).pop() : RP.turns.find(x => x.pos > RP.pos);
    seekReplay(t ? t.pos : n < 0 ? 0 : RP.total, false);
  }
  function gameReplay(g) { keepTransport(); const at = RP.games[g]; const t = RP.turns.find(x => x.game === g + 1); if (at) seekReplay(t ? t.pos : at.pos, false); }
  function playReplay(on) {
    keepTransport();
    clearTimeout(RP.timer); RP.playing = !!on && RP.pos < RP.total; renderBar();
    if (RP.playing) nextReplay();
  }
  function nextReplay() {
    const plays = RP.model.plays; let i = RP.pos;
    while (i < RP.total && silentPlay(i)) i++;
    const now = plays[RP.pos - 1], next = plays[i], gap = next && now ? (Number(next.seconds) - Number(now.seconds)) * 1000 : 0;
    const wait = Math.max(420, Math.min(1500, Number.isFinite(gap) ? gap : 700)) / RP.speed;
    const reading = recordingOwn ? window.DBETTERRecorder?.captionDelay?.(RP.pos, Math.min(i + 1, RP.total)) || 0 : 0;
    RP.timer = setTimeout(() => {
      if (!RP.playing) return;
      if (doc.hidden || drag) { RP.timer = setTimeout(nextReplay, 300); return; }
      if (RP.pos >= RP.total) { playReplay(false); return; }
      const from = RP.pos; let to = from + 1; while (to < RP.total && silentPlay(to - 1)) to++;
      let stop = null; for (const fn of tlStops) { try { const p = fn(from, to); if (p != null) stop = p; } catch (error) { warn(error); } }
      if (stop != null) { seekReplay(stop); if (!RP.playing) return; } else if (RP.speed >= 8) seekReplay(to, false); else stepBy(1);
      if (RP.pos >= RP.total) playReplay(false); else if (RP.playing) nextReplay();
    }, Math.max(wait, reading));
  }
  // The last of these (in the order of the replay) at or before a position.
  function countTo(items, pos) { let lo = 0, hi = items.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (items[mid].pos <= pos) lo = mid + 1; else hi = mid; } return lo; }
  const lastAt = (items, pos) => items[countTo(items, pos) - 1] || null;
  function replayWhere(pos) {
    if (RP.saidOf !== RP.log) { RP.saidOf = RP.log; RP.said = RP.log.filter(x => x.type !== 'phase' && x.type !== 'turn'); }
    const g = lastAt(RP.games, pos), turn = lastAt(RP.turns, pos), t = turn && (!g || turn.game === g.game) ? turn : null, phase = t && lastAt(RP.phases, pos), ph = phase && phase.pos >= t.pos ? phase : null, e = lastAt(RP.said, pos);
    return { text: [RP.games.length > 1 && g ? `Game ${g.game}` : '', t ? `Turn ${t.turn}` : 'Before the first turn', t ? (PHASES.find(([c]) => c === ph?.phase) || [, , 'Draw Phase'])[2] : '', t?.who || ''].filter(Boolean).join(' · '), play: e && e.pos === pos ? (e.type === 'sig' ? `${e.name}: ${e.text}` : [e.verb, e.name || e.text].filter(Boolean).join(' ')) : '' };
  }
  // A replay in the DuelingBook look (2026-12-02; user: replays open in the look the player chose, as their live duels do). The look's
  // surroundings are copies of DuelingBook's own replay page (db-mirror.js), whose player stays paused where it stopped: its Life
  // Points, lit phase, TURN light and chat would show that moment, not the play shown. Here they follow the replay's position, drawn
  // over the copies as DuelingBook's client v932 draws its own: updateLifePointsNow sets `.black_bar` to 154 × (1 - LP / start LP) and
  // the number; changeLight lights the phase, `.phase_inner` red on player 1's turn, blue on player 2's; updatePhase shows `#turn .red`
  // only on player 1's turn; a chat line is "<b><font color>name: </font></b>text" (red for player 1 seen there; blue for player 2 and
  // grey for watchers are this view's reading, not seen). Only the replay's chat is shown (public lines); its plays stay in the log.
  // The CSS is in the sheet above (.od-rp[data-look=db]); its Play / Pause / Fast / Next buttons and hand radios are hidden there.
  let rpChat = null, rpChatKey = '', rpChatAt = '';
  // The mirrored Log button opens the same searchable card log in live duels and replays.
  // In a replay G.duel_logs follows RP.pos and the hand setting controls private lines.
  const mirroredLogButton = event => {
    if (SHOW || root?.dataset.look !== 'db' || event.button > 0 || !event.target?.closest?.('.od-dbc [data-db-id="log_btn"]')) return;
    if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ') return;
    event.stopImmediatePropagation(); event.preventDefault();
    if (event.type === 'click' || event.type === 'keydown' && !event.repeat) { if (layer?.classList.contains('od-full')) closeLayer(); else fullLog(); }
  };
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'keydown']) doc.addEventListener(type, mirroredLogButton, true);
  function replayDbParts(snap) {
    if (!RP || SHOW || root.dataset.look !== 'db') {
      for (const key of ['rpPhase', 'rpTurn']) if (key in root.dataset) delete root.dataset[key];
      if (rpChat) { rpChat.remove(); rpChat = null; rpChatKey = rpChatAt = ''; }
      return;
    }
    const max = RP.lpMax || (RP.lpMax = Math.max(1, Number(RP.model.states[0]?.players?.[0]?.lp) || 8000));
    [[1, snap.me], [2, snap.opp]].forEach(([n, p]) => {
      const lp = Math.max(0, Math.round(Number(p?.lp) || 0));
      styled(root, `--rp-lp${n}`, `"${lp}"`);
      styled(root, `--rp-lpb${n}`, `${lp >= max ? 0 : +(154 * (1 - lp / max)).toFixed(2)}px`);
    });
    const phase = /^(?:DP|SP|M1|BP|M2|EP)$/.test(G.currentPhase || '') ? G.currentPhase.toLowerCase() : '', turn = !G.turn_player ? '' : G.turn_player === G.player1 ? 'me' : 'opp';
    if (root.dataset.rpPhase !== phase) root.dataset.rpPhase = phase;
    if (root.dataset.rpTurn !== turn) root.dataset.rpTurn = turn;
    // The chat so far, over DuelingBook's chat box (its copy's place, read when the stage moves).
    // Unseen until it stands over DuelingBook's chat box (no copy of it yet: no place to draw the lines).
    if (!rpChat) { rpChat = el('div', 'od-rpchat'); rpChat.setAttribute('aria-live', 'off'); rpChat.setAttribute('aria-label', 'Chat'); rpChat.style.visibility = 'hidden'; rpChatKey = rpChatAt = ''; }
    const dbc = root.querySelector(':scope>.od-dbc');
    if (rpChat.parentNode !== root) root.insertBefore(rpChat, dbc ? dbc.nextSibling : root.firstChild);
    if (RP.chatOf !== RP.log) { RP.chatOf = RP.log; RP.chats = RP.log.filter(e => e.type === 'chat'); }
    let n = 0; while (n < RP.chats.length && RP.chats[n].pos <= RP.pos) n++;
    const key = `${n}|${RP.chats.length}|${RP.chatOf.length}`;
    if (key !== rpChatKey) {
      rpChatKey = key;
      const colour = { me: '#FF0000', opp: '#0000FF' };
      rpChat.replaceChildren(...RP.chats.slice(Math.max(0, n - 100), n).map(e => { const line = el('div', 'l'), name = el('font'), b = el('b'); name.setAttribute('color', colour[e.who] || '#555555'); name.textContent = `${e.name}: `; b.append(name); line.append(b, el('font', '', e.text)); return line; }));
      rpChat.scrollTop = 1e7;
    }
    const at = String(lastLay?.place || '');
    if (at !== rpChatAt || !rpChat.style.width) {
      const boxes = dbc ? [...dbc.querySelectorAll('.cout_txt')].map(node => ({ node, r: node.getBoundingClientRect() })).filter(b => b.r.width > 20 && b.r.height > 20) : [];
      const box = boxes.sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height)[0];
      if (box) {
        rpChatAt = at;
        const k = box.node.offsetWidth ? box.r.width / box.node.offsetWidth : 1;
        Object.assign(rpChat.style, { left: `${box.r.left}px`, top: `${box.r.top}px`, width: `${box.r.width}px`, height: `${box.r.height}px`, fontSize: `${(12 * k).toFixed(2)}px`, visibility: '' });
        rpChat.scrollTop = 1e7;
      }
    }
  }
  // The board at a position, small, over the bar: straight from the model, so it never touches the real one.
  // It follows the replay's board (rules.js boardShape), drawn as the Spellspeed look draws it: Speed and Rush 3 zones a side on the
  // columns of Zones 1, 3 and 5, Extra Monster Zones only on the links board, no banished pile in Rush, the Classic board's Pendulum
  // Zones and a Speed Duel's Skill card in an outer column (keys o / m + pl, pr, sk).
  function miniRows(shape = { zones: 5, emz: true, pendulum: 'st', skill: false, banished: true }) {
    const zones = (who, kind) => { const n = shape.zones === 3 ? [1, null, 2, null, 3] : [1, 2, 3, 4, 5]; const keys = n.map(z => (z ? `${who}${kind}${z}` : '')); return who === 'o' ? keys.reverse() : keys; };
    const rows = [['od', ...zones('o', 's'), 'oe'], ['og', ...zones('o', 'm'), 'of'],
      [shape.banished ? 'ob' : '', '', shape.emz ? 'll' : '', '', shape.emz ? 'lr' : '', '', shape.banished ? 'mb' : ''],
      ['mf', ...zones('m', 'm'), 'mg'], ['me', ...zones('m', 's'), 'md']];
    if (shape.pendulum !== 'apart' && !shape.skill) return rows;
    // The opponent's side is mirrored: their left Scale on the right as you look, their Skill card right of their Field Zone.
    const ends = shape.pendulum === 'apart' ? [['opr', 'opl'], ['', ''], ['', ''], ['', ''], ['mpl', 'mpr']] : [['', ''], ['', 'osk'], ['', ''], ['msk', ''], ['', '']];
    return rows.map((row, i) => [ends[i][0], ...row, ends[i][1]]);
  }
  // A replay's board, as DuelingBook's startDuel reads its format (the same reading as the replay's world, below).
  const replayShape = json => window.DBLiteRules?.boardShape?.(window.DBLiteRules.duelBoard({ links: json?.links !== 0 && json?.links !== false, duelFormat: String(json?.format || ''),
    speed: ['su', 'sr'].includes(json?.format), rush: !!json?.rush || ['ru', 'rr'].includes(json?.format) })) || undefined;
  const pics = new Map(), PICS_MAX = 256;
  function keepPic(url, entry) {
    pics.set(url, entry);
    if (pics.size > PICS_MAX) pics.delete(pics.keys().next().value);
  }
  function pic(url) {
    const had = pics.get(url);
    if (had) return had.job || Promise.resolve();
    const safe = window.DBLiteRules?.pageImage(url) || '';
    if (!safe) return Promise.resolve();
    const img = new Image(), entry = { img, ready: false };
    entry.job = new Promise(done => { img.onload = img.onerror = () => { entry.ready = true; done(); }; });
    keepPic(url, entry); img.src = safe;
    return entry.job;
  }
  // Whole cards in the timeline's preview (user, 2026-11-25): DuelingBook's own front, drawn once per card into a small
  // picture while the page is idle; the preview only copies that picture, so moving along the timeline stays smooth.
  // At most MINI_MAX of them are kept (each about 0.6 MB of pixels), the last used last out: more than one position shows.
  // A job is kept only while it runs; a new replay starts with none.
  const MINI_W = 120, MINI_H = 175, FACE_W = 320, FACE_H = 466, MINI_MAX = 64, minis = new Map(), miniJobs = new Map(), miniNone = new Set();
  let miniRun = 0;
  const miniKey = cs => (cs?.front?.name ? `${cs.front.name}|${cs.num ?? ''}|${cs.token ? cs.tokenId : ''}` : '');
  function miniGot(key) { const made = minis.get(key); if (made) { minis.delete(key); minis.set(key, made); } return made || null; }
  function miniKeep(key, canvas) { minis.delete(key); minis.set(key, canvas); while (minis.size > MINI_MAX) { const old = minis.keys().next().value; minis.delete(old); warmed.delete(old); } }
  function miniForget() { miniRun++; minis.clear(); miniJobs.clear(); miniNone.clear(); decoded.clear(); warmed.clear(); pics.clear(); }
  // Pictures fetched and decoded as Image objects, never put in the page: by address, the last 160 used kept.
  const decoded = new Map(), DECODED_MAX = 160;
  function loaded(url) {
    const had = decoded.get(url);
    if (had) { decoded.delete(url); decoded.set(url, had); return had.job; }
    const entry = { img: null, job: null };
    entry.job = new Promise(done => { const img = new Image(); img.onload = () => Promise.resolve(img.decode?.()).catch(() => {}).then(() => { entry.img = img; done(img); }); img.onerror = () => done(null); if (!setImg(img, url)) done(null); });
    decoded.set(url, entry); while (decoded.size > DECODED_MAX) decoded.delete(decoded.keys().next().value);
    return entry.job;
  }
  const decodedNow = url => decoded.get(url)?.img || null;
  const picOf = cs => (cs.token ? tokenPic(cs.tokenId) : Number(cs.num) > 0 ? `${IMG}low-res/${Number(cs.num)}.jpg` : '');
  // What this viewer will see at the next three positions, under the hands shown: their pictures are decoded now, so a step
  // draws their faces in its first frame. Only addresses: nothing of these cards is put in the page before they are seen.
  function predecode(pos) {
    if (!RP) return;
    for (let i = pos + 1; i <= Math.min(RP.total, pos + 3); i++) for (const cs of drawnCards(RP.model.states[i])) { const url = cs.front && !minis.has(miniKey(cs)) ? picOf(cs) : ''; if (url) loaded(url); }
  }
  // DuelingBook puts breaks and inline glyphs inside these text blocks. Keep their text and breaks
  // together without asking the browser for another layout.
  const MINI_TEXT_BLOCKS = '.effect_txt,.card_pendulum_effect_txt,.name_txt,.name2_txt,.type_txt,.rush_type_txt,.spell_type_txt,.atk_lbl,.def_lbl,.card_atk_txt,.card_def_txt';
  function miniText(node) {
    if (node.nodeType === 3) return node.data;
    if (node.nodeName === 'BR') return '\n';
    return Array.from(node.childNodes, miniText).join('');
  }
  // DuelingBook's own front of a card this viewer sees here, laid out once to read where its pictures and texts are.
  function miniParts(cs) {
    const f = window.newCardFront(); f.initializeFromData({ ...cs.front }); f.addClass?.('cardfront');
    const front = f[0], host = el('div', 'od-minihost'); host.append(front); root.append(host);
    // Its printed text fitted as DuelingBook fits it (the kept fit, else measured here: this front is laid out for the reading below).
    fitPrint(front);
    try {
      const box = front.getBoundingClientRect(), k = box.width ? FACE_W / 813 : 0, unit = box.width / 813 || 1, parts = [], unsized = [];
      for (const node of front.querySelectorAll('img,span,div')) {
        let url = '', text = '';
        const spellHeader = node.classList.contains('spell_type_txt');
        if (node.tagName === 'IMG') {
          const src = node.getAttribute('src') || '';
          url = node.classList.contains('pic') ? (picOf(cs) || src) : src;
          if (!url || /blank\.|loading\.gif/.test(url)) continue;
        } else {
          const nested = node.childElementCount;
          if (nested && !node.matches(MINI_TEXT_BLOCKS) || node.parentElement.closest(MINI_TEXT_BLOCKS)) continue;
          const content = nested ? miniText(node) : node.textContent;
          // The Spell/Trap header reserves space for the subtype icon with non-breaking spaces.
          text = spellHeader ? content.replace(/[ \t\r\n\f]+/g, ' ').replace(/^ | $/g, '')
            : content.split('\n').map(line => line.replace(/\s+/g, ' ').trim()).join('\n').trim();
          if (!text) continue;
        }
        const at = node.getBoundingClientRect();
        const look = getComputedStyle(node);
        if (look.visibility === 'hidden' || look.display === 'none' || Number(look.opacity) === 0) continue;
        if (!at.width || !at.height) {
          // v932's coloured print frames use the image's intrinsic size. A cold frame occupies a layout box
          // of zero width until decoded. A display:none frame (including a hidden ancestor) has no layout box.
          if (url && !node.naturalWidth && node.getClientRects().length) unsized.push(url);
          continue;
        }
        const place = [(at.left - box.left) / unit * k, (at.top - box.top) / unit * k, at.width / unit * k, at.height / unit * k];
        if (url) parts.push({ url, place });
        else {
          // A fitted text keeps its line height and its horizontal squeeze (setCardText's 98 %): wrapped as on the card.
          const size = parseFloat(look.fontSize) || 20, lh = parseFloat(look.lineHeight), sx = node.offsetWidth ? Math.min(1, at.width / unit / node.offsetWidth) : 1;
          const font = `${look.fontStyle || 'normal'} ${look.fontWeight || 'normal'} ${Math.max(2, size * k)}px ${look.fontFamily || 'serif'}`;
          parts.push({ text, place, spellHeader, title: node.matches('.name_txt'), size: size * k, lead: (!lh ? size * 1.1 : lh < 4 ? lh * size : lh) * k, sx, colour: look.color, font, align: look.textAlign });
        }
      }
      return { k, parts, unsized };
    } finally { host.remove(); }
  }
  function paintMiniText(g, p) {
    const [x, y, w, h] = p.place;
    g.save(); g.beginPath(); g.rect(x - 1, y - 1, w + 2, h + 2); g.clip(); g.fillStyle = p.colour; g.textBaseline = 'top'; g.font = p.font;
    const paragraphs = p.text.split('\n');
    if (p.spellHeader || paragraphs.length === 1 && h < p.size * 2) {
      const wide = g.measureText(p.text).width;
      const anchor = p.align === 'right' ? w : p.align === 'center' ? w / 2 : 0;
      if (anchor) g.textAlign = p.align;
      g.translate(x + anchor, y); if (wide > w) g.scale(w / wide, 1); g.fillText(p.text, 0, 0);
    } else {
      const sx = p.sx > 0 ? p.sx : 1, room = w / sx, bottom = y + h;
      g.translate(x, 0); g.scale(sx, 1);
      let top = y;
      for (const paragraph of paragraphs) {
        if (top >= bottom) break;
        let line = '';
        for (const word of paragraph.split(' ')) {
          const next = line ? `${line} ${word}` : word;
          if (line && g.measureText(next).width > room) {
            g.fillText(line, 0, top); top += p.lead;
            if (top >= bottom) break;
            line = word;
          } else line = next;
        }
        if (line && top < bottom) g.fillText(line, 0, top);
        top += p.lead;
      }
    }
    g.restore();
  }
  function miniPaint({ k, parts }, images) {
    const canvas = doc.createElement('canvas'); canvas.width = FACE_W; canvas.height = FACE_H;
    const g = canvas.getContext?.('2d'); if (!g || !k) return null;
    parts.forEach((p, i) => {
      const [x, y, w, h] = p.place;
      if (p.url) { if (images[i]) g.drawImage(images[i], x, y, w, h); return; }
      paintMiniText(g, p);
      if (p.title) {
        // The foil uses the very same glyphs as the printed face. Only this clean text
        // stencil is encoded, lazily; the cross-origin picture is never read back.
        let mask;
        canvas.foilNameMask = () => {
          if (!mask) {
            const stencil = doc.createElement('canvas'); stencil.width = FACE_W; stencil.height = FACE_H;
            paintMiniText(stencil.getContext('2d'), { ...p, colour: '#fff' });
            const safe = window.DBLiteRules?.pageImage(stencil.toDataURL('image/png'));
            mask = safe ? `url("${safe}")` : 'linear-gradient(transparent,transparent)';
          }
          return mask;
        };
      }
    });
    return canvas;
  }
  const fontsReady = parts => !doc.fonts?.check || parts.every(p => !p.text || doc.fonts.check(p.font));
  // Made at once when every picture of it is decoded already (a step: its cards are drawn whole in its first frame); else later.
  function miniNow(cs) {
    const key = miniKey(cs);
    if (!key || typeof window.newCardFront !== 'function' || minis.has(key) || miniNone.has(key) || miniJobs.has(key)) return;
    try {
      const made = miniParts(cs), images = made.parts.map(p => (p.url ? decodedNow(p.url) : null));
      if (!made.unsized.length && made.parts.every((p, i) => !p.url || images[i]) && fontsReady(made.parts)) { const canvas = miniPaint(made, images); if (canvas) { miniKeep(key, canvas); return; } }
      miniCard(cs, made);
    } catch (error) { warn(error); }
  }
  function miniCard(cs, laid = null) {
    const key = miniKey(cs);
    if (!key || typeof window.newCardFront !== 'function') return Promise.resolve(null);
    if (minis.has(key)) return Promise.resolve(miniGot(key));
    if (miniNone.has(key)) return Promise.resolve(null);
    if (miniJobs.has(key)) return miniJobs.get(key);
    const run = miniRun, show = RP?.show, job = (async () => {
      let made = laid || miniParts(cs);
      if (made.unsized.length) {
        const ready = await Promise.all(made.unsized.map(loaded));
        if (miniRun !== run || RP?.show !== show || !ready.every(Boolean)) return null;
        made = miniParts(cs);
        if (made.unsized.length) return null;
      }
      const { parts } = made;
      const images = await Promise.all(parts.map(p => (p.url ? loaded(p.url) : null)));
      if (parts.some((p, i) => p.url && !images[i])) return null;
      if (doc.fonts?.load) await Promise.race([Promise.all([...new Set(parts.filter(p => p.text).map(p => p.font))].map(font => doc.fonts.load(font).catch(() => {}))), new Promise(done => setTimeout(done, 1500))]);
      const canvas = miniPaint(made, images); if (!canvas) return null;
      if (run === miniRun) miniKeep(key, canvas);
      return canvas;
    })().catch(error => { warn(error); return null; }).then(made => { if (miniJobs.get(key) === job) { miniJobs.delete(key); if (!made && RP?.show === show) miniNone.add(key); } return made; });
    miniJobs.set(key, job);
    return job;
  }
  // The cards this viewer sees where the replay stands, one at a time, when the page has nothing else to do; the others are
  // made when they are seen.
  async function drawMinis() {
    const idle = () => new Promise(done => (window.requestIdleCallback ? window.requestIdleCallback(done, { timeout: 1500 }) : setTimeout(done, 60)));
    const mine = RP;
    for (const cs of drawnCards(RP.model.states[RP.pos])) {
      const key = miniKey(cs); if (!key || minis.has(key)) continue;
      await idle(); if (RP !== mine) return;
      if (inSightNow(cs)) await miniCard(cs);
    }
  }
  function miniBoard() {
    const box = el('div', 'mini'), cells = new Map(), side = who => { const line = el('div', `ln ${who}`); line.append(el('b'), el('span', 'lp'), el('span', 'hd')); return line; };
    const top = side('opp'), grid = el('div', 'gr'), low = side('me'), shape = replayShape(RP?.json), rows = miniRows(shape);
    if (rows[0].length !== 7) grid.style.gridTemplateColumns = `repeat(${rows[0].length},1fr)`;
    for (const row of rows) for (const key of row) { const c = el('div', `c${key ? '' : ' no'}${key.startsWith('o') ? ' opp' : key.startsWith('l') ? ' emz' : ''}`); const card = el('i'), n = el('em'), face = doc.createElement('canvas'); face.width = MINI_W; face.height = MINI_H; card.append(face); c.append(card, n); if (key) cells.set(key, { c, card, n, face }); grid.append(c); }
    box.append(top, grid, low);
    const put = (key, s, id, opts = {}) => {
      const cell = cells.get(key);
      if (!cell) return; // a place this board does not have
      const cs = id != null ? s.cards[id] : null, mine = cs && cs.controller === RP.model.players[0];
      // A Deck shows its sleeve whatever card is known to be on top; an Extra Deck only its face-up cards.
      // What this viewer sees at that position under the hands shown (seenCards), or a Deck's or Extra Deck's face-up top.
      const seen = cs && cs.front && (opts.deck ? cs.up === true : opts.extra ? cs.down === false : seenCards(s).get(cs.key) === cs);
      const art = !cs ? '' : seen && Number(cs.num) > 0 ? `${IMG}low-res/${Number(cs.num)}.jpg` : seen ? (cs.token ? tokenPic(cs.tokenId) : 'token') : `${IMG}sleeves/${RP.players[cs.owner]?.sleeve || '1.jpg'}`;
      // Turned as the board turns it (own-duel build: a card of theirs on the field, and every card and sleeve of their piles; the CSS
      // leaves the phone's board upright, as there).
      const theirs = !!cs && (opts.field ? !mine : key.startsWith('o'));
      const sig = [art, cs?.def, cs?.down, opts.count, cs && opts.field && seen ? `${cs.cur?.atk ?? ''}` : '', mine, theirs].join();
      if (cell.sig === sig) return; cell.sig = sig;
      cell.card.hidden = !cs; cell.card.className = `${cs?.def && opts.field ? 'def' : ''}${cs?.down === true && opts.field ? ' down' : ''}${theirs ? ' theirs' : ''}${art === 'token' ? ' token' : ''}${seen ? '' : ' back'}`;
      cell.want = art;
      // The whole card when it is drawn, its art until then.
      const full = seen ? miniKey(cs) : '';
      const stamp = made => { if (!made || cell.want !== art || cell.sig !== sig) return; const g = cell.face.getContext('2d'); if (!g) return; g.clearRect(0, 0, MINI_W, MINI_H); g.imageSmoothingQuality = 'high'; g.drawImage(made, 0, 0, MINI_W, MINI_H); cell.card.classList.add('full'); };
      if (full && minis.has(full)) { cell.card.style.backgroundImage = ''; stamp(miniGot(full)); cell.n.textContent = ''; }
      else if (full) miniCard(cs).then(stamp);
      if (full && minis.has(full)) {} else if (!art || art === 'token') cell.card.style.backgroundImage = ''; else if (pics.get(art)?.ready) setBg(cell.card, art); else pic(art).then(() => { if (cell.want === art) setBg(cell.card, art); });
      cell.n.textContent = opts.count ? String(opts.count) : cs && opts.field && seen && cs.front?.card_type === 'Monster' && cs.down !== true ? String(cs.cur?.atk ?? cs.front.atk ?? '') : '';
    };
    const draw = pos => {
      const s = RP.model.states[pos]; if (!s) return;
      [['m', 0, low], ['o', 1, top]].forEach(([k, i, line]) => {
        const p = s.players[i]; line.children[0].textContent = p.name; line.children[1].textContent = String(p.lp); line.children[2].textContent = `${p.hand.length} in hand`;
        // The Classic board's Pendulum Zones have cells of their own; elsewhere a Scale shows in S1 / S5 as before.
        const apart = shape?.pendulum === 'apart';
        for (let n = 1; n <= 5; n++) { put(`${k}m${n}`, s, p.m[n - 1], { field: true }); put(`${k}s${n}`, s, p.s[n - 1] ?? (apart ? null : n === 1 ? p.pl : n === 5 ? p.pr : null), { field: true }); }
        if (apart) { put(`${k}pl`, s, p.pl, { field: true }); put(`${k}pr`, s, p.pr, { field: true }); }
        put(`${k}sk`, s, p.skill, { field: true });
        put(`${k}f`, s, p.field, { field: true });
        put(`${k}d`, s, p.deck[0], { count: p.deck.length, deck: true }); put(`${k}e`, s, p.extra[0], { count: p.extra.length, extra: true }); put(`${k}g`, s, p.grave[0], { count: p.grave.length }); put(`${k}b`, s, p.banished[0], { count: p.banished.length });
      });
      put('ll', s, s.linkLeft, { field: true }); put('lr', s, s.linkRight, { field: true });
    };
    return { box, draw };
  }
  // The API replay notes and the recorder know from Spellspeed's timeline, over this view.
  const tlReaders = new Set(), tlStops = new Set(); let tlAt = null, recordingOwn = false;
  function tellReaders(mode) {
    const pos = RP.pos, changed = pos !== tlAt; tlAt = pos;
    for (const fn of tlReaders) { try { fn({ pos, changed, playing: RP.playing, scanning: false, mode }); } catch (error) { warn(error); } }
  }
  const ownTimeline = {
    recordingMove,
    analyse: () => ({ all: RP.model.plays, total: RP.total, turns: RP.turns, phases: RP.phases, games: RP.games }), label: pos => replayWhere(pos).text, position: () => RP.pos,
    request: pos => seekReplay(pos, false), pause: () => playReplay(false), play: () => playReplay(true), root: () => bar, track: () => bar?.querySelector('.track'),
    players: () => [...RP.model.players],
    subscribe: fn => { tlReaders.add(fn); return () => tlReaders.delete(fn); }, playbackStops: fn => { tlStops.add(fn); return () => tlStops.delete(fn); },
    recordPlayback: { available: () => !!RP && shownView, start: rate => { recordingOwn = true; RP.speed = RATES.includes(rate) ? rate : 1; if (RP.pos >= RP.total) seekReplay(RP.turns[0]?.pos || 0, false); playReplay(true); return true; }, stop: () => { recordingOwn = false; playReplay(false); }, finished: () => recordingOwn && !RP.playing && RP.pos >= RP.total }
  };
  // DuelingBook's own sounds, through its player (its volume and mute, and Spellspeed's softer sets).
  const SOUNDS = [[/^Declare$/, 'Declare'], [/^Activate/, 'Activate'], [/^(?:Set|Banish FD)/, 'FaceDown'], [/^Normal Summon$/, 'NormalSummon'], [/^(?:SS |OL |Summon [Tt]oken)/, 'SpecialSummon'], [/^Banish/, 'Banish'], [/^Draw card$/, 'DrawSound'], [/^(?:To hand|Reveal)/, 'Reveal'], [/^(?:Flip|To ATK|To DEF)/, 'Flip'], [/^Shuffle deck$/, 'ShuffleSound'], [/^Shuffle hand$/, 'ShuffleHand'], [/^Attack/, 'Attack'], [/^Life points$/, 'LifePoints'], [/^Target/, 'Target'], [/^Good$/, 'Ok'], [/^Start turn$/, 'TurnChime'], [/^Die$/, 'DiceSound'], [/^Coin$/, 'CoinStart'], [/counter$/, 'CounterSound'], [/^(?:To GY|Move|Mill|To (?:T|B) Deck|To ED|Detach|Attach|Overlay|To ST)/, 'Move']];
  function replaySound(d) {
    // The showcase adds no sound (docs/spellspeed-onboarding-showcase.md A3).
    if (SHOW) return;
    const cue = /^(?:To GY|Mill|Detach)/.test(d.play) ? 'grave' : d.play === 'Life points' && Number(d.amount) > 0 ? 'lifepoints_gain' : d.play === 'Thinking' ? 'thinking' : '';
    if (cue && window.DBLiteCue?.(cue)) return;
    const hit = SOUNDS.find(([re]) => re.test(d.play)), sound = hit && window[hit[1]];
    if (!sound || typeof window.playSound !== 'function') return;
    try { window.playSound(sound); } catch {}
  }
  // The bar dragged, ◀ or ▶| or an arrow key held: said in state(), for what shows only single plays.
  function scrubs(key, on) { if (RP) (RP.scrub ||= {})[key] = on; }
  let bar = null;
  function buildBar() {
    ensureNodes();
    bar = el('div', 'od-bar'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Replay');
    const b = (key, label, title, run) => { const n = btn(label, run, 'od-bb'); n.dataset.rp = key; n.title = title; n.setAttribute('aria-label', title); return n; };
    const ctl = el('div', 'ctl');
    ctl.append(b('prevturn', '⏮', 'Previous turn (Shift+←)', () => turnReplay(-1)), b('back', '◀', 'Back one play (←)', () => { playReplay(false); stepReplay(-1); }), b('play', '▶', 'Play or pause (Space)', () => playReplay(!RP.playing)),
      b('next', '▶|', 'Next play (→)', () => { playReplay(false); stepReplay(1); }), b('nextturn', '⏭', 'Next turn (Shift+→)', () => turnReplay(1)), b('speed', '1×', 'Playback speed', () => { RP.speed = RATES[(RATES.indexOf(RP.speed) + 1) % RATES.length]; renderBar(); if (RP.playing) playReplay(true); }));
    // Held down, ◀ and ▶| go on.
    for (const key of ['back', 'next']) {
      const node = ctl.querySelector(`[data-rp=${key}]`); let wait = 0;
      const stop = () => { clearTimeout(wait); wait = 0; scrubs(key, false); };
      node.addEventListener('pointerdown', event => { if (event.button) return; stop(); const again = () => { scrubs(key, true); playReplay(false); stepReplay(key === 'next' ? 1 : -1); wait = setTimeout(again, 90); }; wait = setTimeout(again, 380); });
      for (const type of ['pointerup', 'pointerleave', 'pointercancel']) node.addEventListener(type, stop);
    }
    const mid = el('div', 'mid'), games = el('div', 'games'), where = el('div', 'where'), track = el('div', 'track');
    if (RP.games.length > 1) RP.games.forEach((g, i) => games.append(b(`g${i}`, `Game ${g.game}`, `Game ${g.game}`, () => gameReplay(i))));
    track.tabIndex = 0; track.setAttribute('role', 'slider'); track.setAttribute('aria-label', 'Replay position');
    const top = el('div', 'top'); top.append(games, where); mid.append(top, track);
    const tip = el('div', 'tip'), mini = miniBoard(), words = el('div', 'wd'); words.append(el('b'), el('span')); tip.append(mini.box, words); tip.hidden = true;
    track.append(lifeGraph(), el('div', 'bands'), el('div', 'fill'), el('div', 'thumb'), tip);
    const pct = pos => `${(RP.total ? pos / RP.total * 100 : 0).toFixed(3)}%`, bands = track.querySelector('.bands');
    RP.turns.forEach((t, i) => { const end = RP.turns[i + 1]?.pos ?? RP.total, n = el('div', `band ${replayWho(t.who)}`); n.style.left = pct(t.pos); n.style.width = `calc(${pct(end - t.pos)} - 1px)`; if ((end - t.pos) / RP.total > 0.022) n.append(el('span', '', String(t.turn))); bands.append(n); });
    RP.games.slice(1).forEach(g => { const n = el('i', 'gm'); n.style.left = pct(g.pos); bands.append(n); });
    let held = false, queued = 0;
    const at = event => { const r = track.getBoundingClientRect(); return Math.max(0, Math.min(RP.total, Math.round((event.clientX - r.left) / (r.width || 1) * RP.total))); };
    // The preview follows the pointer once per frame; its board changes at most every 60 ms, and its size never does.
    let tipAt = -1, tipX = 0, tipFrame = 0, tipTimer = 0, tipLast = 0, tipW = 0;
    const tipDraw = () => { tipTimer = 0; tipLast = performance.now(); if (tip.hidden || tipAt < 0) return; const w = replayWhere(tipAt); mini.draw(tipAt); words.firstChild.textContent = w.text; words.lastChild.textContent = w.play || ' '; };
    const tipMove = () => { tipFrame = 0; if (tip.hidden) return; const r = track.getBoundingClientRect(), ui = lastLay?.ui || 1; tipW = tipW || tip.getBoundingClientRect().width; const x = Math.max(tipW / 2 + 8, Math.min(innerWidth - tipW / 2 - 8, tipX)); tip.style.transform = `translate3d(${Math.round((x - tipW / 2 - r.left) / ui)}px,0,0)`; };
    const hover = event => {
      const pos = at(event); tipX = event.clientX;
      if (tip.hidden) { tip.hidden = false; tipW = 0; tipAt = pos; tipDraw(); }
      if (!tipFrame) tipFrame = requestAnimationFrame(tipMove);
      if (pos !== tipAt) { tipAt = pos; if (!tipTimer) tipTimer = setTimeout(tipDraw, Math.max(0, 60 - (performance.now() - tipLast))); }
    };
    track.addEventListener('pointerdown', event => { if (event.button) return; event.preventDefault(); track.focus({ preventScroll: true }); held = true; scrubs('bar', true); tip.hidden = true; tipAt = -1; RP.held = RP.playing; playReplay(false); track.setPointerCapture?.(event.pointerId); seekReplay(at(event), false); });
    track.addEventListener('pointermove', event => { if (!held) { hover(event); return; } const pos = at(event); if (pos === RP.pos || queued) return; queued = requestAnimationFrame(() => { queued = 0; if (held && RP.pos !== pos) seekReplay(pos, false); }); });
    // The release wins over a frame still queued by the last move (it seeked back to an earlier play after the release: Codex audit).
    for (const type of ['pointerup', 'pointercancel']) track.addEventListener(type, event => { if (!held) return; held = false; if (queued) { cancelAnimationFrame(queued); queued = 0; } if (type === 'pointerup') seekReplay(at(event), false); scrubs('bar', false); if (RP.held) playReplay(true); });
    track.addEventListener('pointerleave', () => { if (!held) { tip.hidden = true; tipAt = -1; } });
    // Another hand setting is another viewer: the board at once; the log and the bar's words once that viewer's log is made (in
    // idle slices, the one shown so far stays until then).
    const hands = b('hands', '', 'Which hands are shown', () => {
      const was = RP.show, want = RP.show = (RP.show + 1) % 3; try { localStorage.setItem('dblite-own-replay-hands', String(want)); } catch {}
      if (want < was) clearReveals();
      if (layer?.classList.contains('od-full')) closeLayer();
      // Fewer hands shown: the rows of the former setting go at once, not when the new log is made (review #4).
      if (want < was && !RP.logs?.[want]) { shell.list.replaceChildren(); shell.talk.replaceChildren(); RP.nodes = []; RP.log = []; RP.fxUses = []; RP.logShow = want; RP.logAt = -2; }
      // Another viewer is no move: nothing flies, and no copy of a card on its way (with the face this viewer may no longer read) stays
      // (audit A #1: the redraw flew the hidden cards' old faces back over the board).
      lastMode = ''; measured = null; wasAt = new Map(); flights.clear?.();
      for (const ghost of root.querySelectorAll(':scope > .od-card.dblite-own-fx')) ghost.remove();
      warmed.clear(); lastSig = ''; keptNodes = new Map(); redraw(true); renderBar(); warmAhead(RP.pos); predecode(RP.pos);
      // A preview open under the pointer is drawn again for this viewer now, not when the pointer moves (audit A #3).
      if (!tip.hidden) { clearTimeout(tipTimer); tipDraw(); }
      replayLogSoon(want, made => { if (!RP || RP.show !== want || RP.log === made.log) return; RP.logAt = -2; buildReplayLog(made, want); showReplayLog(); renderBar(); scrollReplayLog(); });
    });
    bar.append(ctl, mid, hands);
    root.append(bar);
  }
  // Both players' Life Points over the whole replay, under the turns.
  function lifeGraph() {
    const NS = 'http://www.w3.org/2000/svg', svg = doc.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 1000 100'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('class', 'lp'); svg.setAttribute('aria-hidden', 'true');
    const top = Math.max(8000, ...RP.model.states.flatMap(s => s.players.map(p => p.lp || 0)));
    [0, 1].forEach(k => { let d = '', last = null; RP.model.states.forEach((s, i) => { const y = (98 - Math.max(0, s.players[k].lp) / top * 92).toFixed(1); if (y !== last) { const x = (i / RP.total * 1000).toFixed(1); d += last === null ? `M${x} ${y}` : `H${x}V${y}`; last = y; } }); d += 'H1000'; const p = doc.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('class', k ? 'opp' : 'me'); svg.append(p); });
    return svg;
  }
  let barParts = null;
  function renderBar() {
    if (!bar) return;
    const pct = `${(RP.total ? RP.pos / RP.total * 100 : 0).toFixed(3)}%`, w = replayWhere(RP.pos);
    const parts = barParts?.bar === bar ? barParts : barParts = { bar, track: bar.querySelector('.track'), games: [...bar.querySelectorAll('.games .od-bb')], ...Object.fromEntries([['fill', '.fill'], ['thumb', '.thumb'], ['where', '.where'], ['play', '[data-rp=play]'], ['speed', '[data-rp=speed]'], ['hands', '[data-rp=hands]']].map(([k, s]) => [k, bar.querySelector(s)])) };
    styled(parts.fill, 'width', pct); styled(parts.thumb, 'left', pct);
    word(parts.where, `${w.text}${w.play ? ` — ${w.play}` : ''}`);
    word(parts.play, RP.playing ? '⏸' : '▶'); word(parts.speed, `${RP.speed}×`);
    word(parts.hands, ['Hands hidden', 'One hand', 'Both hands'][RP.show]);
    const said = (key, value) => { if (parts.track.getAttribute(key) !== value) parts.track.setAttribute(key, value); };
    said('aria-valuemin', '0'); said('aria-valuemax', String(RP.total)); said('aria-valuenow', String(RP.pos)); said('aria-valuetext', w.text);
    const i = RP.games.indexOf(lastAt(RP.games, RP.pos)); parts.games.forEach((n, j) => mark(n, 'on', j === i));
  }
  if (REPLAY) {
    // The showcase has keys of its own (showcase.js).
    if (!SHOW) window.addEventListener('keydown', event => {
      if (event.dbliteForwarded) return; // the DuelingBook look's copy passed it on (db-mirror.js)
      if (!RP || !shownView || event.ctrlKey || event.altKey || event.metaKey || event.target?.closest?.('input,textarea,select,[contenteditable],.dblite-look-panel')) return;
      const keys = { ArrowLeft: () => (event.shiftKey ? turnReplay(-1) : (playReplay(false), stepReplay(-1))), ArrowRight: () => (event.shiftKey ? turnReplay(1) : (playReplay(false), stepReplay(1))), ' ': () => (viewer ? null : playReplay(!RP.playing)), k: () => playReplay(!RP.playing), Home: () => seekReplay(0, false), End: () => seekReplay(RP.total, false) };
      const run = keys[event.key]; if (!run || event.key === ' ' && viewer) return;
      if (event.repeat && /^Arrow/.test(event.key)) scrubs('arrow', true);
      event.preventDefault(); event.stopImmediatePropagation(); run();
    }, true);
    if (!SHOW) window.addEventListener('keyup', event => { if (/^Arrow/.test(event.key)) scrubs('arrow', false); }, true);
    window.addEventListener('blur', () => { if (RP) RP.scrub = {}; });
    // DuelingBook's own player stays paused under this view; its timeline takes over when this view is left.
    window.DBLiteOwnReplay = { timeline: ownTimeline, get active() { return !!RP && wanted; }, get position() { return RP?.pos ?? 0; }, seek: pos => RP && seekReplay(pos, false), start: startReplay,
      // The showcase: one play forward as a replay step shows it (its flights and effects), or a position at once.
      step: n => RP && stepReplay(n), seekTo: (pos, moving = false) => RP && seekReplay(pos, moving), showcase: SHOW, state: () => RP && { pos: RP.pos, total: RP.total, playing: RP.playing, games: RP.games.length, turns: RP.turns.length, unknown: RP.model.unknown.length, log: { shown: RP.logShow, making: Object.keys(RP.logJobs || {}).map(Number) }, pictures: { made: minis.size, running: miniJobs.size, max: MINI_MAX } } };
    if (!SHOW) setInterval(() => { if (RP && wanted && window.paused === false && window.player1?.all_cards_arr?.length && typeof window.pauseE === 'function') try { window.pauseE(); } catch {} }, 250);
  }
  // The menu, short: what you use in a duel first, choices behind a line that opens under itself.
  const sayEffect = () => config.declareEffects === true;
  function moreItems() {
    const play = [], look = [], opts = [], auto = doc.querySelector('#auto_draw_cb');
    if (!watching() && !screenOf()) {
      if (!lastLay?.db) play.push(['Coin', () => call('coinE')], ['Die', () => call('dieE')], ['Token', () => call('tokenE', tokenEvent())],
        ['Shuffle hand', () => { call('shuffleHandE'); }], ['Show hand', () => call('showHandE')]);
      play.push(['Sort hand', () => sortHand()]);
      if (doc.querySelector('.dblite-find-card')) play.push(['Find card', () => findCardPanel()]);
      opts.push([`Shuffle hand after a draw: ${autoShuffle ? 'on' : 'off'}`, () => { autoShuffle = !autoShuffle; try { localStorage.setItem('dblite-own-autoshuffle', autoShuffle ? 'on' : 'off'); } catch {} }]);
      if (auto) opts.push([`Auto-Draw: ${auto.checked ? 'on' : 'off'}`, () => auto.click()]);
    }
    const current = TABLES.find(([id]) => id === table)?.[1] || 'Crystal';
    // With Looks on, look, table and sounds live in one panel.
    const appearance = !!ask(() => window.DBLiteAppearance?.on?.(), false);
    if (window.DBLiteScreens) look.unshift(['Customize', () => window.DBLiteScreens.show()]);
    else if (appearance) look.unshift(['Customize', () => window.DBLiteAppearance.show()]);
    else look.push([`Table: ${current}`, TABLES.map(([id, label]) => [label, () => setTable(id), id === table])]);
    if (!G.solo && !RP) opts.push([`Watcher names: ${social.names ? 'on' : 'off'}`, () => showNames(!social.names)]);
    if (!RP) opts.push([`Log times: ${sinceStart ? 'duel' : 'clock'}`, () => shell.log.querySelector('.od-time')?.click()]);
    if (!watching() && window.DBLiteEffects) opts.push([`Say which effect: ${sayEffect() ? 'on' : 'off'}`, () => window.postMessage({ type: 'DBLITE_QUICK', declareEffects: !sayEffect() }, location.origin)]);
    if (window.SpellspeedInfer) opts.push([`Guess which effect: ${config.effectGuess === true ? 'on' : 'off'}`, () => { const on = config.effectGuess !== true; window.postMessage({ type: 'DBLITE_QUICK', effectGuess: on }, location.origin); config.effectGuess = on; if (RP) { const at = RP.pos; buildReplayLog(); world(at); showReplayLog(); } }]);
    opts.push([`Duel log: ${logWords ? 'words' : 'pictures'}`, () => { logWords = !logWords; try { localStorage.setItem('dblite-own-log', logWords ? 'words' : 'pictures'); } catch {} root.dataset.log = logWords ? 'words' : 'pictures'; }]);
    if (!appearance && config.ownSounds) look.push([`Sounds: ${config.vfxVolume === 0 ? 'off' : `${config.vfxVolume ?? 100} %`}`, [100, 75, 50, 25, 0].map(v => [v ? `${v} %` : 'Off', () => { config.vfxVolume = v; window.postMessage({ type: 'DBLITE_VOLUME', volume: v }, location.origin); }, (config.vfxVolume ?? 100) === v]).concat(window.DBLiteMySounds?.menu() || [])]);
    if (!window.DBLiteScreens) opts.push(['DuelingBook view', () => setWanted(false)]);
    if (RP && doc.getElementById('dblite-record')) play.push(['Record video', () => doc.documentElement.classList.toggle('dblite-own-record')]);
    look.push(['Options', opts]);
    return [play, look];
  }
  // The table under the board: a 3D-tilted surface and a backdrop per theme, or the plain mat.
  function applyTable() {
    if (!root) return;
    tag(root, 'table', table);
    mark(doc.documentElement, 'dblite-own-plain', flat());
    for (const part of ['surface', 'backdrop']) {
      const tex = table === 'plain' ? '' : themeAsset(`od-${table}-${part}`);
      if (tex) root.style.setProperty(`--od-${part}`, `url("${tex}")`); else root.style.removeProperty(`--od-${part}`);
    }
  }
  function setTable(id) {
    if (!TABLES.some(([key]) => key === id)) return;
    table = id;
    try { localStorage.setItem('dblite-own-table', id); } catch {}
    applyTable();
    fx.wake();
    redraw(true);
  }
  // DuelingBook's own duel buttons as it shows them now (Admit Defeat, Offer Draw, Siding, Quit…), by their own labels; its
  // dialogs bring its screen back by themselves. A button under another one (Solo's) is not offered.
  function duelButtons() {
    const seen = new Set(), out = [];
    const quit = doc.getElementById('duel_quit_btn');
    if (quit && nativeOn(quit)) { out.push(quit); seen.add(duelLabel(quit)); }
    // Admit Defeat by its own id: in a Rated duel another of DuelingBook's elements lies over its proxy, so the cover test
    // below dropped it and the menu had no way to admit defeat (a player's report, 2026-11-29).
    const defeat = doc.getElementById('defeat_btn');
    if (defeat && nativeOn(defeat) && defeat.style.display !== 'none' && !watching()) { out.push(defeat); seen.add(duelLabel(defeat)); }
    for (const proxy of doc.querySelectorAll('#duel .button.proxy,#duel .dblite-solo-back,#duel .dblite-solo-replay')) {
      const label = proxy.textContent.trim(), r = proxy.getBoundingClientRect(), look = getComputedStyle(proxy);
      if (!label || seen.has(label) || watching() && /^view replay$/i.test(label) || !r.width || look.display === 'none' || look.visibility === 'hidden' || proxy.matches(':disabled,.disabled') || /^Reset deck$/i.test(label)) continue;
      const top = doc.elementsFromPoint?.(r.left + r.width / 2, r.top + r.height / 2)?.find(n => n.closest('#duel'));
      // DuelingBook draws some buttons as a proxy under the real input of the same label: that input takes the click.
      const real = top && top !== proxy && top.matches('input') && top.value?.trim() === label ? top : null;
      if (top && top !== proxy && !proxy.contains(top) && !real) continue;
      if (real?.disabled) continue;
      seen.add(label); out.push(real || proxy);
    }
    // A watcher's View Replay by its own id too, as Admit Defeat: the menu had no way to the replay after the duel (player report,
    // 2026-12-02; DuelingBook's own screen shows it). Not in Solo, where #draw_btn reads View Replay all along under Spellspeed's tools.
    const replay = watching() ? replayButton() : null;
    if (replay && !seen.has(duelLabel(replay))) { seen.add(duelLabel(replay)); out.push(replay); }
    return out;
  }
  // DuelingBook's View Replay: its duelOver turns #draw_btn into "View Replay" and shows it, for duelists and watchers (client
  // 2026-11-24); the button calls viewReplayE, which opens replay?id=duelId (a duelist's own copy: userId-duelId). A watcher's
  // next game hides it again.
  function replayButton() {
    const b = doc.getElementById('draw_btn');
    if (!b || !/^view replay$/i.test(duelLabel(b)) || !nativeOn(b) || b.hidden || b.style.display === 'none') return null;
    // touch.js hides the input with a class. DuelingBook's own hide() still sets inline display.
    return b.classList.contains('dbetter-phone-hidden') || nativeShown(b) ? b : null;
  }
  function viewReplay(node) { if (typeof window.viewReplayE === 'function') call('viewReplayE'); else pressDb(node); }
  function viewWatchedReplay() {
    const b = replayButton();
    if (b) viewReplay(b); else updateEndCard();
  }
  function moreMenu(anchor) {
    let home = 8;
    const box = el('div', 'od-more'), line = ([label, run, on]) => {
      const key = label;
      if (typeof run === 'function') { const b = btn(label, () => { closeLayer(); run(); }, `od-mi${on ? ' on' : ''}`); b.dataset.more = key; b.prepend(icon(label)); return [b]; }
      const sub = el('div', 'od-sub'), b = btn(label, () => {
        const open = sub.hidden;
        box.querySelectorAll('.od-sub').forEach(node => { node.hidden = true; node.previousElementSibling?.setAttribute('aria-expanded', 'false'); });
        sub.hidden = !open; b.setAttribute('aria-expanded', String(open));
        // The menu grew: keep it on the screen.
        const r = box.parentElement?.getBoundingClientRect();
        if (r && box.parentElement.classList.contains('od-menu')) box.parentElement.style.top = `${Math.round(Math.max(8, Math.min(home, innerHeight - 8 - r.height)))}px`;
      }, 'od-mi sub');
      b.prepend(icon(label));
      b.dataset.sub = label.split(':')[0]; b.setAttribute('aria-expanded', 'false'); sub.hidden = true;
      for (const item of run) sub.append(...line(item));
      return [b, sub];
    };
    for (const group of moreItems()) { if (!group.length) continue; const part = el('div', 'od-mg'); for (const item of group) part.append(...line(item)); box.append(part); }
    const duel = el('div', 'od-mg');
    duel.append(...line(['Full duel log', () => fullLog()]));
    // Call Judge is in DuelingBook's Rated duels only; elsewhere it stands there, greyed, as on its own screen.
    const judge = doc.getElementById('call_admin_btn');
    if (judge && !watching()) { const label = judge.value || 'Call Judge', on = nativeOn(judge) && !G.solo && (!!window.rated || !!window.automaticTourney), b = btn(label, () => { closeLayer(); pressDb(judge); }, 'od-mi'); b.dataset.more = 'Call Judge'; b.prepend(icon(label)); b.disabled = !on; b.title = on ? '' : 'Rated duels only'; duel.append(b); }
    if (canNewHand()) duel.append(...line(['New hand', newHand]));
    const buttons = RP ? [] : duelButtons();
    if (!RP && typeof window.exitDuelE === 'function' && !(watching() && lastLay?.db) && !buttons.some(n => /^quit$/i.test(duelLabel(n)))) duel.append(...line(['Quit', quitDuelView]));
    // DuelingBook's layout shows its own Begin Siding, Back to deck and Replay buttons beside the field: not twice (B1 #9, 2026-11-27).
    for (const node of buttons) { const label = duelLabel(node).replace(/^[▶►]️?\s*/u, ''); if (watching() && lastLay?.db && /^quit$/i.test(label) || /^(?:Call Judge|Cancel Call)$/i.test(label) || root?.dataset.layout === 'db' && /^(?:Begin Siding|Back to deck|Replay)$/i.test(label)) continue; const b = btn(label, () => { closeLayer(); runDuelButton(node); }, 'od-mi'); b.dataset.duel = label; b.prepend(icon(label)); duel.append(b); }
    if (duel.childElementCount) box.append(duel);
    showLayer(box, anchor);
    home = layer?.getBoundingClientRect?.().top || 8;
  }
  // Life Points: a sign, quick amounts, halve and a number field; DuelingBook's updateLifePointsE(n), negative = lose.
  function lpPad(anchor) {
    if (!G.player1 || watching()) return;
    let sign = -1;
    const lp = () => Number(G.player1?.lifepoints) || 0;
    const box = el('div', 'od-pad');
    box.append(el('div', 'od-gt', 'Life Points'), el('div', 'now', String(lp())));
    const row = el('div', 'od-row'), quick = [];
    const signBtn = btn('\u2212', () => { sign = -sign; signBtn.textContent = sign < 0 ? '\u2212' : '+'; apply.textContent = sign < 0 ? 'Lose LP' : 'Gain LP'; quick.forEach(([b, n]) => { b.textContent = signed(sign * n); }); });
    signBtn.dataset.act = 'sign'; signBtn.title = 'Lose or gain';
    row.append(signBtn);
    for (const n of [500, 1000, 2000]) { const b = btn(signed(-n), () => sendLp(sign * n)); b.dataset.amount = String(n); quick.push([b, n]); row.append(b); }
    const half = btn('Halve', () => sendLp(-Math.ceil(lp() / 2))); half.dataset.act = 'halve'; row.append(half);
    const form = el('form', 'od-row'), input = el('input');
    input.type = 'number'; input.min = '0'; input.step = '100'; input.inputMode = 'numeric'; input.id = 'od-lp-amount';
    input.addEventListener('keydown', event => event.stopPropagation());
    const submit = () => { const n = Math.abs(parseInt(input.value, 10) || 0); if (n) sendLp(sign * n); };
    const apply = btn('Lose LP', () => submit()); apply.dataset.act = 'apply';
    form.append(input, apply);
    form.addEventListener('submit', event => { event.preventDefault(); submit(); });
    // A visible label tied to the field, and a button that says what it does (audit 2026-12-01 #5).
    const amount = el('label', 'od-gt', 'Amount'); amount.htmlFor = input.id;
    box.append(row, amount, form);
    showLayer(box, anchor);
  }
  // ATK and DEF, as DuelingBook's own box (click on the numbers): its 'Edit stats' message. "+500", "-300", "x2", "/2" count from now.
  function statPad(id, anchor) {
    const card = findCard(id);
    if (!card || data(card, 'controller') !== G.player1 || data(card, 'face_down') === true) return;
    const link = fdata(card, 'monster_color') === 'Link', printed = [String(fdata(card, 'atk') ?? 0), String(fdata(card, 'def') ?? 0)];
    const now = [String(data(card, 'new_atk') ?? printed[0]), String(data(card, 'new_def') ?? printed[1])];
    const box = el('div', 'od-pad od-stat'), inputs = [];
    const read = (text, from) => {
      const t = String(text).trim().replace(/\s|,/g, ''), m = /^([+\-xX*\/])(\d+)$/.exec(t), base = Number(from) || 0;
      if (t === '?') return '?';
      if (m) { const n = Number(m[2]); return String(Math.max(0, Math.ceil(m[1] === '+' ? base + n : m[1] === '-' ? base - n : m[1] === '/' ? (n ? base / n : base) : base * n))); }
      return /^\d+$/.test(t) ? String(Number(t)) : null;
    };
    box.append(el('div', 'od-gt', nameOf(card)));
    ['ATK', 'DEF'].forEach((label, i) => {
      if (i && link) return;
      const row = el('div', 'od-row'), input = el('input');
      input.value = now[i]; input.maxLength = 7; input.setAttribute('aria-label', label); input.dataset.stat = label;
      input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Enter') apply(); if (event.key === 'Escape') closeLayer(); });
      const set = value => { input.value = value; };
      row.append(el('b', 'lab', label), input);
      for (const [text, op] of [['\u00bd', '/2'], ['\u00d72', 'x2'], ['+500', '+500'], ['\u2212500', '-500']]) row.append(btn(text, () => { const v = read(op, read(input.value, now[i]) ?? now[i]); if (v != null) set(v); }));
      inputs[i] = input; box.append(row);
    });
    const send = (atk, def) => {
      closeLayer();
      if (atk === now[0] && def === now[1]) return;
      queuePlay({ label: playName('Edit stats', card), card, track: false, send: () => {
        if (String(data(card, 'new_atk') ?? printed[0]) !== now[0] || String(data(card, 'new_def') ?? printed[1]) !== now[1]) { toast('Its ATK or DEF just changed: try again.'); return false; }
        if (data(card, 'controller') !== G.player1 || data(card, 'face_down') === true || !cardInfo(card).inMonsterZone || typeof window.Send !== 'function') { toast('That monster changed.'); return false; }
        try { window.Send({ action: 'Duel', play: 'Edit stats', card: data(card, 'id'), atk, def }); } catch (error) { warn(error); }
        return true;
      } });
    };
    function apply() {
      const atk = read(inputs[0].value, now[0]), def = inputs[1] ? read(inputs[1].value, now[1]) : now[1];
      if (atk == null || def == null) { toast('A number, ?, or a change such as +500, -300, x2, /2.'); return; }
      send(atk, def);
    }
    const foot = el('div', 'od-row'), ok = btn('Apply', apply), reset = btn('Printed values', () => send(printed[0], printed[1]));
    ok.dataset.act = 'apply'; reset.dataset.act = 'printed'; foot.append(ok, reset); box.append(foot);
    showLayer(box, anchor); inputs[0].focus(); inputs[0].select();
  }
  function sendLp(n) {
    n = Math.trunc(Number(n));
    closeLayer();
    if (!n) return;
    queuePlay({ label: `Life points ${signed(n)}`, send: () => call('updateLifePointsE', n) });
  }

  // ---------- Inspector ----------
  function statsLine(card) {
    const kind = fdata(card, 'card_type');
    if (kind !== 'Monster') return `${fdata(card, 'type') || ''} ${kind || ''}`.trim();
    const color = fdata(card, 'monster_color'), link = color === 'Link' || !!fdata(card, 'is_link');
    const level = color === 'Xyz' ? `Rank ${fdata(card, 'level') ?? '?'}` : link ? `Link ${fdata(card, 'link_rating') ?? ''}`.trim() : `Level ${fdata(card, 'level') ?? '?'}`;
    return [fdata(card, 'attribute'), level, fdata(card, 'type'), link ? `ATK ${fdata(card, 'atk') ?? ''}` : `ATK ${fdata(card, 'atk') ?? ''} / DEF ${fdata(card, 'def') ?? ''}`]
      .filter(Boolean).join(' \u00b7 ');
  }
  function inspectInfo() {
    if (!inspect) return null;
    if (inspect.hidden) return { hidden: inspect.hidden };
    const card = findCard(inspect.id);
    if (!card || !canSee(card)) return null;
    return { name: nameOf(card), art: artOf(card), stats: statsLine(card), pend: String(fdata(card, 'pendulum_effect') || ''), text: String(fdata(card, 'effect') || '') };
  }
  // ----- Card names quoted in a card's text open that card beside the one that names it (Base, wide) -----
  let catalog = null;
  const refKey = text => String(text || '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").trim().toLowerCase();
  function cardCatalog() {
    const cards = list(window.Cards).length ? list(window.Cards) : RP?.catalog || [];
    if (catalog?.cards !== cards || catalog.size !== cards.length) {
      const names = new Map();
      for (const c of cards) if (c?.name && !c.rush && !names.has(refKey(c.name))) names.set(refKey(c.name), c);
      catalog = { cards, size: cards.length, names, found: new Map(), nested: [...names.values()].map(c => c.name).filter(name => name.includes('"')).sort((a, b) => b.length - a.length) };
    }
    return catalog;
  }
  // The card of that name, or the cards whose names carry it (an archetype), or null.
  function findRef(text) {
    const c = cardCatalog(), key = refKey(text);
    if (!key || key.length > 80 || /\btokens?$/.test(key)) return null;
    if (c.found.has(key)) return c.found.get(key);
    let hit = null;
    if (c.names.has(key)) hit = { data: c.names.get(key) };
    else if (key.length > 1 && !/^\d+$/.test(key)) { const some = [...c.names].filter(([name]) => name.includes(key)).map(([, item]) => item).sort((a, b) => a.name.localeCompare(b.name)); if (some.length) hit = { title: String(text).trim(), list: some }; }
    c.found.set(key, hit);
    return hit;
  }
  function quotedNames(value) {
    const spans = [], plainQuotes = value.replace(/[“”]/g, '"');
    const add = (index, name) => { if (!spans.some(x => index < x.index + x[1].length + 2 && x.index < index + name.length + 2)) { const m = [value.slice(index, index + name.length + 2), name]; m.index = index; spans.push(m); } };
    // Names that carry quotes themselves ("Ars Magna "Citrinitas"") first.
    for (const name of cardCatalog().nested) for (let at = plainQuotes.indexOf(`"${name}"`); at >= 0; at = plainQuotes.indexOf(`"${name}"`, at + 1)) add(at, name);
    for (const m of value.matchAll(/["“]([^"“”\n]{1,80})["”]/g)) add(m.index, m[1]);
    return spans.sort((a, b) => a.index - b.index);
  }
  function linkedText(text, pane, own = '') {
    const box = el('div', 'od-text'), value = String(text || '').replace(/<br\s*\/?>/gi, '\n');
    let last = 0;
    for (const m of quotedNames(value)) {
      if (refKey(m[1]) === refKey(own) || !findRef(m[1])) continue;
      box.append(value.slice(last, m.index + 1));
      const ref = el('span', 'od-ref', m[1]); ref.setAttribute('role', 'button'); ref.tabIndex = 0;
      const open = event => { event.stopPropagation(); openRef(findRef(m[1]), pane); };
      ref.addEventListener('click', open); ref.addEventListener('keydown', event => { if (event.key === 'Enter') open(event); });
      box.append(ref); last = m.index + m[0].length - 1;
    }
    box.append(value.slice(last));
    return box;
  }
  // Customize → Card text: 'printed' or 'split', kept in this browser; nothing chosen: split while Guess which effect is on.
  const TEXT_KEY = 'spellspeed-card-text';
  // Read once (no storage read per card shown); Customize's choice updates it.
  let textChoice = null;
  try { const v = localStorage.getItem(TEXT_KEY); if (v === 'printed' || v === 'split') textChoice = v; } catch {}
  const splitText = () => (textChoice ? textChoice === 'split' : config.effectText !== false && config.effectGuess === true);
  // Whether the card text the player reads is split (numbered effects): the DuelingBook look shows DuelingBook's own text, split only when
  // chosen in Customize (content.js effectText); the Spellspeed look its own panel (splitText).
  const shownSplit = () => (root?.dataset.look === 'db' ? textChoice === 'split' : splitText());
  // In DuelingBook's layout the text on the left is DuelingBook's preview, split by content.js: there, nothing chosen prints it
  // (content.js effectText, html.dblite-own-dblook), and a choice reaches it through the 'spellspeed-card-text' event.
  const cardText = {
    // The DuelingBook look prints DuelingBook's text until Split is chosen (content.js, shownSplit): the selector says so too (audit A #10).
    get: () => (textChoice || (root?.dataset.layout === 'db' ? 'printed' : splitText() ? 'split' : 'printed')),
    set(v) {
      if (v !== 'printed' && v !== 'split') return false;
      textChoice = v; try { localStorage.setItem(TEXT_KEY, v); } catch {}
      try { window.dispatchEvent(new CustomEvent('spellspeed-card-text', { detail: v })); } catch (error) { warn(error); }
      // The card read on the left is written again in the new way.
      if (shell?.insp) { paneKept.clear(); delete shell.insp.dataset.sig; if (lastLay?.mode === 'wide') inspectorContent(shell.insp); }
      if (shell) try { updateUsed(); } catch (error) { warn(error); }
      return true;
    }
  };
  // The card text with its effects apart and numbered (SpellspeedEffectText, the same as in DuelingBook's preview).
  let fxStyled = false;
  function effectsApart(info, index, card) {
    const box = el('div', 'od-text od-fxtext');
    const section = (title, text) => { const span = el('span'), part = linkedText(text, index, info.name); if (title) span.append(el('b', '', title)); span.append(...part.childNodes); box.append(span); };
    if (info.pend) { section('Pendulum Effect', info.pend); if (info.text) section('Monster Effect', info.text); } else section('', info.text);
    const tool = window.SpellspeedEffectText;
    // Effects are split (①②, OCG order, colours) only while effect tracking (Guess which effect) is on; off, the printed text as
    // before (a player's review, 2026-11-27). The Deck Constructor keeps its own Separate effects setting. Customize → Card text
    // overrides both (the same review: the switch was not found in the toolbar popup).
    if (!tool || !splitText() || card.card_type === 'Monster' && card.monster_color === 'Normal' && !info.pend) return box;
    if (!fxStyled) {
      const from = doc.getElementById('dblite-effect-text-style')?.textContent;
      if (from) { fxStyled = true; const style = el('style'); style.id = 'dblite-own-effect-text'; style.textContent = from.replaceAll('#preview_txt', '.od-fxtext') + '.od-fxtext>span{display:block}.od-fxtext>span+span{margin-top:10px}.od-fxtext>span>b{display:block;color:#8693b4;font-weight:600;font-size:12px}'; doc.head.append(style); }
    }
    try { tool.apply(box, card, { on: true, ocg: config.effectOcg === true, color: config.effectColors !== false }); } catch (error) { warn(error); }
    return box;
  }
  // Once-per-turn effects already used (Say which effect): their numbers on our cards too.
  // In a replay: the effects guessed so far this turn (this Duel for a once-per-Duel limit), at the play shown.
  const replayTool = {
    circled: n => (n <= 20 ? String.fromCharCode(0x245f + n) : `(${n})`),
    state: () => RP?.fxUses || [],
    usesOn(card, owner) {
      const E = window.SpellspeedEffects, record = fxRecord(card), st = RP.model.states[RP.pos], found = new Map();
      if (!E || !record) return [];
      for (const u of RP.fxUses) {
        if (u.pos > RP.pos || u.game !== st.game || u.name !== record.name || u.user !== playerName(owner)) continue;
        const e = E.split(u.record).effects.find(x => x.n === u.n), o = u.part && e?.options.find(x => x.key === u.part), opt = o?.opt || e?.opt;
        if (!opt || opt.kind !== 'duel' && u.turn !== st.turn || /^(?:soft|chain)$/.test(opt.kind) && u.id !== keyOf(card)) continue;
        const key = `${u.n}${o?.opt ? u.part : ''}`, has = found.get(key);
        // The same copy announced twice is one use.
        if (has) { if (!has.ids.includes(u.id) || opt.kind === 'soft') has.count++; has.ids.push(u.id); continue; }
        found.set(key, { n: u.n, part: u.part, parts: e.options?.some(x => x.opt) ? e.options.map(x => x.key).join('') : '', count: 1, kind: opt.kind, label: u.label, ids: [u.id] });
      }
      return [...found.values()];
    }
  };
  function updateUsed() { withBoard(() => { markUsed(); markChain(); }); }
  function markChain() {
    if (!shownView) return;
    const W = window.DBLiteWatch, on = typeof W?.chainNumber === 'function' && ask(() => W.level?.(), 'off') !== 'off' && ask(() => window.DBLiteCast?.get?.().show, '') === 'full';
    if (!on && !shell.stage.querySelector('.od-chain')) return;
    for (const node of shell.stage.querySelectorAll(':is(.od-board,.od-hand) .od-card[data-card-id]:not(.under)')) {
      // Only a card this viewer sees now is asked about.
      let n = 0; if (on) { try { const card = findCard(node.dataset.cardId); n = card && canSee(card) ? Number(W.chainNumber(node.dataset.cardId)) || 0 : 0; } catch {} }
      const old = node.querySelector(':scope>.od-chain');
      if (!n) { old?.remove(); continue; }
      const chip = old || el('b', 'od-chain'); word(chip, String(n)); if (chip.title === '') chip.title = 'Chain Link, as declared';
      if (!old) node.append(chip);
    }
  }
  function markUsed() {
    const tool = REPLAY ? replayTool : window.DBLiteEffects, any = (!REPLAY || guessing()) && tool?.usesOn && tool.state().length;
    if (!shownView) return;
    // The parts of an effect used this turn, in the card text on the left.
    for (const box of shell.insp.querySelectorAll('.od-fxtext[data-card-id]')) {
      const card = any ? findCard(box.dataset.cardId) : null, owner = card && data(card, 'controller');
      const keys = new Set(card && owner && canSee(card) ? tool.usesOn(card, owner).filter(u => u.parts).map(u => tool.circled(u.n) + u.part) : []);
      for (const part of box.querySelectorAll('.dblite-fx-part')) { const used = keys.has((part.closest('.dblite-fx-effect')?.dataset.n || '') + part.dataset.n); if (part.classList.contains('used') !== used) { part.classList.toggle('used', used); part.title = used ? 'Used this turn' : ''; } }
    }
    // The marks on the cards name effects by their numbers and letters: only while the card text shown is split, where those numbers are
    // (user, 2026-11-28: a mark on the card "didn't really make sense because the effects weren't even numbered on the sides").
    const marks = any && shownSplit();
    if (!marks && !shell.stage.querySelector('.od-used')) return;
    for (const node of shell.stage.querySelectorAll(':is(.od-board,.od-hand,.od-arc,.od-viewer) .od-card[data-card-id]:not(.under)')) {
      const card = marks ? findCard(node.dataset.cardId) : null, owner = card && data(card, 'controller');
      const used = card && owner && canSee(card) && data(card, 'face_down') !== true ? tool.usesOn(card, owner) : [], text = JSON.stringify(used), old = node.querySelector(':scope>.od-used');
      if (!used.length) { old?.remove(); continue; }
      if (old?.dataset.t === text) continue;
      old?.remove();
      // The number alone, in the colour its effect has in the card text; the number of times from the second on.
      const mark = el('span', 'od-used'); mark.dataset.t = text;
      // An effect with a limit on each of its parts: its letters, the used ones lit.
      const lettered = new Map();
      for (const u of used) if (u.parts) lettered.set(u.n, [...(lettered.get(u.n) || []), u]);
      for (const [num, uses] of lettered) {
        const n = el('b', 'parts'); n.style.setProperty('--fx', window.SpellspeedEffectText?.colourOf?.(num) || '#ffcf6b');
        for (const key of uses[0].parts) { const u = uses.find(x => x.part === key); n.append(el('i', u ? 'on' : '', key + (u?.count > 1 ? `×${u.count}` : ''))); }
        n.title = `Used this turn: ${uses.map(u => `${u.part} ${u.label}`).join('; ')}`; mark.append(n);
      }
      for (const u of used) if (!u.parts) { const n = el('b', '', `${tool.circled(u.n)}${u.part || ''}${u.count > 1 ? `×${u.count}` : ''}`); n.style.setProperty('--fx', window.SpellspeedEffectText?.colourOf?.(u.n) || '#ffcf6b'); n.title = `Used ${u.count > 1 ? `${u.count} times` : 'this turn'}${u.kind === 'soft' ? ' by this copy' : ''}: ${u.label}`; mark.append(n); }
      node.append(mark);
    }
  }
  // The letter of the part used, over its card for a moment, in its effect's colour.
  function popPart(id, n, part) {
    if (!part || !shownView || reduced() || !shownSplit()) return;
    const node = shell.stage.querySelector(`:is(.od-board,.od-hand,.od-opphand) .od-card[data-card-id="${String(id).replace(/["\\]/g, '')}"]`), b = node?.getBoundingClientRect();
    if (!b?.width) return;
    const mark = fxNode('od-partpop', around(b, 0.5), window.SpellspeedEffectText?.colourOf?.(n) || '#ffcf6b', [{ scale: 0.4, opacity: 0 }, { scale: 1.1, opacity: 1, offset: 0.2 }, { scale: 1, opacity: 1, offset: 0.75 }, { scale: 1, opacity: 0 }], { duration: M.t6, easing: M.out });
    mark.textContent = part;
  }
  // The effect picked after a declaration, under its line in the log.
  // Its log line may come a moment after it.
  doc.addEventListener('dblite-effect-said', event => setTimeout(() => {
    const d = event.detail || {}, line = [...(shell?.list?.querySelectorAll('.od-e.play') || [])].reverse().find(node => node.querySelector('b')?.textContent.startsWith('Declare') && (node.dataset.cardId === String(d.id) || node.querySelector('.cn')?.textContent === d.name));
    if (!line) return;
    line.querySelector('.q.fx')?.remove();
    line.querySelector('.txt')?.append(el('div', 'q fx', `${d.n} ${d.label}${d.word ? ` \u00b7 ${d.word}` : ''}`));
    const entry = entries.findLast(e => fxLines.get(e) === line), m = /^([\u2460-\u2473]|\(\d+\))([A-Z]?)/u.exec(String(d.n || ''));
    if (entry && m) { entry.g = fxTold({ n: m[1].length > 1 ? Number(m[1].slice(1, -1)) : m[1].charCodeAt(0) - 0x245f, part: m[2] }, 'declared', entry.hidden ? d.name : entry.name, entry.player, entry.key); saveLog(); watchNote(); }
  }, 700));
  // From the upper card, the new card opens under it; from the lower one, that one moves up and the new card takes its place.
  function openRef(item, pane) {
    if (!item) return;
    const a = pane === 1 && pair?.b ? pair.b : pair?.a || (inspect?.id ? { id: inspect.id } : null);
    pair = a ? { a, b: item } : { a: item, b: null };
    inspectorContent(shell.insp);
  }
  // DuelingBook's front made for a catalog card, kept by card (its making is most of the cost: lists opened, guessed Decks).
  const catalogMade = new Map();
  function catalogFront(card) {
    const key = `${card?.id}|${card?.name}`, had = catalogMade.get(key);
    if (had) return fitPrintSoon(had.cloneNode(true));
    const front = window.newCardFront?.();
    if (typeof front?.initializeFromData !== 'function') return null;
    front.initializeFromData(card);
    const node = front[0].cloneNode(true);
    node.removeAttribute('id'); node.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    node.querySelectorAll('img').forEach(img => { img.loading = 'eager'; });
    if (catalogMade.size >= 240) catalogMade.delete(catalogMade.keys().next().value);
    catalogMade.set(key, node.cloneNode(true));
    return fitPrintSoon(node);
  }
  function catalogFace(card, width, wait = false, offscreen = false) {
    try {
      const node = catalogFront(card), box = el('div', 'face');
      if (!node) return null;
      if (offscreen) for (const img of node.querySelectorAll('img')) img.decoding = 'async';
      scaled(box, width); box.append(node);
      const late = wait ? [...node.querySelectorAll('img')].filter(img => img.getAttribute('src') && !/blank\./.test(img.getAttribute('src')) && !img.complete) : [];
      if (late.length) whenReady(box, late, false);
      return box;
    } catch (error) { warn(error); return null; }
  }
  function catalogStats(c) {
    if (c.card_type !== 'Monster') return `${c.type || ''} ${c.card_type || ''}`.trim();
    const link = c.monster_color === 'Link';
    return [c.attribute, `${c.monster_color === 'Xyz' ? 'Rank' : link ? 'Link' : 'Level'} ${link ? c.arrows?.length ?? c.level ?? '' : c.level ?? ''}`.trim(), c.type, link ? `ATK ${c.atk}` : `ATK ${c.atk} / DEF ${c.def}`].filter(Boolean).join(' · ');
  }
  function thumb(c) { const img = el('img', 'od-thumb'); img.alt = ''; img.loading = 'lazy'; img.addEventListener('error', () => { img.style.visibility = 'hidden'; }); const n = Number(c?.id); if (n > 0) setImg(img, `${IMG}low-res/${n}.jpg`); return img; }
  function paneNode(item, index, count, width) {
    const pane = el('div', 'od-pane'), top = el('div', 'top');
    const closeB = () => { const b = el('button', 'od-x', '×'); b.type = 'button'; b.title = 'Close'; b.addEventListener('click', event => { event.stopPropagation(); pair = reading?.data ? { a: reading, b: null } : null; inspectorContent(shell.insp); }); return b; };
    if (item.list) {
      top.append(el('h3', '', `“${item.title}” · ${item.list.length}`), closeB());
      const rows = el('div', 'od-reflist');
      for (const c of item.list.slice(0, 120)) { const b = el('button'), tx = el('span', 'tx'); b.type = 'button'; b.dataset.name = c.name; tx.append(el('b', '', c.name), el('small', '', catalogStats(c))); b.append(thumb(c), tx); b.addEventListener('click', event => { event.stopPropagation(); refPeek(null); openRef({ data: c, from: item }, 0); }); rows.append(b); }
      pane.append(top, rows);
      return pane;
    }
    const card = item.id ? findCard(item.id) : null;
    if (item.id && (!card || !canSee(card))) return null;
    const info = item.data ? { name: item.data.name, stats: catalogStats(item.data), pend: item.data.pendulum ? String(item.data.pendulum_effect || '') : '', text: String(item.data.effect || '') }
      : { name: nameOf(card), stats: statsLine(card), pend: String(fdata(card, 'pendulum_effect') || ''), text: String(fdata(card, 'effect') || '') };
    if (genesysOn()) { const n = item.data ? referencePoints(item.data) : pointsOf(card); if (n) info.stats = `${info.stats} · ${n} Genesys point${n === 1 ? '' : 's'}`; }
    // One card read in the left column: its picture at 70 % of the column (player, 2026-11-26: big for no reason; the Watcher below gets
    // the room). Text and stats keep their size.
    const art = count === 1 && lastLay?.mode === 'wide' ? 0.7 : 1;
    const w = Math.round(Math.min(width, innerHeight * 0.36 * 813 / 1185 / (lastLay?.ui || 1)) * art), face = item.data ? catalogFace(item.data, w) : faceCopy({ id: item.id }, w, 'insp');
    if (face) { const frame = el('div', 'od-bigcard'); frame.style.width = `${w}px`; frame.style.height = `${Math.round(w * 1185 / 813)}px`; frame.dataset.w = w; frame.dataset.max = Math.round(width); frame.append(face); if (card) bigFinish(frame, card, w); pane.append(frame); }
    else { const img = el('img', 'big'); img.alt = ''; if (card && setImg(img, artOf(card))) pane.append(img); }
    if (item.from) { const b = el('button', 'od-x od-back', '‹'); b.type = 'button'; b.title = `Back to “${item.from.title}”`; b.addEventListener('click', event => { event.stopPropagation(); openRef(item.from, 0); }); top.append(b); }
    top.append(el('h3', '', info.name)); if (index === 1) top.append(closeB());
    pane.append(top, el('div', 'od-stats', info.stats));
    const printed = item.data || {}, get = key => (item.data ? printed[key] : fdata(card, key));
    const apart = effectsApart(info, index, { name: info.name, effect: info.text, pendulum_effect: info.pend, pendulum: !!info.pend, card_type: get('card_type'), monster_color: get('monster_color'), type: get('type'), is_effect: get('is_effect'), flip: get('flip'), treated_as: get('treated_as') });
    if (item.id) apart.dataset.cardId = item.id;
    pane.append(apart);
    return pane;
  }
  // The card panel's picture wears the card's finish, as the card does in the hand and on the field (user, 2026-11-29); its light
  // follows the pointer over the picture, from pointer events only (nothing runs at rest).
  const paneFinish = card => (card && canSee(card) ? window.DBLiteSpace?.finishFor?.(nameOf(card), data(card, 'controller') === G.player2) || '' : '');
  function bigFinish(frame, card, w) {
    if (!paneFinish(card)) return;
    dressLike(frame, card);
    frame.style.setProperty('--cw', `${w}px`);
    const light = event => {
      if (event.pointerType === 'touch') return;
      const b = frame.getBoundingClientRect(); if (!b.width) return;
      frame.style.setProperty('--mx', `${Math.round(Math.min(1, Math.max(0, (event.clientX - b.left) / b.width)) * 100)}%`);
      frame.style.setProperty('--my', `${Math.round(Math.min(1, Math.max(0, (event.clientY - b.top) / b.height)) * 100)}%`);
    };
    frame.addEventListener('pointermove', light, { passive: true });
    frame.addEventListener('pointerleave', () => { frame.style.removeProperty('--mx'); frame.style.removeProperty('--my'); });
  }
  const paneKept = new Map();
  // ---------- The card read on the left fits its column (user, 2026-12-02: "the text doesn't fit the card text box, nowhere, for most
  // cards"; "Assault Blackwing - Kusanagi the Gathering Storm" did not fit either). Measured once per card shown and once per size of
  // the column (the Watcher opened or closed, the window or the column resized), never in a loop: a ResizeObserver on the panel, whose
  // own size the fit never changes.
  const NAME_MIN = 0.65, TEXT_FLOOR = 11, ART_LINES = 5, ART_RATIO = 1185 / 813;
  // The name: one line, smaller down to 65 % of its size; longer still, two lines at 65 %. Never cut, never "…".
  function nameFit(base, room, need) {
    if (!(room > 0) || !(need > room + 0.5)) return { size: base, wrap: false };
    const k = room / need;
    if (k >= NAME_MIN) return { size: Math.max(base * NAME_MIN, Math.floor(base * k * 0.98 * 4) / 4), wrap: false };
    return { size: Math.round(base * NAME_MIN * 4) / 4, wrap: true };
  }
  // The text: its size while it fits, else smaller down to a readable floor (`fits(size)` lays it out at that size: one layout per
  // call, at most six), else the floor and its box scrolls.
  function textFit(base, floor, fits) {
    if (fits(base)) return { size: base, scroll: false };
    if (floor >= base || !fits(floor)) return { size: Math.min(base, floor), scroll: true };
    let lo = floor, hi = base;
    for (let i = 0; i < 4; i++) {
      const mid = Math.round((lo + hi) * 2) / 4;
      if (mid <= lo || mid >= hi) break;
      if (fits(mid)) lo = mid; else hi = mid;
    }
    return { size: lo, scroll: false };
  }
  // The picture of one card read in the wide view: with the Watcher beside it, as it was (70 % of the column's room, the Watcher
  // takes the rest); without it, as large as the column allows while the text keeps five lines (`reserve`: name, stats and those
  // lines), never smaller than before. Card proportions kept.
  function artFit({ today, max, room, reserve, watcher }) {
    if (watcher || !(room > 0)) return today;
    return Math.max(today, Math.min(max || today, Math.floor((room - reserve) / ART_RATIO)));
  }
  // The text printed on a card's picture: DuelingBook fits it (setCardText, setText) only on cards it draws on its own page; every copy
  // made off the page (the hand, the field, lists, flights, the panel, the catalog's, a replay's pictures) kept the full size and ran
  // past the text box, and long names were cut (user, 2026-12-02: "nowhere, for most cards"). DuelingBook's own steps, written here
  // (rewind.js swaps setCardText for a collector while it records). A front is 813 x 1185 at every size on screen (each face scales it by
  // transform), so one fit per printed content serves every copy and size: kept by content and written on a new copy without reading
  // anything. Content not fitted yet is measured on a copy without pictures, off the view, in one idle job (never in a hover or a frame).
  const PRINT_TEXT = '.effect_txt', PRINT_PEND = '.card_pendulum_effect_txt', PRINT_LINES = '.name_txt,.name2_txt,.type_txt';
  const PRINT_PARTS = `${PRINT_TEXT},${PRINT_PEND},${PRINT_LINES}`, PRINT_KEEP = ['fontSize', 'lineHeight', 'width', 'transform', 'transformOrigin', 'whiteSpace'];
  const printFits = new Map(), printFitted = new WeakSet(), printWait = new Map();
  let printJob = 0, printProbe = null, printFontsWaited = false;
  const printParts = front => [...front.querySelectorAll(PRINT_PARTS)];
  // What the fit depends on: each part's class, starting inline style (box, display) and text.
  const printKey = parts => parts.map(n => `${n.className}~${n.style.cssText}~${n.textContent}`).join('\u0001');
  function printPut(front, parts, fit) {
    if (fit.length !== parts.length) return false;
    parts.forEach((n, i) => Object.assign(n.style, fit[i])); printFitted.add(front);
    return true;
  }
  function printKeep(key, parts) {
    if (printFits.size >= 3000) printFits.delete(printFits.keys().next().value);
    printFits.set(key, parts.map(n => Object.fromEntries(PRINT_KEEP.map(k => [k, n.style[k] || '']))));
  }
  // A measure taken before the card fonts are in would stay wrong all night: kept only once they are.
  function printFontsIn(front) {
    if (printFontsWaited || typeof doc.fonts?.check !== 'function') return true;
    for (const n of front.querySelectorAll(`${PRINT_TEXT},.name_txt`)) {
      const look = getComputedStyle(n), font = `${look.fontStyle} ${look.fontWeight} 20px ${look.fontFamily}`;
      try { if (look.fontFamily && !doc.fonts.check(font)) return font; } catch { /* a font string the browser cannot read: no wait */ }
    }
    return true;
  }
  // DuelingBook's steps on several fronts at once: each step writes them all, then one read for all (one layout a step). setCardText:
  // 29 px / 1; 24 px / 1.04; 697 px wide, 98 % wide; 21 px / 680 px / 1; 19; 16.5; then 1 px less at a time. A Pendulum effect:
  // size - 1, line height size + 1. One-line texts (setText): no wrap, squeezed to their width. Returns per front: measured or not.
  function printSteps(fronts) {
    const texts = [], pends = [], lines = [], seen = fronts.map(() => false);
    fronts.forEach((front, i) => {
      const text = front.querySelector(PRINT_TEXT), pend = front.querySelector(PRINT_PEND);
      if (text?.textContent && text.style.display !== 'none') texts.push([text, i]);
      if (pend?.textContent && pend.style.display !== 'none') pends.push([pend, i]);
      for (const n of front.querySelectorAll(PRINT_LINES)) if (n.textContent && n.style.display !== 'none') lines.push([n, i]);
    });
    const set = (list, s) => { for (const [n] of list) Object.assign(n.style, typeof s === 'function' ? s(n) : s); };
    const still = list => { const over = list.map(([n]) => n.scrollHeight > n.clientHeight); return list.filter((x, k) => over[k]); };
    set(lines, { whiteSpace: 'nowrap', transform: 'scaleX(1)' }); set(texts, { fontSize: '29px', lineHeight: '1' });
    // The first read lays out everything written above.
    const wide = lines.map(([n, i]) => { const w = n.clientWidth; if (w > 0) seen[i] = true; return [w, n.scrollWidth]; });
    for (const [n, i] of texts) if (n.clientHeight > 0) seen[i] = true;
    let left = still(texts);
    let pend = still(pends.filter(([n]) => n.clientHeight > 0));
    lines.forEach(([n], k) => { const [w, full] = wide[k]; if (w > 0 && full > w) { n.style.transform = `scaleX(${w / full})`; n.style.transformOrigin = 'top left'; } });
    set(left, { fontSize: '24px', lineHeight: '1.04' }); left = still(left);
    set(left, { width: '697px', transform: 'matrix(0.98, 0, 0, 1, 0, 0)' }); left = still(left);
    set(left, { fontSize: '21px', width: '680px', lineHeight: '1', transform: '' }); left = still(left);
    set(left, { fontSize: '19px' }); left = still(left);
    set(left, { fontSize: '16.5px' }); left = still(left);
    for (let k = 0; left.length && k < 50; k++) { set(left, n => ({ fontSize: `${parseInt(n.style.fontSize, 10) - 1}px` })); left = still(left.filter(([n]) => parseInt(n.style.fontSize, 10) > 4)); }
    for (let k = 0; pend.length && k < 24; k++) { set(pend, n => { const size = parseFloat(n.style.fontSize) || 25; return { lineHeight: `${size + 1}px`, fontSize: `${size - 1}px` }; }); pend = still(pend.filter(([n]) => (parseFloat(n.style.fontSize) || 25) > 8)); }
    return seen;
  }
  // The card panel's picture: fitted at once (it is read right away), in place once it is laid out; the fit is kept for every copy after.
  function fitPrint(front) {
    if (!front || printFitted.has(front)) return;
    const parts = printParts(front);
    if (!parts.length) return;
    const key = printKey(parts), had = printFits.get(key);
    if (had && printPut(front, parts, had)) return;
    if (!front.querySelector(PRINT_TEXT)?.clientHeight && !front.querySelector('.name_txt')?.clientWidth) return;
    printFitted.add(front);
    if (printSteps([front])[0] && printFontsIn(front) === true) printKeep(key, parts);
  }
  // Any other copy: the kept fit written at once (no read), else fitted with the next idle job. Returns the front.
  function fitPrintSoon(front) {
    if (!front || printFitted.has(front)) return front;
    const parts = printParts(front);
    if (!parts.length) return front;
    const key = printKey(parts), had = printFits.get(key);
    if (had && printPut(front, parts, had)) return front;
    let wait = printWait.get(key);
    if (!wait) {
      // Measured on a copy taken now, as it starts (its pictures out: they play no part in the text's box).
      const sample = front.cloneNode(true);
      for (const img of sample.querySelectorAll('img,canvas')) img.remove();
      printWait.set(key, wait = { sample, fronts: [], tries: 0 });
    }
    if (wait.fronts.length < 24) wait.fronts.push(front);
    if (printWait.size > 400) printWait.delete(printWait.keys().next().value);
    printSoon();
    return front;
  }
  function printSoon(ms = 0) {
    if (printJob) return;
    printJob = 1;
    const run = () => { printJob = 0; printMeasure(); };
    if (ms) setTimeout(run, ms); else if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 300 }); else setTimeout(run, 30);
  }
  function printMeasure() {
    if (!printWait.size) return;
    if (!root?.isConnected) { printWait.clear(); return; }
    const batch = [];
    for (const [key, wait] of printWait) {
      const had = printFits.get(key);
      if (had) { printWait.delete(key); for (const f of wait.fronts) printPut(f, printParts(f), had); continue; }
      batch.push([key, wait, wait.sample.cloneNode(true)]);
      if (batch.length >= 16) break;
    }
    if (!batch.length) return;
    if (!printProbe) { printProbe = el('div', 'od-minihost od-printprobe'); printProbe.setAttribute('aria-hidden', 'true'); }
    if (printProbe.parentNode !== root) root.append(printProbe);
    printProbe.replaceChildren(...batch.map(b => b[2]));
    const seen = printSteps(batch.map(b => b[2]));
    let font = true, later = false;
    batch.forEach(([key, wait, copy], i) => {
      // Not laid out (the view hidden): tried again a little later, a few times.
      if (!seen[i]) { if (++wait.tries > 5) printWait.delete(key); else later = true; return; }
      const fonts = printFontsIn(copy);
      if (fonts !== true) { font = fonts; return; }
      const parts = printParts(copy);
      printKeep(key, parts); printWait.delete(key);
      const fit = printFits.get(key);
      // One write phase for every copy waiting for this content.
      for (const f of wait.fronts) printPut(f, printParts(f), fit);
    });
    printProbe.replaceChildren();
    if (font !== true) {
      // The card fonts are not in yet: measured again once they are (or after 3 s whatever happens).
      Promise.race([doc.fonts.load(font).catch(() => {}), new Promise(done => setTimeout(done, 3000))]).then(() => { printFontsWaited = true; printSoon(); });
    } else if (printWait.size) printSoon(later ? 1000 : 0);
  }
  // The Watcher stands in the left column (watch.js mounts it there and marks the column): read from classes only, no layout.
  const watcherBeside = () => !!shell?.left?.classList.contains('od-w-on') && !!shell.left.querySelector(':scope>.od-w:not([hidden])');
  // The column's size, kept by its ResizeObserver (read there, after layout): a hovered card's panel does not read it again.
  let panelSeen = null, inspSize = '';
  // What a fitted panel row was fitted for: the column's size, the Watcher beside it, the look and theme (their fonts).
  const panelRoom = size => `${size}|${watcherBeside() ? 'w' : ''}|${JSON.stringify(root?.dataset || {})}|${doc.documentElement.dataset.dbetterTheme || ''}`;
  function fitPanel(row) {
    if (!shell || !row?.isConnected || row.parentNode !== shell.insp) return;
    if (!panelSeen && typeof ResizeObserver === 'function') {
      panelSeen = new ResizeObserver(() => { inspSize = `${shell.insp.clientWidth}x${shell.insp.clientHeight}`; const now = shell.insp.querySelector(':scope>.od-panes'); if (now && now.dataset.fitAt !== panelRoom(inspSize)) fitPanel(now); });
      panelSeen.observe(shell.insp);
    }
    const panes = [...row.children].filter(n => n.classList.contains('od-pane'));
    for (const front of row.querySelectorAll('.od-bigcard .cardfront')) fitPrint(front);
    const size = inspSize || `${shell.insp.clientWidth}x${shell.insp.clientHeight}`, room = panelRoom(size);
    // A kept row (paneKept: hovering back onto a card) already fitted for this room: nothing to measure (fitPanel was 45 ms a card
    // crossed at 4x CPU, all layout reads, on every pass over the same hand: hover re-measure 2026-12-02).
    if (row.dataset.fitAt === room) return;
    const [width, height] = size.split('x').map(Number);
    row.dataset.fitAt = room;
    if (!height) return;
    // Names first (one layout for all), then the picture, then the text in the room left.
    const names = row.querySelectorAll('.od-pane h3');
    for (const h3 of names) { h3.style.fontSize = ''; h3.classList.add('od-1line'); }
    const asked = [...names].map(h3 => [parseFloat(getComputedStyle(h3).fontSize) || 15, h3.clientWidth, h3.scrollWidth]);
    names.forEach((h3, i) => { const [base, room, need] = asked[i], fit = nameFit(base, room, need); if (fit.size !== base) h3.style.fontSize = `${fit.size}px`; h3.classList.toggle('od-1line', !fit.wrap); h3.dataset.fit = fit.wrap ? 'wrap' : fit.size !== base ? 'shrunk' : 'fits'; });
    const one = panes.length === 1 && !row.classList.contains('two');
    for (const pane of panes) {
      const text = pane.querySelector(':scope>.od-text');
      if (!text) continue;
      text.style.fontSize = ''; text.style.maxHeight = '';
      const base = parseFloat(getComputedStyle(text).fontSize) || 13;
      const frame = one ? pane.querySelector(':scope>.od-bigcard[data-w]') : null;
      let w = 0;
      const sizeArt = to => {
        if (!to || Math.abs(to - frame.offsetWidth) <= 0.5) return;
        frame.style.width = `${to}px`; frame.style.height = `${Math.round(to * ART_RATIO)}px`;
        const face = frame.querySelector(':scope>.face'); if (face) scaled(face, to);
        if (frame.style.getPropertyValue('--cw')) frame.style.setProperty('--cw', `${to}px`);
      };
      if (frame) {
        const today = Number(frame.dataset.w) || 0, top = pane.querySelector(':scope>.top'), stats = pane.querySelector(':scope>.od-stats');
        const reserve = (top?.offsetHeight || 0) + (stats?.offsetHeight || 0) + ART_LINES * base * 1.45 + 3 * 6 + 4;
        w = artFit({ today, max: Math.min(Number(frame.dataset.max) || today, pane.clientWidth || width), room: pane.clientHeight, reserve, watcher: watcherBeside() });
        sizeArt(w);
        frame.dataset.art = w > today ? 'grown' : 'kept';
      }
      // One card: its text box scrolls under the picture; two: the pane does, as before.
      const box = one ? text : pane, fits = size => { text.style.fontSize = `${size}px`; return box.scrollHeight <= box.clientHeight + 1; };
      let fit = textFit(base, Math.min(base, TEXT_FLOOR), fits);
      // Still too long at the floor (the Watcher beside it: a box of a few lines): the picture gives up height first, down to 55 % of
      // its size, then the text may go to 10 px; only then the box scrolls (user, 2026-12-02: the text must fit).
      if (fit.scroll && frame && w) {
        const less = shortArt(w, frame.offsetHeight, box.scrollHeight - box.clientHeight);
        if (less < w) { sizeArt(less); frame.dataset.art = 'shrunk'; fit = textFit(Math.min(base, TEXT_FLOOR), Math.min(base, TEXT_FLOOR), fits); }
      }
      if (fit.scroll) fit = { size: Math.min(base, TEXT_LAST), scroll: !fits(Math.min(base, TEXT_LAST)) };
      text.style.fontSize = fit.size === base ? '' : `${fit.size}px`;
      text.dataset.fit = fit.scroll ? 'scroll' : fit.size !== base ? 'shrunk' : 'fits';
      // A box that scrolls ends on a whole line (never half a line cut at its foot).
      if (fit.scroll && one) { const end = wholeLines(text); if (end) text.style.maxHeight = `${end}px`; }
    }
  }
  // The picture's width once it gives `need` px of height to the text: never under ART_MIN of its height (card proportions kept).
  const ART_MIN = 0.55, TEXT_LAST = 10;
  function shortArt(w, h, need) {
    if (!(w > 0) || !(need > 0)) return w;
    const height = h || w * ART_RATIO, to = Math.max(height * ART_MIN, height - need - 2);
    return Math.max(1, Math.floor(to / ART_RATIO));
  }
  // The height of a scrolling text box that shows only whole lines: the foot of the last line box seen in full (one read).
  function wholeLines(box) {
    try {
      box.scrollTop = 0;
      const top = box.getBoundingClientRect().top, room = box.clientHeight, range = doc.createRange(); range.selectNodeContents(box);
      const k = box.offsetHeight ? box.getBoundingClientRect().height / box.offsetHeight : 1;
      let end = 0;
      for (const r of range.getClientRects()) { const foot = (r.bottom - top) / (k || 1); if (r.height > 0 && foot <= room + 0.5 && foot > end) end = foot; }
      return end > 0 && end < room - 0.5 ? Math.ceil(end) : 0;
    } catch { return 0; }
  }
  function inspectorContent(target, big = true) {
    if (target === shell?.insp && root?.dataset.layout === 'db') return target;
    if (shell && target === shell.insp && (pair || inspect?.id)) {
      const items = pair ? [pair.a, pair.b].filter(Boolean) : [{ id: inspect.id }];
      const seen = items.map(i => i.id ? [i.id, frontOf({ id: i.id }), !!findCard(i.id) && canSee(findCard(i.id)), paneFinish(findCard(i.id))] : [i.title || '', i.data?.id || '', i.list?.length || 0]);
      const sig = JSON.stringify([seen, lastLay?.left, innerHeight, list(window.Cards).length, watcherBeside()]);
      if (target.dataset.sig === sig && target.firstElementChild) return target;
      const room = lastLay?.left ? lastLay.left / (lastLay.ui || 1) - 8 : target.clientWidth || 300, width = items.length > 1 ? Math.max(90, Math.min(150, room * 0.36)) : Math.max(90, room);
      const full = `${sig}|${[config.effectText, config.effectOcg, config.effectColors, !!window.SpellspeedEffectText, splitText()].join()}|${G.duelId}`, again = paneKept.get(full);
      if (again && [...again.querySelectorAll('.od-bigcard')].every(box => box.querySelector(':scope>.face'))) { paneKept.delete(full); paneKept.set(full, again); target.replaceChildren(again); target.dataset.sig = sig; fitPanel(again); return target; }
      // The faces shown now are let go of first (nothing is painted in between): a pane for the same card takes its decoded face back
      // instead of a new copy that is blank until its pictures are decoded.
      const before = [...target.childNodes]; target.replaceChildren();
      const panes = items.map((item, i) => paneNode(item, i, items.length, width));
      if (!panes.every(Boolean)) target.replaceChildren(...before);
      if (panes.every(Boolean)) {
        const row = el('div', `od-panes${items.length > 1 ? ' two' : ''}`); row.append(...panes);
        target.replaceChildren(row); target.dataset.sig = sig;
        fitPanel(row);
        paneKept.set(full, row); if (paneKept.size > 24) paneKept.delete(paneKept.keys().next().value);
        return target;
      }
      if (pair?.b && panes[1] && !panes[0]) { pair = { a: pair.b, b: null }; return inspectorContent(target, big); }
      pair = null;
    }
    if (target.dataset?.sig != null) delete target.dataset.sig;
    const info = inspectInfo();
    if (!info && (!target.firstElementChild || target.childElementCount === 1 && target.firstElementChild.classList.contains('none'))) { if (target !== shell?.insp && !target.firstElementChild) target.append(el('p', 'od-hint none', 'Hover or tap a card to read it here.')); return target; }
    target.replaceChildren();
    if (!info) { if (target !== shell?.insp) target.append(el('p', 'od-hint none', 'Hover or tap a card to read it here.')); return target; }
    if (info.hidden) { target.append(el('p', 'od-hint', info.hidden)); return target; }
    const img = el('img', 'big'); img.alt = '';
    if (big && setImg(img, info.art)) target.append(img);
    target.append(el('h3', '', info.name), el('div', 'od-stats', info.stats));
    if (info.pend) target.append(el('div', 'od-text', `Pendulum: ${info.pend}`));
    target.append(el('div', 'od-text', info.text));
    return target;
  }
  function inspectCard(card, mark = true) {
    const id = data(card, 'id');
    if (id == null || !canSee(card)) return;
    readHere({ id: String(id) });
    inspect = { id: String(id) };
    if (mark) {
      for (const node of root.querySelectorAll('.od-card.sel')) node.classList.remove('sel');
      for (const node of root.querySelectorAll(`.od-card[data-card-id="${String(id).replace(/["\\]/g, '')}"]`)) node.classList.add('sel');
    }
    if (hasInspector()) inspectorContent(shell.insp);
  }
  function showInspector(anchor) {
    if (hasInspector()) { inspectorContent(shell.insp); return; }
    const box = el('div', 'od-group'); inspectorContent(box);
    if (phoneMode()) box.append(btn('Close', closeLayer));
    showLayer(box, anchor);
  }
  // Over a card's name in a text: that card, beside it, until the pointer leaves (a click still opens it to stay).
  let peekAt = null, peekBox = null;
  function refPeek(node) {
    if (node === peekAt) return;
    peekAt = node; peekBox?.remove(); peekBox = null;
    if (!node || drag) return;
    const item = findRef(node.dataset.name || node.textContent);
    if (!item) return;
    const box = peekBox = el('div', 'od-peekcard'), w = 210;
    if (item.data) { const face = catalogFace(item.data, w); if (face) { const frame = el('div', 'od-bigcard'); frame.style.width = `${w}px`; frame.style.height = `${Math.round(w * 1185 / 813)}px`; frame.append(face); box.append(frame); } box.append(el('b', '', item.data.name), el('span', 'st', catalogStats(item.data))); const text = el('div', 'tx'); text.append(...linkedText(String(item.data.effect || ''), 0, item.data.name).childNodes); box.append(text); }
    else { box.append(el('b', '', `“${item.title}” · ${item.list?.length || 0}`)); for (const c of (item.list || []).slice(0, 10)) { const line = el('span', 'st row'); line.append(thumb(c), c.name); box.append(line); } if (item.list?.length > 10) box.append(el('span', 'st', `and ${item.list.length - 10} more: click`)); }
    root.append(box); fitPrint(box.querySelector('.od-bigcard .cardfront'));
    const r = node.getBoundingClientRect(), b = box.getBoundingClientRect(), left = shell.left.getBoundingClientRect().right + 8;
    box.style.left = `${Math.round(Math.min(innerWidth - b.width - 8, Math.max(left, 8)))}px`; box.style.top = `${Math.round(Math.max(8, Math.min(innerHeight - b.height - 8, r.top - 60)))}px`;
  }
  function hoverPop(event, node) {
    if (phoneMode() || hasInspector() || drag) return;
    // One card text at a time (duo.mjs 2026-11-29, 960 x 540): no hover text while a menu or the clicked card's text is open.
    const pop = shell.pop;
    if (!node || layer) { hide(pop, true); return; }
    inspectorContent(pop);
    hide(pop, false);
    const x = Math.min(innerWidth - 240, event.clientX + 18), y = Math.max(8, Math.min(innerHeight - 340, event.clientY - 60));
    pop.style.left = `${Math.max(8, x)}px`; pop.style.top = `${y}px`;
  }

  // ---------- Layers: desktop menus beside the card, phone bottom sheets ----------
  function closeLayer() { const old = layer; layer = null; old?.held?.classList.remove('od-held'); old?.remove(); old?.onCancel?.(); if (old?.onCancel && typeof carried !== 'undefined') markSent(); }
  function showLayer(content, anchor, asSheet = phoneMode(), extraClass = '', place = 'side') {
    closeLayer();
    if (asSheet) {
      const sheet = el('div', 'dblite-own-sheet'), box = el('div', 'od-sheet-box');
      box.append(content); sheet.append(box);
      sheet.addEventListener('click', event => { if (event.target === sheet) closeLayer(); });
      layer = sheet;
    } else {
      // Classes go on before the menu is measured, so its place fits its real width.
      const menu = el('div', `od-menu ${extraClass}`.trim()); menu.append(content); layer = menu;
    }
    layer.opener = anchor || null;
    if (!dbLook() && lastLay && (extraClass.includes('od-phasemenu') || extraClass === 'od-list')) {
      layer.classList.add('od-scaled-menu');
      if (extraClass === 'od-list' && anchor?.closest('.od-cell,.od-arc,.od-viewer')) layer.classList.add('od-field-actions');
      layer.style.setProperty('--cw', `${lastLay.cw}px`);
    }
    if (shell?.pop) hide(shell.pop, true); // the hover text gives way to it (hoverPop)
    doc.body.append(layer);
    if (!asSheet) {
      const r = anchor?.getBoundingClientRect?.(), box = layer.getBoundingClientRect();
      let w = box.width || 200, h = box.height || 200;
      // DuelingBook's layout: a card of the field opens its menu beside it, on the side with more room, upwards from its foot and above
      // the hand (it came down over the hand and the Spell/Trap row); too tall to stand above the hand, Move to and Other stand in a
      // second column when that still fits beside the card (B1 #5, 2026-11-27).
      // The DuelingBook look: as wide as the card, its foot on the card's top edge (DuelingBook's own card menu, measured 2026-11-27).
      if (r && place === 'db') {
        // Exactly as wide as the card (DuelingBook sets its menu's width to the card's: a longer entry wraps onto a taller row, never
        // widens the menu). As a minimum only, a field card's menu grew to its longest entry, about twice the card (user, 2026-12-02).
        layer.style.width = `${Math.min(innerWidth - 16, Math.round(r.width))}px`;
        // A hand card stays raised while its menu is open (user, 2026-11-28: it went down when the pointer reached the menu); the menu
        // stands on the raised card wherever its rise is at the moment (it eases up).
        let top = r.top;
        if (anchor.closest?.('.od-hand')) {
          const now = parseFloat(getComputedStyle(anchor).translate.split(' ')[1]) || 0, rise = parseFloat(getComputedStyle(root).getPropertyValue('--db-raise')) || 0;
          top = r.top - now - rise; anchor.classList.add('od-held'); layer.held = anchor;
          // The menu rises with its card (user, 2026-11-29: it stood where the card was going, and the card came up to meet it; DuelingBook
          // shows both together): it runs the card's own rise, same keyframes, same start, offset by the rise still to come.
          try {
            const rising = anchor.getAnimations?.().find(a => a.transitionProperty === 'translate' && a.playState === 'running'), y = v => parseFloat(String(v ?? '').split(' ')[1]) || 0;
            if (rising && typeof layer.animate === 'function') {
              const frames = rising.effect.getKeyframes().map(f => ({ offset: f.offset, easing: f.easing, translate: `0 ${y(f.translate) + rise}px` })), timing = rising.effect.getTiming();
              const follow = layer.animate(frames, { duration: timing.duration, delay: timing.delay, easing: timing.easing });
              // A rise that starts in this very frame has no start time yet: the two then start together on their own.
              if (rising.startTime != null) follow.startTime = rising.startTime; else if (rising.currentTime != null) follow.currentTime = rising.currentTime;
            }
          } catch (error) { warn(error); }
        }
        const bounds = layer.getBoundingClientRect(), h2 = bounds.height || h;
        const left2 = Math.max(0, Math.min(r.left, innerWidth - (bounds.width || r.width)));
        layer.style.left = `${Math.round(left2)}px`; layer.style.top = `${Math.round(Math.max(0, top - h2))}px`;
        return layer;
      }
      const onField = !!(r && lastLay?.db && lastLay.field && anchor?.closest?.('.od-board'));
      const handBox = onField ? shell.stage.querySelector('.od-hand')?.getBoundingClientRect() : null, foot = handBox?.height ? handBox.top - 6 : innerHeight - 8;
      if (onField && h > foot - 8 && content.classList?.contains('od-acts')) {
        // The rows split in two halves, in their order (a title stays with its rows, More ▸ stays whole); undone if it does not fit.
        const groups = [...content.children].filter(node => node.classList.contains('od-group')), cols = el('div', 'od-cols'), one = el('div', 'od-col'), two = el('div', 'od-col');
        const size = node => node.classList.contains('od-more') ? 1 : node.childElementCount, half = Math.ceil(groups.reduce((n, node) => n + size(node), 0) / 2);
        let count = 0, split = null;
        for (const node of groups) {
          if (count >= half) { two.append(node); continue; }
          const n = size(node);
          if (count + n <= half || n < 2 || node.classList.contains('od-more')) { one.append(node); count += n; continue; }
          let k = half - count; if (node.children[k - 1]?.classList.contains('od-gt')) k--;
          if (k <= 0) { two.append(node); count = half; continue; }
          const rest = node.cloneNode(false); rest.append(...[...node.children].slice(k)); one.append(node); two.append(rest); split = [node, rest]; count = half;
        }
        cols.append(one, two); content.append(cols); layer.classList.add('two');
        const wide = layer.getBoundingClientRect();
        if (one.childElementCount && two.childElementCount && wide.width <= Math.max(innerWidth - 8 - r.right - 6, r.left - 6 - 8)) ({ width: w, height: h } = wide);
        else { if (split) split[0].append(...split[1].children); for (const node of groups) content.append(node); cols.remove(); layer.classList.remove('two'); }
      }
      let left = r ? r.right + 6 : innerWidth / 2 - w / 2, top = r ? r.top : innerHeight / 2 - h / 2;
      if (r && place === 'above') { left = r.left + r.width / 2 - w / 2; top = r.top - h - 6; if (top < 8) top = r.bottom + 6; }
      else if (r && left + w > innerWidth - 8) left = r.left - w - 6;
      // DuelingBook's own panels stand beside the field in its layout: a menu of an open list stays in the list's frame.
      const frame = lastLay?.field && anchor?.closest?.('.od-arc')?.getBoundingClientRect();
      if (frame) { if (left + w > frame.right) left = r.left - w - 6; left = Math.max(frame.left, Math.min(left, frame.right - w)); top = Math.max(frame.top, top); }
      if (onField) {
        const [fl, fr] = lastLay.field;
        left = fr - r.right >= r.left - fl ? r.right + 6 : r.left - w - 6;
        if (w <= fr - fl) left = Math.max(fl, Math.min(left, fr - w));
        top = Math.min(r.bottom, foot) - h;
      }
      left = Math.max(8, Math.min(left, innerWidth - w - 8)); top = Math.max(8, Math.min(top, innerHeight - h - 8));
      // Never over its own card: kept in the board, a menu above a card high on it came down over the card, and the second click of
      // a double click (Declare) landed on the menu instead (player report, 2026-11-26). Then beside the card.
      if (r && left < r.right && left + w > r.left && top < r.bottom && top + h > r.top) {
        left = r.right + 6 + w <= innerWidth - 8 ? r.right + 6 : r.left - w - 6;
        top = Math.max(8, Math.min(r.top + r.height / 2 - h / 2, innerHeight - h - 8)); left = Math.max(8, left);
      }
      // Moved beside its card, a field card's menu still stays above the hand; taller than the room, it scrolls (Codex review #2).
      if (onField && top + h > foot) { top = Math.max(8, foot - h); if (top + h > foot) layer.style.maxHeight = `${Math.max(160, Math.round(foot - top))}px`; }
      layer.style.left = `${Math.round(left)}px`; layer.style.top = `${Math.round(top)}px`;
    }
    return layer;
  }
  // A tap on one of your cards: DuelingBook's own entries in DuelingBook's order, Spellspeed's extras after, in the player's order
  // when Customize → Card menu has one (arrangeMenu). On a phone, each zone play carries a mini row of the free zones, so a play is
  // two taps: the card, then the zone.
  function openActions(card, anchor, mode = '') {
    const entries = menuEntries(card), phone = phoneMode(), db = mode === 'db' && !phone;
    const box = el('div', 'od-acts');
    const head = el('div', 'od-head');
    if (phone) { const chip = el('span', 'chip'); setBg(chip, artOf(card)); head.append(chip); }
    head.append(el('b', '', nameOf(card) || 'Card')); if (!db) box.append(head);
    if (!entries.length) box.append(el('p', 'od-hint', typeof window.menu_reason === 'string' && window.menu_reason ? window.menu_reason : 'DuelingBook offers no play for this card now.'));
    // The DuelingBook look names a small card's plays as DuelingBook does (its showMenu, for a card drawn under a fifth of its size:
    // every card but those in the hand), so they fit a menu as wide as the card.
    const short = db && !anchor?.closest?.('.od-hand');
    const rows = entries.map(entry => ({ code: entry.data, make: () => {
      const row = el('div', 'od-act'); row.dataset.play = entry.data;
      const b = btn(short && DB_SHORT[entry.label] || entry.label, () => { closeLayer(); act(card, entry.data, entry.label); }); b.dataset.play = entry.data;
      row.append(b);
      if (phone && !cardInfo(card).onField && (MONSTER_PLAYS.includes(entry.data) || SPELL_PLAYS.includes(entry.data))) {
        const mini = el('div', 'od-mini');
        for (const zone of freeZones(entry.data, card)) {
          const z = btn(zoneName(zone), () => { closeLayer(); placeIn(card, entry.data, zone); }); z.dataset.zone = zone; mini.append(z);
        }
        row.append(mini);
      }
      return row;
    } }));
    // The DuelingBook look shows DuelingBook's entries only (Spellspeed's extras, such as "Summon to their field", stay in the Spellspeed look).
    const extra = (code, label, run) => db ? null : rows.push({ code, make: () => { const row = el('div', 'od-act'), b = btn(label, run); b.dataset.play = code; row.append(b); return row; } });
    // The opponent's field, directly (user, 2026-11-25).
    const across = !phone && sourceFrom(card), info = across && cardInfo(card), plays = entries.map(entry => entry.data);
    if (across && info.monster && !info.onField && (plays.includes('SS ATK') || plays.includes('SS DEF'))) {
      across.targets = dropTargets(across);
      const zones = across.targets.filter(t => t.kind === 'opponentZone').map(t => t.key);
      if (zones.length) for (const play of ['SS ATK', 'SS DEF']) if (plays.includes(play) && !(info.link && play === 'SS DEF')) {
        extra(`${play} across`, play === 'SS ATK' ? 'Summon to their field (ATK)' : 'Summon to their field (DEF)', () => { closeLayer(); zoneMode = { zones, name: nameOf(card), text: `Summon ${nameOf(card)} to which of their zones?`, run: key => { performDrop(across, key, play, {}, true); if (viewer) closeViewer(false); } }; redraw(true); });
      }
    }
    if (canCounter(card)) for (const play of Number(data(card, 'counters')) > 0 ? ['Add counter', 'Remove counter'] : ['Add counter']) extra(play, play, () => { closeLayer(); sendCounter(card, play); });
    // The DuelingBook look keeps DuelingBook's order (Customize → Card menu belongs to the Spellspeed look).
    const { groups, more } = arrangeMenu(rows, db ? null : readMenu(kindOf(card)));
    // DuelingBook stacks its card menu upwards from the card: its first entry is the one next to the card.
    if (db) for (const group of groups) group.rows.reverse();
    for (const group of groups) {
      const section = el('div', 'od-group play');
      if (group.title) { const t = el('div', 'od-gt', group.title); t.dataset.title = ''; section.append(t); }
      for (const row of group.rows) section.append(row.make());
      box.append(section);
    }
    // Hidden plays are never out of reach: More ▸ opens them in place, and the menu stays on the screen as it grows.
    if (more.length) {
      const section = el('div', 'od-group play od-more'), list = el('div', 'od-group play od-more-list'), head = btn('More ▸', () => {
        const open = list.hidden; list.hidden = !open; head.textContent = open ? 'More ▾' : 'More ▸'; head.setAttribute('aria-expanded', String(open));
        const menu = section.closest('.od-menu'), r = menu?.getBoundingClientRect(), over = r ? r.bottom - (innerHeight - 8) : 0;
        if (over > 0) menu.style.top = `${Math.round(Math.max(8, r.top - over))}px`;
        if (open) list.lastElementChild?.scrollIntoView?.({ block: 'nearest' });
      });
      head.dataset.act = 'menu-more'; head.setAttribute('aria-expanded', 'false'); list.hidden = true;
      for (const row of more) list.append(row.make());
      section.append(head, list); box.append(section);
    }
    if (phone) box.append(btn('Close', closeLayer));
    // od-list: a list of plays, drawn as DuelingBook's own card menu in its layout (db-layout.js menus()).
    const shown = showLayer(box, anchor, phone, db ? 'od-list od-dbmenu' : 'od-list', db ? 'db' : 'side');
    if (db) dbMenu(shown, anchor);
    // The second click of a double click that lands on this menu just opened presses nothing in it (the double click Declares).
    const opened = Date.now();
    box.addEventListener('click', event => { if (event.detail > 1 && Date.now() - opened < 600) { event.stopPropagation(); event.preventDefault(); } }, true);
    box.addEventListener('dblclick', event => { if (Date.now() - opened < 600) onDoubleClick(event); });
  }
  // Attack, Overlay, Attach, Xyz Summon onto a monster, Move and Activate (Pendulum) ask where: on our board, with the same
  // checks and DuelingBook functions as a drop. False: nothing to choose, DuelingBook's own menu play runs.
  function chooseTarget(card, play) {
    if (phoneMode()) return false;
    const source = sourceFrom(card), name = nameOf(card) || 'this card';
    if (play === 'Activate Pendulum') {
      const zones = ['s1', 's5'].filter(zone => !G.player1?.[zone]).map(zone => `me-${zone}`);
      if (!zones.length || !doc.getElementById('s1_select')) return false;
      zoneMode = { zones, name, run: key => placeIn(card, 'Activate ST', key.slice(3), true) };
    } else if (['Attack', 'Overlay', 'Attach', 'OL ATK', 'OL DEF', 'Move'].includes(play) && source) {
      source.targets = dropTargets(source);
      const actions = actionsFor(source);
      const fits = t => play === 'Move' ? t.zone && !t.occupied && targetAction(source, t, {}, actions) === 'Move' :
        play === 'Attack' ? t.kind === 'opponentMonster' : t.overlayEligible && (play !== 'Attach' || t.xyz || targetAction(source, t, {}, actions) === 'Attach');
      const zones = source.targets.filter(fits).map(t => t.key), o = G.player2;
      if (play === 'Move' && o && cardInfo(card).inMonsterZone) for (let i = 1; i <= (window.duel_links || window.speed || window.rush ? 3 : 5); i++) if (!o[`m${i}`] && doc.getElementById(`m${i}_select2`)) zones.push(`opp-m${i}`);
      if (!zones.length) return false;
      const text = { Attack: `Attack which monster with ${name}?`, Attach: `Attach ${name} to which monster?`, Overlay: `Overlay ${name} on which monster?`, 'OL ATK': `Summon ${name} on which monster?`, 'OL DEF': `Summon ${name} on which monster?` }[play];
      const run = key => {
        if (play !== 'Move' || !key.startsWith('opp-')) { performDrop(source, key, play, {}, true); return; }
        queuePlay({ label: playName('Move', card), card, twin: `Move>${key}`, send: () => {
          const zone = key.slice(4), node = doc.getElementById(`${zone}_select2`);
          if (!node || G.player2?.[zone] || !cardInfo(card).inMonsterZone || !actionsFor(sourceFrom(card) || source).includes('Move')) { toast('That zone is no longer free.'); return false; }
          try { G.player1.temp_arr = []; window.summoning_card = card; window.summoning_play = 'Move'; window.chooseZone.call(node); } catch (error) { warn(error); }
          return true;
        } });
      };
      if (play === 'Attack' && zones.length === 1) { run(zones[0]); return true; }
      zoneMode = { zones, name, text, run: key => { run(key); if (viewer) closeViewer(false); } };
    } else return false;
    redraw(true);
    return true;
  }
  function act(card, play, label) {
    // A card already on the field is activated where it is: no zone to choose.
    if ((MONSTER_PLAYS.includes(play) || SPELL_PLAYS.includes(play)) && !cardInfo(card).onField) {
      const zones = freeZones(play, card);
      if (!zones.length) { toast('No free zone for that.'); return; }
      const from = JSON.stringify(locate(card));
      // Chosen later, and checked again if the play waits its turn: the card must still be where it was, with that play.
      const moved = () => JSON.stringify(locate(card)) !== from || !menuEntries(card).some(entry => entry.data === play) ? 'That card moved, or the play is no longer offered.' : '';
      zoneMode = { zones: zones.map(zone => `me-${zone}`), name: nameOf(card) || label, run: key => {
        const why = moved();
        if (why) { toast(why); return; }
        placeIn(card, play, key.slice(3), false, moved);
      } };
      redraw(true);
      return;
    }
    if (chooseTarget(card, play)) return;
    if (typeof window.cardMenuClicked !== 'function') return;
    const goes = { 'To GY': 'me-grave', Banish: 'me-banished', 'Banish FD': 'me-banished', 'To hand': 'me-hand', 'To T Deck': 'me-deck', 'To B Deck': 'me-deck', 'To ED': 'me-extra', 'To ED FU': 'me-extra' }[play];
    const flies = goes && data(card, 'owner') === G.player1 && fdata(card, 'monster_color') !== 'Token', from = placeOf(card);
    queuePlay({ label: playName(label || play, card), card, twin: goes ? play : '', show: () => { if (flies) carryAhead(card, goes, play); }, back: () => { carryBack(card); forgetEarly(card, play); }, send: queued => {
      if (queued && (placeOf(card) !== from || !menuEntries(card).some(entry => entry.data === play))) { toast('That card moved, or the play is no longer offered.'); return false; }
      // Sent first, then set flying (measuring the flight forced a page layout before the play left, as for drops).
      const sent = playQ.sent;
      try { window.cardMenuClicked(card, play); } catch (error) { warn(error); }
      if (ATTACKS.has(play) && playQ.sent > sent) strikeAhead(card, play);
      if (flies) carryNow(card, goes, play);
      ackCard(card); schedule();
      return true;
    } });
  }
  // DuelingBook's own zone handler, as its zone choice and Spellspeed's drag call it; the zone is checked again first (and again
  // when the play waited its turn, with `recheck`).
  function placeIn(card, play, zone, known = false, recheck = null) {
    return queuePlay({ label: playName(play, card), card, twin: `${play}>me-${zone}`, show: () => carryAhead(card, `me-${zone}`, play), back: () => { carryBack(card); redraw(true); }, send: queued => {
      const why = queued && recheck ? recheck() : '', node = doc.getElementById(selectId(zone));
      if (why || !node || typeof window.chooseZone !== 'function' || (known ? G.player1?.[zone] : !freeZones(play, card).includes(zone))) {
        toast(why || 'That zone is no longer free.'); redraw(true); return false;
      }
      try {
        G.player1.temp_arr = [];
        window.summoning_card = card; window.summoning_play = play;
        window.chooseZone.call(node);
      } catch (error) { warn(error); }
      carryNow(card, `me-${zone}`, play); ackCard(card); redraw(true);
      return true;
    } });
  }
  // DuelingBook's server drops a second draw that follows the first within about half a second (seen live: 4 draws 0.35, 0.43 or
  // 0.48 s apart: 2 kept; 0.52 s: 3 or 4; 0.65 s: 4): quick clicks wait their turn instead of being lost. Each shows its card at once.
  // Measured again 2026-11-27 (Solo, SpellSpeed): the server answers a draw in 0.1-0.2 s, but a draw sent 0.46 s after the last kept
  // one is lost, also when the answer is already in; 0.51 s and up kept, 0.54-0.56 s: 52 in a row kept. So the next draw goes once
  // DRAW_GAP has passed since the last one sent and that one has landed (Deck shorter, DuelingBook idle), not after a fixed 0.6 s + idle.
  const DRAW_GAP = 550;

  // ---------- One play at a time ----------
  // Player report (2026-11-27, via the user): "if you do several actions too fast, keep them in memory until DuelingBook has handled
  // them": a card placed quickly was sometimes not placed. Every play this view sends goes through queuePlay. Alone (nothing waiting,
  // the last play landed, DuelingBook idle), it goes out at once, in the same call: the queue adds nothing to a single play. Otherwise
  // it waits in order, its card already on its way, and goes out once the play before has landed: answered (this player's echo from
  // the server; for a draw, the Deck one card shorter) and DuelingBook idle. Right before it goes, the play's own checks run again
  // (`send(true)`); one that fails is dropped with its own toast and its card comes back. A play sent and not answered within
  // PLAY_WAIT: its card comes back, a toast names it, and the plays after it are dropped (they may depend on it).
  // A play counts as sent when DuelingBook's Send ran during it (a play that only opens one of DuelingBook's own boxes waits for
  // nothing); `answered` items (draws) always wait. `track: false`: plays whose server echo has not been seen (Edit stats, most
  // Deck menu plays) are sent in turn but nothing waits for their answer. The plays content.js's lag notice confirms by their echo
  // (its `plays` set, content.js ~4543) and the plays the own log reads back (SKIP) are the ones known to be answered.
  const PLAY_WAIT = 4000, BUSY_WAIT = 10000, PLAY_MAX = 12, FROZEN_MAX = 20000;
  // Least time between two plays of a kind, from the last one sent: draws DRAW_GAP (above); other plays PLAY_GAP.play.
  const PLAY_GAP = { draw: DRAW_GAP, play: 0 };
  // Echoes that answer no play of ours.
  const NOT_ANSWERS = /^(?:Typing|Stop typing|Good|Stop good|Thinking|Duel message|Ping|Pong|View |Stop viewing)/;
  const playQ = { q: [], out: null, hold: 0, sent: 0, sending: null, last: {}, timer: 0, scope: null, since: 0, after: [], outside: [] };
  const playScope = () => ({ duel: G.duelId, game: liveGame, player: G.player1, socket: window.websocket });
  const samePlayScope = s => s?.duel === G.duelId && s?.game === liveGame && s?.player === G.player1 && s?.socket === window.websocket;
  const COMMAND_ALIASES = new Map(Object.entries({
    'to grave': 'to gy', 'to extra': 'to ed', 'to extra fu': 'to ed fu', 'to top of deck': 'to t deck',
    'to top of deck fu': 'to t deck fu', 'to bottom of deck': 'to b deck', "to top of opponent's deck": 'to t deck 2',
    'to deck 2 fu': 'to t deck 2 fu', 'activate spell': 'activate st', 'set monster to st': 'set st',
    'reveal card': 'reveal', 'target card': 'target', 'flip monster': 'flip', 'show extra deck': 'show ed',
    'turn top card of deck face-up': 'turn top card face-up',
    "set field spell from deck to opponent's field": 'set field spell 2'
  }));
  const PENDULUM_ZONES = new Map([['activate pendulum left', 'S-1'], ['activate pendulum right', 'S-5']]);
  const PERMISSION_CALLBACKS = new Map([
    ['theorealize event', 'Show top 1 cards'], ['dominance event', 'Show top 5 cards'], ['redoer event', 'Attach top card from Deck 2']
  ]);
  // DuelingBook can echo a move under its source-specific name. Keep destination and face-down variants distinct.
  function commandName(play) {
    const name = play.toLowerCase();
    if (/^banish (?:from |top card of deck|xyz material)/.test(name)) return name.endsWith(' fd') ? 'banish fd' : 'banish';
    if (name === "to top of opponent's deck from field") return 'to t deck 2 fu';
    const move = name.replace(/ from (?:opponent's )?(?:hand|deck|extra|grave|banished|field)$/, '');
    return COMMAND_ALIASES.get(move) || move;
  }
  function commandOf(m) {
    if (typeof m?.play !== 'string' || NOT_ANSWERS.test(m.play)) return null;
    const play = commandName(m.play), card = m.attacking_id ?? m.attacking_card ?? m.start_id ?? m.start_card ?? m.id;
    const zone = typeof m.zone === 'string' ? m.zone.replace(/^(Left|Right) Extra Monster Zone$/, '$1 EMZ') : m.zone;
    // Mill is a Deck command: its echo assigns a new id to the milled card.
    return { play, card: play === 'mill' || play === 'summon token' ? null : refId(card ?? (typeof m.card !== 'object' ? m.card : null)),
      target: refId(m.attacked_id ?? m.attacked_card ?? m.end_id ?? m.end_card), zone, amount: m.amount, callback: m.callback };
  }
  function matchesPendulum(activation, scale) {
    const zone = PENDULUM_ZONES.get(scale.play);
    return zone != null && activation.play === 'activate st' && activation.zone === zone && fdata(findCard(activation.card), 'pendulum');
  }
  function matchesCommand(sent, reply, requireCard = false) {
    if (sent.play !== reply.play) {
      if (reply.play === 'permission event') {
        const callback = PERMISSION_CALLBACKS.get(sent.play);
        return callback != null && callback === reply.callback;
      }
      const move = (sent.play === 'move' && reply.play === 'change control') || (sent.play === 'change control' && reply.play === 'move');
      if (!move && !matchesPendulum(sent, reply) && !matchesPendulum(reply, sent)) return false;
      requireCard = true;
    }
    return (!requireCard || sent.card != null && reply.card != null) &&
      ['card', 'target', 'zone', 'amount'].every(key => sent[key] == null || reply[key] == null || String(sent[key]) === String(reply[key]));
  }
  function batchReply(play) {
    if (play === 'mill difference') return 'mill';
    if (/^banish (?:top \d+ cards(?: fd)?|random ed card|\d+ random ed cards fd|random fd ed card|random fusion card)$/.test(play)) {
      return play.includes(' fd') ? 'banish fd' : 'banish';
    }
  }
  function acknowledgePlay(message) {
    const reply = commandOf(message);
    if (!reply || whoOf(message.username) !== 'me') return;
    const now = Date.now();
    playQ.outside = playQ.outside.filter(e => now - e.at < PLAY_WAIT && samePlayScope(e.scope));
    const out = playQ.sending || playQ.out;
    const request = out?.request;
    // A batch echo identifies a removed card. A reply that identifies a separate single-card play belongs to that play.
    const batch = request && batchReply(request.play) === reply.play;
    const matched = request && !out.echo && samePlayScope(out.scope) &&
      matchesCommand(batch ? { ...request, play: reply.play, card: null } : request, reply, out.requireCard);
    const i = playQ.outside.findIndex(e => matchesCommand(e, reply));
    const outside = playQ.outside[i];
    if (outside && (!matched || outside.order < request.order || (batch && outside.card != null && reply.card != null))) playQ.outside.splice(i, 1);
    else if (matched) out.echo = reply;
  }
  const playAnswered = o => (!o.request || !!o.echo) && (!o.item.answered || o.item.answered(o));
  const playName = (play, card) => { const name = card && canSee(card) ? nameOf(card) : ''; return name ? `${play} (${name})` : play; };
  const gapLeft = kind => (playQ.last[kind] || 0) + (PLAY_GAP[kind] || 0) - Date.now();
  // A waiting play's card sets out at once and stays on its way while it waits (settleCarried leaves it).
  function carryAhead(card, key, play) {
    try { carry(card, key, play); } catch (error) { warn(error); }
    const c = carried.get(card?.[0]); if (c) { c.ahead = true; c.until = Infinity; }
  }
  // The play goes: a card already on its way keeps going (no second flight); otherwise it sets out now.
  function carryNow(card, key, play) {
    const c = carried.get(card?.[0]);
    if (c?.ahead) { c.ahead = false; c.until = Date.now() + 4000; return; }
    try { carry(card, key, play); } catch (error) { warn(error); }
  }
  // Back where DuelingBook has the card.
  function carryBack(card) {
    const c = carried.get(card?.[0]);
    if (c) { dropCarry(card[0], placeOf(c.card) === c.from); markSent(); lastSig = ''; }
    schedule();
  }
  // The play in flight: answered, then landed once DuelingBook is idle. True when nothing is in flight any more.
  function outLanded() {
    const o = playQ.out;
    if (!o) return true;
    if (!o.answered && playAnswered(o)) { o.answered = true; o.answeredAt = Date.now(); }
    if (!o.answered || busy(G)) return false;
    playQ.out = null; playQ.since = Date.now();
    return true;
  }
  function playsFresh() {
    if (samePlayScope(playQ.scope)) return;
    dropPlays(false); playQ.out = null; playQ.hold = 0; playQ.after = []; playQ.scope = playScope(); early.length = 0;
  }
  // ---------- An attack of ours strikes at once ----------
  // Player report (2026-11-28): "I declare a direct attack and it takes a lot of time before it happens". Measured live in Solo: the
  // play left 1-6 ms after the click and the server answered in ~80 ms, but the strike began only once DuelingBook's own attack (its
  // sword and stream, ~950 ms, hidden under this view) was over, 1.03-1.06 s after the click. Now an attack of ours strikes as soon
  // as DuelingBook has sent it (its Send ran), like a card flies at once on other plays; its echo strikes nothing again (`early`, by
  // card and play, kept 8 s). A refused attack has struck once and is home again by itself (540 ms); its entry goes with it.
  const ATTACKS = new Set(['Attack', 'Attack directly']);
  const early = [];
  function strikeAhead(card, play, target = null) {
    const id = data(card, 'id');
    if (id == null || !ATTACKS.has(play)) return false;
    const note = noteBefore({ play, username: G.player1?.username, attacking_id: id, ...(target ? { attacked_id: data(target, 'id') } : {}) });
    if (!note) return false;
    const entry = { id: String(id), play, at: Date.now(), began: -1, stamp: 0 };
    early.push(entry); if (early.length > 4) early.shift();
    try { attackTrail(note); entry.began = attacks.began; if (attacks.at >= entry.at) entry.stamp = attacks.at; } catch (error) { warn(error); }
    return true;
  }
  // The echo of an attack that struck ahead: its entry, once, for the oldest one of that card and play (null: none).
  function tookEarly(note) {
    const now = Date.now(), i = early.findIndex(e => now - e.at < 8000 && e.play === note.play && (note.id == null || e.id === String(note.id)));
    if (i < 0) return null;
    return early.splice(i, 1)[0];
  }
  // A refused or dropped attack: its strike stops if it still runs (and is the last one), and no echo is waited for.
  function forgetEarly(card, play) {
    const id = String(data(card, 'id')), i = early.findIndex(e => e.id === id && e.play === play);
    if (i < 0) return;
    const [entry] = early.splice(i, 1);
    if (entry.began === attacks.began) stopAttack();
  }
  function playNow(item) {
    const flight = { item, scope: playQ.scope }, before = playQ.sending;
    let ok;
    playQ.sending = flight;
    try { ok = item.send(!!item.queued); } catch (error) { warn(error); ok = false; } finally { playQ.sending = before; }
    if (ok === false) { if (item.queued) try { item.back?.(); } catch (error) { warn(error); } return false; }
    playQ.last[item.kind] = Date.now();
    if (item.answered || flight.request) { flight.at = Date.now(); playQ.out = flight; pumpSoon(25); }
    return true;
  }
  function queuePlay(item) {
    item.kind = item.kind || 'play'; item.made = item.made || Date.now();
    playsFresh();
    const twin = twinOf(item);
    if (twin) { pendAgain(twin); return true; }
    if ((item.first || !playQ.q.length) && !playQ.hold && outLanded() && !busy(G, item.card) && gapLeft(item.kind) <= 0 && item.ready?.() !== false) { const ok = playNow(item); pendTick(); return ok; }
    // Draws waiting do not fill it (the Deck bounds them: draw()); other plays, PLAY_MAX of them, do, also for a draw.
    if (playQ.q.filter(other => other.kind !== 'draw').length >= PLAY_MAX) { toast('Wait a moment: your last plays are still on their way.'); return false; }
    item.queued = true; item.at = Date.now();
    try { item.show?.(); } catch (error) { warn(error); }
    if (item.first) playQ.q.unshift(item); else playQ.q.push(item);
    pumpSoon(0); pendTick();
    return true;
  }
  function pumpSoon(ms) { clearTimeout(playQ.timer); playQ.timer = setTimeout(() => { try { pumpPlays(); } finally { pendTick(); } }, Math.max(0, ms)); }
  // Holds the queue while a play of several steps (Summon then Move, Banish then Attach, Draw X) runs; `release` once it is over.
  // Each such play ends within its own time limit; HOLD_MAX is a last guard so the queue never stays held.
  const HOLD_MAX = 12000;
  function holdPlays() {
    playsFresh();
    const scope = playQ.scope; let held = true; playQ.hold++;
    const release = () => { if (!held) return; held = false; clearTimeout(guard); if (playQ.scope === scope && playQ.hold > 0) playQ.hold--; pumpSoon(0); };
    const guard = setTimeout(release, HOLD_MAX);
    return release;
  }
  function dropPlays(loud) {
    const rest = playQ.q.splice(0);
    for (const item of rest) try { item.back?.(); } catch (error) { warn(error); }
    if (loud && rest.length) toast(rest.every(item => item.kind === 'draw') ? 'The other draws were dropped: DuelingBook is busy or a list is open.' : 'The other plays were dropped: DuelingBook is busy or a list is open.');
    if (playQ.after.length) pumpSoon(0);
  }
  function pumpPlays() {
    clearTimeout(playQ.timer); playQ.timer = 0;
    playsFresh();
    if (!shownView) { if (playQ.q.length) dropPlays(false); playQ.out = null; return; }
    const o = playQ.out, now = Date.now();
    if (o && !outLanded()) {
      // PLAY_WAIT counts the time the page could have handled the answer. A frozen page (a long task: a show level switched, a
      // 3 fps Full show) runs this timer before the server's answer that arrived meanwhile, so the time this tick came late (past
      // 100 ms; it is due every 25 ms) is added to the wait (at most FROZEN_MAX in all), and the answer gets its turn first (live QA
      // 2026-11-28: a 4.5 s freeze right after a play showed "did not take that play" though the card had landed). On a page that
      // draws 3 frames a second, a play never answered is named after about 13 s instead of 4.
      const late = now - (o.tick || o.at) - 100;
      if (late > 0 && !o.answered && (o.frozen || 0) < FROZEN_MAX) { const add = Math.min(late, FROZEN_MAX - (o.frozen || 0)); o.at += add; o.frozen = (o.frozen || 0) + add; }
      o.tick = now;
      // DuelingBook still working through its own queue: the answer may be in it.
      if (!o.answered && now - o.at >= PLAY_WAIT && !(busy(G) && now - o.at < BUSY_WAIT)) {
        playQ.out = null; playQ.since = now;
        try { o.item.back?.(true); } catch (error) { warn(error); }
        toast(`DuelingBook did not take that play: ${o.item.label}.`);
        dropPlays(true); return;
      }
      if (o.answered && now - o.answeredAt >= BUSY_WAIT) { playQ.out = null; playQ.since = now; dropPlays(true); return; }
      pumpSoon(25); return;
    }
    while (playQ.q.length) {
      const next = playQ.q[0];
      if (playQ.hold || busy(G, next.card) || next.ready?.() === false) {
        if (now - Math.max(next.at, playQ.since) >= BUSY_WAIT) { dropPlays(true); return; }
        pumpSoon(25); return;
      }
      const gap = gapLeft(next.kind);
      if (gap > 0) { pumpSoon(gap); return; }
      playQ.q.shift();
      playNow(next);
      if (playQ.out) return;
    }
    // What waited for the plays (the list a draw closed) once they are over and DuelingBook is idle (2 s at most).
    if (playQ.after.length && !playQ.out && !playQ.hold) {
      if (busy(G) && now - playQ.since < 2000) { pumpSoon(60); return; }
      for (const run of playQ.after.splice(0)) try { run(); } catch (error) { warn(error); }
    }
  }
  // ---------- Already sent (user, 2026-11-28: when a play does not seem to work, players make it again) ----------
  // Pending = the plays waiting in the queue + the one sent and not answered yet; nothing else is kept, so the answer, the
  // PLAY_WAIT time-out, dropped plays and a new game or duel clear it by themselves. A card with a play pending for PEND_MARK wears
  // a sending mark (a slowly pulsing ring, three dots in a corner chip, in the look's accent) where it flew to (its ghost) or where
  // it is; it goes the moment the answer lands (the duelResponse hook). The play sent and unanswered for PEND_PILL: a pill by the
  // phase circle (DuelingBook look: by its phase buttons) says it is on its way, with the count when more wait; past PEND_SLOW,
  // that DuelingBook is slow. The pill is timed from the play sent, not from the plays queued behind it (draws wait DRAW_GAP
  // each without any lag). A play made again while the same one is pending (same card, same `twin`: action and zone, given by
  // the plays that move a card; not a drag from the Deck, whose top card is the same until the answer) is not queued again: its mark pulses once and a toast says so. Counters, draws, Life Points and
  // tokens give no `twin`: made again, they are new plays. Mark and pill are overlays: one timer to the next deadline (none when
  // nothing is pending), no redraw; a redraw only puts back a mark on a card node it rebuilt.
  // User, 2026-11-28: shown too readily, they made players think something was wrong; raised from 300 / 600 / 2000.
  const PEND_MARK = 400, PEND_PILL = 1500, PEND_SLOW = 3000;
  const pend = { timer: 0, pill: null, place: '', marks: new Map(), told: 0 }; // marks: card id -> mark node
  const cardIdOf = card => { const id = card ? data(card, 'id') : null; return id == null ? '' : String(id); };
  const pendOut = () => { const o = playQ.out; return o && !(o.answered || playAnswered(o)) ? o : null; };
  const pendingPlays = () => { const o = pendOut(); return o ? [o.item, ...playQ.q] : playQ.q.slice(); };
  function twinOf(item) {
    // The same card by its node (`same`), not its id: tokens may share one.
    return item.twin && !item.first && item.card ? pendingPlays().find(p => p.twin === item.twin && same(p.card, item.card)) || null : null;
  }
  const pendColour = () => (dbLook() ? '#6fe39a' : '#ffbe3d'); // the DuelingBook look's lit-zone green; Spellspeed's gold
  function pendHome(item, id) {
    const ghost = carried.get(item.card?.[0])?.ghost;
    if (ghost?.isConnected) return ghost;
    return root ? [...root.querySelectorAll(`.od-card[data-card-id="${id.replace(/["\\]/g, '')}"]`)].at(-1) || null : null;
  }
  function pendMark() {
    const node = el('div', 'od-pend'), chip = el('b');
    for (let i = 0; i < 3; i++) chip.append(el('i'));
    node.append(chip); node.setAttribute('aria-hidden', 'true');
    return node;
  }
  function pendPaint(now) {
    const want = new Map();
    if (shownView) for (const item of pendingPlays()) { const id = cardIdOf(item.card); if (id && !want.has(id) && now - item.made >= PEND_MARK) want.set(id, item); }
    for (const [id, node] of pend.marks) if (!want.has(id)) { node.remove(); pend.marks.delete(id); }
    for (const [id, item] of want) {
      let node = pend.marks.get(id);
      if (!node) { node = pendMark(); pend.marks.set(id, node); }
      const ghost = carried.get(item.card[0])?.ghost;
      // Already where it belongs: nothing to look up (this runs every 25 ms while a play is on its way).
      if (node.isConnected && (node.parentElement === ghost || !ghost?.isConnected && node.parentElement?.dataset?.cardId === id)) continue;
      const home = pendHome(item, id);
      if (!home) { node.remove(); continue; }
      node.style.setProperty('--pend', pendColour()); home.append(node);
    }
  }
  // Next to the phase circle, or in the DuelingBook look next to its row of phase buttons: on their left, centred on them (the
  // circle's right holds the Life Points, the buttons' right DuelingBook's own column; seen live), on their right when the left
  // has no room. Neither found: top centre.
  function pendAnchor() {
    const rects = dbLook() ? ['dp', 'sp', 'm1', 'bp', 'm2', 'ep'].map(id => root?.querySelector(`[data-db-id="${id}"]`)?.getBoundingClientRect()).filter(r => r?.width)
      : [shell?.stage?.querySelector('.od-medal')?.getBoundingClientRect()].filter(r => r?.width);
    if (!rects.length) return null;
    return { l: Math.min(...rects.map(r => r.left)), r: Math.max(...rects.map(r => r.right)), y: (Math.min(...rects.map(r => r.top)) + Math.max(...rects.map(r => r.bottom))) / 2 };
  }
  function pendPill(now, place) {
    const o = shownView ? pendOut() : null, waited = o ? now - o.at : 0;
    if (!o || waited < PEND_PILL) { if (pend.pill && !pend.pill.hidden) pend.pill.hidden = true; return; }
    const count = pendingPlays().length;
    const text = waited >= PEND_SLOW ? 'DuelingBook is slow, your play is on its way' : count > 1 ? `Sending ${count} plays…` : 'Sending to DuelingBook…';
    if (!pend.pill) { pend.pill = el('div', 'od-pendpill'); pend.pill.setAttribute('role', 'status'); pend.pill.hidden = true; doc.body.append(pend.pill); }
    const pill = pend.pill;
    if (pill.textContent !== text) { pill.textContent = text; place = true; }
    if (!pill.hidden && !place && pill.isConnected) return;
    if (!pill.isConnected) doc.body.append(pill);
    pill.style.setProperty('--pend', pendColour());
    pill.hidden = false;
    const at = pendAnchor(), w = at ? pill.offsetWidth : 0, left = at && at.l - 8 - w >= 8;
    const spot = at ? { left: `${Math.round(left ? at.l - 8 - w : at.r + 8)}px`, top: `${Math.round(at.y)}px`, translate: '0 -50%' } : { left: '50%', top: '34px', translate: '-50% 0' };
    const key = JSON.stringify(spot);
    if (key !== pend.place) { pend.place = key; Object.assign(pill.style, spot); }
  }
  // `place`: the layout may have moved (a redraw), so the pill finds its anchor again.
  function pendTick(place = false) {
    clearTimeout(pend.timer); pend.timer = 0;
    const now = Date.now();
    try { pendPaint(now); pendPill(now, place); } catch (error) { warn(error); }
    let next = Infinity;
    if (shownView) {
      for (const item of pendingPlays()) if (cardIdOf(item.card) && item.made + PEND_MARK > now) next = Math.min(next, item.made + PEND_MARK);
      const o = pendOut();
      if (o) for (const t of [o.at + PEND_PILL, o.at + PEND_SLOW]) if (t > now) next = Math.min(next, t);
    }
    if (next < Infinity) pend.timer = setTimeout(pendTick, next - now + 1);
  }
  // The same play again: its mark shows now (also under PEND_MARK), pulses once brighter, and one toast says so.
  function pendAgain(item) {
    const now = Date.now();
    item.made = Math.min(item.made, now - PEND_MARK);
    pendTick();
    const node = pend.marks.get(cardIdOf(item.card));
    try { node?.animate?.([{ filter: 'brightness(1.9)', scale: '1.06', opacity: 1 }, { filter: 'none', scale: '1' }], { duration: 320, easing: M.out }); } catch {}
    if (now - pend.told > 1200) { pend.told = now; toast('Already sent, waiting for DuelingBook'); }
  }
  // Draws go through the same queue, each with its card shown at once in its slot (`expectDraw`), as many as the Deck holds (user,
  // 2026-11-29: quick draws past the tenth waiting were dropped without a word; 20 clicks drew 14).
  function draw() {
    if (!list(G.player1?.main_arr).length || typeof window.drawCardE !== 'function') { toast('Nothing to draw.'); return; }
    playsFresh();
    const waiting = playQ.q.filter(item => item.kind === 'draw').length;
    if (waiting >= list(G.player1?.main_arr).length) { toast('Every card of your Deck is already being drawn.'); return; }
    // DuelingBook draws nothing while a list is open: ours is closed for it, and opened again after the draws (not the Deck's).
    // A list of DuelingBook's own (not ours, not one a draw just closed) stays: the draw is not made.
    if (G.viewing && !(viewer && G.viewing === viewer.title) && !ourListClosing() && !waiting && playQ.out?.item.kind !== 'draw') { toast('Close the open list first.'); return; }
    if (viewer && G.viewing === viewer.title) {
      const again = viewer.key === 'me-deck' || viewer.key === 'materials' ? '' : viewer.key, duel = G.duelId, game = liveGame;
      closeViewer(false);
      if (again) playQ.after.push(() => { if (!viewer && !G.viewing && G.duelId === duel && liveGame === game && shownView) openViewer(again); });
    } else if (viewer && !G.viewing && !viewer.seen) { listAsked = { title: viewer.title, at: Date.now() }; closeViewer(false); }
    const had = drawsAt.length;
    if (drawsAt.filter(d => !d.sent).length < waiting + 1 && drawsAt.length < list(G.player1?.main_arr).length) expectDraw(null, null);
    const coming = drawsAt.length > had ? drawsAt.at(-1) : null;
    let deck = 0;
    // A draw the queue refuses (full) takes its sleeve away with it (audit A #7: it stayed in the hand for good).
    if (!queuePlay({ kind: 'draw', label: 'Draw', ready: () => !G.viewing && !listAnswerDue(),
      answered: () => list(G.player1?.main_arr).length < deck,
      back: () => { if (deck) return; const d = drawsAt.find(x => !x.sent); if (d) dropDraw(d); },
      send: () => {
        if (!list(G.player1?.main_arr).length) return false;
        const mine = drawsAt.find(d => !d.sent); if (mine) sentDraw(mine);
        deck = list(G.player1?.main_arr).length;
        try { window.drawCardE(); } catch (error) { warn(error); }
        schedule();
        return true;
      } }) && coming && !coming.sent) dropDraw(coming);
  }
  // DuelingBook's short names on a small card's menu (its showMenu, 2026-11-24 client).
  const DB_SHORT = { 'S. Summon ATK': 'SS ATK', 'S. Summon DEF': 'SS DEF', 'To Graveyard': 'To Grave', 'To Top of Deck': 'To T. Deck', 'To Bottom of Deck': 'To B. Deck' };
  const PILE_LABELS = { 'Draw card': 'Draw 1 card', 'Shuffle deck': 'Shuffle', Mill: 'Mill the top card', Banish: 'Banish the top card',
    'Banish FD': 'Banish the top card face-down', 'Show deck': 'Show your Deck', 'Show ED': 'Show your Extra Deck', 'View deck': 'View your Deck',
    'View ED': 'View your Extra Deck', 'Banish B': 'Banish the bottom card', 'Flip deck': 'Flip your Deck', 'Turn top card face-up': 'Turn the top card face-up',
    'Banish random ED card': 'Banish a random card', 'Banish random FD ED card': 'Banish a random card face-down' };
  function pileMenu(zone, anchor, mode = '') {
    const entries = pileEntries(zone), db = mode === 'db' && !phoneMode();
    if (!entries.length) { toast(`No ${zone} actions now.`); return; }
    const box = el('div', 'od-group other'); if (!db) box.append(el('div', 'od-gt', zone));
    // The DuelingBook look names them as DuelingBook does.
    for (const entry of db ? [...entries].reverse() : entries) { const b = btn(db ? entry.label : PILE_LABELS[entry.data] || entry.label, () => { closeLayer(); runPile(zone, entry); }); b.dataset.play = entry.data; box.append(b); }
    if (phoneMode()) box.append(btn('Close', closeLayer));
    const shown = showLayer(box, anchor, phoneMode(), db ? 'od-list od-dbmenu' : 'od-list', db ? 'db' : 'side');
    if (db) dbMenu(shown, anchor);
  }
  // DuelingBook's pile actions for the open Deck or Extra Deck (Show it to your opponent, Banish a random card…) under Actions in the
  // list's header (player, 2026-11-17: they live at the top of the card viewer; the right-click menu keeps them too). View is left
  // out (the list is open) and Show leads. DuelingBook plays them on the closed pile, so the list closes first. Read at most twice
  // a second while the list is open (DuelingBook's entries follow the field: Banquet of Millions, Link Apple…).
  const VIEW_ZONES = { 'me-deck': 'Deck', 'me-extra': 'Extra Deck' };
  let pileActs = { key: '', at: 0, list: [] };
  function viewerPileActions(key = viewer?.key, fresh = false) {
    const zone = VIEW_ZONES[key];
    if (!zone || RP || watching()) return [];
    if (fresh || pileActs.key !== key || Date.now() - pileActs.at > 500) {
      const shown = entry => (/^Show /.test(entry.data) ? 0 : 1);
      pileActs = { key, at: Date.now(), list: pileEntries(zone).filter(entry => !/^View /.test(entry.data)).sort((a, b) => shown(a) - shown(b)) };
    }
    return pileActs.list;
  }
  function pileActionsButton() {
    const b = btn('Actions \u25be', (event, node) => viewerActions(node), 'od-btn od-pileacts'); b.dataset.act = 'pile-actions';
    b.title = 'Show this pile to your opponent, and DuelingBook\u2019s other actions for it'; b.setAttribute('aria-haspopup', 'menu'); b.hidden = true;
    return b;
  }
  function viewerActions(anchor) {
    const key = viewer?.key, zone = VIEW_ZONES[key], entries = viewerPileActions(key, true);
    if (!zone || !entries.length) { toast('No actions for this pile now.'); return; }
    const box = el('div', 'od-group other'); box.append(el('div', 'od-gt', zone));
    for (const entry of entries) {
      const b = btn(PILE_LABELS[entry.data] || entry.label, () => { closeLayer(); if (viewer?.key === key) closeViewer(false); runPile(zone, entry); });
      b.dataset.play = entry.data; box.append(b);
    }
    if (phoneMode()) box.append(btn('Close', closeLayer));
    showLayer(box, anchor, phoneMode(), 'od-list');
  }
  function runPile(zone, entry) {
    if (entry.data === 'View deck') { openViewer('me-deck'); return; }
    if (entry.data === 'View ED') { openViewer('me-extra'); return; }
    if (entry.data === 'Draw card') { draw(); return; }
    queuePlay({ label: PILE_LABELS[entry.data] || entry.data, track: /^(?:Mill|Banish(?: FD)?)$/.test(entry.data), send: () => {
      const pile = list(G.player1?.[zone === 'Deck' ? 'main_arr' : 'extra_arr']);
      if (!pile.length || !pileEntries(zone).some(item => item.data === entry.data) || typeof window.cardMenuClicked !== 'function') { toast('That action changed. Try again.'); return false; }
      try { window.cardMenuClicked(pile[0], entry.data); } catch (error) { warn(error); }
      schedule();
      return true;
    } });
  }

  // ---------- Drops ----------
  let attachRun = 0;
  // The plays made meanwhile wait until the Attach has gone (or this stopped).
  async function banishThenAttach(source, host) {
    const release = holdPlays();
    try { await attachAfterBanish(source, host); } finally { release(); }
  }
  async function attachAfterBanish(source, host) {
    const run = ++attachRun, card = source.card, w = G, duel = w.duelId, p = w.player1, hostId = data(host, 'id'), until = Date.now() + 8000;
    if (typeof w.cardMenuClicked !== 'function') return;
    toast('Banishing, then attaching… Escape stops it.');
    try { w.cardMenuClicked(card, 'Banish'); } catch (error) { warn(error); return; }
    while (Date.now() < until) {
      await new Promise(done => setTimeout(done, 60));
      if (run !== attachRun || w.duelId !== duel || w.player1 !== p || !shownView) { toast('Attach stopped; the card may stay banished.'); return; }
      if (!includes(p.banished_arr, card) || busy(w, card)) continue;
      const at = locate(host);
      if (data(host, 'id') !== hostId || at?.who !== 'me' || !/^(?:M\d|EMZ)$/.test(at.zone) || data(host, 'controller') !== p || data(host, 'face_down') === true || data(card, 'face_down') === true || !menuEntries(card).some(entry => entry.data === 'Attach')) { toast('That monster changed; the card stays banished.'); return; }
      overlayOnto(card, host, 'Attach'); schedule();
      return;
    }
    toast('DuelingBook did not answer; nothing was attached.');
  }
  function overlayOnto(card, host, action) {
    const previousCard = G.overlaying_card, previousPlay = window.olPlay;
    G.player1.temp_arr = [];
    G.overlaying_card = card; window.olPlay = action;
    // DuelingBook's menu would ask for a target. The drop already selected one.
    try { window.overlayCard(host); } finally { G.overlaying_card = previousCard; window.olPlay = previousPlay; }
  }
  function actionsFor(source) {
    if (!source) return [];
    if (source.kind === 'deck') return list(G.player1?.main_arr).length ? ['Draw card'] : [];
    return menuEntries(source.card).map(entry => entry.data);
  }
  // The drop itself, with the card, the target and the play checked again right before anything is sent.
  // Through the play queue: while the last play is on its way the card already flies to its target, and the drop's checks
  // run again right before it is sent (a draw queues itself).
  function performDrop(source, key, action, mods = {}, chosen = false) {
    const card = source.card;
    if (action === 'Draw card') return dropNow(source, key, action, mods, chosen);
    const t = (source.targets || []).find(x => x.key === key);
    const ahead = source.kind === 'card' && !!t && t.kind !== 'opponentMonster' && t.kind !== 'opponentHand' && !(action === 'Attach' && needsBanish(source.from));
    return queuePlay({ label: playName(action, card), card, twin: source.kind === 'card' ? `${action}>${key}` : '', show: () => { if (ahead) carryAhead(card, key, action); }, back: () => { carryBack(card); forgetEarly(card, action); }, send: () => dropNow(source, key, action, mods, chosen) });
  }
  function dropNow(source, key, action, mods = {}, chosen = false) {
    const w = G, card = source.card;
    if (source.kind === 'card' && sourceFrom(card, w)?.from !== source.from) { toast('That card moved. Drag it again.'); return false; }
    const fresh = dropTargets(source, w).find(t => t.key === key), old = source.targets?.find(t => t.key === key);
    if (!fresh) { toast('That destination is no longer available.'); return false; }
    if (old && (old.occupied !== fresh.occupied || (old.occupant && !same(old.occupant, fresh.occupant)))) { toast('That destination changed. Drag the card again.'); return false; }
    const actions = actionsFor(source);
    const stacks = fresh.occupied && fresh.overlayEligible && ['Attach', 'Overlay', 'OL ATK', 'OL DEF'].includes(action) && (actions.includes(action) || (action === 'Attach' && viaBanish(source, fresh, actions)));
    if (!(chosen && (stacks || (action === 'Attack' && fresh.kind === 'opponentMonster' && actions.includes('Attack')))) && !(stacks && hostPlays(source, fresh, actions).includes(action)) &&
      targetAction(source, fresh, mods, actions) !== action && !(action === 'To B Deck' && fresh.kind === 'deck' && targetAction(source, fresh, { ...mods, shift: true }, actions) === action) && !chipChoices(source, fresh, actions).includes(action) && !wheelChoices(source, fresh, actions).includes(action)) { toast('That play is no longer available.'); return false; }
    // The play is sent first, then the card set flying: measuring where it flies from forced a layout of the whole page (~20 ms,
    // profiled live) before DuelingBook's message left. Nothing of the card has moved yet when the play is sent.
    const carries = source.kind === 'card' && fresh.kind !== 'opponentMonster' && fresh.kind !== 'opponentHand' && !(action === 'Attach' && needsBanish(source.from));
    const sent = playQ.sent;
    try {
      if (action === 'Draw card') {
        // Dropped at a place in the hand: the card that comes takes it.
        if (dropAt != null && lastLay?.db) expectDraw(dropAt, dropRect?.r || null);
        dropAt = null; draw(); return true;
      }
      else if (fresh.kind === 'opponentMonster') {
        if (typeof w.attackCard !== 'function' || data(fresh.occupant, 'controller') !== w.player2) return false;
        const previous = w.attacking_card;
        try { w.attacking_card = card; w.attackCard(fresh.occupant); } finally { w.attacking_card = previous; }
      } else if (fresh.occupied && fresh.overlayEligible) {
        if (typeof w.overlayCard !== 'function') return false;
        if (action === 'Attach' && needsBanish(source.from)) { banishThenAttach(source, fresh.occupant); return true; }
        overlayOnto(card, fresh.occupant, action);
      } else if (fresh.kind === 'opponentZone' && /^SS /.test(action)) {
        if (!summonAcross(card, key.slice(4), action)) { dropCarry(card[0], true); return false; }
        const open = viewer, scope = playScope();
        if (open) setTimeout(() => { if (shownView && viewer === open && samePlayScope(scope)) closeViewer(); }, 250);
      } else if (fresh.zone && action !== 'Activate Field Spell' && action !== 'Set Field Spell') {
        const node = doc.getElementById(fresh.nodeId);
        if (!node || typeof w.chooseZone !== 'function') { dropCarry(card[0], true); toast('That zone is not available.'); return false; }
        w.player1.temp_arr = [];
        w.summoning_card = card; w.summoning_play = action;
        w.chooseZone.call(node);
      } else if (typeof w.cardMenuClicked === 'function') w.cardMenuClicked(card, action);
      else return false;
    } catch (error) { warn(error); dropCarry(card?.[0], true); return false; }
    // An attack strikes as soon as it went out (strikeAhead).
    if (source.kind === 'card' && playQ.sent > sent && (action === 'Attack directly' || action === 'Attack' && fresh.kind === 'opponentMonster')) strikeAhead(card, action, action === 'Attack' ? fresh.occupant : null);
    if (carries) carryNow(card, key, action);
    if (source.kind === 'card') ackCard(card);
    schedule();
    return true;
  }
  // A monster that is not on the field reaches the opponent's field as DuelingBook allows it: Special Summoned to a free zone
  // of yours, then moved after its own echo and once that instance has landed.
  let across = null;
  function stopAcross() {
    if (!across) return;
    clearTimeout(across.timer); across.release(); across = null;
  }
  function summonAcross(card, zone, play) {
    const p = G.player1, count = window.duel_links || window.speed || window.rush ? 3 : 5, flight = playQ.sending, id = data(card, 'id');
    const free = [...Array.from({ length: count }, (_, i) => [`m${i + 1}_select`, () => p[`m${i + 1}`]]), ...(emzOn() ? [['link_left_select', () => G.linkLeft], ['link_right_select', () => G.linkRight]] : [])]
      .find(([id, held]) => !held() && doc.getElementById(id));
    if (!free || typeof window.chooseZone !== 'function') { toast('No free zone of yours to summon through.'); return false; }
    if (!flight || id == null) return false;
    flight.requireCard = true;
    p.temp_arr = []; window.summoning_card = card; window.summoning_play = play;
    window.chooseZone.call(doc.getElementById(free[0]));
    if (!flight.request) return false;
    // The plays made meanwhile wait until the Move has gone (or this stopped).
    const until = Date.now() + 8000, op = across = { release: holdPlays(), timer: 0 };
    const current = () => across === op && shownView && wanted && inDuel() && G.duelist && samePlayScope(flight.scope) &&
      window.connection_success !== false && (!flight.scope.socket || flight.scope.socket.readyState === 1);
    const landed = () => same(free[1](), card) && data(card, 'id') === id && data(card, 'controller') === p;
    const go = () => {
      if (!current()) { stopAcross(); return; }
      if (Date.now() > until || !flight.echo && playQ.out !== flight) {
        stopAcross(); dropCarry(card[0], true);
        if (flight.echo) toast('It stayed on your field. Use Move to give it to your opponent.');
        return;
      }
      if (!flight.echo || String(flight.echo.card) !== String(id) || !landed() || busy(G, card)) { op.timer = setTimeout(go, 60); return; }
      op.release();
      if (!queuePlay({ label: playName('Move', card), card, first: true, back: () => { if (across === op) stopAcross(); }, send: () => {
        const valid = current(), node = doc.getElementById(`${zone}_select2`);
        if (across === op) stopAcross();
        if (!valid) return false;
        if (!landed() || !node || G.player2?.[zone] || !actionsFor(sourceFrom(card)).includes('Move')) { dropCarry(card[0], true); toast('That zone was taken. Use Move on the card.'); return false; }
        try { p.temp_arr = []; window.summoning_card = card; window.summoning_play = 'Move'; window.chooseZone.call(node); } catch (error) { warn(error); }
        schedule(); return true;
      } })) stopAcross();
    };
    op.timer = setTimeout(go, 60);
    return true;
  }
  function sourceOfId(cardId) { return cardId === 'deck' ? deckSource() : sourceFrom(findCard(cardId)); }
  // A drop by card id and spot key with the default play (the desktop drop; tests use it too). Returns the play sent.
  function dropOn(cardId, key, mods = {}) {
    const source = sourceOfId(cardId);
    if (!source) return '';
    source.targets = dropTargets(source);
    const target = source.targets.find(t => t.key === key);
    const action = targetAction(source, target, mods, actionsFor(source));
    return action && performDrop(source, key, action, mods) ? action : '';
  }
  // Spellspeed's position wheel (its setting, its order: up, right, down, left).
  // A drop on an Xyz Monster asks Attach or Overlay (Spellspeed's choice, with the wheel on or off).
  function hostPlays(source, target, actions) {
    return list(window.DBLiteRules?.hostChoices?.(cardInfo(source.card), target, actions, true)).map(([play]) => play).filter(play => play !== 'Attach' || !needsBanish(source.from) || viaBanish(source, target, actions));
  }
  const WHEEL = { 'To T Deck': 'Top', 'To B Deck': 'Bottom', Attach: 'Attach', Overlay: 'Overlay', 'OL ATK': 'Overlay', 'OL DEF': 'Overlay DEF', 'SS ATK': 'SS Attack', 'Normal Summon': 'Normal', 'SS DEF': 'SS Defense', 'Set monster': 'Set', 'Activate ST': 'Activate', 'Set ST': 'Set', 'To ST': 'Face-up',
    'Activate Field Spell': 'Activate', 'Set Field Spell': 'Set' };
  function wheelChoices(source, target, actions, w = G) {
    if (!source || source.kind !== 'card' || !target || target.occupied) return [];
    const info = cardInfo(source.card, w);
    if (info.onField) return [];
    const order = target.kind === 'opponentZone' ? (info.monster ? ['SS ATK', 'SS DEF'] : []) : target.kind === 'monster' ? (info.hand ? ['SS ATK', 'Normal Summon', 'SS DEF', 'Set monster'] : ['SS ATK', 'SS DEF']) :
      target.kind === 'spell' ? (info.monster && !info.hand ? [] : info.trap ? ['Set ST', 'Activate ST', 'To ST'] : ['Activate ST', 'Set ST', 'To ST']) :
      target.kind === 'field' && info.fieldSpell ? ['Activate Field Spell', 'Set Field Spell'] : [];
    return order.filter(play => actions.includes(play) && !(info.link && play === 'SS DEF'));
  }
  // The Deck's actions on a wheel, from its + button (DuelingBook's own Deck menu).
  function deckWheel(cell) {
    const entries = pileEntries('Deck');
    if (!entries.length) { toast('No Deck actions now.'); return; }
    const has = play => entries.some(entry => entry.data === play), rest = { 'View deck': 'View', 'Show deck': 'Show', 'Shuffle deck': 'Shuffle' }, items = [];
    for (const [play, label] of [['Draw card', 'Draw X'], ['Mill', 'Mill X'], ['Banish', 'Banish X'], ['Banish FD', 'Banish X FD']]) if (has(play)) items.push({ play, label, run: () => amountPad(play, label, cell) });
    for (const entry of entries) if (rest[entry.data]) items.push({ play: entry.data, label: rest[entry.data], run: () => runPile('Deck', entry) });
    ringLayer(cell, items);
  }
  // How many: quick amounts, the wheel or a number; Enter, Apply or a right-click sends it (Spellspeed's dialog).
  function amountPad(play, label, anchor) {
    const max = list(G.player1?.main_arr).length, box = el('div', 'od-pad od-amount');
    if (!max) { toast('Your Deck is empty.'); return; }
    const input = el('input'); input.type = 'number'; input.min = '1'; input.max = String(max); input.value = '1'; input.setAttribute('aria-label', 'Number of cards');
    const set = n => { input.value = String(Math.max(1, Math.min(max, n))); for (const b of box.querySelectorAll('[data-n]')) b.classList.toggle('on', b.dataset.n === input.value); };
    const row = el('div', 'od-row');
    for (const n of [1, 2, 3, 4, 5, 6, 10]) { const b = btn(String(n), () => set(n)); b.dataset.n = String(n); b.disabled = n > max; row.append(b); }
    const go = () => { const n = Number(input.value); if (!Number.isInteger(n) || n < 1 || n > max) { toast(`A whole number from 1 to ${max}.`); return; } closeLayer(); many(play, n); };
    const apply = btn('Apply', go); apply.dataset.act = 'apply';
    input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Enter') go(); });
    input.addEventListener('input', () => set(Number(input.value) || 1));
    box.addEventListener('wheel', event => { if (event.ctrlKey || !event.deltaY) return; event.preventDefault(); set((Number(input.value) || 1) + (event.deltaY < 0 ? 1 : -1)); }, { passive: false });
    box.addEventListener('contextmenu', event => { event.preventDefault(); event.stopPropagation(); go(); });
    const line = el('div', 'od-row'); line.append(input, apply);
    box.append(el('div', 'od-gt', label), row, line, el('p', 'od-hint', `${max} cards in your Deck \u00b7 scroll to adjust \u00b7 right-click to confirm`));
    showLayer(box, anchor); set(1); input.focus(); input.select();
  }
  // Mill, Banish and Draw: DuelingBook's own duel commands, at most 10 cards each. Each step waits until
  // the last one arrived; a change of duel, or 6 s without an answer, stops the rest.
  let manyRun = 0;
  // It starts once the plays before it are over; the plays made meanwhile wait until it is over.
  // Bound to the duel, game and player of the moment it was confirmed (audit A #4: confirmed while a play was on its way, it went
  // into the next duel once the wait was over).
  async function many(play, n) {
    const at = { duel: G.duelId, game: liveGame, p: G.player1 }, same = () => G.duelId === at.duel && liveGame === at.game && G.player1 === at.p;
    for (let t = 0; (playQ.out || playQ.q.length || playQ.hold) && t < 240 && same(); t++) { outLanded(); await new Promise(done => setTimeout(done, 25)); }
    if (!same()) { toast('Stopped: the duel changed or is busy.'); return; }
    const release = holdPlays();
    try { await manyNow(play, n, at); } finally { release(); }
  }
  async function manyNow(play, n, at = { duel: G.duelId, game: liveGame, p: G.player1 }) {
    const run = ++manyRun, { duel, game, p } = at, command = { 'Draw card': 'draw', Mill: 'mill', Banish: 'banish', 'Banish FD': 'banishfd' }[play];
    const wait = ms => new Promise(done => setTimeout(done, ms)), left = () => list(p.main_arr).length;
    for (let done = 0; done < n;) {
      for (let t = 0; busy(G) && t < 60; t++) await wait(100);
      const step = Math.min(10, n - done), top = list(p.main_arr).slice(0, step).map(card => card[0]), here = () => list(p.main_arr).some(card => top.includes(card[0]));
      if (run !== manyRun || G.duelId !== duel || liveGame !== game || G.player1 !== p || !shownView || busy(G) || left() < step) { if (run === manyRun) toast('Stopped: the duel changed or is busy.'); return; }
      try { if (command) window.Send({ action: 'Duel', play: 'Duel message', message: `/${command} ${step}` }); else return; } catch (error) { warn(error); return; }
      let t = 0;
      while (here() && t++ < 60) await wait(100);
      if (here()) { toast(`DuelingBook did not answer: ${done} of ${n} done.`); return; }
      done += step;
    }
    schedule();
  }
  function showWheel(source, key, plays) {
    ringLayer(shell.stage.querySelector(`[data-spot="${key}"]`), plays.map(play => ({ play, label: WHEEL[play], run: () => performDrop(source, key, play) })), () => dropCarry(source.card?.[0], true));
    carry(source.card, key);
    const held = carried.get(source.card?.[0]);
    if (held) { held.until = Date.now() + 60000; held.wheel = true; }
  }
  // Quick chat: your messages on a wheel (Spellspeed's, per deck or your own list).
  function quickChat(anchor) {
    const messages = list(window.DBLiteQuickChat?.());
    if (!messages.length || !G.duelist || RP) { toast(RP ? 'Not in a replay.' : 'No quick messages. Add some in the Spellspeed settings.'); return; }
    ringLayer(anchor, messages.slice(0, 8).map(message => ({ play: message, label: message, run: () => sendChat(message) })));
  }
  function ringLayer(anchor, items, onClose = null) {
    closeLayer();
    const SVG = 'http://www.w3.org/2000/svg';
    const R = items.length > 5 ? 124 : items.length > 2 ? 92 : 78, hole = items.length > 5 ? 38 : 30, size = R * 2 + 8, c = size / 2, n = items.length;
    const wrap = el('div', 'dblite-own-chips'), ring = el('div', 'od-wheel'), svg = doc.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', `0 0 ${size} ${size}`); svg.setAttribute('width', size); svg.setAttribute('height', size);
    const at = (radius, a) => `${(c + radius * Math.cos(a)).toFixed(2)} ${(c + radius * Math.sin(a)).toFixed(2)}`;
    items.forEach(({ play, label, run: go }, i) => {
      const a0 = -Math.PI / 2 - Math.PI / n + (i * 2 * Math.PI) / n + 0.02, a1 = a0 + (2 * Math.PI) / n - 0.04, big = a1 - a0 > Math.PI ? 1 : 0, mid = (a0 + a1) / 2;
      const g = doc.createElementNS(SVG, 'g'), path = doc.createElementNS(SVG, 'path'), text = doc.createElementNS(SVG, 'text');
      path.setAttribute('d', `M ${at(R, a0)} A ${R} ${R} 0 ${big} 1 ${at(R, a1)} L ${at(hole, a1)} A ${hole} ${hole} 0 ${big} 0 ${at(hole, a0)} Z`);
      const [x, y] = at((R + hole) / 2, mid).split(' '); text.setAttribute('x', x); text.setAttribute('y', y);
      const lines = [''];
      if (label.length > 12) for (const word of String(label).split(/\s+/)) { if (`${lines[lines.length - 1]} ${word}`.trim().length > 12 && lines[lines.length - 1]) lines.push(word); else lines[lines.length - 1] = `${lines[lines.length - 1]} ${word}`.trim(); }
      else lines[0] = label;
      if (lines.length > 3) { lines.length = 3; lines[2] += '\u2026'; }
      if (lines.length === 1) { text.setAttribute('dy', '.35em'); text.textContent = lines[0]; }
      else { text.style.fontSize = '11px'; lines.forEach((line, k) => { const part = doc.createElementNS(SVG, 'tspan'); part.setAttribute('x', x); part.setAttribute('dy', k ? '1.1em' : `${(0.35 - (lines.length - 1) * 0.55).toFixed(2)}em`); part.textContent = line; text.append(part); }); }
      g.setAttribute('role', 'button'); g.setAttribute('tabindex', '0'); g.setAttribute('aria-label', label); g.dataset.play = play; g.append(path, text);
      const run = event => { event.preventDefault(); event.stopPropagation(); layer.onCancel = null; closeLayer(); go(); };
      g.addEventListener('click', run); g.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') run(event); });
      svg.append(g);
    });
    const close = btn('\u00d7', () => closeLayer(), 'od-wheel-x'); close.setAttribute('aria-label', 'Cancel');
    ring.append(svg, close); wrap.append(ring);
    wrap.addEventListener('click', event => { if (event.target === wrap) closeLayer(); });
    wrap.addEventListener('contextmenu', event => { event.preventDefault(); closeLayer(); });
    doc.body.append(wrap); layer = wrap; layer.onCancel = onClose;
    const cell = anchor?.getBoundingClientRect?.(), x = cell ? cell.left + cell.width / 2 : innerWidth / 2, y = cell ? cell.top + cell.height / 2 : innerHeight / 2;
    ring.style.left = `${Math.round(Math.max(8, Math.min(x - c, innerWidth - size - 8)))}px`; ring.style.top = `${Math.round(Math.max(8, Math.min(y - c, innerHeight - size - 8)))}px`;
  }
  function showChips(source, key, choices, preferred, x, y) {
    closeLayer();
    const wrap = el('div', 'dblite-own-chips'), row = el('div', 'od-chips');
    for (const play of choices) {
      const b = btn(CHIP_LABELS[play] || play, () => { closeLayer(); performDrop(source, key, play); }); b.dataset.play = play;
      if (play === preferred) b.classList.add('on');
      row.append(b);
    }
    wrap.append(row);
    wrap.addEventListener('click', event => { if (event.target === wrap) closeLayer(); });
    doc.body.append(wrap); layer = wrap;
    const r = row.getBoundingClientRect(), w = r.width || 280, h = r.height || 52;
    row.style.left = `${Math.round(Math.max(8, Math.min(x - w / 2, innerWidth - w - 8)))}px`;
    row.style.top = `${Math.round(Math.max(8, Math.min(y - h - 24, innerHeight - h - 8)))}px`;
  }
  // The drop that ends a drag: on a phone, a hand card dropped on a free monster or S/T zone asks which play first.
  function finishDrop(source, key, mods, x, y) {
    const target = source.targets.find(t => t.key === key);
    const actions = actionsFor(source), preferred = targetAction(source, target, mods, actions);
    if (!phoneMode() && target?.occupied && !mods.shift) {
      const plays = hostPlays(source, target, actions);
      if (plays.length > 1) { showWheel(source, key, plays); return 'choose'; }
    }
    if (!phoneMode() && key === 'me-deck' && !mods.shift && source.kind === 'card' && (actions.includes('To T Deck') || preferred === 'To T Deck')) { showWheel(source, key, ['To T Deck', 'To B Deck']); return 'choose'; }
    if (!phoneMode() && config.dropWheel && !mods.shift && !mods.ctrl && !mods.alt) {
      const options = wheelChoices(source, target, actions);
      if (options.length > 1) { showWheel(source, key, options); return 'choose'; }
    }
    const choices = phoneMode() ? chipChoices(source, target, actions) : [];
    if (choices.length > 1) { showChips(source, key, choices, preferred && choices.includes(preferred) ? preferred : choices[0], x, y); return 'choose'; }
    const play = preferred || choices[0];
    return play && performDrop(source, key, play, mods) ? play : '';
  }
  function spotAt(event) {
    let hit = null;
    try { hit = doc.elementFromPoint?.(event.clientX, event.clientY); } catch {}
    hit = hit || event.target;
    const spot = hit?.closest?.('[data-spot]');
    if (spot && root.contains(spot)) return spot.dataset.spot;
    // A card dragged off the Deck is drawn anywhere along the hand's row.
    const hand = drag?.source?.kind === 'deck' && shell?.stage?.querySelector('.od-hand')?.getBoundingClientRect();
    return hand && event.clientY >= hand.top - 8 && event.clientX >= lastLay.left && event.clientX <= innerWidth - lastLay.right ? 'me-hand' : null;
  }
  const modsOf = event => ({ shift: !!event.shiftKey, ctrl: !!(event.ctrlKey || event.metaKey), alt: !!event.altKey });
  // At most once per frame, with the last event; flush() runs a waiting one now (before a drop is decided).
  function eachFrame(run) {
    let due = null, queued = false;
    const go = () => { queued = false; const event = due; due = null; if (event) run(event); };
    const take = event => { due = event; if (queued) return; queued = true; if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go); else setTimeout(go, 16); };
    take.flush = () => { const event = due; due = null; if (event) run(event); };
    take.drop = () => { due = null; };
    return take;
  }
  const dragSoon = eachFrame(event => { if (drag) moveGhost(event); });
  function startDrag(source, event) {
    const actions = actionsFor(source);
    if (!actions.length && source.from !== 'hand_arr') { toast('DuelingBook offers no play for this card now.'); return false; }
    source.targets = dropTargets(source);
    const mods = modsOf(event), lit = new Map();
    for (const t of source.targets) {
      const play = targetAction(source, t, mods, actions) || (phoneMode() ? chipChoices(source, t, actions)[0] : null);
      if (play) lit.set(t.key, play);
    }
    if (source.from === 'hand_arr' && !phoneMode()) lit.set('me-hand', 'order');
    if (!lit.size) { toast('Nowhere to drop that now.'); return false; }
    closeLayer(); hoverPop(event, null);
    const ghost = el('div', 'dblite-own-ghost');
    const from = press?.node?.getBoundingClientRect?.();
    // Upright at the card's own size, also from a Defense Position monster (its box lies on its side).
    const gw = from?.width ? Math.min(from.width, from.height) : lastLay?.cw || 60, gh = Math.round(gw * RATIO);
    Object.assign(ghost.style, { left: '0px', top: '0px', width: `${gw}px`, height: `${gh}px`, willChange: 'translate' });
    if (source.kind === 'deck' || !canSee(source.card)) setBg(ghost, backOf(source.card));
    else {
      // The same card face as on the board: the artwork alone made the card change look in your hand (user, 2026-11-24).
      const face = faceCopy({ id: source.id }, gw, 'ghost');
      if (face) ghost.append(face); else setBg(ghost, artOf(source.card));
      dressLike(ghost, source.card, press?.node?.matches?.('.od-card') ? press.node : null);
    }
    doc.body.append(ghost);
    drag = { id: source.id, source, lit, ghost, gw, gh, x: event.clientX, y: event.clientY, t: Date.now(), vx: 0, hot: null };
    root.classList.add('od-dragging');
    if (press?.node?.closest?.('.od-viewer,.od-fan,.od-arc')) root.classList.add('drag-viewer');
    press = null;
    // The pointer stays with this view while the drag lasts (a touch is otherwise captured by the card's node), and the
    // board is not rebuilt under the finger: the targets are lit in place.
    try { root.setPointerCapture?.(event.pointerId); } catch {}
    for (const node of root.querySelectorAll('[data-spot]')) decorate(node);
    for (const node of root.querySelectorAll(`.od-card[data-card-id="${String(source.id).replace(/["\\]/g, '')}"]`)) node.classList.add('dragging');
    moveGhost(event);
    if (lastLay?.db && source.from === 'hand_arr') placeHand(shell.stage.querySelector('.od-hand'), lastLay);
    return true;
  }
  function moveGhost(event) {
    const d = drag;
    if (!d) return;
    const now = Date.now(), dt = Math.max(1, now - d.t);
    d.vx = d.vx * 0.7 + ((event.clientX - d.x) / dt) * 0.3; d.x = event.clientX; d.y = event.clientY; d.t = now;
    const tilt = reduced() ? 0 : Math.max(-6, Math.min(6, d.vx * 4));
    // What lies under the pointer is looked up before anything is written.
    const key = spotAt(event), hot = key && d.lit.has(key) ? key : null, b = lastLay?.db ? d.hand ||= shell.stage.querySelector('.od-hand').getBoundingClientRect() : null;
    styled(d.ghost, 'translate', `${event.clientX - d.gw / 2}px ${event.clientY - d.gh / 2}px`); styled(d.ghost, 'rotate', `${tilt.toFixed(1)}deg`);
    if (b) {
      const near = event.clientY > b.top - 30 && event.clientX > b.left - 40 && event.clientX < b.right + 40;
      setHandGap(near && d.lit.has('me-hand') ? handIndexAt(event.clientX, lastLay, b) : null);
    }
    if (hot !== d.hot) {
      root.querySelectorAll('.hot').forEach(node => node.classList.remove('hot'));
      if (hot) root.querySelector(`[data-spot="${hot}"]`)?.classList.add('hot');
      d.hot = hot;
      // Over a pile it would go into face-down, a copy showing its face turns over there, and back as it leaves it (dragTurn).
      const down = !!hot && d.source?.kind !== 'deck' && canSee(d.source?.card) && downInto(d.lit.get(hot), hot);
      if (down !== !!d.down) { d.down = down; dragTurn(d, down); }
    }
  }
  function clearDrag(rect = null) {
    if (!drag) return null;
    const d = drag, fromHand = lastLay?.db && d.source?.from === 'hand_arr';
    if (fromHand && !rect) rect = d.ghost.getBoundingClientRect();
    drag = null; dragSoon.drop();
    d.ghost.remove(); root?.classList.remove('drag-viewer', 'od-dragging');
    if (fromHand) { const card = findCard(d.id); if (card) handFrom.set(`c${keyOf(card)}`, rect); }
    handGap = null;
    return d;
  }
  function endDrag(event) {
    // Looked up before the open list comes back over the board (a card dragged out of it landed on the list itself).
    const key = spotAt(event), ghostRect = drag?.ghost.getBoundingClientRect(), gapAt = handGap, d = clearDrag(ghostRect);
    dropAt = gapAt;
    dropRect = d && ghostRect ? { id: String(d.id), r: ghostRect, at: Date.now(), down: !!d.down } : null;
    suppressClickUntil = Date.now() + 350;
    if (key && d.lit.get(key) === 'order') reorderHand(d.id, gapAt ?? handIndexAt(event.clientX));
    else if (key && d.lit.has(key)) finishDrop(d.source, key, modsOf(event), event.clientX, event.clientY);
    redraw(true);
  }
  function cancelPress() { if (!press) return; clearTimeout(press.armTimer); clearTimeout(press.longTimer); press = null; }
  function pressSource(p) {
    if (watching()) return null;
    if (p.id != null) return sourceFrom(nodeCard(p.node) || findCard(p.id));
    if (p.pile === 'me-deck') return deckSource();
    return null;
  }
  function onPointerDown(event) {
    if (!shownView || drag || (event.button != null && event.button !== 0)) return;
    const t = event.target;
    if (t.closest?.('.od-arc.wait')) { pressEarly(event); return; }
    if (t.closest?.('button,input,form,.od-log,.od-viewer-head')) return;
    const node = t.closest?.('.od-card'), pile = t.closest?.('[data-pile]');
    if (!node && !pile) return;
    const touch = event.pointerType === 'touch' || event.pointerType === 'pen';
    // A finger is captured by the card it lands on (the browser's implicit touch capture): the card leaves the hand as its drag starts, the
    // capture is lost with it, and the root's lostpointercapture ended every touch drag at once (Android app, 2026-11-29). Released here.
    if (touch) try { if (t.hasPointerCapture?.(event.pointerId)) t.releasePointerCapture(event.pointerId); } catch {}
    cancelPress();
    press = { x: event.clientX, y: event.clientY, t: Date.now(), touch, node: node || pile, id: node?.dataset.cardId ?? null,
      pile: pile?.dataset.pile || null, inHand: !!t.closest('[data-zone="me-hand"]'), armed: !touch, long: false };
    if (touch) {
      // A 250 ms press arms a drag anywhere; a press held 500 ms without moving opens the inspector (or the Deck menu).
      press.armTimer = setTimeout(() => { if (press) press.armed = true; }, 250);
      press.longTimer = setTimeout(() => { if (press) press.long = true; }, 500);
    }
  }
  function onPointerMove(event) {
    if (drag) { dragSoon(event); return; }
    const p = press;
    if (!p) return;
    const distance = Math.hypot(event.clientX - p.x, event.clientY - p.y);
    if (distance < (p.touch ? 8 : 5)) return;
    if (p.touch && !p.inHand && !p.armed) { cancelPress(); return; }
    const source = pressSource(p);
    if (!source) { cancelPress(); return; }
    if (!startDrag(source, event)) cancelPress();
  }
  function onPointerUp(event) {
    if (drag) { dragSoon.flush(); endDrag(event); return; }
    const p = press;
    if (!p) return;
    cancelPress();
    if (p.touch && (p.long || Date.now() - p.t >= 500)) { suppressClickUntil = Date.now() + 400; longPress(p); }
  }
  function longPress(p) {
    if (!watching() && p.pile === 'me-deck' && p.id == null) { pileMenu('Deck', p.node); return; }
    const card = p.id != null ? nodeCard(p.node) || findCard(p.id) : null;
    if (card && canSee(card)) { inspectCard(card); showInspector(p.node); }
  }

  // ---------- Taps ----------
  function ownPlayable(card) {
    const p = G.player1;
    return !!card && !watching() && (data(card, 'controller') === p && (!includes(p?.main_arr, card) || G.viewing === 'Deck') || soloHeld(card));
  }
  // A card pressed: the panel reads it; its menu opens on a right-click, or on a tap where there is no right-click (touch, phones).
  // A plain left click with a mouse only selects and reads it (player, 2026-11-26, as before the polish round).
  // touch.js turns a finger's tap into a mouse click marked dbetterTouch (phones, the Android app): a tap there too (it only read the card).
  const touchLike = event => event?.pointerType === 'touch' || event?.pointerType === 'pen' || event?.dbetterTouch === true || phoneMode();
  // The DuelingBook look (db-layout.js): DuelingBook's card menu, over the card under the pointer, as on DuelingBook; a click shows it too.
  const dbLook = () => root?.dataset.look === 'db';
  // Customize → Card menu in the DuelingBook look: DuelingBook's (on hover, over the card) or Spellspeed's (a right-click, beside it; user,
  // 2026-11-28: players will want either). Kept in this browser.
  let ssMenus = false;
  try { ssMenus = localStorage.getItem('spellspeed-dblook-menu') === 'spellspeed'; } catch {}
  const dbMenus = () => dbLook() && !ssMenus;
  const markMenus = () => mark(doc.documentElement, 'dblite-own-ssmenu', ssMenus);
  markMenus();
  window.addEventListener('spellspeed-dblook-menu', event => { ssMenus = event.detail === 'spellspeed'; markMenus(); if (layer) closeLayer(); });
  // The menu is built just after the next frame is painted (fb4-hover, 2026-11-28: from a 0 ms timer its build, 6-10 ms, held back the paint of
  // the card the pointer had just reached, as DuelingBook's card panel did: pointerover to paint 72 ms inside the frame, 34-44 ms after it).
  let dbHoverOwner = null, dbHoverId = null, dbHoverSig = null, dbHoverTimer = 0, dbHoverTurn = 0, dbCloseTimer = 0, hoverMove = { x: 0, y: 0, t: 0 };
  const stopDbHover = () => { dbHoverOwner = null; dbHoverSig = null; clearTimeout(dbHoverTimer); dbHoverTimer = 0; dbHoverTurn++; };
  // A message posted from the frame is handled once that frame is painted (a timer would wait its own minimum).
  const afterPaint = (() => {
    const channel = typeof MessageChannel === 'function' ? new MessageChannel() : null, due = [];
    if (channel) channel.port1.onmessage = () => { const run = due.shift(); if (run) run(); };
    return run => { if (!channel) { setTimeout(run, 0); return; } due.push(run); channel.port2.postMessage(0); };
  })();
  function dbHover(event) {
    if (event.pointerType && event.pointerType !== 'mouse') return;
    const t = event.target, node = t.closest?.('.od-board .od-card[data-card-id],.od-hand .od-card[data-card-id],.od-arc .od-card[data-card-id],.od-viewer .od-card[data-card-id]');
    const pile = node ? null : t.closest?.('[data-pile="me-deck"],[data-pile="me-extra"]'), owner = node || pile;
    if (layer?.dbHover && layer.owner === owner && layer.cardId === node?.dataset.cardId) {
      if (dbHoverOwner) stopDbHover();
      if (dbCloseTimer) { clearTimeout(dbCloseTimer); dbCloseTimer = 0; }
      return;
    }
    // Crossing to another hand card releases the old one immediately. Above the strip the pointer
    // may still be crossing the gap to its menu, so keep the menu's existing grace period there.
    if (layer?.dbHover && layer.held && node?.parentElement?.classList.contains('od-hand') &&
        event.type === 'pointermove' && event.clientY >= lastLay?.handAt?.top) closeLayer();
    if (owner && owner === dbHoverOwner && node?.dataset.cardId === dbHoverId && (dbHoverSig === null || dbHoverSig === lastSig)) return;
    stopDbHover();
    // Off every card: the menu closes, unless the pointer reaches it (or its card) within 150 ms: on its way from the card to the menu it
    // crosses the gap the card's rise leaves, and the next card while that one rises (M'boss review of trial 2: the menu closed on the way); a pointer heading for the menu keeps it open (Codex review #10).
    if (!owner) { if (layer?.dbHover && !towardMenu(event) && !dbCloseTimer) dbCloseTimer = setTimeout(() => { dbCloseTimer = 0; if (layer?.dbHover && !layer.matches(':hover') && !layer.owner?.matches?.(':hover')) closeLayer(); }, 150); return; }
    clearTimeout(dbCloseTimer); dbCloseTimer = 0;
    // Only a pointer that moves asks for it (a card arriving under a resting pointer opens nothing).
    if (event.type !== 'pointermove' || drag || press || zoneMode || watching() || busy(G)) return;
    // At once (the next task) for a pointer that slows down on the card, as DuelingBook opens its own on the pointer's arrival; a sweep
    // across the hand waits 50 ms so passing cards open nothing (user, 2026-11-28: the menu felt slow at 40 ms + the menu's build).
    const at = event.timeStamp || performance.now(), dt = at - hoverMove.t, speed = dt > 0 ? Math.hypot(event.clientX - hoverMove.x, event.clientY - hoverMove.y) / Math.max(dt, 8) : 1;
    hoverMove = { x: event.clientX, y: event.clientY, t: at };
    dbHoverOwner = owner; dbHoverId = node?.dataset.cardId;
    const turn = dbHoverTurn;
    const open = () => {
      if (turn !== dbHoverTurn) return;
      dbHoverOwner = null;
      // Still this look, the pointer still on it (Codex review #5).
      if (!dbMenus() || !owner.isConnected || node?.dataset.cardId !== dbHoverId || !owner.matches(':hover') || drag || press || zoneMode || watching() || busy(G) || (layer && !layer.dbHover)) return;
      if (pile) { if (pileEntries(pile.dataset.pile === 'me-deck' ? 'Deck' : 'Extra Deck').length) pileMenu(pile.dataset.pile === 'me-deck' ? 'Deck' : 'Extra Deck', pile, 'db'); return; }
      const card = nodeCard(node);
      if (card && ownPlayable(card)) openActions(card, node, 'db');
      else {
        if (layer?.dbHover) closeLayer();
        dbHoverOwner = owner; dbHoverSig = lastSig;
      }
    };
    const later = () => { dbHoverTimer = 0; if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { if (turn === dbHoverTurn) afterPaint(open); }); else afterPaint(open); };
    if (speed < 0.6) later(); else dbHoverTimer = setTimeout(later, 50);
  }
  // The hover menu closes when the pointer leaves both its card and itself.
  function towardMenu(event) {
    const m = layer?.getBoundingClientRect?.(), o = layer?.owner?.getBoundingClientRect?.();
    return !!(m && o && event.clientX >= Math.min(m.left, o.left) && event.clientX <= Math.max(m.right, o.right) && event.clientY >= m.top && event.clientY <= o.top + 4);
  }
  function dbMenu(menu, owner) {
    menu.dbHover = true; menu.owner = owner; menu.cardId = owner?.dataset.cardId;
    menu.addEventListener('pointerleave', event => { if (layer === menu && !owner.contains(event.relatedTarget)) closeLayer(); });
  }
  function tapCard(node, menu = true) {
    const id = node.dataset.cardId;
    if (id == null) {
      inspect = { hidden: node.closest('[data-zone="opp-hand"]') ? "A card in your opponent's hand." : node.closest('[data-pile]') ? 'A face-down card.' : 'A Set card.' };
      showInspector(node); return;
    }
    const card = nodeCard(node);
    if (!card) return;
    if (watching() && !canSee(card)) return;
    if (menu && ownPlayable(card)) { inspectCard(card); if (dbMenus() && layer?.dbHover && layer.owner === node) return; openActions(card, node, dbMenus() ? 'db' : ''); return; }
    inspectCard(card); showInspector(node);
  }
  // The card a click was on: a double click whose second click lands elsewhere (the menu that click opened, a card that moved) is
  // still that card's.
  let lastCardClick = null;
  function onClick(event) {
    if (event.detail === 1) { const node = event.target.closest?.('.od-card[data-card-id]'); lastCardClick = node ? { id: node.dataset.cardId, x: event.clientX, y: event.clientY, at: Date.now() } : null; }
    if (event.detail > 1 && event.target.closest?.('.od-card,[data-pile]')) return;
    if (Date.now() < suppressClickUntil) { event.stopPropagation(); return; }
    const t = event.target;
    if (t.closest?.('button,input,form,.od-log')) return;
    // An open pile fan closes on any tap that is not on one of its cards (the pile itself included).
    const cell = t.closest?.('[data-spot]');
    if (zoneMode) {
      const key = cell?.dataset.spot || '';
      if (zoneMode.zones.includes(key)) { const mode = zoneMode; zoneMode = null; mode.run(key); redraw(true); return; }
      if (t.closest?.('.od-card')) toast('Choose one of the highlighted places, or Cancel.');
      return;
    }
    if (t.closest?.('.od-arc.wait .od-card')) return; // taken up when the list is open
    const pile = t.closest?.('[data-pile]')?.dataset.pile, node = t.closest?.('.od-card');
    if (pile && viewer?.key === pile && !drag) { closeLayer(); closeViewer(); return; } // the pile again: its list closes
    if (pile === 'me-deck' && watching()) return;
    if (pile === 'me-deck') { if (lastLay?.db) openViewer('me-deck'); else draw(); return; }
    if (pile && VIEWERS[pile]) { openViewer(pile); return; }
    if (node && root.contains(node)) { tapCard(node, touchLike(event) || dbMenus()); return; }
    closeLayer();
  }
  // Spellspeed's double clicks: a pile opens its list, a Set card is flipped or activated, any other card of yours is declared.
  function onDoubleClick(event) {
    const last = lastCardClick, fresh = last && Date.now() - last.at < 700 && Math.hypot(event.clientX - last.x, event.clientY - last.y) < 8;
    const t = fresh && !event.target.closest?.('.od-card[data-card-id]') && (layer?.contains(event.target) || !event.target.closest?.('button,input,form,.od-log,.od-left'))
      ? (root.querySelector(`.od-card[data-card-id="${String(last.id).replace(/["\\]/g, '')}"]`) || event.target) : event.target;
    if (!shownView || phoneMode() || zoneMode || t.closest?.('button,input,form,.od-log,.od-left')) return;
    const pile = t.closest?.('[data-pile]')?.dataset.pile;
    if (pile) { closeLayer(); if (config.doubleClick !== false && config.doubleClickPiles !== false && VIEWERS[pile] && viewer?.key !== pile) openViewer(pile); return; }
    const node = t.closest?.('.od-card[data-card-id]'), card = node && nodeCard(node);
    const host = t.closest?.('.od-card.under')?.parentElement?.querySelector(':scope>.od-card:not(.under)');
    if (host?.dataset.cardId) { closeLayer(); materialsOf(host.dataset.cardId); return; }
    if (!card || !ownPlayable(card)) return;
    const at = locate(card), actions = menuEntries(card).map(entry => entry.data), set = data(card, 'face_down') === true && at && !['Hand', 'Deck', 'Extra Deck', 'GY', 'Banished'].includes(at.zone);
    const play = set ? (config.doubleClick !== false && config.doubleClickSet !== false && ['Flip', 'Activate ST', 'Activate Field Spell'].find(a => actions.includes(a))) : (config.declare !== false && actions.includes('Declare') && 'Declare');
    if (!play) return;
    closeLayer(); act(card, play, play);
  }
  // Declare and Target (and Activate or Flip on a Set card) on the card under the pointer.
  let quick = null, quickTimer = 0, quickNode = null;
  function hideQuick() { clearTimeout(quickTimer); quick?.remove(); quick = null; }
  function quickFor(node) {
    const card = node.dataset.cardId ? nodeCard(node) : hiddenCard(node);
    if (!card) return [];
    const out = [], own = ownPlayable(card);
    if (own) {
      const at = locate(card), plays = menuEntries(card).map(entry => entry.data), field = at && !['Hand', 'Deck', 'Extra Deck', 'GY', 'Banished', 'material'].includes(at.zone);
      const turnUp = field && data(card, 'face_down') === true ? ['Flip', 'Flip Summon', 'Activate ST', 'Activate Field Spell'].find(play => plays.includes(play)) : null;
      if (turnUp) out.push([turnUp.startsWith('Activate') ? 'Activate' : turnUp, turnUp, () => act(card, turnUp, turnUp)]);
      if (plays.includes('Declare')) out.push(['Declare', 'Declare', () => act(card, 'Declare', 'Declare')]);
      if (plays.includes('Target')) out.push(['Target', 'Target', () => target(card)]);
    } else if (card[0]?.classList?.contains('target')) out.push(['Target', 'Target', () => target(card)]);
    return out;
  }
  function showQuick(node) {
    hideQuick();
    if (!lastLay?.db || watching() || config.quickActions === false || drag || press || layer || zoneMode || !node.isConnected || node.closest('.wait') || busy(G)) return;
    const items = quickFor(node);
    if (!items.length) return;
    const r = node.getBoundingClientRect();
    quick = el('div', 'od-quick');
    for (const [label, play, run] of items) { const b = btn(label, () => { hideQuick(); run(); }, 'od-qb'); b.dataset.quick = play; quick.append(b); }
    quick.addEventListener('pointerleave', event => { if (!node.contains(event.relatedTarget)) hideQuick(); });
    root.append(quick);
    const w = quick.offsetWidth, h = quick.offsetHeight;
    quick.style.left = `${Math.round(Math.max(4, Math.min(innerWidth - w - 4, r.left + r.width / 2 - w / 2)))}px`;
    quick.style.top = `${Math.round(Math.max(2, r.top - h / 2))}px`;
    quick.owner = node;
  }
  function overQuick(event) {
    if (dbMenus()) { dbHover(event); return; }
    if (dbLook()) return;
    if (event.pointerType && event.pointerType !== 'mouse') return;
    if (event.target.closest?.('.od-quick')) return;
    const node = event.target.closest?.('.od-board .od-card,.od-hand .od-card,.od-fan .od-card,.od-arc .od-card');
    if (quick && quick.owner === node || node && node === quickNode && node.contains(event.relatedTarget)) return;
    // Only a pointer that moves on the card asks for them: a card that arrives under a resting pointer must not put a button there.
    if (event.type === 'pointerover') { hideQuick(); quickNode = null; return; }
    if (node === quickNode) return;
    hideQuick(); quickNode = node || null;
    if (node) quickTimer = setTimeout(() => showQuick(node), 70);
  }
  // DuelingBook's own target click (opponent's cards) or its Target play (yours), as with Spellspeed's middle click.
  function target(card) {
    queuePlay({ label: playName('Target', card), card, send: () => {
      if (menuEntries(card).some(entry => entry.data === 'Target') && typeof window.cardMenuClicked === 'function') window.cardMenuClicked(card, 'Target');
      else if (card[0]?.classList?.contains('target') && typeof window.targetCard === 'function') window.targetCard.call(card[0]);
      else return false;
      return true;
    } });
  }
  // A card shown face-down carries no id: found by its place, only to hand it to DuelingBook's own target click.
  function hiddenCard(node) {
    const o = G.player2, zone = node.closest('[data-zone]')?.dataset.zone || '';
    if (zone === 'opp-hand') return list(o?.hand_arr)[[...node.parentElement.children].indexOf(node)] || null;
    const m = /^opp-([ms][1-5]|f|pl|pr|skill)$/.exec(zone);
    return m ? o?.[{ f: 'fieldSpell', pl: 'pendulumLeft', pr: 'pendulumRight', skill: 'skillCard' }[m[1]] || m[1]] || null : null;
  }
  function onMouseDown(event) {
    if (event.button !== 1 || !shownView || watching()) return;
    const node = event.target.closest?.('.od-card'), card = node && (node.dataset.cardId ? nodeCard(node) : hiddenCard(node));
    if (!card) return;
    event.preventDefault(); target(card);
  }
  // Spellspeed's keys act on the card under the pointer: tell it which of DuelingBook's cards that is.
  let toldHover = null, shortcutCard = null, shortcutId = null, shortcutTimer = 0;
  function tellHover(card) {
    const node = card?.[0]?.querySelector?.('.content') || null;
    if (!node && !toldHover) return;
    toldHover = node;
    doc.dispatchEvent(new CustomEvent('dblite-own-hover', { detail: { node } }));
  }
  function onContextMenu(event) {
    event.preventDefault();
    if (!shownView || press?.touch || event.pointerType === 'touch') return;
    // An open list (Deck, Extra Deck, a Graveyard, banished, materials) closes on any right-click, on it or anywhere else.
    // The DuelingBook look: a right-click closes the list wherever it lands, on its cards too (user, 2026-11-27).
    if (viewer && !drag && dbMenus()) { closeLayer(); closeViewer(); return; }
    if (viewer && !drag) { const own = event.target.closest?.('.od-arc .od-card[data-card-id],.od-viewer .od-card[data-card-id],.od-fan .od-card[data-card-id]'); if (own) { tapCard(own); return; } closeLayer(); closeViewer(); return; }
    const t = event.target, pile = t.closest?.('[data-pile]')?.dataset.pile;
    if (watching() && /^me-(?:deck|extra)$/.test(pile || '')) return;
    if (pile === 'me-deck') { pileMenu('Deck', t.closest('[data-pile]'), dbMenus() ? 'db' : ''); return; }
    if (pile === 'me-extra') { pileMenu('Extra Deck', t.closest('[data-pile]'), dbMenus() ? 'db' : ''); return; }
    const node = t.closest?.('.od-card');
    if (node) tapCard(node);
  }
  // A card named in the log is read like a card on the field: the card itself where it may be seen, else by its name (a card declared from a hand).
  function logCard(target) {
    const row = target.closest?.('.od-log .od-e.play'), name = row?.querySelector('.cn:not(.hidden)')?.textContent;
    if (!name) return false;
    const card = row.dataset.cardId ? findCard(row.dataset.cardId) : null;
    if (card && canSee(card) && nameOf(card) === name) { inspectCard(card, false); return true; }
    const known = cardCatalog().names.get(refKey(name));
    if (!known) return false;
    readHere({ data: known }); inspectorContent(shell.insp);
    return true;
  }
  // The card read now; a card opened under it (a name in a text) stays until it is closed.
  let reading = null;
  function readHere(item) { reading = item; pair = pair?.b ? { a: item, b: pair.b } : item.id ? null : { a: item, b: null }; }
  // The card under the pointer is read once per frame, however many it passed over, just after that frame is painted: read inside the
  // frame, the card panel (fitPanel: 12 ms a card, 50 ms at 4x CPU) held back the paint of the hand card the pointer had just reached
  // (pointer event to next paint 152-184 ms at 4x CPU, 56-80 after; fix-hover 2026-12-02), as the DuelingBook look's menu did (fb4-hover).
  // Waiting one more frame was slower (Spellspeed look's rise first seen 206-214 ms at 4x, 121 with this). A read still waiting when the
  // pointer leaves is dropped.
  let overTurn = 0;
  const overSoon = eachFrame(event => {
    const turn = ++overTurn;
    afterPaint(() => { if (turn === overTurn) try { withBoard(() => readUnder(event)); } catch (error) { warn(error); } });
  });
  function onPointerOver(event) {
    if (event.pointerType && event.pointerType !== 'mouse' || drag) return;
    if (event.target.closest?.('.od-card')?.contains(event.relatedTarget)) return;
    overSoon(event);
  }
  function readUnder(event) {
    if (!shownView || drag) return;
    if (!drag && hasInspector() && event.target.closest?.('.od-log') && logCard(event.target)) return;
    const early = !drag && event.target.closest?.('.od-arc .od-card:not([data-card-id])'), known = early && cardCatalog().names.get(refKey(early.getAttribute('aria-label')));
    if (known && hasInspector()) { readHere({ data: known }); inspectorContent(shell.insp); return; }
    const node = event.target.closest?.('.od-card[data-card-id]');
    if (drag) return;
    const card = node && nodeCard(node);
    if (!card || !canSee(card)) return;
    if (hasInspector()) inspectCard(card, false);
    else if (!phoneMode()) { inspect = { id: node.dataset.cardId }; hoverPop(event, node); }
  }
  function onPointerOut(event) {
    if (phoneMode() || hasInspector() || event.target.closest?.('.od-card')?.contains(event.relatedTarget)) return;
    overSoon.drop(); overTurn++;
    const node = event.target.closest?.('.od-card');
    if (node && !node.contains(event.relatedTarget)) hoverPop(event, null);
  }

  // ---------- The log ----------
  // Times in the log: the clock, or since the start of the duel (DuelingBook's own count of seconds, sent with each play).
  let duelStart = 0, sinceStart = false;
  try { sinceStart = localStorage.getItem('dblite-own-log-time') === 'duel'; } catch {}
  const two = n => String(n).padStart(2, '0');
  function clock(at) {
    if (RP || sinceStart) {
      const from = RP ? 1 : duelStart || entries[0]?.at || at, t = Math.max(0, Math.round((at - from) / 1000)), h = Math.floor(t / 3600);
      return `${h ? `${h}:` : ''}${h ? two(Math.floor(t / 60) % 60) : Math.floor(t / 60)}:${two(t % 60)}`;
    }
    const d = new Date(at);
    return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
  }
  const timeNode = at => { const node = el('time', '', clock(at)); node.dataset.at = String(at); return node; };
  function showTimes() { for (const node of shell?.log?.querySelectorAll('time[data-at]') || []) node.textContent = clock(Number(node.dataset.at)); }
  // The first play with a count fixes the start; a later one corrects it only when it moved (a pause, a rejoin).
  function noteSeconds(d) {
    const n = Number(d?.seconds);
    if (d?.seconds == null || !(n >= 0)) return;
    const start = Date.now() - n * 1000;
    if (Math.abs(start - duelStart) > 3000) { duelStart = start; if (sinceStart) showTimes(); }
  }
  function timeSwitch() {
    const b = btn('', () => { sinceStart = !sinceStart; try { localStorage.setItem('dblite-own-log-time', sinceStart ? 'duel' : 'clock'); } catch {} label(); showTimes(); }, 'od-tab od-time');
    const label = () => { b.textContent = sinceStart ? 'Duel time' : 'Clock'; b.title = sinceStart ? 'Times since the start of the duel. Click for the clock.' : 'Clock times. Click for the time since the start of the duel.'; };
    label(); b.dataset.act = 'log-time';
    return b;
  }
  // The log in pictures (user, 2026-11-25): where the card was, what was done, where it went. The words stay in the page for
  // screen readers, copying and the worded log (menu > Options).
  const WAYS = {
    move: 'M2 8h11M9.5 4.5L13 8l-3.5 3.5', summon: 'M8 14V3M3.5 7.5L8 3l4.5 4.5', special: 'M8 1.5l1.7 4.8 4.8 1.7-4.8 1.7L8 14.5l-1.7-4.8L1.5 8l4.8-1.7z',
    xyz: 'M3 5h6.5v9H3zM6 5V2h7v9H9.5', set: 'M2.5 5h11v6h-11zM5 8h6', activate: 'M9.5 1.5L4 9h4l-1.5 5.5L12 7H8z', declare: 'M2 3h12v8H8.5L5 14v-3H2z',
    attack: 'M13.5 2.5l-7 7M13.5 2.5h-3l-5 5 3 3 5-5zM4 9l3 3M5.5 10.5l-3 3', target: 'M8 3.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM8 1v4M8 11v4M1 8h4M11 8h4', reveal: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    shuffle: 'M2 4.5h3l6 7h3M12 9.5l2 2-2 2M2 11.5h3l2-2.4M9 6.9l2-2.4h3M12 2.5l2 2-2 2', turn: 'M12.5 6A5 5 0 0 0 3.6 5.5M3.5 10a5 5 0 0 0 8.9.5M12.8 2.5V6H9.3M3.2 13.5V10h3.5', stats: 'M3 14V9M8 14V3M13 14V6', token: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z',
    detach: 'M3 3h7v10H3zM13 5v6', Hand: 'M2 5.5l3.2-1.3 3 8-3.2 1.2zM6.2 3.5h3.6v9.3H6.2M10.8 4.2L14 5.5l-3 7.9-2-.8', Deck: 'M3 2.5h8v10H3zM5 14.5h8v-10', 'Extra Deck': 'M3 2.5h8v10H3zM5 14.5h8v-10M7 5v5M4.5 7.5h5',
    GY: 'M3.5 14V6.5a4.5 4.5 0 0 1 9 0V14zM1.5 14h13M8 5.5v5M6 7.5h4', Banished: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM3.8 3.8l8.4 8.4', material: 'M3 5h6.5v9H3zM6 5V2h7v9H9.5', direct: 'M8 13.5S2 9.8 2 6a3 3 0 0 1 6-.8A3 3 0 0 1 14 6c0 3.8-6 7.5-6 7.5z'
  };
  const WAY_NAMES = { move: 'moves', summon: 'Summon', special: 'Special Summon', xyz: 'onto another card', set: 'Set', activate: 'activated', declare: 'declared', attack: 'attacks', target: 'targeted', reveal: 'revealed', shuffle: 'shuffled', turn: 'turned', stats: 'ATK / DEF', token: 'token or counter', detach: 'detached', material: 'Xyz Material', direct: 'direct attack' };
  const wayOf = play => (/^(?:Normal Summon|Flip Summon)$/.test(play) ? 'summon' : /^(?:SS |Special)/.test(play) ? 'special' : /^OL |^Overlay|^Attach/.test(play) ? 'xyz' : /^Set /.test(play) ? 'set' : /^Activate/.test(play) ? 'activate'
    : play === 'Declare' ? 'declare' : /^Attack/.test(play) ? 'attack' : /^Target/.test(play) ? 'target' : play === 'Reveal' || /^Show/.test(play) ? 'reveal' : /^Shuffle/.test(play) ? 'shuffle' : /^(?:Flip|To ATK|To DEF)$/.test(play) ? 'turn' : play === 'Edit stats' ? 'stats' : /token/i.test(play) ? 'token' : play === 'Detach' ? 'detach' : 'move');
  function drawn(key, cls = '') {
    const NS = 'http://www.w3.org/2000/svg', svg = doc.createElementNS(NS, 'svg'), path = doc.createElementNS(NS, 'path');
    svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('class', `od-way-i ${cls}`.trim()); path.setAttribute('d', WAYS[key]);
    const said = doc.createElementNS(NS, 'title'); said.textContent = WAY_NAMES[key] || key; svg.append(said, path);
    return svg;
  }
  function placePic(at) {
    if (WAYS[at.zone]) return drawn(at.zone, at.who);
    return el('span', `od-way-z ${at.who}`, at.zone === 'Field' ? 'F' : at.zone === 'EMZ' ? 'EX' : at.zone === 'Pendulum' ? 'P' : at.zone);
  }
  function wayNode(e) {
    const way = el('span', 'od-way'), kind = wayOf(e.play), moved = e.from && e.to && (e.from.who !== e.to.who || e.from.zone !== e.to.zone);
    way.setAttribute('aria-hidden', 'true');
    if (e.counters != null) { if (e.from) way.append(placePic(e.from)); way.append(drawn('token', 'do'), el('b', '', String(e.counters))); return way; }
    // A position, an effect or a pointer stays where it is: one place, then what was done.
    if (e.play === 'Attack directly') way.append(...(e.from ? [placePic(e.from)] : []), drawn(kind, 'do'), drawn('direct', e.who === 'opp' ? 'me' : 'opp'));
    else if (moved) way.append(placePic(e.from), drawn(kind, 'do'), placePic(e.to));
    else if (kind === 'shuffle') way.append(drawn(kind, 'do'), drawn(/hand/i.test(e.play) ? 'Hand' : 'Deck', e.who));
    else { const at = e.to || e.from; if (at) way.append(placePic(at)); way.append(drawn(kind, 'do')); }
    return way;
  }
  // What decides a duel is large, what is only housekeeping small.
  const MAJOR = /^(?:Normal Summon|Flip Summon|SS |OL |Summon [Tt]oken|Activate|Declare|Attack)/, MINOR = /^(?:Shuffle|Move$|To ATK|To DEF|Counter|Edit stats|Detach|Overlay)/;
  let logWords = false;
  try { logWords = localStorage.getItem('dblite-own-log') === 'words'; } catch {}
  function entryNode(e) {
    if (e.type === 'turn') return el('div', `od-turnh ${e.who}`, `Turn ${e.n}${e.name ? ` \u00b7 ${e.name}` : ''}`);
    if (e.type === 'recap') {
      const box = el('details', 'od-recap'); box.append(el('summary', '', e.text));
      for (const u of list(e.list)) box.append(el('div', '', `${['likely', 'derived'].includes(u.tier) ? '≈ ' : ''}${u.name}${u.n ? ` ${fxNumber(u)}` : ''}`));
      return box;
    }
    if (e.type === 'phase') return el('div', 'od-ph', (PHASES.find(([code]) => code === e.phase) || [])[2] || e.phase);
    if (e.type === 'sig') {
      const line = el('div', `od-e sig ${e.who}`), body = el('div', 'txt'), pic = el('span', 'sigpic');
      pic.append(emoji(EMOJI[e.kind] ? e.kind : 'ok')); body.append(el('b', 'who', `${e.name} `), el('span', 'msg', e.text));
      line.append(pic, body, timeNode(e.at));
      return line;
    }
    // DuelingBook's counter sentence, drawn as the other plays.
    const counter = e.type === 'sys' && /^(?:([^:]+): )?(Placed|Removed) (?:an?|\d+) counters? (?:on|from) ["“](.+)["”] in (.+?) \(now (\d+)\)/.exec(e.text || '');
    if (counter) {
      const who = G.player1?.username === counter[1] ? 'me' : G.player2?.username === counter[1] ? 'opp' : 'sys', zone = /^([MS])-(\d)/.exec(counter[4]);
      e = { type: 'play', who, player: counter[1], play: 'Counter', verb: `${counter[2] === 'Placed' ? 'Place' : 'Remove'} a counter`, name: counter[3], art: artNamed(counter[3]), route: counter[4], counters: counter[5], from: zone ? { who, zone: zone[1] + zone[2] } : /Field/.test(counter[4]) ? { who, zone: 'Field' } : null, at: e.at };
    }
    const node = el('div', `od-e ${e.type} ${e.who || 'sys'}`);
    if (e.type === 'play') { if (MAJOR.test(e.play)) node.classList.add('major'); else if (MINOR.test(e.play)) node.classList.add('minor'); }
    // A draw says so in both log looks ("Drew a card", "Drew 3 cards" for unseen ones in a row): an add to the hand reads like a search.
    const drew = e.type === 'play' && e.play === 'Draw card';
    if (drew) node.classList.add('drew');
    if (e.art || drew && e.back) {
      const chip = el('span', e.art ? 'chip' : 'chip back');
      setBg(chip, e.art || e.back); node.append(chip);
    }
    const body = el('div', 'txt');
    if (e.type === 'play') {
      body.append(el('b', '', drew ? 'Drew' : e.verb));
      if (e.name) body.append(doc.createTextNode(' '), el('span', `cn${e.hidden ? ' hidden' : ''}`, e.name));
      if (e.route) body.append(el('div', `q route`, e.route));
      if (e.other) body.append(el('div', 'q other', e.other));
      if (e.fx) { const q = el('div', 'q fx guess', e.fx); q.title = `Guessed: ${e.fxWhy || ''}`; body.append(q); }
      if (e.id != null) node.dataset.cardId = e.id;
      if (!e.name) node.classList.add('bare');
      node.title = [e.player, [drew ? 'Drew' : e.verb, e.name].filter(Boolean).join(' '), e.route].filter(Boolean).join('\n');
    } else if (e.type === 'lp') {
      body.append(el('b', '', e.verb), doc.createTextNode(' '), el('span', 'who', e.player || ''), el('div', 'q', e.text));
    } else if (e.type === 'chat') {
      body.append(el('b', 'who', `${e.name}: `), el('span', 'msg', e.text));
    } else body.append(el('span', 'msg', e.text));
    const end = el('span', 'od-end');
    if (e.type === 'play') end.append(wayNode(e));
    else if (e.type === 'lp') { const n = el('span', `od-lpn ${e.amount < 0 ? 'down' : 'up'}`, signed(e.amount)); n.append(el('i', '', String(e.lp))); end.append(n); }
    end.append(timeNode(e.at));
    node.append(body, end);
    return node;
  }
  const nearBottom = node => node.scrollHeight - node.scrollTop - node.clientHeight < 14;
  let scrollDue = 0, logTop = 0;
  function scrollSoon(list, talk) {
    scrollDue |= (list ? 1 : 0) | (talk ? 2 : 0);
    if (scrollDue & 4) return;
    scrollDue |= 4;
    const go = () => { const due = scrollDue; scrollDue = 0; if (!shell) return; if (due & 1 && follow) { shell.list.scrollTop = 1e7; logTop = shell.list.scrollTop; } if (due & 2) shell.talk.scrollTop = 1e7; };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go); else setTimeout(go, 16);
  }
  function scrollLog() { if (!shell) return; shell.list.scrollTop = shell.list.scrollHeight; follow = true; shell.newer.hidden = true; }
  function talkLine(e) {
    const line = el('p', `od-say ${e.who || 'sys'}`), when = timeNode(e.at);
    line.append(el('b', '', e.name), el('span', 'msg', e.text), when);
    const end = nearBottom(shell.talk) || !shell.talk.childElementCount;
    shell.talk.append(line);
    while (shell.talk.childElementCount > 200) shell.talk.firstElementChild.remove();
    if (end) scrollSoon(false, true);
    if (Date.now() - e.at < 1500 && e.name !== window.username) line.classList.add('fresh');
  }
  function appendEntry(e) {
    if (!shell) return;
    if (e.type === 'chat') talkLine(e);
    // The same play again straight after (Shuffle the Deck twice) counts up on its line instead of taking a new one; unseen draws in a
    // row read "Drew 3 cards".
    const hiddenDraw = e.type === 'play' && e.play === 'Draw card' && e.hidden;
    const key = e.type === 'play' && (hiddenDraw || e.id == null && !e.name) ? [e.who, hiddenDraw ? 'drew' : e.verb, e.route, e.game ?? ''].join('|') : '', last = shell.list.lastElementChild;
    if (key && last?.dataset.same === key) {
      last.dataset.n = String((Number(last.dataset.n) || 1) + 1);
      const cn = hiddenDraw && last.querySelector('.cn');
      if (cn) { cn.textContent = `${last.dataset.n} cards`; last.title = last.title.replace(/^(.*\n)?Drew [^\n]*/, `$1Drew ${last.dataset.n} cards`); }
      else (last.querySelector('.n') || last.querySelector('.txt b').appendChild(el('span', 'n'))).textContent = ` \u00d7${last.dataset.n}`;
      const when = last.querySelector('time'); when.dataset.at = String(e.at); when.textContent = clock(e.at);
    } else { const line = entryNode(e); if (key) line.dataset.same = key; shell.list.append(line); fxLines.set(e, line); }
    while (shell.list.childElementCount > 800) shell.list.firstElementChild.remove();
    if (follow) scrollSoon(true, false);
    else hide(shell.newer, false);
    // The phone's ticker above the board follows the log.
    const ticker = shell.stage?.querySelector('.od-ticker');
    if (ticker && (e.type === 'play' || e.type === 'lp' || e.type === 'chat')) {
      ticker.querySelector('.od-ticker-empty')?.remove();
      ticker.append(entryNode(e));
      while (ticker.childElementCount > 6) ticker.firstElementChild.remove();
    }
  }
  function pushEntry(e) {
    e.at = e.at || Date.now(); e.game ??= liveGame;
    entries.push(e);
    if (entries.length > 800) entries.shift();
    try { appendEntry(e); } catch (error) { warn(error); }
    saveLog(); watchNote();
    return e;
  }
  function resetLog() {
    entries = []; duelStart = 0; pendingNotes = []; lastTurnSeen = null; lastPhaseSeen = null;
    if (shell) { shell.list.replaceChildren(); shell.talk?.replaceChildren(); scrollLog(); }
  }
  // The log and our turn count survive a page reload in this tab (sessionStorage, per duel): the log is built from
  // echoes, so a reload used to start it over, and DuelingBook's turnCount grows by one on each rejoin (seen live).
  const SAVE_KEY = 'dblite-own-duel-log';
  let liveGame = 1; // the game of this match: its turns start again at 1
  let saveQueued = false;
  function writeLog() {
    // Only while the page shows the duel this log belongs to: a line of the next duel, before its id is tracked, never
    // goes into the last one's record.
    if (!keepable(lastDuelId) || !inDuel() || G.duelId !== lastDuelId) return;
    // The number of a copy means nothing on the next page.
    try { sessionStorage.setItem(SAVE_KEY, JSON.stringify({ duel: String(lastDuelId), viewer: logViewer(), entries: entries.slice(-300).map(({ key, g, ...e }) => (g ? { ...e, g: { ...g, key: null } } : e)) })); } catch {}
  }
  function saveLog() {
    if (saveQueued) return;
    saveQueued = true;
    setTimeout(() => { saveQueued = false; writeLog(); }, 300);
  }
  // A reload within the 300 ms wait keeps the last lines too.
  window.addEventListener('pagehide', () => { if (saveQueued) writeLog(); });
  // Only a real duel id (Solo has one too, and a reload rejoins it: seen live), so an old log never reaches another duel.
  // The account and its role in the duel (both known once the duel id is: the seat's name may come later on a rejoin).
  const logViewer = () => [typeof window.username === 'string' ? window.username : '', watching() ? 'watch' : 'duel'].join('|');
  const keepable = id => id !== NONE && (typeof id === 'number' || (typeof id === 'string' && id !== ''));
  function restoreLog(duelId) {
    if (!keepable(duelId)) return false;
    try {
      const saved = JSON.parse(sessionStorage.getItem(SAVE_KEY) || 'null');
      // Only for the same viewer: a duelist's log names their own Set cards; a spectator of that duel must never get it (review #3).
      if (!saved || saved.duel !== String(duelId) || saved.viewer !== logViewer()) return false;
      // Lines that came in while rejoining ("SpellSpeed is back.") stay, after the saved ones.
      const kept = Array.isArray(saved.entries) ? saved.entries.filter(e => e && typeof e === 'object' && typeof e.type === 'string') : [];
      const since = kept.at(-1)?.at || 0;
      entries = [...kept, ...entries.filter(e => (e.at || 0) >= since)]; liveGame = Math.max(liveGame, ...entries.map(e => Number(e.game) || 1));
      const lastTurn = [...entries].reverse().find(e => e.type === 'turn'), lastPhase = [...entries].reverse().find(e => e.type === 'phase' || e.type === 'turn');
      lastTurnSeen = lastTurn ? lastTurn.n : null;
      lastPhaseSeen = lastPhase?.type === 'phase' ? lastPhase.phase : null;
      if (shell) { shell.list.replaceChildren(); shell.talk?.replaceChildren(); for (const e of entries) appendEntry(e); scrollLog(); }
      lastSig = ''; // the phone's ticker above the board is drawn from the entries on the next redraw
      saveLog(); // with the lines merged from the rejoin
      return true;
    } catch { return false; }
  }
  // The turn number. On a rejoin the server sends the right one and DuelingBook's watchDuelResponse adds 1 to it (seen live
  // twice, 2026-11-24: server 2, page 3, opponent's page 2). We keep the difference; a lower count is a new game.
  let turnShift = 0, joinTurn = 0, joinDb = 0;
  function turnNumber(w = G) {
    const db = Number(w.turnCount) || 0;
    if (joinTurn) return joinTurn;
    if (db < joinDb) { turnShift = 0; joinDb = 0; }
    return Math.max(0, db - turnShift);
  }
  function joined(d) {
    joinTurn = 0; turnShift = 0; joinDb = 0;
    const n = Number(d?.turnCount) || 0, db = Number(G.turnCount) || 0;
    if (d?.status === 'Dueling' && n > 0 && db >= n) { turnShift = db - n; joinDb = db; }
  }
  // Notes resolve in order, once their card moved, the action queue is idle, or after 5 s.
  function settle(force = false) {
    const idle = !busy(G);
    while (pendingNotes.length) {
      const note = pendingNotes[0], age = Date.now() - note.time;
      // A queued hand move can still be waiting for its own reveal while another action moves that copy.
      if (note.waitForHand && !idle && !force) break;
      if (!(force || age > 5000 || moved(note) || (idle && age > 250))) break;
      pendingNotes.shift(); playNoted(note);
      try { const e = resolveEntry(note); if (e) pushEntry(e); fxLive(note, e); if (note.play === 'Draw card' && note.who === 'me') shuffleSoon(); } catch (error) { warn(error); }
      try { if (note.play !== 'Declare' && !note.shown) playEffect(note); } catch (error) { warn(error); }
      // An attack of ours struck when it was sent (strikeAhead): its echo strikes nothing again. DuelingBook applies a Life Points
      // change only once its own attack is over (~1 s), so the 1.5 s in which a loss counts as this attack's damage (lifeEffect)
      // starts now, as when the strike waited for it.
      if ((note.play === 'Attack' || note.play === 'Attack directly') && !note.struck) { try { attackTrail(note); } catch (error) { warn(error); } }
      else if (note.struck?.stamp && attacks.at === note.struck.stamp) attacks.at = Date.now();
    }
  }
  // ---------- Summon and activation effects ----------
  const ATTRIBUTE = { LIGHT: '#ffe27a', DARK: '#b07bff', FIRE: '#ff7a3d', WATER: '#4fb4ff', EARTH: '#d9a15a', WIND: '#6fe39a', DIVINE: '#ffd25a' };
  const tintOf = card => ({ Spell: '#35d0b4', Trap: '#e35bb0' })[fdata(card, 'card_type')] || ATTRIBUTE[fdata(card, 'attribute')] || '#ffd25a';
  let alive = [];
  // `onto`: a card on the 3D table. The outline is drawn on the card itself, in its own units (box: its offset from the card's
  // border box), so it lies on the card's projected outline and follows its tilt (user, 2026-11-27: Declare and target outlines
  // were the card's upright bounding box).
  const onCard = node => {
    if (!root?.dataset.space || !node?.matches?.('.od-board .od-cell>.od-card:not(.under)')) return null;
    const bx = node.clientLeft || 0, by = node.clientTop || 0, w = node.offsetWidth, h = node.offsetHeight;
    return w && h ? pad => ({ x: -bx - pad, y: -by - pad, w: w + pad * 2, h: h + pad * 2 }) : null;
  };
  function fxNode(cls, box, colour, frames, options, child, onto = null) {
    const node = el('div', cls), S = speed();
    Object.assign(node.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` }); node.style.setProperty('--fx', window.DBLiteLooks?.tint(colour) || colour);
    if (onto) node.classList.add('od-fxon');
    if (child) node.append(child);
    if (!decorated() && !options.keep || !S) return node; // not shown
    alive = alive.filter(n => n.isConnected);
    const rings = alive.filter(n => n.classList.contains('od-fxring'));
    if (cls.startsWith('od-fxring') && rings.length >= 4) rings[0].remove();
    if (alive.length >= 12) alive[0].remove();
    alive.push(node); (onto || doc.body).append(node);
    const { keep, ...timing } = options, duration = Math.max(60, Math.round(timing.duration * S)), delay = Math.round((timing.delay || 0) * S);
    const run = node.animate?.(frames, { fill: 'both', ...timing, duration, delay });
    if (run) run.onfinish = () => node.remove();
    setTimeout(() => node.remove(), delay + duration + 250);
    return node;
  }
  const around = (r, k) => { const d = Math.max(r.width, r.height) * k; return { x: r.left + r.width / 2 - d / 2, y: r.top + r.height / 2 - d / 2, w: d, h: d }; };
  const SUMMONS = new Set(['Normal Summon', 'SS ATK', 'SS DEF', 'Flip Summon', 'OL ATK', 'OL DEF', 'Summon token']);
  // DuelingBook's own names, and the older ones its replays still carry (replay-model.js aliases).
  const ACTIVATES = new Set(['Declare', 'Activate', 'Activate ST', 'Activate Spell', 'Activate Spell from hand', 'Activate Field Spell', 'Activate Field Spell from hand', 'Activate Pendulum', 'Activate Pendulum Left', 'Activate Pendulum Right', 'Activate Pendulum Left from hand', 'Activate Pendulum Right from hand']);
  function playEffect(note) {
    if (!shownView || !lastLay?.db || reduced() || config.animations === false) return;
    if (dbMotion()) { dbPlayEffect(note); return; }
    const summon = SUMMONS.has(note.play), activate = ACTIVATES.has(note.play);
    if (!summon && !activate) return;
    const card = note.id != null ? findCard(note.id) : null;
    if (!card || !canSee(card)) return;
    const id = String(data(card, 'id')).replace(/["\\]/g, ''), node = shell.stage.querySelector(`.od-board .od-card[data-card-id="${id}"]`), colour = tintOf(card);
    const spot = spotOf(card), zone = node && !node.closest('.pile') ? node : null;
    if (summon && zone) {
      // The card settles onto its zone and a thin ring leaves it.
      const info = actorInfo(card, note.play, zone.closest('[data-spot]')?.dataset.spot);
      if (castTold('summon', castNode(zone, info), { ...info, from: note.from ? `${note.from.who}-${note.from.zone}` : '' })) return;
      if (window.DBLiteSpace?.summon(zone, colour, note.play !== 'Normal Summon')) return;
      const r = zone.closest('.od-cell').getBoundingClientRect();
      if (!decorated()) return;
      // Ink: a line that opens and goes, two for a Special Summon.
      zone.animate([{ scale: '1.06' }, { scale: '.99', offset: 0.65 }, { scale: '1' }], { duration: M.t3 * speed(), easing: M.out });
      fxNode('od-fxring', around(r, 1), colour, [{ scale: 0.9, opacity: 0.8 }, { scale: 1.35, opacity: 0 }], { duration: M.t4 });
      if (note.play !== 'Normal Summon') fxNode('od-fxring thin', around(r, 1), colour, [{ scale: 0.9, opacity: 0.8 }, { scale: 1.6, opacity: 0 }], { duration: M.t4, delay: M.t1 });
      return;
    }
    if (!activate) return;
    if (zone) {
      const info = actorInfo(card, note.play, spot);
      if (castTold('activate', castNode(zone, info), { ...info, flipped: note.down === true })) return;
      sweepCard(zone, colour);
      return;
    }
    // The DuelingBook look: on the card where it is (its hand card, its pile's top card), at that card's size (user, 2026-11-29: a card
    // declared from the hand came forward smaller than DuelingBook's hand cards, above them). A card not shown face up there (the
    // opponent's hand, under a pile's top card) shows its face over that place.
    if (root?.dataset.layout === 'db') {
      const place = cardPlace(card, id, spot), r = place?.getBoundingClientRect();
      if (!r?.width) return;
      if (place.dataset.cardId === id) sweepCard(place, colour); else liftCard(card, r, colour, 600, '', true);
      return;
    }
    // From a hand or a pile: the card itself comes forward from its place and goes back.
    const at = spotNode(spot)?.getBoundingClientRect(), own = shell.stage.querySelector(`.od-hand .od-card[data-card-id="${id}"]`)?.getBoundingClientRect(), r = own || at;
    if (r?.width) liftCard(card, r, colour, 900);
  }
  // The view's own activation (user, 2026-11-26: as before the night build, bbd3260): the card swells, lit at its edge, a light sweeps it.
  function sweepCard(zone, colour) {
    const r = zone.getBoundingClientRect(), on = onCard(zone);
    // A hand card stands at its place by its transform: its swell comes after it (with `scale`, applied before the transform, it slid
    // 46 px sideways: seen live in the DuelingBook look).
    const held = !!zone.closest('.od-hand,.od-opphand'), swell = s => (held ? { transform: `scale(${s})` } : { scale: s });
    zone.animate([swell('1'), { ...swell('1.085'), offset: 0.28 }, { ...swell('1.085'), offset: 0.6 }, swell('1')], { duration: 600, easing: 'ease-in-out', ...(held ? { composite: 'add' } : {}) });
    // On the card itself (3D table) the card's own swell scales it already: the same look, its own scale divided by the card's.
    fxNode('od-fxsweep', on ? on(0) : { x: r.left, y: r.top, w: r.width, h: r.height }, colour, on ? [{ scale: 1, opacity: 0 }, { scale: 1, opacity: 1, offset: 0.28 }, { scale: 1, opacity: 1, offset: 0.6 }, { scale: 1.11, opacity: 0 }]
      : [{ scale: 1, opacity: 0 }, { scale: 1.085, opacity: 1, offset: 0.28 }, { scale: 1.085, opacity: 1, offset: 0.6 }, { scale: 1.11, opacity: 0 }], { duration: 600, easing: 'ease-in-out' }, el('i'), on ? zone : null)
      .firstChild.animate?.([{ transform: 'translateX(-70%)' }, { transform: 'translateX(70%)' }], { duration: 460, delay: 110, fill: 'both' });
  }
  // The node a card's effect shows on: the card on the field or a pile's top, its hand card (the opponent's by its place in the hand), else
  // its pile or zone.
  function cardPlace(card, id, spot) {
    const shown = shell.stage.querySelector(`.od-board .od-card[data-card-id="${id}"],.od-hand .od-card[data-card-id="${id}"]`);
    if (shown) return shown;
    const at = locate(card);
    if (at?.zone === 'Hand') {
      const i = list(G[at.who === 'opp' ? 'player2' : 'player1']?.hand_arr).findIndex(c => same(c, card)), hand = shell.stage.querySelector(at.who === 'opp' ? '.od-opphand' : '.od-hand');
      const node = i >= 0 ? hand?.querySelectorAll(':scope>.od-card')[i] : null;
      if (node) return node;
    }
    const cell = spotNode(spot);
    return cell?.querySelector(':scope>.od-card') || cell || null;
  }
  // `inPlace`: the face over the card's own place, at its size, swelling as an activation on the field does (the DuelingBook look).
  function liftCard(card, r, colour, ms, name = '', inPlace = false) {
    const w = Math.round(inPlace ? r.width : lastLay.cw * 1.4), h = Math.round(inPlace ? r.height : w * RATIO), s = shell.stage.getBoundingClientRect();
    const face = card ? faceCopy({ id: data(card, 'id') }, w, 'lift') : catalogFace(cardCatalog().names.get(refKey(name)), w);
    if (!face) return;
    if (inPlace) {
      fxNode('od-fxcard', { x: r.left, y: r.top, w, h }, colour, [{ transform: 'scale(1)', opacity: 0 }, { transform: 'scale(1.085)', opacity: 1, offset: 0.28 }, { transform: 'scale(1.085)', opacity: 1, offset: 0.6 }, { transform: 'scale(1.11)', opacity: 0 }], { duration: ms, easing: 'ease-in-out' }, face);
      return;
    }
    const x = Math.max(s.left, Math.min(s.right - w, r.left + r.width / 2 - w / 2)), y = Math.max(s.top + 4, Math.min(s.bottom - h - 4, r.top + r.height / 2 < s.top + s.height / 2 ? r.bottom + 6 : r.top - h - 6)), k = (Math.min(r.width, lastLay.cw) / w).toFixed(3);
    const dx = r.left + r.width / 2 - x - w / 2, dy = r.top + r.height / 2 - y - h / 2, away = `translate(${dx}px,${dy}px) scale(${k})`;
    fxNode('od-fxcard', { x, y, w, h }, colour, [{ transform: away, opacity: 0 }, { transform: 'none', opacity: 1, offset: 0.24 }, { transform: 'none', opacity: 1, offset: 0.76 }, { transform: away, opacity: 0 }], { duration: ms, easing: 'cubic-bezier(.3,.1,.2,1)' }, face);
  }
  // Brackets close on the targeted card, in the colour of the player who targets.
  function targetEffect(p, d) {
    const card = d && findCard(d.id);
    if (calm() || !card) return;
    const at = locate(card), id = String(data(card, 'id')).replace(/["\\]/g, '');
    let node = [...shell.stage.querySelectorAll(`.od-card[data-card-id="${id}"]`)].find(n => !n.closest('.od-arc.wait'));
    if (!node && at?.zone === 'Hand') node = shell.stage.querySelector(at.who === 'opp' ? '.od-opphand' : '.od-hand')?.children[list(G[at.who === 'opp' ? 'player2' : 'player1']?.hand_arr).findIndex(c => same(c, card))];
    if (!node) node = spotNode(spotOf(card))?.querySelector(':scope>.od-card') || spotNode(spotOf(card));
    const r = node?.getBoundingClientRect();
    if (!r?.width) return;
    if (dbMotion()) { dbAim(node, p); return; }
    const aimed = actorInfo(card); castTold('target', castNode(node, aimed, spotOf(card)), aimed);
    const aim = el('div', 'aim');
    for (const c of ['tl', 'tr', 'bl', 'br']) aim.append(el('i', c));
    const on = onCard(node);
    fxNode('od-fxaim', on ? on(4) : { x: r.left - 4, y: r.top - 4, w: r.width + 8, h: r.height + 8 }, p === G.player2 ? '#ff5a4a' : watching() ? '#6cb8ff' : '#ffcb57', [{ scale: 1.75, rotate: '8deg', opacity: 0 }, { scale: 1, rotate: '0deg', opacity: 1, offset: 0.3 }, { scale: 1.06, opacity: 1, offset: 0.45 }, { scale: 1, opacity: 1, offset: 0.6 }, { scale: 1, opacity: 1, offset: 0.82 }, { scale: 1.1, opacity: 0 }], { duration: M.t6, easing: M.out }, aim, on ? node : null);
  }
  // DuelingBook shows both players a card added to the hand (from the Deck, Graveyard or Extra Deck): the opponent's, here too.
  function revealAdd(p, card, d) {
    if (!/^(?:To hand|Reveal)/.test(d?.play || '') || d.discreet || typeof d.card?.name !== 'string') return;
    // In a recording every card can carry a private record. Only this move's public line authorizes a search label.
    // Older live moves without any log reach this function from DuelingBook's own non-discreet reveal callback.
    if (/^To hand/.test(d.play) && (RP || d.log != null) && namedHandMove(publicMoveLines(d)) !== d.card.name) return;
    const note = handNotes.get(d);
    if (note) note.told = d.card.name;
    const who = sideOf(p);
    if (calm() || !who || who === 'me' && !watching()) return;
    if (/^To hand/.test(d.play)) {
      // The arriving card already flies to its hand. Identify a publicly shown addition at the edge of that hand.
      const strip = shell.stage.querySelector(who === 'opp' ? '.od-opphand' : '.od-hand');
      const b = strip?.getBoundingClientRect() || shell.stage.getBoundingClientRect(), h = 22;
      const y = who === 'opp' ? (strip ? b.bottom : b.top) : b.top - h;
      doc.querySelector(`.od-hand-search[data-side="${who}"]`)?.remove();
      const label = fxNode('od-hand-search', { x: b.left, y, w: b.width, h }, '', [{ opacity: 1 }, { opacity: 1, offset: .86 }, { opacity: 0 }], { duration: 1800, keep: !(RP && RP.speed >= 4) }, el('span', '', `Added to hand · ${d.card.name}`));
      label.dataset.side = who;
      return;
    }
    const from = wasAt.get(card?.[0]) || `${who}-deck`, r = (spotNode(from) || shell.stage.querySelector(`[data-zone="${from}"]`) || spotNode(`${who}-deck`))?.getBoundingClientRect();
    if (r?.width) showCard(r, who, d.card.name, 'Revealed');
  }
  function clearReveals() {
    for (const node of doc.querySelectorAll('body>.od-hand-search,body>.od-fxshow')) node.remove();
  }
  // A card declared from a hand is shown to both players by DuelingBook.
  function revealDeclared(p, d) {
    const who = sideOf(p);
    if (calm() || !who || who === 'me' && !watching() || typeof d?.card?.name !== 'string') return;
    const card = findCard(d.id), r = card && locate(card)?.zone === 'Hand' && !canSee(card) && shell.stage.querySelector(who === 'opp' ? '.od-opphand' : '.od-hand')?.getBoundingClientRect();
    if (r?.width) showCard({ left: r.left + r.width / 2 - 40, top: r.top, width: 80, height: r.height, right: r.left + r.width / 2 + 40, bottom: r.bottom }, who, d.card.name, 'Declared');
  }
  // Large, over that player's side of the field, long enough to read, named; then it goes on to their hand.
  let showUntil = 0;
  function showCard(r, who, name, label) {
    const s = shell.stage.getBoundingClientRect(), half = s.height / 2, h = Math.round(Math.min(s.height * 0.3, 280, half - 16)), w = Math.round(h / RATIO), face = catalogFace(cardCatalog().names.get(refKey(name)), w);
    if (!face) return;
    const now = Date.now(), place = showUntil > now ? (showUntil - now > 1500 ? 2 : 1) : 0, colour = who === 'opp' ? '#ff7b69' : watching() ? '#6cb8ff' : '#ffcb57';
    showUntil = Math.max(showUntil, now) + 900;
    const x = Math.round(Math.max(s.left + 4, Math.min(s.right - w - 4, s.left + s.width / 2 - w / 2 + (place === 1 ? w + 14 : place === 2 ? -w - 14 : 0)))), y = Math.round(s.top + (who === 'opp' ? 0 : half) + (half - h) / 2);
    const hand = shell.stage.querySelector(who === 'opp' ? '.od-opphand' : '.od-hand')?.getBoundingClientRect() || r, k = b => Math.max(0.1, Math.min(b.width, lastLay.cw) / w).toFixed(3);
    const to = b => `translate(${(b.left + b.width / 2 - x - w / 2).toFixed(1)}px,${(b.top + b.height / 2 - y - h / 2).toFixed(1)}px) scale(${k(b)})`;
    const inner = el('div', 'od-fxin'); inner.append(face, el('span', 'what', label));
    const total = M.t2 + 2000 + M.t3, node = fxNode('od-fxcard od-fxshow', { x, y, w, h }, colour, [{ transform: to(r), opacity: 0.3, easing: M.out }, { transform: 'none', opacity: 1, offset: M.t2 / total }, { transform: 'none', opacity: 1, offset: (M.t2 + 2000) / total, easing: M.in }, { transform: to(hand), opacity: 0 }], { duration: total, keep: !(RP && RP.speed >= 4) }, inner);
    if (!node.isConnected) return;
    // It yields: the pointer over it, or any press, and the board under it can be seen until it goes.
    const away = event => { if (event.type === 'pointerdown' || event.clientX > x && event.clientX < x + w && event.clientY > y && event.clientY < y + h) { inner.classList.add('dim'); stop(); } }, stop = () => { for (const type of ['pointerdown', 'pointermove']) window.removeEventListener(type, away, true); };
    for (const type of ['pointerdown', 'pointermove']) window.addEventListener(type, away, { capture: true, passive: true });
    setTimeout(stop, total + 300);
  }
  // ---------- DuelingBook's own effects, for its animations (DBM): its pictures and its SVG animations, laid on our cards ----------
  // Its pictures come from its own page and host (through the page-image check); one it does not have is simply not drawn, never replaced.
  // Only what this viewer may see is touched: the callers' own checks (canSee, the board's nodes) stay in front of these.
  const dbUnit = () => (lastLay?.cw || DBM.card) / DBM.card; // our pixels per DuelingBook unit (its field card is 59.4 units wide)
  const dbOut = 'cubic-bezier(.25,.46,.45,.94)'; // GSAP's default ease (Power1.easeOut), for its tweens that name none
  function dbPic(selector) {
    const img = doc.querySelector(selector), now = img?.getAttribute('src') || '', src = !now || /blank\./.test(now) ? img?.getAttribute('data-src') || '' : now, pic = el('div', 'pic');
    return src && setBg(pic, src) ? pic : null;
  }
  // One of DuelingBook's SVG animations (`spark`, `shine`, a stream), played by its own player in a node of ours; null where it has none
  // or where nothing is shown now (its player puts a new picture into the page's body at once: made only when it will be shown).
  // `drop()` stops its player and takes it away.
  // Made at its own size (DuelingBook's loadSVGAnimation, client v939) and scaled by the box it is put in (.od-fxdb>svg is 100 %): its
  // player takes the size it is asked for as the picture's viewBox and leaves the drawing in these units, so a spark asked at 139 px sat
  // unscaled in the top left of its box, too small and off the card, and clipped in a small window (user, 2026-11-29).
  const DB_SPRITES = { spark: [110, 110], shine: [400, 580], red_stream: [500, 20], blue_stream: [500, 20] };
  function dbSprite(name) {
    const clip = window[name], Make = window.SVGAnim, size = DB_SPRITES[name];
    if (typeof Make !== 'function' || !clip?.json || !size || !dbShown()) return null;
    try {
      const a = new Make(clip.json, size[0], size[1], 24), node = a?.s?.node;
      if (!node) return null;
      const stop = () => { try { a.stop(); } catch {} };
      return { node, play: () => { try { a.play(); } catch {} }, stop, drop: () => { stop(); node.remove(); } };
    } catch { return null; }
  }
  // A node over the page at a box of the screen for `ms` (DuelingBook's times; a burst or a fast replay shortens them, nothing lengthens them).
  // Shown at all now: not in a burst of plays or a fast replay (as Spellspeed's own effects), never more than 12 at once.
  const dbShown = () => !!speed() && shownView && !reduced() && config.animations !== false && decorated() && !!doc.body;
  function dbFx(box, ms, frames = null, options = {}, child = null) {
    const S = speed();
    if (!dbShown()) return null;
    const live = doc.querySelectorAll('body>.od-fxdb'); if (live.length >= 12) live[0].remove();
    const node = el('div', 'od-fxdb'), T = Math.max(60, Math.round(ms * S));
    Object.assign(node.style, { left: `${Math.round(box.x)}px`, top: `${Math.round(box.y)}px`, width: `${Math.round(box.w)}px`, height: `${Math.round(box.h)}px` });
    if (child) node.append(child);
    doc.body.append(node);
    const run = frames && node.animate?.(frames, { fill: 'both', ...options, duration: T });
    const gone = () => node.remove();
    if (run) run.onfinish = gone;
    setTimeout(gone, T + 200);
    return node;
  }
  const dbBox = (r, w, h) => { const [x, y] = centre(r); return { x: x - w / 2, y: y - h / 2, w, h }; };
  // A Special Summon or a Token: the glow and the spiral open from the card once it is there (0.1 to 6 times their 50 units in 0.7 s,
  // turning -250° / +250°, gone in 1 s).
  function dbGlow(node) {
    const r = node?.getBoundingClientRect?.(); if (!r?.width) return;
    const d = 50 * dbUnit();
    for (const [id, turn] of [['ss_glow', -250], ['ss_spiral', 250]]) {
      const pic = dbPic(`#${id} img`); if (!pic) continue;
      if (!dbFx(dbBox(r, d, d), DBM.glowFade, [{ opacity: 1 }, { opacity: 0 }], { easing: dbOut }, pic)) return;
      pic.animate?.([{ transform: 'rotate(0deg) scale(.1)' }, { transform: `rotate(${turn}deg) scale(6)` }], { duration: Math.max(60, DBM.glow * speed()), easing: dbOut, fill: 'forwards' });
    }
  }
  // Declare: the spark on the card (110 units square), 0.95 s. An effect applied: the shine over the card, 0.8 s.
  function dbSpark(node, name = 'spark', side = 110, ms = 950) {
    const r = node?.getBoundingClientRect?.(); if (!r?.width) return;
    const k = dbUnit(), w = name === 'shine' ? r.width : side * k, h = name === 'shine' ? r.height : side * k, sprite = dbSprite(name);
    if (!sprite) return;
    if (dbFx(dbBox(r, w, h), ms, null, {}, sprite.node)) { sprite.play(); setTimeout(sprite.drop, ms); } else sprite.drop();
  }
  // A target: DuelingBook's mark (450 × 630 for a 400 × 580 card) on the card, shown, hidden, shown, hidden, shown every 100 ms, then held.
  function dbAim(node, p) {
    const r = node?.getBoundingClientRect?.(); if (!r?.width) return null;
    // Whose mark: DuelingBook's red for its first player, blue for the second, green for anyone else.
    const pic = dbPic(p === G.player2 ? '.blue_target img' : p === G.player1 ? '.red_target img' : '.green_target img'); if (!pic) return null;
    const box = dbBox(r, r.width * 450 / 400, r.height * 630 / 580), at = n => n * DBM.blink / DBM.aim, soft = 25 / DBM.aim;
    // Its blinks as short fades (25 ms), not switches.
    const frames = [{ opacity: 0 }, { opacity: 1, offset: soft }, { opacity: 1, offset: at(1) - soft }, { opacity: 0, offset: at(1) }, { opacity: 0, offset: at(2) - soft }, { opacity: 1, offset: at(2) }, { opacity: 1, offset: at(3) - soft }, { opacity: 0, offset: at(3) }, { opacity: 0, offset: at(4) - soft }, { opacity: 1, offset: at(4) }, { opacity: 1, offset: 1 - soft }, { opacity: 0 }];
    return dbFx(box, DBM.aim, frames, {}, pic);
  }
  // An attack: the attacker stays; DuelingBook's sword flies from it to its target (or to the defending player) in 0.3 s and its
  // stream grows along that way; both are held 1.5 s (a new play takes them away: stopAttack). The target is marked as by a target.
  function dbAttack(fromNode, toNode, direct, opp) {
    const a = centreOf(fromNode); if (!a) return;
    // A direct attack goes to the defending player's side, by its hand (DuelingBook: x 518, y 50 or 590 of its 640).
    const s = shell.stage.getBoundingClientRect(), b = direct ? centreOf(shell.stage.querySelector(`[data-spot="${opp ? 'me' : 'opp'}-hand"]`)) || [s.left + s.width / 2, opp ? s.bottom - s.height * 0.08 : s.top + s.height * 0.08] : centreOf(toNode);
    if (!b) return;
    attacks.at = Date.now(); attacks.hit = (toNode || null)?.getBoundingClientRect?.() || null;
    const keep = node => { if (node) attacks.runs.push({ cancel: () => node.remove() }); return node; };
    if (!direct && toNode) keep(dbAim(toNode, opp ? G.player2 : G.player1));
    const k = dbUnit(), dx = b[0] - a[0], dy = b[1] - a[1], angle = Math.atan2(dy, dx) * 180 / Math.PI, far = Math.hypot(dx, dy);
    // The stream: a band from the attacker, as long as the way, grown in 0.3 s (DuelingBook scales its 500-unit stream to the way).
    const stream = dbSprite(opp ? 'blue_stream' : 'red_stream');
    if (stream) {
      const node = dbFx({ x: a[0], y: a[1] - 30 * k, w: 500 * k, h: 60 * k }, DBM.hold, null, {}, stream.node);
      if (node) {
        // Its player stops with it: when its time is up or a new play takes the attack away.
        attacks.runs.push({ cancel: () => { stream.drop(); node.remove(); } }); setTimeout(stream.drop, Math.max(60, DBM.hold * speed()) + 200);
        node.style.transformOrigin = '0 50%'; node.style.rotate = `${angle.toFixed(1)}deg`;
        node.animate?.([{ scale: '0 1' }, { scale: `${(far / (500 * k)).toFixed(3)} 1` }], { duration: Math.max(60, DBM.attack * speed()), easing: dbOut, fill: 'forwards' }); stream.play();
      } else stream.drop();
    }
    const pic = dbPic('#sword img'); if (!pic) return;
    const w = 93 * k, h = 36 * k; pic.style.rotate = `${angle.toFixed(1)}deg`;
    keep(dbFx({ x: a[0] - w / 2, y: a[1] - h / 2, w, h }, DBM.hold, [{ translate: '0 0', easing: M.out }, { translate: `${dx.toFixed(1)}px ${dy.toFixed(1)}px`, offset: DBM.attack / DBM.hold }, { translate: `${dx.toFixed(1)}px ${dy.toFixed(1)}px` }], {}, pic));
  }
  // A play's own show (DBM): a Special Summon's glow once its card is there, a Declare's spark on its card (on the board, in the hand
  // or on its pile). A Normal Summon, a Set or a Spell/Trap activated is only its move.
  function dbPlayEffect(note) {
    const card = note?.id != null ? findCard(note.id) : null;
    if (!card || !canSee(card)) return;
    const id = String(data(card, 'id')).replace(/["\\]/g, ''), node = shell.stage.querySelector(`.od-board .od-card[data-card-id="${id}"]`);
    if (SUMMONS.has(note.play) && note.play !== 'Normal Summon' && note.play !== 'Flip Summon') {
      if (!node || node.closest('.pile')) return;
      // Its own move ends first (DuelingBook starts the glow in the move's onComplete).
      let left = 0;
      for (const a of node.getAnimations?.() || []) { const end = Number(a.effect?.getComputedTiming?.().endTime), at = Number(a.currentTime); if (a.playState === 'running' && Number.isFinite(end) && Number.isFinite(at)) left = Math.max(left, end - at); }
      setTimeout(() => { if (node.isConnected) dbGlow(node); }, Math.min(DBM.move, Math.max(0, left)));
      return;
    }
    if (note.play !== 'Declare') return;
    dbSpark(node || cardPlace(card, id, spotOf(card)));
  }
  // An effect applied (DuelingBook's applyEffect): the shine over its card.
  function dbApplied(d) {
    if (!dbMotion() || !shownView || !d) return;
    const card = d.id != null ? findCard(d.id) : null;
    if (!card || !canSee(card)) return;
    const id = String(data(card, 'id')).replace(/["\\]/g, '');
    dbSpark(shell.stage.querySelector(`.od-board .od-card[data-card-id="${id}"],.od-hand .od-card[data-card-id="${id}"]`) || spotNode(spotOf(card)), 'shine', 0, DBM.shine);
  }
  // A Deck shuffle: its top cards jump up to 24 units sideways every 42 ms, 11 times, and square up.
  function dbShuffleDeck(cell, back) {
    const r = cell?.getBoundingClientRect?.(); if (!r?.width) return;
    const w = lastLay.cw, h = lastLay.ch, x = r.left + (r.width - w) / 2, y = r.top + (r.height - h) / 2, k = dbUnit(), total = DBM.step * DBM.steps;
    for (let n = 0; n < 3; n++) {
      const frames = Array.from({ length: DBM.steps }, (_, i) => ({ translate: `${Math.round((Math.random() * 2 - 1) * DBM.jitter * k)}px 0`, offset: i / DBM.steps, easing: M.io })).concat([{ translate: '0 0' }]);
      const node = dbFx({ x, y, w, h }, total, frames); if (node) setBg(node, back); else return;
    }
  }
  // Life Points: the number counts to its new value in 1 s (Expo.easeOut), every 42 ms; no amount flies.
  function dbLife(changes) {
    for (const { who, d } of changes) {
      const lp = shell.stage.querySelector(`.od-life .lp.${who}`), end = Number(lp?.textContent), from = end - d, S = speed();
      if (!lp || !Number.isFinite(end) || !S || reduced()) continue;
      const T = DBM.lp * S, steps = Math.max(1, Math.round(T / DBM.step));
      // From the old number; a later change of the number (another play) ends the count where it is.
      let last = from; lp.textContent = String(from);
      for (let i = 1; i <= steps; i++) setTimeout(() => {
        if (!lp.isConnected || Number(lp.textContent) !== last) return;
        const t = i / steps; last = Math.round(from + (end - from) * (t >= 1 ? 1 : 1 - 2 ** (-10 * t))); lp.textContent = String(last);
      }, i * T / steps);
    }
  }

  // ---------- Shuffles, Life Points, turns: the table moves too ----------
  const calm = () => !shownView || !lastLay?.db || reduced() || config.animations === false;
  const sideOf = p => p === G.player1 ? 'me' : p === G.player2 ? 'opp' : '';
  function shuffleDeckEffect(p) {
    const who = sideOf(p), cell = who && !calm() && spotNode(`${who}-deck`), r = cell?.getBoundingClientRect();
    if (!r?.width) return;
    if (dbMotion()) { dbShuffleDeck(cell, backOf(list(p.main_arr)[0])); return; }
    if (window.DBLiteSpace?.shuffle(cell)) return;
    const back = backOf(list(p.main_arr)[0]), w = lastLay.cw, h = lastLay.ch, x = r.left + (r.width - w) / 2, y = r.top + (r.height - h) / 2;
    doc.querySelectorAll(`.od-fxback[data-who="${who}"]`).forEach(node => node.remove());
    // A riffle: the Deck parts in two halves, their cards fall one by one onto each other, and the pile squares up.
    if (!decorated()) return;
    const n = 8, turn = who === 'opp' ? '180deg' : '0deg', total = 480;
    cell.querySelector(':scope>.od-card')?.animate?.([{ opacity: 0 }, { opacity: 0 }], { duration: total * speed() });
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1, deep = (n / 2 - Math.floor(i / 2)) * 1.4, split = `translate(${(side * w * 0.26).toFixed(1)}px,${(deep - 2).toFixed(1)}px) rotate(${side * 2.5}deg)`;
      const lift = `translate(${(side * w * 0.18).toFixed(1)}px,${(deep - h * 0.05).toFixed(1)}px) rotate(${side * 5}deg)`, rest = `translate(0px,${((n - i) * 0.7 - 4).toFixed(1)}px)`, go = 0.3 + i * 0.036;
      const node = fxNode('od-fxback', { x, y, w, h }, '#0000', [{ transform: 'translate(0px,0px)', easing: M.io }, { transform: split, offset: 0.22 }, { transform: split, offset: go, easing: M.out },
        { transform: lift, offset: go + 0.07, easing: M.in }, { transform: rest, offset: Math.min(0.9, go + 0.17) }, { transform: rest, offset: 0.93 }, { transform: 'translate(0px,0px)' }], { duration: total });
      node.dataset.who = who; node.style.rotate = turn; setBg(node, back);
    }
  }
  // ---------- A hand shuffle (user, 2026-12-02: "the shuffle puts cards in a position then moves them for no reason afterwards") ----------
  // DuelingBook's shuffleHand2 / shuffleHand take its hand to the middle in 0.25 s, then number and order it anew (updateIDs, shuffle,
  // organizeHand) and take it back. Ours has the same two halves. From DuelingBook's call the cards gather from where they are shown into
  // a stack in the middle of the fan and stay there whatever redraw comes (the stack is a pose of its own, their slide transition is off
  // meanwhile); once DuelingBook has its new order (new ids, or another order) and the view has drawn it, each card fans out from its own
  // place in the stack to its new place. No frame shows the new order before the stack, nothing pops at the end (it did: the cards came
  // back to their old places, then jumped to the new ones). Looks: DuelingBook's animations (straight, 0.25 s each way), Spellspeed's (a
  // fanned stack and a small riffle, M.t4 in all), the 3D table's (space.js shuffleHand: gather and packets, then the spread).
  const shufs = new Map(); // shufs: 'me' | 'opp' -> the shuffle shown
  const handIds = p => list(p?.hand_arr).map(c => `${keyOf(c)}:${data(c, 'id')}`).join();
  // A card's place in its fan, as placeHand (transform) and the opponent's strip (translate) write it.
  const fanAt = (node, own) => { const m = (own ? /^\s*translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/ : /^\s*(-?[\d.]+)px(?:\s+(-?[\d.]+)px)?/).exec(own ? node.style.transform : node.style.translate); return m ? [Number(m[1]), Number(m[2] || 0)] : null; };
  // Its slide off while it is shuffled: a redraw meanwhile would start a CSS transition, which wins over the animation.
  // A rule of the sheet (data-shuf), not the card's own style: a card's flight in (handArrivals) writes and clears its own list meanwhile.
  const shufMute = node => { if (!node.dataset.shuf) node.dataset.shuf = '1'; };
  const shufUnmute = node => { if (node.dataset.shuf) delete node.dataset.shuf; };
  function shufflePlan(hand) {
    if (dbMotion()) return { gather: DBM.shuffle, spread: DBM.shuffle, ease: M.io, off: 0, frames: (i, pose) => [{ ...pose(0, 0), offset: 1 }], start: (i, pose) => pose(0, 0) };
    const space = window.DBLiteSpace?.shuffleHand?.(hand);
    if (space) return space;
    if (!decorated()) return null;
    const lift = i => (i % 2 ? 1 : -1) * Math.min(14, (hand.offsetHeight || 0) * 0.12);
    return { gather: M.t4 / 2, spread: M.t4 / 2, ease: M.io, off: 1.5,
      frames: (i, pose, n) => [{ ...pose(0, 0, 0, (i - (n - 1) / 2) * 0.6), offset: 0.7 }, { ...pose(lift(i) * 0.6, lift(i) * 0.4), offset: 1 }],
      start: (i, pose) => pose(lift(i) * 0.6, lift(i) * 0.4) };
  }
  // Before DuelingBook's call: the gather, on the cards as they are shown. `ready`: the order shown is already the new one (a replay).
  function shuffleStart(p, ready = false) {
    const who = sideOf(p), hand = who && !calm() ? shell.stage.querySelector(who === 'me' ? '.od-hand' : '.od-opphand') : null;
    const nodes = hand ? [...hand.querySelectorAll(':scope>.od-card')] : [], S = speed();
    if (nodes.length < 2 || typeof nodes[0].animate !== 'function' || !S) return;
    const own = who === 'me', plan = shufflePlan(hand), at = nodes.map(node => fanAt(node, own)), w = nodes[0].offsetWidth;
    if (!plan || !w || at.some(v => !v)) return;
    const xs = at.map(v => v[0]), cx = (Math.min(...xs) + Math.max(...xs) + w) / 2, sy = at.reduce((sum, v) => sum + v[1], 0) / at.length, n = nodes.length;
    const poseAt = off => (x, y, z = 0, rz = 0, rx = 0) => {
      const px = (cx - w / 2 + off + x).toFixed(1), py = (sy + y).toFixed(1);
      return own ? { transform: `translate(${px}px,${py}px) rotate(${rz}deg)${plan.d3 ? ` translateZ(${z}px) rotateX(${rx}deg)` : ''}` } : { translate: `${px}px ${py}px${plan.d3 ? ` ${z}px` : ''}` };
    };
    // A shuffle still shown (two close together): its moves stay under the new gather, which starts where they are, and go at its spread.
    const was = shufs.get(who), prior = was && was.hand === hand ? [...was.prior, ...was.runs] : [];
    if (was) { clearTimeout(was.wait); clearTimeout(was.late); if (was.hand !== hand) for (const run of [...was.prior, ...was.runs]) try { run.cancel(); } catch {} }
    const s = { who, p, hand, plan, n, poseAt, S, ids: handIds(p), cards: new Map(), runs: [], prior, ready, end: 0 };
    shufs.set(who, s);
    // Where each card is shown now, written out (the same transform functions as the stack's), its slide included: a card that just came to
    // the hand re-placed the others, which still slide to their new slots (turning their slide off ends it there at once: seen live, the
    // cards jumped up to 86 px). Read before the slides are turned off; a redraw during the gather (your own order given up) re-places the
    // hand under it without moving its start. A card still flying in starts where its flight has it, at its size (seen live: left to its
    // flight under the gather it shot 85 px past the stack); one whose place cannot be read so (a 3D pose of a shuffle before this one)
    // starts from where its moves have it (no first keyframe).
    const shown = nodes.map(node => {
      const look = getComputedStyle(node);
      if (!own) { const m = /^\s*(-?[\d.]+)px(?:\s+(-?[\d.]+)px)?/.exec(look.translate || node.style.translate); return m ? [, m[1], m[2] || '0'] : null; }
      const t = look.transform && look.transform !== 'none' ? look.transform : node.style.transform, mx = /^matrix\(([^)]+)\)$/.exec(t);
      if (!mx) return /^translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)(?:\s*rotate\(([^)]+)\))?$/.exec(t.trim());
      const [a, b, , , e, f] = mx[1].split(',').map(Number);
      const k = Math.hypot(a, b);
      return !(k > 0.05) ? null : [, e.toFixed(2), f.toFixed(2), `${(Math.atan2(b, a) * 180 / Math.PI).toFixed(2)}deg`, Math.abs(k - 1) > 0.005 ? k.toFixed(3) : null];
    });
    nodes.forEach((node, i) => {
      const pose = poseAt((i - (n - 1) / 2) * plan.off), frames = plan.frames(i, pose, n), m = shown[i];
      s.cards.set(node, { i, pose }); shufMute(node);
      const first = !m ? [] : [{ ...(own ? { transform: `translate(${m[1]}px,${m[2]}px) rotate(${m[3] || '0deg'})${plan.d3 ? ' translateZ(0px) rotateX(0deg)' : ''}${m[4] ? ` scale(${m[4]})` : ''}` } : { translate: `${m[1]}px ${m[2]}px${plan.d3 ? ' 0px' : ''}` }), ...(plan.first ? { easing: plan.first } : {}), offset: 0 }];
      const z = node.style.zIndex || '0';
      s.runs.push(node.animate([...first, ...frames], { duration: plan.gather * S, easing: plan.ease || 'linear', fill: 'forwards' }),
        node.animate([{ zIndex: z }, { zIndex: z }], { duration: plan.gather * S, fill: 'forwards' })); // its depth too, until the spread
    });
    s.end = performance.now() + plan.gather * S; // from the gathers' own start (the reads above can take a moment)
    // DuelingBook's order never came (or it is the same): the cards go back all the same.
    s.late = setTimeout(() => { s.ready = true; shuffleSpread(s); }, plan.gather * S + 1500);
    if (ready) shuffleSpread(s);
  }
  // After DuelingBook's call and its organizeHand: its new order is there once the ids or the order changed.
  function shuffleCheck(p) {
    for (const s of shufs.values()) if (s.p === p && !s.ready && handIds(p) !== s.ids) { s.ready = true; shuffleSpread(s); }
  }
  // The spread, once the cards are stacked: DuelingBook's order drawn, then each card from its place in the stack to its own.
  function shuffleSpread(s) {
    if (shufs.get(s.who) !== s || s.spread || !s.ready) return;
    const left = s.end - performance.now();
    if (left > 4) { clearTimeout(s.wait); s.wait = setTimeout(() => shuffleSpread(s), left); return; }
    s.spread = true; clearTimeout(s.late);
    try { redraw(); } catch (error) { warn(error); }
    const hand = shell.stage.querySelector(s.who === 'me' ? '.od-hand' : '.od-opphand'), here = () => (hand === s.hand && hand.isConnected ? [...hand.querySelectorAll(':scope>.od-card')] : []);
    const pose = node => { const had = s.cards.get(node); return s.plan.start(had ? had.i : s.n - 1, had ? had.pose : s.poseAt(0)); };
    // A card that was not in the gather (it came to the hand meanwhile) waits in the stack, unseen, for the spread; one the redraw sent
    // flying in from where it was (handArrivals) flies.
    const fresh = node => !s.cards.has(node) && !node.classList.contains('arriving');
    for (const node of here()) if (fresh(node) && typeof node.animate === 'function') { shufMute(node); s.runs.push(node.animate([{ ...pose(node), opacity: 0 }, { ...pose(node), opacity: 0 }], { duration: 1000, fill: 'forwards' })); }
    // The spread from the next frame: the redraw can take a long frame (88 ms seen headless), and a spread started in it showed its first
    // frame half way out.
    const go = () => {
      if (shufs.get(s.who) !== s) return;
      const nodes = here();
      for (const run of [...s.prior, ...s.runs]) try { run.cancel(); } catch {}
      s.prior = []; s.runs = [];
      const finish = () => { if (shufs.get(s.who) !== s) return; shufs.delete(s.who); for (const node of s.cards.keys()) shufUnmute(node); for (const node of nodes) shufUnmute(node); };
      if (!nodes.length || typeof nodes[0].animate !== 'function') { finish(); return; }
      // Its end is the card's own place (no last keyframe), whatever slot a redraw gives it meanwhile; a card that was not in the gather
      // comes out of the stack, fading in.
      s.runs = nodes.map(node => {
        const had = s.cards.has(node), start = pose(node);
        if (!had && node.classList.contains('arriving')) return null;
        shufMute(node);
        return node.animate(had ? [{ ...start, offset: 0 }] : [{ ...start, opacity: 0, offset: 0 }, { opacity: 1, offset: 0.35 }], { duration: s.plan.spread * s.S, easing: s.plan.spreadEase || s.plan.ease || 'linear' });
      }).filter(Boolean);
      Promise.all(s.runs.map(run => run.finished)).then(finish, finish);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go); else go();
  }
  // A Shuffle hand play of a replay: the new order is already drawn; gathered and fanned out again.
  function shuffleHandEffect(p) { shuffleStart(p, true); }
  // The amount rises or falls from the number it changes.
  let lpShown = null;
  function lifeChange(snap) {
    const now = [snap.me?.lp, snap.opp?.lp, G.duelId], old = lpShown;
    lpShown = now;
    if (!old || old[2] !== now[2] || calm()) return [];
    return [['me', 0], ['opp', 1]].map(([who, i]) => ({ who, d: now[i] - old[i], end: now[i] })).filter(({ d }) => Number.isFinite(d) && d).map(c => ({ ...c, r: lifeBox(c.who) })).filter(({ r }) => r?.width);
  }
  // The DuelingBook look shows DuelingBook's own Life Points (the mirror's copy of #lifepoints1/2's number); ours are hidden there
  // (audit A #11: the effect measured them, 0 px wide, and dropped the change).
  const dbLifeCopy = who => { try { const o = doc.querySelector(`#lifepoints${who === 'me' ? 1 : 2} .life_txt`); return o && window.DBLiteDbMirror?.copyOf?.(o) || null; } catch { return null; } };
  function lifeBox(who) {
    if (root?.dataset.look === 'db') { const r = dbLifeCopy(who)?.getBoundingClientRect?.(); return r?.width ? r : null; }
    return shell.stage.querySelector(`.od-life .lp.${who}`)?.getBoundingClientRect();
  }
  // Its count-down, our own number exactly over the copy (its box, font and colour, read once); the copy is hidden only while it
  // counts (a class on the view, nothing written into the copy) and shows DuelingBook's final number after it.
  const lpCounts = new Map();
  function lifeCount({ who, d, end, r }) {
    const copy = dbLifeCopy(who), S = speed();
    lpCounts.get(who)?.stop();
    if (!copy || !r?.width || !S || reduced() || !Number.isFinite(end)) return;
    const cs = getComputedStyle(copy), k = copy.offsetWidth ? r.width / copy.offsetWidth : 1, num = v => (parseFloat(v) || 0) * k, node = el('div', 'od-lpcount');
    Object.assign(node.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, fontFamily: cs.fontFamily, fontWeight: cs.fontWeight, fontStyle: cs.fontStyle,
      fontSize: `${num(cs.fontSize)}px`, lineHeight: cs.lineHeight === 'normal' ? 'normal' : `${num(cs.lineHeight)}px`, letterSpacing: cs.letterSpacing === 'normal' ? 'normal' : `${num(cs.letterSpacing)}px`, color: cs.color, textAlign: cs.textAlign, textShadow: cs.textShadow });
    const from = end - d, T = (dbMotion() ? DBM.lp : 400) * S, steps = Math.max(1, Math.round(T / DBM.step)), timers = [];
    node.textContent = String(from); doc.body.append(node);
    const hidden = () => (root.dataset.lpc || '').split(' ').filter(Boolean);
    root.dataset.lpc = [...new Set([...hidden(), who])].join(' ');
    const stop = () => { timers.forEach(clearTimeout); node.remove(); if (lpCounts.get(who)?.node === node) lpCounts.delete(who); const rest = hidden().filter(w => w !== who); if (rest.length) root.dataset.lpc = rest.join(' '); else delete root.dataset.lpc; };
    for (let i = 1; i <= steps; i++) timers.push(setTimeout(() => { const t = i / steps; node.textContent = String(Math.round(from + (end - from) * (t >= 1 ? 1 : dbMotion() ? 1 - 2 ** (-10 * t) : t))); if (i === steps) timers.push(setTimeout(stop, 60)); }, i * T / steps));
    lpCounts.set(who, { node, stop });
  }
  function lifeEffect(changes) {
    if (root?.dataset.look === 'db') changes.forEach(lifeCount);
    if (dbMotion()) { if (root?.dataset.look !== 'db') dbLife(changes); return; }
    changes.forEach(({ who, d, r }) => {
      // Damage of an attack (Life Points lost within 1.5 s of it): the amount rises 18 px from the struck card (or the Life Points of a
      // direct attack) and fades in 700 ms; the Life Points count down to their new value in 12 steps over 400 ms.
      if (d < 0 && Date.now() - attacks.at < 1500) {
        const at = attacks.hit?.width ? attacks.hit : r, node = fxNode('od-fxdmg', { x: at.left + at.width / 2 - 60, y: at.top + at.height / 2 - 14, w: 120, h: 28 }, '#ff5a4a', [{ translate: '0 0', opacity: 1 }, { translate: '0 -9px', opacity: 1, offset: 0.5 }, { translate: '0 -18px', opacity: 0 }], { duration: 700, easing: M.out });
        node.textContent = signed(d);
        const lp = shell.stage.querySelector(`.od-life .lp.${who}`), end = Number(lp?.textContent), from = end - d;
        if (lp && Number.isFinite(end) && !reduced()) for (let i = 1; i <= 12; i++) setTimeout(() => { if (lp.isConnected) lp.textContent = String(i === 12 ? end : Math.round(from + (end - from) * i / 12)); }, i * 400 / 12);
        return;
      }
      const node = fxNode('od-fxlp', { x: r.left - 40, y: r.top - 6, w: r.width + 80, h: r.height + 12 }, d < 0 ? '#ff5a4a' : '#6fe39a', [{ translate: `0 ${d < 0 ? 14 : -14}px`, opacity: 0, scale: 0.8 }, { translate: `0 ${d < 0 ? 22 : -22}px`, opacity: 1, scale: 1.05, offset: 0.2 }, { translate: `0 ${d < 0 ? 38 : -38}px`, opacity: 0, scale: 1 }], { duration: M.t6, easing: M.out });
      node.textContent = signed(d);
      shell.stage.querySelector(`.od-life .lp.${who}`)?.animate?.(d < 0 ? [{ translate: '0' }, { translate: '-5px' }, { translate: '5px' }, { translate: '-3px' }, { translate: '0' }] : [{ scale: 1 }, { scale: 1.1 }, { scale: 1 }], { duration: M.t4, easing: M.io });
    });
  }
  // The turn's band over the board, as in bbd3260 (the base look the player keeps, 2026-11-26).
  function turnEffect(mine, n, name) {
    if (shownView) castTold('turn', mine ? 'me' : 'opp');
    const s = shell?.stage?.getBoundingClientRect();
    if (calm() || !s?.width || dbMotion()) return; // DuelingBook has no band (its own turn button blinks)
    const node = fxNode('od-fxturn', { x: s.left, y: s.top + s.height * 0.4, w: s.width, h: 84 }, mine ? (watching() ? '#6cb8ff' : '#ffbe3d') : '#ff7b69', [{ opacity: 0, clipPath: 'inset(0 50%)' }, { opacity: 1, clipPath: 'inset(0 0%)', offset: 0.2 }, { opacity: 1, clipPath: 'inset(0 0%)', offset: 0.75 }, { opacity: 0, clipPath: 'inset(0 50%)' }], { duration: 1300, easing: 'ease-in-out' });
    node.append(el('b', '', mine && !watching() ? 'Your turn' : `${name || 'Opponent'}'s turn`), el('span', '', `Turn ${n}`));
  }
  // No band over the board: the turn's own line between the Life Points says whose it is, in that player's colour, for a moment.
  let turnSaid = null;
  function sayTurn() {
    const t = turnSaid, mid = shell.stage.querySelector('.od-life .mid');
    if (!t || mid?.textContent !== `Turn ${t.n}` && performance.now() - t.at < 1500) return;
    turnSaid = null;
    if (calm() || !decorated() || mid?.textContent !== `Turn ${t.n}`) return;
    mid.parentElement.querySelectorAll('.od-turnsay').forEach(node => node.remove());
    const said = el('b', `od-turnsay ${t.mine ? 'me' : 'opp'}`, t.mine && !watching() ? 'Your turn' : `${t.name || 'Opponent'}'s turn`), hold = M.t2 + M.t6 + M.t2, edge = M.t2 / hold;
    said.setAttribute('aria-hidden', 'true'); mid.after(said);
    mid.animate?.([{ opacity: 1 }, { opacity: 0, offset: edge }, { opacity: 0, offset: 1 - edge }, { opacity: 1 }], { duration: hold });
    const run = said.animate?.([{ opacity: 0, scale: 1 }, { opacity: 1, scale: 1.35, offset: edge }, { opacity: 1, scale: 1, offset: edge * 2 }, { opacity: 1, offset: 1 - edge }, { opacity: 0, scale: 1 }], { duration: hold, fill: 'both' });
    if (run) run.onfinish = () => said.remove();
    setTimeout(() => said.remove(), hold + 200);
  }
  function phaseEffect() {
    if (shownView) window.DBLiteCue?.('phase');
    if (calm()) return;
    if (decorated() && !dbMotion()) shell.stage.querySelector('.od-medal')?.animate?.([{ scale: 1 }, { scale: 1.1 }, { scale: 1 }], { duration: M.t3, easing: M.out });
  }
  // The turn that ended, in one line (its effects when opened): the Watcher's, where recap lines are on.
  function recapLine(turn) {
    if (REPLAY || !shownView || ask(() => window.DBLiteCast?.get?.().recap, false) !== true) return;
    try {
      window.DBLiteWatch?.refresh?.();
      const r = window.DBLiteWatch?.recap?.(turn);
      if (r?.text) pushEntry({ type: 'recap', who: 'sys', text: r.text, list: list(r.list).map(u => ({ name: u.name, n: u.n, part: u.part, tier: u.tier })) });
    } catch (error) { warn(error); }
  }
  function trackTurn(w = G) {
    if (!inDuel() && !screenOf(w)) return;
    if (w.duelId !== lastDuelId) {
      if (lastDuelId !== NONE) { resetLog(); liveBanished = new WeakMap(); }
      lastDuelId = w.duelId; liveGame = 1;
      restoreLog(w.duelId);
    }
    if (!inDuel()) { lastTurnSeen = null; lastPhaseSeen = null; return; } // the next game starts at turn 1 again
    const n = turnNumber(w);
    if (n > 0 && n !== lastTurnSeen) {
      if (lastTurnSeen != null) turnEffect(isMyTurn(w), n, w.turn_player?.username);
      if (lastTurnSeen != null) recapLine(lastTurnSeen);
      lastTurnSeen = n; lastPhaseSeen = null;
      fxMark('Start turn');
      pushEntry({ type: 'turn', n, name: typeof w.turn_player?.username === 'string' ? w.turn_player.username : '', who: isMyTurn(w) ? 'me' : 'opp' });
    }
    const ph = typeof w.currentPhase === 'string' ? w.currentPhase : '';
    if (ph && ph !== lastPhaseSeen) { lastPhaseSeen = ph; fxMark(`Enter ${ph}`); pushEntry({ type: 'phase', phase: ph }); phaseEffect(); }
  }
  // DuelingBook's own line for a Life Points change is folded into the structured entry of that change.
  function lpAmountOf(text) { const m = /\b(gained|lost)\s+([\d,]+)/i.exec(text); return m ? Number(m[2].replace(/,/g, '')) : 0; }
  // DuelingBook's own system lines, read from its chat box as they appear (its addLine is read-only since 2026-11-25):
  // <span style="color"><b>line</b></span>, against a player's message <span><b><font>Name: </font></b>...
  let lineBox = null, lineWatch = null;
  function watchLines() {
    const box = doc.querySelector('#duel .cout_txt');
    if (!box || box === lineBox || typeof MutationObserver !== 'function') return;
    lineWatch?.disconnect(); lineBox = box;
    lineWatch = new MutationObserver(list => {
      if (window.conceal) return;
      for (const m of list) for (const node of m.addedNodes) {
        if (node.nodeName !== 'SPAN' || node.children.length !== 1 || node.firstElementChild.nodeName !== 'B' || !node.style.color || node.querySelector('font')) continue;
        const line = node.textContent.trim();
        try { if (line && !/^Declared /.test(line)) addSystem(line); } catch (error) { warn(error); } // a declaration is in the log already
      }
    });
    lineWatch.observe(box, { childList: true, subtree: true });
  }
  function addSystem(text) {
    // A declaration comes as { line, username }; its play is already in the log.
    const own = text && typeof text === 'object';
    const line = plain(own ? text.line : text).trim();
    if (!line || (own && pendingNotes.some(item => item.play === 'Declare'))) return;
    const amount = lpAmountOf(line);
    if (amount) {
      const note = pendingNotes.find(item => item.play === 'Life points' && !item.merged && Math.abs(item.amount) === amount);
      if (note) { note.merged = true; return; }
      if (entries.slice(-6).some(e => e.type === 'lp' && Math.abs(e.amount) === amount && Date.now() - e.at < 4000 && !e.merged && (e.merged = true))) return;
    }
    pushEntry({ type: 'sys', who: 'sys', text: line });
  }
  // The die and the coin, on our board (DuelingBook's roll on its hidden stage): they land on the server's result.
  function throwNode(cls, p, text, stay = false, on = null) {
    if (!shownView || !shell?.stage || reduced()) return null;
    shell.stage.querySelectorAll('.od-throw').forEach(old => old.remove());
    const node = el('div', `od-throw ${cls}`), say = el('b', 'say', text);
    node.style.setProperty('--from', p === G.player2 ? '-34vh' : '34vh');
    const cell = on || shell.stage.querySelector('.od-board :is(.od-tools,[data-act="empty"])') || ['me-ll', 'me-lr'].map(spotNode).find(n => n && !n.querySelector('.od-card')), r = cell?.getBoundingClientRect(), s = shell.stage.getBoundingClientRect();
    if (r?.width) { node.style.left = `${Math.round(r.left - s.left + r.width / 2)}px`; node.style.top = `${Math.round(r.top - s.top + r.height / 2)}px`; node.classList.add('seated'); }
    if (on) node.classList.add('intool');
    node.append(say); shell.stage.append(node);
    // A die goes after 3 s; a coin is shown by its tool once it lands (flipCoin).
    if (stay) node.classList.add('stay'); else setTimeout(() => node.remove(), 3400);
    return node;
  }
  const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const SIDES = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
  function rollDie(p, d) {
    const n = Number(d?.result);
    if (!SIDES[n]) return;
    const node = throwNode('die', p, `${p?.username || 'Die'}: ${n}`);
    if (!node || window.DBLiteSpace?.roll('die', n, p !== G.player2)) return;
    const hop = el('div', 'hop'), cube = el('div', 'cube');
    for (const side of [1, 2, 3, 4, 5, 6]) { const face = el('div', `side s${side}`); for (let i = 0; i < 9; i++) face.append(el('i', PIPS[side].includes(i) ? 'pip' : '')); cube.append(face); }
    hop.append(cube); node.prepend(hop);
    const [x, y] = SIDES[n];
    cube.animate?.([{ transform: `rotateX(${x + 900}deg) rotateY(${y - 1080}deg)` }, { transform: `rotateX(${x}deg) rotateY(${y}deg)` }], { duration: M.t6, easing: M.out, fill: 'both' });
    cube.style.transform = `rotateX(${x}deg) rotateY(${y}deg)`;
  }
  // The coin (polish #5): on the 3D table DBLiteSpace takes the toss whole (no coin of ours over it). In 2D it flips in the coin tool's
  // own slot, small (.44 of a card's width), and the tool *is* the resting coin then, H or T on it, until the next toss; its line
  // (11 px, no border) shows 2.4 s, then on hover. Watching (no tools): the flip only.
  let coinRest = null;
  function flipCoin(p, d) {
    const side = String(d?.result || '').toLowerCase();
    if (side !== 'heads' && side !== 'tails') return;
    if (shownView && window.DBLiteSpace?.roll?.('coin', side, p !== G.player2)) return;
    const tool = shell?.stage.querySelector('.od-tools [data-act="coin"]'), said = `${p?.username || 'Coin'}: ${side}`;
    coinRest = { side, said, at: Date.now() };
    const node = throwNode('coin', p, said, true, tool);
    if (!node) { lastSig = ''; schedule(); return; }
    const coin = el('div', 'disc');
    for (const key of ['heads', 'tails']) { const face = el('div', `f ${key}`), src = doc.querySelector(`#coin .${key}`)?.getAttribute('src') || `${IMG}coin_${key}.webp`; if (!setBg(face, /blank\./.test(src) ? `${IMG}coin_${key}.webp` : src)) face.textContent = key[0].toUpperCase(); coin.append(face); }
    node.prepend(coin);
    const end = side === 'tails' ? 180 : 0;
    coin.animate?.([{ transform: `rotateX(${end + 1800}deg)` }, { transform: `rotateX(${end}deg)` }], { duration: M.t6, easing: M.out, fill: 'both' });
    coin.style.transform = `rotateX(${end}deg)`;
    // Landed: the tool shows it.
    setTimeout(() => { node.remove(); lastSig = ''; schedule(); }, M.t6 + 60);
    // Like the die: the small coin goes after ~3.3 s and the tool is the plain coin again; the result stays in the duel log.
    const at = coinRest.at; setTimeout(() => { if (coinRest?.at === at) { coinRest = null; lastSig = ''; schedule(); } }, 3300);
  }
  function addWatchChat(d) {
    const name = typeof d?.username === 'string' ? d.username : '', text = plain(d?.message).trim();
    if (text && !list(window.blocked_arr).includes(name)) pushEntry({ type: 'chat', who: 'watch', name, text });
  }
  function addChat(d) {
    if (!d || typeof d !== 'object') return;
    const text = plain(d.message).trim();
    if (!text) return;
    pushEntry({ type: 'chat', who: whoOf(d.username) || 'sys', name: typeof d.username === 'string' ? d.username : '', text });
  }
  // The chat input sends through DuelingBook's own duelMessage(): its input is filled, then the function is called.
  function sendChat(text) {
    const value = String(text ?? '').trim();
    if (!value) return false;
    if (watching()) {
      const box = doc.querySelector('#watch_chat .cin_txt');
      if (!box || window.replay || typeof window.watcherMessage !== 'function') { toast('Chat is not available here.'); return false; }
      if (window.locked) { toast('One message at a time: try again in a moment.'); return false; }
      box.value = value;
      try { window.watcherMessage(); } catch (error) { warn(error); }
      return true;
    }
    const input = doc.querySelector('#duel .cin_txt');
    if (!input || typeof window.duelMessage !== 'function') { toast('Chat is not available here.'); return false; }
    input.value = value;
    try { window.duelMessage(); } catch (error) { warn(error); }
    return true;
  }
  function setFilter(key) {
    logFilter = key; shell.log.dataset.filter = key;
    for (const b of shell.log.querySelectorAll('.od-tab[data-filter]')) b.classList.toggle('on', b.dataset.filter === key);
    scrollLog();
  }
  function buildLog() {
    const log = shell.log; log.dataset.filter = logFilter;
    const head = el('div', 'od-log-head'); head.append(el('span', 'od-log-title', 'Duel log'), timeSwitch());
    for (const [key, label] of [['plays', 'Plays'], ['all', 'All'], ['chat', 'Chat']]) {
      const b = btn(label, () => setFilter(key), `od-tab${key === logFilter ? ' on' : ''}`); b.dataset.filter = key; head.append(b);
    }
    const close = btn('Close', () => root.classList.remove('log-open'), 'od-btn od-log-close'); head.append(close);
    const body = el('div', 'od-log-body');
    shell.list = el('div', 'od-log-list');
    shell.newer = btn('New \u2193', () => scrollLog(), 'od-new'); shell.newer.hidden = true;
    shell.list.addEventListener('scroll', () => { if (RP || scrollDue & 1 && shell.list.scrollTop >= logTop - 1) return; /* lines came since: not the player scrolling up */ follow = nearBottom(shell.list); if (follow) shell.newer.hidden = true; });
    // Hovering an entry outlines its card on the board while it is still there; a click shows it in the inspector.
    shell.list.addEventListener('mouseover', event => {
      const id = event.target.closest?.('.od-e[data-card-id]')?.dataset.cardId;
      root.querySelectorAll('.od-card.linked').forEach(node => node.classList.remove('linked'));
      const told = id && findCard(id);
      if (told && lastLay?.mode === 'wide' && canSee(told)) inspectCard(told, false);
      if (id) root.querySelectorAll(`.od-stage .od-card[data-card-id="${id.replace(/["\\]/g, '')}"]`).forEach(node => node.classList.add('linked'));
    });
    shell.list.addEventListener('mouseleave', () => root.querySelectorAll('.od-card.linked').forEach(node => node.classList.remove('linked')));
    shell.list.addEventListener('click', event => {
      const replayLine = RP && event.target.closest?.('.od-go[data-pos]');
      if (replayLine?.parentNode === shell.list) { event.stopPropagation(); playReplay(false); seekReplay(Number(replayLine.dataset.pos), false); return; }
      const id = event.target.closest?.('.od-e[data-card-id]')?.dataset.cardId, card = id && findCard(id);
      if (!card || !canSee(card)) return;
      inspectCard(card);
      if (phoneMode()) { root.classList.remove('log-open'); showInspector(null); } else if (lastLay?.mode === 'compact') showInspector(event.target.closest('.od-e'));
    });
    body.append(shell.list, shell.newer);
    // A one-line textarea, not an input: seen live (2026-11-24), the page's own input styling rewrites every text input
    // it finds (inline width:0 plus a hidden proxy div), which left the field invisible.
    const form = el('form', 'od-chat'), input = el('textarea');
    input.rows = 1; input.placeholder = 'Message'; input.maxLength = 500; input.autocomplete = 'off'; input.spellcheck = true; input.setAttribute('aria-label', 'Duel chat');
    input.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Escape') input.blur();
      if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true })); }
    });
    form.addEventListener('submit', event => { event.preventDefault(); if (sendChat(input.value)) input.value = ''; });
    const send = el('button', 'od-btn', 'Send'); send.type = 'submit';
    const fast = btn('', () => quickChat(fast), 'od-btn od-quickchat'); fast.type = 'button'; fast.title = 'Quick chat'; fast.setAttribute('aria-label', 'Quick chat'); fast.append(icon('log'));
    form.append(input, fast, send);
    shell.input = input;
    // The chat has its own place above the message box: it never scrolls away with the plays.
    shell.talk = el('div', 'od-talk'); shell.talk.setAttribute('aria-live', 'polite');
    shell.typing = el('div', 'od-typing'); shell.typing.hidden = true;
    log.append(socialStrip(), head, body, shell.talk, shell.typing, form);
    for (const e of entries) appendEntry(e);
  }

  // ---------- Effects: one WebGL canvas over the stage (raw WebGL 1, no library) ----------
  // Ambient motes on the themed tables, a burst where a card lands, a trail along an attack. Nothing runs while this
  // view is hidden, the page is hidden or reduced motion is asked for; without WebGL every call does nothing.
  const AMBER = '#d6a23e', BRICK = '#bd5a4c', COOL = '#cfd8e0';
  const fx = (() => {
    const VERT = 'attribute vec2 a_pos;attribute float a_size;attribute vec4 a_col;uniform vec2 u_res;varying vec4 v_col;' +
      'void main(){vec2 c=a_pos/u_res*2.0-1.0;gl_Position=vec4(c.x,-c.y,0.0,1.0);gl_PointSize=a_size;v_col=a_col;}';
    const FRAG = 'precision mediump float;varying vec4 v_col;void main(){float d=length(gl_PointCoord-vec2(0.5));' +
      'float a=(1.0-smoothstep(0.0,0.5,d))*v_col.a;gl_FragColor=vec4(v_col.rgb*a,a);}';
    const STRIDE = 7, MAX = 1200;
    const rgb = c => /^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255) : [0.84, 0.64, 0.24];
    const TINT = { amber: rgb(AMBER), brick: rgb(BRICK), cool: rgb(COOL) };
    const clockNow = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
    const state = { ok: false, bursts: 0, trails: 0, running: false };
    const verts = new Float32Array(MAX * STRIDE);
    let canvas = null, gl = null, loc = null, frame = 0, last = 0, dpr = 1, W = 0, H = 0, motes = [], parts = [];
    let losses = 0;
    function init() {
      if (canvas || losses >= 3) return;
      canvas = el('canvas', 'od-fx'); canvas.setAttribute('aria-hidden', 'true');
      // No WebGL (JSDOM, a blocked GPU): stay off.
      if (typeof window.WebGLRenderingContext === 'undefined') return;
      const opts = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false };
      try { gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts) || null; } catch { gl = null; }
      if (!gl) return;
      try {
        const shader = (type, text) => {
          const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s);
          if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
          return s;
        };
        const prog = gl.createProgram();
        gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link');
        gl.useProgram(prog);
        loc = { pos: gl.getAttribLocation(prog, 'a_pos'), size: gl.getAttribLocation(prog, 'a_size'), col: gl.getAttribLocation(prog, 'a_col'),
          res: gl.getUniformLocation(prog, 'u_res') };
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, verts.byteLength, gl.DYNAMIC_DRAW);
        const bytes = 4 * STRIDE;
        gl.enableVertexAttribArray(loc.pos); gl.vertexAttribPointer(loc.pos, 2, gl.FLOAT, false, bytes, 0);
        gl.enableVertexAttribArray(loc.size); gl.vertexAttribPointer(loc.size, 1, gl.FLOAT, false, bytes, 8);
        gl.enableVertexAttribArray(loc.col); gl.vertexAttribPointer(loc.col, 4, gl.FLOAT, false, bytes, 12);
        // Premultiplied colour, added onto what is there.
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.clearColor(0, 0, 0, 0);
        state.ok = true;
      } catch (error) { warn(error); gl = null; return; }
      // A lost context paints its canvas white with a broken-picture mark over the whole stage (the "white stage" of the player
      // reports; reproduced 2026-11-26: Chrome took the context back while another page's GPU work ran). The canvas goes at once and a
      // new one is made at the next redraw; after three losses the motes stay off.
      canvas.addEventListener('webglcontextlost', () => { stop(); state.ok = false; const lostCanvas = canvas; canvas = null; gl = null; lostCanvas?.remove(); losses++; });
    }
    // Spellspeed's animations switch too (review #17: the motes ran every frame with it off).
    const active = () => state.ok && shownView && !doc.hidden && !reduced() && config.animations !== false;
    const ambient = () => table !== 'plain';
    function clear() { if (state.ok && gl) { try { gl.clear(gl.COLOR_BUFFER_BIT); } catch {} } }
    function stop() {
      if (frame) { try { cancelAnimationFrame(frame); } catch {} }
      frame = 0; last = 0; state.running = false; parts = []; clear();
    }
    // The loop only runs with a working context (the test fixture's requestAnimationFrame is synchronous).
    function wake() {
      if (frame || !active()) return;
      if (!ambient() && !parts.length) { clear(); return; }
      state.running = true;
      frame = requestAnimationFrame(step) || 0;
    }
    function attach(stage) {
      init();
      if (!state.ok || !stage) return;
      if (canvas.parentNode !== stage) stage.append(canvas); // the stage is rebuilt on every redraw
      wake();
    }
    function seed() {
      motes = Array.from({ length: 50 }, (_, i) => ({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 10, vy: (Math.random() - 0.5) * 7,
        size: 3 + Math.random() * 6, a: 0.05 + Math.random() * 0.11, phase: Math.random() * 6.283, cool: i % 8 === 0 }));
    }
    function fit() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth || 0, h = canvas.clientHeight || 0, bw = Math.max(1, Math.round(w * dpr)), bh = Math.max(1, Math.round(h * dpr));
      if (w !== W || h !== H || canvas.width !== bw || canvas.height !== bh) { W = w; H = h; canvas.width = bw; canvas.height = bh; seed(); }
      gl.viewport(0, 0, bw, bh);
    }
    function step() {
      frame = 0;
      if (!active()) { stop(); return; }
      const now = clockNow(), dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
      last = now;
      fit();
      let n = 0;
      const put = (x, y, size, c, a) => {
        if (n >= MAX) return;
        const o = n++ * STRIDE;
        verts[o] = x; verts[o + 1] = y; verts[o + 2] = size * dpr; verts[o + 3] = c[0]; verts[o + 4] = c[1]; verts[o + 5] = c[2]; verts[o + 6] = a;
      };
      if (ambient()) for (const m of motes) {
        m.x += m.vx * dt; m.y += m.vy * dt;
        if (m.x < -10) m.x += W + 20; else if (m.x > W + 10) m.x -= W + 20;
        if (m.y < -10) m.y += H + 20; else if (m.y > H + 10) m.y -= H + 20;
        // Amber on your half, brick on the opponent's, a few cool white.
        put(m.x, m.y, m.size, m.cool ? TINT.cool : m.y > H / 2 ? TINT.amber : TINT.brick, m.a * (0.75 + 0.25 * Math.sin(now / 1100 + m.phase)));
      }
      const alive = [];
      for (const p of parts) {
        const age = now - p.born;
        if (age < 0) { alive.push(p); continue; } // a trail particle not born yet
        const k = age / p.life;
        if (k >= 1) continue;
        alive.push(p);
        const s = (age / 1000) * (1 - 0.5 * k);
        put(p.x + p.vx * s, p.y + p.vy * s, p.size * (1 - 0.45 * k), p.c, p.a * Math.pow(1 - k, 1.5));
      }
      parts = alive;
      gl.uniform2f(loc.res, W || 1, H || 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (n) { gl.bufferSubData(gl.ARRAY_BUFFER, 0, verts.subarray(0, n * STRIDE)); gl.drawArrays(gl.POINTS, 0, n); }
      if (ambient() || parts.length) frame = requestAnimationFrame(step) || 0;
      else state.running = false;
    }
    function local(x, y) { const r = canvas.getBoundingClientRect(); return [x - r.left, y - r.top]; }
    function trim() { if (parts.length > MAX - 80) parts.splice(0, parts.length - (MAX - 80)); }
    // 36 particles radiating from a point (client pixels), fading over about 650 ms.
    function burst(x, y, colour = AMBER) {
      if (!active() || !Number.isFinite(x) || !Number.isFinite(y)) return false;
      const [lx, ly] = local(x, y), now = clockNow(), c = rgb(colour);
      for (let i = 0; i < 36; i++) {
        const angle = (i / 36) * 6.283 + Math.random() * 0.3, speed = 70 + Math.random() * 170;
        parts.push({ x: lx, y: ly, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, born: now, life: 650 * (0.7 + Math.random() * 0.3),
          size: 4 + Math.random() * 5, c, a: 0.9 });
      }
      trim(); state.bursts++; wake();
      return true;
    }
    // Particles streaming from one point to another over about 450 ms.
    function trail(x1, y1, x2, y2, colour = AMBER) {
      if (!active() || ![x1, y1, x2, y2].every(Number.isFinite)) return false;
      // A streak that runs from attacker to target in ~0.3 s and fades over ~0.5 s: seen live (2026-11-24), the first
      // version (48 motes of 3-7 px living 0.19 s) was over before the eye found it.
      // A wide glow in the player's colour with a near-white core (the shader's soft disc shows about half a mote's size).
      const [ax, ay] = local(x1, y1), [bx, by] = local(x2, y2), now = clockNow(), c = rgb(colour), count = 72;
      const core = c.map(v => v + (1 - v) * 0.6);
      for (let i = 0; i < count; i++) {
        const k = i / (count - 1), x = ax + (bx - ax) * k, y = ay + (by - ay) * k, born = now + k * 300;
        parts.push({ x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 6, vx: (Math.random() - 0.5) * 24, vy: (Math.random() - 0.5) * 24,
          born, life: 520, size: 16 + Math.random() * 8, c, a: 0.55 });
        if (i % 2 === 0) parts.push({ x, y, vx: 0, vy: 0, born, life: 380, size: 7, c: core, a: 0.9 });
      }
      trim(); state.trails++; wake();
      return true;
    }
    const api = { burst, trail };
    for (const key of ['ok', 'bursts', 'trails', 'running']) Object.defineProperty(api, key, { get: () => state[key], enumerable: true });
    return { attach, wake, stop, burst, trail, api };
  })();
  const centreOf = node => { const r = node?.getBoundingClientRect?.(); return r?.width ? [r.left + r.width / 2, r.top + r.height / 2] : null; };
  // The cell of a zone as the log locates it (M1-M5, S1-S5); the Extra Monster Zones have no side there and are skipped.
  function zoneNode(at) {
    const m = /^([MS])([1-5])$/.exec(at?.zone || '');
    return m && shell ? shell.stage.querySelector(`[data-spot="${at.who}-${m[1].toLowerCase()}${m[2]}"]`) : null;
  }
  // An attack echo resolved: a trail from the attacker to its target.
  function attackTrail(note) {
    if (!shell || !note) return;
    attacks.began = Date.now();
    const safe = value => value != null ? String(value).replace(/["\\]/g, '') : '';
    const onBoard = value => { const v = safe(value); return v ? shell.stage.querySelector(`.od-board .od-card[data-card-id="${v}"]`) : null; };
    const direct = note.play === 'Attack directly';
    const fromNode = onBoard(note.id) || zoneNode(note.from), toNode = direct ? shell.stage.querySelector(`[data-spot="${note.who === 'opp' ? 'me' : 'opp'}-hand"]`) : onBoard(note.target?.id) || zoneNode(note.target?.at);
    const striker = note.id != null ? findCard(note.id) : null, struck = direct ? null : note.target?.id != null ? findCard(note.target.id) : null;
    // DuelingBook's animations: its sword and stream, no lunge (DBM).
    if (dbMotion()) { if (shownView && !reduced() && config.animations !== false) { stopAttack(); dbAttack(fromNode, toNode, direct, note.who === 'opp'); } return; }
    // A direct attack runs to the defending player's Life Points; a target is found by card id (any zone, Extra Monster Zones
    // too), then by its zone cell.
    const lp = direct ? shell.stage.querySelector(`.od-life .lp.${note.who === 'opp' ? 'me' : 'opp'}`) : null;
    // Where the card lunges and at what pace, worked out once (not on the 3D table, which strikes by itself, nor on a phone): a
    // monster's figure (cast.js) leads its card on that same way (seen live 2026-11-28: in Spellspeed's 2D look the figure went for
    // the opponent's hand, 18 % of the way, while its card lunged 62 % of the way to the Life Points).
    const flat = !root.dataset.space && !!lastLay?.db, S = flat && shownView && !reduced() && config.animations !== false && decorated() ? speed() : 0;
    const from = S ? centreOf(fromNode) : null, to = S ? centreOf(lp) || centreOf(toNode) : null;
    const calmShow = ask(() => window.DBLiteCast?.get?.().show, 'calm') === 'calm', reach = calmShow ? 0.4 : 0.62, T = 80 + 200 + 260;
    const strike = from && to ? { x: (to[0] - from[0]) * reach, y: (to[1] - from[1]) * reach, lift: 80 * S, at: (80 + 200) * S, T: T * S } : null;
    const by = actorInfo(striker, note.play), at = actorInfo(struck), aim = !toNode || direct || at?.name ? (direct && flat && lp) || toNode : castSpot(toNode, at?.zone || (note.target?.at ? zoneNode(note.target.at)?.dataset.spot : ''));
    castTold('attack', castNode(fromNode, by), aim, { ...(by || { player: note.who || '', kind: note.play }), direct, target: at, ...(strike ? { strike } : {}) });
    window.DBLiteSpace?.attack(fromNode, toNode, note.who !== 'opp');
    if (!strike) return;
    const colour = note.who === 'opp' ? '#ff6648' : '#ffbf45', dx = to[0] - from[0], dy = to[1] - from[1], hit = strike.at;
    attacks.at = Date.now();
    // The attacker lifts, lunges most of the way, strikes and goes back to its own cell (a translate from where it is drawn, so its
    // real cell at that moment); a new play snaps it home (playNoted).
    if (fromNode?.matches('.od-card')) {
      attacks.lunge?.cancel();
      attacks.lunge = fromNode.animate?.([{ translate: '0 0', scale: '1', easing: M.out }, { translate: '0 0', scale: '1.06', offset: 80 / T, easing: M.in },
        { translate: `${(dx * reach).toFixed(1)}px ${(dy * reach).toFixed(1)}px`, scale: '1.06', offset: 280 / T, easing: M.out }, { translate: '0 0', scale: '1' }], { duration: T * S, composite: 'add' }) || null;
    }
    // Where its damage will show: the struck card, or the Life Points of a direct attack (lifeEffect).
    attacks.hit = (direct ? lp : toNode)?.getBoundingClientRect() || null;
    const runs = attacks.runs, keep = run => { if (run) runs.push(run); return run; };
    if (direct) { keep(lp?.animate?.([{ scale: '1' }, { scale: '1.1', offset: 0.4 }, { scale: '1' }], { duration: M.t3 * S, delay: hit, easing: M.out })); return; }
    // The target is pushed 6 px along the strike and back; one stroke of ink crosses it (Calm too: ink is Calm's own vocabulary).
    const far = Math.hypot(dx, dy) || 1, ux = dx / far, uy = dy / far;
    if (toNode?.matches('.od-card')) keep(toNode.animate?.([{ translate: '0 0', easing: M.out }, { translate: `${(ux * 6).toFixed(1)}px ${(uy * 6).toFixed(1)}px`, offset: 0.35, easing: M.io }, { translate: '0 0' }], { duration: 180 * S, delay: hit, composite: 'add' }));
    if (toNode) keep(slash(toNode, colour, S, hit));
  }
  // One stroke of ink across the target, drawn in 110 ms, gone in 280 ms. Returns how to take it away at once.
  function slash(target, colour, S, delay) {
    const r = target.getBoundingClientRect(); if (!r.width) return null;
    const NS = 'http://www.w3.org/2000/svg', svg = doc.createElementNS(NS, 'svg'), diag = Math.hypot(r.width, r.height), len = diag * 1.15, k = len / diag / 2, cx = r.width / 2, cy = r.height / 2;
    svg.setAttribute('class', 'od-slash'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('viewBox', `0 0 ${Math.round(r.width)} ${Math.round(r.height)}`);
    Object.assign(svg.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    // Two strokes on one path, 3 px and 1 px, 1.15 times the card's diagonal, from its lower left to its upper right.
    const tint = window.DBLiteLooks?.tint?.(colour) || colour, at = [cx - r.width * k, cy + r.height * k, cx + r.width * k, cy - r.height * k];
    const lines = [[3, tint, 0.9], [1, '#fff6e0', 0.95]].map(([w, c, o]) => {
      const line = doc.createElementNS(NS, 'line');
      ['x1', 'y1', 'x2', 'y2'].forEach((key, n) => line.setAttribute(key, at[n].toFixed(1)));
      for (const [key, v] of [['stroke', c], ['stroke-width', String(w)], ['stroke-opacity', String(o)], ['stroke-linecap', 'round'], ['stroke-dasharray', len.toFixed(1)], ['stroke-dashoffset', len.toFixed(1)]]) line.setAttribute(key, v);
      svg.append(line); return line;
    });
    doc.body.append(svg);
    // Drawn in 120 ms, held 60, faded in 240.
    const drawn = lines.map(line => line.animate?.([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 120 * S, delay, fill: 'forwards', easing: M.out }));
    const fade = svg.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 240 * S, delay: delay + 180 * S, fill: 'forwards' });
    if (fade) fade.onfinish = () => svg.remove();
    const gone = setTimeout(() => svg.remove(), delay + 420 * S + 200);
    return { cancel() { clearTimeout(gone); for (const run of [...drawn, fade]) { try { run?.cancel(); } catch {} } svg.remove(); } };
  }

  // ---------- Motion: FLIP between renders, keyed by card id (with prev_ids) ----------
  // ---------- A card you sent stays under your hand until DuelingBook moved it ----------
  // The server takes 0.2-0.5 s, and an add to the hand leaves the card in no pile for another 0.6 s: a copy of it waits at the
  // place it goes to, its old place is hidden, and the real card takes over from there. No answer in 4 s: it goes back.
  const carried = new Map();
  let dropRect = null, dropAt = null;
  const emzOf = card => same(G.linkLeft, card) ? 'll' : 'lr';
  const placeOf = card => { const at = locate(card); return at ? `${at.who}:${at.zone === 'EMZ' ? emzOf(card) : at.zone}` : ''; };
  const spotOf = card => {
    const at = locate(card);
    if (!at) return '';
    const pile = { Hand: 'hand', Deck: 'deck', 'Extra Deck': 'extra', GY: 'grave', Banished: 'banished' }[at.zone];
    return `${at.who}-${pile || (at.zone === 'Field' ? 'f' : at.zone === 'EMZ' ? emzOf(card) : at.zone.toLowerCase())}`;
  };
  const spotNode = key => shell.stage.querySelector(`[data-spot="${key}"]`);
  const flyLater = new Map(); // card element -> a flight waiting for its picture (cancelled with the carry)
  function dropCarry(node, back = false) {
    flyLater.delete(node);
    const c = carried.get(node);
    if (!c) return;
    carried.delete(node);
    unturn(c.ghost); // turned over on its way to the Extra Deck: its face again, wherever it goes now
    // The face it carried goes back to its card, if that card is still there without one (a card that arrived took it already).
    const home = () => { if (c.face?.parentElement === c.ghost && c.home?.isConnected && !c.home.querySelector(':scope>.face')) { if (c.scale) styled(c.face, '--s', c.scale); c.home.prepend(c.face); } };
    const strip = shell?.stage?.querySelector('.od-hand');
    if (strip && lastLay?.db) { markSent(); placeHand(strip, lastLay); }
    if (back && c.start && typeof c.ghost.animate === 'function') {
      const g = c.ghost.getBoundingClientRect();
      if (c.ghost.parentElement !== doc.body) { for (const a of c.ghost.getAnimations?.() || []) a.cancel(); Object.assign(c.ghost.style, { left: `${g.left}px`, top: `${g.top}px`, width: `${g.width}px`, height: `${g.height}px`, transform: 'none' }); doc.body.append(c.ghost); }
      c.ghost.animate([{ translate: '0 0' }, { translate: `${c.start.left - g.left}px ${c.start.top - g.top}px`, opacity: 0.4 }], { duration: M.t2, easing: M.in, fill: 'forwards' }).onfinish = () => { home(); c.ghost.remove(); };
      setTimeout(() => { home(); c.ghost.remove(); }, 400);
    } else { home(); c.ghost.remove(); }
  }
  function carry(card, key, play = '') {
    if (!lastLay?.db || reduced() || !card?.[0] || !shownView) return;
    const to = spotNode(key)?.getBoundingClientRect(), id = String(data(card, 'id')).replace(/["\\]/g, '');
    const shown = [...root.querySelectorAll(`.od-card[data-card-id="${id}"]`)].at(-1), dropped = !!dropRect && Date.now() - dropRect.at < 60000 && dropRect.id === id, r = dropped ? dropRect.r : shown?.getBoundingClientRect();
    const turned = dropped && dropRect.down === true; // dragged over its pile, it turned over there (dragTurn)
    dropRect = null;
    if (!to?.width || !r?.width || !canSee(card)) return;
    const waiting = carried.get(card[0]);
    if (waiting?.wheel && placeOf(card) === waiting.from) {
      // The copy is already at the wheel's destination, including when space.js is holding it.
      if (downInto(play, key)) turnDown(waiting.ghost, card, 0);
      waiting.wheel = false; waiting.until = Date.now() + 4000; return;
    }
    dropCarry(card[0]);
    const hand = key === 'me-hand', w = hand ? lastLay.handW : lastLay.cw, h = Math.round(w * RATIO), ghost = el('div', 'dblite-own-ghost sent');
    // The card's own face goes with it, its pictures drawn already (a fresh copy of DuelingBook's front flew blank for a frame:
    // seen live, Calm, Normal Summon); it comes back to its card if the card stays.
    const own = settled(shown?.querySelector(':scope>.face:not(.loading)') || null), ownScale = own ? styles.get(own)?.get('--s') : null;
    // Dropped from a drag, the card's own face not ready: the dragged copy's face, on screen until the release (its pictures are there),
    // rather than a new copy waiting for them with nothing shown (trial 2, 2026-11-28: the dragged copy is gone by then).
    const dragged = !own && dropped ? faceCopy({ id: data(card, 'id') }, w, 'ghost') : null;
    const face = own || (dragged && !dragged.classList.contains('loading') && !latePics(dragged).length ? dragged : null) || faceCopy({ id: data(card, 'id') }, w, 'carry');
    // Its place in the hand: only where it was dropped (a menu's To hand goes where DuelingBook puts it: your hand shows its order).
    const handAt = hand && dropped ? dropAt ?? handIndexAt(r.left + r.width / 2) : null;
    dropAt = null;
    // A picture not decoded yet (a list just opened): the card waits for it, 120 ms at most, before it leaves, so it never flies
    // or lands as a blank plate (seen live: S:P Little Knight from the Extra Deck).
    const late = face ? latePics(face) : [];
    if (late.length) {
      const from = placeOf(card), token = {}; flyLater.set(card[0], token);
      Promise.race([Promise.all(late.map(img => decodeOff(img.getAttribute('src')).then(() => img.decode?.()).catch(() => {}))), new Promise(done => setTimeout(done, 120))])
        .then(() => { if (flyLater.get(card[0]) !== token) return; flyLater.delete(card[0]); if (shownView && placeOf(card) === from && !carried.has(card[0])) fly(); });
      return;
    }
    fly();
    function fly() {
      // Back to the Extra Deck or the Deck face-down: it turns over on its way and waits there as its sleeve (turnDown). DuelingBook decides
      // by the play alone (downInto): To ED face-down (a Pendulum Monster too), To ED FU face-up; To T Deck / To B Deck face-down.
      const down = downInto(play, key);
      if (face) { if (own) scaled(own, w); ghost.append(face); } else setBg(ghost, artOf(card));
      const count = hand ? [...shell.stage.querySelectorAll('.od-hand>.od-card')].filter(n => !heldAway(n)).length : 0;
      const index = Math.min(handAt ?? count, count); // A menu's To hand appends in DuelingBook's order.
      const x = hand ? to.left + Math.round(handSlots(count + 1, lastLay)[index].x) : to.left + (to.width - w) / 2;
      const y = hand ? to.top + handSlotTop(index, count + 1, lastLay) : to.top + (to.height - h) / 2;
      Object.assign(ghost.style, { width: `${w}px`, height: `${h}px`, left: `${Math.round(x)}px`, top: `${Math.round(y)}px` });
      if (hand) ghost.style.boxSizing = 'border-box';
      if (face) dressLike(ghost, card, shown || null, !!own);
      ghost.dataset.play = play; // for the 3D table's own flight (space.js)
      // The 3D table turns it over on its way (space.js hold); dragged over the pile, it turned there and comes as its sleeve.
      if (down) { layBack(ghost, card); if (turned) turnDown(ghost, card, 0); }
      const held3d = !hand && space()?.hold(ghost, key, r);
      if (!held3d) doc.body.append(ghost);
      const dx = r.left + r.width / 2 - (x + w / 2), dy = r.top + r.height / 2 - (y + h / 2), s = Math.min(r.width, r.height) / w;
      const ms = travel(Math.hypot(dx, dy)) * (speed() || 1), set = /^(?:Set (?:monster|ST|Field Spell)|Banish FD)$/.test(play), side = play === 'Set monster', k = side ? parseFloat(root.style.getPropertyValue('--defs')) || 0.74 : 1;
      const run = held3d ? null : ghost.animate?.([{ translate: `${dx}px ${dy}px`, scale: s, rotate: '0deg' }, { translate: '0 0', scale: k, rotate: side ? '-90deg' : '0deg' }], { duration: ms, easing: moveEase(), fill: 'forwards' });
      // Set or banished face-down: it darkens on its way as your face-down cards are drawn (and turns sideways for a monster), so it lands
      // as it will lie (it landed face-up and upright, then popped: traced live).
      if (!held3d && set) { const dim = el('div', 'od-turndim'); ghost.append(dim); dim.animate?.([{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 0.5 }], { duration: ms, fill: 'forwards' }); }
      if (down && !held3d && !turned) turnDown(ghost, card, ms, moveEase());
      const entry = { card, ghost, to: key, from: placeOf(card), start: { left: r.left, top: r.top }, until: Date.now() + 4000, handAt, face: own, home: own ? shown : null, scale: ownScale,
        geo: hand && !held3d ? { left: Math.round(x), top: Math.round(y), w, h, dx, dy, from: s, to: k, run } : null };
      carried.set(card[0], entry);
      // Landed on a pile before DuelingBook has put its card there: the pile counts it from then (aheadOn; live QA 2026-12-02: the Extra
      // Deck said 14 for 480 ms with the copy lying on it).
      if (PILES.test(key)) setTimeout(() => { if (carried.get(card[0]) !== entry) return; entry.landed = true; lastSig = ''; schedule(); }, ms);
      // A figure standing on it goes with the card now, not when DuelingBook answers (it stood alone for ~150 ms: traced, 3D table).
      if (shown?.closest('.od-board') && cardInfo(card).onField) castTold('leave', shown, { key: keyOf(card), to: key });
      handFrom.delete(`c${keyOf(card)}`);
      markSent();
      const strip = shell.stage.querySelector('.od-hand'); if (strip) placeHand(strip, lastLay);
      watchCarried();
    }
  }
  // A card on its way is drawn in its place the frame DuelingBook puts it there. DuelingBook takes it from where it was as its own (hidden)
  // move starts, puts it in its place as that move ends and calls endAction later still (traced: a card from the Graveyard was in the hand
  // 400 ms after the answer and endAction came 490 ms after that), so its card waited for the next state poll, up to 400 ms (trial 2,
  // 2026-11-28: GY to hand lagged). A check a frame, only while cards are on their way.
  // 6 s at most (the state poll does the rest); a requestAnimationFrame that runs at once (tests) goes on by a timer.
  let carriedWatch = 0, carriedUntil = 0;
  function watchCarried() {
    carriedUntil = Date.now() + 6000; // from the last card set on its way
    if (carriedWatch || typeof requestAnimationFrame !== 'function') return;
    let inside = false;
    const look = () => {
      if (inside) { carriedWatch = setTimeout(look, 16); return; }
      carriedWatch = 0;
      if (!carried.size || !shownView || Date.now() > carriedUntil) return;
      inside = true;
      try {
        // Each change of its place: DuelingBook takes it out of the Graveyard as its move starts and puts it in the hand as it ends.
        for (const c of carried.values()) { const now = placeOf(c.card); if (now !== (c.seen ?? c.from)) { c.seen = now; schedule(); } }
        carriedWatch = requestAnimationFrame(look) || carriedWatch || 1;
      } finally { inside = false; }
    };
    carriedWatch = requestAnimationFrame(look) || carriedWatch || 1;
  }
  function markSent() {
    const keys = new Set([...carried.values()].map(c => String(keyOf(c.card))));
    for (const node of root.querySelectorAll('.od-card[data-key]')) mark(node, 'sent', keys.has(node.dataset.key.slice(1)));
  }
  function settleCarried() {
    let changed = false;
    for (const [node, c] of carried) if (Date.now() > c.until) { dropCarry(node, placeOf(c.card) === c.from); changed = true; }
    if (changed) { markSent(); lastSig = ''; }
  }
  // Where each card was at the last redraw, so one that arrives unseen (from under a pile, a list, the opponent's hand) comes from there.
  let wasAt = new Map();
  function notePlaces() {
    const map = new Map(), put = (cards, key) => list(cards).forEach(card => card?.[0] && map.set(card[0], key));
    for (const [p, who] of [[G.player1, 'me'], [G.player2, 'opp']]) {
      if (!p) continue;
      put(p.hand_arr, `${who}-hand`); put(p.main_arr, `${who}-deck`); put(p.extra_arr, `${who}-extra`); put(p.grave_arr, `${who}-grave`); put(p.banished_arr, `${who}-banished`);
      for (let i = 1; i <= 5; i++) for (const z of ['m', 's']) if (p[`${z}${i}`]) { put([p[`${z}${i}`]], `${who}-${z}${i}`); put(data(p[`${z}${i}`], 'xyz_arr'), `${who}-${z}${i}`); }
      put([p.fieldSpell], `${who}-f`);
    }
    for (const [card, z] of [[G.linkLeft, 'll'], [G.linkRight, 'lr']]) if (card) { const who = data(card, 'controller') === G.player2 ? 'opp' : 'me'; put([card], `${who}-${z}`); put(data(card, 'xyz_arr'), `${who}-${z}`); }
    // A card between two places (DuelingBook shows it in the middle meanwhile) keeps its last one.
    for (const [node, key] of wasAt) if (!map.has(node) && node.isConnected) map.set(node, key);
    wasAt = map;
  }
  // A card that went from a pile or a hand to a pile flies there, as its back unless both places show it face-up to this viewer (a card
  // from a closed pile, or one under the top, had no node to fly: it only appeared, seen spectating with the Extra Deck). Several at
  // once go 60 ms apart; past 8 the rest land together. Cards flown by flip() (a face-up top with its own key) are left to it.
  const PILES = /^(?:me|opp)-(?:deck|extra|grave|banished)$/, PILE_ARR = { deck: 'main_arr', extra: 'extra_arr', grave: 'grave_arr', banished: 'banished_arr' };
  // A card whose copy sent ahead (carry) was on its pile when DuelingBook put it there: it has flown already. From the GY or face-up
  // banished DuelingBook takes it out first for its reveal (~1 s), so it was still "at" the GY when it came: a second copy flew from
  // there to the Extra Deck after the first had landed (traced 2026-12-02).
  const carriedTo = new Map();
  // Copies sent ahead (carry) lying on this pile, their cards not there yet: the pile counts them.
  const aheadOn = key => { let n = 0; for (const c of carried.values()) if (c.to === key && c.landed && spotOf(c.card) !== key) n++; return n; };
  function pileFlights(before) {
    const landed = new Map(carriedTo); carriedTo.clear();
    const S = speed();
    if (!S || reduced() || config.animations === false || !decorated() || !shell?.stage) return;
    const moves = [];
    for (const [p, who] of [[G.player1, 'me'], [G.player2, 'opp']]) {
      if (!p) continue;
      for (const [pile, arr] of Object.entries(PILE_ARR)) for (const card of list(p[arr])) {
        const was = card?.[0] && wasAt.get(card[0]), now = `${who}-${pile}`;
        if (!was || was === now || !(PILES.test(was) || /-hand$/.test(was)) || landed.get(card[0]) === now) continue;
        const key = keyOf(card);
        if (key != null && (flights.has(`c${key}`) || shell.stage.querySelector(`[data-pile="${now}"] [data-key="c${key}"]`))) continue;
        if (/-hand$/.test(was) && key != null && before.has(`c${key}`)) continue; // its own node leaves the hand (flip)
        moves.push({ card, was, now });
      }
    }
    // Where it goes: the pile's box measured before the build while the board is built and seated as it was (boardStamp), not read after
    // flip()'s writes.
    const same = moves.length && before.stamp != null && before.stamp === boardStamp();
    moves.slice(0, 8).forEach(({ card, was, now }, i) => {
      const from = before.get(`spot:${was}`)?.r, to = (same && before.get(`spot:${now}`)?.r) || spotNode(now)?.getBoundingClientRect(), lay = lastLay;
      if (!from?.width || !to?.width || !lay) return;
      const w = lay.cw, h = lay.ch || Math.round(w * RATIO), shown = !/-deck$/.test(now) && canSee(card) && data(card, 'face_down') !== true, ghost = el('div', 'od-card dblite-own-fx od-pilefly');
      const [fx, fy] = centre(from), [tx, ty] = centre(to);
      Object.assign(ghost.style, { left: `${Math.round(fx - w / 2)}px`, top: `${Math.round(fy - h / 2)}px`, width: `${w}px`, height: `${h}px` });
      if (now.startsWith('opp-')) ghost.classList.add('theirs');
      const face = shown ? faceCopy({ id: data(card, 'id') }, w, 'pilefly') : null;
      // Its pictures still loading (an opponent's card milled is seen for the first time): its frame and name, as a card of the board
      // shows them (cardNode), not a blank card (user, 2026-11-29: a flash as the opponent's cards went to the GY).
      if (face?.classList.contains('loading')) {
        ghost.classList.add('od-wait'); ghost.style.setProperty('--frame', FRAMES[fdata(card, 'monster_color')] || FRAMES[fdata(card, 'card_type')] || FRAMES.Effect);
        const plate = el('div', 'od-np', nameOf(card) || ''); plate.style.fontSize = `${Math.max(9, Math.round(w * 0.115))}px`; ghost.append(plate);
      }
      if (face) { ghost.append(face); dressLike(ghost, card, null); } else if (shown) { const art = el('div', 'art'); setBg(art, artOf(card)); ghost.append(art); } else setBg(ghost, backOf(card));
      // DuelingBook's animations: a mill (Deck to Graveyard) takes its 0.25 s, and a card lands whole (no fade).
      const db = dbMotion(), ms = db && /-deck$/.test(was) && /-grave$/.test(now) ? DBM.quick : travel(Math.hypot(tx - fx, ty - fy));
      // Milled with a card still coming onto the same pile (quick mills): it flies in that pile's cell under the newer one, and stays
      // under it until it lands (it landed over it and vanished as it came: traced). On the flat boards; the 3D table lays its own.
      const cell = !root.dataset.space ? spotNode(now) : null, top = cell?.classList.contains('pile') ? cell.querySelector(':scope>.od-card[data-key]') : null;
      if (top && flights.has(top.dataset.key)) {
        // Its place at rest, from the cell's box and the top card's layout place (the top is on its way: its own box is elsewhere).
        const thick = cell.classList.contains('thick') ? -(parseFloat(cell.style.getPropertyValue('--thick')) || 0) : 0, x = top.offsetLeft, y = top.offsetTop;
        const dx = fx - (to.left + cell.clientLeft + x + top.offsetWidth / 2), dy = fy - (to.top + cell.clientTop + y + top.offsetHeight / 2);
        const own = () => { try { return ghost.animate([{ translate: `${dx}px ${dy}px` }, { translate: `0 ${thick}px` }], { duration: Math.max(60, ms * S), delay: i * 60 * S, easing: moveEase(M.io), fill: 'backwards' }); } catch { return null; } };
        if (laidUnder(ghost, top, x, y, own)) return;
      }
      root.append(ghost);
      try {
        const run = ghost.animate([{ translate: '0 0', opacity: 1 }, { opacity: 1, offset: 0.85 }, { translate: `${tx - fx}px ${ty - fy}px`, opacity: db ? 1 : 0 }], { duration: Math.max(60, ms * S), delay: i * 60 * S, easing: moveEase(M.io), fill: 'both' });
        run.onfinish = () => ghost.remove(); setTimeout(() => ghost.remove(), 1500 + i * 60);
      } catch { ghost.remove(); }
    });
  }
  let measured = null;
  // How far a pile's thickness lifts its top card on the flat board (negative: up), from the cell's own numbers.
  const thickOf = cell => (cell?.classList.contains('thick') && !root.dataset.space ? -(parseFloat(cell.style.getPropertyValue('--thick')) || 0) : 0);
  // The Spellspeed look's board as built and seated: its rows' places (buildStage's seat), the 3D table's seat, the window. The same
  // stamp before and after a build: a card of a board cell that stayed in it has not moved (flip). Null in the DuelingBook look, whose
  // own layout says it (lay.place).
  const boardStamp = () => (lastLay?.handAt ? null : `${buildSeat}|${shell?.stage?.querySelector(':scope>.od-board')?.dataset.seat || ''}|${root?.dataset.space || ''}|${innerWidth}x${innerHeight}`);
  // Only cards that will appear on the board can fly from a list. Empty field zones need
  // no box unless a card is coming there or previously left from there.
  function flightTargets(withList) {
    const spots = new Set(wasAt.values()), listed = new Set();
    const listCard = card => {
      if (card) listed.add(`v${cardKeys.get(card[0]) ?? data(card, 'id')}`);
    };
    const field = (card, spot) => {
      if (!card) return;
      spots.add(spot);
      if (withList) { listCard(card); list(data(card, 'xyz_arr')).forEach(listCard); }
    };
    for (const [p, who] of [[G.player1, 'me'], [G.player2, 'opp']]) {
      if (!p) continue;
      spots.add(`${who}-hand`);
      if (withList) list(p.hand_arr).forEach(listCard);
      for (const [pile, arr] of Object.entries(PILE_ARR)) {
        spots.add(`${who}-${pile}`); if (withList) listCard(p[arr]?.[0]);
      }
      for (let i = 1; i <= 5; i++) for (const row of ['m', 's']) {
        const zone = row + i;
        field(p[zone], `${who}-${zone}`);
      }
      for (const [prop, zone] of [['fieldSpell', 'f'], ['pendulumLeft', 'pl'], ['pendulumRight', 'pr'], ['skillCard', 'skill']]) {
        field(p[prop], `${who}-${zone}`);
      }
    }
    for (const [card, zone] of [[G.linkLeft, 'll'], [G.linkRight, 'lr']]) {
      const spot = `${data(card, 'controller') === G.player1 ? 'me' : 'opp'}-${zone}`;
      field(card, spot);
    }
    return { spots, listed };
  }
  function measure() {
    const map = new Map();
    // Both flight paths respect reduced motion. Cast can still need the old box of a departing figure.
    if (reduced()) {
      if (castPlaced.size) for (const node of shell.stage.querySelectorAll('[data-key^="c"]')) {
        const key = node.dataset.key;
        if (!castPlaced.has(Number(key.slice(1)))) continue;
        const r = node.getBoundingClientRect();
        if (r.width) map.set(key, { r });
      }
      return map;
    }
    const panel = shell.stage.querySelector('.od-arc,.od-viewer,.od-fan');
    const { spots, listed } = flightTargets(!!panel);
    for (const node of shell.stage.querySelectorAll('[data-key]')) {
      const key = node.dataset.key;
      if (panel?.contains(node) && !listed.has(key)) continue;
      const r = node.getBoundingClientRect();
      if (r.width) map.set(key, { r, node, spot: node.closest('[data-spot]')?.dataset.spot || '', turned: node.closest('.od-hand,.od-opphand') ? null : turnOf(node).r, thick: thickOf(node.parentElement) });
    }
    for (const node of shell.stage.querySelectorAll('[data-spot]')) {
      if (!spots.has(node.dataset.spot)) continue;
      const r = node.getBoundingClientRect();
      if (r.width) {
        // A projected deck can be several card edges high. A draw starts at its visible sleeve.
        const deckTop = root.dataset.space && node.dataset.spot.endsWith('-deck') && node.querySelector(':scope>.od-card')?.getBoundingClientRect();
        map.set(`spot:${node.dataset.spot}`, { r, deckTop: deckTop?.width ? deckTop : null });
      }
    }
    // The stage and the hand strip too, for the hand's arrivals after the build (handArrivals), and the layout these boxes belong to.
    const stage = shell.stage.getBoundingClientRect();
    if (stage.width) map.set('stage', { r: stage });
    const strip = map.get('spot:me-hand');
    if (strip) map.set('hand:me', strip);
    // A second draw can move the first sleeve's reserved slot while its deck flight is still running.
    // Its inline translate already has the destination. Hand its current screen position to the face.
    for (const d of drawsAt) if (d.node) {
      d.r = d.node.getAnimations?.().some(a => a.transitionProperty === 'translate' || a.pending)
        ? d.node.getBoundingClientRect() : null;
    }
    map.place = lastLay?.place ?? null; map.stamp = boardStamp();
    // The copies carried ahead of their cards (a drop, a menu play): where each is and how it is turned, read here before the build, for
    // flip() to take over from without a read after the build (the time of their moves does not change within this task).
    map.ghosts = new Map();
    for (const c of carried.values()) {
      if (!c?.ghost?.isConnected) continue;
      const look = getComputedStyle(c.ghost);
      map.ghosts.set(c.ghost, { r: c.ghost.getBoundingClientRect(), turn: [look.rotate, look.scale], rest: dbMotion() ? Math.max(0, ...(c.ghost.getAnimations?.() || []).map(a => (Number(a.effect?.getComputedTiming?.().endTime) || 0) - (Number(a.currentTime) || 0))) : -1 });
    }
    return map;
  }
  const centre = r => [r.left + r.width / 2, r.top + r.height / 2];
  // A card that arrives in a zone (not a pile or a hand) lights the zone in its player's colour for a moment.
  function land(node) {
    const cell = node.parentElement;
    space()?.land(node);
    if (lastLay?.db || dbMotion()) return; // no colour flash: the play's own effect shows it
    if (!cell?.classList.contains('od-cell') || cell.classList.contains('pile')) return;
    cell.classList.remove('land'); void cell.offsetWidth; cell.classList.add('land');
    setTimeout(() => cell.classList.remove('land'), 800);
    // A burst of particles in the player's colour as the card arrives (the move takes about 200 ms).
    const at = centreOf(cell);
    if (at && fx.api.ok && !flat()) setTimeout(() => !flat() && fx.burst(at[0], at[1], cell.dataset.spot?.startsWith('opp-') ? BRICK : AMBER), 150);
  }
  // Moves under way, by card: a redraw in the middle continues the same move on the new node instead of starting it again.
  const flights = new Map();
  // A card left under the card coming onto its pile (flip(): the top it was; pileFlights(): one milled with it): it lies in that pile's
  // cell at the top card's place (x, y: its offsets there), under the cell's own cards and over the older ones left there, until the
  // card coming on top has landed (user, 2026-11-29: the opponent's GY top stood upright over the milled card on its way, then vanished,
  // a flash). `own()`: its own move, started once it is in the cell, waited for too. Nothing is left to find by its key. False: no card
  // is coming there (nothing is laid).
  let underSeq = 0;
  function laidUnder(ghost, top, x, y, own = null) {
    const coming = top?.dataset.key, cell = top?.parentElement;
    let flight = coming ? flights.get(coming) : null;
    if (!flight?.anim || !cell) return false;
    for (const k of ['data-key', 'data-card-id', 'data-slot', 'data-laid']) ghost.removeAttribute(k);
    ghost.setAttribute('aria-hidden', 'true'); ghost.classList.remove('dblite-own-fx'); ghost.classList.add('od-under'); ghost.dataset.under = String(++underSeq);
    for (const [k, v] of [['position', 'absolute'], ['left', `${x}px`], ['top', `${y}px`], ['margin', '0'], ['pointer-events', 'none']]) ghost.style.setProperty(k, v, 'important');
    // The under ones lie first in the cell, the newest over the older (a redraw that put the coming card's node first had an older one
    // moved over a newer: traced), and are moved only when out of that order (each moving itself first in turn never ended: seen live).
    const sink = () => {
      const kids = [...cell.children], unders = kids.filter(n => n.classList.contains('od-under')).sort((a, b) => a.dataset.under - b.dataset.under);
      if (unders.every((n, i) => kids[i] === n)) return;
      const first = kids.find(n => !n.classList.contains('od-under')) || null;
      for (const n of unders) cell.insertBefore(n, first);
    };
    cell.insertBefore(ghost, cell.firstElementChild); sink();
    // So whatever a redraw puts there (a new node for the coming card went before it, and it showed over that card for three frames:
    // traced), until the coming card's way (continued by a redraw) is over.
    const keep = typeof MutationObserver === 'function' ? new MutationObserver(() => { if (ghost.parentElement === cell) sink(); }) : null;
    keep?.observe(cell, { childList: true });
    let waits = 1;
    const off = () => { keep?.disconnect(); ghost.remove(); }, done = () => { if (--waits <= 0) off(); };
    const landed = () => { const next = flights.get(coming); if (next && next !== flight && next.anim.playState === 'running') { flight = next; next.anim.finished.then(landed, landed); } else done(); };
    flight.anim.finished?.then(landed, landed); setTimeout(off, 1500);
    const run = own?.();
    if (run?.finished?.then) { waits++; run.finished.then(done, done); }
    return true;
  }
  function fly(node, key, target, frames, options) {
    const S = speed() * (RP?.pace < 1 ? RP.pace : 1);
    if (!S) return null;
    if (S !== 1) options = { ...options, duration: Math.max(60, Math.round(options.duration * S)) };
    const anim = node.animate(frames, options), flight = { anim, target, frames, options, place: `${node.style.left},${node.style.top}` };
    flights.set(key, flight);
    anim.onfinish = () => { if (flights.get(key) === flight) flights.delete(key); };
    return anim;
  }
  function continueFlight(node, key, r) {
    const flight = flights.get(key);
    if (!flight) return false;
    if (flight.anim.effect?.target === node && flight.anim.playState === 'running') {
      if (flight.place === `${node.style.left},${node.style.top}`) return true;
      flight.anim.cancel(); flights.delete(key); return null; // its slot moved: a new move from where it is now
    }
    const time = Number(flight.anim.currentTime), [x, y] = centre(r);
    if (!(time < flight.options.duration) || Math.abs(x - flight.target[0]) + Math.abs(y - flight.target[1]) > 2) { flights.delete(key); return false; }
    const going = fly(node, key, flight.target, flight.frames, flight.options);
    if (going) going.currentTime = time;
    return true;
  }
  // On a tilted table a card moves in the table's own plane: screen points as points of that plane (the farther a card came from,
  // the more it missed its place: 15-60 px). null: the board lies flat.
  function boardLens() {
    const board = shell.stage.querySelector('.od-board');
    if (!board || flat() && !root.dataset.space) return null;
    try {
      const look = getComputedStyle(board); if (!look.transform || look.transform === 'none') return null;
      const m = new DOMMatrix(look.transform), [ox, oy] = look.transformOrigin.split(' ').map(parseFloat), [tx = 0, ty = 0] = look.translate && look.translate !== 'none' ? look.translate.split(' ').map(parseFloat) : [], s = shell.stage.getBoundingClientRect();
      const x0 = s.left + shell.stage.clientLeft + board.offsetLeft + tx + ox, y0 = s.top + shell.stage.clientTop + board.offsetTop + ty + oy;
      const [a, b, c, d, e, f, g, h, i] = [m.m11, m.m21, m.m41, m.m12, m.m22, m.m42, m.m14, m.m24, m.m44];
      const A = e * i - f * h, B = c * h - b * i, C = b * f - c * e, D = f * g - d * i, E = a * i - c * g, F = c * d - a * f, P = d * h - e * g, Q = b * g - a * h, R = a * e - b * d;
      if (!Number.isFinite(A + E + R) || !(Math.abs(a * A + b * D + c * P) > 1e-9)) return null;
      return (x, y) => { const u = x - x0, v = y - y0, w = P * u + Q * v + R; return [(A * u + B * v + C) / w, (D * u + E * v + F) / w]; };
    } catch { return null; }
  }
  // The lens of a board built and seated alike (boardStamp) is the same: read once for it, not after every build.
  let lensKept = null;
  function keptLens(stamp) {
    if (stamp != null && lensKept?.stamp === stamp) return lensKept.lens;
    const lens = boardLens(); lensKept = stamp != null ? { stamp, lens } : null;
    return lens;
  }
  const swings = new Map();
  const warnedSwings = new Set();
  let swingDuel = NONE;
  function swung(key, was, now) {
    if (!was || !now || was === now) return false;
    if (swingDuel !== G.duelId) { swingDuel = G.duelId; swings.clear(); warnedSwings.clear(); }
    const last = swings.get(key), back = !!last && last.was === now && last.now === was && Date.now() - last.at < 1000;
    swings.set(key, { was, now, at: Date.now() }); if (swings.size > 64) swings.delete(swings.keys().next().value);
    if (back && !warnedSwings.has(key)) { warnedSwings.add(key); console.warn('[Spellspeed] a card moved back and forth between', was, 'and', now, ': not animated'); }
    return back;
  }
  // From the flying copy's turn and size to the card's own (both read before anything was written); nothing when they are the same.
  // The way a card of the board lies, by its classes (.od-card.def, .od-card.theirs; the opponent's are not turned in the phone's layout):
  // its turn (degrees) and size.
  const defScale = () => parseFloat(root?.style.getPropertyValue('--defs')) || 0.74;
  function turnOf(n) {
    const def = !!n?.classList.contains('def'), theirs = !!n?.classList.contains('theirs') && !phoneMode();
    return { r: def ? (theirs ? 90 : -90) : theirs ? 180 : 0, s: def ? defScale() : 1 };
  }
  // A card of the board that lies another way at its new place (it changed sides: one of theirs to your field or pile, yours to theirs;
  // or position): it turns from the way it lay to the way it lies now as it goes, never a jump at either end (user, 2026-11-29). Nothing
  // when it kept its way, or for a hand (its fan turns it).
  function sideTurn(was, node) {
    if (was == null || node.closest('.od-hand,.od-opphand')) return [{}, {}];
    const now = turnOf(node); if (was === now.r) return [{}, {}];
    return [{ rotate: `${was}deg`, scale: String(was % 180 ? defScale() : 1) }, { rotate: `${now.r}deg`, scale: String(now.s) }];
  }
  function turnFrom(turn, end) {
    if (!turn) return {};
    const [[gr, gs], [nr, ns]] = turn, deg = v => (v && v !== 'none' ? parseFloat(v) || 0 : 0), sc = v => (v && v !== 'none' ? parseFloat(v) || 1 : 1);
    if (Math.abs(deg(gr) - deg(nr)) < 0.5 && Math.abs(sc(gs) - sc(ns)) < 0.01) return {};
    return end ? { rotate: `${deg(nr)}deg`, scale: String(sc(ns)) } : { rotate: `${deg(gr)}deg`, scale: String(sc(gs)) };
  }
  // A card going face-down into an Extra Deck or a Deck turns over on its way there, as DuelingBook turns it (its toED and toDeck tween
  // rotationY to 180), and lands as its sleeve: never face-up on the pile (user, 2026-12-02: "when cards go back to the Extra Deck,
  // sometimes they're face-up"; live QA the same day: To T Deck / To B Deck lay face-up on the Deck, then cut to the sleeve).
  // layBack lays its sleeve on the flying copy, unseen; turnDown turns the copy (flat boards: it narrows to its edge by TURN_AT of its way,
  // its sleeve shows from there, whole again by twice that: along its way, with the way's easing, so it has turned before it lands); the
  // 3D table turns it within its own way (space.js leave, hold). Only the copy and the sleeve laid on it are animated, never its face's own
  // box (a face box goes on to the card's next place: a replay step back, a list). `card` gives the sleeve (yours: your own, as your piles
  // show it).
  const TURN_AT = 0.35, turnedDown = new WeakMap();
  // The plays that lay their card face-down into a pile: To ED into an Extra Deck (To ED FU keeps its face, a Pendulum Monster), To T Deck /
  // To B Deck into a Deck (and into the opponent's, "2"; To T Deck FU keeps its face). DuelingBook decides by the play (toED, toDeck).
  const downInto = (play, key) => (play === 'To ED' && /-extra$/.test(key || '')) || (/^To [TB] Deck(?: 2)?$/.test(play || '') && /-deck$/.test(key || ''));
  // Its own sleeve layer (od-down), never a drawn card's turn's (turnOver's od-turnback goes when that turn ends).
  function layBack(node, card) {
    if (!node || !card) return null;
    let back = node.querySelector(':scope>.od-turnback.od-down');
    if (back) return back;
    back = el('div', 'od-turnback od-down');
    if (data(card, 'owner') === G.player1) personalBack(back, backOf(card)); else setBg(back, backOf(card));
    back.style.backgroundColor = '#1a2240'; // its picture still coming: a plain back, never the face through it
    back.style.opacity = '0';
    node.append(back);
    return back;
  }
  function turnDown(node, card, ms, easing = 'linear') {
    const back = layBack(node, card);
    if (!back || turnedDown.has(node)) return;
    // Its finish (foil, etched...) goes with its face: off as it starts to turn.
    for (const k of FINISH_MARKS) delete node.dataset[k];
    node.classList.remove('sp-rare-card');
    if (!(ms > 0) || typeof node.animate !== 'function') { back.style.opacity = '1'; return; }
    turnedDown.set(node, [
      node.animate([{ transform: 'scaleX(1)', easing: M.in }, { transform: 'scaleX(0.04)', offset: TURN_AT, easing: M.out }, { transform: 'scaleX(1)', offset: TURN_AT * 2 }, { transform: 'scaleX(1)' }], { duration: ms, easing, fill: 'forwards' }),
      back.animate([{ opacity: 0 }, { opacity: 0, offset: TURN_AT }, { opacity: 1, offset: TURN_AT }, { opacity: 1 }], { duration: ms, easing, fill: 'forwards' })
    ]);
  }
  // Dragged over a pile it would go into face-down, the dragged copy turns over there (and back as it leaves it): dropped, it is its sleeve
  // already (live QA 2026-12-02: dropped on the Extra Deck, its copy lay face-up on the pile 40-100 ms before it turned).
  const DRAG_TURN = 140;
  function dragTurn(d, down) {
    const node = d.ghost, back = layBack(node, d.source?.card);
    if (!back) return;
    for (const run of d.turns || []) { try { run.cancel(); } catch {} }
    d.turns = [];
    if (down) { d.marks ??= { set: FINISH_MARKS.filter(k => k in node.dataset).map(k => [k, node.dataset[k]]), rare: node.classList.contains('sp-rare-card') }; for (const k of FINISH_MARKS) delete node.dataset[k]; node.classList.remove('sp-rare-card'); }
    else if (d.marks) { for (const [k, v] of d.marks.set) node.dataset[k] = v; if (d.marks.rare) node.classList.add('sp-rare-card'); d.marks = null; }
    back.style.opacity = down ? '1' : '0';
    if (reduced() || typeof node.animate !== 'function') return;
    const [a, b] = down ? [0, 1] : [1, 0];
    d.turns = [
      node.animate([{ transform: 'scaleX(1)', easing: M.in }, { transform: 'scaleX(0.04)', offset: 0.5, easing: M.out }, { transform: 'scaleX(1)' }], { duration: DRAG_TURN }),
      back.animate([{ opacity: a }, { opacity: a, offset: 0.5 }, { opacity: b, offset: 0.5 }, { opacity: b }], { duration: DRAG_TURN })
    ];
  }
  // Its face again (a play DuelingBook refused: the card flies home as it was).
  function unturn(node) {
    const back = node?.querySelector(':scope>.od-turnback.od-down');
    if (!back) return;
    for (const run of turnedDown.get(node) || []) { try { run.cancel(); } catch {} }
    turnedDown.delete(node); back.remove();
  }
  function flip(before) {
    if (!before?.size || typeof doc.body.animate !== 'function' || reduced()) return;
    const ease = moveEase(), used = new Set(), stage = shell.stage, steps = [], here = new Set();
    const cards = new Map(allCards(G).map(card => [String(data(card, 'id')), card])), stamp = boardStamp(), sameBoard = stamp != null && before.stamp === stamp;
    // Reads.
    for (const node of stage.querySelectorAll('[data-key]')) {
      const key = node.dataset.key;
      // An open list lays its cards out itself: its cards never slide about when DuelingBook shuffles.
      if (node.closest('.od-arc,.od-viewer,.od-fan') || (lastLay?.db && node.closest('.od-hand,.od-opphand'))) { used.add(key); here.add(key); continue; }
      // The DuelingBook look places every cell where DuelingBook does, for the whole layout: the same element in the same cell has not moved,
      // and is not read (a read here laid the whole page out in the frame that first shows a drawn card; fb5-draw).
      if (lastLay?.handAt && before.place != null && before.place === lastLay.place && !flights.has(key)) {
        const was = before.get(key), id = node.dataset.cardId, held = id && carried.get(cards.get(id)?.[0]);
        if (was && was.node === node && !held && was.spot === (node.closest('[data-spot]')?.dataset.spot || '')) { used.add(key); here.add(key); continue; }
      }
      // The Spellspeed look, the same for a card of a board cell while the board is built and seated as it was (boardStamp): where it was,
      // or higher or lower by its pile's thickness only, known without a read (a read here laid the whole page out after each build: 3-8 ms
      // a redraw, traced 2026-11-29). A move under 2 px was never played.
      else if (sameBoard && !flights.has(key) && node.parentElement?.classList.contains('od-cell')) {
        const was = before.get(key), id = node.dataset.cardId, held = id && carried.get(cards.get(id)?.[0]);
        if (was && was.node === node && !held && was.spot === (node.closest('[data-spot]')?.dataset.spot || '')) {
          const thick = thickOf(node.parentElement), up = thick - (was.thick || 0);
          here.add(key);
          if (Math.abs(up) >= 2) steps.push({ node, key, r: new DOMRect(was.r.x, was.r.y + up, was.r.width, was.r.height), card: id ? cards.get(id) || null : null, held: null, waited: false, thick, turn: null, rest: -1, ghost: null });
          else used.add(key);
          continue;
        }
      }
      const card = node.dataset.cardId ? cards.get(node.dataset.cardId) : null, held = card && carried.get(card[0]), waited = !!held && placeOf(card) !== held.from;
      const cell = node.parentElement, thick = thickOf(cell);
      // A card that came into a board cell of a board built and seated as before lies in the middle of that cell (raised by its pile's
      // thickness): its place is the cell's, measured before the build; its copy's place and turn too, and its own turn is its classes'.
      // Nothing is read after the build (each read laid the whole page out in a Summon's redraw: traced 2026-11-29).
      const box = sameBoard && cell?.classList.contains('od-cell') && !cell.classList.contains('stack') && !node.classList.contains('under') ? before.get(`spot:${cell.dataset.spot}`)?.r : null;
      const pre = waited ? before.ghosts?.get(held.ghost) : null;
      const r = box ? new DOMRect(box.x, box.y + thick, box.width, box.height) : node.getBoundingClientRect();
      if (!r.width) continue;
      here.add(key);
      const own = box ? turnOf(node) : null;
      const turn = !waited ? null : pre && own ? [pre.turn, [`${own.r}deg`, String(own.s)]] : [getComputedStyle(held.ghost), getComputedStyle(node)].map(c => [c.rotate, c.scale]);
      // DuelingBook's animations: a card taking over from its copy on its way goes on for the copy's time left (DBM), never a new whole way.
      const rest = waited && dbMotion() ? pre ? pre.rest : Math.max(0, ...(held.ghost.getAnimations?.() || []).map(a => (Number(a.effect?.getComputedTiming?.().endTime) || 0) - (Number(a.currentTime) || 0))) : -1;
      steps.push({ node, key, r, card, held, waited, thick, turn, rest, ghost: waited ? pre?.r || held.ghost.getBoundingClientRect() : null });
    }
    // A card of yours (or a public one) that left for a hidden place slides to that pile or hand and fades.
    const gone = [];
    for (const [key, item] of before) {
      if (!item.node || here.has(key) || !key.startsWith('c') || item.node.classList.contains('sent') || item.node.isConnected) continue;
      const card = findCard(item.node.dataset.cardId) || allCards(G).find(c => String(keyOf(c)) === key.slice(1)), at = card && locate(card);
      const spot = !at ? null : at.zone === 'Hand' ? `${at.who}-hand` : at.zone === 'Deck' ? `${at.who}-deck` : at.zone === 'Extra Deck' ? `${at.who}-extra` :
        at.zone === 'GY' ? `${at.who}-grave` : at.zone === 'Banished' ? `${at.who}-banished` : null;
      const place = spot ? stage.querySelector(`[data-pile="${spot}"],[data-zone="${spot}"]`) : null;
      // Still in the pile it lay on top of, now under the card that came on it (a mill): where that card is drawn, read here with the rest.
      const top = spot && spot === item.spot && place?.classList.contains('pile') ? place.querySelector(':scope>.od-card[data-key]') : null;
      // Its way's end: the pile's or hand's box measured before the build, while the board is built and seated as it was (no read after it).
      const kept = sameBoard && spot && place?.dataset.spot === spot ? before.get(`spot:${spot}`)?.r : null;
      // Into an Extra Deck face-down (anything but a Pendulum Monster added face-up) or into a Deck (DuelingBook's Deck cards are not
      // face_down: only To T Deck FU lays one face_up): it turns over on its way (turnDown); one drawn as its back already does not.
      const down = !item.node.classList.contains('down') && (at?.zone === 'Extra Deck' && data(card, 'face_down') !== false || at?.zone === 'Deck' && data(card, 'face_up') !== true) ? card : null;
      gone.push({ key, item, spot, down, to: kept || place?.getBoundingClientRect() || null, under: top ? { top, x: top.offsetLeft, y: top.offsetTop } : null });
    }
    const lens = steps.length ? keptLens(stamp) : null;
    // Writes.
    if (lastLay?.db) { handArrivals(before, cards); if (oppArrivals.length) moveOppArrivals(before); }
    for (const step of steps) {
      const { node, key, card, held, waited, thick, turn } = step;
      let { r } = step, from = null;
      if (waited) {
        from = step.ghost;
        held.ghost.remove(); carried.delete(card[0]); node.classList.remove('sent');
      } else if (flights.has(key)) {
        const going = continueFlight(node, key, r);
        if (going) { used.add(key); continue; }
        if (going === null) r = node.getBoundingClientRect();
      }
      const seenThere = before.has(key) && !used.has(key);
      // A card that goes back to the cell it just left within a second is not flown again (it swung between two cells at every redraw
      // when DuelingBook listed it twice): it stays where it is drawn, once said in the console.
      if (seenThere && swung(key, before.get(key).spot, node.closest('[data-spot]')?.dataset.spot || '')) { used.add(key); continue; }
      const listed = before.get(`v${key.slice(1)}`);
      if (!from && seenThere) from = before.get(key).r;
      else if (!from && listed) from = listed.r;
      if (seenThere) used.add(key);
      if (!from && card) from = before.get(`spot:${wasAt.get(card[0])}`)?.r || null;
      if (!from && node.closest('[data-zone="me-hand"]')) from = before.get('spot:me-deck')?.r || null;
      if (!from && node.closest('[data-zone="opp-hand"]')) from = before.get('spot:opp-deck')?.r || null;
      try {
        if (from) {
          const [fx, fy] = centre(from), [tx, ty] = centre(r), dx = fx - tx, dy = fy - ty, far = Math.hypot(dx, dy);
          const way = space()?.path(node, from, waited) || null;
          if (far < 2 && !(way && waited)) continue;
          const drawn = !dbMotion() && flat() && !seenThere && card && node.closest('[data-zone="me-hand"]') && wasAt.get(card[0]) === 'me-deck' && !held;
          if (way) {
            fly(node, key, [tx, ty], way.frames, way.options);
            // A Summon shows as the card comes down, not once its line is in the log.
            const summon = card && pendingNotes.find(note => SUMMONS.has(note.play) && !note.shown && String(note.id) === String(data(card, 'id')));
            if (summon) { summon.shown = true; setTimeout(() => { try { playEffect(summon); } catch (error) { warn(error); } }, Math.max(0, way.options.duration * 0.8 - 220)); }
          }
          else {
            const [lx, ly] = lens && node.closest('.od-board') ? (([ax, ay], [bx, by]) => [ax - bx, ay - by])(lens(fx, fy), lens(tx, ty)) : [dx, dy], rest = `0 ${thick}px`;
            const ends = turn ? [turnFrom(turn, 0), turnFrom(turn, 1)] : sideTurn(seenThere ? before.get(key)?.turned : null, node);
            fly(node, key, [tx, ty], drawn ? [{ translate: `${lx}px ${ly}px`, rotate: 'y 100deg' }, { translate: `${lx * 0.35}px ${ly * 0.35 - 14}px`, rotate: 'y 30deg', offset: 0.55 }, { translate: '0 0', rotate: 'y 0deg' }] : [{ translate: `${lx}px ${ly + thick}px`, ...ends[0] }, { translate: rest, ...ends[1] }], { duration: Math.round(step.rest >= 0 ? Math.max(60, Math.min(travel(far), step.rest)) : travel(far)), easing: ease });
          }
          land(node);
        } else if (key.startsWith('c') && !node.closest('.pile')) { if (speed() && !dbMotion()) node.animate([{ opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1 }], { duration: M.t2, easing: M.out }); land(node); }
      } catch {}
    }
    for (const [node, c] of carried) if (placeOf(c.card) && placeOf(c.card) !== c.from) { if (/-(?:extra|deck)$/.test(c.to || '')) carriedTo.set(node, c.to); dropCarry(node); } // it went where no card of its own is drawn
    for (const { item, spot, to, under, down } of gone) {
      if (down) layBack(item.node, down); // the 3D table turns it over on its way (space.js leave)
      if (space()?.leave(item.node, item.r, spot)) continue;
      const ghost = item.node, S = speed(); ghost.classList.remove('sel', 'linked', 'ack');
      // Under the card that came on its pile: it stays there as it lay until that card has landed on it (user, 2026-11-29: the
      // opponent's GY top stood upright over the milled card on its way, then vanished, a flash). Nothing is left to find by its key.
      // One still on its way there (quick mills) goes on with its own move, now under the newer card.
      if (under) { if (S) laidUnder(ghost, under.top, under.x, under.y); continue; }
      ghost.classList.add('dblite-own-fx');
      // The opponent's card keeps the opponent's way round all the way (user, 2026-11-29: it turned upright as it left, a flash), and
      // turns on its way only to the way of the side it goes to (one of theirs to your pile: upright there); from Defence Position it
      // turns from its side. Yours going to your side stand upright, as before.
      const was = turnOf(ghost), end = !phoneMode() && /^opp-/.test(spot || '') ? 180 : 0, turning = ghost.classList.contains('theirs') && !phoneMode() || end !== 0;
      // A hand card carries its slot in its own transform (placeHand), and its measured box already has it: drawn again from that box,
      // the slot counted twice (user, 2026-11-29: New hand sent the hand's cards far to the right of the Deck; flat boards and the
      // DuelingBook look, the 3D table lays its own).
      ghost.style.removeProperty('transform');
      const side = turning && ghost.classList.contains('def') && !!lastLay, [fx, fy] = centre(item.r), [tx, ty] = to?.width ? centre(to) : [fx, fy];
      if (side) { const w = lastLay.cw, h = lastLay.ch || Math.round(w * RATIO); Object.assign(ghost.style, { left: `${fx - w / 2}px`, top: `${fy - h / 2}px`, width: `${w}px`, height: `${h}px` }); }
      else Object.assign(ghost.style, { left: `${item.r.left}px`, top: `${item.r.top}px`, width: `${item.r.width}px`, height: `${item.r.height}px`, rotate: `${turning ? was.r : 0}deg` });
      if (!S) continue;
      root.append(ghost);
      try {
        // Solid until it is nearly there: a see-through card crossing the board reads as a ghost.
        const turn = turning && (side || was.r !== end) ? [{ rotate: `${was.r}deg`, scale: String(was.s) }, { rotate: `${end}deg`, scale: '1' }] : [{}, {}];
        const ms = Math.max(60, travel(Math.hypot(tx - fx, ty - fy)) * S);
        const run = ghost.animate([{ translate: '0 0', opacity: 1, ...turn[0] }, { opacity: 1, offset: 0.75 }, { translate: `${tx - fx}px ${ty - fy}px`, opacity: dbMotion() ? 1 : 0, ...turn[1] }], { duration: ms, easing: moveEase(M.io), fill: 'forwards' });
        // Turned over along its way, before it fades (or lands, in DuelingBook's animations): its sleeve is what reaches the pile.
        if (down) turnDown(ghost, down, ms, moveEase(M.io));
        run.onfinish = () => ghost.remove(); setTimeout(() => ghost.remove(), 600);
      } catch { ghost.remove(); }
    }
  }

  // ---------- For Spellspeed's other parts: a summon's own show (DBLiteCast), a reader of the board (DBLiteWatch) ----------
  // Plain copies only, never DuelingBook's card objects. A card names itself only where this viewer may read it; a face-down
  // one only in its own player's live duel (never to a watcher, never in a replay). Both are optional and may fail freely.
  const RECORD = ['id', 'name', 'treated_as', 'effect', 'pendulum_effect', 'card_type', 'type', 'monster_color', 'is_effect', 'is_link', 'attribute', 'ability', 'flip', 'level', 'scale', 'arrows', 'pendulum', 'atk', 'def', 'custom', 'serial_number'];
  function actorRecord(card) { const d = {}; for (const k of RECORD) { const v = fdata(card, k); if (v !== undefined) d[k] = Array.isArray(v) ? [...v] : v; } return d; }
  function actorInfo(card, kind = '', zone = '') {
    if (!card) return null;
    const at = locate(card), down = data(card, 'face_down') === true;
    const open = canSee(card) && fdata(card, 'initialized') !== false && !!nameOf(card) && (!down || !RP && !watching() && at?.who === 'me');
    return { id: open ? data(card, 'id') ?? null : null, key: open ? keyOf(card) : null, name: open ? nameOf(card) : '', record: open ? actorRecord(card) : null, art: open ? artOf(card) : '',
      zone: zone || spotOf(card), player: at?.who || '', kind, faceUp: !down, position: data(card, 'inDEF') === true ? 'def' : 'atk' };
  }
  // An optional reading of another part (DBLiteWatch, DBLiteCast, DBLiteAppearance): its failure gives the default, never a broken redraw.
  function ask(read, or) { try { const v = read(); return v === undefined || v === null ? or : v; } catch (error) { warn(error); return or; } }
  function castTold(what, ...args) { try { return window.DBLiteCast?.[what]?.(...args) === true; } catch (error) { warn(error); return false; } }
  // A card this viewer may not read reaches DBLiteCast as its place only (its zone and rectangle), never as its element.
  function castSpot(node, zone) {
    const r = node?.getBoundingClientRect?.(), rect = r ? { left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height } : { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
    return Object.freeze({ zone: String(zone || node?.closest?.('[data-spot]')?.dataset.spot || ''), rect: Object.freeze({ ...rect }), getBoundingClientRect: () => ({ ...rect }) });
  }
  const castNode = (node, info, zone = '') => (node && !info?.name ? castSpot(node, zone || info?.zone) : node);
  const fieldMonsters = () => [[G.player1, 'me'], [G.player2, 'opp']].flatMap(([p, who]) => (p ? Array.from({ length: 5 }, (_, i) => [`${who}-m${i + 1}`, p[`m${i + 1}`]]) : []))
    .concat([[G.linkLeft, 'll'], [G.linkRight, 'lr']].map(([card, z]) => [`${data(card, 'controller') === G.player1 ? 'me' : 'opp'}-${z}`, card])).filter(([, card]) => card && data(card, 'face_down') !== true);
  let castPlaced = new Map(), castShown = false;
  // After the board is built and before anything moves on it: what left the field, then what stands there now.
  function castSync(before) {
    // The sheet's own moves follow the animations chosen for this look (DBM), from this redraw on.
    if (root && (root.dataset.motion || '') !== (dbMotion() ? 'db' : '')) { if (dbMotion()) root.dataset.motion = 'db'; else delete root.dataset.motion; }
    if (!window.DBLiteCast) { castPlaced.clear(); return; }
    const now = new Map(), away = new Map();
    for (const [spot, card] of fieldMonsters()) {
      const node = shell.stage.querySelector(`.od-board [data-spot="${spot}"]>.od-card:not(.under)`), info = node && actorInfo(card, '', spot);
      // Its copy on its way (sent, carry): its figure left with it (carry told it) and is not told it stands there again (live QA
      // 2026-12-02: Chaos Angel's rose again in its empty zone ~0.44 s after it left for the Extra Deck, until DuelingBook answered).
      if (info?.name) (node.classList.contains('sent') ? away : now).set(info.key, { ...info, node });
    }
    for (const [key, old] of castPlaced) {
      if (now.has(key) || away.has(key)) continue;
      const card = allCards(G).find(c => keyOf(c) === key) || null, at = card && actorInfo(card), r = before?.get(`c${key}`)?.r, id = String(old.id), play = RP ? [RP.model.plays[RP.pos - 1]].find(p => String(p?.id) === id)?.play : pendingNotes.find(n => String(n.id) === id)?.play;
      const { node, ...info } = old;
      // Turned face-down, or gone where this viewer cannot follow it: only its key (and how it stood) is told.
      if (!at?.name && card) Object.assign(info, { id: null, name: '', record: null, art: '' });
      castTold('leave', info.name ? node : null, { ...info, kind: play || '', to: at?.zone || '', rect: r ? { left: r.left, top: r.top, width: r.width, height: r.height } : null });
    }
    castPlaced = new Map([...now, ...away]); castShown = true;
    castTold('sync', root, [...now.values()]);
  }
  // What this viewer may see of the whole duel, once the board is at rest (nothing moving or waiting), at the latest 0.6 s after a change.
  let watchTimer = 0, watchSince = 0, watchShown = false;
  function watchState() {
    const card = (c, zone) => (c ? { ...actorInfo(c, '', zone), owner: data(c, 'owner') === G.player2 ? 'opp' : 'me', mats: list(data(c, 'xyz_arr')).map(m => actorInfo(m, '', zone)), materials: list(data(c, 'xyz_arr')).length, counters: data(c, 'face_down') === true ? 0 : Number(data(c, 'counters')) || 0 } : null);
    const snap = snapshot(), cur = new Map();
    for (const v of [...snap.me.m, ...(snap.opp?.m || []), ...snap.emz]) if (v?.cur && v.id != null) cur.set(String(v.id), v.cur);
    const stats = c => { const now = c?.id != null && cur.get(String(c.id)); if (now) Object.assign(c, { atk: now.atk, def: now.def }); return c; };
    const player = (p, who, s) => ({ name: s.name, lp: s.lp, signal: s.signal, deck: s.deck, extra: s.extra, hand: list(p.hand_arr).map(c => card(c, `${who}-hand`)),
      monsters: Array.from({ length: 5 }, (_, i) => stats(card(p[`m${i + 1}`], `${who}-m${i + 1}`))), spells: Array.from({ length: 5 }, (_, i) => card(p[`s${i + 1}`], `${who}-s${i + 1}`)), field: card(p.fieldSpell, `${who}-f`),
      emz: [[G.linkLeft, 'll'], [G.linkRight, 'lr']].map(([c, z]) => (c && (data(c, 'controller') === G.player1) === (who === 'me') ? stats(card(c, `${who}-${z}`)) : null)),
      grave: list(p.grave_arr).map(c => card(c, `${who}-grave`)), banished: list(p.banished_arr).map(c => card(c, `${who}-banished`)), extraUp: list(p.extra_arr).filter(c => data(c, 'face_down') === false).map(c => card(c, `${who}-extra`)) });
    const me = player(G.player1, 'me', snap.me), names = !RP && !watching() && ask(() => window.DBLiteWatch?.hasSheet?.() ?? window.DBLiteWatch?.level?.() === 'sheet', false) ? deckTry()?.names : null;
    // Your list by name, sorted: the names you played with, never the Deck's own order.
    if (names) me.list = [...names].sort().map(name => ({ name, kind: String(cardCatalog().names.get(refKey(name))?.card_type || '') }));
    return { replay: !!RP, watching: watching() || !!RP, solo: snap.solo, duel: String(G.duelId ?? ''), pos: RP ? RP.pos : null, total: RP ? RP.total : null, game: RP ? (Number(RP.model.states[RP.pos]?.game) || 0) + 1 : liveGame, over: G.duel_active === false, guess: guessing(),
      responsePos: RP ? window.DBLiteWatch?.logic?.responsePosition?.(RP.model.plays, RP.pos) : null,
      plays: () => { if (!RP) return entries; const told = publicLog(); return told.slice(0, countTo(told, RP.pos)); },
      turn: { n: snap.turn.n, phase: snap.turn.phase, mine: snap.turn.mine, name: snap.turn.name }, me, opp: snap.opp ? player(G.player2, 'opp', snap.opp) : null };
  }
  // Something was written in the log without a change of the board: told once things have been still for a moment.
  let noteTimer = 0;
  function watchNote() {
    if (typeof window.DBLiteWatch?.refresh !== 'function') return;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { if (!shownView || screenSig || watchTimer && watchSince) return; try { window.DBLiteWatch.refresh(); } catch (error) { warn(error); } }, 150);
  }
  // A replay's log as both players could know it (Hands hidden), whatever the hands shown here: empty until it is made (in idle
  // slices); the readers are told again once it is.
  // A log already made is returned as it is: its callback ran at once and told the readers again, who read it again (review #16:
  // five syncs in 900 ms on a paused replay). Only a log still being made is waited for, once.
  // Every named play of that log was seen by both players: given as shown (`pub`), as the Watcher reads a replay (review #13: a
  // face-up monster returned to the hand was left out of its Showed list). Made once per log.
  function publicLog() {
    if (!RP) return [];
    const made = RP.logs?.[0];
    if (made) {
      if (made.pub?.of !== made.log) made.pub = { of: made.log, log: made.log.map(e => (e?.type === 'play' && !e.hidden && e.name && !/^a (?:Set )?card$/.test(e.name) ? { ...e, pub: true } : e)) };
      return made.pub.log;
    }
    if (!RP.publicWaiting) { const mine = RP; mine.publicWaiting = true; replayLogSoon(0, told => { mine.publicWaiting = false; if (told !== RP?.logs?.[0]) return; watchSoon(); }); }
    return [];
  }
  function watchSoon() {
    if (typeof window.DBLiteWatch?.sync !== 'function') return;
    watchSince ||= Date.now();
    clearTimeout(watchTimer);
    watchTimer = setTimeout(() => {
      if (!shownView || screenSig) { watchSince = 0; return; }
      if (Date.now() - watchSince < 600 && (drag || carried.size || flights.size || !RP && busy(G))) { watchSoon(); return; }
      watchSince = 0; watchShown = true;
      try { window.DBLiteWatch.sync(watchState()); } catch (error) { warn(error); }
    }, Math.max(0, Math.min(140, 600 - (Date.now() - watchSince))));
  }
  // The board is not shown any more (DuelingBook's screen, siding, the end): both are told once.
  function hookRest() {
    if (castShown) { castShown = false; castPlaced.clear(); castTold('sync', root, []); }
    if (watchShown) { watchShown = false; clearTimeout(watchTimer); watchSince = 0; try { window.DBLiteWatch?.sync?.(null); } catch (error) { warn(error); } }
  }

  // ---------- Showing, hiding, redraws ----------
  function inDuel() { return REPLAY ? !!RP : typeof G.currentLabel === 'string' && G.currentLabel.indexOf('duel_start') === 0 && !!G.player1; }
  function setWanted(value) {
    value = !!value && enabled;
    if (RP && !value) { playReplay(false); const pos = RP.pos; setTimeout(() => { try { window.DBETTERRewind?.request(pos, 0); } catch (error) { warn(error); } }, 700); }
    wanted = value; zoneMode = null; closeLayer(); clearDrag();
    if (!value && viewer) closeViewer(false);
    redraw(true);
  }
  function speedUp(on) {
    if (REPLAY) return;
    // While DuelingBook's stage is hidden its tweens only delay the queue: keep them short (never 0, never dropped).
    if (on && savedEase == null && typeof window.easeSeconds === 'number') {
      savedEase = [window.easeSeconds, window.easeSeconds2];
      window.easeSeconds = Math.min(window.easeSeconds, 0.08);
      if (typeof window.easeSeconds2 === 'number') window.easeSeconds2 = Math.min(window.easeSeconds2, 0.1);
    } else if (!on && savedEase) {
      if (window.easeSeconds <= 0.08) window.easeSeconds = savedEase[0];
      if (typeof savedEase[1] === 'number' && window.easeSeconds2 <= 0.1) window.easeSeconds2 = savedEase[1];
      savedEase = null;
    }
  }
  const COLS_KEY = 'dblite-own-cols';
  const columnPrefs = (() => {
    try { return { ...JSON.parse(localStorage.getItem(COLS_KEY)) }; } catch { return {}; }
  })();
  const colWidth = (prefs, side, max, fallback) => {
    const width = prefs?.[side]?.width;
    return Number.isFinite(width) ? Math.min(max, Math.max(0, Math.round(width))) : fallback;
  };
  function resizeLayout(height, base) {
    const max = { left: base.mode === 'compact' ? Math.round(base.W * .18) : base.left, right: base.right };
    const prefs = columnPrefs[lookNow()], left = colWidth(prefs, 'left', max.left, base.left), right = colWidth(prefs, 'right', max.right, base.right);
    const endRail = !right && left < END_CARD_MIN && endCard ? END_CARD_MIN : 0;
    const lay = left === base.left && right === base.right ? base : layout(innerWidth, height, 0, base.cols, { left, right, endRail });
    lay.endRail = endRail;
    lay.columnMax = max;
    return lay;
  }
  function showColumns(lay) {
    const enabled = !!lay.columnMax;
    if (enabled && lay.left) hide(shell.pop, true);
    if (root.hasAttribute('data-resize-cols') !== enabled) root.toggleAttribute('data-resize-cols', enabled);
    mark(shell.left, 'od-col-closed', enabled && !lay.left);
    mark(shell.log, 'od-col-closed', enabled && !lay.right);
    if (enabled) {
      styled(root, '--lg', `${lay.left ? lay.gg : 0}px`);
      styled(root, '--rg', `${lay.right || lay.endRail ? lay.gg : 0}px`);
    }
  }
  function columnHandle(side) {
    const node = el('button', 'od-col-handle');
    node.type = 'button'; node.tabIndex = -1;
    node.dataset.side = side;
    node.title = 'Drag to resize. Double-click to collapse or restore.';
    let press = null;
    const set = (look, width, restore) => {
      columnPrefs[look] = { ...columnPrefs[look], [side]: { width, restore } };
      invalidateLayout();
    };
    const save = () => { try { localStorage.setItem(COLS_KEY, JSON.stringify(columnPrefs)); } catch {} };
    node.addEventListener('pointerdown', event => {
      if (event.button || press || !lastLay?.columnMax) return;
      event.preventDefault(); event.stopPropagation();
      if (!layer?.onCancel) closeLayer();
      const look = lookNow(), width = lastLay[side], pref = columnPrefs[look]?.[side];
      press = { id: event.pointerId, x: event.clientX, width, last: width, look, restore: width ? pref?.width ?? width : pref?.restore };
      node.setPointerCapture?.(event.pointerId);
      node.setAttribute('data-dragging', '');
    });
    node.addEventListener('pointermove', event => {
      if (!press || event.pointerId !== press.id || !lastLay?.columnMax || press.look !== lookNow()) return;
      const delta = Math.round(event.clientX - press.x) * (side === 'left' ? 1 : -1);
      const width = Math.max(0, Math.min(lastLay.columnMax[side], press.width + delta));
      if (width === press.last) return;
      press.last = width;
      set(press.look, width, width || press.restore);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) node.addEventListener(type, event => {
      if (!press || event.pointerId !== press.id) return;
      if (press.last !== press.width) save();
      press = null;
      node.removeAttribute('data-dragging');
    });
    node.addEventListener('dblclick', event => {
      if (!lastLay?.columnMax) return;
      event.preventDefault(); event.stopPropagation();
      const look = lookNow(), max = lastLay.columnMax[side], width = lastLay[side], pref = columnPrefs[look]?.[side];
      const restore = width ? pref?.width ?? width : pref?.restore;
      set(look, width ? 0 : Math.min(max, Number.isFinite(restore) && restore > 0 ? restore : max), restore);
      save();
    });
    return node;
  }
  function ensureNodes() {
    if (!style) { style = el('style'); style.id = 'dblite-own-style'; style.textContent = window.DBLiteLooks?.attach({ style, css: CSS, setTable, root: () => root }) ?? CSS; (doc.head || doc.documentElement).append(style); }
    if (!root) {
      root = el('div', 'dblite-own'); root.hidden = true; root.dataset.log = logWords ? 'words' : 'pictures'; root.dataset.feel = FEEL.filter(feel).join(' ');
      shell = { left: el('div', 'od-left'), insp: el('div', 'od-insp'), turn: el('div', 'od-turn'), top: el('div', 'od-top'), stage: el('div', 'od-stage'),
        log: el('div', 'od-log'), bottom: el('div', 'od-bottom'), pop: el('div', 'dblite-own-pop') };
      shell.pop.hidden = true;
      shell.left.append(shell.insp, shell.turn);
      buildLog();
      root.append(shell.left, shell.top, shell.stage, shell.log, shell.bottom, shell.pop, columnHandle('left'), columnHandle('right'));
      root.addEventListener('click', onClick);
      // A popover (Life Points pad, a card or pile menu, the phase picker) closes when another control of the view is clicked: those
      // controls stop their click, so the close at the end of onClick never ran (live QA 2026-11-28: the LP pad stayed open over a die
      // roll). Its own opener keeps its toggle; a box with its own Cancel (onCancel) and phone sheets are left alone.
      root.addEventListener('click', event => {
        const t = event.target, open = layer;
        if (!open?.classList?.contains('od-menu') || open.onCancel || open.contains(t) || !t.closest?.('button,[role="button"]')) return;
        const opener = open.opener, act = opener?.dataset?.act;
        if (opener && (opener.contains(t) || act && t.closest('[data-act]')?.dataset.act === act)) return;
        closeLayer();
      }, true);
      root.addEventListener('contextmenu', onContextMenu);
      // An open list closes on a right-click before any control below takes it (review #19: Token and the phases stopped it).
      // On the window: in DuelingBook's layout most of the screen is DuelingBook's own page under our view (its field, its columns), and
      // a right-click there closes the list too, as DuelingBook's own list did (a player's trial, 2026-11-27).
      window.addEventListener('contextmenu', event => {
        // A pad or wheel open over the list keeps its own right-click (Apply on an amount pad, close on a wheel).
        // A card of the list itself: its menu (a left click only reads it now: player, 2026-11-26).
        if (!viewer || drag || !shownView || press?.touch || event.pointerType === 'touch' || layer?.contains?.(event.target) || event.target.closest?.('.od-arc .od-card[data-card-id],.od-viewer .od-card[data-card-id],.od-fan .od-card[data-card-id]')) return;
        if (!root.contains(event.target) && (root.dataset.layout !== 'db' || !event.target.closest?.('#duel,#content'))) return;
        event.preventDefault(); event.stopPropagation(); closeLayer(); closeViewer();
      }, true);
      // The wheel anywhere over the field scrolls the card text (before DuelingBook's own preview gets it).
      let wheelTo = null;
      window.addEventListener('wheel', event => {
        // DuelingBook's layout has no text of ours on the left: the wheel goes on to content.js, which scrolls DuelingBook's own card
        // text (#preview_txt). Taken here, it scrolled nothing at all (a player's trial, 2026-11-27).
        if (!shownView || lastLay?.mode !== 'wide' || root.dataset.layout === 'db' || event.ctrlKey || event.metaKey || event.shiftKey || !event.deltaY || !event.target.closest?.('.od-stage') || event.target.closest('.od-viewer-grid,.od-tokens,.od-menu')) return;
        const box = [...shell.insp.querySelectorAll('.od-pane,.od-pane>.od-text')].reverse().concat(shell.insp).find(n => n.scrollHeight > n.clientHeight + 1);
        event.preventDefault(); event.stopPropagation();
        if (!box) return;
        const d = event.deltaMode === 1 ? event.deltaY * 32 : event.deltaY, going = wheelTo && wheelTo.box === box && Date.now() - wheelTo.at < 500;
        const top = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, (going ? wheelTo.top : box.scrollTop) + d));
        wheelTo = { box, top, at: Date.now() };
        box.scrollTo?.({ top, behavior: reduced() ? 'auto' : 'smooth' });
      }, { passive: false, capture: true });
      root.addEventListener('mouseover', event => refPeek(event.target.closest?.('.od-ref,.od-reflist button') || lastLay?.mode === 'compact' && event.target.closest?.('.od-log .od-e.play .cn:not(.hidden)') || null));
      root.addEventListener('mouseleave', () => refPeek(null));
      root.addEventListener('dblclick', onDoubleClick);
      root.addEventListener('pointerover', overQuick); root.addEventListener('pointermove', overQuick);
      root.addEventListener('pointerdown', event => { if (!event.target.closest?.('.od-quick')) hideQuick(); if (layer?.dbHover) closeLayer(); }, true);
      root.addEventListener('pointerleave', hideQuick);
      root.addEventListener('mousedown', onMouseDown);
      // After content.js has seen the same event (it only knows DuelingBook's own cards).
      root.addEventListener('mouseover', event => {
        const card = event.target.closest?.('.od-card[data-card-id]') || null, id = card?.dataset.cardId;
        if (card && card === shortcutCard && id === shortcutId) {
          // content.js clears its shortcut target on mouseout, even between two children of our card.
          if (!shortcutTimer && toldHover) doc.dispatchEvent(new CustomEvent('dblite-own-hover', { detail: { node: toldHover } }));
          return;
        }
        if (!card && !shortcutCard && !toldHover) return;
        clearTimeout(shortcutTimer);
        shortcutCard = card; shortcutId = id;
        shortcutTimer = setTimeout(() => {
          shortcutTimer = 0;
          tellHover(shownView && card?.isConnected && card.dataset.cardId === id ? findCard(id) : null);
        }, 0);
      });
      root.addEventListener('mouseleave', () => {
        clearTimeout(shortcutTimer); shortcutTimer = 0; shortcutCard = null; tellHover(null);
      });
      root.addEventListener('pointerdown', onPointerDown);
      root.addEventListener('pointerover', onPointerOver);
      root.addEventListener('pointerout', onPointerOut);
      root.addEventListener('dragstart', event => event.preventDefault());
      root.addEventListener('lostpointercapture', () => { if (drag) { clearDrag(); suppressClickUntil = Date.now() + 350; redraw(true); } });
      doc.body.append(root);
      if (window.ResizeObserver) {
        const observer = new ResizeObserver(changes => {
          if (layoutDirty || root.dataset.layout === 'db' || changes.some(change => change.target === shell.stage)) invalidateLayout();
        });
        observer.observe(shell.stage);
        const nativeStage = doc.getElementById('content');
        if (nativeStage) observer.observe(nativeStage);
      }
    }
    if (!toggle) {
      toggle = el('button', 'dblite-own-toggle', 'Spellspeed view'); toggle.type = 'button'; toggle.hidden = true;
      toggle.title = "Spellspeed's own duel view";
      toggle.addEventListener('click', () => setWanted(true)); doc.body.append(toggle);
    }
    if (!notice) { notice = el('div', 'dblite-own-toast'); notice.hidden = true; notice.style.bottom = 'auto'; notice.style.top = '34px'; doc.body.append(notice); }
  }
  function build(snap, lay) {
    if (!lay.place) tag(root, 'zoneOutline', window.DBLiteDbLayout?.zones?.(undefined, 'spellspeed') || 'theme');
    styled(root, '--ui', String(lay.ui));
    const vars = { '--pad': lay.pad, '--gg': lay.gg, '--lw': lay.left, '--rw': lay.endRail || lay.right, '--top': lay.top, '--bot': lay.bottom, '--cw': lay.cw, '--zw': lay.zw, '--ea': lay.endsAt, '--ends': lay.ends, '--ch': lay.ch,
      '--g': lay.gap, '--bw': lay.boardW, '--peek': lay.peekH, '--hw': lay.handW, '--hh': lay.handH, '--lp': lay.lpSize };
    for (const [key, value] of Object.entries(vars)) styled(root, key, `${value}px`);
    showColumns(lay);
    styled(root, '--defs', String(lay.db ? Math.min(1, lay.zw / lay.ch).toFixed(3) : 0.74));
    if (root.dataset.mode !== lay.mode) { root.dataset.mode = lay.mode; mark(root, 'log-open', false); hoverPop(null, null); }
    if (root.dataset.table !== table) applyTable();
    renderTurn(snap, lay);
    buildStage(snap, lay);
    if (lay.mode === 'wide' || lay.left) inspectorContent(shell.insp);
  }
  function expireAcks() { const now = Date.now(); for (const [id, at] of acks) if (now - at > 3000) acks.delete(id); }
  function viewerSig() {
    if (!viewer) return '';
    const pile = list(VIEWERS[viewer.key].pile(G));
    return `${viewer.key}:${G.viewing === viewer.title ? 1 : 0}:${pile.map(card => `${data(card, 'id')}${data(card, 'face_down') ? 'd' : ''}`).join(',')}`;
  }
  // What the side panel shows besides the duel's state, looked up at most twice a second.
  let sideAt = 0, sideText = '';
  function sideSig() {
    if (Date.now() - sideAt > 500) { sideAt = Date.now(); sideText = [...[1, 2].map(n => doc.querySelector(`#avatar${n} .image`)?.src)].join('|'); }
    return sideText;
  }
  let layoutDirty = true;
  function invalidateLayout() { layoutDirty = true; schedule(); }
  function redraw(force = false) {
    if (!doc.body) return;
    ensureNodes();
    const playing = inDuel(), screen = screenOf(), duel = playing || !!screen;
    const previousDuel = viewedDuel, sameDuel = previousDuel && playing && previousDuel.id === G.duelId && previousDuel.player === G.player1;
    if (!sameDuel) viewedDuel = !REPLAY && playing ? { id: G.duelId, player: G.player1 } : null;
    if (previousDuel && !sameDuel) {
      stopAcross(); closeLayer(); clearToasts();
      closedLists.clear(); viewer = listClosing = listAsked = null;
      pictureRun++; pics.clear(); listFaces.clear(); warmedDuel = warmedLists = null; deckPicturesFor = '';
      try { window.DBLiteAppearance?.closeDuel?.(); } catch (error) { warn(error); }
    }
    syncViewer();
    const reason = duel && wanted ? fallbackReason(G, false, viewer?.title || '') : '';
    const show = duel && wanted && !reason;
    if (!show && dialogShown) { dialogShown.box.remove(); dialogShown = null; }
    // Attributes are written only when they change (a MutationObserver saw hidden="" written every 400 ms on the front page).
    if (!show) { zoneMode = null; closeLayer(); clearDrag(); cancelPress(); hide(shell.pop, true); if (shownView) { stopAcross(); clearToasts(); stopAttack(); } }
    hide(root, !show); shownView = show;
    if (RP) mark(root, 'od-rp', true);
    if (root.hasAttribute('data-watch') !== (watching() || !!RP)) root.toggleAttribute('data-watch');
    // Spellspeed's "turn your phone sideways" hint is for DuelingBook's landscape stage, not this view.
    mark(doc.documentElement, 'dblite-own-on', show);
    hide(toggle, !enabled || !duel || show || !!reason);
    hide(notice, !reason); word(notice, reason ? `Showing ${reason}; Spellspeed's view comes back after it.` : '');
    speedUp(show);
    if (quick && quick.owner && (!show || !quick.owner.isConnected)) hideQuick();
    if (!show || screen) hookRest();
    // The DuelingBook look's copies stop with the view (Codex review #2); they start again with it.
    if (!show && root.dataset.look) window.DBLiteDbLayout?.off(root);
    if (!show) { if (!duel) { deckSeen = null; handOrder = []; } for (const node of [...carried.keys()]) dropCarry(node); markSent(); lastSig = ''; lastMode = ''; fx.stop(); return; }
    // Keep the last usable geometry while the browser has no drawable surface.
    if (doc.visibilityState === 'hidden' || innerWidth < 280 || innerHeight < 320) { layoutDirty = true; return; }
    if (layoutDirty && window.ResizeObserver && root.dataset.mode) {
      // A collapsed stage keeps the last geometry, unless the window now wants another mode: shrunk to a narrow window, the old wide
      // columns leave the stage 0 px wide, and waiting for it kept the old layout for ever (seen live: 640 x 360, the board drawn wide
      // over the log).
      const rect = shell.stage.getBoundingClientRect();
      if ((!rect.width || !rect.height) && layout(innerWidth, innerHeight).mode === root.dataset.mode) return;
    }
    if (layoutDirty) { force = true; lastMode = ''; measured = null; stageSeat = ''; layoutDirty = false; }
    fx.wake();
    expireAcks();
    if (!viewer) mark(root, 'peek', false);
    if (screen) {
      window.DBLiteDbLayout?.off(root);
      const lay = layout(innerWidth, innerHeight), sig = [screen, screenSignature(screen), innerWidth, innerHeight, sideSig(), playerName(G.player1), playerName(G.player2)].join('\u00a7');
      if (sideDrag && sideDrag.screen === screen && Date.now() - sideDrag.at < 15000 || !force && sig === screenSig) return;
      if (viewer) closeViewer(false);
      zoneMode = null; hideQuick(); for (const node of [...carried.keys()]) dropCarry(node);
      screenSig = sig; lastSig = ''; lastMode = ''; lastLay = lay; root.dataset.screen = screen;
      showColumns(lay);
      styled(root, '--ui', String(lay.ui)); stageSeat = '';
      const vars = { '--pad': lay.pad, '--gg': lay.gg, '--lw': lay.left, '--rw': lay.right, '--top': lay.top, '--bot': lay.bottom, '--cw': lay.cw, '--ch': lay.ch };
      for (const [key, value] of Object.entries(vars)) styled(root, key, `${value}px`);
      root.dataset.mode = lay.mode; if (root.dataset.table !== table) applyTable();
      mountedTools?.remove();
      mountedTools = null;
      mark(root, 'od-controls-header', false);
      renderTurn(snapshot(), lay); buildScreen(screen, lay);
      return;
    }
    if (screenSig) { screenSig = ''; delete root.dataset.screen; lastSig = ''; }
    withBoard(() => drawBoard(force));
  }
  function drawBoard(force) {
    const height = innerHeight - (RP ? BAR : 0), base = layout(innerWidth, height), native = window.DBLiteDbLayout?.lay(base, root, true, RP && !SHOW ? { height, board: window.DBLiteRules?.duelBoard?.(RP.world) || '', format: RP.world?.duelFormat || '' } : undefined);
    if (native?.waiting) { layoutDirty = true; return; }
    // The Spellspeed look on the Classic board (Pendulum Zones) or in a Speed Duel (Skill cards): an outer column each side.
    const snap = snapshot(), outer = !native && (snap.shape?.pendulum === 'apart' || !!snap.shape?.skill);
    const grid = outer ? layout(innerWidth, height, 0, 9) : base;
    const mobile = grid.mode === 'phone' || doc.documentElement.classList.contains('dbetter-phone');
    const lay = native || (mobile ? grid : resizeLayout(height, grid));
    const sig = [signature(snap), innerWidth, innerHeight, lay.mode, lay.cw, lay.ch, lay.handW, lay.zw, lay.handRoom, lay.endsAt, lay.left, lay.right, lay.endRail, !!lay.columnMax, !!root.dataset.space, lay.place || '', zoneMode ? zoneMode.zones.join() : '', viewerSig(), [...acks.keys()].join(), lay.db ? sideSig() : ''].join('\u00a7');
    // No rebuild under a pressed or dragged card; the release redraws.
    if (!force && (sig === lastSig || drag || (press && Date.now() - press.t < 3000))) return;
    if (layer?.querySelector?.('.od-phasepick') && layer.dataset.turn !== turnKey(snap)) closeLayer();
    const before = lastMode === lay.mode && !drag ? measured || measure() : null;
    measured = null;
    if (drag) drag.hand = null;
    // On a direct seek or a new stage size, reused hand cards must occupy the same slots as fresh ones on the first paint.
    if (RP && (lastLay?.place !== lay.place || lastLay?.stageW !== lay.stageW || lastLay?.stageH !== lay.stageH)) RP.snapHand = true;
    mark(root, 'od-rp-hand-snap', !!RP?.snapHand);
    lastSig = sig; lastMode = lay.mode; lastLay = lay; touched = 0;
    if (quick && !quick.owner?.isConnected) hideQuick();
    // A build that fails half way is built again at the next redraw.
    try { build(snap, lay); } catch (error) { lastSig = ''; throw error; }
    mark(root, 'od-choosing', !!zoneMode);
    // The 3D table is optional: whatever it throws, the figures, places and readers below are still told (review #15).
    try { window.DBLiteSpace?.draw(); } catch (error) { warn(error); }
    castSync(before);
    // Nothing built, replaced or moved: nothing to animate, and every card's place is as it was.
    const life = lifeChange(snap);
    if (!before) handSeen = new Set([...shell.stage.querySelectorAll('.od-hand>.od-card')].map(node => node.dataset.key));
    else if (touched || carried.size || handFrom.size || turning.size) flip(before);
    if (before) pileFlights(before);
    notePlaces(); warmOwn(); warmLists();
    for (const cell of shell.stage.querySelectorAll('[data-pile]')) mark(cell, 'opened', !!viewer && viewer.key === cell.dataset.pile);
    lifeEffect(life); sayTurn();
    if (RP) try { replayDbParts(snap); } catch (error) { warn(error); }
    if (carried.size) markSent();
    if (pend.marks.size || pend.pill && !pend.pill.hidden) pendTick(true);
    if (endCard) updateEndCard();
    watchSoon();
  }
  function schedule() {
    if (redrawQueued) return;
    redrawQueued = true;
    const run = () => { redrawQueued = false; try { redraw(); } catch (error) { warn(error); } };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run); else setTimeout(run, 16);
  }
  // Wrap a DuelingBook function: our note is read before it runs (in its own try), the original runs and its result is
  // returned untouched, then the log and the redraw run in `finally`, guarded. Chain-aware (rules.hasHook) with one
  // marker per function, so the 400 ms check never wraps twice, also under other extensions' wrappers.
  const hookCalls = {};
  const locked = new Set(); // functions DuelingBook made read-only: left alone
  function hook(name, before, after) {
    const current = window[name], marker = `dbliteOwnDuel_${name}`;
    if (typeof current !== 'function' || locked.has(name) || rules?.hasHook?.(current, marker) || current[marker]) return;
    // Another script's wrapper on top of ours hides our marker, so the periodic check wraps again (seen 2026-11-24 with a
    // hand-made duelResponse wrapper: every play logged twice). An inner wrapper of ours therefore passes straight through
    // while an outer one is handling the same call (same first argument).
    const wrapped = function (...args) {
      const stack = hookCalls[name] || (hookCalls[name] = []);
      if (stack.length && stack[stack.length - 1] === args[0]) return current.apply(this, args);
      stack.push(args[0]);
      let note = null;
      try {
        if (before) { try { note = before(args); } catch (error) { warn(error); } }
        return current.apply(this, args);
      } finally {
        stack.pop();
        try { after?.(args, note); } catch (error) { warn(error); }
      }
    };
    if (rules?.markHook) rules.markHook(wrapped, current); else Object.defineProperty(wrapped, 'dbliteOriginal', { value: current });
    Object.defineProperty(wrapped, marker, { value: true });
    try { window[name] = wrapped; } catch { locked.add(name); }
  }
  function hookAll() {
    hook('endAction', null, () => { settle(); trackTurn(); schedule(); if (playQ.out || playQ.q.length) pumpSoon(0); });
    // The note goes in the queue before DuelingBook's handler runs, which may finish the action synchronously.
    hook('duelResponse', args => {
      const d = args[0]; noteSeconds(d);
      acknowledgePlay(d);
      const note = noteBefore(d);
      if (note) {
        if (note.who === 'me' && (note.play === 'Attack' || note.play === 'Attack directly')) note.struck = tookEarly(note);
        if (handMove(note.play)) { note.waitForHand = typeof window.toHand === 'function'; handNotes.set(d, note); }
        try { note.board = fxBoard(note.play, note.user); } catch (error) { warn(error); }
        pendingNotes.push(note);
      }
      return note;
    }, args => { if (whoOf(args[0]?.username) === 'me') acks.clear(); schedule(); if (playQ.out || playQ.q.length) pumpSoon(0); if (pend.marks.size || pend.pill) pendTick(); });
    // Whether a play of ours reached DuelingBook's server (the play queue waits for its answer only then).
    hook('Send', args => {
      const m = args[0], command = m?.action === 'Duel' && commandOf(m);
      if (!command) return null;
      command.order = ++playQ.sent;
      const flight = playQ.sending;
      if (flight && flight.item.track !== false && !flight.request) flight.request = command;
      else { playQ.outside.push({ ...command, at: Date.now(), scope: playScope() }); if (playQ.outside.length > 8) playQ.outside.shift(); }
      return null;
    }, null);
    hook('watchDuelResponse', args => { liveBanished = new WeakMap(); joinTurn = args[0]?.status === 'Dueling' ? Number(args[0]?.turnCount) || 0 : 0; return null; }, args => { joined(args[0]); schedule(); });
    // Find a card shows its result through DuelingBook's preview, hidden under this view: show it in our card panel.
    hook('previewFront', null, args => {
      if (!shownView || lastLay?.mode !== 'wide' || !doc.querySelector('.dblite-card-search')?.matches(':hover,:focus-within')) return;
      const found = cardCatalog().names.get(refKey(args[0]?.data?.('name')));
      if (found) { pair = { a: { data: found }, b: null }; inspectorContent(shell.insp); }
    });
    // Shown when DuelingBook itself shows it, in its turn in the queue.
    // Capture the source when the queued action actually starts, before removal and the hand shuffle.
    hook('toHand', ([, d]) => {
      const note = handNotes.get(d);
      if (note) {
        note.waitForHand = false;
        delete note.remembered;
        Object.assign(note, noteBefore(d));
      }
    }, null);
    hook('toHandFromBanished', ([p, d]) => {
      const note = handNotes.get(d), card = note?.card;
      if (card && includes(p?.banished_arr, card) && data(card, 'face_down') &&
          (window.show_cards === 2 || window.show_cards && window.isPlayer1?.(p.username))) note.told ||= nameOf(card);
    }, null);
    hook('removeFromBanished', ([p, d]) => {
      const card = list(p?.banished_arr).find(c => data(c, 'id') === d?.id);
      if (card) liveBanished.delete(card[0]);
    }, null);
    hook('revealAndToHand', args => { revealAdd(args[0], args[1], args[2]); return null; }, null);
    hook('targetCardResponse', args => { targetEffect(args[0], args[1]); return null; }, null);
    hook('declare', args => { revealDeclared(args[0], args[1]); if (args[1]) playEffect({ play: 'Declare', id: args[1].id }); return null; }, null);
    hook('shuffleDeck', null, args => shuffleDeckEffect(args[0]));
    hook('applyEffect', args => { dbApplied(args[1]); return null; }, null);
    hook('beginNextDuel', () => { liveBanished = new WeakMap(); deckSeen = null; handOrder = []; forgetShownOrder(); liveGame++; for (const d of drawsAt) d.node?.remove(); drawsAt = []; return null; }, clearPreviousEndCard);
    // A watched match can also go straight back to RPS through DuelingBook's own play handler.
    hook('initRPSStart', null, clearPreviousEndCard);
    // A reset (Solo's New hand, DuelingBook's Reset): a game of its own, so the Watcher shows no effect of the hand before (a player's
    // trial, 2026-11-27); the Watcher's own memory of it goes too.
    hook('resetGame', () => { if (RP) return null; handOrder = []; forgetShownOrder(); liveGame++; for (const d of drawsAt) d.node?.remove(); drawsAt = []; try { window.DBLiteWatch?.reset?.(); } catch (error) { warn(error); } schedule(); return null; }, null);
    // From DuelingBook's own call: the gather on the cards as they are shown; the spread once its new order is there (shuffleCheck, here
    // for a shuffle it finished at once, in organizeHand after its 0.25 s tween). shuffleHand2: a Shuffle hand play; shuffleHand: the
    // shuffle DuelingBook makes after a card came to the hand (from the Graveyard, banished, the Deck, a Reveal), new ids and a new
    // order (seen live 2026-11-29, Solo: 1..5 became 501..505); with fewer than 2 cards DuelingBook does not show it either.
    for (const name of ['shuffleHand2', 'shuffleHand']) hook(name, args => { if (args[0] === G.player1) { shuffledAt = Date.now(); handOrder = []; forgetShownOrder(); } try { shuffleStart(args[0]); } catch (error) { warn(error); } return null; }, args => shuffleCheck(args[0]));
    hook('organizeHand', null, args => { if (shufs.size) shuffleCheck(args[0]); });
    hook('determineWinner', args => { const d = args[0] || {}, me = playerName(G.player1), flip = d.player2 === me; rpsResult = { at: Date.now(), duel: G.duelId, winner: d.winner || '', me: flip ? d.player2_choice : d.player1_choice, opp: flip ? d.player1_choice : d.player2_choice }; return null; }, () => { redraw(true); setTimeout(() => redraw(true), 3700); });
    // duelOver: a watcher's #over was shown just before it (a bare jQuery show, no call of its own).
    for (const name of ['duelOver', 'displayBox', 'getConfirmation', 'getInput', 'getComboBox', 'errorE', 'showDuelOver']) hook(name, null, () => setTimeout(() => { try { if (G.duel_active === false) redraw(); updateDialog(); } catch (error) { warn(error); } }, 0));
    hook('dieRoll', args => { rollDie(args[0], args[1]); return null; }, null);
    hook('coinFlip', args => { flipCoin(args[0], args[1]); return null; }, null);
    hook('thinking', null, args => signalled(args[0], 'think'));
    hook('typingE', null, args => { if (args.length > 1 && args[0] && typeof args[0] === 'object') typedAt.set(args[0], Date.now()); });
    hook('allGood', null, args => signalled(args[0], args[1]?.long ? 'keep' : 'ok'));
    hook('watchChatPrint', null, args => addWatchChat(args[0]));
    hook('duelChatPrint', null, args => addChat(args[0]));
    watchLines();
  }
  function tick() {
    if (REPLAY) { if (RP) { redraw(); if (shownView) try { updateDialog(); updateUsed(); } catch (error) { warn(error); } } return; }
    hookAll();
    try { settle(); trackTurn(); settleCarried(); } catch (error) { warn(error); }
    redraw();
    if (shownView) try { updateSocial(); } catch (error) { warn(error); }
    try { updateDialog(); updateUsed(); } catch (error) { warn(error); }
    // Chat bubbles at the players' avatars (chat-bubbles.js): plain copies of the newest chat lines, who is typing, who signals.
    if (window.DBLiteBubbles) try { const seat = (p, n) => ({ name: playerName(p), typing: statusOf(n) === 'Typing…', signal: p ? signalOf(p) : '' });
      window.DBLiteBubbles.sync({ root: shownView ? root : null, layout: root?.dataset.layout === 'db' ? 'db' : lastLay?.mode || '', watching: watching(), me: seat(G.player1, 1), opp: seat(G.player2, 2),
        chat: entries.slice(-12).filter(e => e.type === 'chat').map(e => ({ who: e.who, name: e.name, text: e.text, at: e.at })) }); } catch (error) { warn(error); }
  }
  window.addEventListener('resize', invalidateLayout);
  // A pinch zoom or a zoom change resizes the visual viewport without a window resize.
  try { window.visualViewport?.addEventListener('resize', invalidateLayout); } catch {}
  window.addEventListener('pageshow', invalidateLayout);
  doc.addEventListener('visibilitychange', () => { layoutDirty = true; if (doc.hidden) fx.stop(); else schedule(); });
  window.addEventListener('pointermove', event => { try { onPointerMove(event); } catch (error) { warn(error); } });
  window.addEventListener('pointerup', event => { try { onPointerUp(event); } catch (error) { warn(error); clearDrag(); } });
  window.addEventListener('pointercancel', () => { cancelPress(); if (clearDrag()) redraw(true); });
  window.addEventListener('blur', () => { cancelPress(); if (clearDrag()) redraw(true); });
  // The key that began a see-through, so a binding changed meanwhile still ends it on keyup (Codex audit #9).
  let peekDown = '';
  // Space sees through the open list (Spellspeed's see-through key); a second press brings it back.
  window.addEventListener('keydown', event => {
    if (event.dbliteForwarded) return; // the DuelingBook look's copy passed it on (db-mirror.js)
    if (event.key !== (config.keys?.peek || ' ') || !shownView || !viewer || config.peekKey === false || event.ctrlKey || event.altKey || event.metaKey || event.target?.closest?.('input,textarea,select,button,[role="button"],[contenteditable]')) return;
    event.preventDefault(); event.stopImmediatePropagation(); peekDown = event.key;
    if (!event.repeat) {
      const peek = root.classList.toggle('peek');
      shell.stage.querySelector(':scope > :is(.od-viewer,.od-arc,.od-fan)')?.toggleAttribute('inert', peek);
    }
  }, true);
  window.addEventListener('keyup', event => { if (peekDown && event.key === peekDown) { peekDown = ''; event.preventDefault(); event.stopImmediatePropagation(); } }, true);
  window.addEventListener('keydown', event => {
    if (event.dbliteForwarded) return; // the DuelingBook look's copy passed it on (db-mirror.js)
    if (event.key !== 'Escape' || !shownView || dialogShown) return;
    if (attachRun) attachRun++;
    if (drag) { clearDrag(); redraw(true); }
    else if (layer?.dismissCard?.()) { event.preventDefault(); event.stopImmediatePropagation(); return; }
    else if (layer) closeLayer();
    else if (ask(() => window.DBLiteWatch?.drawerOpen?.(), false)) ask(() => window.DBLiteWatch.drawer(false), false);
    else if (social.panel) openPanel('');
    else if (pair) { pair = null; inspectorContent(shell.insp); }
    else if (zoneMode) { zoneMode = null; redraw(true); }
    else if (viewer) closeViewer();
    else root.classList.remove('log-open');
  }, true);
  // A finish chosen (here or in Customize): the cards are drawn again with it.
  window.addEventListener('dblite-rarity', () => { if (shownView) { lastSig = ''; schedule(); } });
  window.addEventListener('message', event => {
    if (event.source !== window || event.data?.type !== 'DBLITE_SETTINGS') return;
    // The see-through key and its switch are read from the new settings too (Codex audit #9: the old binding stayed in this tab).
    for (const key of ['keys', 'peekKey', 'dropWheel', 'doubleClick', 'doubleClickPiles', 'doubleClickSet', 'declare', 'effectText', 'effectOcg', 'effectColors', 'declareEffects', 'effectGuess', 'ownSounds', 'vfxVolume', 'animations']) if (key in (event.data.settings || {})) config[key] = event.data.settings[key];
    // Once: Guess which effect was switched on by the Vivid/Full show level until 2026-11-27; it starts off again, the player's to set.
    try { if (!localStorage.getItem('spellspeed-guess-own')) { localStorage.setItem('spellspeed-guess-own', '1'); if (config.effectGuess === true) { config.effectGuess = false; window.postMessage({ type: 'DBLITE_QUICK', effectGuess: false }, location.origin); } } } catch {}
    // The table may already be visible when the player first enables its looks.
    const looks = window.DBLiteLooks;
    if (style && root && looks && looks.root() !== root) style.textContent = looks.attach({ style, css: CSS, setTable, root: () => root });
    const on =event.data.settings?.ownDuelView === true;
    if (on !== enabled) { if (on) { enabled = true; setWanted(true); } else { setWanted(false); enabled = false; if (root) { redraw(true); hide(toggle, true); } } }
  });
  window.addEventListener('message', event => {
    if (event.source !== window || event.data?.type !== 'DBLITE_SCREENS_READY') return;
    if (root) redraw(true);
  });
  setInterval(tick, 400);
  tick();
  if (REPLAY) window.DBLiteReplayText?.subscribe(text => { try { startReplay(text); } catch (error) { warn(error); } });
  window.DBLiteOwnDuel = {
    miniRows, fullLog,
    snapshot, signature, layout, handSteps, handPlan, freeZones, menuEntries, pileEntries, busy, fallbackReason, cardView, selectId, locate,
    findCard, canSee, read: id => { const card = findCard(id); if (!card || !canSee(card)) return undefined; inspectCard(card); return true; }, noteBefore, resolveEntry, dropTargets, targetAction, chipChoices, sourceFrom,
    drop: dropOn, dropAt: (cardId, key, mods = {}, x = 0, y = 0) => { const source = sourceOfId(cardId); if (!source) return ''; source.targets = dropTargets(source); return finishDrop(source, key, mods, x, y); },
    entries: () => entries.map(e => ({ ...e })), systemLine: addSystem, sendChat, quickChat: anchor => quickChat(anchor), openViewer: key => openViewer(key), togglePile: key => { if (!shownView || !VIEWERS[key]) return false; if (viewer?.key === key) closeViewer(); else openViewer(key); return true; }, closeViewer: () => closeViewer(),
    redraw, show: () => setWanted(true), hide: () => setWanted(false), fx: fx.api, cardText,
    // Customize → Motion → Animations (DBM): 'db' or 'spellspeed', one per look ('db' or 'spellspeed'; none given: the look shown now).
    animations: { get: look => animFor(look), set: setAnim, look: lookNow, table: () => ({ ...DBM }) }, dbMotion,
    // Customize → Card menu (appearance.js): the plays it lists, the player's order (null: DuelingBook's), saving and the reset.
    // kind: 'monster' or 'spell' (Spell/Trap); plays() and defaults() with no kind: every play of both.
    cardMenu: { kinds: () => [...MENU_KINDS], plays: kind => kindPlays(kind).map(([play, label]) => ({ play, label })), defaults: MENU_DEFAULT, read: readMenu, save: saveMenu,
      reset: resetMenu, clean: cleanMenu, arrange: arrangeMenu, kindOf: id => { const card = findCard(id); return card ? kindOf(card) : null; }, key: MENU_KEY },
    state: () => ({ shown: shownView, wanted, zoneMode: !!zoneMode, viewer: viewer?.key || null, fan: false, table,
      mode: lastLay?.mode || null, dragging: !!drag, speed: RP ? RP.speed : 1, scrubbing: !!RP && Object.values(RP.scrub || {}).some(Boolean) })
  };
  // Test hooks for queued and sent plays.
  Object.defineProperties(window.DBLiteOwnDuel, {
    plays: { value: () => ({ waiting: playQ.q.map(item => item.label), out: playQ.out?.item.label || '' }) },
    clearPlays: { value: () => { dropPlays(false); playQ.out = null; pendTick(); } },
    pending: { value: () => ({ marks: [...pend.marks.keys()], pill: pend.pill && !pend.pill.hidden ? pend.pill.textContent : '' }) },
    // The card panel's fit rules (fitPanel), for tests.
    panelFit: { value: { nameFit, textFit, artFit, shortArt, wholeLines, fitPrint, fitPrintSoon, printFlush: printMeasure, printKept: () => printFits.size, printWaiting: () => printWait.size } }
  });
})();
