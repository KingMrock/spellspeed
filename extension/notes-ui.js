/* Spellspeed, GPL-3.0-only. Replay notes stay above the timeline, outside native controls. */
(() => {
  'use strict';
  if (!/^\/replay(?:\.php)?\/?$/.test(location.pathname) || window.DBETTERNotesUI) return;
  const N = window.DBETTERNotes, native = window.DBETTERRewind, rules = window.DBLiteRules;
  // Spellspeed's own replay view has a bar of its own with the same API; notes follow the one in use.
  const inOwn = () => !!window.DBLiteOwnReplay?.active, tl = () => inOwn() ? window.DBLiteOwnReplay.timeline : native;
  const rewind = native && { subscribe: fn => { native.subscribe(state => { if (!inOwn()) fn(state); }); window.DBLiteOwnReplay?.timeline.subscribe(state => { if (inOwn()) fn(state); }); },
    playbackStops: fn => { native.playbackStops(fn); window.DBLiteOwnReplay?.timeline.playbackStops(fn); } };
  if (rewind) for (const name of ['analyse', 'label', 'position', 'request', 'pause', 'play', 'root', 'track']) rewind[name] = (...args) => tl()[name](...args);
  const replay = new URLSearchParams(location.search).get('id');
  if (!N || !rewind || !rules || !N.replayId(replay)) return;
  let config = rules.settings(JSON.parse(document.currentScript?.dataset.settings || '{}'));
  // Written notes only for now (user, 2026-11-16): recording stays built but off; voice in a notes file still plays.
  const VOICE = false;
  // No author shown or asked (user, 2026-11-16: who wrote a note isn't useful); notes keep an empty author field.
  let own = [], shared = [], author = '', stopAt = true, ready = false;
  let deferred = null, controls, pins, minis, floating, panel, card, editor, draft, voiceDraft, voiceReady = false, viewKey = '', loaded = false, cardGeneration = 0, jumpPosition = null;
  const pending = new Map(), audio = new Set(), blobURLs = new Set();
  const recording = () => document.documentElement.classList.contains('dblite-recording') || !!window.DBETTERRecorder?.recording();
  const enabled = () => config.replay && config.replayRewind && config.replayNotes && !!rewind.root() && !rewind.root().hidden && !recording();
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = 'dblite-notes-' + cls; if (text !== undefined) n.textContent = text; return n; };
  const button = (text, action, parent) => { const n = el('button', '', text); n.type = 'button'; n.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); Promise.resolve().then(action).catch(error => status(error.message)); }); parent?.append(n); return n; };
  const request = (action, fields = {}) => new Promise((resolve, reject) => {
    const id = crypto.randomUUID(), timer = setTimeout(() => { pending.delete(id); reject(Error('Replay notes need the Spellspeed extension storage bridge.')); }, 15000);
    pending.set(id, result => { clearTimeout(timer); result?.ok ? resolve(result) : reject(Error(result?.error || 'Could not load replay notes.')); });
    window.postMessage({ type: 'DBLITE_NOTES_REQUEST', id, action, replay, ...fields }, location.origin);
  });
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin) return;
    const d = event.data;
    if (d?.type === 'DBLITE_NOTES_RESULT' && typeof d.id === 'string') { const fn = pending.get(d.id); pending.delete(d.id); fn?.(d.result); }
    if (d?.type === 'DBLITE_NOTES_VOICE' && d.replay === replay && N.noteId(d.note)) {
      let clip; try { clip = N.clip(d.clip, true); } catch { return; }
      if (draft && d.note === voiceDraft) { voiceReady = true; draft.clip = clip; editor?.querySelector('.dblite-notes-voice-status')?.replaceChildren(document.createTextNode('♪ Voice ready')); }
      else request('delete', { note: d.note }).catch(() => {}); // Editor cancelled while the voice window was open.
    }
    if (d?.type === 'DBLITE_SETTINGS') { config = rules.settings(d.settings || {}); refresh(); }
  });
  function body(notes = own) {
    const m = rewind.analyse();
    return { v: 1, kind: 'spellspeed-replay-notes', replay: { id: replay, entries: Math.max(m.total, ...notes.map(n => n.pos)), players: inOwn() ? window.DBLiteOwnReplay.timeline.players().map(n => n || '') : [window.player1?.username || '', window.player2?.username || ''] }, notes };
  }
  // Sends only the notes that changed; storage adds or replaces them by id and answers with the replay's whole list.
  const save = async (changed = []) => { const result = await request('save', { set: { ...body(changed), preferences: { author, stopAt } } }); return result.set ? N.check(result.set, { metadata: true }).notes : null; };
  function stopAudio() { cardGeneration++; for (const a of audio) { a.pause(); a.removeAttribute('src'); } audio.clear(); for (const url of blobURLs) URL.revokeObjectURL(url); blobURLs.clear(); }
  function clearViews() { stopAudio(); panel?.remove(); card?.remove(); editor?.remove(); panel = card = editor = null; }
  function status(text, otherReplay) {
    // Before the timeline shows (a link opened in a fresh tab), the message waits for it (review, 2026-11-16).
    if (!floating || !enabled()) { deferred = { ...deferred, text, otherReplay }; return; }
    let box = floating.querySelector('.dblite-notes-status');
    if (!box) { box = el('p', 'status'); box.setAttribute('role', 'status'); (editor || panel || floating).append(box); }
    box.textContent = String(text).replace(/[\r\n]+/g, ' ');
    if (N.replayId(otherReplay)) { const link = el('a', '', 'Open replay ' + otherReplay); link.href = 'https://www.duelingbook.com/replay?id=' + otherReplay; box.append(' ', link); }
  }
  const items = () => {
    const positions = N.anchors(rewind.analyse().all);
    return [...own.map(note => ({ note, own: true })), ...shared.map(note => ({ note, own: false }))].map(item => ({ ...item, ...N.match(item.note, positions) })).sort((a, b) => a.pos - b.pos || a.note.created - b.note.created);
  };
  function mount() {
    const root = rewind.root(), track = rewind.track(); if (!root || !track) return;
    if (controls) {
      if (controls.parentNode !== root) { clearViews(); track.append(pins); root.querySelector('.dblite-tl-mini')?.append(minis); root.append(controls, floating); viewKey = ''; }
      return;
    }
    controls = el('div', 'controls'); button('✎ Note', () => openEditor(), controls).title = 'Write a replay note (N)';
    button('Notes (0)', () => panel ? clearViews() : openPanel(), controls);
    pins = el('div', 'pins'); track.append(pins);
    // The resting bar keeps only its thin progress line: small marks there show where notes are (user, 2026-11-16).
    minis = el('div', 'minis'); root.querySelector('.dblite-tl-mini')?.append(minis);
    floating = el('div', 'floating'); root.append(controls, floating);
    for (const type of ['pointerdown', 'pointermove', 'click', 'dblclick', 'keydown']) pins.addEventListener(type, e => e.stopPropagation());
    for (const type of ['pointerdown', 'pointermove', 'mousedown', 'click', 'dblclick', 'contextmenu']) floating.addEventListener(type, e => e.stopPropagation());
  }
  function refresh() {
    mount(); if (!controls) return;
    const hidden = !enabled(); rewind.root().classList.toggle('dblite-notes-on', !hidden); controls.hidden = pins.hidden = minis.hidden = floating.hidden = hidden;
    if (hidden) { if (card) { card.remove(); card = null; } stopAudio(); return; }
    if (deferred && ready) { const d = deferred; deferred = null; if (d.panel) openPanel(); if (d.text) status(d.text, d.otherReplay); }
    // What the pins show, without voice data (a notes file carries it as base64).
    const all = items(), key = JSON.stringify([rewind.analyse().total, all.map(i => [i.note.id, i.note.edited ?? 0, i.note.author, i.note.text, !!i.note.clip, i.pos, i.unsure, i.own])]);
    controls.lastChild.textContent = 'Notes (' + all.length + ')';
    if (key !== viewKey) {
      viewKey = key; pins.replaceChildren(); minis.replaceChildren(); const total = rewind.analyse().total;
      for (const item of all) {
        const mark = el('i', 'mini' + (item.own ? '' : ' dblite-notes-shared')); mark.style.left = (total ? Math.min(total, item.pos) / total * 100 : 0) + '%'; minis.append(mark);
        const pin = button(item.note.clip ? '◆♪' : '◆', () => jump(item), pins); pin.className = 'dblite-notes-pin' + (item.own ? '' : ' dblite-notes-shared');
        pin.style.left = (total ? Math.min(total, item.pos) / total * 100 : 0) + '%'; pin.title = item.note.text.slice(0, 60) || '♪';
        pin.setAttribute('aria-label', pin.title + ' · ' + rewind.label(item.pos));
      }
    }
    if (card) placeCard(Number(card.dataset.pos));
  }
  function placeCard(pos) {
    if (!card) return;
    const root = rewind.root().getBoundingClientRect(), track = rewind.track().getBoundingClientRect(), total = rewind.analyse().total;
    const x = track.left - root.left + (total ? pos / total * track.width : 0);
    card.style.left = Math.max(0, Math.min(Math.max(0, root.width - 300), x - 150)) + 'px';
  }
  async function playClip(item, player, generation) {
    if (recording() || !enabled()) return false;
    try {
      const clip = item.note.clip.data ? item.note.clip : (await request('clips', { ids: [item.note.id] })).clips[item.note.id];
      const valid = N.clip(clip);
      if (generation !== cardGeneration || recording() || !enabled()) return false;
      const url = URL.createObjectURL(new Blob([N.unbase64(valid.data)], { type: valid.type })); blobURLs.add(url); player.src = url;
      audio.add(player); await player.play(); return true;
    } catch { if (generation === cardGeneration) status('Could not play this voice note. Press ▶ to try again.'); return false; }
  }
  function showCard(pos, auto = true) {
    if (!enabled() || editor) return;
    const at = items().filter(i => i.pos === pos); if (!at.length) { if (card) clearViews(); return; }
    clearViews(); floating.querySelector('.dblite-notes-status')?.remove();
    card = el('section', 'card'); card.dataset.pos = pos; floating.append(card);
    const generation = cardGeneration, automatic = []; let queueStopped = false;
    function playNext() {
      if (queueStopped || generation !== cardGeneration) return;
      const next = automatic.shift(); if (next) playClip(next.item, next.player, generation).then(ok => { if (!ok) playNext(); });
    }
    for (const item of at) {
      const n = item.note, entry = el('div', 'entry'); card.append(entry);
      entry.append(el('div', 'where', rewind.label(pos)), el('p', 'text', n.text));
      if (n.clip) {
        const player = el('audio'); player.onended = () => { audio.delete(player); playNext(); }; entry.append(player);
        button('▶', () => {
          queueStopped = true; for (const active of audio) active.pause(); audio.clear(); return playClip(item, player, generation);
        }, entry).setAttribute('aria-label', 'Listen to voice note');
        if (auto && item.own) automatic.push({ item, player });
      }
      if (item.own) { button('Edit', () => openEditor(n), entry); button('Delete', () => remove(n), entry); }
    }
    button('Continue ▶', () => { clearViews(); rewind.play(); }, card); placeCard(pos); playNext();
  }
  function jump(item) {
    if (draft) { status('Save or cancel the current note first.'); return; }
    clearViews(); rewind.pause(); const pos = Math.min(rewind.analyse().total, item.pos);
    jumpPosition = pos === rewind.position() ? null : item.pos;
    rewind.request(pos, 340); if (pos === rewind.position()) showCard(item.pos);
  }
  async function remove(note) {
    await request('delete', { note: note.id }); own = own.filter(n => n.id !== note.id); clearViews(); viewKey = ''; refresh(); openPanel();
  }
  async function cancelDraft() {
    const temp = voiceDraft; voiceDraft = null; voiceReady = false; draft = null; clearViews();
    if (temp) await request('delete', { note: temp });
  }
  function openEditor(note) {
    if (!enabled()) return;
    if (!ready) { status('Replay notes are still loading.'); return; }
    if (draft) { status('Save or cancel the current note first.'); return; }
    clearViews(); floating.querySelector('.dblite-notes-status')?.remove(); rewind.pause();
    const pos = rewind.position(), anchor = N.anchors(rewind.analyse().all)[pos];
    draft = note ? { ...note } : { id: crypto.randomUUID(), pos, anchor, author, text: '', created: Date.now() };
    voiceDraft = null; voiceReady = false; editor = el('section', 'editor'); floating.append(editor);
    editor.append(el('strong', '', rewind.label(note ? N.match(note, N.anchors(rewind.analyse().all)).pos : pos)));
    const text = el('textarea', 'input'); text.maxLength = 500; text.value = draft.text; text.setAttribute('aria-label', 'Note (500 characters)'); editor.append(text);
    const voiceStatus = el('span', 'voice-status', draft.clip ? '♪ Voice ready' : '');
    const record = button('🎙 Record voice', async () => {
      voiceDraft ||= crypto.randomUUID(); await request('voice', { note: voiceDraft });
    }, editor); record.disabled = !!window.DBETTERApp; record.hidden = !VOICE;
    if (VOICE) editor.append(voiceStatus);
    button('Save', async () => {
      if (!draft) return;
      if (!text.value.trim() && !draft.clip && !(voiceDraft && voiceReady)) { status('Write a note or record your voice first.'); return; }
      const next = { ...draft, text: text.value, ...(note ? { edited: Date.now() } : {}) };
      if (voiceDraft && voiceReady) next.clip = (await request('clips', { ids: [voiceDraft] })).clips[voiceDraft];
      const notes = note ? own.map(n => n.id === next.id ? next : n) : N.merge(own, [next]);
      N.check(body([...notes, ...shared.filter(s => !notes.some(n => n.id === s.id))]), { metadata: true }); // Shared notes count toward the 200.
      own = await save([next]) || notes; await cancelDraft(); viewKey = ''; refresh(); showCard(N.match(next, N.anchors(rewind.analyse().all)).pos, false);
    }, editor);
    button('Cancel', cancelDraft, editor); text.focus();
  }
  async function importSet(value) {
    if (!ready) throw Error('Replay notes are still loading.');
    if (draft) throw Error('Save or cancel the current note first.');
    const valid = N.check(value); // Complete validation precedes any state mutation.
    if (valid.replay.id !== replay) { openPanel(); status('These notes are for replay ' + valid.replay.id, valid.replay.id); return false; }
    const next = N.merge(shared, valid.notes.filter(n => !own.some(o => o.id === n.id)), true);
    N.merge(own, next); shared = next; viewKey = ''; refresh(); openPanel(); return true;
  }
  async function fullSet() {
    const all = [...own, ...shared], need = all.filter(n => n.clip && !n.clip.data).map(n => n.id);
    const clips = {};
    // Small batches stay below browser runtime-message sizes even for a large local collection.
    for (let i = 0; i < need.length; i += 8) Object.assign(clips, (await request('clips', { ids: need.slice(i, i + 8) })).clips);
    return N.check(body(all.map(n => n.clip ? { ...n, clip: n.clip.data ? n.clip : clips[n.id] || n.clip } : n)));
  }
  async function copyLink() {
    const code = await N.encode(body([...own, ...shared]));
    const link = 'https://www.duelingbook.com/replay?id=' + replay + '#n=' + code;
    status(link.length + ' characters' + (link.length > 2000 ? ' — above 2,000 characters (Discord’s message limit).' : '.'));
    try { await navigator.clipboard.writeText(link); } catch { status('Could not copy the notes link. Allow clipboard access and try again. ' + link.length + ' characters' + (link.length > 2000 ? ' — above 2,000 characters.' : '.')); }
    return link;
  }
  // A short link holds plays and texts; ids come from them, so the same link never adds the same note twice.
  async function importLink(code) {
    const link = await N.decode(code);
    const notes = await Promise.all(link.notes.map(async n => ({ id: await N.linkId(n.pos, n.text), pos: n.pos, author: '', text: n.text, created: 0 })));
    return importSet({ ...body(notes), replay: { ...body(notes).replay, entries: Math.max(link.entries, body(notes).replay.entries) } });
  }
  async function openFile(file) {
    if (!file) return;
    if (file.size > N.LIMITS.file) throw Error('Notes files can be at most 8 MB.');
    return importSet(N.decodeFile(await file.text()));
  }
  function openPanel() {
    if (!enabled()) { deferred = { ...deferred, panel: true }; return; }
    if (draft) return;
    if (!ready) { status('Replay notes are still loading.'); return; }
    clearViews(); floating.querySelector('.dblite-notes-status')?.remove(); panel = el('section', 'panel'); floating.append(panel);
    if (shared.length) {
      const strip = el('div', 'strip', 'Shared with you: ' + shared.length + (shared.length === 1 ? ' note — ' : ' notes — ')); panel.append(strip);
      button('Keep', async () => {
        const notes = N.merge(own, shared); own = await save(shared) || notes; shared = []; viewKey = ''; refresh(); openPanel();
      }, strip);
      button('Dismiss', () => { shared = []; viewKey = ''; refresh(); openPanel(); }, strip);
    }
    const list = el('div', 'list'); panel.append(list);
    for (const item of items()) {
      const row = el('div', 'row'); list.append(row);
      button(rewind.label(item.pos) + ' · ' + item.note.text.slice(0, 60) + (item.note.clip ? ' ♪' : '') + (item.unsure ? ' · position unsure' : ''), () => jump(item), row);
      if (item.own) { button('Edit', () => openEditor(item.note), row); button('Delete', () => remove(item.note), row); }
    }
    const share = el('div', 'share'); panel.append(share);
    button('Copy link', copyLink, share);
    button('Save file', async () => {
      const blob = new Blob([N.encodeFile(await fullSet())], { type: 'application/json' }), url = URL.createObjectURL(blob);
      const link = el('a'); link.href = url; link.download = replay + ' notes.spellspeed-notes'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, share);
    const input = el('input'); input.type = 'file'; input.accept = '.spellspeed-notes'; input.hidden = true; share.append(input);
    input.addEventListener('change', () => { openFile(input.files[0]).catch(error => status(error.message)); input.value = ''; });
    button('Open file…', () => input.click(), share);
    const stopLabel = el('label'), stop = el('input'); stop.type = 'checkbox'; stop.checked = stopAt;
    stopLabel.append(stop, ' Stop at notes'); panel.append(stopLabel);
    stop.onchange = async () => { stopAt = stop.checked; try { own = await save() || own; } catch (error) { status(error.message); } };
  }
  rewind.playbackStops((from, to) => enabled() && ready && stopAt ? items().find(i => i.pos > from && i.pos <= to)?.pos : null);
  rewind.subscribe(state => {
    refresh();
    if (card && state.playing && !state.changed) clearViews();
    if (!enabled() || !ready || !state.changed) return;
    if (state.mode === 'play' && state.playing && !state.scanning && stopAt && items().some(i => i.pos === state.pos)) rewind.pause();
    const pos = jumpPosition ?? state.pos; jumpPosition = null; showCard(pos);
  });
  document.addEventListener('keydown', event => {
    if (event.key.toLowerCase() !== 'n' || !enabled() || event.defaultPrevented || event.repeat || event.ctrlKey || event.altKey || event.metaKey || rules.skipInput(event) ||
      event.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],.chat,#chats,#watch_chat') ||
      Object.values(config.keys || {}).includes('n')) return;
    event.preventDefault(); event.stopImmediatePropagation(); openEditor();
  }, true);
  const isNotesFile = event => [...(event.dataTransfer?.files || [])].some(file => file.name.endsWith('.spellspeed-notes'));
  document.addEventListener('dragover', event => { if (enabled() && [...(event.dataTransfer?.items || [])].some(i => i.kind === 'file')) event.preventDefault(); });
  document.addEventListener('drop', event => {
    if (!enabled() || !isNotesFile(event)) return; event.preventDefault(); event.stopImmediatePropagation();
    const files = [...event.dataTransfer.files].filter(f => f.name.endsWith('.spellspeed-notes'));
    // Each file validates atomically; process in order so newer shared edits win.
    (async () => { for (const file of files) await openFile(file); })().catch(error => status(error.message));
  }, true);
  new MutationObserver(refresh).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  const style = el('style'); style.id = 'dblite-notes-style'; style.textContent = `
    #dblite-timeline.dblite-notes-on .dblite-tl-track{min-width:80px}
    .dblite-notes-controls{position:relative;display:flex;gap:4px;flex:none}
    .dblite-notes-controls button,.dblite-notes-floating button{border:1px solid var(--ssp-line,#3a4548);border-radius:7px;background:var(--ssp-panel-2,#2b3234);color:var(--ssp-text,#e6eeea);font:12px/1.3 system-ui;cursor:pointer;padding:5px 7px}
    .dblite-notes-controls button:hover,.dblite-notes-floating button:hover{border-color:var(--ssp-accent,#3c9bb5)}
    .dblite-notes-floating div,.dblite-notes-floating p,.dblite-notes-floating label{position:static}
    .dblite-notes-pins{position:absolute;inset:0;pointer-events:none}
    .dblite-notes-minis{position:absolute;inset:0;pointer-events:none}
    .dblite-notes-mini{position:absolute;bottom:0;width:7px;height:7px;transform:translateX(-50%) rotate(45deg);transform-origin:center;margin-bottom:-1.5px;background:var(--ssp-accent,#3c9bb5);box-shadow:0 0 0 1.5px #000a}
    .dblite-notes-mini.dblite-notes-shared{background:var(--ssp-you,#c8424a)}
    .dblite-notes-pin{position:absolute;top:-12px;transform:translateX(-50%);border:0;padding:0;background:transparent;color:var(--ssp-accent,#3c9bb5);font:14px/1 system-ui;pointer-events:auto;cursor:pointer}
    .dblite-notes-pin.dblite-notes-shared{color:var(--ssp-you,#c8424a)}
    #dblite-timeline.dblite-tl-idle>.dblite-notes-floating{opacity:1;visibility:visible}
    .dblite-notes-floating{position:absolute;left:0;right:0;bottom:calc(100% + 16px);pointer-events:none}
    .dblite-notes-card,.dblite-notes-panel,.dblite-notes-editor,.dblite-notes-floating>.dblite-notes-status{position:absolute;bottom:0;box-sizing:border-box;width:300px;max-width:100%;max-height:min(55vh,440px);overflow:auto;pointer-events:auto;padding:12px;border:1px solid var(--ssp-line,#3a4548);border-radius:10px;background:var(--ssp-panel,#242c2e);color:var(--ssp-text,#e6eeea);box-shadow:0 10px 28px #0007;font:12px/1.4 system-ui;user-select:text}
    .dblite-notes-panel{right:0;width:360px}.dblite-notes-editor{right:0}
    .dblite-notes-entry+.dblite-notes-entry,.dblite-notes-share,.dblite-notes-strip{border-top:1px solid var(--ssp-line,#3a4548);padding-top:8px;margin-top:8px}
    .dblite-notes-text{white-space:pre-wrap;overflow-wrap:anywhere}.dblite-notes-where{color:var(--ssp-muted,#a3b2b8)}
    .dblite-notes-floating button{margin:3px}.dblite-notes-row{margin-bottom:5px}.dblite-notes-row>button:first-child{display:block;width:100%;text-align:left;overflow-wrap:anywhere}
    .dblite-notes-floating label{display:block;margin-top:8px}.dblite-notes-floating input[type=text],.dblite-notes-input{box-sizing:border-box;background:var(--ssp-panel-2,#2b3234);color:var(--ssp-text,#e6eeea);border:1px solid var(--ssp-line,#3a4548);border-radius:5px;padding:6px;font:inherit}
    .dblite-notes-input{display:block;width:100%;min-height:90px;resize:vertical;margin:8px 0}.dblite-notes-status{overflow-wrap:anywhere;margin:8px 0 0}.dblite-notes-status a{color:var(--ssp-accent,#3c9bb5)}
    .dblite-notes-controls[hidden],.dblite-notes-pins[hidden],.dblite-notes-minis[hidden],html.dblite-recording .dblite-notes-minis,.dblite-notes-floating[hidden],html.dblite-recording .dblite-notes-controls,html.dblite-recording .dblite-notes-pins,html.dblite-recording .dblite-notes-floating{display:none!important}
  `; (document.head || document.documentElement).append(style);
  refresh();
  // Start after the timeline exists; the capture may arrive after this script.
  async function load() {
    if (loaded) return; loaded = true;
    try {
      const result = await request('get');
      if (result.set) { const valid = N.check(result.set, { metadata: true }); if (valid.replay.id !== replay) throw Error('Wrong replay in extension storage.'); own = valid.notes; }
      // Your name and Stop at notes hold for every replay; older saves kept them per replay.
      const prefs = result.preferences || result.set?.preferences;
      if (prefs) stopAt = prefs.stopAt !== false;
      ready = true; refresh();
      const hash = window.__spellspeedNotesHash; if (hash) { try { await importLink(hash); } catch (error) { openPanel(); status(error.message); } }
    } catch (error) { status(error.message); }
  }
  // A notes link opened on a replay page that is already open changes only the hash: no reload, so read it here.
  addEventListener('hashchange', () => {
    if (!ready || !location.hash.startsWith('#n=')) return;
    importLink(location.hash.slice(3)).catch(error => { openPanel(); status(error.message); });
  });
  window.DBETTERNotesUI = Object.freeze({ importSet, importLink, openFile, copyLink, refresh, ready: load() });
})();
