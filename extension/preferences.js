/* Spellspeed, GPL-3.0-only. Ordinary preferences inside Customize. */
(() => {
  'use strict';
  const R = globalThis.DBLiteRules, app = window.DBETTERApp;
  const api = globalThis.browser || globalThis.chrome;
  const hostId = 'dblite-inline-preferences';
  if (!R || (!app && !api?.storage?.local)) return;
  const groups = R.preferenceGroups(!!app);
  const outside = new Set(['ownDuelView', 'adaptiveLayout', 'actionHistory', 'adaptiveConstructor', 'darkTextBoxes']);
  const cardText = new Set(['guideButton', 'effectText', 'effectOcg', 'effectColors', 'previewLinks', 'namePeek']);
  const shortcutSwitches = {
    ok: 'signalKeys', think: 'signalKeys', extra: 'zoneKeys', deck: 'zoneKeys', grave: 'zoneKeys', banished: 'zoneKeys',
    hand: 'zoneKeys', declare: 'cardKeys', target: 'cardKeys', sort: 'sortKey', peek: 'peekKey', wheel: 'drag'
  };
  const sections = new Map([
    ['Keyboard', []], ['Drag & drop', []], ['Card actions', []], ['Decks & card text', []], ['Replays', []],
    ['DuelingBook layout', []], ['Motion & effects', []], ['Sounds', []], ['Touch & phone', []], ['Site & startup', []]
  ]);
  const parents = new Map();
  for (const [group, items] of groups) {
    for (const row of items) {
      const [key, , , parent] = row;
      if (parent) parents.set(key, parent);
      if (outside.has(key) || (app && key === 'replayVideo')) continue;
      let section = group;
      if (cardText.has(key)) section = 'Decks & card text';
      else if (group === 'Keyboard & card actions') section = parent === 'shortcuts' || ['shortcuts', 'blockAutoFocus'].includes(key) ? 'Keyboard' : 'Card actions';
      else if (group === 'Replay & startup') section = key.startsWith('replay') ? 'Replays' : 'Site & startup';
      else if (group === 'Layout' || ['duelLayout', 'hideDeclarationChat', 'hideScreenshotButton'].includes(key)) section = 'DuelingBook layout';
      else if (group === 'Visuals') section = 'Motion & effects';
      sections.get(section).push(key === 'looks'
        ? [key, 'Custom table themes and sound packs', 'Enable the appearance editor for rebuilt duel tables.', parent]
        : row);
    }
  }
  let active, writes = Promise.resolve();
  const readApp = () => ({ ownDuelView: true, ...JSON.parse(app.getSettings() || '{}') });
  const read = async () => app ? readApp() : (await api.storage.local.get('settings')).settings;
  async function write(patch) {
    if (!app) {
      const result = await api.runtime.sendMessage({ type: 'SPELLSPEED_SETTINGS_WRITE', op: 'merge', patch });
      if (!result?.ok) throw Error(result?.conflict ? 'That key is already assigned.' : 'Could not save this setting.');
      return result.settings;
    }
    const stored = readApp();
    const merged = { ...stored, ...patch, keys: { ...stored.keys, ...patch.keys } };
    const normalized = R.settings(merged);
    if (patch.keys && Object.entries(patch.keys).some(([action, key]) => normalized.keys[action] !== key)) throw Error('That key is already assigned.');
    const next = { ...merged, ...normalized };
    app.setSettings(JSON.stringify(next));
    window.__dbetterApp?.settings(next);
    return next;
  }
  function node(tag, value) {
    const el = document.createElement(tag);
    if (value) el.textContent = value;
    return el;
  }
  function mount() {
    const host = document.getElementById(hostId);
    if (!host || active?.host === host) return;
    let root;
    try { root = host.attachShadow({ mode: 'closed' }); } catch { return; }
    let config, revision = 0, capturing;
    const current = () => active?.host === host && host.isConnected;
    const updates = [], searchable = [];
    const style = node('style', `
      :host{display:block;color-scheme:dark;font:inherit;color:inherit;min-width:0}
      *{box-sizing:border-box} input,select,textarea,button{font:inherit;color:inherit;accent-color:var(--ss-accent,#9ecbff)}
      .search,select,textarea,button{background:#1b2230;border:1px solid #576477;border-radius:6px;padding:.45em .65em}
      .search,textarea{width:100%}textarea{resize:vertical;min-height:4.5em}
      :focus-visible{outline:2px solid #9ecbff;outline-offset:2px}
      details{border-bottom:1px solid #ffffff25}summary{cursor:pointer;padding:.65em 0;font-weight:650}
      label,.key{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:.45em 0;min-width:0}
      label>span,.key>span{min-width:0;overflow-wrap:anywhere}small{display:block;font-size:.86em;font-weight:400;line-height:1.35;color:#abb8ca}
      input[type=checkbox]{width:1.1em;height:1.1em;flex:none} input[type=range]{width:clamp(68px,32%,150px)}
      .stack{display:block}.stack textarea{display:block;margin-top:.4em}.key button{min-width:3.4em}
      [aria-disabled=true]{opacity:.62}[hidden]{display:none!important}.status{margin:.35em 0;color:#b9c9dd;font-size:.88em}
    `);
    const search = node('input');
    search.type = 'search'; search.className = 'search'; search.placeholder = 'Find a setting';
    search.setAttribute('aria-label', search.placeholder);
    const status = node('div'); status.className = 'status'; status.setAttribute('role', 'status');
    root.append(style, search, status);
    function render(raw) {
      revision++;
      config = R.settings(raw);
      for (const update of updates) update();
    }
    async function refresh() {
      const before = revision;
      try { const raw = await read(); if (current() && revision === before) render(raw); }
      catch { if (current()) status.textContent = 'Could not read settings.'; }
    }
    function save(event, patch) {
      // Only a gesture on a control in this isolated, closed root can ask the extension to save.
      if (!event.isTrusted || !current() || !config) return;
      writes = writes.then(async () => {
        try { const raw = await write(patch); if (current()) { render(raw); status.textContent = 'Saved.'; } }
        catch (error) { if (current()) { await refresh(); status.textContent = error.message || 'Could not save this setting.'; } }
      });
    }
    function available(key) {
      for (let parent = key; parent; parent = parents.get(parent)) if (!config?.[parent]) return false;
      return !!config;
    }
    function row(box, title, description, control, parent, stack = false) {
      const label = node('label'), text = node('span', title);
      if (description) text.append(node('small', description));
      label.append(text, control);
      if (stack) label.className = 'stack';
      box.append(label);
      updates.push(() => { control.disabled = !available(parent); label.setAttribute('aria-disabled', String(control.disabled)); });
      control.disabled = true;
      return label;
    }
    function range(box, key, title, min, max, step, unit, parent) {
      const input = node('input'); input.type = 'range'; input.min = min; input.max = max; input.step = step;
      const label = row(box, title, '', input, parent);
      const output = node('output'); label.append(output);
      const update = () => { output.textContent = input.value + unit; };
      input.addEventListener('input', update);
      input.addEventListener('change', event => save(event, { [key]: input.valueAsNumber }));
      updates.push(() => { input.value = config[key]; update(); });
    }
    function shortcuts(box) {
      function capture(button) {
        capturing = button;
        host.toggleAttribute('data-capturing-shortcut', !!button);
      }
      for (const [action, title] of Object.entries(R.shortcutActions)) {
        const label = node('div'); label.className = 'key'; const button = node('button');
        button.type = 'button'; button.disabled = true;
        const update = () => {
          button.disabled = !config?.shortcuts || !config[shortcutSwitches[action]];
          button.textContent = capturing === button ? 'Press a key' : R.keyLabel(config.keys[action]);
          button.setAttribute('aria-label', title + ', ' + button.textContent);
        };
        label.append(node('span', title), button); box.append(label); updates.push(update);
        button.addEventListener('click', event => { if (event.isTrusted) { capture(button); update(); } });
        button.addEventListener('blur', () => { if (capturing === button) { capture(null); update(); } });
        button.addEventListener('keydown', event => {
          if (!event.isTrusted || capturing !== button || event.key === 'Tab') return;
          event.preventDefault(); event.stopPropagation();
          if (event.key === 'Escape') { capture(null); update(); return; }
          const key = event.key.toLowerCase();
          if (event.ctrlKey || event.altKey || event.metaKey || !R.validKey(key)) { status.textContent = 'Choose a single key.'; return; }
          if (Object.entries(config.keys).some(([other, value]) => other !== action && value === key)) { status.textContent = 'That key is already assigned.'; return; }
          capture(null); update(); save(event, { keys: { [action]: key } });
        });
      }
    }
    for (const [title, items] of sections) {
      const box = node('details'), summary = node('summary', title); box.append(summary); root.append(box);
      for (const [key, name, description, parent] of items) {
        const input = node('input'); input.type = 'checkbox';
        row(box, name, description, input, parent);
        updates.push(() => { input.checked = config[key]; });
        input.addEventListener('click', event => {
          const patch = { [key]: input.checked };
          if (input.checked && key === 'softEffects') patch.refinedEffects = false;
          if (input.checked && key === 'refinedEffects') patch.softEffects = false;
          save(event, patch);
        });
      }
      if (title === 'Keyboard') shortcuts(box);
      if (title === 'Sounds') range(box, 'vfxVolume', 'Effects volume', 0, 100, 1, '%');
      if (title === 'DuelingBook layout') range(box, 'boardSize', 'Board size', 60, 100, 5, '%', 'adaptiveLayout');
      if (title === 'Site & startup') range(box, 'keepAwakeMinutes', 'Keep the connection awake in a hidden tab', 0, 120, 1, ' min');
      if (title === 'Card actions') {
        const chat = node('textarea'); chat.rows = 4;
        row(box, 'Quick chat messages', 'One message per line, up to 8 messages of 40 characters.', chat, 'chatWheel', true);
        updates.push(() => { if (root.activeElement !== chat) chat.value = config.chatPresets.join('\n'); });
        chat.addEventListener('change', event => save(event, { chatPresets: R.chatList(chat.value.split(/\r?\n/)) }));
      }
      if (title === 'Motion & effects') {
        const select = node('select');
        for (const name of ['Lively', 'Comfort', 'Calm']) { const option = node('option', name); option.value = name.toLowerCase(); select.append(option); }
        row(box, 'Motion preset', '', select);
        updates.push(() => { select.value = config.motion; });
        select.addEventListener('change', event => { if (config) save(event, R.motionPatch(config, select.value)); });
      }
      searchable.push({ box, title: title.toLowerCase(), rows: Array.from(box.children).slice(1).map(el => [el, el.textContent.toLowerCase()]) });
    }
    let openBeforeSearch;
    search.addEventListener('input', () => {
      const query = search.value.trim().toLowerCase();
      if (query && !openBeforeSearch) openBeforeSearch = new Set(searchable.filter(({box}) => box.open).map(({box}) => box));
      let matches = 0;
      for (const {box, title, rows} of searchable) {
        for (const [el, description] of rows) el.hidden = !!query && !title.includes(query) && !description.includes(query);
        box.hidden = rows.every(([el]) => el.hidden);
        if (!box.hidden) matches++;
        if (query) box.open = !box.hidden;
        else if (openBeforeSearch) box.open = openBeforeSearch.has(box);
      }
      if (!query) openBeforeSearch = null;
      status.textContent = query && !matches ? 'No matching settings.' : '';
    });
    root.addEventListener('keydown', event => { if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation(); });
    active = { host, render, refresh };
    refresh();
  }
  // The page can request that controls be mounted. No data crosses this event boundary.
  document.addEventListener('dblite-mount-preferences', mount);
  if (app) window.addEventListener('message', event => {
    if (active?.host.isConnected && event.source === window && event.origin === location.origin && event.data?.type === 'DBLITE_SETTINGS') active.refresh();
  });
  else api.storage.onChanged?.addListener((changes, area) => {
    if (area === 'local' && active?.host.isConnected && changes.settings) active.render(changes.settings.newValue);
  });
})();
