/* DBETTER, GPL-3.0-only. Shared popup and options controller. */
// Loaded in <head> (player report 2026-11-26, "the dark flashes are really bad"): before the first paint, the theme these
// pages showed last goes on <html> (it was Night until the settings were read), and data-ssp-loading holds the page
// (hidden, no transitions: popup.css) until the switches show the saved settings. Never longer than a second.
try { const theme = localStorage.getItem('spellspeedTheme'); if (theme) document.documentElement.dataset.dbetterTheme = theme; } catch {}
document.documentElement.setAttribute('data-ssp-loading', '');
setTimeout(() => document.documentElement.removeAttribute('data-ssp-loading'), 1000);
(async () => {
  'use strict';
  // Nothing below may run in <head>: no body yet, and the Android settings page adds its chrome.* stand-in later.
  if (!document.body) await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, {once: true}));
  // Shown once styled in the final state; the flush keeps the switches from sliding to it.
  const shown = () => { void document.body.offsetWidth; document.documentElement.removeAttribute('data-ssp-loading'); };
  const api = globalThis.browser || chrome, full = document.body.classList.contains('options');
  const $ = id => document.getElementById(id);
  const groups = DBLiteRules.preferenceGroups(!!window.DBETTERApp), actions = DBLiteRules.shortcutActions;
  const rows = [], keyButtons = new Map(), modeButtons = new Map(), lookButtons = new Map(), soundButtons = new Map(), motionButtons = new Map(), layoutButtons = new Map();
  const normalizedTheme = value => DBLiteRules.settings(value).theme;
  const themes = ['night', 'classic', 'abyss', 'ember', 'dusk'];
  const catalogue = new Map(groups.flatMap(([, entries]) => entries).map(entry => [entry[0], entry]));
  // The full page: a few sections, each with what most players change first and the rest folded. An item is a setting, '@' a part
  // built below, '#' a part of the page, or a fold: [its title, its items].
  const sections = [
    ['look', 'Look & motion', ['ownDuelView', '@customize', '@theme', '@motion', 'darkTextBoxes',
      ['Animations, one by one', ['animations', 'cardMotion', 'lively', 'steadyMotion', 'softEffects', 'refinedEffects', 'declareGlow', 'hideSummonSpiral', 'fan', 'handHover', 'pileHover']],
      ['DuelingBook’s own duel screen', ['@layout', 'duelLayout', 'actionHistory', 'hideDeclarationChat', 'hideScreenshotButton', 'adaptiveLayout', 'adaptiveDock', 'hideZoomNotice', '#board-setting']],
      ['Beta', ['looks']]]],
    ['duels', 'Duels', ['contextMenu', 'drag', 'dropWheel', 'doubleClick', 'declare', 'declareEffects', 'chatWheel',
      ['Quick chat messages', ['#chat-settings']],
      ['More ways to drag', ['dragDefense', 'dragSet', 'normalSummon', 'dragReveal', 'dragAttack', 'clickDrop']],
      ['More in duels', ['doubleClickPiles', 'doubleClickSet', 'effectGuess', 'keepHandRevealed', 'quickActions', 'quickButtons', 'cardMacros']]]],
    ['sound', 'Sound', ['sounds', 'refinedSounds', '#volume-setting', 'volumeControl', '@ownsounds']],
    ['keys', 'Keyboard', ['shortcuts', '#key-settings', ['Turn keys on or off', ['signalKeys', 'zoneKeys', 'zoneKeysSend', 'cardKeys', 'sortKey', 'peekKey']], 'blockAutoFocus']],
    ['deck-builder', 'Decks & card text', ['effectText', 'effectOcg', 'effectColors', 'previewLinks', 'namePeek', 'adaptiveConstructor', 'guideButton', '@tools']],
    ['replays', 'Replays', ['replay', 'replayRewind', 'replayNotes', 'replaySpeed', 'replayVideo']],
    ['phone-touch', 'Phone & touch', ['touchControls', 'touchTapMenu', 'touchLayout']],
    ['help', 'Start-up & backup', ['skipIntro', 'autoRps', 'retryLogin', '@help', '#transfer', '@notes']]
  ];
  const el = (tag, className, text) => Object.assign(document.createElement(tag), {className: className || '', ...(text === undefined ? {} : {textContent: text})});
  const button = (text, id, handler) => {
    const node = el('button', '', text); node.type = 'button'; if (id) node.id = id;
    node.addEventListener('click', handler); return node;
  };
  const openGuide = item => {
    Promise.resolve(api.runtime.sendMessage({type: 'DBETTER_GUIDE_OPEN', ...(item ? {item} : {})})).catch(() => {});
    if (!full) window.close();
  };
  // Customize lives on the DuelingBook page (the duel view it changes is there); the background finds or opens its tab.
  const openCustomize = async () => {
    const answer = await Promise.resolve(api.runtime.sendMessage({type: 'DBETTER_CUSTOMIZE_OPEN'})).catch(() => null);
    if (!answer?.opened) { (full ? $('customize-status') : $('status')).textContent = answer?.reload ? 'Reload your DuelingBook tab: Customize opens there.' : 'Could not open it. Reload your DuelingBook tab, then use Customize in its duel view.'; return; }
    if (!full) window.close();
  };
  const openWelcome = hash => {
    Promise.resolve(api.tabs.create({url: api.runtime.getURL('welcome.html') + hash})).catch(() => {});
    if (!full) window.close();
  };
  function lookChooser() {
    const row = el('div', 'setting look-setting'), title = el('p', 'quick-title', 'Page colours');
    const choices = el('div', 'look-mode'); choices.setAttribute('role', 'radiogroup'); choices.setAttribute('aria-label', 'Look and theme');
    for (const [value, label, theme] of [['night', 'Night', 'night'], ['abyss', 'Abyss', 'abyss'], ['ember', 'Ember', 'ember'], ['dusk', 'Dusk', 'dusk'], ['light', 'Light', 'classic'], ['classic', 'Classic DuelingBook', 'classic']]) {
      const option = button(label, value === 'night' ? 'look-dbetter' : 'look-' + value, () => save(value === 'classic' ? DBLiteRules.lookPatch(config, 'classic') : {...DBLiteRules.lookPatch(config, 'dbetter'), theme}));
      option.className = 'theme-choice'; option.dataset.theme = theme; option.setAttribute('role', 'radio'); option.disabled = true;
      const swatch = el('span', 'theme-swatch'); swatch.dataset.dbetterTheme = theme; swatch.setAttribute('aria-hidden', 'true'); option.prepend(swatch);
      choices.append(option); lookButtons.set(value, option);
    }
    row.append(title, choices, el('small', '', 'Colours of DuelingBook’s own pages and of these settings. The Spellspeed duel view has its own, in Customize.'));
    if (!window.DBETTERApp && String(api.runtime?.getURL?.('') || '').startsWith('chrome-extension:')) {
      const more = el('p', 'theme-more'), link = el('a', '', 'DBuddy');
      link.href = 'https://chromewebstore.google.com/detail/fpehmkbiafgdeaheeehcbpgahmlkolac'; link.target = '_blank'; link.rel = 'noopener';
      more.append('More themes: ', link); row.append(more);
    }
    return row;
  }
  // Motion preset (user, 2026-11-18): Lively, Calm or (2026-11-19) Easy on the eyes; every switch it sets stays changeable afterwards.
  function motionChooser() {
    const row = el('div', 'setting look-setting'), title = el('p', 'quick-title', 'Motion');
    const choices = el('div', 'segmented'); choices.setAttribute('role', 'radiogroup'); choices.setAttribute('aria-label', 'Motion');
    for (const [value, label] of [['lively', 'Lively'], ['calm', 'Calm'], ['comfort', 'Easy on the eyes']]) {
      const option = button(label, 'motion-' + value, () => save(DBLiteRules.motionPatch(config, value)));
      option.setAttribute('role', 'radio'); option.disabled = true; choices.append(option); motionButtons.set(value, option);
    }
    row.append(title, choices);
    row.append(el('small', '', 'Calm: DuelingBook’s own card speed, no hover lifts, Mellow sounds. Easy on the eyes: Calm, the Dusk look and steady card moves. Every switch stays yours to change.'));
    return row;
  }
  // Duel layout (user, 2026-11-18): Spellspeed's or DuelingBook's own; every Spellspeed feature stays in both.
  function layoutChooser() {
    const row = el('div', 'setting look-setting'), title = el('p', 'quick-title', 'Original table controls');
    const choices = el('div', 'segmented'); choices.setAttribute('role', 'radiogroup'); choices.setAttribute('aria-label', 'Original table controls');
    for (const [value, label] of [['spellspeed', 'Spellspeed'], ['duelingbook', 'DuelingBook']]) {
      const option = button(label, 'layout-' + value, () => save(DBLiteRules.layoutPatch(config, value)));
      option.setAttribute('role', 'radio'); option.disabled = true; choices.append(option); layoutButtons.set(value, option);
    }
    row.append(title, choices, el('small', '', 'DuelingBook: its own profiles, phase buttons and life points. Everything else of Spellspeed stays.'));
    return row;
  }
  function cardActions() {
    const chooser = el('div', 'segmented'); chooser.setAttribute('role', 'radiogroup'); chooser.setAttribute('aria-label', 'Card actions');
    for (const [value, label] of [[true, 'Right-click'], [false, 'Hover']]) {
      const option = button(label, value ? 'menu-mode-right' : 'menu-mode-hover', () => save({contextMenu: value}));
      option.setAttribute('role', 'radio'); option.disabled = true; chooser.append(option); modeButtons.set(value, option);
    }
    return chooser;
  }
  function soundChooser() {
    const chooser = el('div', 'segmented'); chooser.setAttribute('role', 'radiogroup'); chooser.setAttribute('aria-label', 'Sound effects');
    for (const [value, label, patch] of [['native', 'DuelingBook', {refinedSounds: false, ownSounds: false}], ['refined', 'Refined', {refinedSounds: true, ownSounds: false}], ['expressive', 'Expressive', {ownSounds: true, ownMellow: false}], ['mellow', 'Mellow', {ownSounds: true, ownMellow: true}]]) {
      const option = button(label, 'sound-' + value, () => save(patch)); option.setAttribute('role', 'radio'); option.disabled = true; chooser.append(option); soundButtons.set(value, option);
    }
    return chooser;
  }
  function customizeRow(id, title, text, label) {
    const row = el('div', 'setting customize-row'), words = el('span', '', title); words.append(el('small', '', text));
    const open = button(label, id, openCustomize); open.className = 'go'; open.disabled = true; customizeButtons.push(open);
    row.append(words, open); return row;
  }
  const customizeButtons = [];
  let viewSwitch = null, quickVolume = null;
  if (!full) {
    const field = (label, control) => { const box = el('div', 'quick-field'); box.append(el('p', 'quick-title', label), control); return box; };
    const view = el('div', 'quick-view'), line = el('div', 'quick-line'), words = el('span', '', 'Rebuilt duel tables');
    words.append(el('small', '', 'Beta · reload DuelingBook after changing it'));
    viewSwitch = button('', 'quick-own-view', () => save({ownDuelView: !config.ownDuelView})); viewSwitch.className = 'switch'; viewSwitch.setAttribute('role', 'switch'); viewSwitch.setAttribute('aria-label', 'Spellspeed duel view'); viewSwitch.disabled = true;
    line.append(words, viewSwitch);
    const go = button('Customize', 'customize', openCustomize); go.className = 'go'; go.disabled = true; go.title = 'Duel screen and general navigation'; customizeButtons.push(go);
    view.append(line, go);
    // The Show level last chosen there.
    Promise.resolve(api.storage.local.get('showLevel')).then(saved => { const name = { calm: 'Calm', vivid: 'Vivid', full: 'Full show' }[['calm', 'vivid', 'full'].find(word => word === saved?.showLevel)]; if (name) go.textContent = `Customize \u00b7 ${name}`; }).catch(() => {});
    const looks = lookChooser(); looks.classList.add('quick-field');
    quickVolume = el('input'); quickVolume.id = 'quick-volume'; quickVolume.type = 'range'; quickVolume.min = 0; quickVolume.max = 100; quickVolume.disabled = true; quickVolume.setAttribute('aria-label', 'VFX volume');
    quickVolume.addEventListener('change', () => save({vfxVolume: Number(quickVolume.value)}));
    const sound = field('Sound effects', soundChooser()); const volume = el('label', 'quick-volume', 'Volume'); volume.append(quickVolume); sound.append(volume);
    $('quick').append(view, looks, motionChooser(), sound, field('Card actions', cardActions()));
    if (!window.DBETTERApp) {
      const row = el('div', 'actions whats-new-row');
      const news = button("What's new in this version", 'whats-new', () => { Promise.resolve(api.storage.local.remove?.('whatsNew')).catch(() => {}); openWelcome('#new'); });
      row.append(news); $('quick').append(row);
      Promise.resolve(api.storage.local.get('whatsNew')).then(saved => { news.classList.toggle('unseen', !!saved?.whatsNew); }).catch(() => {});
    }
  }
  try { const manifest = api.runtime.getManifest(); $('version').textContent = 'v' + (manifest.version_name || manifest.version); } catch {}
  let config, capturing, queue = Promise.resolve(), ready = false;
  const error = message => { $('error').textContent = message; };
  const sectionNodes = new Map(), searchExtras = [];
  const searchable = (row, search) => { searchExtras.push({row, search: search.toLowerCase()}); return row; };
  function settingRow(id, title, group) {
    if (id === 'replayVideo' && window.DBETTERApp) return;
    const [, label, description, parent] = catalogue.get(id);
    const row = el('label', parent ? 'setting sub-setting' : 'setting'); row.htmlFor = id;
    const text = el('span', '', label); text.append(el('small', '', description));
    const input = el('input'); input.id = id; input.type = 'checkbox'; input.disabled = true;
    row.append(text, input); group.append(row); rows.push({id, row, input, parent, search: `${title} ${label} ${description}`.toLowerCase()});
    input.addEventListener('change', () => {
      const patch = {[id]: input.checked};
      if (input.checked && id === 'softEffects') patch.refinedEffects = false;
      if (input.checked && id === 'refinedEffects') patch.softEffects = false;
      save(patch);
    }); return row;
  }
  // Parts that are not one switch.
  const parts = {
    '@theme': () => searchable(lookChooser(), 'look theme night abyss ember dusk light classic duelingbook eyes colours'),
    '@motion': () => searchable(motionChooser(), 'motion calm lively animation preset comfort eyes easy dusk fatigue strain'),
    '@layout': () => searchable(layoutChooser(), 'layout duel duelingbook profiles phase buttons action histories'),
    '@customize': () => window.DBETTERApp ? null : searchable(customizeRow('customize', 'Customize', 'Duel screen, general navigation, card effects and sounds. Make your own, or use a look someone shared.', 'Customize'), 'customize appearance look editor colours table zones lettering layout own sounds preset share duel view'),
    '@ownsounds': () => window.DBETTERApp ? null : searchable(customizeRow('customize-sounds', 'Your own sounds', 'Use your own files for the duel view’s sounds, in Customize.', 'Customize'), 'own sounds files upload custom sound editor customize'),
    '@tools': () => {
      if (window.DBETTERApp) return null;
      // The Guide's own entry sits here too, on the All settings page (users look under the deck builder, not under Start-up):
      // it stays after the in-page button hides itself at 15 of 15 or is switched off above.
      const tools = el('div', 'deck-tools'); tools.append(el('h2', '', 'Deck builder tools'), el('p', 'note', 'The Guide lists every tool with a checklist and a tour. Show me opens DuelingBook and points at one tool.'));
      const guideRow = el('div', 'actions'); guideRow.append(button('🧭 Open the guide', 'guide-open-deck', () => openGuide())); tools.append(guideRow);
      const grid = el('div', 'tool-grid');
      for (const [item, name] of [['access', 'Access · Starters · Ideas'], ['lab', 'Summon Lab'], ['describe', 'Describe'], ['odds', 'Opening odds'], ['siding', 'Siding patterns'], ['history', 'Deck history']]) {
        const tile = el('div', 'tool-tile'); const show = button('Show me', '', () => openGuide(item)); show.dataset.guideItem = item; show.setAttribute('aria-label', 'Show me ' + name);
        tile.append(el('span', '', name), show); grid.append(tile);
      }
      tools.append(grid); return searchable(tools, tools.textContent);
    },
    '@help': () => {
      const helpActions = el('div', 'actions tour-row');
      if (!window.DBETTERApp) helpActions.append(button('Open the guide', 'guide-open', () => openGuide()));
      const reset = button('Show tips again', 'tour-reset', () => save({tourSeen: [], tourOff: false})); reset.disabled = true; helpActions.append(reset);
      if (!window.DBETTERApp) helpActions.append(button('Setup page', 'welcome-open', () => openWelcome('')));
      helpActions.append(el('small', 'help-note', window.DBETTERApp ? 'A short tip the first time you reach each part.' : 'The welcome card and a short tip the first time you reach each part.'));
      return searchable(helpActions, 'help guide show tips again setup page');
    },
    '@notes': () => { const box = el('div', 'notes'); for (const note of [...document.querySelectorAll('main > p.note')]) box.append(note); return searchable(box, box.textContent); }
  };
  const EXTRA = {'#key-settings': 'keyboard shortcuts remap', '#board-setting': 'board size scale smaller larger layout', '#volume-setting': 'vfx volume sound loudness 0-100', '#chat-settings': 'chat quick messages presets wheel', '#transfer': 'help backup reset defaults export import json preferences'};
  function addItem(item, title, group) {
    if (Array.isArray(item)) {
      const fold = el('details', 'fold'); fold.append(el('summary', '', item[0])); group.append(fold);
      for (const inner of item[1]) addItem(inner, title, fold);
      return;
    }
    if (item[0] === '@') { const node = parts[item](); if (node) group.append(node); return; }
    if (item[0] === '#') { group.append(searchable($(item.slice(1)), EXTRA[item])); return; }
    if (item !== 'contextMenu' && item !== 'refinedSounds') { settingRow(item, title, group); return; }
    const sound = item === 'refinedSounds', row = el('div', sound ? 'setting sound-setting' : 'setting'), words = el('span', '', sound ? 'Sound effects' : 'Card actions');
    words.append(el('small', '', sound ? 'Expressive and Mellow are Spellspeed’s own.' : catalogue.get(item)[2])); row.append(words);
    for (const key of sound ? ['refinedSounds', 'ownSounds', 'ownMellow'] : ['contextMenu']) {
      const input = el('input'); input.type = 'checkbox'; input.id = key; input.hidden = true; row.append(input);
      rows.push({id: key, row, input, parent: sound ? 'sounds' : undefined, search: `${title} ${row.textContent}${sound ? ' refined expressive mellow' : ''} ${catalogue.get(key)[1]} ${catalogue.get(key)[2]}`.toLowerCase()});
    }
    row.append(sound ? soundChooser() : cardActions()); group.append(row);
  }
  const flat = items => items.flatMap(item => Array.isArray(item) ? flat(item[1]) : item);
  for (const [slug, title, items] of sections) {
    const group = el('section', full ? 'settings-category' : 'search-results'); group.id = 'section-' + slug; sectionNodes.set(slug, group);
    if (full) {
      const heading = el('div', 'section-heading'); heading.append(el('h2', '', title)); group.append(heading);
      const link = el('a', '', title); link.href = '#' + group.id;
      link.addEventListener('click', event => {
        event.preventDefault();
        if ($('search').value) { $('search').value = ''; filterSettings(); }
        setCurrent(group); document.documentElement.scrollTop = 0; try { history.replaceState(null, '', link.hash); } catch {}
      });
      $('section-menu').append(link); $('categories').append(group);
      for (const item of items) addItem(item, title, group);
      if (slug === 'look') group.append(Object.assign(el('p', 'note'), {id: 'customize-status'}));
    } else {
      for (const id of flat(items)) if (catalogue.has(id)) settingRow(id, title, group);
      if (slug === 'sound') for (const id of ['ownSounds', 'ownMellow']) settingRow(id, title, group);
      $('categories').append(group);
    }
  }
  // One section at a time; while searching, every section with a match.
  function setCurrent(section) {
    for (const node of sectionNodes.values()) node.classList.toggle('current', node === section);
    for (const link of $('section-menu').querySelectorAll('a')) {
      const current = link.hash === '#' + section.id; link.classList.toggle('current', current);
      if (current) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current');
    }
  }
  if (full) setCurrent([...sectionNodes.values()].find(node => '#' + node.id === location.hash) || sectionNodes.get('look'));
  // Quick chat messages (full settings page): eight short fields, saved as they change.
  const chatInputs = [];
  if (full && $('chat-settings')) {
    for (let i = 0; i < 8; i++) {
      const input = document.createElement('input'); input.type = 'text'; input.maxLength = 40; input.disabled = true;
      input.setAttribute('aria-label', `Quick chat message ${i + 1}`); input.placeholder = `Message ${i + 1}`;
      input.addEventListener('change', () => save({ chatPresets: chatInputs.map(node => node.value) }));
      chatInputs.push(input); $('chat-messages').append(input);
    }
    $('chat-reset').addEventListener('click', () => save({ chatPresets: [...DBLiteRules.defaultChat] }));
  }
  function render() {
    document.documentElement.dataset.dbetterTheme = config.theme;
    try { localStorage.setItem('spellspeedTheme', config.theme); } catch {}
    chatInputs.forEach((input, i) => { if (document.activeElement !== input) input.value = config.chatPresets[i] || ''; input.disabled = !ready; });
    const selectedLook = config.look === 'classic' ? 'classic' : config.theme === 'classic' ? 'light' : config.theme;
    for (const [value, option] of lookButtons) { option.setAttribute('aria-checked', String(selectedLook === value)); option.disabled = !ready; }
    for (const [value, option] of motionButtons) { option.setAttribute('aria-checked', String(config.motion === value)); option.disabled = !ready; }
    const layout = DBLiteRules.layoutOf(config);
    for (const [value, option] of layoutButtons) { option.setAttribute('aria-checked', String(layout === value)); option.disabled = !ready; }
    if ($('tour-reset')) $('tour-reset').disabled = !ready;
    if ($('guide-count')) { $('guide-count').textContent = `🧭 Guide · ${config.guideDone.length} of ${DBLiteRules.guideIds.length} features tried`; $('guide-progress').value = config.guideDone.length; }
    if ($('guide-button-toggle')) {
      const allTried = config.guideDone.length >= DBLiteRules.guideIds.length, toggle = $('guide-button-toggle');
      toggle.hidden = allTried; toggle.disabled = !ready; toggle.textContent = config.guideButton ? 'Hide the button' : 'Show the button';
      toggle.title = 'The 🧭 Guide button above Solo in the deck builder';
    }
    const sound = config.ownSounds ? config.ownMellow ? 'mellow' : 'expressive' : config.refinedSounds ? 'refined' : 'native';
    for (const [value, option] of soundButtons) { option.setAttribute('aria-checked', String(sound === value)); option.disabled = !ready || !config.sounds; }
    for (const [value, option] of modeButtons) { option.setAttribute('aria-checked', String(config.contextMenu === value)); option.disabled = !ready; }
    for (const open of customizeButtons) open.disabled = !ready;
    if (viewSwitch) { viewSwitch.setAttribute('aria-checked', String(config.ownDuelView)); viewSwitch.disabled = !ready; }
    if (quickVolume) { if (document.activeElement !== quickVolume) quickVolume.value = config.vfxVolume; quickVolume.disabled = !ready; }
    for (const {id, row, input, parent} of rows) {
      input.checked = config[id]; input.disabled = !ready || !!parent && !config[parent];
      row.classList.toggle('disabled', !!parent && !config[parent]);
    }
    for (const [action, button] of keyButtons) {
      button.textContent = action === capturing ? 'Press a key…' : DBLiteRules.keyLabel(config.keys[action]);
      const sub = ['ok','think'].includes(action) ? 'signalKeys' : ['declare','target'].includes(action) ? 'cardKeys' : action === 'sort' ? 'sortKey' : action === 'peek' ? 'peekKey' : action === 'wheel' ? 'drag' : 'zoneKeys';
      button.disabled = !ready || !config.shortcuts || !config[sub];
    }
    if (full) {
      $('vfxVolume').value = config.vfxVolume; $('volume-value').textContent = `${config.vfxVolume}%`;
      $('boardSize').value = config.boardSize; $('board-value').textContent = `${config.boardSize}%`; $('boardSize').disabled = !config.adaptiveLayout;
    }
    const hints = Object.entries(actions).map(([action, label]) => `${DBLiteRules.keyLabel(config.keys[action])}: ${label}`).join(' · ');
    // The full page lists the keys just below; the menu's search shows them here.
    if (!full) $('shortcuts').closest('label').querySelector('small').textContent = hints;
  }
  // Serialize read/merge/write patches so rapid edits preserve other controls,
  // remappings and changes made by the page's volume slider or another panel.
  function save(patch, replace = false) {
    const operation = async () => {
      try {
        // The background writes it (one writer for every tab and this menu: Codex audit #8); here only where none answers.
        const answer = await Promise.resolve(api.runtime?.sendMessage?.({ type: 'SPELLSPEED_SETTINGS_WRITE', op: 'merge', patch, replace })).catch(() => undefined);
        if (answer?.conflict) { error('Shortcut conflicts with a current key. Choose another key.'); return false; }
        if (answer?.ok && answer.settings) { config = DBLiteRules.settings(answer.settings); render(); $('status').textContent = 'Saved.'; return true; }
        const current = await api.storage.local.get('settings');
        const merged = replace ? patch : {...current.settings, ...patch, keys: {...current.settings?.keys, ...patch.keys}};
        const settings = DBLiteRules.settings(merged);
        if (patch.keys && Object.entries(patch.keys).some(([action, key]) => settings.keys[action] !== key.toLowerCase())) { error('Shortcut conflicts with a current key. Choose another key.'); return false; }
        await api.storage.local.set({settings}); config = settings; render();
        $('status').textContent = 'Saved.';
        return true;
      } catch { $('status').textContent = 'Could not save settings. Please reopen this panel.'; return false; }
    };
    queue = queue.then(operation); return queue;
  }
  let searching = false;
  function filterSettings() {
    const query = $('search').value.trim().toLowerCase(); let any = false;
    const uniqueRows = new Set(rows.map(item => item.row));
    for (const row of uniqueRows) { row.hidden = !full && !query || !rows.some(item => item.row === row && item.search.includes(query)); if (!row.hidden) any = true; }
    for (const {row, search} of searchExtras) { row.hidden = !search.includes(query); }
    for (const button of keyButtons.values()) {
      const row = button.closest('.key-row'); row.hidden = !row.textContent.toLowerCase().includes(query) && !'keyboard shortcuts remap'.includes(query);
    }
    if (full) {
      $('key-settings').hidden = document.body.classList.contains('touch') || ![...keyButtons.values()].some(button => !button.closest('.key-row').hidden);
      for (const fold of document.querySelectorAll('.fold')) {
        fold.hidden = ![...fold.children].some(child => child.tagName !== 'SUMMARY' && !child.hidden);
        if (query) fold.open = !fold.hidden; else if (searching) fold.open = false;
      }
      searching = !!query; $('categories').classList.toggle('searching', searching);
      for (const section of sectionNodes.values()) {
        section.hidden = ![...section.children].some(child => !child.classList.contains('section-heading') && child.id !== 'customize-status' && !child.hidden);
        const link = $('section-menu').querySelector(`[href="#${section.id}"]`); link.hidden = section.hidden;
        if (!section.hidden) any = true;
      }
    } else { $('categories').hidden = !query; $('quick').hidden = !!query; }
    $('empty').hidden = !query || any;
  }
  $('search').addEventListener('input', filterSettings);
  $('all-settings')?.addEventListener('click', () => api.runtime.openOptionsPage());
  if (full) {
    $('key-settings').hidden = $('transfer').hidden = false;
    if ($('chat-settings')) $('chat-settings').hidden = false;
    // Touch screens (the Android app, tablets): no keyboard section, larger controls.
    if (window.matchMedia?.('(pointer: coarse)').matches) { document.body.classList.add('touch'); $('key-settings').hidden = true; }
    for (const [action, label] of Object.entries(actions)) {
      const row = document.createElement('div'); row.className = 'key-row';
      const text = document.createElement('span'); text.textContent = label;
      const button = document.createElement('button'); button.type = 'button'; button.disabled = true; button.dataset.action = action; button.setAttribute('aria-label', `Remap ${label}`);
      button.addEventListener('click', () => { capturing = action; error(''); render(); });
      row.append(text, button); $('key-bindings').append(row); keyButtons.set(action, button);
    }
    document.addEventListener('keydown', event => {
      if (!capturing) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (event.key === 'Escape') { capturing = null; error(''); render(); return; }
      if (event.repeat) return;
      const key = event.key.toLowerCase();
      if (!DBLiteRules.validKey(event.key) || event.ctrlKey || event.altKey || event.metaKey) { error('Choose a character, navigation or function key without modifiers.'); return; }
      const conflict = Object.keys(config.keys).find(action => action !== capturing && config.keys[action] === key);
      if (conflict) { error(`${DBLiteRules.keyLabel(key)} is already used by ${actions[conflict]}.`); return; }
      const action = capturing; capturing = null; error(''); save({keys: {[action]: key}});
    }, true);
    $('vfxVolume').addEventListener('input', () => save({vfxVolume: Number($('vfxVolume').value)}));
    $('boardSize').addEventListener('input', () => { $('board-value').textContent = `${$('boardSize').value}%`; });
    $('boardSize').addEventListener('change', () => save({boardSize: Number($('boardSize').value)}));
    $('reset').addEventListener('click', () => { $('reset-confirm').hidden = false; $('reset-yes').focus(); });
    $('reset-no').addEventListener('click', () => { $('reset-confirm').hidden = true; $('reset').focus(); });
    $('reset-yes').addEventListener('click', async () => { if (await save({}, true)) { $('reset-confirm').hidden = true; error(''); $('reset').focus(); } });
    $('export').addEventListener('click', async () => {
      await queue;
      try {
        const saved = await api.storage.local.get('settings');
        const blob = new Blob([JSON.stringify(DBLiteRules.settings(saved.settings), null, 2)], {type: 'application/json'});
        const url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = 'dbetter-settings.json'; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        $('status').textContent = 'Exported settings';
      } catch { error('Could not export settings.'); }
    });
    $('import').addEventListener('change', async () => {
      const file = $('import').files[0]; if (!file) return;
      try {
        if (file.size > 1024 * 1024) throw Error('Choose a settings JSON file under 1 MB.');
        const raw = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsText(file); });
        const value = JSON.parse(raw);
        if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.keys(value).some(key => Object.hasOwn(DBLiteRules.defaults, key) || ['keys','vfxVolume','boardSize','theme','nightMode'].includes(key))) throw Error('Expected a Spellspeed settings object.');
        if (Object.entries(value).some(([key, val]) => Object.hasOwn(DBLiteRules.defaults, key) && typeof val !== 'boolean') || value.vfxVolume !== undefined && (!Number.isFinite(value.vfxVolume) || value.vfxVolume < 0 || value.vfxVolume > 100)) throw Error('Invalid setting value.');
        if (Object.hasOwn(value, 'nightMode') && typeof value.nightMode !== 'boolean') throw Error('Invalid legacy theme.');
        if (value.theme === 'mist') value.theme = 'classic';
        if (value.theme !== undefined && !themes.includes(value.theme)) throw Error('Invalid theme.');
        if (!Object.hasOwn(value, 'theme') && Object.hasOwn(value, 'nightMode')) value.theme = normalizedTheme(value);
        if (value.keys !== undefined && (!value.keys || typeof value.keys !== 'object' || Array.isArray(value.keys))) throw Error('Invalid shortcuts object.');
        const normalized = DBLiteRules.settings(value);
        if (value.keys && Object.entries(value.keys).some(([action, key]) => !Object.hasOwn(DBLiteRules.defaultKeys, action) || !DBLiteRules.validKey(key) || normalized.keys[action] !== key.toLowerCase())) throw Error('Invalid or conflicting shortcut keys.');
        // Import is a patch: omitted settings keep their current stored values.
        const patch = Object.fromEntries(Object.entries(value).filter(([key]) => Object.hasOwn(normalized, key)));
        const current = await api.storage.local.get('settings');
        const candidate = DBLiteRules.settings({...current.settings, ...patch, keys: {...current.settings?.keys, ...patch.keys}});
        if (patch.keys && Object.entries(patch.keys).some(([action, key]) => candidate.keys[action] !== key.toLowerCase())) throw Error('Imported shortcut conflicts with a current key.');
        if (await save(patch)) { error(''); $('status').textContent = 'Imported settings · changes apply to open tabs'; }
      } catch (cause) { error(cause instanceof SyntaxError ? 'Invalid JSON file.' : cause.message || 'Could not read settings file.'); }
      $('import').value = '';
    });
  }
  filterSettings();
  try {
    const saved = await api.storage.local.get('settings'); config = DBLiteRules.settings(saved.settings); ready = true; render(); shown();
    $('status').textContent = full ? 'Changes save by themselves and apply to open tabs.' : '';
    api.storage.onChanged?.addListener((changes, area) => { if (area === 'local' && changes.settings) { config = DBLiteRules.settings(changes.settings.newValue); capturing = null; render(); } });
  } catch { $('status').textContent = 'Could not load settings. Please reopen this panel.'; shown(); }
})();
