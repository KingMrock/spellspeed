/* DBETTER, GPL-3.0-only. */
(() => {
  'use strict';
  // Replay notes are an add-on: if notes.js cannot load, the rest of the background still runs.
  if (typeof importScripts === 'function') try { importScripts('notes.js'); } catch (error) { console.warn('Spellspeed notes:', error); }
  if (typeof importScripts === 'function' && !globalThis.DBLiteRules) try { importScripts('rules.js'); } catch (error) { console.warn('Spellspeed rules:', error); }
  const api = globalThis.browser || chrome;
  const N = globalThis.DBETTERNotes;
  let notesDB;
  function database() {
    return notesDB ||= new Promise((resolve, reject) => {
      const request = indexedDB.open('spellspeed-notes', 1);
      request.onupgradeneeded = () => { for (const name of ['notes', 'clips']) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name); };
      request.onsuccess = () => { const db = request.result; db.onversionchange = () => { db.close(); notesDB = null; }; resolve(db); };
      request.onerror = () => { notesDB = null; reject(request.error); };
    });
  }
  async function stored(store, key) {
    const db = await database(); return new Promise((resolve, reject) => {
      const request = db.transaction(store).objectStore(store).get(key); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
  }
  // Clips are keyed by replay and note, so a note id from another replay's file can never reach this replay's audio.
  const clipKey = (replay, id) => replay + ':' + id;
  // Notes are added or replaced one by one inside one transaction, never the whole list at once: two tabs on the same
  // replay each keep their own new notes (review, 2026-11-16). Only `remove` takes a note out, with its clip.
  async function writeNotes(replay, body, remove) {
    const incoming = body ? N.check(body, { metadata: true }) : null, db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['notes', 'clips'], 'readwrite'), notesStore = tx.objectStore('notes'), clips = tx.objectStore('clips');
      let result;
      const read = notesStore.get(replay);
      read.onsuccess = () => {
        try {
          const old = read.result, byId = new Map((old?.notes || []).map(n => [n.id, n]));
          for (const n of incoming?.notes || []) {
            let note = n;
            if (n.clip) { const { data, ...meta } = n.clip; if (data) clips.put(n.clip, clipKey(replay, n.id)); note = { ...n, clip: meta }; }
            byId.set(n.id, note);
          }
          if (remove) { byId.delete(remove); clips.delete(clipKey(replay, remove)); }
          // Your name and Stop at notes are kept once for all replays, under a key no replay id can take.
          if (body?.preferences) notesStore.put({ author: typeof body.preferences.author === 'string' ? body.preferences.author.slice(0, 40) : '', stopAt: body.preferences.stopAt !== false }, 'preferences');
          const replayInfo = incoming?.replay || old?.replay || { id: replay, entries: Math.max(0, ...[...byId.values()].map(n => n.pos)), players: ['', ''] };
          const next = N.check({ v: 1, kind: 'spellspeed-replay-notes', replay: { ...replayInfo, entries: Math.max(replayInfo.entries, ...[...byId.values()].map(n => n.pos)) }, notes: [...byId.values()] }, { metadata: true });
          result = next;
          notesStore.put(result, replay);
        } catch (error) { tx.abort(); reject(error); }
      };
      tx.oncomplete = () => resolve({ ok: true, set: result }); tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }
  const voiceRequests = () => api.storage.session || api.storage.local;
  async function notesMessage(data, sender, voice) {
    if (voice) {
      if (!['voiceSaved', 'voiceDiscard'].includes(data.action) || !N.noteId(data.token)) throw Error('Invalid voice request.');
      const key = 'notesVoice:' + data.token, pending = (await voiceRequests().get(key))[key];
      if (!pending || new URL(sender.url).searchParams.get('token') !== data.token) throw Error('Voice window expired.');
      if (data.action === 'voiceDiscard') { await voiceRequests().remove(key); return { ok: true }; }
      const clip = N.clip(await stored('clips', clipKey(pending.replay, pending.note)));
      const result = await message(pending.tab, { type: 'DBETTER_NOTES_VOICE', replay: pending.replay, note: pending.note, clip: { type: clip.type, ms: clip.ms } });
      if (!result?.received) throw Error('The replay tab is not available.');
      await voiceRequests().remove(key);
      return { ok: true };
    }
    // A replay tab reaches only the notes of the replay it shows (review, 2026-11-16).
    if (!N.replayId(data.replay) || new URL(sender.url).searchParams.get('id') !== data.replay) throw Error('Invalid replay id.');
    if (data.action === 'get') return { ok: true, set: await stored('notes', data.replay) || null, preferences: await stored('notes', 'preferences') || null };
    if (data.action === 'save') {
      if (data.set?.replay?.id !== data.replay || new TextEncoder().encode(JSON.stringify(data.set)).length > N.LIMITS.file) throw Error('Invalid notes file.');
      return writeNotes(data.replay, data.set);
    }
    if (data.action === 'delete') {
      // Also a cancelled voice draft, whose clip has no saved note.
      if (!N.noteId(data.note)) throw Error('Invalid note id.');
      return writeNotes(data.replay, null, data.note);
    }
    if (data.action === 'clips') {
      if (!Array.isArray(data.ids) || data.ids.length > 200 || !data.ids.every(N.noteId)) throw Error('Invalid clip ids.');
      const clips = {}; for (const id of data.ids) { const value = await stored('clips', clipKey(data.replay, id)); if (value) clips[id] = N.clip(value); }
      return { ok: true, clips };
    }
    if (data.action === 'voice') return { ok: false, error: 'Voice recording is disabled.' };
    throw Error('Invalid notes request.');
  }
  const validUser = name => typeof name === 'string' && name.trim() && name.length <= 120 && !/[\x00-\x1f]/.test(name);
  const isDB = url => { try { const u = new URL(url); return u.protocol === 'https:' && ['duelingbook.com', 'www.duelingbook.com'].includes(u.hostname); } catch { return false; } };
  async function message(tab, data) { let timer; try { return await Promise.race([api.tabs.sendMessage(tab, data, { frameId: 0 }), new Promise(resolve => { timer = setTimeout(() => resolve(null), 1800); })]); } finally { clearTimeout(timer); } }
  async function route(username, source) {
    // Querying IDs and messaging our own content scripts needs no tabs or host permission.
    const tabs = (await api.tabs.query({})).filter(t => t.id !== source && !t.discarded);
    const ready = await Promise.all(tabs.map(async tab => {
      try { return (await message(tab.id, { type: 'DBETTER_PROFILE_PROBE' }))?.ready ? tab : null; }
      catch { return null; }
    }));
    for (const tab of ready.filter(Boolean).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))) {
      try {
        const result = await message(tab.id, { type: 'DBETTER_PROFILE_OPEN', username, expires: Date.now() + 1400 });
        if (!result?.opened) continue;
        try { await api.tabs.update(tab.id, { active: true }); if (Number.isInteger(tab.windowId)) await api.windows.update(tab.windowId, { focused: true }); } catch { /* Profile opened even if tab focus was denied. */ }
        return { opened: true };
      } catch { /* A tab may close or start a duel between the probe and click. */ }
    }
    return { opened: false, error: 'Open a signed-in DuelingBook tab with Spellspeed enabled first. It must be outside a duel you are playing and have no unsaved edits.' };
  }
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== 'DBETTER_PROFILE_REQUEST' || sender.id !== api.runtime.id || sender.frameId !== 0 || !isDB(sender.url) || !validUser(message.username)) return;
    route(message.username, sender.tab?.id).then(respond, () => respond({ opened: false, error: 'Could not open the player profile. Reload your DuelingBook tabs and try again.' }));
    return true;
  });
  async function openGuide(data) {
    const command = { tour: data.tour === true };
    if (['search', 'describe', 'recent', 'links', 'access', 'starters', 'ideas', 'lab', 'labMain', 'odds', 'lines', 'siding', 'history', 'chat'].includes(data.item)) command.item = data.item;
    const tabs = (await api.tabs.query({})).filter(tab => !tab.discarded);
    const ready = await Promise.all(tabs.map(async tab => {
      try { return (await message(tab.id, { type: 'DBETTER_GUIDE_PROBE' }))?.ready ? tab : null; } catch { return null; }
    }));
    for (const tab of ready.filter(Boolean).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))) {
      try {
        if (!(await message(tab.id, { type: 'DBETTER_GUIDE_SHOW', ...command }))?.opened) continue;
        try { await api.tabs.update(tab.id, { active: true }); if (Number.isInteger(tab.windowId)) await api.windows.update(tab.windowId, { focused: true }); } catch { /* The guide is open even if focus failed. */ }
        return { opened: true };
      } catch { /* A tab can close after the probe. */ }
    }
    await api.storage.local.set({ guideRequest: { ...command, at: Date.now() } });
    await api.tabs.create({ url: 'https://www.duelingbook.com/' }); return { opened: true };
  }
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== 'DBETTER_GUIDE_OPEN' || sender.id !== api.runtime.id || isDB(sender.url) || isDB(sender.tab?.url)) return;
    openGuide(message).then(respond, () => respond({ opened: false })); return true;
  });
  // Customize (toolbar menu, settings page): the most recent DuelingBook tab that can show it, or a new one.
  async function openCustomize() {
    const tabs = (await api.tabs.query({})).filter(tab => !tab.discarded);
    const answers = await Promise.all(tabs.map(async tab => { try { return await message(tab.id, { type: 'DBETTER_CUSTOMIZE_PROBE' }); } catch { return null; } })), ready = tabs.map((tab, i) => answers[i]?.ready === true ? tab : null);
    for (const tab of ready.filter(Boolean).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))) {
      try {
        if (!(await message(tab.id, { type: 'DBETTER_CUSTOMIZE_SHOW' }))?.opened) continue;
        try { await api.tabs.update(tab.id, { active: true }); if (Number.isInteger(tab.windowId)) await api.windows.update(tab.windowId, { focused: true }); } catch { /* It is open even if focus failed. */ }
        return { opened: true };
      } catch { /* A tab can close after the probe. */ }
    }
    await api.storage.local.set({ customizeRequest: { at: Date.now() } });
    // A page opened before the duel view was turned on shows it once reloaded; it is the player's to reload (a duel may be on), and a second tab would end its connection.
    if (answers.some(answer => answer?.ready === false)) return { opened: false, reload: true };
    await api.tabs.create({ url: 'https://www.duelingbook.com/' }); return { opened: true };
  }
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== 'DBETTER_CUSTOMIZE_OPEN' || sender.id !== api.runtime.id || isDB(sender.url) || isDB(sender.tab?.url)) return;
    openCustomize().then(respond, () => respond({ opened: false })); return true;
  });
  // The in-duel key sheet's All settings button (content scripts cannot open the options page themselves).
  api.runtime.onMessage.addListener((message, sender) => {
    if (message?.type !== 'DBETTER_OPEN_OPTIONS' || sender.id !== api.runtime.id || !isDB(sender.url)) return;
    Promise.resolve(api.runtime.openOptionsPage()).catch(() => {});
  });
  // The one settings writer (Codex audit #8, 2026-11-26): every tab and the toolbar menu send their change here; it is merged into the
  // settings as stored at that moment, one change at a time (each wrote its own merge before: two at once lost one of them).
  let settingsWrites = Promise.resolve();
  async function writeSettings(message) {
    const R = globalThis.DBLiteRules, latest = (await api.storage.local.get('settings')).settings || {};
    let settings;
    if (message.op === 'volume') { if (!Number.isInteger(message.volume) || message.volume < 0 || message.volume > 100) return { ok: false }; settings = { ...latest, vfxVolume: message.volume }; }
    else if (message.op === 'quick' || message.op === 'tour') { const patch = R?.[message.op === 'quick' ? 'quickPatch' : 'tourPatch']?.(latest, message.data || {}); if (!patch) return { ok: true, settings: latest }; settings = { ...latest, ...patch }; }
    else if (message.op === 'merge' && R) {
      const patch = message.patch && typeof message.patch === 'object' ? message.patch : {};
      settings = R.settings(message.replace ? patch : { ...latest, ...patch, keys: { ...latest.keys, ...patch.keys } });
      if (patch.keys && Object.entries(patch.keys).some(([action, key]) => settings.keys[action] !== String(key).toLowerCase())) return { ok: false, conflict: true };
    } else return { ok: false };
    await api.storage.local.set({ settings });
    return { ok: true, settings };
  }
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== 'SPELLSPEED_SETTINGS_WRITE' || sender.id !== api.runtime.id) return;
    const job = settingsWrites.then(() => writeSettings(message));
    settingsWrites = job.catch(() => {});
    job.then(respond, () => respond({ ok: false }));
    return true;
  });
  // Welcome page (user, 2026-11-12): a fresh install opens it in its own tab. An update opens nothing; the popup offers
  // What's new once instead. Reloading an unpacked copy is an update to the same version and changes nothing.
  api.runtime.onInstalled?.addListener(details => {
    const version = api.runtime.getManifest().version;
    if (details?.reason === 'install') Promise.resolve(api.tabs.create({ url: api.runtime.getURL('welcome.html') })).catch(() => {});
    else if (details?.reason === 'update' && details.previousVersion && details.previousVersion !== version) Promise.resolve(api.storage.local.set({ whatsNew: version })).catch(() => {});
  });
  // Export → Neuron (Konami) (user, 2026-12-01: for every player, opt-in, with a warning about Konami's terms). The deck
  // builder sends its deck (loader.js); Spellspeed's page neuron.html opens beside that tab and shows it, the cards Konami
  // has no id for and (until dismissed) the warning. Each run needs the player's own Continue click there; it asks for access
  // to Konami's Card Database (optional host permission), then that same tab opens Konami's top page. For 15 minutes, each
  // top page or My Deck page that finishes loading in that tab, and only there, gets neuron-fill.js and neuron-drive.js,
  // which take one step (the steps are in neuron-drive.js). Until My Deck is asked for, other pages (Konami's sign-in) are
  // let be; after that, any other page ends the run. The deck and the step reached are kept per tab in session storage, so
  // a restart of this worker keeps them; the step is saved before the next page is opened (that one page creates a deck on
  // Konami's server: never twice). Expired, done or stopped: the deck is dropped.
  const NEURON_TOP = 'https://www.db.yugioh-card.com/yugiohdb/?request_locale=en';
  const NEURON_ORIGINS = ['https://www.db.yugioh-card.com/*'];
  const NEURON_MS = 15 * 60000;
  const neuronStore = () => api.storage.session || api.storage.local;
  const neuronKey = tabId => 'neuron:' + tabId;
  // The tabs with a deck waiting or a run going, known without reading storage on every tab event (restored on wake).
  const neuronTabs = new Set();
  const neuronTimers = new Map();
  async function neuronGet(tabId) { return Number.isInteger(tabId) ? (await neuronStore().get(neuronKey(tabId)))[neuronKey(tabId)] || null : null; }
  const neuronDrop = tabId => {
    neuronTabs.delete(tabId); clearTimeout(neuronTimers.get(tabId)); neuronTimers.delete(tabId);
    return Promise.resolve().then(() => neuronStore().remove(neuronKey(tabId))).catch(() => {});
  };
  // Dropped when its 15 minutes are over, also if the tab just sits there (and on the next wake if this worker stopped).
  function neuronExpiry(tabId, until) {
    clearTimeout(neuronTimers.get(tabId));
    neuronTimers.set(tabId, setTimeout(() => { neuronGet(tabId).then(session => { if (session && !(Date.now() <= session.until)) return neuronDrop(tabId); }).catch(() => {}); }, Math.max(0, until - Date.now()) + 1000));
  }
  const neuronSet = (tabId, session) => { neuronTabs.add(tabId); neuronExpiry(tabId, session.until); return neuronStore().set({ [neuronKey(tabId)]: session }); };
  const neuronReady = Promise.resolve().then(() => neuronStore().get(null)).then(all => {
    for (const [key, session] of Object.entries(all || {})) {
      if (!/^neuron:\d+$/.test(key)) continue;
      const tabId = Number(key.slice(7));
      if (Date.now() <= session?.until) { neuronTabs.add(tabId); neuronExpiry(tabId, session.until); } else neuronDrop(tabId);
    }
  }).catch(() => {});
  const neuronPage = sender => sender.id === api.runtime.id && String(sender.url || '').split(/[?#]/)[0] === api.runtime.getURL('neuron.html') && Number.isInteger(sender.tab?.id);
  const neuronDbPage = href => { try { const url = new URL(href); return url.protocol === 'https:' && url.origin === 'https://www.db.yugioh-card.com' && !url.username && !url.password && !url.port; } catch { return false; } };
  // The pages the run takes steps on (neuron-drive.js isProbePage): Konami's top page and My Deck pages, nothing else.
  const neuronProbePage = href => neuronDbPage(href) && ['/yugiohdb/', '/yugiohdb/index.action', '/yugiohdb/member_deck.action'].includes(new URL(href).pathname);
  let neuronOpening = Promise.resolve();
  async function neuronOpen(message, sender) {
    const checked = globalThis.DBLiteRules?.neuron?.check(message.deck, message.missing);
    if (!checked?.ok) return { ok: false, error: checked?.reason || 'The deck could not be read.' };
    const place = Number.isInteger(sender.tab?.index) ? { index: sender.tab.index + 1, ...(Number.isInteger(sender.tab.windowId) ? { windowId: sender.tab.windowId } : {}) } : {};
    const tab = await api.tabs.create({ url: api.runtime.getURL('neuron.html'), active: true, ...place });
    await neuronSet(tab.id, { phase: 'page', deck: checked.deck, missing: checked.missing, until: Date.now() + NEURON_MS });
    return { ok: true };
  }
  async function neuronGo(tabId) {
    const session = await neuronGet(tabId);
    if (session?.phase !== 'page' || !(Date.now() <= session.until)) { if (session && !(Date.now() <= session.until)) await neuronDrop(tabId); return { ok: false, error: 'This deck is no longer waiting here. Export it again from the deck builder.' }; }
    if (!(await api.permissions.contains({ origins: NEURON_ORIGINS }))) return { ok: false, error: "Without access to Konami's Card Database, Spellspeed can't fill the deck. Nothing was sent." };
    // neuron-drive.js initial().
    await neuronSet(tabId, { phase: 'drive', deck: session.deck, until: Date.now() + NEURON_MS, flow: { step: 'START', deckCreated: false, dno: null, cgid: null, actedOn: null, status: '' } });
    await api.tabs.update(tabId, { url: NEURON_TOP });
    return { ok: true };
  }
  // One page that finished loading in a driven tab: one step, or the end of the run.
  async function neuronStep(tabId, href) {
    const session = await neuronGet(tabId);
    if (session?.phase !== 'drive') return;
    if (!(Date.now() <= session.until)) { await neuronDrop(tabId); return; }
    // The page the last step was taken on, finishing again: nothing to do.
    if (href && href === session.flow?.actedOn) return;
    const target = { tabId, frameIds: [0] }, early = ['START', 'SIGN_IN'].includes(session.flow?.step);
    if (!neuronProbePage(href)) {
      // Konami's sign-in (its own pages, which Spellspeed cannot see) and whatever the player opens before it: let be.
      if (early) return;
      // Once My Deck was asked for, any other page ends the run; on Konami's Card Database the bar says so.
      if (neuronDbPage(href)) {
        try {
          await api.scripting.executeScript({ target, files: ['neuron-drive.js'] });
          await api.scripting.executeScript({ target, func: (flow, expected) => globalThis.SpellspeedNeuronDrive?.stop(flow, expected) || null, args: [session.flow, href] });
        } catch { /* The run ends all the same. */ }
      }
      await neuronDrop(tabId); return;
    }
    let out = null;
    try {
      await api.scripting.executeScript({ target, files: ['neuron-fill.js', 'neuron-drive.js'] });
      const [answer] = await api.scripting.executeScript({ target, func: (flow, deck, expected, until) => globalThis.SpellspeedNeuronDrive?.run(flow, deck, expected, until) || null, args: [session.flow, session.deck, href, session.until] });
      out = answer?.result;
    } catch { out = null; }
    // A page the scripts could not run in (a load error, a page that changed meanwhile): the run ends, no retry.
    if (!out?.flow || typeof out.flow.step !== 'string') { if (!early) await neuronDrop(tabId); return; }
    // Done or stopped: nothing more goes into this tab.
    if (out.flow.step === 'DONE' || out.flow.step === 'FAILED') { await neuronDrop(tabId); return; }
    await neuronSet(tabId, { ...session, flow: out.flow });
    if (typeof out.load === 'string') await api.scripting.executeScript({ target, func: (to, from, until) => globalThis.SpellspeedNeuronDrive?.go(to, from, until) || false, args: [out.load, href, session.until] });
  }
  const neuronRuns = new Map(); // tab → its steps, one at a time
  api.tabs.onUpdated?.addListener((tabId, info, tab) => {
    if (info?.status !== 'complete') return;
    neuronReady.then(() => {
      if (!neuronTabs.has(tabId)) return;
      const run = (neuronRuns.get(tabId) || Promise.resolve()).then(() => neuronStep(tabId, tab?.url)).catch(error => console.warn('Spellspeed Neuron:', error?.message || error));
      neuronRuns.set(tabId, run);
      run.then(() => { if (neuronRuns.get(tabId) === run) neuronRuns.delete(tabId); });
    });
  });
  api.tabs.onRemoved?.addListener(tabId => { neuronReady.then(() => { if (neuronTabs.has(tabId)) neuronDrop(tabId); }); });
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type === 'SPELLSPEED_NEURON_OPEN') {
      if (sender.id !== api.runtime.id || sender.frameId !== 0 || !isDB(sender.url)) return;
      const job = neuronOpening = neuronOpening.catch(() => {}).then(() => neuronOpen(message, sender));
      job.then(respond, () => respond({ ok: false, error: "Spellspeed couldn't open its Neuron page." }));
      return true;
    }
    if (!['SPELLSPEED_NEURON_PAGE', 'SPELLSPEED_NEURON_GO', 'SPELLSPEED_NEURON_CANCEL'].includes(message?.type) || !neuronPage(sender)) return;
    const tabId = sender.tab.id;
    let job;
    if (message.type === 'SPELLSPEED_NEURON_PAGE') job = neuronOpening.catch(() => {}).then(() => neuronGet(tabId)).then(session =>
      session?.phase === 'page' && Date.now() <= session.until ? { ok: true, deck: session.deck, missing: session.missing } : { ok: false });
    else if (message.type === 'SPELLSPEED_NEURON_GO') job = neuronGo(tabId);
    else job = neuronDrop(tabId).then(() => api.tabs.remove(tabId)).then(() => ({ ok: true }));
    job.then(respond, () => respond({ ok: false, error: "Spellspeed couldn't open Konami's Card Database." }));
    return true;
  });
  // Replay notes (registered last: the profile listener stays the first one).
  api.runtime.onMessage.addListener((data, sender, respond) => {
    if (data?.type !== 'DBETTER_NOTES' || sender.id !== api.runtime.id || !N) return;
    const voice = sender.url?.split('?')[0] === api.runtime.getURL('voice.html');
    if (!voice && (sender.frameId !== 0 || !isDB(sender.url) || !/^\/replay(?:\.php)?\/?$/.test(new URL(sender.url).pathname))) return;
    notesMessage(data, sender, voice).then(respond, () => respond({ ok: false, error: 'Could not save or load replay notes. Check extension storage and try again.' }));
    return true;
  });
})();
