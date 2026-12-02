// The player's own sounds in Spellspeed's duel view (loaded with looks.js, so with the option `looks`; nothing until a pack is
// chosen). Design: docs/spellspeed-themes.md. A file the player picks is decoded, mixed to mono, cut short, levelled and kept as
// plain samples in this browser; nothing is ever fetched from an address. A shared pack is a file of samples and levels, checked
// field by field; sounds.js plays it in place of the chosen pack's cue, with the same volume, mute and DBuddy rules.
(() => {
  'use strict';
  if (window.DBLiteMySounds || !window.DBLiteLooks) return;
  const L = window.DBLiteLooks, CUES = L.cues, NAMES = L.cueNames;
  const RATE = 32000, PEAK = 0.5, LOUD = 0.06, MAX_FILE = 5e6, MAX_PACK = 9e6, MAX_PACKS = 10, KEY = 'dblite-my-sounds';
  const longest = cue => (cue === 'win' || cue === 'lose' ? 4 : 2) * RATE;
  const label = v => typeof v === 'string' ? v.replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim().slice(0, 32) : '';
  const own = (o, k) => o && typeof o === 'object' && !Array.isArray(o) && Object.hasOwn(o, k) ? o[k] : undefined;
  const levelOf = v => typeof v === 'number' && Number.isFinite(v) ? Math.min(150, Math.max(0, Math.round(v))) : 100;

  // ---------- Samples: Float32 in memory, 16-bit in storage and files ----------
  // Quiet start and end cut, at most the cue's length, a short fade, and never louder than Spellspeed's own sounds.
  function tidy(samples, cue, fresh = true) {
    let from = 0, to = samples.length;
    // A pack's sounds were tidied when they were chosen: only checked again.
    if (fresh) while (from < to && Math.abs(samples[from]) < 0.003) from++;
    if (fresh) while (to > from && Math.abs(samples[to - 1]) < 0.001) to--;
    if (to - from < RATE * 0.01) throw Error('There is no sound in this file.');
    const cut = to - from > longest(cue), out = Float32Array.from(samples.subarray(from, Math.min(to, from + longest(cue)))), fade = fresh ? Math.min(out.length >> 1, RATE * 0.02) : 0;
    for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
    let peak = 0, sum = 0, loud = 0; const window60 = Math.round(RATE * 0.06);
    for (let i = 0; i < out.length; i++) {
      if (!Number.isFinite(out[i])) out[i] = 0;
      peak = Math.max(peak, Math.abs(out[i])); sum += out[i] * out[i];
      if (i >= window60) sum -= out[i - window60] * out[i - window60];
      loud = Math.max(loud, Math.sqrt(Math.max(0, sum) / Math.min(i + 1, window60)));
    }
    // A very short start would count as loud: the whole window is what is heard.
    if (out.length < window60) loud = Math.sqrt(Math.max(0, sum) / window60);
    const most = Math.min(PEAK / (peak || 1), LOUD * 1.2 / (loud || 1)), gain = fresh ? most : Math.min(1, most);
    if (!fresh && !peak) throw Error('A sound in this file is silent.');
    for (let i = 0; i < out.length; i++) out[i] *= gain;
    return { samples: out, cut };
  }
  const toInt = f => Int16Array.from(f, v => Math.round(Math.max(-1, Math.min(1, v)) * 32767));
  const toFloat = i => Float32Array.from(i, v => v / 32768);
  function toBase64(ints) { const bytes = new Uint8Array(ints.buffer, ints.byteOffset, ints.byteLength); let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); }
  function fromBase64(text, cue) {
    if (typeof text !== 'string' || text.length > Math.ceil(longest(cue) * 2 / 3) * 4 + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) throw Error('A sound in this file is damaged or too long.');
    const s = atob(text), ints = new Int16Array(s.length >> 1);
    for (let i = 0; i < ints.length; i++) { const v = s.charCodeAt(i * 2) | s.charCodeAt(i * 2 + 1) << 8; ints[i] = v > 32767 ? v - 65536 : v; }
    return ints;
  }
  async function decode(file, cue) {
    if (file.size > MAX_FILE) throw Error('This file is too large (5 MB at most).');
    const Offline = window.OfflineAudioContext;
    if (typeof Offline !== 'function') throw Error('This browser cannot read sound files here.');
    let heard;
    try { heard = await new Offline(1, 1, RATE).decodeAudioData(await file.arrayBuffer()); } catch { throw Error('This is not a sound file the browser can read.'); }
    const mono = new Float32Array(heard.length);
    for (let c = 0; c < heard.numberOfChannels; c++) { const d = heard.getChannelData(c); for (let i = 0; i < mono.length; i++) mono[i] += d[i] / heard.numberOfChannels; }
    return tidy(mono, cue);
  }
  // A pack from a file or from storage, built from known fields only.
  function clean(value) {
    if (own(value, 'spellspeedSounds') !== 1) throw Error('This is not a Spellspeed sound pack.');
    const name = label(own(value, 'name')), cues = own(value, 'cues'), pack = { name, cues: {} };
    if (!name) throw Error('This sound pack has no name.');
    for (const cue of CUES) {
      const c = own(cues, cue), data = own(c, 'data');
      if (data === undefined) continue;
      const ints = data instanceof Int16Array ? data : fromBase64(data, cue);
      pack.cues[cue] = { samples: tidy(toFloat(ints), cue, false).samples, level: levelOf(own(c, 'level')), from: label(own(c, 'from')) };
    }
    if (!Object.keys(pack.cues).length) throw Error('This sound pack is empty.');
    return pack;
  }
  const stored = pack => ({ spellspeedSounds: 1, name: pack.name, cues: Object.fromEntries(Object.entries(pack.cues).map(([cue, c]) => [cue, { data: toInt(c.samples), level: c.level, from: c.from }])) });
  const toFile = pack => { const s = stored(pack); for (const c of Object.values(s.cues)) c.data = toBase64(c.data); return JSON.stringify(s); };
  function parse(text) {
    if (typeof text !== 'string' || text.length > MAX_PACK) throw Error('This is too long to be a sound pack.');
    let value; try { value = JSON.parse(text); } catch { throw Error('This is not a Spellspeed sound pack.'); }
    return clean(value);
  }

  // ---------- Storage: one record per pack in IndexedDB, the chosen one's name in localStorage ----------
  let names = [], current = null, draft = null, trial = null, db = null;
  const request = r => new Promise((done, fail) => { r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
  async function store(mode) {
    if (!db) {
      const open = indexedDB.open('spellspeed-sounds', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('packs', { keyPath: 'name' });
      db = await request(open);
    }
    return db.transaction('packs', mode).objectStore('packs');
  }
  const remember = name => { try { if (name) localStorage.setItem(KEY, name); else localStorage.removeItem(KEY); } catch {} };
  async function refresh() { names = (await request((await store('readonly')).getAllKeys())).filter(n => typeof n === 'string').slice(0, MAX_PACKS); }
  async function read(name) { const value = await request((await store('readonly')).get(name)); return value ? clean(value) : null; }
  async function use(name) {
    let pack = null;
    if (name) try { pack = await read(name); } catch {}
    current = pack; remember(pack ? pack.name : '');
    return !name || !!pack;
  }
  async function save(pack, replace = false) {
    await refresh();
    if (names.includes(pack.name) && !replace) throw Object.assign(Error(`You already have a pack called "${pack.name}".`), { taken: true });
    if (!names.includes(pack.name) && names.length >= MAX_PACKS) throw Error(`You have ${MAX_PACKS} sound packs: remove one first.`);
    try { await request((await store('readwrite')).put(stored(pack))); } catch { throw Error('This browser did not keep the pack.'); }
    await refresh(); current = pack; remember(pack.name);
  }
  async function remove(name) { await request((await store('readwrite')).delete(name)); if (current?.name === name) await use(''); await refresh(); }
  const ready = (async () => { try { await refresh(); const name = localStorage.getItem(KEY); if (name) await use(name); } catch {} })();

  // What sounds.js asks: the player's sound for a cue, in this view only.
  const active = () => L.on() && L.visible() ? draft || trial || current : null;
  const get = cue => { const c = active()?.cues; return c && Object.hasOwn(c, cue) ? c[cue] : null; };

  // ---------- The editor: the same side panel as the look editor ----------
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  let node = null;
  function end() { node?.remove(); node = null; draft = null; }
  function editor(after) {
    if (!L.on() || node || trial || L.editing()) return false;
    const base = current, box = L.sidePanel('Sound editor'); if (!box) return false;
    node = box;
    draft = { name: base?.name || 'My sounds', cues: { ...(base?.cues || {}) } };
    let dirty = false, replace = '', playing = 0;
    const head = el('div', 'head'), name = el('input'), state = el('div', 'state', base ? '' : 'Choose a file for any sound. The others stay as they are.'), body = el('div', 'body'), foot = el('div', 'foot');
    name.value = draft.name; name.maxLength = 32; name.setAttribute('aria-label', 'Name of the sound pack'); state.setAttribute('role', 'status');
    const changed = text => { dirty = true; leaveButton.textContent = 'Close'; state.textContent = text || 'Not saved'; };
    const button = (text, run, cls = 'od-btn') => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', () => run(b)); return b; };
    for (const cue of CUES) {
      const row = el('div', 'row sound'), title = el('span', 'what', NAMES[cue]), from = el('i', 'from'), file = el('input'), level = el('input');
      file.type = 'file'; file.accept = 'audio/*'; file.hidden = true; level.type = 'range'; level.min = 0; level.max = 150; level.step = 10; level.setAttribute('aria-label', `${NAMES[cue]}, level`);
      const draw = () => { const c = draft.cues[cue]; from.textContent = c ? c.from || 'Own sound' : ''; from.hidden = level.hidden = clear.hidden = !c; choose.textContent = c ? 'Change' : 'Choose'; if (c) { level.value = c.level; level.title = `${c.level} %`; } };
      const play = button('Play', () => { if (!window.DBLiteCue?.(cue, true)) state.textContent = 'There is no such sound in the set you use.'; }, 'play');
      const choose = button('Choose', () => file.click(), 'play'), clear = button('Remove', () => { delete draft.cues[cue]; changed(); draw(); }, 'play');
      play.setAttribute('aria-label', `Play ${NAMES[cue]}`); choose.setAttribute('aria-label', `Choose a file for ${NAMES[cue]}`); clear.setAttribute('aria-label', `Remove your sound for ${NAMES[cue]}`);
      level.addEventListener('input', () => { if (draft.cues[cue]) { draft.cues[cue] = { ...draft.cues[cue], level: Number(level.value) }; level.title = `${level.value} %`; changed(); } });
      file.addEventListener('change', async () => {
        const chosen = file.files?.[0], mine = ++playing, forDraft = draft; file.value = '';
        if (!chosen) return;
        state.textContent = 'Reading the file…';
        try {
          const { samples, cut } = await decode(chosen, cue);
          if (draft !== forDraft) return;
          draft.cues[cue] = { samples, level: 100, from: label(chosen.name.replace(/\.[^.]+$/, '')) };
          changed(cut ? `Cut to ${longest(cue) / RATE} seconds. Not saved` : ''); draw();
          if (mine === playing) window.DBLiteCue?.(cue, true);
        } catch (error) { if (draft === forDraft) state.textContent = error.message; }
      });
      row.append(title, play, choose, from, level, clear, file); body.append(row); draw();
    }
    name.addEventListener('input', () => { replace = ''; saveButton.textContent = 'Save'; if (label(name.value)) { draft.name = label(name.value); changed(); } });
    const share = button('Share', () => {
      if (!Object.keys(draft.cues).length) { state.textContent = 'Choose a sound first.'; return; }
      const link = el('a'), address = URL.createObjectURL(new Blob([toFile(draft)], { type: 'application/json' }));
      link.href = address; link.download = `${draft.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'sounds'}.spellspeed-sounds.json`;
      document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(address), 4000);
      state.textContent = 'Saved as a file. Share only sounds you made or may share.';
    });
    const file = el('input'); file.type = 'file'; file.accept = '.json,application/json'; file.hidden = true;
    const open = button('Open', () => file.click()); open.title = 'Open a sound pack file';
    file.addEventListener('change', async () => {
      const chosen = file.files?.[0], forDraft = draft; file.value = '';
      if (!chosen) return;
      try {
        if (chosen.size > MAX_PACK) throw Error('This is too long to be a sound pack.');
        if (dirty && open.textContent !== 'Open anyway') { open.textContent = 'Open anyway'; state.textContent = 'Your changes are not saved.'; return; }
        const pack = parse(await chosen.text());
        if (draft !== forDraft) return;
        end(); draft = null; current = pack; editor(after); node.querySelector('[role=status]').textContent = 'Not saved'; node.dispatchEvent(new CustomEvent('opened', { detail: back }));
      } catch (error) { state.textContent = error.message; }
    });
    let back = base;
    node.addEventListener('opened', event => { dirty = true; back = event.detail; });
    const saveButton = button('Save', async b => {
      if (!label(name.value)) { state.textContent = 'Give the pack a name.'; return; }
      if (!Object.keys(draft.cues).length) { state.textContent = 'Choose a sound first.'; return; }
      const pack = { name: draft.name, cues: { ...draft.cues } };
      try { await save(pack, pack.name === back?.name || replace === pack.name); if (!node) return; back = pack; dirty = false; replace = ''; b.textContent = 'Save'; leaveButton.textContent = 'Close'; state.textContent = 'Saved'; }
      catch (error) { state.textContent = error.message; if (error.taken) { replace = pack.name; b.textContent = 'Replace it'; } }
    }, 'od-btn save');
    const leaveButton = button('Close', b => {
      if (dirty && b.textContent !== 'Discard') { b.textContent = 'Discard'; state.textContent = 'Not saved. Press Discard to leave without it.'; return; }
      current = back; end(); if (typeof after === 'function') setTimeout(after);
    });
    head.append(name, state); foot.append(share, open, leaveButton, saveButton, file); node.append(head, body, foot);
    return true;
  }
  // Entries of the view's menu, under Sounds.
  // (The Appearance panel has them in its Sounds part.)
  function menu() {
    if (window.DBLiteAppearance || !L.on() || node || L.editing()) return [];
    const items = names.length ? [['No own sounds', () => use(''), !current]] : [];
    for (const n of names) items.push([n, () => use(n), current?.name === n]);
    items.push([current ? 'Edit my sounds' : 'Make my sounds', () => { if (current) editor(); else ready.then(editor); }]);
    if (current) { const n = current.name; items.push(['Remove this pack', () => { remove(n).catch(() => {}); }]); }
    return items;
  }
  window.addEventListener('message', event => { if (event.source === window && event.data?.type === 'DBLITE_SETTINGS' && !L.on()) end(); });
  window.DBLiteMySounds = { tryPack: pack => { trial = pack; }, current: () => active(), get, menu, editor, use, save, remove, clean, parse, toFile, tidy, ready, names: () => [...names], name: () => current?.name || '', editing: () => !!node };
})();
