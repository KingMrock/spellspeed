/* DBETTER, GPL-3.0-only. */
(() => {
  'use strict';
  const api = globalThis.browser || chrome;
  const notesActions = new Set(['get', 'save', 'delete', 'clips']); // Recording is off in notes-ui.js.
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin || !/^\/replay(?:\.php)?\/?$/.test(location.pathname)) return;
    const d = event.data;
    if (d?.type !== 'DBLITE_NOTES_REQUEST' || typeof d.id !== 'string' || d.id.length > 80 || !notesActions.has(d.action) || !/^[0-9]{1,20}$/.test(d.replay) || typeof d.replay !== 'string') return;
    if (d.action === 'delete' && (typeof d.note !== 'string' || !/^[0-9a-f-]{36}$/i.test(d.note))) return;
    if (d.action === 'clips' && (!Array.isArray(d.ids) || d.ids.length > 200 || !d.ids.every(id => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)))) return;
    if (d.action === 'save' && (!d.set || typeof d.set !== 'object' || d.set.replay?.id !== d.replay || new TextEncoder().encode(JSON.stringify(d.set)).length > 8 * 1024 * 1024)) return;
    const request = { type: 'DBETTER_NOTES', action: d.action, replay: d.replay, note: d.note, ids: d.ids, set: d.set };
    Promise.resolve(api.runtime.sendMessage(request)).then(result => {
      window.postMessage({ type: 'DBLITE_NOTES_RESULT', id: d.id, result }, location.origin);
    }, () => window.postMessage({ type: 'DBLITE_NOTES_RESULT', id: d.id, result: { ok: false, error: 'Reload Spellspeed to use replay notes.' } }, location.origin));
  });
  api.runtime?.onMessage?.addListener((data, sender, respond) => {
    if (sender.id !== api.runtime.id || data?.type !== 'DBETTER_NOTES_VOICE' || !/^[0-9]{1,20}$/.test(data.replay) || !/^[0-9a-f-]{36}$/i.test(data.note) || !['audio/webm;codecs=opus', 'audio/ogg;codecs=opus'].includes(data.clip?.type) || !Number.isFinite(data.clip.ms) || data.clip.ms <= 0 || data.clip.ms > 60000) return;
    window.postMessage({ type: 'DBLITE_NOTES_VOICE', replay: data.replay, note: data.note, clip: data.clip }, location.origin);
    respond?.({ received: true });
  });
  let guideReady = false;
  let screensLoaded = false;
  const customizeReady = () => screensLoaded && !!document.querySelector('#frames, #deck_constructor, #duel');
  const guideCommand = data => ({ type: 'DBLITE_GUIDE_OPEN', tour: data?.tour === true,
    ...(globalThis.DBLiteRules?.guideIds.includes(data?.item) ? { item: data.item } : {}) });
  api.runtime?.onMessage?.addListener((message, sender, respond) => {
    if (message?.type === 'DBETTER_GUIDE_PROBE') { respond({ ready: guideReady }); return; }
    // Only a loaded panel on a DuelingBook client can accept a toolbar request.
    if (message?.type === 'DBETTER_CUSTOMIZE_PROBE') { respond({ ready: customizeReady() }); return; }
    if (message?.type === 'DBETTER_CUSTOMIZE_SHOW') { if (customizeReady()) window.postMessage({ type: 'DBLITE_CUSTOMIZE_OPEN' }, location.origin); respond({ opened: customizeReady() }); return; }
    if (message?.type !== 'DBETTER_GUIDE_SHOW') return;
    if (guideReady) window.postMessage(guideCommand(message), location.origin);
    respond({ opened: guideReady });
  });
  const profileRequests = new Map();
  api.runtime?.onMessage?.addListener((message, sender, respond) => {
    if (!['DBETTER_PROFILE_PROBE', 'DBETTER_PROFILE_OPEN'].includes(message?.type)) return;
    const id = crypto.randomUUID();
    const timer = setTimeout(() => { profileRequests.delete(id); respond({ ready: false, opened: false }); }, 1500);
    profileRequests.set(id, result => { clearTimeout(timer); respond(result); });
    window.postMessage({ ...message, type: 'DBLITE_PROFILE_COMMAND', command: message.type, id }, location.origin);
    return true;
  });
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (data?.type === 'DBLITE_PROFILE_REPLY') { const reply = profileRequests.get(data.id); profileRequests.delete(data.id); reply?.({ ready: data.ready === true, opened: data.opened === true }); }
    if (data?.type === 'DBLITE_PROFILE_REQUEST' && typeof data.username === 'string' && data.username.length <= 120) {
      api.runtime.sendMessage({ type: 'DBETTER_PROFILE_REQUEST', username: data.username }).then(result => {
        window.postMessage({ type: 'DBLITE_PROFILE_RESULT', ...result }, location.origin);
      }, () => window.postMessage({ type: 'DBLITE_PROFILE_RESULT', opened: false, error: 'Reload Spellspeed and your DuelingBook tabs to enable profile links.' }, location.origin));
    }
  });
  // Export → Neuron (Konami): the deck builder's deck (constructor.js), checked again here and in the background, which
  // opens Spellspeed's Neuron page beside this tab.
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'DBLITE_NEURON') return;
    const checked = globalThis.DBLiteRules?.neuron?.check(event.data.deck, event.data.missing);
    const answer = result => window.postMessage({ type: 'DBLITE_NEURON_RESULT', ok: result?.ok === true, error: typeof result?.error === 'string' ? result.error : '' }, location.origin);
    if (!checked?.ok) { answer({ ok: false, error: checked?.reason || 'The deck could not be read.' }); return; }
    Promise.resolve(api.runtime.sendMessage({ type: 'SPELLSPEED_NEURON_OPEN', deck: checked.deck, missing: checked.missing }))
      .then(answer, () => answer({ ok: false, error: 'Reload Spellspeed to send decks to Neuron.' }));
  });
  // Covers live duels as well as replays, including an updated older loader.
  document.documentElement.classList.add('dblite-profile-layout', 'dblite-constructor-layout');
  function inject(file, config, attempt = 0) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = api.runtime.getURL(file);
      if (config) script.dataset.settings = JSON.stringify(config);
      script.onload = () => { script.remove(); resolve(); };
      script.onerror = () => { script.remove(); if (attempt < 2) setTimeout(() => inject(file, config, attempt + 1).then(resolve, reject), 500 * 2 ** attempt); else reject(new Error(`Could not load ${file}`)); };
      (document.head || document.documentElement).appendChild(script);
    });
  }
  // The looks and what comes with them: a file that fails must not stop the next one.
  async function injectLooks(settings) {
    await inject('looks.js', settings);
    for (const file of ['soundlab.js', 'db-mirror.js', 'db-layout.js', 'cast.js', 'rarity.js', 'space.js', 'appearance.js']) await inject(file, settings).catch(error => console.warn('Spellspeed:', error.message));
  }
  async function injectWatcher() {
    for (const file of ['forecast.js', 'reminders.js', 'watch.js']) await inject(file).catch(error => console.warn('Spellspeed:', error.message));
  }
  async function start() {
    let currentSettings, loadOnEnable;
    const theme = settings => {
      const name = Object.hasOwn(settings || {}, 'theme')
        ? (settings.theme === 'mist' ? 'classic' : ['night', 'classic', 'abyss', 'ember', 'dusk'].includes(settings.theme) ? settings.theme : 'night')
        : settings?.nightMode === false ? 'classic' : 'night';
      document.documentElement.dataset.dbetterTheme = name;
      document.documentElement.classList.toggle('dbetter-night', name !== 'classic');
      document.documentElement.classList.toggle('dbetter-dark-boxes', settings?.darkTextBoxes !== false);
      // Classic keeps DuelingBook's profiles in place while the client loads.
      document.documentElement.classList.toggle('dblite-profile-layout', settings?.actionHistory !== false);
    };
    // Changes a page asks for are merged into the settings as stored now, one at a time (release review, 2026-10-29:
    // writing this tab's cached copy could undo a change just made in another tab, or another tab's seen tip).
    // Sent to the background, the one writer for every tab and the toolbar menu (Codex audit #8); written here only where no
    // background answers (the Android app).
    let writes = Promise.resolve();
    const update = (message, compute) => {
      writes = writes.then(async () => {
        const answer = await Promise.resolve(api.runtime.sendMessage?.({ type: 'SPELLSPEED_SETTINGS_WRITE', ...message })).catch(() => undefined);
        if (answer?.ok !== undefined) return;
        const latest = (await api.storage.local.get('settings')).settings || {};
        const patch = compute(latest);
        if (!patch) return;
        await api.storage.local.set({ settings: { ...latest, ...patch } });
      }).catch(() => {});
    };
    window.addEventListener('message', event => {
      if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'DBLITE_VOLUME') return;
      const volume = event.data.volume;
      if (!Number.isInteger(volume) || volume < 0 || volume > 100) return;
      update({ op: 'volume', volume }, () => ({ vfxVolume: volume }));
    });
    // Switches a duel offers outside the settings, such as the position wheel (validated by DBLiteRules.quickPatch).
    window.addEventListener('message', event => {
      if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'DBLITE_QUICK') return;
      const data = event.data;
      update({ op: 'quick', data: { ...data } }, latest => globalThis.DBLiteRules?.quickPatch(latest, data));
    });
    // Show level of the duel view, for the toolbar menu's Customize row: one of three words.
    window.addEventListener('message', event => {
      if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'DBLITE_SHOW' || !['calm', 'vivid', 'full'].includes(event.data.show)) return;
      Promise.resolve(api.storage.local.set({ showLevel: event.data.show })).catch(() => {});
    });
    // The ? key sheet's All settings button: only the background page may open the options page.
    window.addEventListener('message', event => {
      if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'DBLITE_OPEN_OPTIONS') return;
      Promise.resolve(api.runtime.sendMessage({ type: 'DBETTER_OPEN_OPTIONS' })).catch(() => {});
    });
    // Onboarding: seen tips, Skip and the look chosen on the welcome card (validated by DBLiteRules.tourPatch).
    window.addEventListener('message', event => {
      if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'DBLITE_TOUR') return;
      const data = event.data;
      update({ op: 'tour', data: { ...data } }, latest => globalThis.DBLiteRules?.tourPatch(latest, data));
    });
    // The 0.9.5 look choice (look-choice.js): the card's answer, then its record (validated by DBLiteRules.lookChoiceNext).
    window.addEventListener('message', event => {
      if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'DBLITE_LOOK_CHOICE') return;
      const R = globalThis.DBLiteRules, message = { op: event.data.op, choice: event.data.choice };
      if (!R?.lookChoiceNext(null, message)) return;
      const view = message.op === 'choose' ? R.lookChoice.views[message.choice] : null;
      if (view) update({ op: 'tour', data: { view, looks: true } }, latest => R.tourPatch(latest, { view, looks: true }));
      writes = writes.then(async () => {
        const next = R.lookChoiceNext((await api.storage.local.get('lookChoice')).lookChoice, message);
        if (next) await api.storage.local.set({ lookChoice: next });
      }).catch(() => {}).then(() => { if (message.op === 'choose') window.postMessage({ type: 'DBLITE_LOOK_CHOICE_SAVED', choice: message.choice }, location.origin); });
    });
    // Theme all routes, including static pages without the duel client, and
    // update it independently of whether page-script injection succeeds.
    api.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.settings) {
        currentSettings = changes.settings.newValue || {};
        theme(currentSettings);
        loadOnEnable?.();
        window.postMessage({ type: 'DBLITE_SETTINGS', settings: currentSettings }, location.origin);
      }
      // A look chosen in another tab: this one's card stays away.
      if (area === 'local' && changes.lookChoice) window.postMessage({ type: 'DBLITE_LOOK_CHOICE_STATE', record: changes.lookChoice.newValue || null }, location.origin);
    });
    // A settings change may arrive while the initial storage read is pending.
    const saved = await api.storage.local.get('settings');
    currentSettings ??= saved.settings || {};
    theme(currentSettings);
    const request = (await api.storage.local.get('guideRequest')).guideRequest;
    const freshRequest = Number.isFinite(request?.at) && Date.now() - request.at >= 0 && Date.now() - request.at <= 600000;
    if (freshRequest) await api.storage.local.remove('guideRequest');
    // The first-launch showcase (docs/spellspeed-onboarding-showcase.md): only when asked for by its address, on a desktop window.
    // Spellspeed's own view over a written duel, whatever the duel view setting is (given to the page only, never stored); none of
    // the other tools load on that page.
    if (/^#spellspeed-showcase(?:&|$)/.test(location.hash) &&!/^\/replay(?:\.php)?\/?$/.test(location.pathname) && innerWidth >= 1000 && innerHeight >= 600) {
      document.documentElement.dataset.spShowcase = '1';
      const shown = { ...currentSettings, ownDuelView: true, looks: true };
      await inject('rules.js');
      await inject('effects.js');
      await inject('effect-infer.js');
      await inject('effect-cause.js');
      await inject('replay-model.js');
      await injectLooks(shown).catch(error => console.warn('Spellspeed:', error.message));
      await injectWatcher();
      await inject('chat-bubbles.js').catch(error => console.warn('Spellspeed:', error.message));
      await inject('own-duel.js', shown);
      await inject('showcase-duel.js');
      await inject('showcase.js', shown);
      return;
    }
    const replayPage = /^\/replay(?:\.php)?\/?$/.test(location.pathname);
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
      if (!currentSettings.ownDuelView) { notifiedLooks = undefined; return; }
      if (loading) return loading;
      const withLooks = currentSettings.looks !== false;
      loading = (async () => {
        const before = loaded.size;
        await effectReaders();
        if (replayPage && !await optional('replay-model.js')) return;
        if (withLooks && await optional('looks.js', currentSettings)) {
          const sounds = await optional('soundlab.js', currentSettings);
          for (const file of ['db-mirror.js', 'db-layout.js', 'cast.js', 'rarity.js', 'space.js']) await optional(file, currentSettings);
          if (sounds) await optional('appearance.js', currentSettings);
        }
        if (!replayPage) await optional('chat-bubbles.js');
        for (const file of ['forecast.js', 'reminders.js', 'watch.js']) await optional(file);
        if (!await optional('own-duel.js', currentSettings) || loaded.size === before && notifiedLooks === withLooks) return;
        notifiedLooks = currentSettings.ownDuelView ? withLooks : undefined;
        window.postMessage({ type: 'DBLITE_SETTINGS', settings: currentSettings }, location.origin);
        window.postMessage({ type: 'DBLITE_SCREENS_READY' }, location.origin);
      })().finally(() => {
        loading = null;
        if (currentSettings.ownDuelView && withLooks !== (currentSettings.looks !== false)) loadTable();
      });
      return loading;
    }
    await inject('rules.js');
    await inject('line.js');
    await inject('effects.js');
    if (currentSettings.ownDuelView === true) await effectReaders();
    await inject('effect-text.js');
    await inject('declare-effects.js');
    await inject('workbench.js');
    await inject('constructor.js');
    await inject('sounds.js');
    await inject('content.js', currentSettings);
    await inject('screen-settings.js', currentSettings).then(() => { screensLoaded = true; }).catch(error => console.warn('Spellspeed:', error.message));
    if (replayPage) {
      // Spellspeed's own view (opt-in): it reads the replay itself, so it comes before the timeline that drives DuelingBook's player.
      loadOnEnable = loadTable;
      await loadTable();
      await inject('rewind.js');
      await inject('rewind-ui.js', currentSettings);
      // Replay notes are an add-on layer: a failure must not undo the timeline or the duel features.
      await inject('notes.js').then(() => inject('notes-ui.js', currentSettings)).catch(error => console.warn('Spellspeed:', error.message));
    }
    // Touch controls are an add-on layer: a failure must not undo the loaded features.
    await inject('touch.js', currentSettings).catch(error => console.warn('Spellspeed:', error.message));
    await inject('recorder.js', currentSettings).catch(error => console.warn('Spellspeed:', error.message));
    await inject('tour.js', currentSettings).catch(error => console.warn('Spellspeed:', error.message));
    await inject('guide.js', currentSettings).then(() => { guideReady = true; }).catch(error => console.warn('Spellspeed:', error.message));
    // The 0.9.5 look choice: the duel view setting as saved, the card's record and the bundled video.
    await inject('look-choice.js', { ownDuelView: currentSettings.ownDuelView === true, record: (await api.storage.local.get('lookChoice')).lookChoice || null,
      video: api.runtime.getURL('intro-095.mp4') }).catch(error => console.warn('Spellspeed:', error.message));
    // The page switch is also available on DuelingBook's screens. The shell builds when selected.
    if (!replayPage) {
      await inject('app.js', currentSettings).catch(error => console.warn('Spellspeed:', error.message));
      loadOnEnable = loadTable;
      await loadTable();
    }
    // Customize asked for while no DuelingBook tab could show it: this new tab does.
    const asked = (await api.storage.local.get('customizeRequest')).customizeRequest;
    const age = Date.now() - asked?.at;
    if (Number.isFinite(age) && (age > 120000 || age >= 0 && customizeReady())) {
      await api.storage.local.remove?.('customizeRequest');
      if (age <= 120000) window.postMessage({ type: 'DBLITE_CUSTOMIZE_OPEN' }, location.origin);
    }
    if (freshRequest && guideReady) window.postMessage(guideCommand(request), location.origin);
    window.postMessage({ type: 'DBLITE_SETTINGS', settings: currentSettings }, location.origin);
  }
  start().catch(error => {
    // Bootstrap can still receive a theme change after startup fails. Keep native profiles visible for this page.
    document.documentElement.classList.add('dblite-loader-failed');
    document.documentElement.classList.remove('dblite-profile-layout', 'dblite-constructor-layout');
    console.warn('Spellspeed:', error.message);
  });
})();
