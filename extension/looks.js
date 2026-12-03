// Looks for Spellspeed's own duel view (opt-in with the setting `looks`; off by default). Design: docs/spellspeed-themes.md.
// A look is plain data: colours, table, zones, lettering, sounds. Nothing in it is ever used as CSS, HTML or an address:
// clean() builds a new look from known fields (colours are #rrggbb, everything else a listed word or a number in a range)
// and is run on every import and on every read from storage. own-duel.js hands its style sheet to attach() and gets it back.
(() => {
  'use strict';
  if (window.DBLiteLooks) return;
  let config = {};
  try { config = JSON.parse(document.currentScript?.dataset.settings || '{}'); } catch {}
  const KEY = 'dblite-looks', MAX_TEXT = 8000, MAX_OWN = 20, PREFIX = 'SSLOOK1.';

  // ---------- The format ----------
  const COLOURS = { page: '#0f1426', panel: '#1a2240', line: '#2e3960', ink: '#f2f5fb', dim: '#8693b4', accent: '#ffbe3d', me: '#ffbe3d', opp: '#f2604e', legal: '#6fe39a', extra: '#9a6bff', table: '#1d2a55' };
  const TABLES = ['plain', 'crystal', 'workshop', 'astrolabe'], PATTERNS = ['none', 'weave', 'grid', 'diagonal', 'rings'], ZONES = ['line', 'corners', 'filled'];
  const FONTS = { spellspeed: 'Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif', plain: '"Segoe UI",system-ui,sans-serif', book: 'Cambria,"Times New Roman",serif', round: '"Trebuchet MS","Segoe UI",sans-serif', typewriter: 'Consolas,"Courier New",monospace' };
  const CUES = ['draw', 'normal_summon', 'special_summon', 'facedown', 'activate', 'declare', 'continuous', 'move', 'grave', 'banish', 'shuffle', 'shuffle_hand', 'attack', 'lifepoints', 'lifepoints_gain', 'lifepoints_end',
    'turn_chime', 'phase', 'ok', 'thinking', 'target', 'flip', 'reveal', 'switch', 'counter', 'shred', 'dice', 'coinstart', 'coinflip', 'win', 'lose', 'partner_found', 'hurry_up', 'decided', 'chatinbound', 'chatoutbound'];
  const object = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const own = (v, key) => Object.hasOwn(object(v), key) ? v[key] : undefined;
  const pick = (v, words, fallback) => typeof v === 'string' && words.includes(v) ? v : fallback;
  const number = (v, low, high, fallback) => typeof v === 'number' && Number.isFinite(v) ? Math.min(high, Math.max(low, Math.round(v * 2) / 2)) : fallback;
  const label = v => typeof v === 'string' ? v.replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim().slice(0, 32) : '';
  // A new look from known fields only; throws a sentence for the player when it cannot be used.
  function clean(value) {
    if (own(value, 'spellspeedLook') !== 1) throw Error('This is not a Spellspeed look.');
    const name = label(own(value, 'name'));
    if (!name) throw Error('This look has no name.');
    const look = { spellspeedLook: 1, name, colours: {}, table: {}, zones: {}, font: pick(own(value, 'font'), Object.keys(FONTS), 'spellspeed'), sounds: { set: pick(own(own(value, 'sounds'), 'set'), ['player', 'expressive', 'mellow'], 'player'), cues: {} } };
    for (const key of Object.keys(COLOURS)) {
      const c = own(own(value, 'colours'), key);
      if (c !== undefined && (typeof c !== 'string' || !/^#[0-9a-f]{6}$/i.test(c))) throw Error(`The colour "${key}" is not like #1a2b3c.`);
      look.colours[key] = (c || COLOURS[key]).toLowerCase();
    }
    const t = own(value, 'table'), z = own(value, 'zones'), cues = own(own(value, 'sounds'), 'cues');
    look.table = { base: pick(own(t, 'base'), TABLES, 'plain'), pattern: pick(own(t, 'pattern'), PATTERNS, 'none'), strength: number(own(t, 'strength'), 0, 100, 40), light: number(own(t, 'light'), 0, 100, 50) };
    look.zones = { style: pick(own(z, 'style'), ZONES, 'line'), radius: number(own(z, 'radius'), 0, 12, 3), line: number(own(z, 'line'), 1, 3, 1.5), fill: number(own(z, 'fill'), 0, 30, 8) };
    for (const cue of CUES) { const g = own(cues, cue); if (g !== undefined) look.sounds.cues[cue] = number(g, 0, 150, 100); }
    // Dark looks only for now (cards, shadows and captions are drawn for a dark table), and always readable.
    const c = look.colours;
    if (Math.max(lab(c.page)[0], lab(c.panel)[0], lab(c.table)[0]) > 0.5) throw Error('The page, panels and table must stay dark for now.');
    if (Math.min(contrast(c.ink, c.page), contrast(c.ink, c.panel)) < 7 || Math.min(contrast(c.dim, c.page), contrast(c.dim, c.panel)) < 3) throw Error('The text would be hard to read on these backgrounds.');
    if (Math.min(contrast(c.me, c.page), contrast(c.opp, c.page), contrast(c.accent, c.page)) < 3) throw Error('A player or highlight colour would be hard to see.');
    if (contrast(c.legal, c.table) < 4 || Math.min(contrast(c.me, c.table), contrast(c.opp, c.table)) < 2.5 || contrast(c.extra, c.table) < 2) throw Error('The zones would be hard to see on this table.');
    if (Math.hypot(...lab(c.me).map((v, i) => v - lab(c.opp)[i])) < 0.1) throw Error('Your colour and the opponent’s are too close.');
    return look;
  }
  function parse(text) {
    let s = typeof text === 'string' ? text.trim() : '';
    if (!s) throw Error('Paste a look code, or choose a look file.');
    if (s.length > MAX_TEXT) throw Error('This is too long to be a look.');
    if (s.startsWith(PREFIX)) {
      try { s = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(s.slice(PREFIX.length).replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0))); } catch { throw Error('This look code is damaged.'); }
    }
    let value;
    try { value = JSON.parse(s); } catch { throw Error('This is not a Spellspeed look.'); }
    return clean(value);
  }
  const toFile = look => JSON.stringify(clean(look), null, 2) + '\n';
  const toCode = look => PREFIX + btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(clean(look))))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  // ---------- Colours (OKLab) ----------
  const channels = hex => [1, 3, 5].map(i => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  function lab(hex) {
    const [r, g, b] = channels(hex), l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  }
  function hexOf([L, a, b]) {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return '#' + [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
      .map(v => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055))).toString(16).padStart(2, '0')).join('');
  }
  const luminance = hex => { const [r, g, b] = channels(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const alpha = (hex, percent) => hex + Math.round(255 * Math.min(100, Math.max(0, percent)) / 100).toString(16).padStart(2, '0');

  // The view's own shades, by what they are for. A look gives each role one colour; a shade keeps its distance from it.
  const ROLES = {
    page: ['0f1426', '0a0e1c', '080c18', '0b1020', '0b1022', '0a1024', '0b0d10', '070908', '0d1228', '080d1e', '050813'], panel: ['1a2240', '141a30', '121a30', '151c36', '171e38', '1b2444', '26305a', '151c38'], line: ['2e3960', '252e50', '3d4a78', '5a6aa6', '2c3765', '2a3358'],
    ink: ['f2f5fb', 'dfe5f2', 'cdd5e6', 'dfe5f5', 'c6cfe4', 'f2f4ef', 'c9d2ea', 'e6ebf7'], dim: ['8693b4', 'a5b0cc', '94a0bf', '6d7899', '8f98b0', '56617f', '8fa0d0', '6f7d76', 'b8c0b9'],
    accent: ['ffbe3d', 'ffcf6b', 'ffcb57', 'ffd25a', 'ffe0a0', 'd6a23e', 'c9952f', '4f452c', '4b3d1c', '221e14', 'c99a2e', 'f0c860', '8a7038', '655326', '6b592a', '4d4021', '2c2619', 'c9b88f', 'e0b040', 'ffd98a'], opp: ['f2604e', 'ff7b69', 'ff5a4a', 'ff8a78', 'ff6a55', 'b9453b', '573a35', 'ff8472', 'ff8f7d', '4a2730', '7a3a42', 'ff9d8f'],
    legal: ['6fe39a', '56c98a', '2c5f47', '1f4630', '4d8a63', '2b5f41', '3a9a5f', '8fe0ac', '4fc07c', '7ed08a', '4fa97a', '3a7a5b', '7fe0ab'], extra: ['9a6bff', '8a62e6', '2d2460', '6a55c0'], watch: ['6cb8ff', '4aa3ff', '3f7fc4', '22406b'],
  };
  const ROLE_OF = new Map(Object.entries(ROLES).flatMap(([role, list]) => list.map(hex => [hex, role])));
  // The same gold marks you and whatever is chosen or pressed: rules about your side take "me", the others "accent".
  // --ink is the ink of one player's row or plate.
  const MINE = /\.me\b|"me-|od-me\b/;
  function shade(hex, role, look) {
    const watch = role === 'watch', target = look.colours[watch ? 'me' : role], base = watch ? '#6cb8ff' : COLOURS[role];
    if (target === base) return '#' + hex;
    const [L, a, b] = lab('#' + hex), [L0, a0, b0] = lab(base), [L1, a1, b1] = lab(target), c0 = Math.hypot(a0, b0), c1 = Math.hypot(a1, b1), ratio = c0 > 0.004 ? Math.hypot(a, b) / c0 : 1, turn = c0 > 0.004 ? Math.atan2(b, a) - Math.atan2(b0, a0) : 0, h = Math.atan2(b1, a1) + turn;
    return hexOf([Math.min(1, Math.max(0, L1 + L - L0)), c1 * ratio * Math.cos(h), c1 * ratio * Math.sin(h)]);
  }
  function recolour(css, look) {
    const font = FONTS[look.font];
    const out = css.replace(/([^{}]*)\{([^{}]*)\}/g, (all, selector, body) => `${selector}{${body.replace(/#([0-9a-f]{6})([0-9a-f]{2})?\b/gi, (hex, rgb, a = '', at) => {
      const role = ROLE_OF.get(rgb.toLowerCase());
      return role ? shade(rgb.toLowerCase(), role === 'accent' && (MINE.test(selector) || body.slice(0, at).endsWith('--ink:')) ? 'me' : role, look) + a : hex;
    })}}`);
    return (look.font === 'spellspeed' ? out : out.replace(/Bahnschrift,(?:"DIN Alternate",)?["']Segoe UI["'],system-ui,sans-serif/g, font)) + table(look) + zones(look) + (look === fromTheme ? scene(look) : '');
  }
  // The flat table and its zones (the 3D tables keep their own surface and slots).
  function table(look) {
    const { table: c, ink, page } = look.colours, t = look.table, [L, a, b] = lab(c), k = t.strength / 100, dark = 1 - 0.0045 * t.light, edge = hexOf([L * dark, a * dark, b * dark]), centre = hexOf([Math.min(0.55, L * (1 + 0.0022 * t.light)), a, b]), on = p => alpha(ink, p * k), under = p => alpha(page, p * k);
    const patterns = {
      none: [], weave: [`repeating-linear-gradient(0deg,${on(5)} 0 1px,#0000 1px 4px)`, `repeating-linear-gradient(90deg,${under(26)} 0 1px,#0000 1px 4px)`],
      grid: [`repeating-linear-gradient(0deg,${on(9)} 0 1px,#0000 1px 40px)`, `repeating-linear-gradient(90deg,${on(9)} 0 1px,#0000 1px 40px)`],
      diagonal: [`repeating-linear-gradient(135deg,${on(7)} 0 1px,#0000 1px 12px)`], rings: [`repeating-radial-gradient(circle at 50% 50%,${on(8)} 0 1px,#0000 1px 64px)`],
    };
    return `\n.dblite-own[data-table=plain] .od-stage{background:${[...patterns[t.pattern], `radial-gradient(ellipse 75% 70% at 50% 50%,${centre},${edge} 88%)`].join(',')}!important}`;
  }
  function zones(look) {
    const z = look.zones, c = look.colours, cell = '.dblite-own[data-table=plain] .od-board .od-cell', sides = [['[data-spot^="me-"]', c.me], ['[data-spot^="opp-"]', c.opp], [':is([data-spot$="-ll"],[data-spot$="-lr"])', c.extra]];
    const paint = (selector, colour) => {
      const fill = alpha(colour, z.fill), line = alpha(colour, 78);
      if (z.style === 'filled') return `${selector}{background:${alpha(colour, Math.max(6, z.fill))};box-shadow:none}`;
      if (z.style === 'line') return `${selector}{background:${fill};box-shadow:inset 0 0 0 ${z.line}px ${line}}`;
      const corner = (x, y) => `linear-gradient(${line},${line}) ${x} ${y}/18% ${z.line}px no-repeat,linear-gradient(${line},${line}) ${x} ${y}/${z.line}px 18% no-repeat`;
      return `${selector}{background:${['0 0', '100% 0', '0 100%', '100% 100%'].map(at => corner(...at.split(' '))).join(',')},${fill};box-shadow:none}`;
    };
    // While watching, the view paints the player at the bottom blue: with a look they take its first player colour.
    return `\n${cell}{border-radius:${z.radius}px}\n` + sides.map(([s, colour]) => paint(`${cell}${s}:not(.lit):not(.blank)`, colour)).join('\n') + '\n' + paint(`.dblite-own[data-watch][data-table=plain] .od-board .od-cell[data-spot^="me-"]:not(.lit):not(.blank)`, c.me);
  }

  // ---------- DBuddy's theme (user, 2026-11-25): its palette, read from the page, and its own scene seen behind the board ----------
  // Nothing of DBuddy's is copied or changed: its colours are read where it puts them for the page (--dbt-*), and the layers it
  // draws behind DuelingBook stay its own; only our table becomes see-through and DuelingBook's covered screen is not painted.
  const DB = 'dbuddy', themed = () => !!window.DBLiteRules?.dbuddy?.().theme;
  function rgbOf(name) {
    if (!document.body) return null;
    const probe = document.createElement('i'); probe.style.cssText = `display:none;color:var(${name},transparent)`; document.body.append(probe);
    const text = getComputedStyle(probe).color; probe.remove();
    const part = text.match(/^rgba?\(([^)]+)\)$/), srgb = text.match(/^color\(srgb ([^)]+)\)$/), n = (part || srgb)?.[1].split(/[\s,/]+/).map(Number);
    if (!n || n.length < 3 || n.slice(0, 3).some(v => !Number.isFinite(v)) || n[3] === 0) return null;
    return '#' + n.slice(0, 3).map(v => Math.round(Math.min(255, Math.max(0, part ? v : v * 255))).toString(16).padStart(2, '0')).join('');
  }
  // A theme's colour, moved only as far as our readability rules ask.
  const dark = (hex, most) => { const [L, a, b] = lab(hex); return L <= most ? hex : hexOf([most, a * Math.min(1, most / L), b * Math.min(1, most / L)]); };
  function clear(hex, on, least) {
    let [L, a, b] = lab(hex), out = hex;
    for (let i = 0; i < 60 && Math.min(...on.map(c => contrast(out, c))) < least; i++) { L = Math.min(1, L + 0.02); if (L > 0.9) { a *= 0.85; b *= 0.85; } out = hexOf([L, a, b]); }
    return out;
  }
  function fromDbuddy() {
    const read = (name, fallback) => rgbOf('--dbt-' + name) || fallback;
    const page = dark(read('bg', COLOURS.page), 0.27), panel = dark(read('surface', COLOURS.panel), 0.33), table = dark(read('bg', COLOURS.table), 0.3), under = [page, panel], all = [page, panel, table];
    const me = clear(read('self', COLOURS.me), all, 3.2);
    let opp = clear(read('opp', COLOURS.opp), all, 3.2);
    if (Math.hypot(...lab(me).map((v, i) => v - lab(opp)[i])) < 0.12) opp = clear(COLOURS.opp, all, 3.2);
    if (Math.hypot(...lab(me).map((v, i) => v - lab(opp)[i])) < 0.12) opp = '#c3cbd5';
    const colours = { page, panel, table, line: dark(read('border', COLOURS.line), 0.45), ink: clear(read('text', COLOURS.ink), under, 8), dim: clear(read('muted', COLOURS.dim), under, 4), accent: clear(read('accent', COLOURS.accent), all, 3.5), me, opp, legal: clear(COLOURS.legal, all, 5), extra: clear(COLOURS.extra, all, 3) };
    try { return clean({ spellspeedLook: 1, name: 'Your DBuddy theme', colours, table: { base: 'plain', light: 30 }, zones: { style: 'line', radius: 3, line: 1.5, fill: 9 } }); } catch { return undefined; }
  }
  let fromTheme, themeKey = '';
  function dbuddyLook() {
    if (!themed()) return undefined;
    const key = document.getElementById('dbte-theme-vars')?.textContent || '';
    if (!fromTheme || key !== themeKey) { themeKey = key; fromTheme = fromDbuddy(); }
    return fromTheme;
  }
  // Only on the flat table; a recording keeps its own controls. Opacity on the outer parts only: the view reads the Thinking
  // and OK icons inside them by the icons' own opacity, and DuelingBook's buttons by visibility and place.
  function scene(look) {
    // A light scene needs a heavier veil: our text and lines are drawn for a dark table (seen live with a parchment theme).
    const light = lab(rgbOf('--dbt-bg') || COLOURS.page)[0] > 0.5, veil = light ? [86, 78, 98, 55] : [42, 10, 90, 40];
    const c = look.colours, on = 'html.dblite-own-on.dblite-own-plain:not(.dblite-own-under)', own = '.dblite-own[data-table=plain]:not([data-layout=db])';
    return `
${on} #content>:not(#duel),${on} #duel>:not([id^=dblite]):not([class*=dblite]){opacity:0!important}
${on}:not(.dblite-own-record):not(.dblite-recording) :is(replay-scout,#dblite-replay-rate,#dblite-record,body>.dblite-duel-tools){opacity:0!important;pointer-events:none!important}
${own}{background:none!important}
${own} .od-stage{background:radial-gradient(ellipse 62% 62% at 50% 50%,${alpha(c.page, veil[0])},${alpha(c.page, veil[1])} 95%)!important}
${own} :is(.od-left,.od-log,.od-bar,.od-top){background:${alpha(c.panel, veil[2])}!important}
${own} .od-board .od-cell[data-spot]:not(.lit):not(.hot):not(.blank){background-color:${alpha(c.page, veil[3])}!important}`;
  }

  // ---------- Starter looks ----------
  const STARTERS = [
    ['felt', { name: 'Felt & Brass', colours: { page: '#0e1814', panel: '#1b2a23', line: '#34493e', ink: '#f3eee0', dim: '#97a798', accent: '#e0bb73', me: '#e0bb73', opp: '#e27a62', legal: '#9bdcae', extra: '#86b5b0', table: '#274238' }, table: { pattern: 'weave', strength: 60, light: 55 }, zones: { style: 'corners', radius: 1, line: 2, fill: 5 }, font: 'book', sounds: { set: 'expressive' } }],
    ['slate', { name: 'Slate', colours: { page: '#141618', panel: '#212427', line: '#3a3f43', ink: '#f1f0ec', dim: '#989c9f', accent: '#ece3cd', me: '#7cc6c8', opp: '#e5926a', legal: '#a9d98f', extra: '#a8a6c9', table: '#2a2e31' }, table: { pattern: 'none', light: 25 }, zones: { style: 'filled', radius: 7, fill: 18 }, font: 'plain', sounds: { set: 'mellow' } }],
    ['lacquer', { name: 'Lacquer', colours: { page: '#1a0f0e', panel: '#2b1a18', line: '#54332f', ink: '#f7ede2', dim: '#b39a90', accent: '#efc98a', me: '#efc98a', opp: '#86b4dc', legal: '#a5d8a2', extra: '#d99ba6', table: '#4d1d1b' }, table: { pattern: 'rings', strength: 45, light: 70 }, zones: { style: 'line', radius: 0, line: 1.5, fill: 9 }, font: 'round', sounds: { set: 'expressive' } }],
  ].map(([id, value]) => [id, clean({ spellspeedLook: 1, ...value })]);

  // ---------- The player's looks (this browser; checked again at every read: the page can write there) ----------
  let saved = { current: '', own: [] };
  function load() {
    saved = { current: '', own: [] };
    try {
      const text = localStorage.getItem(KEY) || '';
      if (!text || text.length > MAX_TEXT * MAX_OWN) return;
      const value = JSON.parse(text);
      for (const item of Array.isArray(value?.own) ? value.own.slice(0, MAX_OWN) : []) try { const look = clean(item); if (!saved.own.some(l => l.name === look.name)) saved.own.push(look); } catch {}
      if (value?.current === DB || typeof value?.current === 'string' && find(value.current)) saved.current = value.current;
      // The player chose their colours once (a tile, a proposal's Use, a preset kept, a look saved): a field background's proposed
      // theme is then only offered, never tried over their pick (user, 2026-11-29: "I cannot change it back"). A look kept before the
      // flag existed is a pick too (`current` is only ever set by the player).
      if (value?.picked === true || saved.current) saved.picked = true;
    } catch {}
  }
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); return true; } catch { return false; } };
  const find = id => id === DB ? dbuddyLook() : STARTERS.find(([key]) => key === id)?.[1] || (id.startsWith('my:') ? saved.own.find(l => l.name === id.slice(3)) : undefined);
  const on = () => config.looks !== false && config.ownDuelView !== false;
  // The look being edited, shown in place of the saved one (not while Compare is held).
  let draft = null, trial = null;
  const current = () => on() ? draft && !draft.compare ? draft.look : trial || find(saved.current) : undefined;
  load();

  // ---------- Field picture and palette ----------
  const FIELD_KEY = 'background', FIELD_FILE_MAX = 8e6, FIELD_DATA_MAX = 1.5e6;
  const FIELD_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
  function pictureType(bytes) {
    const at = (i, tag) => [...tag].every((ch, n) => bytes[i + n] === ch.charCodeAt(0));
    if (bytes[0] === 137 && at(1, 'PNG\r\n\x1a\n')) return 'image/png';
    if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
    if (at(0, 'RIFF') && at(8, 'WEBP') && at(12, 'VP8')) return 'image/webp';
    return '';
  }

  // Width and height read from the file's own header, before anything is decoded (review #8: a small file can hold a picture whose
  // decoded bitmap is huge). PNG IHDR, JPEG SOFn, WebP VP8 / VP8L / VP8X; null when the header says nothing.
  function pictureSize(b) {
    const u16 = i => b[i] << 8 | b[i + 1], le16 = i => b[i] | b[i + 1] << 8, le24 = i => b[i] | b[i + 1] << 8 | b[i + 2] << 16, tag = (i, t) => [...t].every((ch, n) => b[i + n] === ch.charCodeAt(0));
    if (b[0] === 137 && tag(1, 'PNG') && b.length >= 24) return { w: (b[16] << 24 | b[17] << 16 | b[18] << 8 | b[19]) >>> 0, h: (b[20] << 24 | b[21] << 16 | b[22] << 8 | b[23]) >>> 0 };
    if (b[0] === 255 && b[1] === 216) {
      for (let i = 2; i + 9 < b.length;) {
        if (b[i] !== 255) { i++; continue; }
        const m = b[i + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: u16(i + 7), h: u16(i + 5) };
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
        i += 2 + u16(i + 2);
      }
      return null;
    }
    if (tag(0, 'RIFF') && tag(8, 'WEBP')) {
      if (tag(12, 'VP8X') && b.length >= 30) return { w: le24(24) + 1, h: le24(27) + 1 };
      if (tag(12, 'VP8L') && b.length >= 25) { const v = (b[21] | b[22] << 8 | b[23] << 16 | b[24] << 24) >>> 0; return { w: (v & 0x3fff) + 1, h: (v >>> 14 & 0x3fff) + 1 }; }
      if (tag(12, 'VP8 ') && b.length >= 30) return { w: le16(26) & 0x3fff, h: le16(28) & 0x3fff };
    }
    return null;
  }
  const PICTURE_PIXELS = 50e6;
  async function checkSize(file, mode) {
    const head = file.slice(0, 524288), bytes = head.arrayBuffer ? await head.arrayBuffer() : await new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result); r.onerror = () => fail(Error('The picture could not be read.')); r.readAsArrayBuffer(head); });
    const size = pictureSize(new Uint8Array(bytes));
    if (!size || !size.w || !size.h) throw Error('The size of this picture could not be read.');
    if (mode === 'preset' && (size.w > 2560 || size.h > 1440)) throw Error('A preset background must fit within 2560 × 1440.');
    if (size.w * size.h > PICTURE_PIXELS || size.w > 16384 || size.h > 16384) throw Error('This picture is too large: choose one of at most 50 megapixels.');
  }
  function fieldOptions(value) {
    return {
      fit: pick(own(value, 'fit'), ['cover', 'contain', 'tile'], 'cover'),
      position: pick(own(value, 'position'), ['centre', 'top', 'bottom'], 'centre'),
      dim: number(own(value, 'dim'), 0, 80, 35),
      blur: number(own(value, 'blur'), 0, 12, 0),
    };
  }
  function cleanField(value) {
    const data = own(value, 'data');
    if (typeof data !== 'string' || data.length > FIELD_DATA_MAX) throw Error('A preset background must be at most 1.5 MB.');
    const header = /^data:(image\/(?:webp|jpeg));base64,/.exec(data);
    if (!header) throw Error('A preset background must be embedded WebP or JPEG.');
    const body = data.slice(header[0].length);
    if (body.length < 24 || body.length % 4 || /[^A-Za-z0-9+/]/.test(body.replace(/={1,2}$/, '')) ||
        pictureType(Uint8Array.from(atob(body.slice(0, 24)), c => c.charCodeAt(0))) !== header[1]) {
      throw Error('The preset background is damaged.');
    }
    return { name: label(own(value, 'name')) || 'Field background', data, ...fieldOptions(value) };
  }
  function fieldBlob(record) {
    const comma = record.data.indexOf(','), body = atob(record.data.slice(comma + 1));
    const bytes = new Uint8Array(body.length);
    for (let i = 0; i < body.length; i++) bytes[i] = body.charCodeAt(i);
    return new Blob([bytes], { type: record.data.slice(5, record.data.indexOf(';')) });
  }
  const idle = () => new Promise(resolve => {
    if (window.requestIdleCallback) window.requestIdleCallback(resolve, { timeout: 100 });
    else setTimeout(resolve, 0);
  });

  // Deterministic k-means over about 10,000 pixels. Store population and saturation separately
  // so large background colours and small, vivid highlights can both contribute to the look.
  async function extractPalette(rgba, pause = idle) {
    const rgb = [], stride = 4 * Math.max(1, Math.ceil(rgba.length / 40000)), distance = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    for (let i = 0; i + 3 < rgba.length; i += stride) {
      if (rgba[i + 3] > 127) rgb.push([rgba[i], rgba[i + 1], rgba[i + 2]]);
      if (i % (stride * 2048) === 0) await pause();
    }
    if (!rgb.length) return [];
    const centres = [rgb[Math.floor(rgb.length / 2)]], nearest = new Float32Array(rgb.length).fill(Infinity);
    for (let n = 1; n < 7; n++) {
      let far = 0, seed = null;
      for (let i = 0; i < rgb.length; i++) {
        const d = nearest[i] = Math.min(nearest[i], distance(rgb[i], centres[n - 1]));
        if (d > far) { far = d; seed = rgb[i]; }
        if (i % 2048 === 2047) await pause();
      }
      if (!seed) break;
      centres.push(seed);
    }
    let totals;
    for (let pass = 0; pass < 7; pass++) {
      totals = centres.map(() => [0, 0, 0, 0]);
      for (let i = 0; i < rgb.length; i++) {
        const p = rgb[i];
        let best = 0, score = Infinity;
        for (let j = 0; j < centres.length; j++) {
          const d = distance(p, centres[j]);
          if (d < score) { best = j; score = d; }
        }
        const t = totals[best];
        t[0] += p[0]; t[1] += p[1]; t[2] += p[2]; t[3]++;
        if (i % 2048 === 2047) await pause();
      }
      let moved = 0;
      for (let j = 0; j < centres.length; j++) {
        const [r, g, b, count] = totals[j];
        if (!count) continue;
        const next = [r / count, g / count, b / count];
        moved += distance(next, centres[j]); centres[j] = next;
      }
      if (moved < 1) break;
    }
    return centres.flatMap((c, i) => {
      const [r, g, b] = c.map(Math.round), weight = totals[i][3] / rgb.length;
      const hex = '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
      return weight ? [{ hex, weight, saturation: (Math.max(r, g, b) - Math.min(r, g, b)) / 255 }] : [];
    });
  }
  const hueOf = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    return d ? (360 + 60 * (max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d)) % 360 : 0;
  };
  const hueGap = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  function hueInk(hue, chroma, light) {
    const h = hue * Math.PI / 180;
    return hexOf([light, chroma * Math.cos(h), chroma * Math.sin(h)]);
  }
  // The Dim a picture is proposed with: a light picture is dimmed more, never below 20 or above 70 (#21).
  function fieldDim(palette) {
    const list = (Array.isArray(palette) ? palette : []).filter(p => /^#[0-9a-f]{6}$/i.test(p?.hex) && p.weight > 0), weight = list.reduce((sum, p) => sum + p.weight, 0);
    const mean = weight ? list.reduce((sum, p) => sum + lab(p.hex)[0] * 100 * p.weight, 0) / weight : 50;
    return Math.round(Math.max(20, Math.min(70, 35 + (mean - 50) * .6)));
  }
  function proposeField(palette, filename, variant = 0) {
    const clusters = (Array.isArray(palette) ? palette : []).filter(p => /^#[0-9a-f]{6}$/i.test(p?.hex) && p.weight > 0).map(p => ({ ...p, lab: lab(p.hex) }));
    const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
    const average = [0, 1, 2].map(i => clusters.reduce((sum, p) => sum + p.lab[i] * p.weight, 0));
    const nearest = STARTERS.map(([, look]) => look).sort((a, b) => distance(lab(a.colours.table), average) - distance(lab(b.colours.table), average))[0];
    const byLight = clusters.filter(p => p.weight >= .025).sort((a, b) => a.lab[0] - b.lab[0]);
    const low = byLight[0]?.lab || average, mid = byLight[Math.floor(byLight.length / 2)]?.lab || average;
    const shade = ([, a, b], light, strength) => hexOf([light, a * strength, b * strength]);
    const colours = {
      page: shade(low, .20, .29), panel: shade(mid, .265, .31),
      table: shade(low.map((v, i) => (v + mid[i]) / 2), .29, .37),
      line: shade(mid, .435, .47),
      ink: shade(mid, .956, .12), dim: shade(mid, .68, .23),
      legal: nearest.colours.legal, extra: nearest.colours.extra,
    };
    const all = [colours.page, colours.panel, colours.table];
    const vivid = clusters.filter(p => p.saturation > .036 && Math.hypot(p.lab[1], p.lab[2]) > .015)
      .sort((a, b) => b.saturation * Math.sqrt(b.weight) - a.saturation * Math.sqrt(a.weight));
    const choices = [];
    const addHue = (hex, gap) => {
      if (choices.every(c => hueGap(hueOf(c), hueOf(hex)) >= gap)) choices.push(hex);
    };
    for (const { lab: [, a, b] } of vivid) addHue(hueInk(Math.atan2(b, a) * 180 / Math.PI, Math.max(.09, Math.min(.15, Math.hypot(a, b))), .77), 25);
    for (const role of ['me', 'opp', 'accent']) addHue(nearest.colours[role], 36);
    // Neutral or single-colour photos still have distinguishable players and an alternate proposal.
    for (const hue of [65, 255, 155, 345]) addHue(hueInk(hue, .12, .78), 36);
    const pairs = choices.flatMap((a, i) => choices.slice(i + 1).filter(b => hueGap(hueOf(a), hueOf(b)) >= 60 && distance(lab(a), lab(b)) >= .11).map(b => [a, b]));
    // Three proposals, in a cycle (#21).
    const [me, opp] = pairs[variant % Math.min(3, pairs.length)] || ['#efd488', '#86b4dc'];
    Object.assign(colours, {
      me: clear(me, all, 3.5), opp: clear(opp, all, 3.5),
      accent: clear(choices.find(c => hueGap(hueOf(c), hueOf(me)) >= 40 && hueGap(hueOf(c), hueOf(opp)) >= 40) || me, all, 3.5),
      legal: clear(colours.legal, all, 5), extra: clear(colours.extra, all, 3),
    });
    const value = { spellspeedLook: 1, name: label(label(filename) || 'Field background'), colours, zones: { radius: 4, line: 2, fill: 9 } };
    try { return clean(value); } catch {}
    colours.ink = clear(nearest.colours.ink, all, 8); colours.dim = clear(nearest.colours.dim, all, 4);
    try { return clean(value); } catch {}
    // Still unreadable (zones or players too close on this table): the nearest starter's colours under the file's name.
    return clean({ ...nearest, name: value.name });
  }

  // The same pipeline runs in a worker or between idle callbacks if the page blocks blob workers.
  async function fieldPipeline(file, blur, mode, canvas, decode, encode, pause, palette) {
    await pause();
    const image = await decode(file);
    let target = null;
    try {
      const scale = Math.min(1, 2560 / image.width, 1440 / image.height);
      if (mode === 'preset' && scale < 1) throw Error('A preset background must fit within 2560 × 1440.');
      if (mode === 'preset' && !blur) return { picture: file };
      let w = Math.max(1, Math.floor(image.width * scale)), h = Math.max(1, Math.floor(image.height * scale));
      target = canvas(w, h);
      const g = target.getContext('2d', { alpha: false });
      if (!g) throw Error('This browser cannot prepare the background.');
      const draw = () => {
        g.fillStyle = '#151a22'; g.fillRect(0, 0, w, h);
        const pad = Math.ceil(blur * 2.5);
        if (blur) g.filter = `blur(${blur}px)`;
        g.drawImage(image, -pad, -pad, w + 2 * pad, h + 2 * pad);
        if (blur) g.filter = 'none';
      };
      await pause(); draw();
      let colours;
      if (mode === 'source') {
        const sw = Math.max(1, Math.min(200, Math.round(Math.sqrt(10000 * w / h))));
        const sh = Math.max(1, Math.min(200, Math.round(Math.sqrt(10000 * h / w))));
        const sample = canvas(sw, sh).getContext('2d', { willReadFrequently: true });
        await pause();
        sample.drawImage(target, 0, 0, sw, sh);
        colours = await palette(sample.getImageData(0, 0, sw, sh).data, pause);
      }
      for (let step = 0; step < 12; step++) {
        await pause();
        const quality = [.87, .72, .55][step % 3];
        let picture = await encode(target, 'image/webp', quality);
        if (picture?.type !== 'image/webp') picture = await encode(target, 'image/jpeg', quality);
        if (picture && ['image/webp', 'image/jpeg'].includes(picture.type) && 4 * Math.ceil(picture.size / 3) + 32 <= 1.5e6) return { picture, colours };
        if (step % 3 === 2) {
          w = Math.max(1, Math.round(w * .78)); h = Math.max(1, Math.round(h * .78));
          await pause(); target.width = w; target.height = h; draw();
        }
      }
      throw Error('This image could not be compressed to 1.5 MB.');
    } finally {
      // The decoded bitmap and the full-size canvas are let go of at once (up to 2560 × 1440 × 4 bytes each).
      image.close?.();
      if (target) target.width = target.height = 0;
    }
  }

  let workerAvailable = true;
  async function processPicture(file, blur, mode) {
    await checkSize(file, mode);
    if (workerAvailable && window.Worker && window.URL.createObjectURL) {
      const source = `self.onmessage = async ({ data: [file, blur, mode] }) => {
        if (typeof OffscreenCanvas !== 'function' || typeof createImageBitmap !== 'function') { self.postMessage({ fallback: true }); return; }
        try {
          const result = await (${fieldPipeline})(file, blur, mode, (w, h) => new OffscreenCanvas(w, h),
            file => createImageBitmap(file), (canvas, type, quality) => canvas.convertToBlob({ type, quality }),
            async () => {}, ${extractPalette});
          self.postMessage({ result });
        } catch (error) { self.postMessage({ error: error.message }); }
      };`;
      let answer;
      try {
        answer = await new Promise(resolve => {
          const address = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
          let worker, timer;
          const finish = value => { clearTimeout(timer); worker?.terminate(); URL.revokeObjectURL(address); resolve(value); };
          try { worker = new Worker(address); } catch { finish(null); return; }
          worker.onmessage = event => finish(event.data);
          worker.onerror = event => { event.preventDefault(); finish(null); };
          // No answer in time is a failed import, not a reason to decode it again on the page (review #8).
          timer = setTimeout(() => finish({ error: 'This picture took too long to prepare.' }), 15000);
          worker.postMessage([file, blur, mode]);
        });
      } catch {}
      if (answer?.result) return answer.result;
      if (answer?.error) throw Error(answer.error);
      workerAvailable = false;
    }
    const canvas = (w, h) => { const out = document.createElement('canvas'); out.width = w; out.height = h; return out; };
    if (!window.createImageBitmap) throw Error('This browser cannot decode the field background.');
    return fieldPipeline(file, blur, mode, canvas, file => createImageBitmap(file),
      (canvas, type, quality) => new Promise(resolve => canvas.toBlob(resolve, type, quality)), idle, extractPalette);
  }

  let fieldDB;
  function fieldStore(mode, operation) {
    fieldDB ||= new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(Error('IndexedDB is unavailable.')); return; }
      const request = indexedDB.open('spellspeed-field', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('pictures');
      request.onsuccess = () => {
        request.result.onversionchange = () => { request.result.close(); fieldDB = null; };
        resolve(request.result);
      };
      request.onerror = request.onblocked = () => reject(Error('The background store could not be opened.'));
    }).catch(error => { fieldDB = null; throw error; });
    return fieldDB.then(db => new Promise((resolve, reject) => {
      const tx = db.transaction('pictures', mode), request = operation(tx.objectStore('pictures'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(Error('The browser could not read or keep the field background.'));
    }));
  }

  // One image per profile. Keep the sharp file for subsequent blur edits and preset exports.
  let savedField = null, trialField = null, fieldWrite = Promise.resolve();
  const NONE = {};
  let fieldStyle, paintedPicture = null, paintedURL, pendingPicture = NONE;
  const paintedRoots = new WeakMap();
  // The picture is the mat: the board's whole box carries it (polish round #6). Each zone is the panel colour at 34 % (3D: 30 %) with a
  // 1 px line at 60 %; the cells of the middle row that are not zones are bare; Dim darkens the picture only. Its values sit on a rule
  // of their own for the view (they were set on <html>, which styled the whole page again: 52 ms when a background was applied).
  const FIELD_CSS = `
.dblite-own[data-sp-field]:not([data-layout=db]) .od-board{will-change:transform;background:var(--sp-field-veil),var(--sp-field-image) var(--sp-field-pos)/var(--sp-field-size) var(--sp-field-repeat),var(--sp-table,#11161f)!important}
.dblite-own[data-sp-field]:not([data-layout=db]) .od-board .od-cell[data-spot]:not(.lit):not(.hot):not(.blank){background-color:var(--sp-field-zone)!important;box-shadow:inset 0 0 0 var(--sp-field-width,1px) var(--sp-field-line)!important}
.dblite-own[data-sp-field][data-space]:not([data-layout=db]) .od-board .od-cell[data-spot]:not(.lit):not(.hot):not(.blank){background-color:var(--sp-field-zone3)!important}
.dblite-own[data-sp-field][data-space]:not([data-layout=db]) .od-board>.sp-mat{display:block;background:var(--sp-field-veil),var(--sp-field-image) var(--sp-field-pos)/var(--sp-field-size) var(--sp-field-repeat),var(--sp-table,#11161f)}
.dblite-own[data-sp-field]:not([data-layout=db]) .od-board .od-util:not([data-spot]){background:none!important;box-shadow:none!important}
.dblite-own[data-sp-field]:not([data-layout=db]) .od-board .od-lb{color:#f2f5fb;text-shadow:0 1px 2px #000}
html.dblite-own-on.dblite-own-under:has(.dblite-own[data-sp-field][data-layout=db]:not([hidden])) .field_zones{background:var(--sp-field-veil),var(--sp-field-image) var(--sp-field-pos)/var(--sp-field-size) var(--sp-field-repeat),#11161f!important;will-change:transform}
.dblite-own[data-sp-field][data-look=db]>.od-dbc .field_decks{background:var(--sp-field-veil),var(--sp-field-image) var(--sp-field-pos)/var(--sp-field-size) var(--sp-field-repeat),#11161f!important;will-change:transform}
`;
  // (Above, last: the DuelingBook look (db-layout.js) draws its field from copies of DuelingBook's nodes. The picture goes on the copy of
  // its pile outlines (.field_decks, shown with every duel field, under the zone lines of .field_zones), over its circuit board and green
  // lines, as it went on DuelingBook's own field when the look showed its page (user, 2026-11-29: a field background in that look too;
  // on .field_zones it hid the pile outlines, seen live). None chosen: DuelingBook's own background.)
  // The zone line against the picture under it: under 2:1, a 1.5 px white line at .35 instead (#6).
  let fieldMean = null;
  async function meanOf(picture) {
    try {
      const image = await createImageBitmap(picture, { resizeWidth: 8, resizeHeight: 8 }), c = document.createElement('canvas'); c.width = c.height = 8;
      const g = c.getContext('2d'); if (!g) return null; g.drawImage(image, 0, 0); image.close?.();
      const d = g.getImageData(0, 0, 8, 8).data, sum = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
      return '#' + sum.map(v => Math.round(v / 64).toString(16).padStart(2, '0')).join('');
    } catch { return null; }
  }
  const blend = (a, b, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
  function zoneLine(line, panel, dim) {
    if (!fieldMean?.hex) return alpha(line, 60);
    const under = blend(blend(fieldMean.hex, '#000000', dim / 100), panel, .34);
    return contrast(blend(under, line, .6), under) >= 2 ? alpha(line, 60) : '#ffffff59;--sp-field-width:1.5px';
  }
  function drawField(root = view?.root?.()) {
    const f = on() ? trialField || savedField : null, picture = f?.picture || null;
    // A new picture takes over only once it is decoded: until then the board keeps the one it shows, and an address is given back only
    // after the board has stopped using it (a picture swapped before it was decoded left the board bare for a few frames).
    // Back to the picture shown while another was decoding (Undo): that one is no longer wanted (audit-b #11).
    if (picture === paintedPicture && pendingPicture !== NONE) pendingPicture = NONE;
    if (picture !== paintedPicture && picture !== pendingPicture) {
      pendingPicture = picture;
      const url = picture && URL.createObjectURL?.(picture);
      const swap = () => {
        if (pendingPicture !== picture) { if (url) URL.revokeObjectURL(url); return; }
        const old = paintedURL; pendingPicture = NONE; paintedPicture = picture; paintedURL = url; drawField();
        if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
      };
      if (!url) swap();
      else { const probe = new Image(); probe.decoding = 'async'; probe.src = url; Promise.resolve(probe.decode?.()).catch(() => {}).then(swap); }
      return;
    }
    if (paintedURL && !fieldStyle) {
      fieldStyle = document.createElement('style'); fieldStyle.textContent = FIELD_CSS; document.head.append(fieldStyle);
    }
    const colours = current()?.colours || COLOURS, { panel, line } = colours;
    if (picture && fieldMean?.picture !== picture) { fieldMean = { picture, hex: null }; meanOf(picture).then(hex => { if (fieldMean.picture === picture && hex) { fieldMean.hex = hex; drawField(); } }); }
    const key = paintedURL ? `${paintedURL}/${f.record.dim}/${f.record.position}/${f.record.fit}/${panel}/${line}/${fieldMean?.hex || ''}` : '';
    if (key && fieldStyle.dataset.field !== key) {
      const { dim, position, fit } = f.record, shade = alpha('#000000', dim);
      const vars = { image: `url("${paintedURL}")`, veil: `linear-gradient(${shade},${shade})`, pos: `center ${position === 'centre' ? 'center' : position}`, size: fit === 'tile' ? '240px auto' : fit,
        repeat: fit === 'tile' ? 'repeat' : 'no-repeat', zone: alpha(panel, 34), zone3: alpha(panel, 30), line: zoneLine(line, panel, dim) };
      fieldStyle.textContent = FIELD_CSS + `.dblite-own[data-sp-field],html.dblite-own-on .field_zones{${Object.entries(vars).map(([k, v]) => `--sp-field-${k}:${v}`).join(';')}}`;
      fieldStyle.dataset.field = key;
    } else if (!key && fieldStyle?.dataset.field) {
      fieldStyle.textContent = FIELD_CSS;
      delete fieldStyle.dataset.field;
    }
    for (const node of [root, view?.root?.(), stand]) {
      if (node && paintedRoots.get(node) !== !!key) {
        paintedRoots.set(node, !!key); node.toggleAttribute('data-sp-field', !!key);
      }
    }
  }

  const fieldReady = Promise.resolve().then(async () => {
    const raw = await fieldStore('readonly', store => store.get(FIELD_KEY));
    if (raw) { savedField = await prepareField(raw, true); drawField(); }
  }).catch(() => {});
  // A record read back from this browser was checked when it was kept: unblurred, it is shown as it is, without decoding it again.
  async function prepareField(raw, stored = false) {
    const record = cleanField(raw);
    if (stored && !record.blur) return { record, picture: fieldBlob(record) };
    try { return { record, ...(await processPicture(fieldBlob(record), record.blur, 'preset')) }; }
    catch (error) { throw Error(error.message || 'This background could not be decoded.'); }
  }
  function writeField(make) {
    const result = fieldWrite.then(async () => {
      await fieldReady;
      const next = await make();
      await fieldStore('readwrite', store => next ? store.put(next.record, FIELD_KEY) : store.delete(FIELD_KEY));
      savedField = next; drawField();
      return next && { ...next.record };
    });
    fieldWrite = result.catch(() => {});
    return result;
  }
  async function chooseField(file) {
    if (!file?.size || file.size > FIELD_FILE_MAX) throw Error('Choose an image file of at most 8 MB.');
    const type = pictureType(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
    if (!FIELD_TYPES.includes(type)) throw Error('Choose a PNG, JPEG or WebP image.');
    const { picture, colours } = await processPicture(file.slice(0, file.size, type), 0, 'source');
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result); reader.onerror = () => reject(Error('The image could not be read.'));
      reader.readAsDataURL(picture);
    });
    const record = cleanField({ name: file.name, data });
    await writeField(() => ({ record, picture }));
    return colours;
  }
  function changeField(patch) {
    return writeField(() => {
      if (!savedField) return null;
      const { record: old, picture } = savedField;
      const record = { ...old, ...fieldOptions({ ...old, ...patch }) };
      return record.blur === old.blur ? { record, picture } : prepareField(record);
    });
  }
  const field = {
    ready: fieldReady, clean: cleanField, extract: extractPalette, propose: proposeField, choose: chooseField, dimFor: fieldDim,
    get: () => savedField && { ...savedField.record }, change: changeField, remove: () => writeField(() => null),
    prepare: prepareField, keep: prepared => writeField(() => prepared), draw: drawField,
    try: prepared => { trialField = prepared; drawField(); },
  };

  // ---------- Applying ----------
  let view = null;
  function attach(next) { view = next; const look = current(); return look ? recolour(view.css, look) : view.css; }
  // The sample board stands on the table in use, with its pictures.
  function syncStand() { const r = view?.root?.(); if (!stand || !r) return; stand.dataset.table = r.dataset.table || 'plain'; for (const k of ['--od-surface', '--od-backdrop']) { const v = r.style.getPropertyValue(k); if (v) stand.style.setProperty(k, v); else stand.style.removeProperty(k); } }
  // The DuelingBook look draws the theme's colours on DuelingBook's board in its own sheet (db-layout.js): it is drawn again.
  function apply() { if (view) { const look = current(); view.style.textContent = look ? recolour(view.css, look) : view.css; syncStand(); drawField(); window.DBLiteSpace?.draw(); if (window.DBLiteDbLayout?.chosen?.() === 'db') window.DBLiteOwnDuel?.redraw?.(true); } }
  function use(id) {
    if (!on() || draft) return false;
    load();
    const look = id ? find(id) : undefined;
    if (id && !look) return false;
    saved.current = look ? id : ''; saved.picked = true; store();
    apply();
    if (look) view?.setTable?.(look.table.base);
    syncStand();
    return true;
  }
  // "Add" keeps the player's other looks; one of the same name is replaced only when they say so.
  function add(look, replace = false) {
    look = clean(look);
    load();
    const at = saved.own.findIndex(l => l.name === look.name);
    if (at >= 0 && !replace) throw Object.assign(Error(`You already have a look called "${look.name}".`), { taken: true });
    if (at < 0 && saved.own.length >= MAX_OWN) throw Error(`You have ${MAX_OWN} looks: remove one first.`);
    const before = saved.own.slice();
    if (at >= 0) saved.own[at] = look; else saved.own.push(look);
    if (!store()) { saved.own = before; throw Error('This browser did not keep the look.'); }
    return 'my:' + look.name;
  }
  function remove(id) { load(); saved.own = saved.own.filter(l => 'my:' + l.name !== id); if (saved.current === id) saved.current = ''; store(); apply(); }
  // Its sounds belong to this view: on DuelingBook's screen the player's own choice plays.
  const heard = () => stand || atHome() ? current()?.sounds : undefined;
  function tint(hex) {
    const look = current(), role = look && { '#ffcb57': 'me', '#ffbe3d': 'me', '#ff5a4a': 'opp', '#ff7b69': 'opp', '#6cb8ff': 'watch' }[hex];
    return role ? shade(hex.slice(1), role, look) : hex;
  }

  // ---------- Outside a duel: the panels stand beside a sample board, drawn by the view's own style sheet ----------
  let stand = null;
  const atHome = () => view?.root?.() && !view.root().hidden;
  const host = () => atHome() ? view.root() : stand || view?.root?.() || null;
  function sampleBoard() {
    const stage = document.createElement('div'); stage.className = 'od-stage';
    const board = document.createElement('div'); board.className = 'od-board';
    const spot = (key, cls = '', text = '') => { const c = document.createElement('div'); c.className = 'od-cell ' + cls; if (key) c.dataset.spot = key; if (text) { const l = document.createElement('span'); l.className = 'od-lb od-zn'; l.textContent = text; c.append(l); } board.append(c); return c; };
    const card = (cell, def) => { const n = document.createElement('div'); n.className = 'od-card' + (def ? ' def' : ''); const art = document.createElement('div'); art.className = 'art'; art.style.backgroundImage = `url("https://images.duelingbook.com/sleeves/1.jpg")`; n.style.cursor = 'default'; n.append(art); cell.append(n); };
    const rows = [['deck', 's5', 's4', 's3', 's2', 's1', 'extra'], ['grave', 'm5', 'm4', 'm3', 'm2', 'm1', 'f']];
    for (const row of rows) for (const k of row) { const c = spot(`opp-${k}`, /deck|extra|grave/.test(k) ? 'pile' : ''); if (k === 'm3') card(c, true); }
    spot('opp-banished', 'pile'); spot('', 'blank'); spot('me-ll'); spot('', 'blank'); spot('me-lr'); spot('', 'blank'); spot('me-banished', 'pile');
    for (const k of ['f', 'm1', 'm2', 'm3', 'm4', 'm5', 'grave']) { const c = spot(`me-${k}`, k === 'grave' ? 'pile' : '', /^m/.test(k) ? k.toUpperCase() : ''); if (k === 'm2' || k === 'm4') card(c); }
    for (const k of ['extra', 's1', 's2', 's3', 's4', 's5', 'deck']) spot(`me-${k}`, /deck|extra/.test(k) ? 'pile' : '', /^s/.test(k) ? k.toUpperCase() : '');
    for (const c of board.querySelectorAll('[data-spot$=-m4]')) if (c.dataset.spot === 'opp-m4') c.classList.add('lit');
    stage.append(board);
    const log = document.createElement('div'); log.className = 'od-log';
    for (const [who, text] of [['me', 'Your play'], ['opp', 'Opponent’s play'], ['me', 'Your play']]) { const e = document.createElement('div'); e.className = `od-e ${who} play`; const r = document.createElement('i'), n = document.createElement('span'), t = document.createElement('b'); r.className = 'rule'; t.textContent = text; t.className = 'cn'; e.style.gridTemplateColumns = '2px 1fr'; e.style.padding = '8px 2px'; n.append(t); e.append(r, n); log.append(e); }
    return [stage, log];
  }
  // Wide windows show the sample; narrow ones the panel alone.
  function openStand() {
    if (stand || atHome() || !document.body) return !!stand;
    stand = document.createElement('div'); stand.className = 'dblite-own dblite-look-stand';
    const W = innerWidth, H = innerHeight, left = Math.min(340, W - 16), cw = Math.max(26, Math.floor(Math.min((H - 60) / 5 / 1.4576, (W - left - 280) / 8.6))), ch = Math.round(cw * 1.4576);
    stand.dataset.mode = 'wide'; stand.dataset.table = view?.root?.()?.dataset.table || 'plain'; stand.dataset.log = 'words';
    for (const [k, v] of Object.entries({ '--pad': 8, '--gg': 8, '--lw': left, '--rw': W > 900 ? 220 : 0, '--cw': cw, '--zw': ch, '--ch': ch, '--g': 6 })) stand.style.setProperty(k, `${v}px`);
    stand.style.setProperty('--ui', '1'); stand.style.setProperty('--defs', '1');
    if (W > 760) stand.append(...sampleBoard());
    for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu', 'keydown', 'wheel']) stand.addEventListener(type, event => event.stopPropagation());
    // It goes with its last panel (an editor opens just after the panel it came from has closed).
    new MutationObserver(() => setTimeout(() => { if (stand && !stand.querySelector('.dblite-look-editor')) { stand.remove(); stand = null; } }, 60)).observe(stand, { childList: true });
    document.body.append(stand); drawField(stand);
    return true;
  }

  // ---------- Menu and the import / share panel ----------
  let panel = null;
  const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; };
  function close() { panel?.remove(); panel = null; }
  function button(text, run) { const b = el('button', 'od-btn', text); b.type = 'button'; b.addEventListener('click', event => { event.stopPropagation(); run(b); }); return b; }
  function open(title) {
    close();
    panel = el('div', 'dblite-look-panel'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', title);
    const c = current()?.colours || COLOURS, box = el('div');
    panel.style.cssText = 'position:absolute;inset:0;z-index:30;display:flex;align-items:center;justify-content:center;background:#0008';
    box.style.cssText = 'width:min(420px,92vw);display:flex;flex-direction:column;gap:10px;padding:16px;border-radius:8px;box-shadow:0 12px 32px #000a';
    box.style.background = c.panel; box.style.color = c.ink;
    const h = el('h3', '', title); h.style.cssText = 'margin:0;font-size:15px;font-weight:600'; box.append(h);
    // The duel's shortcut keys must not act while typing here.
    for (const type of ['keydown', 'keyup', 'keypress']) panel.addEventListener(type, event => { event.stopPropagation(); if (type === 'keydown' && event.key === 'Escape') close(); });
    for (const type of ['pointerdown', 'mousedown', 'contextmenu', 'dblclick']) panel.addEventListener(type, event => event.stopPropagation());
    panel.addEventListener('click', event => { event.stopPropagation(); if (event.target === panel) close(); });
    panel.append(box); (host() || document.body).append(panel);
    return box;
  }
  function area(box, value, readOnly) {
    const text = el('textarea'); text.rows = 6; text.maxLength = MAX_TEXT; text.value = value; text.readOnly = readOnly; text.spellcheck = false;
    text.setAttribute('aria-label', 'Look code');
    text.style.cssText = 'width:100%;resize:vertical;font:12px/1.4 Consolas,monospace;background:#0006;color:inherit;border:1px solid #ffffff26;border-radius:4px;padding:8px;user-select:text;-webkit-user-select:text;touch-action:auto';
    box.append(text);
    return text;
  }
  function importPanel(then) {
    const box = open('Add a look'), text = area(box, '', false), note = el('p', 'od-hint'), row = el('div', 'od-row'), file = el('input');
    note.setAttribute('role', 'status'); note.textContent = 'Paste a look code, or open a look file.';
    file.type = 'file'; file.accept = '.json,application/json'; file.hidden = true;
    file.addEventListener('change', async () => {
      const chosen = file.files?.[0]; file.value = '';
      if (!chosen) return;
      if (chosen.size > MAX_TEXT) { note.textContent = 'This is too long to be a look.'; return; }
      try { text.value = await chosen.text(); note.textContent = chosen.name; } catch { note.textContent = 'This file could not be read.'; }
    });
    let replace = '';
    const addButton = button('Add', b => {
      try {
        const look = parse(text.value), id = add(look, replace === look.name);
        use(id); close(); if (typeof then === 'function') then();
      } catch (error) {
        note.textContent = error.message;
        if (error.taken) { try { replace = parse(text.value).name; b.textContent = 'Replace it'; } catch {} }
      }
    });
    text.addEventListener('input', () => { replace = ''; addButton.textContent = 'Add'; });
    row.append(addButton, button('Open a file', () => file.click()), button('Cancel', close));
    box.append(note, row, file); text.focus();
  }
  function sharePanel(look = current()) {
    if (!look) return;
    const box = open(`Share ${look.name}`), text = area(box, toCode(look), true), row = el('div', 'od-row');
    row.append(button('Copy code', async b => {
      try { await navigator.clipboard.writeText(text.value); b.textContent = 'Copied'; } catch { text.select(); b.textContent = document.execCommand?.('copy') ? 'Copied' : 'Press Ctrl+C'; }
    }), button('Save file', () => {
      const link = el('a'), address = URL.createObjectURL(new Blob([toFile(look)], { type: 'application/json' }));
      link.href = address; link.download = `${look.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'look'}.spellspeed-look.json`;
      document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(address), 4000);
    }), button('Close', close));
    box.append(row); text.focus(); text.select();
  }
  function menu() {
    if (draft) return [['Close the editor', () => draft?.leave()]];
    const items = [['Spellspeed', () => use(''), !current()]];
    for (const [id, look] of STARTERS) items.push([look.name, () => use(id), saved.current === id]);
    for (const look of saved.own) { const id = 'my:' + look.name; items.push([look.name, () => use(id), saved.current === id]); }
    items.push([saved.current.startsWith('my:') ? 'Edit this look' : 'Make a look', () => editor()], ['Add a look', () => importPanel()]);
    if (current()) items.push(['Share this look', () => sharePanel()]);
    if (current() && saved.current.startsWith('my:')) { const id = saved.current; items.push(['Remove this look', () => remove(id)]); }
    return items;
  }
  // ---------- The editor: a panel over the left column, the duel itself is the preview ----------
  const EDITOR_CSS = `
  .dblite-own[data-mode=wide] .dblite-look-editor{zoom:var(--ui,1)}
  .dblite-look-editor{grid-area:left;position:relative;z-index:20;min-height:0;display:flex;flex-direction:column;background:var(--lp);color:var(--li);border-radius:6px;overflow:hidden;font-size:13px}
  .dblite-look-stand{z-index:2147483640}.dblite-look-stand .od-log{padding-top:6px}
  .dblite-own:not([data-mode=wide]) .dblite-look-editor{position:absolute;left:0;top:0;bottom:0;width:min(300px,92vw)}
  .dblite-look-editor .head{display:flex;flex-direction:column;gap:2px;padding:12px 14px 8px}
  .dblite-look-editor .head input{width:100%;box-sizing:border-box;background:none;border:0;border-bottom:1px solid var(--ll);border-radius:0;color:inherit;font:inherit;font-size:16px;font-weight:600;padding:2px 0;user-select:text;-webkit-user-select:text}
  .dblite-look-editor :is(.state,.hint){color:var(--ld);font-size:12px;min-height:16px}
  .dblite-look-editor .body{flex:1;min-height:0;overflow:hidden auto;padding:0 14px 8px;scrollbar-width:thin;scrollbar-color:var(--ll) transparent}
  .dblite-look-editor details{border-top:1px solid var(--ll)}
  .dblite-look-editor summary{display:flex;gap:8px;padding:9px 0;cursor:pointer;font-weight:600;list-style:none}.dblite-look-editor summary::-webkit-details-marker{display:none}
  .dblite-look-editor summary span{flex:1}.dblite-look-editor summary i{font-style:normal;font-weight:400;color:var(--ld)}
  .dblite-look-editor .row{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px}.dblite-look-editor .row>label{flex:1;min-width:0}
  .dblite-look-editor input[type=color]{width:36px;height:20px;padding:0;border:0;border-radius:3px;background:none;cursor:pointer}.dblite-look-editor input[type=color]::-webkit-color-swatch-wrapper{padding:0}.dblite-look-editor input[type=color]::-webkit-color-swatch{border:1px solid var(--ll);border-radius:3px}
  .dblite-look-editor .hex{width:66px;box-sizing:border-box;background:none;border:0;color:var(--ld);font:12px Consolas,monospace;text-align:right;padding:2px;user-select:text;-webkit-user-select:text}
  .dblite-look-editor input[type=range]{width:min(118px,42%);accent-color:var(--la)}
  .dblite-look-editor select{background:var(--lg);color:inherit;border:1px solid var(--ll);border-radius:3px;font:inherit;padding:2px 4px;max-width:150px}
  .dblite-look-editor .why{color:var(--lo);font-size:12px;padding:0 0 5px}
  .dblite-look-editor .play{background:none;border:0;color:var(--ld);padding:2px 4px;cursor:pointer;font:inherit}.dblite-look-editor .play:hover{color:var(--la)}.dblite-look-editor .play:disabled{opacity:.35;cursor:default}
  .dblite-look-editor .row.sound{display:grid;grid-template-columns:minmax(0,1fr) 62px 58px;gap:0 6px;justify-items:start;padding:4px 0}.dblite-look-editor .row.sound .from{color:var(--ld);font-style:normal;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
  .dblite-look-editor .row.sound input[type=range]{width:62px}.dblite-look-editor .row.sound+.foot .save,.dblite-look-editor .body:has(.sound)+.foot .save{grid-column:1/4}
  .dblite-appearance h3{margin:0;font-size:16px;font-weight:600}.dblite-appearance h4{margin:0;padding:10px 0 6px;font-size:13px;font-weight:600}.dblite-appearance section+section{border-top:1px solid var(--ll);margin-top:8px}
  .dblite-appearance .sp-field-options{margin:0 0 4px}
.dblite-appearance .sp-field-options>.hint{overflow-wrap:anywhere}
.dblite-appearance .sp-field-proposal{padding:10px;margin:8px 0 0;border-radius:6px;background:var(--sp-preview-page);color:var(--sp-preview-ink)}
.dblite-appearance .sp-field-swatches{display:grid;grid-template-columns:repeat(5,1fr);gap:4px;margin-top:8px}
.dblite-appearance .sp-field-swatches>.sp-sw{display:flex;flex-direction:column;align-items:center;gap:2px;min-width:0}
.dblite-appearance .sp-sw>i{width:100%;height:18px;border:1px solid #ffffff40;border-radius:3px}.dblite-appearance .sp-sw>small{font-size:10px;opacity:.8;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dblite-appearance .sp-primary{background:var(--la);color:#111;border-color:var(--la)}
.dblite-appearance .sp-field-thumb{display:block;width:96px;height:54px;margin:4px 0;border-radius:4px;box-shadow:0 0 0 1px var(--ll)}.dblite-appearance .sp-field-thumb[hidden]{display:none}
.dblite-appearance .row>.sp-val{min-width:3.2em;text-align:right;font-variant-numeric:tabular-nums;color:var(--ld)}
/* A choice of up to four is one row of buttons, 24 px high; a longer one a select as wide as its longest value (#20). */
.dblite-appearance .sp-seg{display:inline-flex;max-width:100%;border:1px solid var(--ll);border-radius:4px;overflow:hidden}
.dblite-appearance .sp-seg>button{height:24px;padding:0 8px;border:0;border-left:1px solid var(--ll);background:none;color:inherit;font:inherit;font-size:12px;white-space:nowrap;cursor:pointer}
.dblite-appearance .sp-seg>button:first-child{border-left:0}.dblite-appearance .sp-seg>button[aria-checked=true]{background:var(--la);color:#111}
.dblite-appearance .sp-seg>button:focus-visible{outline:2px solid var(--la);outline-offset:-2px}.dblite-appearance .sp-seg>button:disabled{opacity:.5;cursor:default}
.dblite-appearance select{min-width:max-content;max-width:100%}
.dblite-appearance .row:has(>.sp-seg){flex-wrap:wrap;row-gap:4px}.dblite-appearance .row:has(>.sp-seg)>label{flex:1 0 auto}
/* Each setting one block (user, 2026-11-29: "Speed" then "Watcher" read as one name, and Watcher's choices sat under its name like the
   next setting's): its name beside its choices, or above them as their heading when they do not fit; a hairline and some room between
   settings; a hint stays under its own setting. */
.dblite-appearance .body .row{padding:5px 0;border-top:1px solid color-mix(in srgb,var(--ll) 70%,transparent)}
.dblite-appearance .body h4+.row,.dblite-appearance .body .row.sound{border-top:0}
.dblite-appearance .body .row:has(>.sp-seg)>label{padding-right:6px}
.dblite-appearance .body .row+.hint{margin:-3px 0 0;padding-bottom:5px}
.dblite-appearance .body .sp-finish-settings{border-top:1px solid color-mix(in srgb,var(--ll) 70%,transparent);margin-top:2px}
.dblite-appearance .sp-include-field{grid-column:1/-1;display:flex;align-items:center;gap:6px;font-size:13px}
.dblite-appearance .sp-include-field[hidden]{display:none}
.dblite-appearance .sp-finish-settings{display:grid;gap:5px;padding-top:6px;min-width:0}
.dblite-appearance .sp-finish-settings>.od-btn{justify-self:start}
.dblite-appearance .sp-finish-controls{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px}
.dblite-appearance .sp-finish-controls>input{grid-column:1/-1;min-width:0;padding:5px 7px;color:var(--li);background:var(--lg);border:1px solid var(--ll);border-radius:4px;font:inherit}
.dblite-appearance .sp-finish-controls>input::placeholder{color:var(--ld)}
.dblite-appearance .sp-finish-controls>select{width:100%;min-width:0}
/* Card menu: one row per play (grip, name, Shown, ↑ ↓) and group titles typed in place; the list scrolls in the panel. */
.dblite-appearance .sp-cm-list{display:grid;grid-template-columns:minmax(0,1fr);gap:2px;max-height:300px;overflow:auto;min-width:0;margin-top:6px;overscroll-behavior:contain}
.dblite-appearance .sp-cm-row{display:flex;align-items:center;gap:6px;min-height:26px;padding:0 2px;border-radius:3px;background:var(--lg);font-size:13px}
.dblite-appearance .sp-cm-row.off .sp-cm-name{color:var(--ld)}.dblite-appearance .sp-cm-row.drag{outline:1px solid var(--la);position:relative;z-index:1}
.dblite-appearance .sp-cm-row.title{background:none;border-bottom:1px solid var(--ll)}
.dblite-appearance .sp-cm-grip{flex:none;width:14px;text-align:center;color:var(--ld);cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none}.dblite-appearance .sp-cm-row.drag .sp-cm-grip{cursor:grabbing}
.dblite-appearance .sp-cm-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dblite-appearance .sp-cm-row>input[type=text]{flex:1 1 auto;min-width:0;padding:2px 5px;color:var(--li);background:var(--lg);border:1px solid var(--ll);border-radius:3px;font:inherit;font-weight:600}
.dblite-appearance .sp-cm-shown{flex:none;display:flex;align-items:center;gap:3px;font-size:11px;color:var(--ld)}
.dblite-appearance :is(.sp-cm-up,.sp-cm-down,.sp-cm-x){flex:none;width:22px;height:22px;padding:0;background:none;border:1px solid var(--ll);border-radius:3px;color:inherit;font:inherit;font-size:12px;cursor:pointer}
.dblite-appearance :is(.sp-cm-up,.sp-cm-down):disabled{opacity:.3;cursor:default}
.dblite-appearance .tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(122px,1fr));gap:6px}
/* The chosen Show level reads at a glance: filled with the accent, a 2 px accent border and a check mark (the others as drawn by cast.js). */
.dblite-appearance .levels>.level[aria-pressed=true]{position:relative;padding:6px;border:2px solid var(--la);background:var(--la);color:#111}
.dblite-appearance .levels>.level[aria-pressed=true] svg{stroke:#111}.dblite-appearance .levels>.level[aria-pressed=true] small{color:#111c}
.dblite-appearance .levels>.level[aria-pressed=true]::after{content:"✓";position:absolute;top:4px;right:6px;font-size:12px;font-weight:700;line-height:1}
  .dblite-appearance .tile{display:flex;align-items:center;gap:8px;min-width:0;padding:5px;background:none;border:0;border-radius:5px;color:inherit;font:inherit;text-align:left;cursor:pointer}.dblite-appearance .tile:hover{background:#ffffff12}.dblite-appearance .tile[aria-pressed=true]{background:var(--lg)}.dblite-appearance .tile[aria-pressed=true] span{color:var(--la)}
  .dblite-appearance .tile i{flex:none;width:30px;height:26px;border-radius:4px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;box-shadow:inset 0 0 0 1px #ffffff1f}.dblite-appearance .tile b{width:16px;height:4px;border-radius:2px}.dblite-appearance .tile span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .dblite-look-editor .od-btn{font-variant-caps:normal!important;text-transform:none!important;letter-spacing:0!important;font-size:14px!important;min-height:32px}.dblite-look-editor :is(select,option){background-color:var(--lg)!important;color:var(--li)!important;border-color:var(--ll)!important}
  .dblite-appearance .acts .edit{width:100%;min-height:30px;margin-top:4px;border-color:var(--la);color:var(--la)}
  .dblite-appearance .acts{display:flex;flex-wrap:wrap;gap:4px 10px;padding:6px 0 2px}.dblite-appearance .acts .play{padding:2px 0;color:var(--la)}.dblite-appearance .acts .play:hover{text-decoration:underline}
/* Customize (2026-11-29): a fixed quick block, six folds with their value on the right, More inside a fold, each row's hint under it. */
.dblite-appearance .sp-quick{padding:0 14px 6px;border-bottom:1px solid var(--ll);container-type:inline-size}
/* Close always in reach (phone QA 2026-12-02: in the app's landscape the quick block filled the panel, the folds got no height and the
   foot was cut off): the panel scrolls when its blocks do not fit, the foot stays pinned, the folds keep some room; on a short screen
   the screens block, the quick block and the folds scroll as one. */
.dblite-look-editor.dblite-appearance{overflow:hidden auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.dblite-appearance>.body{min-height:min(120px,40%)}
.dblite-appearance>.foot{position:sticky;bottom:0;z-index:2;background:var(--lp)}
@media (max-height:560px){.dblite-look-editor.dblite-appearance>:is(.sp-screens,.sp-quick,.body){flex:none;min-height:auto;max-height:none;overflow:visible}}
.dblite-appearance .row>select{font:inherit!important;font-size:13px!important;max-width:60%;min-width:0;padding:2px 6px!important}
/* A setting's "?" (appearance.js helpTip): its text floats under the row (over it near the panel's end) in the panel's own popover
   tokens (.sp-share-box), shown on hover or keyboard focus, or by a tap on a touch screen; it never reflows the row. */
.dblite-appearance .row:has(>.sp-setting-help){position:relative}
.dblite-appearance .sp-setting-help{flex:none;border:0;color:var(--ld);font-size:12px}
.dblite-appearance .sp-setting-help>summary{display:block;padding:0;cursor:help;text-align:center;border:1px solid var(--ll);border-radius:50%;width:1.35em;line-height:1.35em;font-weight:400;user-select:none;-webkit-user-select:none}
.dblite-appearance .sp-setting-help[open]>summary,.dblite-appearance .sp-setting-help>summary:hover{border-color:var(--la);color:var(--la)}
.dblite-appearance .sp-setting-help>summary:focus-visible{outline:2px solid var(--la);outline-offset:1px}
.dblite-appearance .row>.sp-setting-help>.hint{position:absolute;left:0;right:0;top:calc(100% + 2px);z-index:5;min-height:0;margin:0;padding:6px 8px;background:var(--lp);border:1px solid var(--ll);border-radius:6px;box-shadow:0 8px 24px #0009;color:var(--li);font-size:12px;line-height:1.35;white-space:normal;pointer-events:none}
.dblite-appearance .row>.sp-setting-help.up>.hint{top:auto;bottom:calc(100% + 2px)}
.dblite-appearance .sp-scope,.dblite-appearance .row[data-effective]::after{color:var(--ld);font-size:11px}
.dblite-appearance .row[data-effective]::after{content:attr(data-effective)}
.dblite-appearance .sp-quick>.row{padding:3px 0}
.dblite-appearance .row:has(>.hint){flex-wrap:wrap;row-gap:2px}.dblite-appearance .row>.hint{flex:1 0 100%;min-height:0;line-height:1.3}
.dblite-appearance .sp-show>:is(label,.levels){flex:1 0 100%}.dblite-appearance .levels>.level svg{max-height:36px}
.dblite-appearance .sp-show-hint .play{margin-left:6px;padding:0;background:none;border:0;color:var(--la);font:inherit;cursor:pointer}.dblite-appearance .sp-show-hint .play:hover{text-decoration:underline}
@container (max-width:340px){.dblite-own[data-mode=wide] .dblite-appearance .levels{grid-template-columns:repeat(2,minmax(0,1fr))}
  .dblite-own[data-mode=wide] .dblite-appearance .levels>.level{display:grid;grid-template-columns:38px minmax(0,1fr);column-gap:7px;row-gap:1px;align-items:center;padding:6px}
  .dblite-own[data-mode=wide] .dblite-appearance .levels>.level svg{grid-row:1/3;max-height:24px}}
.dblite-own:not([data-mode=wide]) .dblite-appearance .sp-quick>.row>.hint:not(.sp-show-hint){display:none}
.dblite-own:not([data-mode=wide]) .dblite-appearance .level{padding:4px 2px;text-align:center}.dblite-own:not([data-mode=wide]) .dblite-appearance .level :is(svg,small){display:none}
.dblite-appearance .sp-fold>summary::before,.dblite-appearance .sp-more>summary::before{content:"▸";color:var(--ld)}.dblite-appearance :is(.sp-fold,.sp-more)[open]>summary::before{content:"▾"}
.dblite-appearance :is(.sp-fold,.sp-more)>summary i{min-width:0;max-width:72%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right}
.dblite-appearance .sp-fold>.sp-in{padding-bottom:8px}
.dblite-appearance .sp-more{border-top:1px solid color-mix(in srgb,var(--ll) 70%,transparent)}.dblite-appearance .sp-more>summary{padding:6px 0;font-weight:400;color:var(--la)}
.dblite-appearance .sp-more>summary i{font-size:12px}
.dblite-appearance .sp-note{padding:0 0 6px}
.dblite-appearance .sp-name{font-weight:600;padding:6px 0 4px}
.dblite-appearance .sp-theme>.hint{padding:2px 0 0}
.dblite-appearance .foot{grid-template-columns:1fr 1fr}
.dblite-appearance .sp-share{position:relative;display:grid}.dblite-appearance .sp-share>summary{justify-content:center;padding:3px 7px;font-weight:inherit}
.dblite-appearance .sp-share-box{position:absolute;left:0;bottom:calc(100% + 6px);z-index:2;display:grid;gap:6px;width:max-content;max-width:min(260px,80vw);padding:10px;background:var(--lp);border:1px solid var(--ll);border-radius:6px;box-shadow:0 8px 24px #0009}
.dblite-own[data-mode=phone] .dblite-look-editor.dblite-appearance{width:min(100vw,420px)}
.dblite-own[data-mode=phone] .dblite-appearance .row{min-height:40px}.dblite-own[data-mode=phone] .dblite-appearance .sp-seg{flex-wrap:wrap}.dblite-own[data-mode=phone] .dblite-appearance .sp-seg>button{height:32px}
  .dblite-look-trial{position:absolute;left:50%;top:12px;translate:-50% 0;z-index:25;display:flex;align-items:center;gap:10px;max-width:90%;padding:8px 10px 8px 14px;border-radius:8px;background:var(--lp);color:var(--li);box-shadow:0 10px 28px #000a;font-size:13px}
  .dblite-look-editor [hidden]{display:none!important}
  .dblite-look-editor .foot{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:10px 14px;border-top:1px solid var(--ll)}
  .dblite-look-editor .foot .od-btn{padding:3px 7px}.dblite-look-editor .foot .save{grid-column:2/4;background:var(--la);border-color:var(--la);color:var(--lg)}
  .dblite-look-editor :is(input,select,button,summary):focus-visible{outline:2px solid var(--la);outline-offset:1px}
  .dblite-look-editor .head input:focus-visible{outline:0;border-bottom-color:var(--la)}`;
  const COLOUR_NAMES = { page: 'Page', panel: 'Panels', line: 'Lines', ink: 'Text', dim: 'Quiet text', accent: 'Highlight', me: 'You', opp: 'Opponent', legal: 'Legal zones', extra: 'Extra zones', table: 'Table' };
  const CUE_NAMES = { draw: 'Draw', normal_summon: 'Normal Summon', special_summon: 'Special Summon', facedown: 'Set', activate: 'Activate', declare: 'Declare', continuous: 'Continuous', move: 'Card moves', grave: 'Graveyard', banish: 'Banish', shuffle: 'Shuffle Deck', shuffle_hand: 'Shuffle hand', attack: 'Attack', lifepoints: 'LP lost', lifepoints_gain: 'LP gained', lifepoints_end: 'LP settled',
    turn_chime: 'New turn', phase: 'Phase', ok: 'OK', thinking: 'Thinking', target: 'Target', flip: 'Flip', reveal: 'Reveal', switch: 'Change position', counter: 'Counter', shred: 'Token removed', dice: 'Die', coinstart: 'Coin thrown', coinflip: 'Coin lands', win: 'Victory', lose: 'Defeat', partner_found: 'Opponent found', hurry_up: 'Hurry up', decided: 'First or second', chatinbound: 'Message in', chatoutbound: 'Message out' };
  const copy = look => JSON.parse(JSON.stringify(look));
  function endEditor() { if (!draft) return; draft.node.remove(); draft.style.remove(); draft = null; apply(); }
  function freeName(name) {
    const taken = n => saved.own.some(l => l.name === n) || STARTERS.some(([, l]) => l.name === n);
    for (let i = 2; taken(name) && i < 100; i++) { const tail = ` ${i}`; if (!taken(name.slice(0, 32 - tail.length) + tail)) return name.slice(0, 32 - tail.length) + tail; }
    return name;
  }
  // A side panel for another editor (soundlab.js), in the current look's colours.
  function sidePanel(title) {
    if (!view?.root?.()) return null;
    if (!atHome()) openStand();
    close();
    const node = el('div', 'dblite-look-panel dblite-look-editor');
    node.setAttribute('role', 'dialog'); node.setAttribute('aria-label', title); sideStyle(node); colourSide(node);
    for (const type of ['keydown', 'keyup', 'keypress', 'pointerdown', 'mousedown', 'click', 'contextmenu', 'dblclick', 'wheel']) node.addEventListener(type, event => event.stopPropagation());
    host().append(node);
    return node;
  }
  // A preset being tried (appearance.js): shown, not stored. null ends it; kept: without putting the table back.
  let trialTable = '';
  function tryLook(look, kept = false) {
    if (look && (!on() || draft)) return false;
    const was = trial; trial = look ? clean(look) : null;
    if (trial && !was) trialTable = view?.root?.()?.dataset.table || '';
    apply();
    if (trial) view?.setTable?.(trial.table.base); else if (was && !kept && trialTable) view?.setTable?.(trialTable);
    return true;
  }
  const colourSide = node => { const c = current()?.colours || COLOURS; for (const [key, v] of [['--lp', c.panel], ['--lg', c.page], ['--li', c.ink], ['--ld', c.dim], ['--ll', c.line], ['--la', c.accent], ['--lo', c.opp]]) node.style.setProperty(key, v); };
  const sideStyle = node => node.append(el('style', '', EDITOR_CSS));
  function editor(after) {
    if (!on() || draft || trial || window.DBLiteMySounds?.editing() || !view?.root?.()) return false;
    if (!atHome()) openStand();
    close(); load();
    const mine = saved.current.startsWith('my:'), start = copy(saved.current !== DB && find(saved.current) || clean({ spellspeedLook: 1, name: 'My look', sounds: { set: 'player' } }));
    if (!mine) start.name = freeName(saved.current && saved.current !== DB ? start.name : 'My look');
    const root = view.root(), home = host(), node = el('div', 'dblite-look-panel dblite-look-editor'), style = el('style', '', EDITOR_CSS), undo = [];
    const table0 = root.dataset.table;
    let dirty = false, lastKey = '', replace = '';
    draft = { look: clean(start), node, style, compare: false, leave };
    node.setAttribute('role', 'dialog'); node.setAttribute('aria-label', 'Look editor');
    for (const type of ['keydown', 'keyup', 'keypress', 'pointerdown', 'mousedown', 'click', 'contextmenu', 'dblclick', 'wheel']) node.addEventListener(type, event => event.stopPropagation());
    const head = el('div', 'head'), name = el('input'), state = el('div', 'state'), body = el('div', 'body'), foot = el('div', 'foot');
    name.value = draft.look.name; name.maxLength = 32; name.setAttribute('aria-label', 'Name of the look'); state.setAttribute('role', 'status');
    const sync = [];
    function show() {
      apply();
      const c = draft.look.colours;
      for (const [key, v] of [['--lp', c.panel], ['--lg', c.page], ['--li', c.ink], ['--ld', c.dim], ['--ll', c.line], ['--la', c.accent], ['--lo', c.opp]]) node.style.setProperty(key, v);
      if (root.dataset.table !== draft.look.table.base) view.setTable?.(draft.look.table.base);
      syncStand();
      for (const fn of sync) fn();
      undoButton.disabled = !undo.length;
    }
    // One change; changes of the same control in a row are one step of Undo. Throws the reason when the look would break a rule.
    function change(key, edit) {
      const next = copy(draft.look); edit(next);
      const checked = clean(next);
      if (JSON.stringify(checked) === JSON.stringify(draft.look)) return;
      if (key !== lastKey) { undo.push(draft.look); if (undo.length > 100) undo.shift(); }
      lastKey = key; draft.look = checked; dirty = true; state.textContent = 'Not saved'; leaveButton.textContent = 'Close'; show();
    }
    const settled = () => { lastKey = ''; };
    function section(title, isOpen, value) {
      const d = el('details'), s = el('summary'), v = el('i'); s.append(el('span', '', title), v); d.append(s); d.open = isOpen; body.append(d);
      if (value) sync.push(() => { v.textContent = value(); });
      return d;
    }
    let uid = 0;
    function row(box, title, ...controls) {
      const r = el('div', 'row'), l = el('label', '', title); controls[0].id = `dblite-look-${++uid}`; l.htmlFor = controls[0].id; r.append(l, ...controls); box.append(r);
      return r;
    }
    function colour(box, key) {
      const swatch = el('input'), hex = el('input', 'hex'), why = el('div', 'why'); swatch.type = 'color'; hex.maxLength = 7; hex.spellcheck = false; hex.setAttribute('aria-label', `${COLOUR_NAMES[key]}, as #rrggbb`); why.hidden = true;
      const set = v => { try { change('c.' + key, l => { l.colours[key] = v; }); why.hidden = true; } catch (error) { why.textContent = error.message; why.hidden = false; } };
      swatch.addEventListener('input', () => set(swatch.value));
      swatch.addEventListener('change', () => { settled(); swatch.value = draft.look.colours[key]; });
      hex.addEventListener('change', () => { set(hex.value.trim().replace(/^(?!#)/, '#')); settled(); hex.value = draft.look.colours[key]; });
      row(box, COLOUR_NAMES[key], swatch, hex); box.append(why);
      sync.push(() => { const v = draft.look.colours[key]; if (document.activeElement !== swatch) swatch.value = v; if (document.activeElement !== hex) hex.value = v; });
    }
    function range(box, title, key, low, high, step, get, set, unit = '') {
      const input = el('input'); input.type = 'range'; input.min = low; input.max = high; input.step = step;
      input.addEventListener('input', () => { try { change(key, l => set(l, Number(input.value))); } catch {} });
      input.addEventListener('change', settled);
      row(box, title, input);
      sync.push(() => { const v = get(draft.look); input.value = v; input.title = `${v}${unit}`; input.setAttribute('aria-valuetext', `${v}${unit}`); });
      return input;
    }
    function select(box, title, key, options, get, set) {
      const input = el('select');
      for (const [value, text] of options) { const o = el('option', '', text); o.value = value; input.append(o); }
      input.addEventListener('change', () => { try { change(key, l => set(l, input.value)); } catch {} settled(); });
      row(box, title, input); sync.push(() => { input.value = get(draft.look); });
    }
    const colours = section('Colours', true);
    for (const key of ['page', 'panel', 'table', 'ink', 'dim', 'line', 'accent', 'me', 'opp', 'extra', 'legal']) colour(colours, key);
    const onTable = section('Table', true), BASES = { plain: 'Base', crystal: 'Crystal', workshop: 'Workshop', astrolabe: 'Astrolabe' };
    select(onTable, 'Table', 't.base', Object.entries(BASES), l => l.table.base, (l, v) => { l.table.base = v; });
    select(onTable, 'Pattern', 't.pattern', [['none', 'None'], ['weave', 'Weave'], ['grid', 'Grid'], ['diagonal', 'Diagonal'], ['rings', 'Rings']], l => l.table.pattern, (l, v) => { l.table.pattern = v; });
    range(onTable, 'Pattern strength', 't.strength', 0, 100, 5, l => l.table.strength, (l, v) => { l.table.strength = v; }, ' %');
    range(onTable, 'Light in the middle', 't.light', 0, 100, 5, l => l.table.light, (l, v) => { l.table.light = v; }, ' %');
    const note = el('div', 'hint', 'Pattern, light and zones show on the Base table.'); onTable.append(note); sync.push(() => { note.hidden = draft.look.table.base === 'plain'; });
    const inZones = section('Zones', true);
    select(inZones, 'Drawn as', 'z.style', [['line', 'Line'], ['corners', 'Corners'], ['filled', 'Filled']], l => l.zones.style, (l, v) => { l.zones.style = v; });
    range(inZones, 'Roundness', 'z.radius', 0, 12, 1, l => l.zones.radius, (l, v) => { l.zones.radius = v; }, ' px');
    const thick = range(inZones, 'Line', 'z.line', 1, 3, 0.5, l => l.zones.line, (l, v) => { l.zones.line = v; }, ' px'); sync.push(() => { thick.disabled = draft.look.zones.style === 'filled'; });
    range(inZones, 'Fill', 'z.fill', 0, 30, 1, l => l.zones.fill, (l, v) => { l.zones.fill = v; }, ' %');
    const FONT_NAMES = { spellspeed: 'Spellspeed', plain: 'Plain', book: 'Book', round: 'Round', typewriter: 'Typewriter' }, letters = section('Lettering', false, () => FONT_NAMES[draft.look.font]);
    select(letters, 'Letters', 'font', Object.entries(FONT_NAMES), l => l.font, (l, v) => { l.font = v; });
    const SETS = { player: 'Your own choice', expressive: 'Expressive', mellow: 'Mellow' }, sounds = section('Sounds', false, () => SETS[draft.look.sounds.set]);
    select(sounds, 'Pack', 's.set', Object.entries(SETS), l => l.sounds.set, (l, v) => { l.sounds.set = v; });
    const soundNote = el('div', 'hint', 'Choose a pack to set the level of each sound.'); sounds.append(soundNote);
    for (const cue of CUES) {
      const input = range(sounds, CUE_NAMES[cue], 's.' + cue, 0, 150, 10, l => l.sounds.cues[cue] ?? 100, (l, v) => { if (v === 100) delete l.sounds.cues[cue]; else l.sounds.cues[cue] = v; }, ' %');
      const play = el('button', 'play', 'Play'); play.type = 'button'; play.setAttribute('aria-label', `Play ${CUE_NAMES[cue]}`); play.addEventListener('click', () => window.DBLiteCue?.(cue)); input.after(play);
      sync.push(() => { input.disabled = play.disabled = draft.look.sounds.set === 'player'; });
    }
    sync.push(() => { soundNote.hidden = draft.look.sounds.set !== 'player'; });
    name.addEventListener('input', () => { replace = ''; saveButton.textContent = 'Save'; if (label(name.value)) try { change('name', l => { l.name = name.value; }); } catch {} });
    sync.push(() => { if (document.activeElement !== name) name.value = draft.look.name; });
    const undoButton = button('Undo', () => { const look = undo.pop(); if (!look) return; lastKey = ''; draft.look = look; dirty = true; state.textContent = 'Not saved'; leaveButton.textContent = 'Close'; show(); });
    const compare = button('Compare', () => {}); compare.title = 'Hold to see the look you started from';
    const hold = held => { if (!draft || draft.compare === held) return; draft.compare = held; apply(); };
    for (const type of ['pointerdown', 'keydown']) compare.addEventListener(type, event => { if (type === 'pointerdown' || event.key === ' ' || event.key === 'Enter') hold(true); });
    for (const type of ['pointerup', 'pointerleave', 'pointercancel', 'keyup', 'blur']) compare.addEventListener(type, () => hold(false));
    const saveButton = button('Save', b => {
      if (!label(name.value)) { state.textContent = 'Give the look a name.'; return; }
      const id = 'my:' + draft.look.name;
      try {
        add(draft.look, id === saved.current || replace === id);
        saved.current = id; saved.picked = true; store(); dirty = false; replace = ''; b.textContent = 'Save'; state.textContent = 'Saved'; leaveButton.textContent = 'Close'; apply();
      } catch (error) { state.textContent = error.message; if (error.taken) { replace = id; b.textContent = 'Replace it'; } }
    });
    saveButton.classList.add('save');
    const leaveButton = button('Close', () => leave());
    function leave() {
      if (dirty && leaveButton.textContent !== 'Discard') { leaveButton.textContent = 'Discard'; state.textContent = 'Not saved. Press Discard to leave without it.'; return; }
      const keep = !dirty && saved.current.startsWith('my:') && find(saved.current);
      endEditor(); if (typeof after === 'function') setTimeout(after);
      if (root.dataset.table !== (keep ? keep.table.base : table0)) view.setTable?.(keep ? keep.table.base : table0);
    }
    head.append(name, state); foot.append(undoButton, compare, button('Share', () => sharePanel(draft.look)), leaveButton, saveButton);
    node.append(head, body, foot); document.head.append(style); home.append(node); show();
    return true;
  }
  window.addEventListener('message', event => {
    if (event.source !== window || event.data?.type !== 'DBLITE_SETTINGS') return;
    config.looks = event.data.settings?.looks !== false; config.ownDuelView = event.data.settings?.ownDuelView === true;
    if (!on()) { close(); endEditor(); stand?.remove(); stand = null; }
    apply();
  });
  // DBuddy's theme on, off or changed: follow it (its colours come as the text of one style element).
  function followDbuddy() {
    if (!on() || saved.current !== DB) return;
    const before = fromTheme; dbuddyLook();
    if (before !== fromTheme || view && (view.style.textContent === view.css) === themed()) apply();
  }
  let followTimer = 0;
  const followSoon = () => { clearTimeout(followTimer); followTimer = setTimeout(() => { followDbuddy(); window.DBLiteAppearance?.redraw?.(); }, 120); };
  window.DBLiteRules?.onDbuddy?.(followSoon);
  if (document.head) new MutationObserver(records => {
    const ours = n => n?.id === 'dbte-theme-vars';
    if (records.some(r => ours(r.target) || ours(r.target.parentNode) || [...r.addedNodes, ...r.removedNodes].some(ours))) followSoon();
  }).observe(document.head, { childList: true, subtree: true, characterData: true });
  window.addEventListener('storage', event => { if (event.key === KEY) { load(); apply(); } });
  window.DBLiteLooks = { list: () => [...(on() && dbuddyLook() ? [{ id: DB, name: 'DBuddy', look: dbuddyLook() }] : []), ...STARTERS.map(([id, look]) => ({ id, name: look.name, look })), ...saved.own.map(look => ({ id: 'my:' + look.name, name: look.name, look }))], colours: { ...COLOURS }, current: () => { const l = current(); return l && l !== fromTheme ? clean(l) : null; }, currentId: () => saved.current === DB && !themed() ? '' : saved.current, root: () => view?.root?.() || null, setTable: id => { if (TABLES.includes(id)) { view?.setTable?.(id); syncStand(); } }, tryLook, colourSide, sideStyle, close, importPanel, cues: CUES, cueNames: CUE_NAMES, sidePanel, editing: () => !!draft, visible: () => !!stand || !!atHome(), standing: () => !!stand, host, attach, editor, on, name: () => current()?.name || 'Spellspeed', menu, use, add, remove, tint, clean, parse, toCode, toFile, recolour, contrast, starters: () => STARTERS.map(([id, look]) => [id, clean(look)]),
    field, picked: () => { load(); return saved.picked === true; }, sounds: () => heard()?.set, gain: cue => (heard()?.cues[String(cue || '').replace(/^(shuffle(?:_hand)?)_[ab]$/, '$1')] ?? 100) / 100 };
})();
