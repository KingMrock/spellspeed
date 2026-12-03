// The Appearance panel of Spellspeed's duel view: the one place for its look, table and sounds (user, 2026-11-25), and preset
// files holding a look and a sound pack, tried before they are kept. Comes with the option `looks`. Design: docs/spellspeed-themes.md.
// Everything a preset brings goes through looks.js clean() and soundlab.js clean(); this file only shows and chooses.
(() => {
  'use strict';
  if (window.DBLiteAppearance || !window.DBLiteLooks || !window.DBLiteMySounds) return;
  const L = window.DBLiteLooks, F = L.field, S = window.DBLiteMySounds, C = () => window.DBLiteCast, MAX = 9.1e6;
  let config = {};
  try { config = JSON.parse(document.currentScript?.dataset.settings || '{}'); } catch {}
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const button = (text, run, cls = 'od-btn') => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', event => { event.stopPropagation(); run(b); }); return b; };
  const on = () => L.on();

  // ---------- Presets: { spellspeedPreset: 1, name, look?, sounds?, table?, show?, motion?, background? }; a look (file or code) or a sound pack alone is one too ----------
  function parse(text) {
    const s = typeof text === 'string' ? text.trim() : '';
    if (!s) throw Error('There is nothing to open.');
    if (s.length > MAX) throw Error('This is too long to be a preset.');
    if (s.startsWith('SSLOOK')) return { look: L.parse(s), sounds: null };
    let value; try { value = JSON.parse(s); } catch { throw Error('This is not a Spellspeed preset.'); }
    const own = key => value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, key) ? value[key] : undefined;
    if (own('spellspeedLook') !== undefined) return { look: L.clean(value), sounds: null };
    if (own('spellspeedSounds') !== undefined) return { look: null, sounds: S.clean(value) };
    if (own('spellspeedPreset') !== 1) throw Error('This is not a Spellspeed preset.');
    const look = own('look'), sounds = own('sounds'), table = own('table'), show = own('show'), motion = own('motion'), background = own('background'), moves = show != null || motion != null;
    if (look == null && sounds == null && table == null && background == null && !moves) throw Error('This preset is empty.');
    return { look: look == null ? null : L.clean(look), sounds: sounds == null ? null : S.clean(sounds), ...(table == null || !window.DBLiteSpace ? {} : { table: window.DBLiteSpace.clean(table) }), ...(background == null ? {} : { background: F.clean(background) }), ...(moves && C() ? { motion: C().clean({ ...(motion && typeof motion === 'object' && !Array.isArray(motion) ? motion : {}), show }) } : {}) };
  }
  const label = preset => preset.look?.name || preset.sounds?.name || (preset.table ? '3D table' : preset.motion ? 'Motion' : preset.background ? 'Field background' : 'Preset');
  // The look and the sound pack in use, as one file.
  function toFile(includeBackground = false) {
    const look = L.current(), sounds = S.current(), table = window.DBLiteSpace?.get(), motion = C()?.toShare(), background = includeBackground === true && F.get();
    if (!look && !sounds && !table?.on && !motion && !background) return '';
    return JSON.stringify({ spellspeedPreset: 1, name: label({ look, sounds, table: table?.on, motion, background }), ...(look ? { look } : {}), ...(table?.on ? { table } : {}), ...(motion || {}), ...(background ? { background } : {}), ...(sounds ? { sounds: JSON.parse(S.toFile(sounds)) } : {}) });
  }

  // ---------- Trying one: shown and heard at once, stored only on Keep ----------
  let trial = null, trialRequest = 0, fieldProposal = null, fieldBusy = false;
  function endTrial() {
    trialRequest++;
    if (!trial) return;
    const bar = trial.bar; trial = null; bar.remove(); L.tryLook(null); S.tryPack(null); window.DBLiteSpace?.tryTable(null); C()?.tryMotion(null); F.try(null); draw();
  }
  function attempt(preset) {
    if (!on() || !L.root()) return false;
    if (!L.standing() && L.root().hidden) return false;
    if (L.editing() || S.editing()) throw Error('Close the editor first.');
    endTrial();
    if (!preset.background) return showTrial(preset);
    const request = trialRequest;
    return F.prepare(preset.background).then(prepared => request === trialRequest && on() &&
      (L.standing() || !L.root()?.hidden) && !L.editing() && !S.editing() && showTrial(preset, prepared));
  }
  function showTrial(preset, prepared) {
    L.close();
    const bar = el('div', 'dblite-look-panel dblite-look-trial'), text = el('span');
    const parts = [['look', 'look'], ['sounds', 'sounds'], ['table', 'table'], ['motion', 'motion'], ['background', 'field background']];
    const what = parts.filter(([key]) => preset[key]).map(([, label]) => label).join(' and ');
    text.textContent = `Trying ${label(preset)} (${what})`;
    bar.setAttribute('role', 'status');
    for (const type of ['pointerdown', 'mousedown', 'click']) bar.addEventListener(type, event => event.stopPropagation());
    const keep = button('Keep', async b => {
      b.disabled = undo.disabled = true;
      const mine = trial;
      // All or nothing (review #11): the look, the only part that can be refused for room, is stored first; a later failure takes back
      // what was stored before it, so Undo leaves nothing behind.
      const done = [];
      try {
        let lookId = null;
        if (preset.look) { lookId = L.add({ ...preset.look, name: free(preset.look.name, L.list().map(l => l.name)) }); done.push(() => L.remove(lookId)); }
        if (preset.sounds) { const name = free(preset.sounds.name, S.names()); await S.save({ ...preset.sounds, name }); done.push(() => S.remove(name)); }
        if (trial !== mine) throw Error('');
        if (prepared) { const before = F.get(); await F.keep(prepared); done.push(async () => before ? F.keep(await F.prepare(before)) : F.remove()); }
        if (trial !== mine) throw Error('');
        if (preset.sounds) { preset = { ...preset, sounds: null }; S.tryPack(null); }
        if (prepared) fieldProposal = null;
        if (preset.table) window.DBLiteSpace.use(preset.table);
        if (preset.motion) C().use(preset.motion);
        if (lookId) { L.tryLook(null, true); L.use(lookId); }
        const bar = trial.bar; trial = null; bar.remove(); L.tryLook(null, true); F.try(null); draw();
      } catch (error) {
        for (const undoIt of done.reverse()) { try { await undoIt(); } catch {} }
        if (error.message) text.textContent = error.message;
        b.disabled = undo.disabled = false;
      }
    });
    const undo = button('Undo', endTrial);
    bar.append(text, keep, undo); L.sideStyle(bar);
    trial = { bar, preset }; L.host().append(bar);
    if (prepared) F.try(prepared);
    if (preset.table) window.DBLiteSpace.tryTable(preset.table);
    if (preset.motion) C()?.tryMotion(preset.motion);
    if (preset.look) L.tryLook(preset.look);
    if (preset.sounds) { S.tryPack(preset.sounds); window.DBLiteCue?.(Object.keys(preset.sounds.cues)[0], true); }
    L.colourSide(bar); draw();
    return true;
  }
  function free(name, taken) {
    for (let i = 2, n = name; i < 100; i++) { if (!taken.includes(n)) return n; const tail = ` ${i}`; n = name.slice(0, 32 - tail.length) + tail; }
    return name;
  }
  async function openFile(file, say = () => {}) {
    try {
      if (!file) return false;
      if (file.size > MAX) throw Error('This is too long to be a preset.');
      return await attempt(parse(await file.text()));
    } catch (error) { say(error.message); return false; }
  }

  // ---------- The panel ----------
  // A fixed quick block (Duel screen, Show), then six folds, one open at a time, each with its current value in its summary
  // (redesign 2026-11-29). Names and merges are the panel's own: every setting is stored as before, under its old key and words.
  let panel = null, draw = () => {}, syncRarities = () => {};
  function closePanel() {
    // A proposed theme only tried on the board goes with the panel.
    if (fieldProposal) { fieldProposal = null; L.tryLook(null); }
    window.DBLiteSpace?.done(); panel?.remove(); panel = null; draw = () => {}; syncRarities = () => {};
  }
  // A choice of up to four: one row of buttons, the chosen one pressed (#20). It answers like a select (value, disabled, change);
  // Tab reaches the chosen one, the arrow keys move along the row (past a choice hidden where it does nothing).
  function segmented(options, run) {
    const box = el('div', 'sp-seg'); let value = String(options[0][0]), off = false;
    box.setAttribute('role', 'radiogroup');
    const buttons = options.map(([v, text]) => {
      const b = el('button', '', text); b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.value = String(v);
      b.addEventListener('click', event => { event.stopPropagation(); if (off || value === b.dataset.value) return; box.value = b.dataset.value; box.dispatchEvent(new Event('change')); });
      b.addEventListener('keydown', event => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]; if (!step || off) return;
        event.preventDefault(); const shown = buttons.filter(n => !n.hidden), next = shown[(shown.indexOf(b) + step + shown.length) % shown.length]; next.focus(); next.click();
      });
      box.append(b); return b;
    });
    const show = () => { for (const b of buttons) { const on = b.dataset.value === value; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; b.disabled = off; } };
    Object.defineProperty(box, 'value', { get: () => value, set: v => { value = String(v); show(); } });
    Object.defineProperty(box, 'disabled', { get: () => off, set: v => { off = !!v; show(); } });
    box.addEventListener('change', () => run(value));
    show(); return box;
  }
  // A setting's "?" (user, 2026-12-02: a click that unfolds the text in the row felt odd): with a mouse its text shows while the
  // pointer is on the "?" or the keyboard is on it, as a small box floating under the row, and a click does nothing more; on a
  // touch screen (no hover: the Android app) a tap shows it and another tap, or a tap elsewhere, hides it. Read at each event, so
  // a hybrid PC's touch tap and an emulated phone behave as touch.
  const touchOnly = event => event?.pointerType === 'touch' || (() => { try { return !!window.matchMedia?.('(hover: none), (pointer: coarse)').matches; } catch { return false; } })();
  function helpTip(help) {
    const tip = help.querySelector('.hint');
    const show = on => {
      if (help.open === on) return;
      if (on) for (const other of panel?.querySelectorAll('.sp-setting-help[open]') || []) if (other !== help) other.open = false;
      help.open = on;
      // Under the row, or over it where the panel's scrolling part ends first.
      if (on) { const box = help.closest('.body') || panel, seen = box?.getBoundingClientRect?.(), outer = panel?.getBoundingClientRect?.(), room = seen && outer ? { height: seen.height, bottom: Math.min(seen.bottom, outer.bottom) } : seen, row = help.parentElement.getBoundingClientRect(), high = tip.getBoundingClientRect().height;
        help.classList.toggle('up', !!room?.height && row.bottom + high + 6 > room.bottom && row.top - high - 6 > (panel?.getBoundingClientRect().top ?? 0)); }
    };
    help.addEventListener('pointerenter', event => { if (!touchOnly(event)) show(true); });
    // A mouse click leaves the focus on the "?" without a keyboard ring: only a keyboard focus keeps it open after the pointer goes.
    const keyed = () => { try { return help.querySelector('summary').matches(':focus-visible'); } catch { return false; } };
    help.addEventListener('pointerleave', event => { if (!touchOnly(event) && !keyed()) show(false); });
    help.addEventListener('focusin', () => { if (!touchOnly()) show(true); });
    help.addEventListener('focusout', event => { if (!help.contains(event.relatedTarget) && !(() => { try { return help.matches(':hover'); } catch { return false; } })()) show(false); });
    help.querySelector('summary').addEventListener('click', event => { event.preventDefault(); if (touchOnly(event)) show(!help.open); });
    // A tap anywhere else closes it (once, while it is open).
    help.addEventListener('toggle', () => {
      if (!help.open || !touchOnly()) return;
      const away = event => { if (!help.contains(event.target)) { help.open = false; } if (!help.open) document.removeEventListener('pointerdown', away, true); };
      document.addEventListener('pointerdown', away, true);
    });
  }
  addEventListener('dblite-rarity', () => syncRarities());
  // Escape closes it wherever the focus is (after a click on Customize it is on the button, outside the panel: seen live). A box
  // opened over it (Paste a code) is closed first, by its own Escape.
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !panel?.isConnected || event.defaultPrevented) return;
    if ([...document.querySelectorAll('.dblite-look-panel[role=dialog]')].some(n => n !== panel)) return;
    closePanel();
  }, true);
  // In the Android app the panel covers the board, so a tap outside it closes it like a sheet's backdrop, and that tap does nothing
  // else (a Customize button tapped closes it once). On a computer the board stays the panel's live preview. Phone QA 2026-12-02.
  addEventListener('pointerdown', event => {
    if (!panel?.isConnected || !document.documentElement.classList.contains('dbetter-app') || event.target?.closest?.('.dblite-look-panel')) return;
    if ([...document.querySelectorAll('.dblite-look-panel[role=dialog]')].some(n => n !== panel)) return;
    event.stopPropagation(); closePanel();
    const swallow = e => { e.stopPropagation(); e.preventDefault(); };
    addEventListener('click', swallow, { capture: true, once: true }); setTimeout(() => removeEventListener('click', swallow, true), 800);
  }, true);
  // Android's Back key (MainActivity asks the page first): closes the panel. A sub-page of All extension settings goes back first
  // (screen-settings.js).
  addEventListener('spellspeed-back', event => {
    if (event.defaultPrevented || !panel?.isConnected || panel.dataset.section === 'preferences') return;
    if ([...document.querySelectorAll('.dblite-look-panel[role=dialog]')].some(n => n !== panel)) return;
    event.preventDefault(); closePanel();
  });
  // What is hidden for the window's size comes back with a wider one.
  let resizing = 0;
  addEventListener('resize', () => { if (!panel || resizing) return; resizing = requestAnimationFrame(() => { resizing = 0; draw(); }); });
  const TABLES = { plain: 'Base', crystal: 'Crystal', workshop: 'Workshop', astrolabe: 'Astrolabe' };
  const SETS = [['native', 'DuelingBook', { refinedSounds: false, ownSounds: false }], ['refined', 'Refined', { refinedSounds: true, ownSounds: false }], ['expressive', 'Expressive', { ownSounds: true, ownMellow: false }], ['mellow', 'Mellow', { ownSounds: true, ownMellow: true }]];
  const set = () => config.ownSounds === true ? config.ownMellow === true ? 'mellow' : 'expressive' : config.refinedSounds === false ? 'native' : 'refined';
  const stored = (key, fallback) => { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } };
  const keep = (key, value) => { try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch {} };
  // The fold used last opens again with the panel; the first time, all are closed.
  const FOLD_KEY = 'spellspeed-customize-fold';
  // The words a choice shows now (a summary reads them, so it always says what the control says).
  const shownText = control => (control?.matches?.('.sp-seg') ? control.querySelector('[aria-checked=true]')?.textContent : control?.selectedOptions?.[0]?.textContent) || '';
  // Show: Classic is DuelingBook's own animations (one choice per screen, own-duel.js), the others the show level both screens share (cast.js).
  const SHOWS = [
    ['classic', 'Classic', 'DuelingBook’s own moves, smoother', 'M30 9h20v26H30zM12 16h12M9 22h15M12 28h12'],
    ['calm', 'Calm', 'Cards travel and settle', 'M27 7h20v28H27zM31 12h12v10H31z'],
    ['vivid', 'Vivid', 'Monsters rise when Summoned', 'M27 13h20v24H27zM31 18v-6a6 6 0 1 1 12 0v10H31zM19 11l-5-3M55 11l5-3M18 22h-6M56 22h6'],
    ['full', 'Full show', '3D table, monsters stand', 'M16 14h42l12 23H4zM18 30v-9a5 5 0 1 1 10 0v9zM46 30v-9a5 5 0 1 1 10 0v9zM32 21v-7a5 5 0 1 1 10 0v7z'],
  ];
  // The look chosen in this panel, for the choices kept per look: outside a duel no board says which (audit-b #3).
  const lookChosen = () => (window.DBLiteDbLayout ? (window.DBLiteDbLayout.chosen() === 'db' ? 'db' : 'spellspeed') : undefined);
  const Anim = () => window.DBLiteOwnDuel?.animations;
  function open(section) {
    if (!on() || L.editing() || S.editing()) return false;
    if (panel) { closePanel(); return true; }
    const node = L.sidePanel('Customize'); if (!node) return false;
    panel = node; node.classList.add('dblite-appearance'); C()?.dress(); C()?.seen();
    const head = el('div', 'head'), state = el('div', 'state'), quick = el('div', 'sp-quick'), body = el('div', 'body'), foot = el('div', 'foot'), file = el('input');
    head.append(el('h3', '', 'Customize'), state); state.setAttribute('role', 'status');
    const say = text => { state.textContent = text; };
    const leaveFor = run => { closePanel(); run(); };
    // One block per setting (76613f5): its name beside its choices, or above them when they do not fit, and a one-line hint under them.
    const row = (box, title, control, hint) => {
      const r = el('div', 'row'), l = el('label', '', title); control.id = `dblite-appearance-${title.replace(/\W/g, '').toLowerCase()}`; l.htmlFor = control.id;
      if (control.matches('.sp-seg')) { l.id = `${control.id}-label`; control.setAttribute('aria-labelledby', l.id); }
      r.append(l, control);
      if (hint) {
        const help = el('details', 'sp-setting-help'), toggle = el('summary', '', '?'), text = el('div', 'hint', hint);
        toggle.setAttribute('aria-label', 'About ' + title); text.id = `${control.id}-help`; text.setAttribute('role', 'tooltip'); toggle.setAttribute('aria-describedby', text.id);
        help.append(toggle, text); r.append(help); helpTip(help);
      } box.append(r); return control;
    };
    const choice = (options, run) => options.length && options.length <= 4 ? segmented(options, run) : (() => { const s = el('select'); for (const [value, text] of options) { const o = el('option', '', text); o.value = value; s.append(o); } s.addEventListener('change', () => run(s.value)); return s; })();
    const tick = (box, title, hint, get, put) => { const n = el('input'); n.type = 'checkbox'; row(box, title, n, hint); n.addEventListener('change', () => { put(n.checked); draw(); }); return { n, sync: () => { n.checked = get(); } }; };
    // A row hidden where it does nothing (with one line saying why) is still shown once the player has changed it (M'boss, 2026-11-29).
    const gate = (control, inert, changed = false) => { const r = control?.closest?.('.row'); if (r) r.hidden = !!inert && !changed; };
    const folds = [];
    // The folds scroll on their own, or with the whole panel on a short screen (looks.js, max-height).
    const scrollTo = d => { if (body.scrollHeight > body.clientHeight) body.scrollTop = Math.max(0, d.offsetTop - body.offsetTop); else node.scrollTop = Math.max(0, d.offsetTop - 8); };
    const fold = (id, title) => {
      const d = el('details', 'sp-fold'), s = el('summary'), value = el('i'), note = el('div', 'hint sp-note'), box = el('div', 'sp-in');
      d.dataset.fold = id; s.append(el('span', '', title), value); note.hidden = true; d.append(s, note, box);
      d.addEventListener('toggle', () => {
        if (!d.open) { if (stored(FOLD_KEY, '') === id) keep(FOLD_KEY, ''); return; }
        for (const f of folds) if (f.node !== d && f.node.open) f.node.open = false;
        keep(FOLD_KEY, id); requestAnimationFrame(() => { if (d.open) scrollTo(d); });
      });
      const f = { id, node: d, value, note, box }; folds.push(f); body.append(d); return f;
    };
    const more = (f, what) => { const d = el('details', 'sp-more'), s = el('summary'), box = el('div', 'sp-in'); s.append(el('span', '', 'More'), el('i', '', what)); d.append(s, box); return { node: d, box }; };
    const shut = (f, inert, why, changed = false) => { f.note.textContent = why || ''; f.note.hidden = !inert || !why; f.box.hidden = !!inert && !changed; };

    // ---------- Quick block: Duel screen, Show ----------
    const screens = window.DBLiteScreens?.mount(node, section);
    const layoutSelect = !screens && window.DBLiteDbLayout ? row(quick, 'Duel screen', choice([['db', 'DuelingBook'], ['', 'Spellspeed']], id => { endTrial(); window.DBLiteDbLayout?.choose(id); draw(); }), 'DuelingBook: the screen you know. Spellspeed: our own table.') : null;
    const showOptions = SHOWS.filter(([id]) => id === 'classic' ? !!Anim() : !!C());
    const space = window.DBLiteSpace;
    let syncShow = null;
    if (showOptions.length) {
      const block = el('div', 'row sp-show'), label = el('label', '', 'Duel animation style'), tiles = el('div', 'levels'), hint = el('div', 'hint sp-show-hint'), why = el('span');
      let restoreStanding = false, dismissed = '';
      const back = button('', () => {
        endTrial();
        if (restoreStanding) window.DBLiteSpace.setLighterEffects('off');
        else C().choose(C().get().show, true);
        draw();
      }, 'play');
      const ok = button('OK', () => { dismissed = why.textContent; hint.hidden = true; }, 'play');
      tiles.id = 'dblite-appearance-show'; label.id = 'dblite-appearance-show-label'; label.htmlFor = tiles.id; tiles.setAttribute('role', 'group'); tiles.setAttribute('aria-labelledby', label.id);
      const pick = id => {
        endTrial();
        if (id === 'classic') Anim()?.set('db', lookChosen());
        else {
          const wasClassic = Anim()?.get(lookChosen()) === 'db';
          if (wasClassic) Anim().set('spellspeed', lookChosen());
          // Back from Classic to the level kept under it: the level as the player left it (its own switches and the 3D table stay),
          // marked as the player's choice (cast.js set: the Watcher is told, a preset carries it).
          if (!wasClassic || C().get().show !== id) C().choose(id); else C().set({});
        }
        draw();
      };
      const made = showOptions.map(([id, name, line, path]) => { const t = button('', () => pick(id), 'level'); t.dataset.level = id; t.title = line; t.append(C() ? C().drawn(path, '0 0 74 40') : el('span'), el('b', '', name), el('small', '', line)); tiles.append(t); return t; });
      hint.append(why, back, ok); block.append(label, tiles, el('small', 'sp-scope', 'Classic applies to this screen. Other styles are shared.'), hint); quick.append(block);
      syncShow = () => {
        const classic = Anim()?.get(lookChosen()) === 'db', now = classic ? 'classic' : C()?.get().show;
        for (const t of made) t.setAttribute('aria-pressed', String(t.dataset.level === now));
        const name = SHOWS.find(([id]) => id === now)?.[1] || '', changed = !classic && !!C()?.changed();
        const tableless = now === 'full' && C().tableless();
        restoreStanding = !classic && !tableless && C()?.get().rise === 'standing' && space?.lowPower?.() === true;
        why.textContent = restoreStanding ? (space.lighterEffects() === 'auto' && space.slowTable()
          ? 'Monsters stopped standing for this duel because some frames were slow.'
          : 'Monsters return to their cards while Lighter effects is on.')
          : tableless ? 'Full show needs the 3D table to keep monsters standing.'
          : changed ? `Your settings differ from the ${name} defaults.` : '';
        back.textContent = restoreStanding ? 'Keep them standing' : `Restore ${name} defaults`;
        back.hidden = !restoreStanding && (!changed || tableless);
        if (why.textContent !== dismissed) dismissed = '';
        hint.hidden = !why.textContent || why.textContent === dismissed;
        return now;
      };
    }
    const lighter = space?.setLighterEffects && row(quick, 'Lighter effects',
      choice([['auto', 'Auto'], ['off', 'Off'], ['on', 'On']], v => space.setLighterEffects(v)),
      'Choose when to simplify effects.');
    const shownLevel = () => (Anim()?.get(lookChosen()) === 'db' ? 'classic' : C()?.get().show || 'calm');

    // ---------- Colours & background ----------
    const colours = fold('colours', 'Colours & background'), tiles = el('div', 'tiles'), lookRow = el('div', 'acts'), themeHint = el('div', 'hint');
    // The DuelingBook screen's night mode (user, 2026-12-02): its white panels and menus dark; not shown on the Spellspeed screen.
    const nightSelect = window.DBLiteDbLayout?.night ? row(colours.box, 'Night mode', choice([['off', 'Off'], ['on', 'On']], v => { window.DBLiteDbLayout.night(v === 'on'); draw(); }), 'Dark panels and menus; the board stays DuelingBook’s.') : null;
    const theme = el('div', 'sp-theme'); theme.append(el('div', 'sp-name', 'Colour theme'), tiles, themeHint, lookRow); colours.box.append(theme);
    const tableSelect = row(colours.box, 'Board style', choice(Object.entries(TABLES), id => { L.setTable(id); draw(); }), 'The shape of the zones and the mat.');
    const zonesSelect = row(colours.box, 'Zone outlines', choice([['default', 'Default'], ['soft', 'Soft'], ['medium', 'Medium'], ['none', 'None']], value => {
      const look = lookChosen(), fallback = look === 'db' ? 'db' : 'theme';
      window.DBLiteDbLayout?.zones?.(value === 'default' ? fallback : value, look); draw();
    }), 'Line strength for this duel screen.');
    const colourMore = more(colours, 'fit, position, dim, blur');
    const photo = fieldControls(colours.box, colourMore.box, row, choice, say); colours.box.append(colourMore.node);

    // ---------- Cards ----------
    const cardText = window.DBLiteOwnDuel?.cardText;
    const cards = space || cardText ? fold('cards', 'Cards') : null, cardMore = cards ? more(cards, 'cards with their own finish, card surface') : null;
    const table = space ? fold('table', '3D table') : null, tableMore = table ? more(table, 'cards under the pointer, 3D card moves') : null;
    // The 3D table's and the cards' rows of space.js, under the panel's names and in their folds.
    const SPACE = {
      Finish: ['Card finish', 'The foil every card gets, unless it has its own.'], "Opponent's cards too": ['Opponent’s cards too', 'Give the opponent’s cards the finish as well.'],
      Sleeves: ['Sleeves', 'Card backs wear your sleeve.'], Board: ['3D table', 'Switch between the flat and tilted table.', () => quick], Angle: ['Angle', 'How far the table leans toward you.'],
      'Laid on': ['Table surface', 'What the board lies on.'], 'Card texture': ['Card surface', 'How cards catch the light on the 3D table.', () => cardMore.box],
      Cards: ['Cards under the pointer', 'Cards tilt toward your pointer.', () => tableMore.box], Moves: ['3D card moves', 'How cards fly, land and shuffle on the 3D table.', () => tableMore.box],
    };
    const spaceRow = (box, title, control) => { const [name = title, hint, where] = SPACE[title] || []; return row(where ? where() : box, name, control, hint); };
    let syncCardLook = null, cardTextSelect = null, finishSelect = null, surfaceSelect = null;
    if (space) {
      syncCardLook = space.lookControls(cards.box, spaceRow, choice);
      if (space.setSleeve) {
        const input = el('input'), actions = el('div', 'acts');
        input.type = 'file'; input.accept = 'image/jpeg,image/png,image/webp'; input.hidden = true;
        const choose = button('Choose image…', () => input.click());
        const save = async file => {
          choose.disabled = remove.disabled = true;
          try { await space.setSleeve(file); say(file ? 'Sleeve applied.' : 'Sleeve removed.'); }
          catch (error) { say(error.message || 'Unable to save sleeve.'); }
          finally { input.value = ''; choose.disabled = remove.disabled = false; remove.hidden = !space.hasSleeve(); draw(); }
        };
        const remove = button('Remove', () => save(null)); remove.hidden = !space.hasSleeve();
        input.addEventListener('change', () => { if (input.files[0]) save(input.files[0]); });
        actions.append(choose, remove, input);
        row(cards.box, 'Sleeve image', actions, 'Your card backs on this device. The image is cropped to fit.');
      }
      finishSelect = cards.box.querySelector('#dblite-appearance-cardfinish');
      // DBuddy's rarities dress DuelingBook's own cards; this view draws its own, so they wear our finish (user, 2026-12-01).
      if (window.DBLiteRules?.dbuddy?.().foils) {
        const note = el('div', 'hint sp-dbuddy-foils', 'DBuddy’s rarities show on DuelingBook’s own screen. In this view, cards wear the finish you choose here.');
        const finishRow = finishSelect?.closest('.row');
        if (finishRow) finishRow.after(note); else cards.box.append(note);
      }
    }
    if (cardText) cardTextSelect = row(cards.box, 'Card text', choice([['printed', 'Printed'], ['split', 'Split ①② effects']], v => { cardText.set(v); draw(); }), 'Number each effect in the text you read.');
    if (space) {
      // The cards that have a finish of their own; one is set from the card's own menu (Finish ▸), not by typing its name (#20).
      const list = el('div', 'sp-rarity-list'), reset = button('Reset all', space.resetRarities), how = el('div', 'hint', 'A card’s own finish is set in the Deck Constructor (its Finish row).');
      const control = el('div', 'sp-finish-settings'), heading = el('div', 'sp-name', 'Cards with their own finish');
      heading.id = 'sp-finish-heading'; control.setAttribute('role', 'group'); control.setAttribute('aria-labelledby', heading.id);
      control.append(heading, how, list, reset); cardMore.box.append(control);
      const R = window.DBLiteRarity, names = new Map(space.rarities().map(({ id, label }) => [id, label]));
      // A preset by its name; a mix of its own by what it is made of.
      const nameOf = id => names.get(id) || (R ? `${R.label(id)} (${R.describe(id)})` : id);
      syncRarities = () => {
        const entries = space.rarityEntries().sort(([a], [b]) => a.localeCompare(b));
        const items = entries.map(([name, id]) => {
          const entry = el('div', 'sp-rarity-entry'), remove = button('×', () => space.setRarity(name, null));
          remove.setAttribute('aria-label', `Reset finish for ${name}`);
          entry.append(el('span', '', `${name} · ${nameOf(id)}`), remove);
          return entry;
        });
        list.replaceChildren(...items);
        reset.disabled = !entries.length;
      };
      syncRarities();
    }

    // ---------- Motion ----------
    const motion = C() ? fold('motion', 'Motion') : null, motionMore = motion ? more(motion, 'figure height and size, the opponent’s figures, effect colours') : null, motionSync = [];
    let speedSelect = null, riseSelect = null, marksSelect = null, liftSelect = null, sizeInput = null, oppTick = null, oppWaySelect = null, effectColours = null;
    if (motion) {
      const pick = (box, title, key, options, hint) => { const n = row(box, title, choice(options, v => { C().set({ [key]: v }); draw(); }), hint); motionSync.push(() => { n.value = C().get()[key]; }); return n; };
      speedSelect = pick(motion.box, 'Speed', 'speed', [['brisk', 'Brisk'], ['normal', 'Normal'], ['slow', 'Slow']], 'How fast cards and effects move.');
      riseSelect = pick(motion.box, 'Monster figures', 'rise', [['off', 'Off'], ['summon', 'On summon'], ['standing', 'Stay standing']], 'Monsters come out of their cards.');
      marksSelect = pick(motion.box, 'Summon effect', 'marks', [['off', 'Off'], ['ring', 'Ring'], ['full', 'Ring and symbols']], 'A ring, and the Attribute and kind, when a monster is Summoned.');
      liftSelect = pick(motionMore.box, 'Figure height', 'lift', [['off', 'Off'], ['low', 'Low'], ['medium', 'Medium'], ['full', 'Full']], 'How far a monster comes out of its card.');
      sizeInput = el('input'); sizeInput.type = 'range'; sizeInput.min = 80; sizeInput.max = 140; sizeInput.step = 5;
      const sizeShown = el('output', 'sp-val'); row(motionMore.box, 'Figure size', sizeInput, 'Bigger or smaller figures.'); sizeInput.after(sizeShown);
      sizeInput.addEventListener('input', () => { sizeShown.textContent = `${sizeInput.value} %`; });
      sizeInput.addEventListener('change', () => { C().set({ size: Number(sizeInput.value) }); draw(); });
      motionSync.push(() => { sizeInput.value = C().get().size; sizeInput.title = sizeShown.textContent = `${C().get().size} %`; });
      oppTick = tick(motionMore.box, 'Opponent’s monsters too', 'The opponent’s monsters rise too.', () => C().get().opp, v => C().set({ opp: v })); motionSync.push(oppTick.sync);
      // The opponent's figures upright for you, or turned their way round like their cards (user, 2026-11-29).
      oppWaySelect = pick(motionMore.box, 'Opponent’s figures', 'oppWay', [['face', 'Face you'], ['card', 'Turn like the card']], 'Upright for you, or turned the way their card lies.');
      // Summon colour and Attribute colours, one choice: the ring in the monster's Attribute, its summon type, or its player's colour
      // (Attribute colours off; then the summon colour does nothing, cast.js). Stored as before: { colour, attribute }.
      effectColours = row(motionMore.box, 'Effect colours', choice([['attribute', 'Attribute'], ['summon', 'Summon type'], ['player', 'Player']], v => { C().set(v === 'player' ? { attribute: false } : { attribute: true, colour: v }); draw(); }), 'What colours the ring: the monster, how it was Summoned, or whose it is.');
      motionSync.push(() => { const g = C().get(); effectColours.value = g.attribute ? g.colour : 'player'; });
      motion.box.append(motionMore.node);
      if (table) body.insertBefore(motion.node, table.node); // Motion before the 3D table, as listed
    }
    // The 3D table's own rows; Moves is the panel's when cast.js is there (before: Motion → Table moves).
    let syncSpace = null, movesSelect = null;
    if (table) {
      syncSpace = space.controls(() => table.box, spaceRow, choice, button);
      if (C()) movesSelect = spaceRow(table.box, 'Moves', choice([['full', 'Full'], ['quiet', 'Quiet'], ['off', 'Off']], v => { space.use({ ...space.get(), moves: v }); draw(); }));
      table.box.append(tableMore.node);
      surfaceSelect = cardMore.box.querySelector('#dblite-appearance-cardsurface');
    }
    if (cardMore) cards.box.append(cardMore.node);

    // ---------- Help while playing ----------
    const help = fold('help', 'Help while playing'), helpSync = [];
    let watcherSelect = null;
    if (window.DBLiteWatch) {
      // Named by what each shows (a player's review, 2026-11-27). What watch.js draws: the numbers are the Chain Link numbers on the
      // cards (Full show only); the list is its sheet (left column, a tab of the log in a small window, the Watcher button's drawer in the
      // DuelingBook layout). The DuelingBook look shows no Watcher until the player asks for it there (user, 2026-11-29); a choice there
      // also sets the level both looks share.
      const dbKey = 'spellspeed-dblook-watcher', dbOn = () => stored(dbKey, '') === 'on';
      watcherSelect = row(help.box, 'Watcher', choice([['off', 'Off'], ['marks', 'Chain numbers'], ['sheet', 'Numbers and list']], v => {
        if (lookChosen() === 'db') { keep(dbKey, v === 'off' ? '' : 'on'); if (v !== 'off') C().set({ watcher: v }); }
        else C().set({ watcher: v });
        window.DBLiteOwnDuel?.redraw(true); draw();
      }));
      watcherSelect.parentElement.append(el('div', 'hint sp-watch-hint', 'Numbers: Chain Links on the cards, in Full show. List: effects used this turn, what still holds and what is still open, in the left column (DuelingBook screen: its Watcher button).'));
      helpSync.push(() => { watcherSelect.value = lookChosen() === 'db' && !dbOn() ? 'off' : C().get().watcher; });
      const advice = tick(help.box, 'Watcher advice', 'Show responses, effect reminders and battle forecasts at the top of the Watcher.', () => window.DBLiteWatch.advice?.() === true, v => window.DBLiteWatch.setAdvice(v));
      const recap = tick(help.box, 'Turn recap', 'A short summary line after each turn.', () => C().get().recap, v => C().set({ recap: v }));
      const guess = tick(help.box, 'Guess which effect', '≈ marks the effect a card most likely used. A guess, not a ruling.', () => C().guessing(), v => C().guess(v));
      helpSync.push(advice.sync, recap.sync, guess.sync);
    }
    // Chat bubbles, one switch per look (user, 2026-11-29: off by default in the DuelingBook look, which has none of its own).
    const bubbleSelect = window.DBLiteBubbles ? row(help.box, 'Chat bubbles', choice([['off', 'Off'], ['on', 'On']], v => { window.DBLiteBubbles.set(lookChosen() === 'db' ? { db: v === 'on' } : { on: v === 'on' }); draw(); }), 'Chat lines appear beside the player who wrote them.') : null;
    // The DuelingBook look's own few choices (user, 2026-11-28): whose card menus, and Spellspeed's Find card button on the left.
    const menuSelect = row(help.box, 'Card menu style', choice([['db', 'DuelingBook'], ['spellspeed', 'Spellspeed']], v => { keep('spellspeed-dblook-menu', v); window.dispatchEvent(new CustomEvent('spellspeed-dblook-menu', { detail: v })); draw(); }), 'DuelingBook: on hover, over the card. Spellspeed: right-click, beside it.');
    const findSelect = row(help.box, 'Find card button', choice([['on', 'Shown'], ['off', 'Hidden']], v => { keep('spellspeed-dblook-find', v); window.DBLiteOwnDuel?.redraw(true); draw(); }), 'Spellspeed’s ⌕ Find card button on the left.');
    const arrange = cardMenuRows(help.box);

    // ---------- Sound ----------
    const sounds = fold('sound', 'Sound'), setSelect = row(sounds.box, 'Sound pack', choice([], () => {}), 'Which sounds the duel plays.'), hint = el('div', 'hint'), mineSelect = row(sounds.box, 'Your sounds', choice([], () => {}), 'Sound sets you made from your own files.'), volume = el('input'), soundRow = el('div', 'acts');
    setSelect.addEventListener('change', () => { const found = SETS.find(([id]) => id === setSelect.value); if (!found) return; Object.assign(config, found[2]); window.postMessage({ type: 'DBLITE_QUICK', ...found[2] }, location.origin); draw(); });
    mineSelect.addEventListener('change', async () => { await S.use(mineSelect.value); draw(); });
    volume.type = 'range'; volume.min = 0; volume.max = 100; volume.step = 5; row(sounds.box, 'Volume', volume, 'A sample plays when you let go.'); sounds.box.append(hint, soundRow);
    volume.addEventListener('input', () => { config.vfxVolume = Number(volume.value); volume.title = `${volume.value} %`; });
    volume.addEventListener('change', () => { window.postMessage({ type: 'DBLITE_VOLUME', volume: Number(volume.value) }, location.origin); setTimeout(() => window.DBLiteCue?.('draw', true), 150); });

    draw = () => {
      if (!node.isConnected) return;
      window.DBLiteSpace?.draw(); syncCardLook?.(); syncSpace?.(); const level = syncShow?.() || shownLevel();
      if (lighter) {
        lighter.value = space.lighterEffects();
        const reason = lighter.value === 'on' ? 'You enabled lighter effects.' : space.slowTable()
          ? 'Auto enabled lighter effects after slow frames in this duel.' : 'Auto enabled lighter effects based on the hardware reported by your browser.';
        const note = lighter.parentElement.querySelector('.hint');
        note.textContent = space.lowPower()
          ? reason + ' Table foil stays still, shadows are reduced and figures return to their cards. Choose Off for full effects.'
          : lighter.value === 'auto' ? 'Full effects are active. Auto can simplify them if the table slows down.' : 'Full effects are active.';
        lighter.parentElement.dataset.effective = space.lowPower() ? 'Lighter' : 'Full';
      }
      for (const fn of [...motionSync, ...helpSync]) fn();
      const db = window.DBLiteDbLayout?.chosen() === 'db', mode = L.root()?.dataset.mode || 'wide', classic = level === 'classic';
      if (layoutSelect) layoutSelect.value = db ? 'db' : '';
      // Colours & background.
      const now = trial?.preset.look ? null : L.currentId();
      tiles.replaceChildren();
      for (const { id, name, look } of [{ id: '', name: 'Spellspeed', look: null }, ...L.list()]) {
        // The player's pick wins over a field background's proposed theme, which goes (user, 2026-11-29: it stayed on the board).
        const t = button('', () => { endTrial(); photo.dismiss(); L.use(id); draw(); }, 'tile'), c = look?.colours || L.colours, swatch = el('i');
        t.setAttribute('aria-pressed', String(now === id));
        swatch.style.background = c.table; for (const key of ['opp', 'me']) { const dot = el('b'); dot.style.background = c[key]; swatch.append(dot); }
        t.append(swatch, el('span', '', name)); if (id === 'dbuddy') t.title = 'Follows the theme you picked in DBuddy: its colours, and its scene behind the board. Change the theme in DBuddy and this follows.'; tiles.append(t);
      }
      // Theme colours reach the DuelingBook board too (3a0558c), from a look the player picked (ca98fcb).
      themeHint.textContent = db ? 'On this screen: the zone outlines, a light tint of the table and the LP bars.' : 'Colours of the table, panels and zones.';
      const name = now ? L.list().find(l => l.id === now)?.name : '';
      lookRow.replaceChildren(button(now?.startsWith('my:') ? `Edit ${name}` : name && now !== 'dbuddy' ? `Make your own from ${name}` : 'Make your own look', () => leaveFor(() => { endTrial(); L.editor(open); }), 'od-btn edit'), button('Paste a code', () => L.importPanel(() => draw()), 'play'));
      if (now?.startsWith('my:')) lookRow.append(button('Remove', b => { if (b.textContent !== 'Remove it?') { b.textContent = 'Remove it?'; return; } L.remove(now); draw(); }, 'play'));
      tableSelect.value = L.root()?.dataset.table || 'plain';
      gate(tableSelect, db && !L.standing(), tableSelect.value !== 'plain');
      if (window.DBLiteDbLayout?.zones) {
        const value = window.DBLiteDbLayout.zones(undefined, lookChosen());
        zonesSelect.querySelector('[data-value=default]').textContent = db ? 'DuelingBook' : 'Theme';
        zonesSelect.value = value === 'db' || value === 'theme' ? 'default' : value;
      }
      zonesSelect.parentElement.hidden = !window.DBLiteDbLayout?.zones;
      const night = db && !!nightSelect && window.DBLiteDbLayout.night();
      if (nightSelect) { nightSelect.value = night ? 'on' : 'off'; nightSelect.parentElement.hidden = !db; }
      photo.sync(); colourMore.node.hidden = !F.get();
      colours.value.textContent = `${night ? 'Night · ' : ''}${trial?.preset.look ? trial.preset.look.name : now ? name || L.name() : 'Spellspeed'} · ${F.get() ? 'picture' : 'no picture'}`;
      // Motion: under Classic only Speed (DuelingBook's moves are never slower than its own: no Slow, own-duel.js); figures and summon
      // effects only in a wide window (cast.js view()).
      if (motion) {
        // In the Android app a phone in landscape (compact) has them too (cast.js roomy).
        const g = C().get(), d = C().clean({ show: g.show }), small = mode !== 'wide' && !(mode === 'compact' && document.documentElement.classList.contains('dbetter-app')), inert = classic || small;
        speedSelect.querySelector('[data-value=slow]').hidden = classic && g.speed !== 'slow';
        gate(riseSelect, inert, g.rise !== d.rise); gate(marksSelect, inert, g.marks !== d.marks);
        const figs = inert || g.rise === 'off';
        gate(liftSelect, figs, g.lift !== d.lift); gate(sizeInput, figs, g.size !== d.size); gate(oppTick.n, figs, g.opp !== d.opp);
        gate(oppWaySelect, figs || !g.opp, g.oppWay !== d.oppWay); gate(effectColours, inert, effectColours.value !== 'attribute');
        motionMore.node.hidden = ![...motionMore.box.children].some(n => !n.hidden);
        motion.note.textContent = classic ? 'More motion comes with Calm, Vivid or Full show.' : small ? 'Figures and summon effects need a wider window.' : ''; motion.note.hidden = !motion.note.textContent;
        motion.value.textContent = `${shownText(speedSelect)} speed · ${classic ? 'DuelingBook’s moves' : small ? 'no figures at this size' : `figures ${g.rise === 'off' ? 'off' : shownText(riseSelect).toLowerCase()}`}`;
      }
      // 3D table: the Spellspeed screen's, never on a phone (space.js active()); kept in view once it is on.
      if (table) {
        const t = space.get(), d = space.clean(null), phone = mode === 'phone', inert = db || phone;
        gate(node.querySelector('#dblite-appearance-3dtable'), inert);
        shut(table, inert, db ? 'The 3D table is part of the Spellspeed screen.' : phone ? 'The 3D table is not shown on phones.' : '', t.on);
        if (movesSelect) { movesSelect.value = t.moves; gate(movesSelect, classic || !t.on, t.moves !== d.moves); }
        if (surfaceSelect) gate(surfaceSelect, !t.on, t.finish !== d.finish);
        for (const [id, changed] of [['angle', t.tilt !== d.tilt], ['tablesurface', t.table !== d.table]]) { const n = node.querySelector(`#dblite-appearance-${id}`); if (n) gate(n, !t.on, changed); }
        const cardsRow = node.querySelector('#dblite-appearance-cardsunderthepointer');
        if (cardsRow) gate(cardsRow, !t.on, t.cards !== d.cards);
        tableMore.node.hidden = ![...tableMore.box.children].some(n => !n.hidden);
        table.value.textContent = inert && !t.on ? (db ? 'Spellspeed screen' : 'not on phones') : t.on ? `3D · ${shownText(node.querySelector('#dblite-appearance-tablesurface'))}` : 'Flat';
      }
      // Cards.
      if (cardTextSelect) cardTextSelect.value = cardText.get();
      if (cardMore) cardMore.node.hidden = ![...cardMore.box.children].some(n => !n.hidden);
      if (cards) {
        const sleeves = node.querySelector('#dblite-appearance-sleeves');
        cards.value.textContent = space ? `${shownText(finishSelect) || 'Plain'} · sleeves ${sleeves?.value === 'on' ? 'on' : 'off'}` : shownText(cardTextSelect);
      }
      // Help while playing: the card menu's two rows are the DuelingBook screen's; arranging is for Spellspeed's menus.
      if (bubbleSelect) { const b = window.DBLiteBubbles.get(); bubbleSelect.value = (db ? b.db : b.on) ? 'on' : 'off'; }
      menuSelect.value = stored('spellspeed-dblook-menu', 'db'); findSelect.value = stored('spellspeed-dblook-find', 'on');
      menuSelect.parentElement.hidden = findSelect.parentElement.hidden = !db || !window.DBLiteDbLayout;
      arrange?.sync(db && menuSelect.value === 'db');
      help.value.textContent = [watcherSelect ? `Watcher: ${{ off: 'off', marks: 'numbers', sheet: 'list' }[watcherSelect.value]}` : '', bubbleSelect ? `bubbles ${bubbleSelect.value}` : ''].filter(Boolean).join(' · ');
      // Sound.
      const forced = L.current()?.sounds.set, byLook = forced && forced !== 'player';
      setSelect.replaceChildren(...SETS.map(([value, text]) => { const o = el('option', '', text); o.value = value; return o; })); setSelect.value = byLook ? forced : set(); setSelect.disabled = byLook || config.sounds === false;
      hint.textContent = config.sounds === false ? 'Spellspeed’s sounds are off in its settings.' : byLook ? 'This look brings its own sounds.' : ''; hint.hidden = !hint.textContent;
      mineSelect.replaceChildren(...['', ...S.names()].map(n => { const o = el('option', '', n || 'None'); o.value = n; return o; })); mineSelect.value = S.name(); mineSelect.parentElement.hidden = !S.names().length;
      volume.value = config.vfxVolume ?? 100; volume.title = `${volume.value} %`;
      soundRow.replaceChildren(button(S.name() ? 'Edit your sounds' : 'Use your own sounds', () => leaveFor(() => { endTrial(); S.editor(open); }), 'od-btn edit'));
      if (S.name()) soundRow.append(button('Remove', async b => { if (b.textContent !== 'Remove it?') { b.textContent = 'Remove it?'; return; } await S.remove(S.name()); draw(); }, 'play'));
      sounds.value.textContent = `${config.sounds === false ? 'off' : shownText(setSelect)} · ${volume.value} %`;
      // A fold with nothing to show here is left out.
      for (const f of folds) f.node.hidden = !f.box.querySelector('.row:not([hidden]),.sp-theme,.sp-cm-box:not([hidden]),[data-act=clear-table]') && f.note.hidden;
      L.colourSide(node);
    };
    // Share ▾ (before: Share, Open and Include background): the setup as one file, a file opened, the background with it.
    file.type = 'file'; file.accept = '.json,application/json'; file.hidden = true;
    file.addEventListener('change', () => { const chosen = file.files?.[0]; file.value = ''; say(''); openFile(chosen, say); });
    const shareMenu = el('details', 'sp-share'), shareHead = el('summary', 'od-btn', 'Share ▾'), shareBox = el('div', 'sp-share-box');
    const include = el('input'), includeLabel = el('label', 'sp-include-field', 'with my background');
    include.type = 'checkbox'; includeLabel.prepend(include);
    const syncPhoto = photo.sync;
    photo.sync = () => { syncPhoto(); includeLabel.hidden = !F.get(); if (includeLabel.hidden) include.checked = false; };
    F.ready.then(() => { if (panel === node) draw(); });
    const share = button('Save my setup as a file', () => {
      const text = toFile(include.checked);
      include.checked = false; shareMenu.open = false;
      if (!text) { say(F.get() ? 'Tick “with my background” to share this field on its own.' : 'Choose a look or your own sounds first.'); return; }
      const link = el('a'), address = URL.createObjectURL(new Blob([text], { type: 'application/json' })), name = JSON.parse(text).name;
      link.href = address; link.download = `${name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'preset'}.spellspeed.json`;
      document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(address), 4000);
      say(S.current() ? 'Saved as a preset. Share only sounds you made or may share.' : 'Saved as a preset.');
    });
    share.title = 'Save the current appearance as one file';
    const openButton = button('Load a file', () => { shareMenu.open = false; file.click(); }); openButton.title = 'Open a preset file, or drop one on the duel';
    shareBox.append(share, openButton, includeLabel); shareMenu.append(shareHead, shareBox);
    // Rows that space.js handles itself (finish, sleeves, the 3D table) do not redraw the panel: any change does, after its own handler,
    // so the summaries say what was just chosen (seen live: "sleeves on" after Off).
    // Caught on the way down (a row of buttons sends a change that does not bubble), drawn from a listener added to the control, which
    // runs after the control's own: a microtask queued here ran first on a real click (the browser runs them as each listener returns),
    // put the stored value back, and that was stored (reviewer, 2026-11-30: Turn recap and Watcher advice did not tick).
    body.addEventListener('change', event => event.target.addEventListener('change', () => queueMicrotask(() => { if (panel === node) draw(); }), { once: true }), true);
    foot.append(shareMenu, button('Close', closePanel), file); node.append(head, ...(screens ? [screens] : []), quick, body, foot);
    if (!quick.childElementCount) quick.hidden = true;
    draw();
    const last = folds.find(f => f.id === stored(FOLD_KEY, '') && !f.node.hidden);
    if (last) last.node.open = true;
    return true;
  }
  // Background picture: Choose image and Remove beside its name, the picture small under them, its fit, place, dim and blur under More.
  function fieldControls(box, moreBox, row, choice, say) {
    const details = el('div', 'sp-field-options'), file = el('input'), active = el('div'), status = el('span', 'hint'), preview = el('div', 'sp-field-proposal');
    details.id = 'sp-field-options';
    file.type = 'file'; file.accept = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp'; file.hidden = true;
    const perform = async work => {
      if (fieldBusy) return;
      fieldBusy = true; sync();
      try { await work(); } catch (error) { say(error.message); }
      finally { fieldBusy = false; sync(); draw(); }
    };
    const choose = button('Choose image…', () => file.click());
    const remove = button('Remove background', () => perform(async () => {
      endTrial(); await F.remove(); fieldProposal = null; proposal(); say('Field background removed.');
    }));
    // The picture in use, small (96 x 54), drawn from the stored file (no address is fetched).
    const thumb = el('canvas', 'sp-field-thumb'); thumb.width = 96; thumb.height = 54; thumb.hidden = true; thumb.setAttribute('aria-hidden', 'true');
    let thumbOf = '';
    async function drawThumb(bg) {
      const key = bg ? `${bg.name}/${bg.data.length}` : '';
      if (key === thumbOf) return; thumbOf = key; thumb.hidden = true;
      if (!bg) return;
      try {
        const bytes = Uint8Array.from(atob(bg.data.slice(bg.data.indexOf(',') + 1)), ch => ch.charCodeAt(0)), image = await createImageBitmap(new Blob([bytes]));
        const g = thumb.getContext('2d'), k = Math.max(96 / image.width, 54 / image.height);
        if (g && thumbOf === key) { g.clearRect(0, 0, 96, 54); g.drawImage(image, (96 - image.width * k) / 2, (54 - image.height * k) / 2, image.width * k, image.height * k); thumb.hidden = false; }
        image.close?.();
      } catch {}
    }
    const options = el('div', 'acts'); options.append(choose, remove);
    row(box, 'Background picture', options, 'Your own picture under the field.');
    details.append(thumb, status, preview, file); box.append(details); moreBox.append(active);
    const change = patch => perform(async () => { endTrial(); await F.change(patch); });
    const fit = row(active, 'Fit', choice([['cover', 'Cover'], ['contain', 'Contain'], ['tile', 'Tile']], fit => change({ fit })), 'How the picture fills the field.');
    const position = row(active, 'Position', choice([['centre', 'Centre'], ['top', 'Top'], ['bottom', 'Bottom']], position => change({ position })), 'Which part stays in view.');
    // Dim and Blur show their value beside them.
    const range = (title, key, max, unit, hint) => {
      const input = el('input'), shown = el('output', 'sp-val'); input.type = 'range'; input.min = 0; input.max = max; input.unit = unit; input.shown = shown;
      input.addEventListener('input', () => { input.title = shown.textContent = input.value + unit; });
      input.addEventListener('change', () => change({ [key]: Number(input.value) }));
      row(active, title, input, hint).after(shown); return input;
    };
    const dim = range('Dim', 'dim', 80, '%', 'Darker, so the cards stand out.'), blur = range('Blur', 'blur', 12, ' px', 'Softer, so the cards stand out.');
    function sync() {
      const bg = F.get();
      active.hidden = remove.hidden = !bg;
      for (const n of [fit, position, dim, blur, remove, choose, ...preview.querySelectorAll('button')]) n.disabled = fieldBusy;
      status.textContent = fieldBusy ? 'Preparing background…' : bg?.name || ''; status.hidden = !status.textContent;
      if (preview.hidden !== !fieldProposal) proposal();
      if (bg) {
        fit.value = bg.fit; position.value = bg.position;
        for (const [n, v] of [[dim, bg.dim], [blur, bg.blur]]) { n.value = v; n.title = n.shown.textContent = v + n.unit; }
      }
      drawThumb(bg);
    }
    function proposal() {
      preview.replaceChildren(); preview.hidden = !fieldProposal;
      if (!fieldProposal) return;
      // The proposal is tried on the board at once (#21): Use keeps it, Next shows the next of three, ✕ keeps the player's look. Once
      // the player has chosen their colours (L.picked), it is only offered here: their pick stays on the board (user, 2026-11-29).
      const look = F.propose(fieldProposal.palette, fieldProposal.name, fieldProposal.variant), c = look.colours;
      if (!trial && !L.picked?.()) L.tryLook(look);
      preview.style.setProperty('--sp-preview-page', c.page); preview.style.setProperty('--sp-preview-ink', c.ink);
      const swatches = el('div', 'sp-field-swatches'), actions = el('div', 'acts');
      for (const [key, name] of [['table', 'Table'], ['panel', 'Panel'], ['me', 'You'], ['opp', 'Opponent'], ['accent', 'Accent']]) {
        const sw = el('span', 'sp-sw'), dot = el('i'); dot.style.backgroundColor = c[key]; sw.title = `${name} ${c[key]}`; sw.append(dot, el('small', '', name)); swatches.append(sw);
      }
      const use = button('Use', () => {
        try {
          endTrial(); const id = L.add({ ...look, name: free(look.name, L.list().map(l => l.name)) }); L.tryLook(null, true); L.use(id);
          fieldProposal = null; proposal(); draw(); say('Theme saved.');
        } catch (error) { say(error.message); }
      }, 'od-btn sp-primary');
      const next = button('Next', () => { fieldProposal.variant = (fieldProposal.variant + 1) % 3; proposal(); });
      const keep = button('✕', () => { fieldProposal = null; L.tryLook(null); proposal(); draw(); }); keep.title = 'Keep my look'; keep.setAttribute('aria-label', 'Keep my look');
      actions.append(use, next, keep);
      preview.append(el('b', '', look.name), swatches, actions);
    }
    file.addEventListener('change', () => {
      const image = file.files?.[0]; file.value = '';
      if (image) perform(async () => {
        endTrial(); const palette = await F.choose(image); await F.change({ dim: F.dimFor(palette) });
        fieldProposal = { palette, name: F.get().name, variant: 0 }; proposal(); say('');
      });
    });
    proposal();
    // A look chosen in the panel ends the proposal (and its try on the board).
    const dismiss = () => { if (!fieldProposal) return; fieldProposal = null; L.tryLook(null); proposal(); };
    return { sync, dismiss };
  }

  // Customize → Help while playing → Arrange the card menu… (a player's review, 2026-11-27): the order of the plays in a card's menu,
  // unticked ones under its More ▸, group titles. The list and its store are own-duel.js's (DBLiteOwnDuel.cardMenu); saved at each
  // change, built once per opening (a redraw would take the focus from a title being typed). It orders Spellspeed's card menus: in the
  // DuelingBook screen with DuelingBook's menus it does nothing (own-duel.js openActions), and one line says so.
  function cardMenuRows(parent) {
    const M = window.DBLiteOwnDuel?.cardMenu; if (!M) return null;
    const box = el('details', 'sp-more sp-cm-box'), summary = el('summary'), inner = el('div', 'sp-in'), note = el('div', 'hint sp-note', 'This orders Spellspeed’s card menus: choose Card menu style Spellspeed to use it here.'), list = el('div', 'sp-cm-list'), acts = el('div', 'acts');
    summary.append(el('span', '', 'Arrange the card menu…'), el('i')); note.hidden = true; box.append(summary, note, inner); parent.append(box);
    // Two lists (the player, 2026-11-27): Monsters, and Spells/Traps, each with only the plays that kind of card can have, its own
    // order, hidden plays and titles.
    let kind = 'monster';
    const tabs = segmented([['monster', 'Monster'], ['spell', 'Spell/Trap']], v => { kind = v === 'spell' ? 'spell' : 'monster'; items = M.read(kind) || M.defaults(kind); list.scrollTop = 0; render(); });
    tabs.classList.add('sp-cm-tabs'); tabs.setAttribute('aria-label', 'Card menu for');
    inner.append(tabs, el('div', 'hint', 'Drag a play, or use ↑ ↓. Unticked plays wait under More ▸ at the foot of the menu; a title groups the plays below it.'), list, acts);
    const names = new Map(M.plays().map(({ play, label }) => [play, label]));
    let items = M.read(kind) || M.defaults(kind);
    const keep = () => { items = M.save(items, kind) || M.defaults(kind); };
    const move = (from, to, focus) => {
      if (to < 0 || to >= items.length || to === from) return;
      const [item] = items.splice(from, 1); items.splice(to, 0, item); keep(); render();
      list.children[to]?.querySelector(focus)?.focus();
    };
    const render = () => {
      const top = list.scrollTop;
      list.replaceChildren(...items.map((item, index) => {
        const row = el('div', 'sp-cm-row'), grip = el('span', 'sp-cm-grip', '⠿'), up = button('↑', () => move(index, index - 1, '.sp-cm-up'), 'sp-cm-up'), down = button('↓', () => move(index, index + 1, '.sp-cm-down'), 'sp-cm-down');
        grip.setAttribute('aria-hidden', 'true'); grip.title = 'Drag to move';
        row.append(grip);
        if ('title' in item) {
          row.classList.add('title'); const text = el('input'), remove = button('✕', () => { items.splice(index, 1); keep(); render(); }, 'sp-cm-x');
          text.type = 'text'; text.maxLength = 40; text.value = item.title; text.placeholder = 'Group title'; text.setAttribute('aria-label', 'Group title');
          text.addEventListener('input', () => { items[index] = { title: text.value }; keep(); });
          remove.setAttribute('aria-label', 'Remove this title'); remove.title = 'Remove this title';
          row.append(text, remove);
        } else {
          const name = names.get(item.play) || item.play, shown = el('input'), label = el('label', 'sp-cm-shown');
          row.dataset.play = item.play; shown.type = 'checkbox'; shown.checked = item.shown; shown.setAttribute('aria-label', `Show ${name}`);
          shown.addEventListener('change', () => { items[index] = { play: item.play, shown: shown.checked }; keep(); row.classList.toggle('off', !shown.checked); });
          label.append(shown, 'Shown'); row.classList.toggle('off', !item.shown);
          row.append(el('span', 'sp-cm-name', name), label);
        }
        up.disabled = index === 0; down.disabled = index === items.length - 1;
        up.setAttribute('aria-label', 'Move up'); down.setAttribute('aria-label', 'Move down');
        row.append(up, down);
        // A drag by the grip, by mouse, pen or finger: the row follows the pointer among the others, the order is kept on release.
        // Followed on the window: moving the row in the list releases any pointer capture (seen live: the drag stopped after one row).
        grip.addEventListener('pointerdown', event => {
          if (event.button !== 0) return;
          event.preventDefault(); const id = event.pointerId;
          row.classList.add('drag');
          const follow = e => {
            if (e.pointerId !== id) return;
            const box = list.getBoundingClientRect();
            if (e.clientY < box.top + 18) list.scrollTop -= 12; else if (e.clientY > box.bottom - 18) list.scrollTop += 12;
            const next = [...list.children].find(other => { if (other === row) return false; const r = other.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
            if (next) { if (row.nextElementSibling !== next) list.insertBefore(row, next); } else if (list.lastElementChild !== row) list.append(row);
          };
          const done = e => {
            if (e.pointerId !== id) return;
            removeEventListener('pointermove', follow, true); removeEventListener('pointerup', done, true); removeEventListener('pointercancel', done, true);
            row.classList.remove('drag');
            const to = [...list.children].indexOf(row);
            if (to !== index && to >= 0) { const [item] = items.splice(index, 1); items.splice(to, 0, item); keep(); }
            render();
          };
          addEventListener('pointermove', follow, true); addEventListener('pointerup', done, true); addEventListener('pointercancel', done, true);
        });
        return row;
      }));
      list.scrollTop = top;
    };
    const add = button('+ Group title', () => { items.unshift({ title: '' }); keep(); render(); list.firstElementChild?.querySelector('input[type=text]')?.focus(); list.scrollTop = 0; }, 'play');
    const reset = button('DuelingBook’s order', () => { M.reset(kind); items = M.defaults(kind); render(); }, 'play');
    reset.title = 'This list (Monster or Spell/Trap): no titles, every play shown, in DuelingBook’s own order';
    acts.append(add, reset);
    render();
    // inert: DuelingBook's menus are in use, so the order does nothing; an order the player made stays in view (M'boss, 2026-11-29).
    return { sync: inert => { const made = !!(M.read('monster') || M.read('spell')); note.hidden = !inert; inner.hidden = inert && !made; summary.lastChild.textContent = made ? 'your order' : 'DuelingBook’s order'; } };
  }
  // A preset file dropped on the duel view is tried; nothing else is touched, and no file opens over the duel.
  const filesOnView = event => on() && L.visible() && [...(event.dataTransfer?.types || [])].includes('Files') && L.host().contains(event.target);
  window.addEventListener('dragover', event => { if (filesOnView(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } });
  window.addEventListener('drop', event => {
    if (!filesOnView(event)) return;
    event.preventDefault();
    openFile(event.dataTransfer.files?.[0], message => { if (!panel) open(); const state = panel?.querySelector('.state'); if (state) state.textContent = message; });
  });
  window.addEventListener('message', event => {
    if (event.source === window && event.data?.type === 'DBLITE_CUSTOMIZE_OPEN') { if (!window.DBLiteScreens && !panel) open(); return; }
    if (event.source !== window || event.data?.type !== 'DBLITE_SETTINGS') return;
    config = { ...config, ...event.data.settings };
    if (!on()) { endTrial(); closePanel(); } else draw();
  });
  window.addEventListener('dblite-low-power', () => draw());
  // The view's button, always beside its Menu.
  function launcher() {
    const b = button('Customize', open); b.dataset.act = 'appearance'; b.title = 'Customize the duel screen, card effects, motion and sound';
    if (C()?.isNew()) { C().dress(); b.classList.add('od-custdot'); }
    return b;
  }
  function closeDuel() {
    if (L.standing()) return;
    if (panel) closePanel();
    endTrial();
  }
  window.DBLiteAppearance = { redraw: () => draw(), on, show: open, dismiss: closePanel, closeDuel, launcher, parse, toFile, attempt, endTrial, openFile, trying: () => !!trial };
})();
