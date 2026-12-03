/* Spellspeed, GPL-3.0-only. Shared screen preferences for the original client and both rebuilt tables. */
(() => {
  'use strict';
  if (window.DBLiteScreens) return;
  const R = window.DBLiteRules;
  let config = R.settings(JSON.parse(document.currentScript?.dataset.settings || '{}'));
  const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const write = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
  const save = data => {
    const patch = R.quickPatch(config, data);
    if (!patch) return;
    config = R.settings({ ...config, ...patch });
    window.postMessage({ type: 'DBLITE_QUICK', ...data }, location.origin);
  };
  const pages = () => {
    const value = read('dblite-app-off');
    return value === '0' || (value !== '1' && config.ownDuelView) ? 'spellspeed' : 'db';
  };
  const duel = () => config.ownDuelView ? (read('dblite-own-layout') === 'db' ? 'db' : 'spellspeed') : 'original';
  function setPages(value) {
    write('dblite-app-off', value === 'db' ? '1' : '0');
    window.DBLiteApp?.setPages?.(value);
  }
  function setDuel(value) {
    // Older installations derived the pages from the duel preference. Preserve the pages when changing just the duel.
    if (read('dblite-app-off') == null) setPages(pages());
    if (value !== 'original') {
      write('dblite-own-layout', value === 'db' ? 'db' : '');
      window.DBLiteDbLayout?.choose(value === 'db' ? 'db' : '');
    }
    save({ duelScreen: value });
    if (value === 'original') {
      window.DBLiteOwnDuel?.hide();
      if (!standalone && active) {
        window.DBLiteAppearance?.dismiss();
        open('duel');
      }
    }
    else {
      window.DBLiteOwnDuel?.show();
      // Spellspeed <-> DuelingBook (rebuilt) changes no stored setting, so no DBLITE_SETTINGS redraws Customize: its rows that depend on
      // the table (Duel animation style's Classic is kept per table) are drawn again here (phone QA 2026-12-02: Classic left showing).
      window.DBLiteAppearance?.redraw?.();
    }
  }
  function elem(tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }
  function styles() {
    if (document.getElementById('sp-screen-style')) return;
    const style = elem('style'); style.id = 'sp-screen-style';
    style.textContent = `
      .sp-screens{color:inherit;font:inherit;display:grid;gap:7px;min-width:0}
      .sp-screens .sp-sections{display:flex;gap:3px;background:#0e1426;border-radius:6px;padding:3px}
      .sp-screens .sp-sections button,.sp-screen-dialog>button{cursor:pointer;font:600 12px/1.25 system-ui;color:#d9e2f5;border:0;border-radius:4px;padding:7px 4px;background:transparent}
      .sp-screens .sp-sections button{flex:1}
      .sp-screens .sp-sections button[aria-pressed=true]{background:#334566;color:white}
      .sp-screens section{display:grid;gap:7px}
      .sp-screens [hidden],.dblite-appearance:is([data-section=navigation],[data-section=preferences]) :is(.sp-quick,.body,.sp-share),.dblite-appearance[data-original=true] :is(.sp-quick,.body,.sp-share){display:none!important}
      .sp-screens label{display:grid;gap:3px;font:600 12px/1.25 system-ui}
      .sp-screens select{width:100%;min-width:0;padding:4px;background:#17223c;color:#f0f3ff;border:1px solid #536280;border-radius:4px;font:13px system-ui}
      .sp-screens .sp-screen-toggle{display:flex;align-items:center;gap:6px;cursor:pointer}
      .sp-screens input[type=checkbox]{position:static;width:15px;height:15px;margin:0}
      .sp-screens .sp-all-settings{justify-self:start;padding:0;border:0;background:transparent;color:inherit;font:12px system-ui;text-decoration:underline;cursor:pointer}
      .sp-screens p{margin:0;color:#b9c5db;font:12px/1.35 system-ui}
      .dblite-appearance>.sp-screens{padding:7px 10px;overflow:auto;flex:none;max-height:55%}
      .dblite-appearance[data-section=preferences]>.sp-screens{flex:1;min-height:0;max-height:none;align-content:start}
      #dblite-original-customize{position:absolute;left:4px;top:3px;z-index:45;border:1px solid #536280;border-radius:4px;padding:3px 6px;background:#172039;color:white;font:600 10px/1.3 system-ui;cursor:pointer}
      html.dblite-own-on #dblite-original-customize,html:has(#dblite-original-customize) .dblite-own-toggle{display:none!important}
      .sp-screen-dialog{position:fixed;top:max(8px,2vh);left:8px;z-index:2147483645;width:min(320px,calc(100vw - 16px));max-height:92vh;overflow:auto;box-sizing:border-box;padding:12px;color:#edf2ff;background:#172039;border:1px solid #536280;border-radius:9px;box-shadow:0 10px 28px #0008;font:14px system-ui}
      .sp-screen-dialog h3{margin:0 0 9px;font:600 16px system-ui}
      .sp-screen-dialog>button{margin-top:8px;background:#334566;padding:6px 12px}
      .sp-screens :focus-visible,.sp-screen-dialog>button:focus-visible{outline:2px solid #ffca64;outline-offset:1px}
      /* Inside Customize the block takes the panel's own look (looks.js tokens, user 2026-12-02: "follow the theme"): the section
         switch as its two-way choices (.sp-seg), the select as its selects, the panel's font. */
      .dblite-appearance .sp-screens :is(.sp-sections button,label,select,p,.sp-all-settings){font-family:inherit}
      .dblite-appearance .sp-screens .sp-sections{gap:0;padding:0;background:none;border:1px solid var(--ll);border-radius:4px;overflow:hidden}
      .dblite-appearance .sp-screens .sp-sections button{padding:5px 4px;border-radius:0;color:inherit}
      .dblite-appearance .sp-screens .sp-sections button+button{border-left:1px solid var(--ll)}
      .dblite-appearance .sp-screens .sp-sections button[aria-pressed=true]{background:var(--la);color:#111}
      .dblite-appearance .sp-screens select{padding:2px 6px;background:var(--lg);color:var(--li);border-color:var(--ll);border-radius:3px;font-size:13px}
      .dblite-appearance .sp-screens p{color:var(--ld)}
      .dblite-appearance .sp-screens :focus-visible{outline-color:var(--la)}
    `;
    document.head.append(style);
  }
  let active = null, standalone = null, opener = null;
  function mount(panel, initial = 'duel') {
    styles();
    const box = elem('div'), sections = elem('div'), table = elem('section'), navigation = elem('section');
    box.className = 'sp-screens'; sections.className = 'sp-sections';
    sections.setAttribute('role','group'); sections.setAttribute('aria-label','Customize sections');
    box.append(sections, table, navigation);
    const controls = [];
    function select(parent, text, options, get, set) {
      const label = elem('label', text), input = elem('select');
      input.setAttribute('aria-label', text);
      for (const [value, name] of options) input.add(new Option(name, value));
      input.addEventListener('change', () => { set(input.value); refresh(); });
      label.append(input); parent.append(label); controls.push(() => { input.value = get(); });
      return input;
    }
    select(table, 'Duel table', [['spellspeed','Spellspeed'],['db','DuelingBook (rebuilt)'],['original','Previous Spellspeed']], duel, setDuel);
    const desc = elem('p'); table.append(desc);
    const nativeOptions = elem('section'); table.append(nativeOptions);
    const native = select(nativeOptions, 'Original table controls', [['duelingbook','DuelingBook controls'],['spellspeed','Spellspeed controls'],['mixed','Custom']], () => R.layoutOf(config) || 'mixed', value => save({ originalLayout: value }));
    native.options[2].disabled = true;
    function toggle(parent, text, key) {
      const label = elem('label'), input = elem('input'); input.type = 'checkbox'; label.className = 'sp-screen-toggle';
      label.append(input, document.createTextNode(text)); parent.append(label);
      input.addEventListener('change', () => { save({ [key]: input.checked }); refresh(); });
      controls.push(() => { input.checked = config[key]; });
    }
    toggle(nativeOptions, 'Adapt board to window', 'adaptiveLayout');
    toggle(nativeOptions, 'Show action history', 'actionHistory');
    select(navigation, 'Page layout', [['spellspeed','Spellspeed'],['db','DuelingBook']], pages, setPages);
    navigation.append(elem('p','Applies to the lobby, Deck Constructor and other pages.'));
    select(navigation, 'Page colours', [['night','Night'],['abyss','Abyss'],['ember','Ember'],['dusk','Dusk'],['classic','Light']], () => config.theme, theme => save({ pageTheme: theme }));
    toggle(navigation, 'Adapt Deck Constructor to window', 'adaptiveConstructor');
    toggle(navigation, 'Dark text boxes', 'darkTextBoxes');
    const more = elem('button', 'All extension settings…'); more.type = 'button'; more.className = 'sp-all-settings';
    const preferences = elem('section'), back = elem('button','Back'), host = elem('div');
    const data = elem('button','Backup & data…');
    host.id = 'dblite-inline-preferences';
    back.type = data.type = 'button'; back.className = data.className = 'sp-all-settings';
    let previous = 'duel', section = ['navigation','preferences'].includes(initial) ? initial : 'duel';
    more.onclick = () => { previous = section; show('preferences'); back.focus(); };
    back.onclick = () => { show(previous); more.focus(); };
    data.onclick = () => window.postMessage({ type: 'DBLITE_OPEN_OPTIONS' }, location.origin);
    preferences.append(back,host,data); box.append(more,preferences);
    const tabs = [['duel','Duel screen'],['navigation','General navigation']].map(([id,name]) => {
      const b = elem('button',name); b.type = 'button'; b.onclick = () => show(id); sections.append(b); return [id,b];
    });
    function refresh() {
      for (const sync of controls) sync();
      const mode = duel();
      preferences.hidden = section !== 'preferences'; sections.hidden = more.hidden = !preferences.hidden;
      table.hidden = section !== 'duel'; navigation.hidden = section !== 'navigation';
      panel.dataset.section = section; panel.dataset.original = String(mode === 'original');
      for (const [id,b] of tabs) b.setAttribute('aria-pressed',String(section === id));
      nativeOptions.hidden = mode !== 'original';
      desc.textContent = mode === 'original' ? 'DuelingBook’s own duel screen with Spellspeed’s tools, as before 0.9.5.' :
        mode === 'db' ? 'Spellspeed runs the duel and replay with DuelingBook’s board and controls.' : 'Spellspeed runs the duel and replay on its own table.';
      if (mode !== 'original' && !window.DBLiteOwnDuel && standalone) desc.textContent += ' Loading the table…';
    }
    function show(id) {
      section = id; refresh();
      if (section === 'preferences') queueMicrotask(() => {
        if (host.isConnected) document.dispatchEvent(new Event('dblite-mount-preferences'));
      });
    }
    active = { box, refresh, show, back }; show(section); return box;
  }
  function close() {
    if (!standalone) return;
    standalone.remove(); standalone = null; active = null; opener?.focus?.({preventScroll:true}); opener = null;
  }
  function open(section = 'duel') {
    if (active?.box.isConnected) { active.show(section); return true; }
    if (duel() !== 'original' && window.DBLiteAppearance?.on() && window.DBLiteAppearance.show(section)) return true;
    opener = document.activeElement;
    standalone = elem('div'); standalone.className='sp-screen-dialog'; standalone.setAttribute('role','dialog'); standalone.setAttribute('aria-label','Customize');
    const done = elem('button','Close'); done.type='button'; done.onclick=close;
    standalone.append(elem('h3','Customize'),mount(standalone,section),done); document.body.append(standalone);
    standalone.querySelector('button').focus(); return true;
  }
  addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.target?.matches?.('#dblite-inline-preferences[data-capturing-shortcut]')) return;
    if (active?.box.isConnected && !active.back.parentElement.hidden) {
      e.preventDefault(); e.stopImmediatePropagation(); active.back.click();
    } else if (standalone) { e.preventDefault(); close(); }
  },true);
  // Android's Back key (MainActivity asks the page first), as Escape: out of All extension settings, or the dialog closed.
  addEventListener('spellspeed-back', e => {
    if (e.defaultPrevented) return;
    if (active?.box.isConnected && !active.back.parentElement.hidden) { e.preventDefault(); active.back.click(); }
    else if (standalone) { e.preventDefault(); close(); }
  });
  addEventListener('storage', () => active?.box.isConnected && active.refresh());
  addEventListener('message', e => {
    if (e.source !== window) return;
    if (e.data?.type === 'DBLITE_CUSTOMIZE_OPEN') open();
    if (e.data?.type === 'DBLITE_SETTINGS') config = R.settings(e.data.settings || {});
    else if (e.data?.type !== 'DBLITE_SCREENS_READY') return;
    if (active?.box.isConnected) active.refresh();
    if (standalone && duel() !== 'original' && window.DBLiteOwnDuel && window.DBLiteAppearance?.on()) {
      // The settings event also enables the table and attaches its appearance controls.
      const section = standalone.dataset.section;
      queueMicrotask(() => {
        if (standalone && window.DBLiteAppearance?.on() && window.DBLiteAppearance.show(section)) {
          standalone.remove(); standalone = null; opener = null;
        }
      });
    }
  });
  function nativeEntry() {
    const frame = document.getElementById('duel');
    if (!frame) return false;
    if (!frame.querySelector('#dblite-original-customize')) {
      const button = elem('button','Customize');
      button.type = 'button'; button.id = 'dblite-original-customize';
      button.onclick = () => open('duel'); styles(); frame.append(button);
    }
    return true;
  }
  if (!nativeEntry()) {
    const frames = new MutationObserver(() => { if (nativeEntry()) frames.disconnect(); });
    frames.observe(document.body,{childList:true,subtree:true});
  }
  window.DBLiteScreens = { show: open, mount, pages };
})();
