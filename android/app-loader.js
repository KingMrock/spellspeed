/* DBETTER for Android, GPL-3.0-only. Does what the extension's bootstrap.js, loader.js and
 * night.css content script do, with the app's settings bridge (window.DBETTERApp) in place of
 * chrome.storage. Injected by MainActivity when a page starts (styles) and when it has loaded
 * (scripts); it runs once per page. */
(() => {
  'use strict';
  const base = 'https://appassets.androidplatform.net/dbetter/';
  const bridge = window.DBETTERApp;
  // The app's own default (2026-11-29, user: everything in the app): Spellspeed's duel view and screens are on until the
  // player turns them off; the extension keeps them off by default (rules.js). The settings window reads the same.
  const appDefaults = settings => Object.hasOwn(settings, 'ownDuelView') ? settings : { ...settings, ownDuelView: true };
  const read = () => { try { return appDefaults(JSON.parse(bridge?.getSettings() || '{}') || {}); } catch { return appDefaults({}); } };
  // As the extension's bootstrap.js: the theme by name, dark text boxes, and native avatars kept in place when
  // the action histories are off (Classic).
  const theme = settings => {
    const html = document.documentElement; if (!html) return;
    const name = Object.hasOwn(settings || {}, 'theme')
      ? (['night', 'classic', 'abyss', 'ember'].includes(settings.theme) ? settings.theme : 'night')
      : settings?.nightMode === false ? 'classic' : 'night';
    html.dataset.dbetterTheme = name;
    html.classList.toggle('dbetter-night', name !== 'classic');
    html.classList.toggle('dbetter-dark-boxes', settings?.darkTextBoxes !== false);
    html.classList.toggle('dblite-profile-layout', settings?.actionHistory !== false);
  };
  function styles() {
    const head = document.head || document.documentElement;
    if (!head || document.getElementById('dbetter-app-night')) return !!head;
    document.documentElement.classList.add('dblite-constructor-layout', 'dbetter-app');
    theme(read());
    const link = document.createElement('link'); link.id = 'dbetter-app-night'; link.rel = 'stylesheet'; link.href = base + 'night.css'; head.append(link);
    // The app is always full screen and landscape: DBETTER's browser prompts for both are not needed.
    const style = document.createElement('style'); style.id = 'dbetter-app-style';
    style.textContent = 'html.dbetter-app .dbetter-touch-bar [aria-label="Full screen"],html.dbetter-app .dbetter-rotate{display:none!important}' +
      'html.dbetter-app .dbetter-touch-bar .dbetter-app-settings{font-size:17px}' +
      'html.dbetter-app .dbetter-app-home{position:fixed;left:max(6px,env(safe-area-inset-left));top:max(6px,env(safe-area-inset-top));z-index:2147483640;width:42px;height:42px;padding:0;border:1px solid #73998d;border-radius:10px;background:#1d352ecc;color:#ecfaf4;font:23px/40px system-ui,sans-serif}' +
      'html.dbetter-app.dblite-in-constructor .dbetter-app-home{left:calc(max(6px,env(safe-area-inset-left)) + 42px);width:34px;height:34px;font-size:20px;line-height:32px}' +
      'html.dbetter-app.dblite-in-constructor.dbetter-cutout-left .dbetter-app-home{left:calc(max(2px,calc(env(safe-area-inset-left) - 44px)) + 42px)}' +
      'html.dbetter-app.dblite-in-constructor.dbetter-cutout-right .dbetter-app-home{left:auto;right:calc(max(2px,calc(env(safe-area-inset-right) - 44px)) + 42px)}' +
      // Spellspeed's screens (app.js, html.dblite-app-on): the corner buttons sit at the top, at the left of its bar (app.js leaves them room), as on deck pages.
      'html.dbetter-app.dblite-app-on .dbetter-touch-bar:not(.dbetter-signal-bar){top:max(6px,env(safe-area-inset-top));bottom:auto}' +
      'html.dbetter-app.dblite-app-on .dbetter-touch-bar:not(.dbetter-signal-bar) button{width:34px;height:34px;font-size:18px;line-height:32px}' +
      'html.dbetter-app.dblite-app-on.dbetter-cutout-left .dbetter-touch-bar:not(.dbetter-signal-bar){left:max(2px,calc(env(safe-area-inset-left) - 44px))}' +
      'html.dbetter-app.dblite-app-on.dbetter-cutout-right .dbetter-touch-bar:not(.dbetter-signal-bar){left:auto;right:max(2px,calc(env(safe-area-inset-right) - 44px))}' +
      // Spellspeed's duel view (own-duel.js, html.dblite-own-on): its own 🤔 / 👍 replace the signal column, and the corner buttons go to
      // the top left, over the field's free corner, off its Show / Menu / Customize / New hand buttons (seen on the phone, 2026-11-29).
      'html.dbetter-app.dblite-own-on .dbetter-touch-bar.dbetter-signal-bar{display:none!important}' +
      'html.dbetter-app.dblite-own-on .dbetter-touch-bar:not(.dbetter-signal-bar){top:max(6px,env(safe-area-inset-top));bottom:auto}' +
      'html.dbetter-app.dblite-own-on .dbetter-touch-bar:not(.dbetter-signal-bar) button{width:34px;height:34px;font-size:18px;line-height:32px}' +
      'html.dbetter-app.dblite-own-on.dbetter-cutout-left .dbetter-touch-bar:not(.dbetter-signal-bar){left:max(2px,calc(env(safe-area-inset-left) - 44px))}' +
      'html.dbetter-app.dblite-own-on.dbetter-cutout-right .dbetter-touch-bar:not(.dbetter-signal-bar){left:auto;right:max(2px,calc(env(safe-area-inset-right) - 44px))}' +
      // The DuelingBook look (db-layout.js): its Find card and Customize buttons hold the top left corner and its card panel the space beside
      // them; the corner buttons go just below the two (db-layout.js tools() says where they end: --od-dbtools-bottom, 66 px on the phone, 869 x 400).
      'html.dbetter-app.dblite-own-on:has(.dblite-own[data-look=db]) .dbetter-touch-bar:not(.dbetter-signal-bar){top:calc(var(--od-dbtools-bottom,66px) + 6px)}' +
      // Customize open (its panel at the left, min(300px, 92vw) wide in the phone's compact mode): the corner buttons wait beside it, off its title.
      'html.dbetter-app.dblite-own-on:has(.dblite-own .dblite-look-editor) .dbetter-touch-bar:not(.dbetter-signal-bar){left:calc(min(300px,92vw) + 6px)!important;right:auto!important}' +
      // A deck from Card Editor waiting for the sign-in or the Deck Constructor (deckStep below): top centre, between the corner buttons.
      'html.dbetter-app .dbetter-app-deck{position:fixed;left:50%;top:max(6px,env(safe-area-inset-top));transform:translateX(-50%);z-index:2147483639;max-width:min(560px,calc(100vw - 120px));display:flex;align-items:center;gap:10px;padding:7px 8px 7px 14px;border:1px solid #73998d;border-radius:10px;background:#1d352ef2;color:#ecfaf4;font:15px/1.3 system-ui,sans-serif;box-shadow:0 4px 16px #0008;pointer-events:none}' +
      'html.dbetter-app .dbetter-app-deck button{flex:none;padding:6px 12px;border:1px solid #73998d;border-radius:8px;background:#2b4d43;color:#ecfaf4;font:600 14px system-ui,sans-serif;pointer-events:auto}' +
      // Ads are not loaded in the app (MainActivity); their empty slots must not cover the board either.
      'html.dbetter-app :is([id^="ezoic-pub-ad-placeholder"],.ezoic-ad,.ezoic-adpicker-ad,.ezads-sticky-intradiv,[id^="ezmob"],ins.adsbygoogle,[id^="google_ads_iframe"],[id^="div-gpt-ad"],#ez-video-wrap,.ez-video-wrap){display:none!important}';
    head.append(style);
    return true;
  }
  function inject(file, config, attempt = 0) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = /^https:\/\//.test(file) ? file : base + file;
      if (config) script.dataset.settings = JSON.stringify(config);
      script.onload = () => { script.remove(); resolve(); };
      script.onerror = () => { script.remove(); if (attempt < 2) setTimeout(() => inject(file, config, attempt + 1).then(resolve, reject), 500 * 2 ** attempt); else reject(new Error(`Could not load ${file}`)); };
      (document.head || document.documentElement).appendChild(script);
    });
  }
  // DBETTER's settings button joins the phone corner buttons (Find a card ⌕).
  function settingsButton() {
    const bar = document.querySelector('.dbetter-touch-bar');
    if (!bar || bar.querySelector('.dbetter-app-settings')) return;
    const button = document.createElement('button'); button.type = 'button';
    button.className = 'dbetter-touch-native dbetter-app-settings'; button.textContent = '⚙'; button.setAttribute('aria-label', 'Spellspeed settings');
    button.addEventListener('click', () => bridge?.openSettings());
    bar.prepend(button);
  }
  // Replays and decks open from links in place of the main page, in the app's single window (user, 2026-10-29: no way
  // back to play): ⌂ leads back from any page but the main one, except during a duel you play (a Solo from a deck page).
  // Top left, where replays leave room (a third corner button would cover DuelingBook's Show Hand switches); beside ⚙
  // where the corner buttons sit at the top (deck pages).
  function homeButton() {
    if (location.pathname === '/' || !document.body) return;
    let home = document.querySelector('.dbetter-app-home');
    if (!home) {
      home = document.createElement('button'); home.type = 'button';
      home.className = 'dbetter-touch-native dbetter-app-home'; home.textContent = '⌂'; home.setAttribute('aria-label', 'Back to the main page');
      home.addEventListener('click', () => location.assign(location.origin + '/'));
      document.body.append(home);
    }
    home.hidden = !!(window.duel_active && window.duelist && !window.replay);
  }
  const replayPage = () => /^\/replay(?:\.php)?\/?$/.test(location.pathname);
  // Card Editor's "Send to Spellspeed" (2026-11-23): MainActivity keeps the shared ydke:// code and the deck's name.
  // On DuelingBook's main page, once signed in, the Deck Constructor opens and DuelingBook's own Import starts with
  // the code: its unsaved-changes question first, then its name box, filled with the deck's name. The user presses
  // Import (a new deck; DuelingBook refuses a name in use); Spellspeed never presses Import or Save. The app keeps the
  // deck until DuelingBook has read the code (or the user cancels), each deck with its own id.
  const deckName = name => String(name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^ -~\u25cf]/g, '').replace(/\s+/g, ' ').trim().slice(0, 25) || 'Card Editor deck';
  // The three parts' passcodes (4 bytes each), or null for a code DuelingBook's Import could not read.
  const ydkeParts = code => {
    const parts = String(code).slice(7).split('!').slice(0, 3);
    try { const bytes = parts.map(part => atob(part).length); return parts.length === 3 && bytes.every(n => n % 4 === 0) ? bytes.map(n => n / 4) : null; } catch { return null; }
  };
  const deckWaiting = () => { try { const deck = JSON.parse(bridge?.pendingDeck?.() || 'null'); return deck && /^ydke:\/\//.test(deck.code) ? deck : null; } catch { return null; } };
  const shown = selector => { const node = document.querySelector(selector); return !!node && getComputedStyle(node).display !== 'none'; };
  // DuelingBook busy: loading (dim), saving, or one of its boxes open.
  const dbBusy = () => shown('#dim') || !!window.callbackAfterSave || ['#msg', '#link', '#input', '#input2', '#confirm', '#confirm2', '#combo'].some(shown);
  let deckTimer = 0, deckStarted = null, deckIdle = 0, deckDuel = 0;
  function deckNotice(text, actions = {}) {
    let note = document.querySelector('.dbetter-app-deck');
    if (!text) { note?.remove(); return; }
    if (!note) {
      note = document.createElement('div'); note.className = 'dbetter-app-deck'; note.setAttribute('role', 'status');
      note.append(document.createElement('span'));
      for (const label of ['Import', 'Cancel']) { const button = document.createElement('button'); button.type = 'button'; button.textContent = label; note.append(button); }
      document.body.append(note);
    }
    note.firstChild.textContent = text; note.dataset.retry = actions.retry ? String(actions.id) : ''; note.dataset.info = actions.info ? '1' : '';
    [actions.retry, actions.cancel].forEach((action, i) => { const button = note.children[i + 1]; button.hidden = !action; button.onclick = action || null; });
  }
  const cancelDeck = id => () => { bridge?.deckDone?.(id); deckStarted = null; deckNotice(null); };
  function deckStep() {
    const deck = deckWaiting();
    // No deck waiting (any more): the waiting notice goes; a note about the deck just imported stays its 8 seconds.
    if (!deck) { clearInterval(deckTimer); deckTimer = 0; deckStarted = null; if (!document.querySelector('.dbetter-app-deck[data-info="1"]')) deckNotice(null); return; }
    if (!document.body) return;
    const label = window.currentLabel, name = deckName(deck.name), title = `“${name}”`, cancel = cancelDeck(deck.id), busy = dbBusy();
    // DuelingBook's Import is open for this deck (its unsaved-changes question, or saving first): wait for it. Closed
    // without reading the code: the deck stays, and the user starts it again.
    if (deckStarted === deck.id) {
      deckIdle = busy ? 0 : deckIdle + 1;
      if (deckIdle >= 3) { deckStarted = null; deckNotice(`${title} from Card Editor is still waiting.`, { id: deck.id, retry: () => { deckNotice(null); openImport(deck); }, cancel }); }
      return;
    }
    if (document.querySelector('.dbetter-app-deck')?.dataset.retry === String(deck.id)) return;
    const counts = ydkeParts(deck.code);
    if (!counts) return deckNotice(`Couldn’t read the code for ${title}. Open Card Editor and share the deck again.`, { cancel });
    // During a duel: said for a few seconds, then out of the way of the board; the deck waits.
    if (window.duel_active && window.duelist && !window.replay) {
      if (deckDuel !== deck.id) { deckDuel = deck.id; deckNotice(`${title} opens in the Deck Constructor after this duel.`, { cancel }); setTimeout(() => { if (window.duel_active) deckNotice(null); }, 6000); }
      return;
    }
    if (label === 'deck_constructor' && !busy) {
      if (typeof window.importDeck !== 'function' || typeof window.importYDKE !== 'function')
        return deckNotice(`Spellspeed can't open DuelingBook's Import here. ${title} is still waiting.`, { cancel });
      return openImport(deck);
    }
    if (label === 'main_menu' && !busy && typeof window.gotoDeckConstructor === 'function') { deckNotice(`Opening the Deck Constructor for ${title}…`, { cancel }); window.gotoDeckConstructor(); return; }
    if (!window.username || ['front_page', 'connecting', 'confirm_email'].includes(label)) return deckNotice(`Sign in to DuelingBook, or tap DUEL! if you are, to import ${title}.`, { cancel });
    deckNotice(`${title} is waiting: it opens from DuelingBook's main menu or the Deck Constructor.`, { cancel });
    function openImport(deck) {
      deckStarted = deck.id; deckIdle = 0; deckNotice(null);
      window.importDeck(undefined, () => {
        // DuelingBook reads the code now: from here on its own boxes have the deck.
        bridge?.deckDone?.(deck.id); deckStarted = null;
        window.importedDeckName = name;
        window.importYDKE(deck.code);
        const left = (ydkeParts(deck.code) || []).reduce((a, b) => a + b, 0) - ['main', 'extra', 'side'].reduce((sum, part) => sum + (window.importedCards?.[part]?.length || 0), 0);
        if (window.importedCards && left > 0) {
          deckNotice(`${left} card${left === 1 ? '' : 's'} from Card Editor ${left === 1 ? 'is' : 'are'} not on DuelingBook and will be left out.`, { info: true });
          setTimeout(() => { if (!deckWaiting()) deckNotice(null); }, 8000);
        }
      });
    }
  }
  // MainActivity asks on each new deck: "here" (this page takes it), "duel" (opening the main page would leave a duel)
  // or "away" (the app opens the main page).
  function deckHere() {
    if (location.pathname !== '/') return window.duel_active && window.duelist && !window.replay ? 'duel' : 'away';
    deckStep();
    if (!deckTimer && deckWaiting()) deckTimer = setInterval(deckStep, 700);
    return 'here';
  }
  // Replay notes' storage (the extension's background.js and loader.js): the page's notes-ui.js asks with
  // DBLITE_NOTES_REQUEST; here the notes stay in this WebView's IndexedDB "spellspeed-notes", one entry per replay,
  // merged note by note as the extension does. Voice notes are off in Spellspeed (notes-ui.js VOICE = false).
  function notesStore() {
    if (window.__dbetterAppNotes) return;
    window.__dbetterAppNotes = true;
    let db;
    const open = () => db ||= new Promise((resolve, reject) => {
      const request = indexedDB.open('spellspeed-notes', 1);
      request.onupgradeneeded = () => { for (const name of ['notes', 'clips']) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name); };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { db = null; reject(request.error); };
    });
    const stored = async key => { const d = await open(); return new Promise((resolve, reject) => { const r = d.transaction('notes').objectStore('notes').get(key); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); };
    async function write(replay, body, remove) {
      const N = window.DBETTERNotes, incoming = body ? N.check(body, { metadata: true }) : null, d = await open();
      return new Promise((resolve, reject) => {
        const tx = d.transaction(['notes'], 'readwrite'), store = tx.objectStore('notes'); let result;
        const read = store.get(replay);
        read.onsuccess = () => {
          try {
            const old = read.result, byId = new Map((old?.notes || []).map(n => [n.id, n]));
            for (const n of incoming?.notes || []) { const { clip, ...note } = n; byId.set(n.id, note); }
            if (remove) byId.delete(remove);
            if (body?.preferences) store.put({ author: typeof body.preferences.author === 'string' ? body.preferences.author.slice(0, 40) : '', stopAt: body.preferences.stopAt !== false }, 'preferences');
            const info = incoming?.replay || old?.replay || { id: replay, entries: Math.max(0, ...[...byId.values()].map(n => n.pos)), players: ['', ''] };
            result = N.check({ v: 1, kind: 'spellspeed-replay-notes', replay: { ...info, entries: Math.max(info.entries, ...[...byId.values()].map(n => n.pos)) }, notes: [...byId.values()] }, { metadata: true });
            store.put(result, replay);
          } catch (error) { tx.abort(); reject(error); }
        };
        tx.oncomplete = () => resolve({ ok: true, set: result }); tx.onerror = tx.onabort = () => reject(tx.error);
      });
    }
    async function answer(d) {
      const N = window.DBETTERNotes;
      if (!N) throw Error('notes not loaded');
      // This page reaches only the notes of the replay it shows, as in the extension.
      if (!N.replayId(d.replay) || new URLSearchParams(location.search).get('id') !== d.replay) throw Error('Invalid replay id.');
      if (d.action === 'get') return { ok: true, set: await stored(d.replay) || null, preferences: await stored('preferences') || null };
      if (d.action === 'save') {
        if (d.set?.replay?.id !== d.replay || new TextEncoder().encode(JSON.stringify(d.set)).length > N.LIMITS.file) throw Error('Invalid notes file.');
        return write(d.replay, d.set);
      }
      if (d.action === 'delete') { if (!N.noteId(d.note)) throw Error('Invalid note id.'); return write(d.replay, null, d.note); }
      if (d.action === 'clips') return { ok: true, clips: {} };
      return { ok: false, error: 'Voice notes are not available in the app.' };
    }
    window.addEventListener('message', event => {
      if (event.source !== window || event.origin !== location.origin || !replayPage()) return;
      const d = event.data;
      if (d?.type !== 'DBLITE_NOTES_REQUEST' || typeof d.id !== 'string' || d.id.length > 80 || typeof d.replay !== 'string' || !/^[0-9]{1,20}$/.test(d.replay)) return;
      answer(d).then(result => window.postMessage({ type: 'DBLITE_NOTES_RESULT', id: d.id, result }, location.origin),
        () => window.postMessage({ type: 'DBLITE_NOTES_RESULT', id: d.id, result: { ok: false, error: 'Could not save or load replay notes.' } }, location.origin));
    });
  }
  const LOOK_KEY = 'spellspeed-look-choice';
  // The settings as the player saved them, without the app's defaults.
  const saved = () => { try { const value = JSON.parse(bridge?.getSettings() || '{}'); return value && typeof value === 'object' ? value : {}; } catch { return {}; } };
  const lookRecord = () => { try { return JSON.parse(localStorage.getItem(LOOK_KEY) || 'null'); } catch { return null; } };
  async function start() {
    let current = read(), loadOnEnable, screensLoaded = false, pendingCustomize = false;
    function openCustomize() {
      if (!screensLoaded) { pendingCustomize = true; return; }
      if (document.querySelector('#frames, #deck_constructor, #duel')) window.postMessage({ type: 'DBLITE_CUSTOMIZE_OPEN' }, location.origin);
    }
    window.__dbetterApp = {
      settings(next) { current = appDefaults(next || {}); theme(current); loadOnEnable?.(); window.postMessage({ type: 'DBLITE_SETTINGS', settings: current }, location.origin); },
      deck: deckHere,
      // Customize or the Guide asked for in the settings window (MainActivity showOnPage), as the extension's loader.js passes them on.
      show(message) {
        if (message?.type === 'DBETTER_CUSTOMIZE_OPEN') openCustomize();
        if (message?.type === 'DBETTER_GUIDE_OPEN') window.postMessage({ type: 'DBLITE_GUIDE_OPEN', tour: false,
          ...(window.DBLiteRules?.guideIds.includes(message.item) ? { item: message.item } : {}) }, location.origin);
      }
    };
    if (location.pathname === '/') deckHere();
    window.addEventListener('message', event => {
      if (event.source !== window || event.origin !== location.origin) return;
      const data = event.data;
      if (data?.type === 'DBLITE_VOLUME' && Number.isInteger(data.volume) && data.volume >= 0 && data.volume <= 100) {
        current = { ...read(), vfxVolume: data.volume }; bridge?.setSettings(JSON.stringify(current));
      }
      // Onboarding: seen tips, Skip and the look chosen on the welcome card. The page hears the result like any settings change.
      if (data?.type === 'DBLITE_TOUR') {
        const patch = window.DBLiteRules?.tourPatch(read(), data);
        if (patch) { const next = { ...read(), ...patch }; bridge?.setSettings(JSON.stringify(next)); window.__dbetterApp.settings(next); }
      }
      // Switches a duel offers outside the settings, such as the position wheel.
      if (data?.type === 'DBLITE_QUICK') {
        const patch = window.DBLiteRules?.quickPatch(read(), data);
        if (patch) { const next = { ...read(), ...patch }; bridge?.setSettings(JSON.stringify(next)); window.__dbetterApp.settings(next); }
      }
      // Profile links open the profile in this window; there are no other tabs to route to.
      if (data?.type === 'DBLITE_PROFILE_REQUEST') window.postMessage({ type: 'DBLITE_PROFILE_RESULT', opened: false, error: 'Leave the replay (⌂), then open the profile from the main menu.' }, location.origin);
      // The ? key sheet's All settings: the app's settings window.
      if (data?.type === 'DBLITE_OPEN_OPTIONS') bridge?.openSettings();
      // The 0.9.5 look choice (look-choice.js): the duel view as chosen, then the card's record.
      if (data?.type === 'DBLITE_LOOK_CHOICE') {
        const R = window.DBLiteRules, message = { op: data.op, choice: data.choice }, record = R?.lookChoiceNext(lookRecord(), message);
        if (!record) return;
        const view = message.op === 'choose' ? R.lookChoice.views[message.choice] : null, patch = view ? R.tourPatch(saved(), { view, looks: true }) : null;
        // Written into the settings as saved (not the app's defaults), so the duel view counts as the player's choice.
        if (patch) { const next = { ...saved(), ...patch }; bridge?.setSettings(JSON.stringify(next)); window.__dbetterApp.settings(next); }
        try { localStorage.setItem(LOOK_KEY, JSON.stringify(record)); } catch {}
        if (message.op === 'choose') window.postMessage({ type: 'DBLITE_LOOK_CHOICE_SAVED', choice: message.choice }, location.origin);
      }
    });
    const warn = error => console.warn('Spellspeed:', error.message);
    const loaded = new Set();
    const optional = async (file, settings) => {
      if (loaded.has(file)) return true;
      try { await inject(file, settings); loaded.add(file); return true; }
      catch (error) { console.warn('Spellspeed:', error.message); return false; }
    };
    const effectReaders = async () => {
      for (const file of ['effect-infer.js', 'effect-cause.js']) await optional(file);
    };
    let loading, notifiedLooks;
    function loadTable() {
      if (!current.ownDuelView) { notifiedLooks = undefined; return; }
      if (loading) return loading;
      const withLooks = current.looks !== false;
      loading = (async () => {
        const before = loaded.size;
        await effectReaders();
        if (replayPage() && !await optional('replay-model.js')) return;
        if (withLooks && await optional('looks.js', current)) {
          const sounds = await optional('soundlab.js', current);
          for (const file of ['db-mirror.js', 'db-layout.js', 'cast.js', 'rarity.js', 'space.js']) await optional(file, current);
          if (sounds) await optional('appearance.js', current);
        }
        if (!replayPage()) await optional('chat-bubbles.js');
        for (const file of ['forecast.js', 'reminders.js', 'watch.js']) await optional(file);
        if (!await optional('own-duel.js', current) || loaded.size === before && notifiedLooks === withLooks) return;
        notifiedLooks = current.ownDuelView ? withLooks : undefined;
        window.postMessage({ type: 'DBLITE_SETTINGS', settings: current }, location.origin);
        window.postMessage({ type: 'DBLITE_SCREENS_READY' }, location.origin);
      })().finally(() => {
        loading = null;
        if (current.ownDuelView && withLooks !== (current.looks !== false)) loadTable();
      });
      return loading;
    }
    await inject('rules.js');
    await inject('preferences.js').catch(warn);
    await inject('line.js');
    await inject('effects.js');
    if (current.ownDuelView === true) await effectReaders();
    await inject('effect-text.js');
    await inject('declare-effects.js');
    await inject('workbench.js');
    await inject('constructor.js');
    await inject('sounds.js');
    await inject('content.js', current);
    await inject('screen-settings.js', current).then(() => {
      screensLoaded = true;
      if (pendingCustomize) { pendingCustomize = false; openCustomize(); }
    }).catch(warn);
    // Replays: the timeline (rewind-observer.js, which captures the replay, runs with this loader as the page starts).
    if (replayPage()) {
      // Spellspeed's own view (opt-in): it reads the replay itself, so it comes before the timeline that drives DuelingBook's player.
      loadOnEnable = loadTable;
      await loadTable();
      await inject('rewind.js');
      await inject('rewind-ui.js', current);
      // Replay notes, an add-on layer as in the extension: a failure must not undo the timeline.
      notesStore();
      await inject('notes.js').then(() => inject('notes-ui.js', current)).catch(warn);
    }
    await inject('touch.js', current).catch(warn);
    await inject('tour.js', current).catch(warn);
    await inject('guide.js', current).catch(warn);
    // The 0.9.5 look choice, as in the extension; its record is kept in this WebView's localStorage (no extension storage here).
    // App players are asked too: 'already' only when the player saved the duel view on, not the app's own default.
    await inject('look-choice.js', { ownDuelView: saved().ownDuelView === true, record: lookRecord(), video: base + 'intro-095.mp4' }).catch(warn);
    // Page screens and the duel view follow their own choices, as in the extension.
    if (!replayPage()) {
      await inject('app.js', current).catch(warn);
      loadOnEnable = loadTable;
      await loadTable();
    }
    window.postMessage({ type: 'DBLITE_SETTINGS', settings: current }, location.origin);
    const corners = () => { settingsButton(); homeButton(); };
    new MutationObserver(corners).observe(document.body, { childList: true });
    corners();
  }
  // Extensions the player imported (Extensions.java, ext-host.js): after Spellspeed, each on its own, so one that fails
  // stops neither Spellspeed nor the others. Their names are noted while they start: one that keeps the page from
  // getting this far again (the app is closed before extStarted) is switched off at the next start (MainActivity).
  async function extensions() {
    let list;
    try { list = JSON.parse(bridge?.extensionsFor?.(location.href) || '[]'); } catch { list = []; }
    if (!Array.isArray(list) || !list.length) return;
    await inject('ext-host.js');
    bridge?.extStarting?.(list.map(ext => ext.id).join(','));
    for (const ext of list) {
      try {
        window.__spellspeedExt.register(ext);
        for (const href of ext.css || []) {
          const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = href; link.dataset.spellspeedExtension = ext.id;
          (document.head || document.documentElement).append(link);
        }
        if (ext.background) await inject(ext.background);
        window.__spellspeedExt.started(ext.id);
        if (ext.content) await inject(ext.content);
      } catch (error) { console.warn(`Spellspeed: extension ${ext.name}:`, error.message); }
    }
    setTimeout(() => bridge?.extStarted?.(), 8000);
  }
  // Files a page saves through a download link to a blob: or data: address (an extension's Save .txt): a WebView
  // downloads nothing by itself, so the file goes to the app, which opens Android's Save as screen (saveFile).
  function downloads() {
    if (window.__dbetterAppDownloads || typeof bridge?.saveFile !== 'function') return;
    window.__dbetterAppDownloads = true;
    const isDownload = link => link instanceof HTMLAnchorElement && link.hasAttribute('download') && /^(blob|data):/.test(link.href);
    const save = link => {
      const name = (link.getAttribute('download') || '').replace(/[\\/:*?"<>|]+/g, '').trim() || 'download';
      fetch(link.href).then(response => response.blob()).then(async blob => {
        const bytes = new Uint8Array(await blob.arrayBuffer()); let text = '';
        for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        bridge.saveFile(name, blob.type || 'application/octet-stream', btoa(text));
      }).catch(error => console.warn('Spellspeed: download', error.message));
    };
    window.addEventListener('click', event => {
      const link = event.target?.closest?.('a[download]');
      if (!isDownload(link)) return;
      event.preventDefault();
      save(link);
    }, true);
    // A link clicked without being on the page (Spellspeed's replay notes Save file) never reaches the listener above.
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (!this.isConnected && isDownload(this)) { save(this); return; }
      return click.call(this);
    };
  }
  window.__dbetterAppStart = stage => {
    if (!styles()) return;
    if (stage !== 'ready' || window.__dbetterAppStarted) return;
    window.__dbetterAppStarted = true;
    downloads();
    start().catch(error => console.warn('Spellspeed:', error.message))
      .then(extensions).catch(error => console.warn('Spellspeed extensions:', error.message));
  };
})();
