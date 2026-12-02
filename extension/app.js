// Spellspeed's own screens around the duel. They follow ownDuelView until the player chooses a page view.
// One shell for every DuelingBook screen: a bar with the places, a people and messages column, dialogs.
// DuelingBook stays underneath as the engine: every action presses its own buttons or calls its own functions.
// Screens drawn here: Duel Room, Home, lists. The Deck Constructor keeps DuelingBook's own nodes (Spellspeed's
// deck builder is bound to them) and is laid out and coloured by CSS. Anything else is DuelingBook's screen, restyled.
// Design and the table of screens: docs/spellspeed-app-screens.md. Every class starts with sa- (DuelingBook's own
// stylesheet catches plain names), and the Night theme's !important rules are answered with !important.
/* Spellspeed, GPL-3.0-only. */
(() => {
  'use strict';
  const doc = document, root = doc.documentElement;
  const script = doc.currentScript;
  let config = {};
  try { config = JSON.parse(script?.dataset.settings || '{}'); } catch {}
  if (window.DBLiteApp) return;
  const list = value => Array.isArray(value) ? value : [];
  const warn = error => console.warn('Spellspeed:', error?.message || error);
  const one = (sel, from = doc) => from.querySelector(sel), all = (sel, from = doc) => [...from.querySelectorAll(sel)];
  const $q = node => typeof window.$ === 'function' ? window.$(node) : null;
  const data = (node, key) => { try { return $q(node)?.data(key); } catch { return undefined; } };
  const call = (name, ...args) => { try { if (typeof window[name] === 'function') { window[name](...args); return true; } } catch (error) { warn(error); } return false; };
  const label = () => typeof window.currentLabel === 'string' ? window.currentLabel : '';
  const shown = node => { if (!node) return false; for (let n = node, i = 0; n && n.nodeType === 1 && i < 6; n = n.parentElement, i++) if (getComputedStyle(n).display === 'none') return false; return true; };
  const displayed = node => !!node && getComputedStyle(node).display !== 'none';
  const usable = node => !!node && !node.disabled && !node.classList.contains('disabled') && !node.classList.contains('is_disabled');
  // DuelingBook's loading cover: while it blocks the page, nothing of DuelingBook's is pressed from here either (its dialogs excepted).
  const locked = () => { const dim = doc.getElementById('dim'); return displayed(dim) && getComputedStyle(dim).pointerEvents !== 'none'; };
  const BOXES = '#msg,#link,#confirm,#confirm2,#input,#combo';
  const press = node => { const n = node?.[0] || node; if (!n || locked() && !n.closest(BOXES)) return false; try { if ($q(n)) $q(n).trigger('click'); else n.click(); } catch (error) { warn(error); return false; } soon(); return true; };
  const keep = { get(key, other = '') { try { return localStorage.getItem(`dblite-app-${key}`) ?? other; } catch { return other; } }, set(key, value) { try { localStorage.setItem(`dblite-app-${key}`, value); } catch {} } };
  function el(tag, cls, text) { const node = doc.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; }
  function btn(text, run, cls = 'sa-btn') { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', event => { event.preventDefault(); run(event, b); }); return b; }
  function setChildren(parent, nodes) {
    let at = parent.firstChild;
    for (const node of nodes) { if (node === at) at = at.nextSibling; else parent.insertBefore(node, at); }
    while (at) { const next = at.nextSibling; at.remove(); at = next; }
  }
  const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

  // ---- Screens -------------------------------------------------------------------------------------------------
  // own: drawn here. native: DuelingBook's screen, restyled. out: before signing in (no places).
  const OUT = new Set(['', 'start', 'front_page', 'connecting', 'lost_conn', 'lost_conn2', 'closed', 'banned', 'already_logged_in', 'over_limit', 'rejected', 'kicked', 'timed_out', 'terminated', 'confirm_email', 'all_loaded', 'main_start', 'main_return']);
  const DUEL = /^(?:duel(?:_(?!room|records).*)?|rps.*|tp_start.*|siding|duel)$/;
  const PLACES = [
    ['duel', 'Duel', ['duel_room'], 'gotoDuelRoom'],
    ['decks', 'Decks', ['deck_constructor'], 'gotoDeckConstructor'],
    ['replays', 'Replays', ['duel_records'], 'gotoDuelRecords'],
    ['people', 'Players', ['browse_users', 'friends', 'friend_requests', 'followed_users', 'blocked_users', 'rankings', 'profile_viewer', 'profile_viewer2'], 'gotoFriends'],
    ['messages', 'Messages', ['all_messages'], 'gotoMessages'],
    ['profile', 'Profile', ['my_profile', 'comments'], 'gotoMyProfile'],
    ['settings', 'Settings', ['settings', 'change_password'], 'gotoSettings'],
  ];
  const kindOf = name => OUT.has(name) ? 'out' : DUEL.test(name) ? 'duel' : pages[name] && (!pages[name].when || pages[name].when()) ? 'own' : 'native';
  const pages = {}; // name -> { build(), update(), leave() }
  let root_ = null, parts = null, current = '', currentKind = '', screenChoice = keep.get('off'), frame = 0;
  // Desktop: a window from 900 px, not a phone browser. The Android app (html.dbetter-app, always landscape) has them on a phone too
  // (2026-11-29, user: everything in the app).
  const wide = () => root.classList.contains('dbetter-app') ? innerWidth >= 600 : innerWidth >= 900 && !root.classList.contains('dbetter-phone');
  const screensOn = () => screenChoice === '0' || (screenChoice !== '1' && config.ownDuelView === true);
  const active = () => screensOn() && wide() && !!doc.getElementById('frames');

  // ---- Going somewhere -----------------------------------------------------------------------------------------
  // Each screen is left by its own Exit (deck changes are asked about, a hosted duel is cancelled), then the place opens.
  let trip = null;
  const visibleExit = name => { const box = doc.getElementById(name); return box && all('.room_exit_btn,.exit_btn,[id$=exit_btn]', box).find(node => shown(node) && /^(?:exit|back)$/i.test((node.value || node.textContent).trim())); };
  function leaveScreen(name) {
    if (name === 'main_menu') return true;
    const gone = { duel_room: 'exitDuelRoomE', deck_constructor: 'exitDeckConstructorE' }[name];
    if (gone && typeof window[gone] === 'function') { try { window[gone](); return true; } catch (error) { warn(error); return false; } }
    const exit = visibleExit(name);
    if (exit) return press(exit);
    return call('gotoMainMenu');
  }
  // A refused trip says why (user, 2026-11-29: "Log out to the front page" did nothing, left on the menu; not reproduced in the capture
  // browser, where it reached DuelingBook's mainExitE from every screen: every way it could end without a word now has one).
  const TRIP_WAIT = 5000;
  function go(fn, ...args) {
    if (trip && Date.now() - trip.at < TRIP_WAIT) return;
    if (trip) endTrip(); // left over: it never ends by itself any more, but never blocks the bar either
    if (locked()) { toast('DuelingBook is still busy here: try again in a moment.'); return; }
    if (window.unsavedChanges === true && !['deck_constructor', 'my_profile'].includes(label())) { toast('Save or leave your changes on this screen first.'); return; }
    if (label() === 'duel_room' && (busyInRoom() || window.hosting === true || window.joining === true || window.inPool === true)) { toast('You are hosting or joining a duel: cancel it first.'); return; }
    trip = { fn, args, at: Date.now(), from: label(), hops: 0 };
    root_?.classList.add('sa-moving');
    if (!leaveScreen(trip.from)) { endTrip(); toast('DuelingBook did not leave this screen.'); return; }
    arrive();
  }
  function arrive() {
    if (!trip) return;
    if (!active()) { endTrip(); return; }
    const name = label();
    if (name === 'main_menu') {
      const { fn, args } = trip;
      trip = null;
      if (fn !== 'gotoMainMenu' && !goCall(fn, args)) toast(fn === 'mainExitE' ? 'DuelingBook did not log out: try again, or use its own Exit on the main menu.' : 'DuelingBook did not open that screen.');
      // The change is drawn in the same frame, so DuelingBook's menu is never seen on the way.
      endTrip(); tick(true);
      return;
    }
    // A profile goes back to the list it was opened from: that list is left too.
    if (name !== trip.from) { if (OUT.has(name) || DUEL.test(name) || ++trip.hops > 3) { endTrip(); return; } trip.from = name; trip.at = Date.now(); if (!leaveScreen(name)) { endTrip(); toast('DuelingBook did not leave this screen.'); return; } setTimeout(arrive, 0); return; }
    // A question (save the deck?) is open: the trip goes on once it is answered, and stops if the player stays. A screen DuelingBook
    // leaves on its server's answer is waited for up to TRIP_WAIT (it was 1.5 s: a slower answer left the player on the main menu, the
    // place never opened), then the player is told.
    if (dialogNode() || locked()) { trip.at = Date.now(); if (dialogNode()) trip.asked = true; }
    else if (trip.asked && Date.now() - trip.at > 1500) { endTrip(); return; }
    else if (Date.now() - trip.at > TRIP_WAIT) { endTrip(); toast('DuelingBook did not leave this screen.'); return; }
    root_?.classList.toggle('sa-moving', !dialogNode());
    setTimeout(arrive, 60);
  }
  function endTrip() { trip = null; root_?.classList.remove('sa-moving'); }
  const busyInRoom = () => ['hosting', 'joining', 'joining_pool'].some(id => displayed(doc.getElementById(id)));

  // ---- Small parts ---------------------------------------------------------------------------------------------
  const SVG = 'http://www.w3.org/2000/svg';
  const ICONS = {
    filter: 'M4 6h16M7 12h10M10 18h4', undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3', sort: 'M4 6h10M4 12h7M4 18h4M18 5v14M15 16l3 3 3-3', shuffle: 'M3 7h4l9 10h5M3 17h4l3-3.300M13 10.300L16 7h5M18 4l3 3-3 3M18 14l3 3-3 3', token: 'M7 3h10v18H7zM12 9v6M9 12h6', swap: 'M4 8h15l-4-4M20 16H5l4 4', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2', size: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7', info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.500h.01',
    duel: 'M4 4l9 9M13 4l-2.5 2.5M4 20l6-6M20 20l-9-9M20 4l-5 5', decks: 'M8 4h10v14H8zM5 7v13h10', replays: 'M4 12a8 8 0 1 0 3-6M4 4v4h4M11 9l4 3-4 3z',
    people: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-4 2.700-6 6-6s6 2 6 6M16 11a2.500 2.500 0 1 0 0-5M17 14c2.600.4 4 2.500 4 6',
    messages: 'M4 5h16v11H9l-5 4z', profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-5 3.500-7 8-7s8 2 8 7',
    settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
    home: 'M3 12l9-8 9 8M6 10v10h12V10', more: 'M4.500 12h1M11.500 12h1M18.500 12h1', online: 'M5 18a10 10 0 0 1 14 0M8.500 14.500a5 5 0 0 1 7 0M12 18h.01',
    lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6', plus: 'M12 5v14M5 12h14', trophy: 'M7 4h10v5a5 5 0 0 1-10 0zM7 6H4c0 3 1 4 3 4M17 6h3c0 3-1 4-3 4M12 14v4M8 20h8',
    chart: 'M5 20V10M12 20V4M19 20v-7', link: 'M9 15l6-6M8 11l-2 2a4 4 0 0 0 5 5l2-2M16 13l2-2a4 4 0 0 0-5-5l-2 2', out: 'M14 4h5v16h-5M4 12h10M10 8l4 4-4 4',
    card: 'M7 3h10v18H7zM9.500 6h5v6h-5z', spark: 'M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z', sound: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
    heart: 'M12 20s-8-5-8-10.500A4.500 4.500 0 0 1 12 7a4.500 4.500 0 0 1 8 2.500C20 15 12 20 12 20z', down2: 'M7 14V4h10v10M7 14l5 6 5-6zM3 4h4v10H3z', play: 'M5 4l14 8-14 8z',
    pen: 'M4 20l1-4L16 5l3 3L8 19z', down: 'M12 4v11M7 11l5 5 5-5M5 20h14', up: 'M12 16V5M7 9l5-5 5 5M5 20h14', star: 'M12 4l2.500 5.200 5.500.8-4 4 1 5.700-5-2.700-5 2.700 1-5.700-4-4 5.500-.8z', search: 'M11 17a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM15.500 15.500L20 20'
  };
  function icon(name) {
    const svg = doc.createElementNS(SVG, 'svg'), path = doc.createElementNS(SVG, 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'sa-ico'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', ICONS[name] || ICONS.more); svg.append(path);
    return svg;
  }
  const withIcon = (name, node) => { node.prepend(icon(name)); return node; };
  let layer = null;
  function closeMenu() { layer?.remove(); layer = null; }
  function menu(anchor, items, cls = '') {
    const open = layer?.sa === anchor; closeMenu(); if (open) return;
    const box = el('div', `sa-menu ${cls}`); layer = box; box.sa = anchor; box.setAttribute('role', 'menu');
    for (const item of items) {
      if (!item) continue;
      if (item.node) { box.append(item.node); continue; }
      if (item.title) { box.append(el('div', 'sa-mt', item.title)); continue; }
      if (item.sub) {
        const kids = item.sub.filter(Boolean).map(entry), head = btn('', () => { const open = head.getAttribute('aria-expanded') !== 'true'; head.setAttribute('aria-expanded', String(open)); for (const k of kids) k.hidden = !open; }, 'sa-mi sa-sub');
        head.setAttribute('aria-expanded', 'false'); head.append(icon(item.icon || 'more'), el('span', '', item.text)); if (item.tag) head.append(el('i', '', item.tag)); head.append(el('span', 'sa-chev', '›'));
        for (const k of kids) { k.hidden = true; k.classList.add('sa-kid'); }
        box.append(head, ...kids); continue;
      }
      box.append(entry(item));
    }
    function entry(item) {
      const b = btn('', () => { if (!item.stay) closeMenu(); item.run(); }, `sa-mi${item.on ? ' sa-on' : ''}${item.danger ? ' sa-danger' : ''}`);
      b.setAttribute('role', 'menuitem'); b.append(icon(item.icon || 'more'), el('span', '', item.text)); if (item.tag) b.append(el('i', '', item.tag)); b.disabled = item.off === true; if (item.hint) b.title = item.hint;
      return b;
    }
    root_.append(box);
    const a = anchor.getBoundingClientRect(), r = box.getBoundingClientRect();
    box.style.left = `${Math.round(Math.max(8, Math.min(a.left, innerWidth - r.width - 8)))}px`;
    box.style.top = `${Math.round(a.bottom + 6 + r.height > innerHeight ? Math.max(8, a.top - r.height - 6) : a.bottom + 6)}px`;
    if (items.focus !== false) (box.querySelector('input') || box.querySelector('button'))?.focus({ preventScroll: true });
  }
  let toastTimer = 0;
  function toast(text) {
    if (!parts) return;
    parts.toast.textContent = text; parts.toast.hidden = false; clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { parts.toast.hidden = true; }, 3500);
  }

  // ---- DuelingBook's fields, mirrored --------------------------------------------------------------------------
  // A field of ours that writes into DuelingBook's own field and tells it, and follows it when DuelingBook changes it.
  const mirrors = new Set();
  const textOf = option => (option.textContent || '').trim();
  function changed(native, type = 'change') { try { if ($q(native)) $q(native).trigger(type); else native.dispatchEvent(new Event(type, { bubbles: true })); } catch (error) { warn(error); } soon(); }
  function choose(native, index) {
    try { const q = $q(native); if (q && typeof q.selectedIndex === 'function') q.selectedIndex(index); } catch (error) { warn(error); }
    native.selectedIndex = index;
    changed(native);
  }
  function field(find, opts = {}) {
    const get = typeof find === 'function' ? find : () => one(find);
    const native = get(), kind = native?.tagName === 'SELECT' ? 'select' : ['checkbox', 'radio'].includes(native?.type) ? 'check' : 'text';
    const wrap = el('label', `sa-field sa-${kind}`), name = el('span', 'sa-fl', opts.label || ''), input = kind === 'select' ? el('select') : el('input');
    if (kind === 'check') { input.type = 'checkbox'; wrap.append(input, name); } else { if (opts.label) wrap.append(name); wrap.append(input); }
    if (kind === 'text') { input.type = opts.secret ? 'password' : 'text'; input.autocomplete = 'off'; input.placeholder = opts.placeholder || ''; input.maxLength = native?.maxLength > 0 ? native.maxLength : 200; input.spellcheck = false; }
    input.setAttribute('aria-label', opts.label || opts.placeholder || '');
    if (opts.title) wrap.title = opts.title;
    let sig = '';
    const sync = () => {
      const n = get(); wrap.hidden = !n || opts.follow === true && !displayed(n) && !opts.always; if (!n) return;
      const isOff = !usable(n); if (input.disabled !== isOff) input.disabled = isOff;
      if (kind === 'select') {
        const now = [...n.options].map(o => `${textOf(o)}${o.disabled ? '\u0000' : ''}`).join('\u0001');
        if (now !== sig) {
          sig = now;
          const groups = [...n.children].map(child => {
            const make = o => { const c = el('option', '', (opts.say ? opts.say(textOf(o)) : textOf(o)) || opts.empty || 'Any'); c.disabled = o.disabled; return c; };
            if (child.tagName === 'OPTGROUP') { const g = el('optgroup'); g.label = child.label; g.append(...[...child.children].map(make)); return g; }
            return make(child);
          });
          input.replaceChildren(...groups);
        }
        if (doc.activeElement !== input && input.selectedIndex !== n.selectedIndex) input.selectedIndex = n.selectedIndex;
      } else if (kind === 'check') { if (input.checked !== n.checked) input.checked = n.checked; }
      else if (doc.activeElement !== input && input.value !== n.value) input.value = n.value;
    };
    input.addEventListener(kind === 'text' ? 'input' : 'change', () => {
      const n = get(); if (!n) return;
      if (locked()) { wrap.sync(); if (kind === 'text') input.value = n.value; return; }
      if (kind === 'select') choose(n, input.selectedIndex);
      else if (kind === 'check') { try { if ($q(n) && typeof $q(n).checked === 'function') $q(n).checked(input.checked); } catch {} n.checked = input.checked; changed(n); }
      else { n.value = input.value; changed(n, 'input'); if (opts.after) opts.after(); }
      opts.then?.(input);
    });
    input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape') input.blur(); if (event.key === 'Enter' && opts.enter) { event.preventDefault(); opts.enter(); } });
    wrap.sync = sync; wrap.input = input; mirrors.add(wrap); sync();
    return wrap;
  }
  // A button of ours for one of DuelingBook's.
  function proxy(text, find, cls = 'sa-btn', opts = {}) {
    const get = typeof find === 'function' ? find : () => one(find);
    const b = btn(text, () => { const n = get(); if (n && usable(n)) press(n); }, cls);
    b.sync = () => { const n = get(); b.disabled = !n || !usable(n); b.hidden = opts.follow === true && !displayed(n); };
    mirrors.add(b); b.sync();
    return b;
  }
  // Kept while their screen is (even when another one shows); a menu's fields go with the menu.
  const topOf = node => { let n = node; while (n.parentNode) n = n.parentNode; return n; };
  function syncMirrors() { const views = new Set(parts ? parts.built.values() : []); for (const node of mirrors) { if (!node.isConnected) { if (!views.has(topOf(node))) mirrors.delete(node); continue; } try { node.sync(); } catch (error) { warn(error); } } }

  // ---- People and messages -------------------------------------------------------------------------------------
  const social = { panel: keep.get('panel'), who: '', sig: '', unread: -1, opened: new Set(), hid: new Set(), box: null };
  const dmCells = () => all('#private_chat .users .cell'), dmName = cell => cell.textContent.trim();
  const dmUnread = cell => cell.classList.contains('glowing') || data(cell, 'new_msg') === true && !social.opened.has(dmName(cell));
  // Read again at most every 400 ms: the list is long.
  let onlineAt = 0, onlineWas = [], onlineMap = new Map();
  const online = () => { const now = Date.now(); if (now - onlineAt > 400) { onlineAt = now; onlineWas = list(window.online_users_data).map(u => ({ name: String(u.username || u.u || ''), away: !!u.away })).filter(u => u.name && u.name !== window.username); onlineMap = new Map(onlineWas.map(u => [u.name, u])); } return onlineWas; };
  const stateOf = name => { online(); return onlineMap.get(name); };
  const nearEnd = node => node.scrollHeight - node.scrollTop - node.clientHeight < 40;
  function selectDm(name) {
    const find = () => dmCells().find(node => dmName(node) === name), cell = find();
    try { if (cell) $q(cell)?.trigger('click'); else window.openPrivate?.(name); } catch (error) { warn(error); }
    social.opened.add(name); find()?.classList.remove('glowing');
    return dmName(one('#private_chat .users .cell.selected') || el('i')) === name;
  }
  function openDm(name) {
    if (!name || name === window.username) return;
    if (typeof window.openPrivate !== 'function' || typeof window.privateMessage !== 'function') { toast('Private chat is not available here.'); return; }
    if (!selectDm(name)) { toast('DuelingBook did not open that conversation.'); return; }
    social.who = name; openPanel('dm');
  }
  function sendDm(name, text) {
    const value = String(text ?? '').trim(), input = one('#private_chat .cin_txt');
    if (!value || !input) return false;
    if (window.locked) { toast('One message at a time: try again in a moment.'); return false; }
    if (!selectDm(name)) { toast('DuelingBook did not open that conversation.'); return false; }
    if (!usable(input) || input.readOnly) { toast('DuelingBook does not allow messages here.'); return false; }
    input.value = value;
    try { window.privateMessage({ currentTarget: input }); } catch (error) { warn(error); return false; }
    return input.value === '';
  }
  function sendPublic(text) {
    const value = String(text ?? '').trim(), input = one('#public_chat .cin_txt');
    if (!value || !input || !usable(input)) return false;
    if (window.locked) { toast('One message at a time: try again in a moment.'); return false; }
    input.value = value;
    call('publicMessage');
    return input.value === '';
  }
  function chatForm(hint, send) {
    const form = el('form', 'sa-chat'), input = el('textarea'), go_ = el('button', 'sa-btn', 'Send'); go_.type = 'submit';
    input.rows = 1; input.maxLength = 500; input.placeholder = hint; input.setAttribute('aria-label', hint);
    input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape') input.blur(); if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); form.dispatchEvent(new Event('submit', { cancelable: true })); } });
    form.addEventListener('submit', event => { event.preventDefault(); if (send(input.value)) input.value = ''; });
    form.append(input, go_); return form;
  }
  function openPanel(panel) {
    social.panel = panel; social.sig = ''; if (panel !== 'dm') keep.set('panel', panel);
    if (!parts) return;
    const col = parts.col; col.hidden = !panel; root_.classList.toggle('sa-with-col', !!panel);
    col.replaceChildren();
    if (panel) {
      const tabs = el('div', 'sa-tabs');
      for (const [key, text] of [['people', 'Online'], ['dms', 'Messages'], ['public', 'Public chat']]) { const b = btn(text, () => openPanel(key), `sa-tab${key === panel || key === 'dms' && panel === 'dm' ? ' sa-on' : ''}`); b.dataset.panel = key; tabs.append(b); }
      const close = btn('×', () => openPanel(''), 'sa-x'); close.title = 'Close'; tabs.append(close);
      col.append(tabs);
      if (panel === 'dm') {
        const head = el('div', 'sa-phead'), back = btn('‹', () => openPanel('dms'), 'sa-x'), name = btn(social.who, () => profile(social.who), 'sa-name'); name.title = 'Profile'; back.title = 'All conversations';
        head.append(back, el('span', 'sa-dot'), name); col.append(head, el('div', 'sa-msgs'), chatForm(`Message ${social.who}`, text => sendDm(social.who, text)));
      } else if (panel === 'public') col.append(el('div', 'sa-msgs'), chatForm('Message everyone', sendPublic));
      else {
        if (panel === 'people') { const input = el('input', 'sa-in'); input.placeholder = 'Find a player'; input.setAttribute('aria-label', 'Find a player'); input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape') input.blur(); }); input.addEventListener('input', () => { social.sig = ''; fillPanel(); }); col.append(input); }
        col.append(el('div', 'sa-plist'));
      }
    }
    if (currentKind === 'native') window.DBLiteAppLayout?.();
    fillPanel();
    if (panel === 'dm' || panel === 'public') col.querySelector('textarea')?.focus({ preventScroll: true });
    barState();
  }
  function fillPanel() {
    if (!parts || !social.panel) return;
    const col = parts.col;
    if (social.panel === 'dm' || social.panel === 'public') { fillMessages(); return; }
    const node = one('.sa-plist', col); if (!node) return;
    const here = online(), state = new Map(here.map(u => [u.name, u])), q = (one('input', col)?.value || '').trim().toLowerCase();
    let groups;
    if (social.panel === 'dms') groups = [['', dmCells().map(cell => ({ name: dmName(cell), unread: dmUnread(cell) }))]];
    else {
      const blocked = new Set(list(window.blocked_arr)), friends = new Set(list(window.friends_arr)), follows = new Set(list(window.following_arr));
      const ok = here.filter(u => !blocked.has(u.name) && (!q || u.name.toLowerCase().includes(q))), near = ok.filter(u => friends.has(u.name) || follows.has(u.name));
      const rest = ok.filter(u => !near.includes(u)).sort((a, b) => (q ? Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)) : 0) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
      groups = [['Friends and followed', near.map(u => ({ name: u.name, tag: friends.has(u.name) ? 'Friend' : 'Followed' }))], ['Online', rest.slice(0, 400).map(u => ({ name: u.name }))]].filter(([, people]) => people.length);
      groups.total = rest.length;
    }
    const sig = JSON.stringify([q, groups, here.filter(u => u.away).map(u => u.name)]);
    if (sig === social.sig) return;
    social.sig = sig;
    const top = node.scrollTop, out = [];
    for (const [title, people] of groups) {
      if (title) out.push(el('div', 'sa-gt', `${title} · ${title === 'Online' ? groups.total : people.length}`));
      for (const person of people) {
        const b = btn('', event => { if (event.ctrlKey) profile(person.name); else openDm(person.name); }, `sa-pr${person.unread ? ' sa-unread' : ''}`), u = state.get(person.name), dot = el('span', `sa-dot${u ? (u.away ? ' sa-away' : ' sa-in') : ''}`);
        dot.title = u ? (u.away ? 'Away' : 'Online') : 'Offline'; b.title = `Message ${person.name} (right-click: more)`; b.dataset.name = person.name;
        b.addEventListener('contextmenu', event => { event.preventDefault(); personMenu(person.name, b); });
        b.append(dot, el('span', 'sa-nm', person.name)); if (person.tag || person.unread) b.append(el('i', '', person.unread ? 'New' : person.tag));
        out.push(b);
      }
    }
    if (!out.length) out.push(el('p', 'sa-hint', social.panel === 'dms' ? 'No conversation yet. Pick someone under Online.' : q ? 'Nobody online by that name.' : 'DuelingBook has not sent the list yet.'));
    if (groups.total > 400) out.push(el('p', 'sa-hint', 'Type a name to find the others.'));
    node.replaceChildren(...out); node.scrollTop = top;
  }
  function fillMessages() {
    const dm = social.panel === 'dm', node = one('.sa-msgs', parts.col), out = one(dm ? '#private_chat .cout_txt' : '#public_chat .cout_txt');
    if (!node || !out) return;
    if (dm) {
      const cell = dmCells().find(item => dmName(item) === social.who);
      if (cell && (cell.classList.contains('glowing') || !cell.classList.contains('selected'))) selectDm(social.who);
      const dot = one('.sa-phead .sa-dot', parts.col), u = stateOf(social.who);
      if (dot) dot.className = `sa-dot${u ? (u.away ? ' sa-away' : ' sa-in') : ''}`;
      if (!dmCells().some(item => dmName(item) === social.who && item.classList.contains('selected'))) return;
    }
    const spans = [...out.querySelectorAll('span')].filter(item => !item.parentElement.closest('span') || item.parentElement === out), sig = `${social.panel}§${social.who}§${out.textContent.length}§${out.textContent.slice(-400)}`;
    if (sig === social.sig) return;
    social.sig = sig;
    const atEnd = nearEnd(node) || !node.childElementCount, lines = [];
    if (dm) lines.push(btn('Load earlier messages', () => press(one('#private_chat .refresh_btn'))));
    for (const item of spans.slice(-400)) {
      const text = item.textContent.trim(); if (!text) continue;
      const day = one(':scope>font>i', item), head = one(':scope>b,:scope>font>b', item), who = head?.textContent.replace(/:\s*$/, '').trim() || '', line = el('p');
      if (day) lines.push(el('p', 'sa-note', day.textContent.trim()));
      if (head && /:\s*$/.test(head.textContent)) {
        if (who === window.username) line.className = 'sa-mine';
        const name = el('b', '', `${who}: `); if (!dm) { name.addEventListener('click', () => openDm(who)); name.title = `Message ${who}`; }
        line.append(name, doc.createTextNode(text.slice(text.indexOf(head.textContent.trim()) + head.textContent.trim().length).trim()));
      } else { line.className = 'sa-note'; line.textContent = text; }
      lines.push(line);
    }
    node.replaceChildren(...lines);
    if (atEnd) node.scrollTop = node.scrollHeight;
  }
  function personMenu(name, anchor) {
    menu(anchor, [{ title: name }, { icon: 'messages', text: 'Message', run: () => openDm(name) }, { icon: 'profile', text: 'Profile', run: () => profile(name) }]);
  }
  function profile(name) {
    if (!name) return;
    if (label() === 'profile_viewer') { if (!locked()) openProfile(name); return; }
    go('__profile', name);
  }
  // DuelingBook's reply opens its profile screen.
  const openProfile = name => call('loadProfile', name);

  // ---- Dialogs -------------------------------------------------------------------------------------------------
  // DuelingBook's boxes, drawn here and answered through its own buttons. Not before signing in, nor in a duel.
  const DIALOGS = ['msg', 'link', 'confirm2', 'confirm', 'input', 'combo'];
  function dialogNode() { return DIALOGS.map(id => doc.getElementById(id)).find(node => node && displayed(node) && node.getBoundingClientRect().width) || null; }
  let dialog = null;
  function dialogText(node) { const body = one('.body_txt', node); if (!body) return ''; const copy = body.cloneNode(true); copy.querySelectorAll('br').forEach(br => br.replaceWith('\n')); return copy.textContent.trim(); }
  function updateDialog() {
    const node = parts && (currentKind === 'own' || currentKind === 'native') ? dialogNode() : null, id = node?.id || '';
    const buttons = node ? ['cancel', 'no', 'yes', 'ok'].map(key => [key, one(`.${key}_btn`, node)]).filter(([, b]) => b && displayed(b)) : [];
    const sig = node ? JSON.stringify([id, one('.title_txt', node)?.textContent, dialogText(node), [...(one('select', node)?.options || [])].map(textOf), buttons.map(([key]) => key)]) : '';
    if ((dialog?.sig || '') === sig) return;
    dialog?.box.remove(); dialog = null;
    if (!node) return;
    closeMenu();
    const box = el('div', 'sa-modal'), card = el('div', 'sa-dlg'), row = el('div', 'sa-row'); box.dataset.dialog = id; card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true');
    card.append(el('h2', '', one('.title_txt', node)?.textContent.trim() || 'DuelingBook'));
    const text = dialogText(node), body = one('.body_txt', node); if (text) { const p = el('p'); if (one('a', body)) richText(body, p); else p.textContent = text; card.append(p); }
    const answer = key => { const b = one(`.${key}_btn`, node); if (!b || !displayed(node)) return; dialog?.box.remove(); dialog = null; press(b); setTimeout(() => tick(true), 40); };
    let input = null;
    const native = one('input.input_txt', node);
    if (native) {
      input = el('input', 'sa-in'); input.type = native.type === 'password' ? 'password' : 'text'; input.value = native.value || ''; input.autocomplete = 'off'; if (native.maxLength > 0) input.maxLength = native.maxLength;
      input.addEventListener('input', () => { native.value = input.value; changed(native, 'input'); if (native.value !== input.value) input.value = native.value; });
      input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); answer('ok'); } if (event.key === 'Escape') answer(buttons.some(([key]) => key === 'cancel') ? 'cancel' : 'ok'); });
      if (id === 'link') input.readOnly = true;
      if (id === 'input' && /status|user|player/i.test(`${one('.title_txt', node)?.textContent} ${text}`)) { const names = el('datalist'); names.id = 'sa-names'; names.append(...online().slice(0, 600).map(u => { const o = el('option'); o.value = u.name; return o; })); input.setAttribute('list', 'sa-names'); card.append(names); }
      card.append(input);
    }
    const combo = one('select', node);
    if (combo) {
      const choices = el('div', 'sa-choices');
      [...combo.options].forEach((option, i) => { const b = btn(textOf(option), () => { choose(combo, i); all('button', choices).forEach((x, j) => x.classList.toggle('sa-on', j === i)); }, 'sa-mi'); b.classList.toggle('sa-on', combo.selectedIndex === i); b.addEventListener('dblclick', () => answer('ok')); choices.append(b); });
      card.append(choices);
    }
    let main = null;
    for (const [key, b] of buttons) { const name = (b.value || b.textContent).trim() || { yes: 'Yes', no: 'No', ok: 'OK', cancel: 'Cancel' }[key], mine = btn(name, () => answer(key), `sa-btn${key === 'ok' || key === 'yes' ? ' sa-go' : ''}`); mine.dataset.answer = key; row.append(mine); if (key === 'ok' || key === 'yes') main = mine; }
    card.append(row); box.append(card); root_.append(box);
    box.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); answer(buttons.some(([key]) => key === 'cancel') ? 'cancel' : buttons.some(([key]) => key === 'no') ? 'no' : 'ok'); } });
    dialog = { box, sig };
    if (input) { input.focus(); input.select(); } else main?.focus();
  }

  // ---- Duel Room -----------------------------------------------------------------------------------------------
  const FORMATS = [['ar', 'Rated', '#6f9bff'], ['au', 'Advanced', '#56c98a'], ['yu', 'Genesys', '#e0a15c'], ['cu', 'Custom cards', '#c48be0'], ['gu', 'Goat', '#d6c15a'], ['eu', 'Edison', '#6fb7ff'], ['su', 'Speed', '#58d0d6'], ['ru', 'Rush', '#f2604e'], ['uu', 'Unlimited', '#9aa7cc'], ['tu', 'Traditional', '#c9a88a']];
  const TYPE = { s: 'Single', n: 'No siding', m: 'Match' };
  const clean = text => String(text ?? '').replace(/\s+/g, ' ').trim();
  pages.duel_room = (() => {
    let box = null, rows = new WeakMap(), only = new Set(keep.get('formats').split(',').filter(Boolean)), cols = new Map(), chips = null, board = null, side = null, joins = null, deckPick = null;
    const watching = () => !!one('#mode .watch_rb')?.checked;
    function mode(w) {
      if (locked() || busyInRoom() || window.hosting === true) return;
      const radio = one(w ? '#mode .watch_rb' : '#mode .duel_rb'); if (!radio || radio.checked) return;
      try { $q(radio)?.prop('checked', true); } catch {} radio.checked = true; press(radio); changed(radio);
    }
    function rowOf(node) {
      let row = rows.get(node); if (row) return row;
      const w = node.classList.contains('watchbutton');
      row = btn('', () => press(node), `sa-duel${w ? ' sa-watch' : ''}`);
      const head = el('span', 'sa-dh'), tags = el('span', 'sa-tags'), note = clean(data(node, 'note') ?? one('.note_txt', node)?.textContent);
      if (w) {
        const names = clean(one('.title_txt', node)?.textContent).split(/\s+\|\s+/);
        const second = clean(one('.title2_txt', node)?.textContent); if (second) names.push(second);
        names.forEach((name, i) => { if (i) head.append(el('i', 'sa-vs', 'vs')); head.append(nameTag(name)); });
      } else {
        const tag = data(node, 'tag');
        head.append(tag ? nameTag(clean(one('.username_txt', node)?.textContent)) : nameTag(`${data(node, 'username')} (${data(node, 'rating_low')}/${data(node, 'experience_low')})`));
      }
      const add = (text, cls) => tags.append(el('i', cls, text));
      if (data(node, 'password')) { const lock = el('i', 'sa-lock'); lock.append(icon('lock')); lock.title = w ? 'Needs the watch password' : 'Needs the duel password'; tags.append(lock); }
      const type = data(node, 'type'); if (type) add(TYPE[type] || type, type === 'm' ? 'sa-match' : '');
      const rules = data(node, 'rules'); if (rules && rules !== '*') add(rules, '');
      if (data(node, 'links') === false) add('Classic', '');
      if (one('.expert', node)) add('Expert', 'sa-good');
      if (data(node, 'tag_duel')) add(one('.partner', node) ? 'Tag partner' : 'Tag duel', '');
      for (const f of all('.note_txt font', node)) add(clean(f.textContent).replace(/^\(|\)$/g, ''), f.getAttribute('color') === '#FF0000' ? 'sa-bad' : '');
      const friend = list(window.friends_arr).some(name => [data(node, 'username'), data(node, 'username2')].includes(name));
      if (friend) row.classList.add('sa-friend');
      const line = el('span', 'sa-dn', note); line.title = note;
      row.append(head, line, tags); row.sa_node = node;
      row.title = w ? 'Watch this duel' : 'Join this duel';
      rows.set(node, row); return row;
    }
    function nameTag(text) {
      const m = /^(.*?)\s*\(([^()]*)\)$/.exec(text), s = el('span', 'sa-who'); s.append(el('b', '', m ? m[1] : text)); if (m) { const [r, e] = m[2].split('/'), st = el('small', '', r); st.title = `Rating ${r}${e ? `, experience ${e}` : ''}`; if (e) st.append(el('em', '', ` / ${e}`)); s.append(st); } return s;
    }
    function column(id, name, colour) {
      const col = el('section', 'sa-fcol'), head = el('header'); col.style.setProperty('--fc', colour); col.dataset.format = id;
      const count = el('i'), info = one(`#${id} .info_btn`); head.append(el('b', '', name), count);
      if (info) { const b = btn('?', () => press(info), 'sa-x'); b.title = `About ${name}`; head.append(b); }
      const body = el('div', 'sa-flist'); col.append(head, body); return { col, body, count };
    }
    function build() {
      box = el('div', 'sa-room');
      side = el('aside', 'sa-side');
      // Deck
      const deckCard = card('Deck', 'card'); deckPick = field('#decklist_cb', { label: '' }); deckPick.classList.add('sa-deckpick');
      const line = el('div', 'sa-row'), edit = btn('Edit', () => go('gotoDeckConstructor')), def = proxy('Set as default', '#decklist .default_btn');
      line.append(withIcon('pen', edit), def); deckCard.append(deckPick, line);
      // Rated pool
      const pool = card('Rated duel', 'trophy'); pool.classList.add('sa-pool');
      const pf = el('div', 'sa-two'); pf.append(field('#ar .format_cb', { label: 'Format' }), field('#ar .rules_cb', { label: 'Rules' }), field('#ar .type_cb', { label: 'Type' }));
      pool.append(pf, proxy('Find an opponent', '#ar .join_btn', 'sa-btn sa-go sa-big'));
      // Host
      const host = card('Host a duel', 'duel'); host.classList.add('sa-host');
      const hf = el('div', 'sa-two'); hf.append(field('#host .format_cb', { label: 'Format', say: text => text.replace(/\s*\(Unrated\)$/, '') }), field('#host .type_cb', { label: 'Type', say: text => text.replace(/\s*\(with siding\)$/, '').replace(/^Single \(no siding\)$/, 'Single, no siding').replace(/^2 out of 3 Match$/, 'Match') }), field('#host .rules_cb', { label: 'Rules' }), field('#host .duel_note_txt', { label: 'Note', placeholder: 'For those who join' }));
      const more = el('details', 'sa-moref'), sum = el('summary', '', 'More options'); more.open = keep.get('hostmore') === '1'; more.addEventListener('toggle', () => keep.set('hostmore', more.open ? '1' : '0'));
      const mf = el('div', 'sa-two'), checks = el('div', 'sa-checks');
      mf.append(field('#host .duel_password_txt', { label: 'Duel password', secret: true }), field('#host .watch_password_txt', { label: 'Watch password', secret: true }), field('#host .watch_note_txt', { label: 'Watch note' }));
      checks.append(field('#host .watching_cb', { label: 'Others may watch' }), field('#host .classic_cb', { label: 'Classic (no Links)' }), field('#host .tag_duel_cb', { label: 'Tag duel' }), field('#host .expert_cb', { label: 'Expert', follow: true }));
      more.append(sum, mf, checks);
      const solo = btn('Solo', () => { const f = one('#host .format_cb'), i = f ? [...f.options].findIndex(o => o.value === 'so') : -1; if (i < 0 || !usable(one('#host .host_btn'))) return; const before = f.selectedIndex; choose(f, i); press(one('#host .host_btn')); choose(f, before); }, 'sa-btn'); solo.title = 'Play the deck on your own';
      const go_ = el('div', 'sa-row'); go_.append(proxy('Host duel', '#host .host_btn', 'sa-btn sa-go sa-big'), withIcon('card', solo));
      host.append(hf, more, go_);
      // While hosting, joining or waiting in the pool
      joins = el('section', 'sa-card sa-wait'); joins.hidden = true;
      side.append(deckCard, joins, pool, host); side.pool = pool; side.host = host;
      // Duels
      const main = el('main', 'sa-main'), bar = el('div', 'sa-filter'), tabs = el('div', 'sa-seg');
      const t1 = btn('Duel', () => mode(false), 'sa-segb'), t2 = btn('Watch', () => mode(true), 'sa-segb'); t1.prepend(icon('duel')); t2.prepend(icon('eye')); tabs.append(t1, t2); tabs.sync = () => { const w = watching(); t1.classList.toggle('sa-on', !w); t2.classList.toggle('sa-on', w); t1.setAttribute('aria-pressed', String(!w)); t2.setAttribute('aria-pressed', String(w)); }; mirrors.add(tabs);
      const refilter = () => call('filterDuels');
      const find = field('#filter .username_txt', { placeholder: 'Find a player', then: refilter }), cardf = field('#filter1 .name_txt', { placeholder: 'Using the card…', title: 'DuelingBook’s Search Card filter: press Enter', enter: () => { if (watching()) call('loadGames'); else refilter(); } });
      const others = btn('Filter', (event, b) => {
        if (layer?.sa === b) { closeMenu(); return; }
        const form = el('div', 'sa-filters');
        form.append(field('#filter1 .match_type_cb', { label: 'Match type', empty: 'Any' }), field('#filter1 .sort_cb', { label: 'Sort by' }), field('#filter2 .rules_cb', { label: 'Rules', empty: 'Any' }), field('#filter2 .style_cb', { label: 'Style', empty: 'Any' }),
          field('#filter2 .rating_lower_txt', { label: 'Rating from', then: refilter }), field('#filter2 .rating_upper_txt', { label: 'Rating to', then: refilter }), field('#filter2 .rep_lower_txt', { label: 'Experience from', then: refilter }), field('#filter2 .rep_upper_txt', { label: 'Experience to', then: refilter }));
        menu(b, [{ node: form }], 'sa-wideform');
      });
      others.prepend(icon('search'));
      chips = el('div', 'sa-chips'); board = el('div', 'sa-board');
      bar.append(tabs, find, cardf, others); main.append(bar, chips, board);
      for (const [id, name, colour] of FORMATS) {
        cols.set(id, column(id, name, colour));
        const chip = btn('', event => { if (event.ctrlKey || event.shiftKey ? only.has(id) : only.size === 1 && only.has(id)) only.delete(id); else { if (!event.ctrlKey && !event.shiftKey) only.clear(); only.add(id); } keep.set('formats', [...only].join(',')); update(); }, 'sa-chip'); chip.dataset.format = id; chip.style.setProperty('--fc', colour); chip.title = `${name} only (Ctrl+click: several; click again: all)`;
        chip.append(el('span', 'sa-cd'), el('span', '', name), el('i')); chips.append(chip);
      }
      box.append(side, main);
      return box;
    }
    function card(title, pic) { const c = el('section', 'sa-card'), h = el('h3'); h.append(icon(pic), el('span', '', title)); c.append(h); return c; }
    function update() {
      const w = watching(), show = [];
      for (const [id, name] of FORMATS) {
        const inner = one(`#formats #${id} .format_inner`) || one(`#${id} .format_inner`), c = cols.get(id), chip = one(`[data-format=${id}]`, chips);
        const nodes = inner ? all('.duelbutton', inner) : [], seen = nodes.filter(node => node.style.display !== 'none');
        const isOff = !!inner?.classList.contains('is_disabled') && !w;
        // A short list keeps its height; a long one scrolls.
        c.col.style.flexShrink = seen.length > 4 ? '1' : '0';
        setText(c.count, String(seen.length)); setText(one('i', chip), seen.length ? String(seen.length) : '');
        chip.classList.toggle('sa-on', only.has(id)); chip.classList.toggle('sa-none', !seen.length);
        chip.hidden = id === 'ar' && !seen.length;
        c.col.classList.toggle('sa-off', isOff); c.col.title = isOff ? 'Not with this deck, or not now' : '';
        setChildren(c.body, seen.map(rowOf));
        for (const row of c.body.children) { row.disabled = isOff; row.classList.toggle('sa-mineduel', data(row.sa_node, 'username') === window.username); row.classList.toggle('sa-nowatch', data(row.sa_node, 'watching') === false && row.classList.contains('sa-watch')); }
        if (only.size ? only.has(id) : seen.length) show.push(c.col);
      }
      if (!show.length) { if (!board.empty) { board.empty = el('div', 'sa-emptyb'); board.empty.append(icon('duel'), el('p', '', '')); } setText(one('p', board.empty), w ? 'No duel to watch right now.' : 'No open duel right now. Host one, or find an opponent on the left.'); show.push(board.empty); }
      lanes(show);
      waiting();
    }
    // Columns: a format keeps its place until the formats shown or the width change; the small ones share a column.
    let laneSig = '', laneNodes = [];
    function lanes(show) {
      const n = Math.max(1, Math.min(show.length, Math.floor((board.clientWidth || 1200) / 270))), sig = `${n}:${show.map(c => c.dataset?.format || 'none').join()}`;
      if (sig === laneSig) return;
      laneSig = sig;
      laneNodes = Array.from({ length: n }, (_, i) => laneNodes[i] || el('div', 'sa-lane'));
      const load = laneNodes.map(() => 0), into = laneNodes.map(() => []);
      for (const col of show) { const at = load.indexOf(Math.min(...load)); into[at].push(col); load[at] += 2 + (one('.sa-flist', col)?.childElementCount || 0); }
      laneNodes.forEach((lane, i) => setChildren(lane, into[i])); setChildren(board, laneNodes);
      board.classList.toggle('sa-few', n < 3);
    }
    let waitSig = '';
    function waiting() {
      const hosting = displayed(one('#hosting')), joining = displayed(one('#joining')), pool = displayed(one('#joining_pool')), any = hosting || joining || pool;
      side.pool.hidden = any; side.host.hidden = any; joins.hidden = !any;
      if (!any) { waitSig = ''; return; }
      const cells = hosting ? all('#joinlist .cell') : [];
      const status = pool ? clean(one('#joining_pool .status_txt')?.innerHTML?.replace(/<br\s*\/?>/gi, ' · ').replace(/<[^>]*>/g, '')) : '';
      const ready = pool && displayed(one('#joining_pool .ready_btn'));
      const sig = JSON.stringify([hosting, joining, pool, ready, cells.map(c => [c.textContent, c.classList.contains('selected')])]);
      if (sig !== waitSig) {
        waitSig = sig;
        const h = el('h3'); h.append(icon(pool ? 'trophy' : 'duel'), el('span', '', hosting ? 'Your duel is open' : joining ? clean(one('#host_lbl')?.textContent) || 'Joining' : 'Looking for an opponent'));
        const out = [h], row = el('div', 'sa-row');
        if (hosting) {
          const ul = el('div', 'sa-joins');
          for (const c of cells) {
            const line = el('div', 'sa-join'), name = data(c, 'username') || clean(c.textContent), pick = () => { press(c); for (const x of all('#joinlist .cell')) x.classList.toggle('selected', x === c); };
            const ok = btn('Accept', () => { pick(); press(one('#hosting .accept_btn')); }, 'sa-btn sa-go'), no = btn('Reject', () => { pick(); press(one('#hosting .reject_btn')); });
            const who = btn(clean(c.textContent), () => personMenu(name, who), 'sa-name'); line.append(who, ok, no); ul.append(line);
          }
          if (!cells.length) { const p = el('p', 'sa-hint', 'Waiting for someone to join.'); p.append(el('span', 'sa-dots')); ul.append(p); }
          out.push(ul); row.append(proxy('Cancel duel', '#hosting .cancel_btn', 'sa-btn sa-danger'));
        } else if (joining) { out.push(el('p', 'sa-hint', clean(one('#joining .waiting_txt')?.textContent))); row.append(proxy('Leave', '#joining .leave_btn', 'sa-btn sa-danger')); }
        else { const p = el('p', 'sa-hint sa-status'); out.push(el('p', 'sa-hint', clean(one('#joining_pool .waiting_txt')?.textContent)), p); if (ready) row.append(proxy('Ready', '#joining_pool .ready_btn', 'sa-btn sa-go sa-big')); row.append(proxy('Leave', '#joining_pool .leave_btn', 'sa-btn sa-danger')); }
        out.push(row); joins.replaceChildren(...out); joins.classList.toggle('sa-ready', ready);
      }
      const st = one('.sa-status', joins); if (st) setText(st, status);
    }
    return { title: 'Duel', build, update, leave() {} };
  })();

  // ---- Home ----------------------------------------------------------------------------------------------------
  const menuShown = id => { const n = doc.getElementById(id); return !!n && n.style.display !== 'none'; };
  const MORE = [
    ['tourneys_btn', 'Tournaments', 'trophy', 'gotoTournaments'], ['rankings_btn', 'Rankings', 'chart', 'gotoRankings'], ['profile_btn', 'Find a profile', 'search', 'gotoProfileViewer'],
    ['friend_requests_btn', 'Friend requests', 'people', 'gotoFriendRequests'], ['friends_btn', 'Friends', 'people', 'gotoFriends'], ['following_btn', 'Followed', 'star', 'gotoFollowedUsers'], ['blocked_btn', 'Blocked', 'lock', 'gotoBlockedUsers'],
    ['comments_btn', 'Comments', 'messages', 'gotoComments'], ['custom_cards_btn', 'Custom cards', 'card', 'gotoCustomCards'], ['password_btn', 'Change password', 'lock', 'gotoChangePassword'],
    ['tournament_btn', 'Tournament locator', 'search', 'gotoTournamentLocator'], ['journal_btn', 'Journal', 'pen', 'gotoJournal'], ['customs_btn', 'Customs', 'card', 'gotoCustoms'], ['actions_btn', 'Admin actions', 'more', 'gotoAdminActions'], ['frozen_btn', 'Frozen users', 'lock', 'gotoFrozenUsers'], ['beginners_btn', 'Beginners', 'people', 'gotoBeginners'], ['notes_btn', 'Notes', 'pen', 'gotoNotes'],
    ['administrator_btn', 'Administrator', 'more', 'gotoAdmin'], ['moderator_btn', 'Moderator', 'more', 'gotoModerator']];
  const badge = id => clean(one(`#${id} span`)?.textContent).match(/\((\d+)\)/)?.[1] || '';
  const placeItems = () => MORE.filter(([id, , , fn]) => typeof window[fn] === 'function' && doc.getElementById(id)?.style.display !== 'none' && (doc.getElementById(id)?.offsetHeight || !['administrator_btn', 'moderator_btn', 'journal_btn', 'customs_btn', 'actions_btn', 'frozen_btn', 'beginners_btn', 'notes_btn', 'tournament_btn'].includes(id)));

  // The status feed, tournaments and videos of DuelingBook's main menu, and the places. Every action presses the button
  // of the status it belongs to; text is copied as text and links, never as HTML.
  function richText(from, into) {
    for (const node of from.childNodes) {
      if (node.nodeType === 3) { into.append(doc.createTextNode(node.textContent)); continue; }
      if (node.nodeType !== 1) continue;
      const tag = node.tagName;
      if (tag === 'BR') into.append(el('br'));
      else if (tag === 'A' && /^https?:/.test(node.href)) { const a = el('a', 'sa-a'); a.href = node.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; richText(node, a); into.append(a); }
      else if (tag === 'A') { const b = btn('', () => press(node), 'sa-a sa-alink'); richText(node, b); into.append(b); }
      else if (tag === 'IMG') { const safe = window.DBLiteRules?.pageImage?.(node.getAttribute('src')); if (safe) { const img = el('img', 'sa-simg'); img.loading = 'lazy'; img.alt = ''; img.src = safe; into.append(img); } }
      else if (/^(?:SCRIPT|STYLE|IFRAME|OBJECT|EMBED)$/.test(tag)) continue;
      else if (/spoiler/i.test(node.className)) { const s = el('span', 'sa-spoil'); s.title = 'Spoiler: click to show'; s.addEventListener('click', () => s.classList.toggle('sa-on')); richText(node, s); into.append(s); }
      else { const s = el(/^(?:B|STRONG)$/.test(tag) ? 'b' : /^(?:I|EM)$/.test(tag) ? 'em' : 'span'); richText(node, s); into.append(s); if (/^(?:DIV|P)$/.test(tag)) into.append(el('br')); }
    }
  }
  function face(avatar) {
    const box = el('span', 'sa-face'), name = String(data(avatar, 'username') || '');
    box.textContent = name.slice(0, 1).toUpperCase();
    const safe = avatar && data(avatar, 'nsfw') !== true ? window.DBLiteRules?.pageImage?.(String(data(avatar, 'pic') || '')) : null;
    if (safe) { const img = el('img'); img.loading = 'lazy'; img.alt = ''; img.addEventListener('error', () => img.remove()); img.src = safe; box.append(img); }
    return box;
  }
  pages.main_menu = (() => {
    let box = null, feed = null, aside = null, nodes = new WeakMap(), replying = null, tabSig = '';
    const own = (node, cls) => [...node.children].find(child => child.classList.contains(cls)) || null;
    function tile(pic, text, fn, sub) { const b = btn('', () => go(fn), 'sa-tile'); b.append(icon(pic), el('b', '', text), el('small', '', sub)); return b; }
    function build() {
      box = el('div', 'sa-home');
      const left = el('aside', 'sa-homel'), mid = el('main', 'sa-homem'); aside = el('aside', 'sa-homer');
      left.append(tile('duel', 'Duel', 'gotoDuelRoom', 'Host, join, rated, watch'), tile('decks', 'Decks', 'gotoDeckConstructor', 'Build and test'), tile('replays', 'Replays', 'gotoDuelRecords', 'Your duel records'), tile('trophy', 'Tournaments', 'gotoTournaments', 'Join or host one'), tile('chart', 'Rankings', 'gotoRankings', 'Rating, wins, experience'), tile('people', 'Friends', 'gotoFriends', 'Friends and requests'), tile('card', 'Custom cards', 'gotoCustomCards', 'Your own cards'));
      const head = el('div', 'sa-feedh'), which = field('#status_cb'); which.title = 'Which statuses';
      const again = btn('Refresh', () => call('loadStatusUpdates'), 'sa-btn'); head.append(el('h2', '', 'Statuses'), which, again);
      const post = el('form', 'sa-post'), text = el('textarea'), send = el('button', 'sa-btn sa-go', 'Post'); send.type = 'submit'; text.rows = 2; text.maxLength = Number(one('#post_status .status_txt')?.maxLength) > 0 ? one('#post_status .status_txt').maxLength : 1000; text.placeholder = 'Post a status update'; text.setAttribute('aria-label', 'Status'); text.addEventListener('keydown', event => event.stopPropagation());
      post.addEventListener('submit', event => {
        event.preventDefault(); const native = one('#post_status .status_txt'); if (!native || !text.value.trim()) return;
        native.value = text.value; press(one('#post_status .post_btn')); post.sa_wait = true;
      });
      post.append(text, send); post.text = text; box.post = post;
      feed = el('div', 'sa-feed'); mid.append(head, post, feed); box.append(left, mid, aside);
      return box;
    }
    // DuelingBook draws its statuses again (new elements, the same statuses): each keeps its avatar element, already decoded, instead of
    // a new lazy <img> that showed the empty circle for a few frames.
    const faces = new Map();
    function keptFace(node) {
      const avatar = own(node, 'avatar'), key = `${data(node, 'id') ?? ''}|${data(avatar, 'pic') ?? ''}|${data(avatar, 'nsfw') === true}`, had = faces.get(key);
      if (had) { faces.delete(key); faces.set(key, had); return had; }
      const made = face(avatar); faces.set(key, made); if (faces.size > 200) faces.delete(faces.keys().next().value);
      return made;
    }
    function item(node) {
      let row = nodes.get(node); if (row) return row;
      row = el('article', 'sa-st'); row.dataset.status = String(data(node, 'id') ?? '');
      const name = clean(one('.username_txt', node)?.textContent), body = el('div', 'sa-stb'), head = el('div', 'sa-sth'), who = btn(name, () => personMenu(name, who), 'sa-name'), date = el('time'), role = clean(own(node, 'role_txt')?.textContent);
      head.append(who); if (role) head.append(el('i', 'sa-role', role)); head.append(date);
      const text = el('div', 'sa-stt'); richText(own(node, 'status_txt') || el('i'), text);
      const acts = el('div', 'sa-sta'), kids = el('div', 'sa-replies');
      const like = btn('', () => press(own(node, 'like_btn')), 'sa-act'), dislike = own(node, 'dislike_btn') ? btn('', () => press(own(node, 'dislike_btn')), 'sa-act') : null, count = btn('', () => press(own(node, 'likes')), 'sa-act');
      like.append(icon('heart'), el('span', '', '')); like.title = 'Like'; if (dislike) { dislike.append(icon('down2')); dislike.title = 'Dislike'; }
      count.title = 'Who liked it'; acts.append(like); if (dislike) acts.append(dislike); acts.append(count);
      if (own(node, 'reply_btn')) acts.append(btn('Reply', () => reply(node, row, name), 'sa-act'));
      const more = btn('', () => press(own(node, 'circles')), 'sa-act'); more.append(icon('more')); more.title = 'Favorite, subscribe, hide, link'; acts.append(more);
      if (data(node, 'username') === window.username && own(node, 'delete_btn')) acts.append(btn('Delete', () => press(own(node, 'delete_btn')), 'sa-act sa-danger'));
      body.append(head, text, acts, kids); row.append(keptFace(node), body);
      row.parts = { date, like, count, kids, text, said: own(node, 'status_txt')?.textContent };
      nodes.set(node, row); return row;
    }
    function reply(node, row, name) {
      replying?.remove(); replying = el('form', 'sa-post sa-replyf'); const text = el('textarea'), send = el('button', 'sa-btn sa-go', 'Reply'); send.type = 'submit'; text.rows = 2; text.placeholder = `Reply to ${name}`; text.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape') { replying?.remove(); replying = null; } });
      const form = replying;
      // The draft stays until DuelingBook closed its own reply box (a refusal or a Cancel keeps both).
      form.addEventListener('submit', event => {
        event.preventDefault(); if (!text.value.trim() || locked()) return;
        const native = () => doc.getElementById('post_reply'), id = data(node, 'id');
        if (!native() || !displayed(native()) || data(native(), 'id') !== id) press(own(node, 'reply_btn'));
        const field_ = one('#post_reply .status_txt'), go_ = one('#post_reply .post_btn');
        if (!field_ || !go_) { toast('DuelingBook did not open the reply.'); return; }
        field_.value = text.value; press(go_); form.sa_sent = Date.now();
      });
      form.append(text, send); row.parts.kids.before(form); text.focus();
    }
    function refreshItem(node) {
      const row = item(node), p = row.parts; setText(p.date, clean(own(node, 'date_txt')?.textContent));
      const likes = clean(own(node, 'likes')?.textContent) || (Number(data(own(node, 'likes'), 'total')) || ''); setText(p.count, String(likes || '')); p.count.hidden = !p.count.textContent;
      p.like.classList.toggle('sa-on', data(own(node, 'like_btn'), 'liked') === true);
      const said = own(node, 'status_txt')?.textContent; if (said !== p.said) { p.said = said; p.text.replaceChildren(); richText(own(node, 'status_txt') || el('i'), p.text); }
      const replies = own(node, 'replies'); setChildren(p.kids, replies ? [...replies.children].filter(n => n.classList.contains('status')).map(refreshItem) : []);
      return row;
    }
    let feedAt = 0;
    function update() {
      if (box.post.sa_wait && !dialogNode() && !one('#post_status .status_txt')?.value) { box.post.text.value = ''; box.post.sa_wait = false; }
      if (replying?.sa_sent && Date.now() - replying.sa_sent > 600 && !dialogNode() && !locked()) { const box_ = doc.getElementById('post_reply'); if (!box_ || !displayed(box_) || !(data(box_, 'id') > 0)) { replying.remove(); replying = null; } else replying.sa_sent = 0; }
      // The feed is read once a second: its own text (times, likes) changes slowly.
      if (Date.now() - feedAt > 900 || !feed.childElementCount) {
        feedAt = Date.now();
        const list_ = all('#statuses_content>.status');
        if (list_.length) setChildren(feed, list_.filter(n => !n.classList.contains('hidden')).map(refreshItem));
        else if (!one('.sa-hint', feed)) feed.replaceChildren(el('p', 'sa-hint', 'No status yet.'));
      }
      const tourneys = all('#tourneys .tourney'), videos = all('#videos .video'), sig = JSON.stringify([tourneys.map(t => t.textContent.length + clean(one('.name_txt', t)?.textContent)), videos.map(v => data(v, 'id'))]);
      if (sig === tabSig) return; tabSig = sig;
      const out = [];
      if (tourneys.length) { const c = card_('Official tournaments', 'trophy'); for (const t of tourneys.slice(0, 12)) { const b = btn('', () => press(one('.name_txt', t)), 'sa-li'); b.append(el('b', '', clean(one('.name_txt', t)?.textContent)), el('small', '', [clean(one('.hosted_by_txt', t)?.textContent), clean(one('.date_txt', t)?.textContent), clean(one('.members_txt', t)?.textContent), clean(one('.progress_txt', t)?.textContent)].filter(Boolean).join(' · '))); c.append(b); } out.push(c); }
      if (videos.length) { const c = card_('Videos', 'play'); for (const v of videos.slice(0, 10)) { const link = one('.title_txt a', v), a = el('a', 'sa-li'); if (!link || !/^https:/.test(link.href)) continue; a.href = link.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.append(el('b', '', clean(link.textContent)), el('small', '', [clean(one('.channel_txt', v)?.textContent), clean(one('.views_txt', v)?.textContent)].filter(Boolean).join(' · '))); c.append(a); } out.push(c); }
      aside.replaceChildren(...out); box.classList.toggle('sa-noaside', !out.length);
    }
    function card_(title, pic) { const c = el('section', 'sa-card'), h = el('h3'); h.append(icon(pic), el('span', '', title)); c.append(h); return c; }
    return { title: 'Home', build, update };
  })();

  // ---- A player's profile --------------------------------------------------------------------------------------
  pages.profile_viewer = (() => {
    const P = '#profile_viewer', FORMATS = [['', 'Advanced', 'Advanced'], ['genesys_', 'Genesys', 'Genesys Format'], ['edison_', 'Edison', 'Edison Format'], ['goat_', 'Goat', 'Goat Format']];
    let box = null, d = {}, seen = null, rows = new WeakMap(), ranks = new Map(), asked = null, textSig = '', friendSig = '', thumbSig = '', socialSig = '', tab = 'overview', sent = false;
    const own = (node, cls) => [...(node?.children || [])].find(c => c.classList.contains(cls)) || null;
    const raw = () => (window.profile_data && typeof window.profile_data === 'object' ? window.profile_data : {}), who = () => String(window.currentProfile || '');
    const say = (cls, root_ = P) => clean(one(`${root_} ${cls}`)?.textContent);
    // The player's own page as they laid it out: DuelingBook's cleaned copy, with colours, sizes and pictures, without anything that runs.
    const LOOK = ['color', 'fontSize', 'fontWeight', 'fontStyle', 'textDecoration', 'textAlign'];
    function pageText(from, into, depth = 0) {
      for (const node of from.childNodes) {
        if (node.nodeType === 3) { into.append(doc.createTextNode(node.textContent)); continue; }
        if (node.nodeType !== 1 || depth > 40) continue;
        const tag = node.tagName;
        if (tag === 'BR') { into.append(el('br')); continue; }
        if (/^(?:SCRIPT|STYLE|OBJECT|EMBED|FORM|INPUT|BUTTON|TEXTAREA|SELECT|LINK|META)$/.test(tag)) continue;
        if (/^(?:IFRAME|VIDEO|AUDIO)$/.test(tag)) { const src = node.getAttribute('src') || one('source', node)?.getAttribute('src') || ''; if (/^https:\/\//.test(src)) { const a = el('a', 'sa-a', 'Video or music (opens in a new tab)'); a.href = src; a.target = '_blank'; a.rel = 'noopener noreferrer'; into.append(a, el('br')); } continue; }
        if (tag === 'IMG') { const safe = window.DBLiteRules?.pageImage?.(node.getAttribute('src')); if (safe) { const img = el('img', 'sa-simg'); img.loading = 'lazy'; img.alt = ''; img.src = safe; into.append(img); } continue; }
        let n = null;
        if (tag === 'A' && /^https?:/.test(node.href)) { n = el('a', 'sa-a'); n.href = node.href; n.target = '_blank'; n.rel = 'noopener noreferrer'; }
        else n = el(/^(?:B|STRONG)$/.test(tag) ? 'b' : /^(?:I|EM)$/.test(tag) ? 'em' : /^(?:DIV|P|CENTER|H[1-6]|UL|OL|LI|TABLE|TR)$/.test(tag) ? 'div' : 'span');
        for (const key of LOOK) { const v = node.style?.[key]; if (v && !/url|expression/i.test(v)) n.style[key] = key === 'fontSize' ? `clamp(11px, ${v}, 34px)` : v; }
        if (tag === 'FONT') { const c = node.getAttribute('color'); if (c && /^#?[a-z0-9]+$/i.test(c)) n.style.color = c; }
        if (tag === 'CENTER') n.style.textAlign = 'center';
        if (tag === 'LI') n.textContent = '• ';
        pageText(node, n, depth + 1); into.append(n);
      }
    }
    // A place in the rankings is asked for one format at a time, on DuelingBook's own switch.
    function askRank(format, match) {
      if (locked() || typeof window.statsNextE !== 'function') return;
      if (['.match_ranking_txt', '.single_ranking_txt'].some(c => /Calculating/.test(say(`.stats ${c}`)))) { toast('One place at a time: the last one is still being worked out.'); return; }
      for (let n = 0; n < 6 && say('.stats .format_txt') !== format; n++) window.statsNextE();
      if (say('.stats .format_txt') !== format) { toast('DuelingBook has no ranking for that format.'); return; }
      asked = { format, match, name: who() }; press(one(`${P} .stats ${match ? '.match_ranking_txt' : '.single_ranking_txt'}`)); update();
    }
    function readRank() {
      if (!asked || asked.name !== who()) { asked = null; return; }
      const text = say(`.stats ${asked.match ? '.match_ranking_txt' : '.single_ranking_txt'}`);
      if (say('.stats .format_txt') !== asked.format || !text || /Calculat/.test(text)) return;
      ranks.set(`${asked.format}|${asked.match}`, text); asked = null;
    }
    function table() {
      const p = raw(), t = el('div', 'sa-ptable'), cells = [], cell = (text, cls = '') => { const c = el('span', cls, text); t.append(c); return c; };
      cell(''); for (const h of ['Rating', 'Experience', 'Won', ...(p.show_losses ? ['Lost', 'Drawn'] : []), 'Place']) cell(h, 'sa-ph');
      t.style.setProperty('--cols', p.show_losses ? 6 : 4);
      let any = 0;
      for (const [pre, name, format] of FORMATS) for (const [kind, word, match] of [['match', 'matches', true], ['single', 'singles', false]]) {
        const v = key => Number(p[`${pre}${kind}_${key}`]) || 0, played = v('experience') || v('wins') || v('losses');
        if (!played) continue; any++;
        const lead = cell('', 'sa-pf'); lead.append(el('b', '', name), el('small', '', word));
        cell(String(v('rating')), 'sa-pr1'); cell(String(v('experience'))); cell(String(v('wins')));
        if (p.show_losses) { cell(String(v('losses'))); cell(String(v('draws'))); }
        const key = `${format}|${match}`, b = btn('', () => askRank(format, match), 'sa-plainb'); b.sa_key = key; b.sa_at = { format, match }; t.append(b); cells.push(b);
      }
      if (!any) { t.replaceChildren(el('p', 'sa-hint', 'No rated or counted duel yet.')); }
      t.cells = cells; return t;
    }
    function comment(node) {
      let r = rows.get(node); if (r) return r;
      const name = clean(own(node, 'username_txt')?.textContent); r = el('div', 'sa-comment');
      const head = el('div', 'sa-chead'), text = el('div', 'sa-ctext'), acts = el('div', 'sa-cacts'), b = btn(name, () => profile(name), 'sa-name'), like = btn('', () => press(own(node, 'like_btn')), 'sa-plainb sa-like'), count = btn('', () => press(own(node, 'likes')), 'sa-plainb');
      like.append(icon('heart')); like.title = 'Like'; count.title = 'Who liked it';
      head.append(face(own(node, 'avatar')), b, el('small', '', clean(own(node, 'date_txt')?.textContent)), acts); richText(own(node, 'comment_txt') || el('i'), text);
      const reply = own(node, 'reply_btn'), del = own(node, 'delete_btn');
      acts.append(like, count); if (reply) acts.append(btn('Reply', () => { press(reply); d.text.focus(); update(); }, 'sa-plainb')); if (del) acts.append(btn('Delete', () => press(del), 'sa-plainb'));
      r.append(head, text); r.sa_sync = () => { like.classList.toggle('sa-on', data(own(node, 'like_btn'), 'liked') === true); setText(count, clean(own(node, 'likes')?.textContent)); };
      rows.set(node, r); return r;
    }
    // DuelingBook puts the rows of its long lists in as its own list scrolls: scrolled for it, as far as ours is read.
    function pull() {
      if (tab === 'overview' || locked() || window[tab === 'friends' ? 'friendsLoaded' : 'commentsLoaded'] !== true) return;
      const c = one(`${P} #all_${tab} .content`), sel = tab === 'friends' ? '.friend_item' : '.comment'; if (!c || !$q(c)) return;
      for (let n = 0; n < 40 && d.scroll.scrollTop + d.scroll.clientHeight > d.scroll.scrollHeight - 200; n++) {
        const before = all(sel, c).length, left = tab === 'friends' ? list(window.profileFriends).length : list(window.comments_data).length; if (!left) break;
        const v = one('.os_viewport', c) || c; v.scrollTop = v.scrollHeight; try { $q(c).scrollTop?.($q(c).scrollMax?.() ?? 0); } catch {}
        $q(c).trigger('scroll'); if (all(sel, c).length === before) break;
        if (n % 6 === 5) draw();
      }
      draw();
      const more = one(`${P} .view_more_comments_btn`); if (tab === 'comments' && !list(window.comments_data).length && more && more.style.display !== 'none' && d.scroll.scrollTop > 40) press(more);
    }
    function setTab(next) {
      if (next === tab) return;
      if (tab !== 'overview') press(one(`${P} .back_to_profile_btn`));
      tab = next;
      if (next === 'comments' && window.total_comments > 10) press(one(`${P} .view_all_comments_btn`)) || call('viewAllComments');
      if (next === 'friends') call('viewAllFriends');
      box.dataset.tab = tab; update();
    }
    function build() {
      box = el('div', 'sa-profile');
      const left = el('aside', 'sa-pleft'), main = el('div', 'sa-pmain');
      d.pic = el('div', 'sa-ppic'); d.img = el('img'); d.img.alt = ''; d.pic.append(d.img);
      const turn = (text, cls, title) => { const b = proxy(text, `${P} ${cls}`, 'sa-pturn', { follow: true }); b.title = title; return b; };
      d.pic.append(turn('‹', '.prev_thumb_btn', 'Previous picture'), turn('›', '.next_thumb_btn', 'Next picture'), proxy('Show the picture (NSFW)', `${P} .nsfw_btn`, 'sa-btn sa-pnsfw', { follow: true }));
      d.name = el('h2'); d.state = el('div', 'sa-pstate'); d.facts = el('div', 'sa-pfacts'); d.social = el('div', 'sa-psocial'); d.acts = el('div', 'sa-pacts');
      const act = (text, cls, pic, main_) => { const b = proxy(text, `${P} .social_buttons ${cls}`, `sa-btn${main_ ? ' sa-go' : ''}`, {}); b.prepend(icon(pic)); const sync = b.sync; b.sync = () => { sync(); const n = one(`${P} .social_buttons ${cls}`); b.hidden = !n || n.style.display === 'none'; }; b.sync(); return b; };
      d.acts.append(act('Message', '.send_pm_btn', 'messages', true), act('Watch their duel', '.watch_duel_btn', 'eye'), act('Add friend', '.add_friend_btn', 'people'), act('Accept friend request', '.accept_request_btn', 'people', true), act('Take back friend request', '.revoke_friend_btn', 'people'), act('Follow', '.follow_btn', 'star'), act('Unfollow', '.unfollow_btn', 'star'),
        act('Unblock', '.unblock_user_btn', 'lock'));
      const more = btn('More', (event, b) => menu(b, [
        ...[['Remove friend', '.delete_friend_btn', 'people', true], ['Block', '.block_user_btn', 'lock', true]].map(([text, cls, pic, danger]) => { const n = one(`${P} .social_buttons ${cls}`); return n && n.style.display !== 'none' && { icon: pic, text, danger, run: () => press(n) }; }),
        ...[['Note', '.add_note_btn'], ['Clear this profile', '.clear_profile_btn'], ['Remove the picture', '.remove_btn']].map(([text, cls]) => { const n = one(`${P} ${cls}`); return n && displayed(n) && { icon: 'pen', text, run: () => press(n) }; }),
        { icon: 'link', text: 'Copy the name', run: () => navigator.clipboard?.writeText(who()).then(() => toast('Copied.'), () => {}) },
      ].filter(Boolean)), 'sa-btn'); more.prepend(icon('more')); d.acts.append(more);
      d.song = btn('', () => press([one(`${P} #profile_song .play_btn`), one(`${P} #profile_song .pause_btn`)].find(n => n && displayed(n))), 'sa-btn sa-psong'); d.song.hidden = true;
      left.append(d.pic, d.name, d.state, d.facts, d.acts, d.song, d.social);
      const top = el('div', 'sa-ptop'), find = el('form', 'sa-pfind'), input = el('input'); d.find = input; input.placeholder = 'Find a player'; input.setAttribute('aria-label', 'Find a player'); input.autocomplete = 'off'; input.setAttribute('list', 'sa-profile-names');
      d.names = el('datalist'); d.names.id = 'sa-profile-names'; input.addEventListener('focus', () => d.names.replaceChildren(...online().slice(0, 800).map(u => { const o = el('option'); o.value = u.name; return o; })));
      input.addEventListener('keydown', event => event.stopPropagation()); find.append(icon('search'), input, d.names);
      find.addEventListener('submit', event => { event.preventDefault(); const name = input.value.trim(); if (name && !locked()) { openProfile(name); input.value = ''; input.blur(); } });
      d.tabs = el('div', 'sa-ltabs'); for (const [key, text] of [['overview', 'Profile'], ['comments', 'Comments'], ['friends', 'Friends']]) { const b = btn(text, () => setTab(key), 'sa-tab'); b.dataset.key = key; d.tabs.append(b); }
      const backGame = proxy('Back to the duel', `${P} .dblite-return-game`, 'sa-btn sa-go', { follow: true }), back = proxy('Back', () => [...all(`${P} .room_exit_btn`)].find(n => shown(n)) || one(`${P} #profile_content .room_exit_btn`), 'sa-btn'); back.prepend(icon('out'));
      top.append(d.tabs, find, backGame, back);
      d.stats = el('section', 'sa-card sa-pstats'); d.page = el('section', 'sa-card sa-ppage'); d.page.append(el('h3', '', 'About')); d.text = null; d.body = el('div', 'sa-pbody'); d.page.append(d.body);
      d.friends = el('section', 'sa-card sa-pfriends'); d.comments = el('section', 'sa-card sa-pcomments'); d.ch = el('h3'); d.list = el('div', 'sa-clist');
      const form = el('form', 'sa-post'); d.text = el('textarea'); d.text.rows = 2; d.text.maxLength = 2000; d.text.placeholder = 'Post a comment'; d.text.setAttribute('aria-label', 'Post a comment'); d.text.addEventListener('keydown', event => event.stopPropagation());
      d.send = el('button', 'sa-btn sa-go', 'Post'); d.send.type = 'submit'; d.reply = btn('', () => { const cb = one('#profile_bottom .reply_cb'); if (cb) { cb.checked = false; changed(cb); update(); } }, 'sa-plainb'); d.reply.hidden = true;
      form.append(d.reply, d.text, d.send); d.form = form;
      form.addEventListener('submit', event => { event.preventDefault(); const t = one('#profile_bottom .comment_txt'), b = one('#profile_bottom .post_comment_btn'); if (!d.text.value.trim() || !t || !b || t.disabled || locked()) return; t.value = d.text.value; press(b); sent = true; });
      d.comments.append(d.ch, form, d.list);
      d.scroll = el('div', 'sa-pscroll'); d.scroll.append(d.stats, d.page, d.friends, d.comments); main.append(top, d.scroll);
      d.scroll.addEventListener('scroll', pull);
      box.append(left, main); box.dataset.tab = tab;
      return box;
    }
    function update() { draw(); pull(); }
    function draw() {
      const p = raw(), name = who(); if (!box || !name) return;
      if (p !== seen) { seen = p; ranks = new Map(); asked = null; tab = 'overview'; box.dataset.tab = tab; textSig = friendSig = thumbSig = socialSig = ''; sent = false; d.text.value = ''; d.scroll.scrollTop = 0; d.stats.replaceChildren(el('h3', '', 'Duels'), d.table = table()); }
      setText(d.name, name);
      const frozen = /Frozen|Banned/.exec(say('.stats .status_txt'))?.[0], u = stateOf(name), status = say('.stats .status_txt');
      setText(d.state, frozen || (status === 'Online' || u ? (u?.away ? 'Away' : 'Online') : status || 'Offline')); d.state.dataset.s = frozen ? 'bad' : /^(?:Online|Away)$/.test(d.state.textContent) ? d.state.textContent.toLowerCase() : '';
      const facts = [['Last seen', say('.stats .last_seen_txt')], ['Registered', say('.stats .registered_txt')], ['Profile views', say('.views_txt')]].filter(([, v]) => v), fs = JSON.stringify(facts);
      if (d.factSig !== fs) { d.factSig = fs; d.facts.replaceChildren(...facts.map(([k, v]) => { const r = el('div'); r.append(el('span', '', k), el('b', '', v)); return r; })); }
      const native = one(`${P} .profile_avatar .image`), hidden = !native || native.style.display === 'none' || /(?:loading|blank)\./.test(native.getAttribute('src') || '');
      const safe = !hidden ? window.DBLiteRules?.pageImage?.(String(native.getAttribute('src') || '')) : null;
      if (safe) { if (d.img.getAttribute('src') !== safe) d.img.src = safe; d.img.hidden = false; } else d.img.hidden = true;
      d.pic.dataset.letter = name.slice(0, 1).toUpperCase();
      readRank();
      for (const b of d.table?.cells || []) { const on = asked && asked.format === b.sa_at.format && asked.match === b.sa_at.match; setText(b, on ? '…' : ranks.get(b.sa_key) || 'Show'); b.title = 'Place in the rankings'; b.classList.toggle('sa-known', ranks.has(b.sa_key)); }
      const text = one(`${P} .profile_txt`), inner = text && (one('.os_viewport', text) || text), sig = inner ? inner.innerHTML : '';
      if (sig !== textSig) { textSig = sig; d.body.replaceChildren(); if (inner) pageText(inner, d.body); d.page.hidden = !d.body.textContent.trim() && !one('img', d.body); }
      const song = one(`${P} #profile_song`), songOn = !!song && displayed(song); if (d.song.hidden === songOn) d.song.hidden = !songOn;
      if (songOn) { const t = `${displayed(one('.pause_btn', song)) ? 'Stop' : 'Play'}: ${clean(one('.name_txt', song)?.textContent) || 'song'}`; if (d.song.dataset.t !== t) { d.song.dataset.t = t; d.song.replaceChildren(icon('sound'), el('span', '', t)); } }
      const social = all(`${P} .social .social_btn`), ss = social.map(n => `${data(n, 'site')}${data(n, 'link')}`).join('|');
      if (ss !== socialSig) { socialSig = ss; d.social.replaceChildren(...social.map(n => { const site = String(data(n, 'site') || ''), link = String(data(n, 'link') || ''), word = (site === 'twitter' ? 'X' : site.replace(/_/g, ' ')).replace(/^./, c => c.toUpperCase()); if (/^https:\/\//.test(link)) { const a = el('a', 'sa-plainb', word); a.href = link; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.title = link; return a; } const b = btn(word, () => press(n), 'sa-plainb'); return b; })); }
      // Friends: eight here, everyone on their tab (asked from the server only then).
      const total = Number(raw().total_friends) || 0, names = tab === 'friends' && window.friendsLoaded === true ? [...new Set(all(`${P} #all_friends .friend_item .username_txt`).map(n => clean(n.textContent)))] : list(raw().friends).slice(0, 8).map(f => String(f?.username || f?.u || '')).filter(Boolean), gs = `${tab}|${names.join('|')}`;
      if (gs !== friendSig) { friendSig = gs; d.friends.replaceChildren(el('h3', '', total ? `Friends · ${total}` : 'No friend yet')); const grid = el('div', 'sa-fgrid'); for (const n of names) { const b = btn('', () => profile(n), 'sa-pr'); b.append(dotOf(n), el('span', 'sa-nm', n)); grid.append(b); } d.friends.append(grid); if (tab === 'overview' && total > names.length) d.friends.append(btn('All friends', () => setTab('friends'), 'sa-plainb')); }
      for (const b of d.tabs.children) { b.classList.toggle('sa-on', b.dataset.key === tab); const n = b.dataset.key === 'comments' ? Number(window.total_comments) || 0 : b.dataset.key === 'friends' ? total : 0; setText(b, { overview: 'Profile', comments: `Comments${n ? ` ${n}` : ''}`, friends: `Friends${n ? ` ${n}` : ''}` }[b.dataset.key]); }
      const full = all(`${P} #all_comments .content .comment`), here = tab === 'comments' && full.length ? full : all(`${P} #profile_body .comments>.comment`);
      const out = here.map(n => { const r = comment(n); r.sa_sync(); return r; }); setChildren(d.list, out);
      setText(d.ch, Number(window.total_comments) ? `Comments · ${window.total_comments}` : 'No comment yet');
      if (d.all) d.all.remove(); if (tab === 'overview' && Number(window.total_comments) > here.length) { d.all ||= btn('All comments', () => setTab('comments'), 'sa-plainb'); d.comments.append(d.all); }
      const t = one('#profile_bottom .comment_txt'), no = !t || t.disabled || t.readOnly || t.classList.contains('readonly'); if (d.text.disabled !== no) { d.text.disabled = d.send.disabled = no; } d.text.placeholder = no && t?.value ? t.value : 'Post a comment';
      const cb = one('#profile_bottom .reply_cb'), replying = !!cb && cb.checked && cb.style.display !== 'none', rt = replying ? `${say('.reply_lbl', '#profile_bottom')} ×` : ''; if (d.reply.hidden === replying) d.reply.hidden = !replying; if (replying) { setText(d.reply, rt); d.reply.title = 'Not a reply'; }
      if (sent && t && !t.value && !locked()) { sent = false; d.text.value = ''; }
    }
    return { title: 'Profile', build, update, enter() { if (box) { tab = 'overview'; box.dataset.tab = tab; } } };
  })();

  // ---- My profile ----------------------------------------------------------------------------------------------
  pages.my_profile = (() => {
    const P = '#my_profile', d = {}; let box = null, tab = 'about', start = null, gridSig = '', socialSig = '', thumbSig = '', cells = new Map();
    const pic = () => one(`${P} .profile_avatar`), sleeve = () => one(`${P} #sleeve`), text = () => one(`${P} .profile_txt`), usable_ = n => !!n && n.style.display !== 'none';
    const state = () => `${data(pic(), 'id')}|${data(sleeve(), 'id')}`;
    const image = n => window.DBLiteRules?.pageImage?.(String(n?.getAttribute('src') || '')) || '';
    const free = need => !(Number(need) > 0) || !!window.customs;
    const arr = name => list(window[name]).map(n => n?.[0] || n).filter(n => n?.nodeType === 1);
    function show(img, n) { const safe = image(n) && window.DBLiteRules?.pageImage?.(String(n.getAttribute('src') || '')); if (!safe) { img.hidden = true; return; } if (img.getAttribute('src') !== safe) img.src = safe; img.hidden = img === d.img && d.bad === safe; }
    // A choice: its picture, what it asks for, and DuelingBook's own click.
    function cell(n, kind) {
      let c = cells.get(n); if (c) return c;
      const need = Number(data(n, kind === 'pic' ? 'wins_needed' : 'exp_needed')) || 0, mine = Number(kind === 'pic' ? window.total_wins : window.total_exp) || 0, locked_ = need > mine && !free(need);
      c = btn('', () => { if (!locked()) { press(n); update(); } }, `sa-pick sa-pick-${kind}${locked_ ? ' sa-locked' : ''}`); c.disabled = locked_;
      const img = el('img'); img.loading = 'lazy'; img.alt = ''; show(img, one(kind === 'pic' ? 'img' : '.image', n)); c.append(img);
      if (locked_) c.append(el('span', '', `${need} ${kind === 'pic' ? 'wins' : 'experience'}`)); c.title = locked_ ? `Needs ${need} ${kind === 'pic' ? 'wins' : 'experience'}; you have ${mine}` : need ? `Unlocked at ${need} ${kind === 'pic' ? 'wins' : 'experience'}` : '';
      c.sa_id = data(n, 'id'); cells.set(n, c); return c;
    }
    function setTab(next) { tab = next; box.dataset.tab = next; if (next === 'sleeve') call('createSleeves'); gridSig = ''; update(); }
    function build() {
      box = el('div', 'sa-profile sa-mine');
      const left = el('aside', 'sa-pleft'), main = el('div', 'sa-pmain'), top = el('div', 'sa-ptop');
      d.pic = el('div', 'sa-ppic'); d.img = el('img'); d.img.alt = ''; d.img.addEventListener('error', () => { d.img.hidden = true; d.bad = d.img.getAttribute('src'); }); d.pic.append(d.img, proxyTurn('‹', '.prev_thumb_btn', 'Previous of your pictures'), proxyTurn('›', '.next_thumb_btn', 'Next of your pictures'));
      d.name = el('h2'); d.sleeve = el('img', 'sa-psleeve'); d.sleeve.alt = 'Your sleeve';
      const view = btn('See it as others do', () => openProfile(window.username), 'sa-btn'); view.prepend(icon('eye'));
      const acts = el('div', 'sa-pacts'), s1 = btn('', () => setTab('sleeve'), 'sa-psleeveb'); s1.title = 'Change your sleeve'; s1.append(d.sleeve, el('span', '', 'Sleeve')); acts.append(view);
      d.don = el('p', 'sa-hint'); d.don.hidden = true;
      const redeem = proxy('Redeem a donation', `${P} .redeem_btn`, 'sa-plainb', { follow: true }), info = proxy('Find my transaction', `${P} .info_btn`, 'sa-plainb', { follow: true });
      left.append(d.pic, d.name, acts, s1, d.don, redeem, info);
      d.tabs = el('div', 'sa-ltabs'); for (const [key, t] of [['about', 'About you'], ['pic', 'Picture'], ['sleeve', 'Sleeve'], ['links', 'Links']]) { const b = btn(t, () => setTab(key), 'sa-tab'); b.dataset.key = key; d.tabs.append(b); }
      d.note = el('span', 'sa-unsaved', 'Not saved yet'); d.note.hidden = true;
      d.save = btn('Save', () => { const n = one(`${P} .save_btn`); if (n && usable(n)) { press(n); d.sentAt = Date.now(); } }, 'sa-btn sa-go'); d.save.prepend(icon('save'));
      const back = proxy('Back', `${P} .room_exit_btn`, 'sa-btn'); back.prepend(icon('out')); top.append(d.tabs, d.note, d.save, back);
      d.about = el('section', 'sa-mpane'); d.about.dataset.pane = 'about'; d.text = el('textarea', 'sa-mtext'); d.text.placeholder = 'Say something about yourself: your decks, where you play, who to thank…'; d.text.setAttribute('aria-label', 'Your profile text'); d.text.spellcheck = true;
      d.text.addEventListener('keydown', event => event.stopPropagation());
      d.text.addEventListener('input', () => { const t = text(); if (!t || locked()) return; t.value = d.text.value; window.unsavedChanges = true; $q(t)?.trigger?.('keyup'); update(); });
      const html = field(`${P} .html_cb`, { label: 'Use HTML' }); const sync = html.sync; html.sync = () => { sync(); html.hidden = !usable_(one(`${P} .html_cb`)); }; d.about.append(d.text, html);
      d.grid = el('section', 'sa-mpane sa-mgrid'); d.grid.dataset.pane = 'grid';
      d.own = el('div', 'sa-mown'); d.owncells = el('div', 'sa-mcells');
      const upload = (t, sel) => { const b = btn(t, () => { const n = one(sel); if (n) n.click(); }, 'sa-btn'); b.prepend(icon('up')); return b; };
      d.up = upload('Upload a picture', `${P} .upload_avatar_btn`); d.upS = upload('Upload a sleeve', `${P} .upload_btn`);
      d.rm = proxy('Remove this picture', `${P} .remove_btn`, 'sa-btn', { follow: true }); d.nsfw = field(`${P} .nsfw_cb`, { label: 'NSFW picture' }); const ns = d.nsfw.sync; d.nsfw.sync = () => { ns(); d.nsfw.hidden = !usable_(one(`${P} .nsfw_cb`)) || tab !== 'pic'; };
      d.del = btn('Delete this sleeve', () => press(one('#sleeve_select .delete_sleeve_btn')), 'sa-btn'); d.find = null;
      d.own.append(d.owncells, d.up, d.upS, d.rm, d.del, d.nsfw); d.cells = el('div', 'sa-mcells'); d.hint = el('p', 'sa-hint'); d.grid.append(d.own, d.hint, d.cells);
      d.links = el('section', 'sa-mpane'); d.links.dataset.pane = 'links'; d.linkRows = el('div', 'sa-mlinks'); const add = btn('Add a link', () => press(one(`${P} #add_social_btn`)), 'sa-btn'); add.prepend(icon('plus')); d.links.append(d.linkRows, add);
      d.scroll = el('div', 'sa-mscroll'); d.scroll.append(d.about, d.grid, d.links); main.append(top, d.scroll); box.append(left, main); box.dataset.tab = tab;
      return box;
    }
    function proxyTurn(t, cls, title) { const b = proxy(t, `${P} ${cls}`, 'sa-pturn', { follow: true }); b.title = title; return b; }
    function update() {
      if (!box) return; const t = text(), name = String(window.username || '');
      setText(d.name, name); d.pic.dataset.letter = name.slice(0, 1).toUpperCase();
      const shownPic = one('.image', pic() || box); if (shownPic && /(?:loading|blank)\./.test(shownPic.getAttribute('src') || '')) d.img.hidden = true; else show(d.img, shownPic);
      show(d.sleeve, one(`${P} #sleeve .image`));
      if (t && doc.activeElement !== d.text && d.text.value !== t.value) d.text.value = t.value;
      // What was there when the page came: DuelingBook fills it in a moment after.
      if (start === null && Number(data(sleeve(), 'id')) > 0) start = state();
      if (d.sentAt && !locked() && !dialogNode() && window.unsavedChanges !== true && Date.now() - d.sentAt > 400) { start = state(); d.sentAt = 0; }
      const changed_ = window.unsavedChanges === true && t && t.value !== window.profileBodyState || start !== null && start !== state(); if (d.note.hidden === changed_) d.note.hidden = !changed_;
      const don = one(`${P} .donation_txt`), dt = usable_(don) ? clean(don.textContent) : ''; setText(d.don, dt); d.don.hidden = !dt;
      for (const b of d.tabs.children) b.classList.toggle('sa-on', b.dataset.key === tab);
      if (tab === 'pic' || tab === 'sleeve') {
        const nodes = arr(tab === 'pic' ? 'avatars_arr' : 'sleeves_arr'), sig = `${tab}|${nodes.length}|${window.total_wins}|${window.total_exp}|${!!window.customs}`;
        if (sig !== gridSig) { gridSig = sig; cells = new Map(); thumbSig = ''; const all_ = nodes.map(n => cell(n, tab)), open = all_.filter(c => !c.disabled); d.cells.replaceChildren(...open, ...all_.filter(c => c.disabled)); d.cells.className = `sa-mcells sa-m${tab}`; setText(d.hint, `${open.length} of ${all_.length} ${tab === 'pic' ? `pictures with your ${Number(window.total_wins) || 0} wins` : `sleeves with your ${Number(window.total_exp) || 0} experience`}`); d.hint.hidden = !all_.length; }
        const now = String(data(tab === 'pic' ? pic() : sleeve(), 'id')); const current_ = tab === 'pic' && !(Number(now) > 0) ? shownPic?.getAttribute('src') : ''; for (const c of cells.values()) c.classList.toggle('sa-on', current_ ? c.querySelector('img')?.getAttribute('src') === current_ : String(c.sa_id) === now);
        // Pictures of your own (donators).
        const thumbs = tab === 'pic' && usable_(one(`${P} .thumbs`)) ? all(`${P} .thumbs .thumbnail`) : [], ts = thumbs.map(n => one('img', n)?.getAttribute('src')).join('|');
        if (ts !== thumbSig) { thumbSig = ts; d.owncells.replaceChildren(...thumbs.map(n => { const b = btn('', () => press(n), 'sa-pick sa-pick-pic'), img = el('img'); img.alt = ''; const src = one('img', n); if (src && !/blank\./.test(src.getAttribute('src') || '')) show(img, src); else { img.hidden = true; b.append(el('span', '', 'Empty')); } b.append(img); return b; })); }
        d.owncells.hidden = !thumbs.length; d.up.hidden = tab !== 'pic' || !thumbs.length; d.upS.hidden = tab !== 'sleeve' || !usable_(one(`${P} .upload_btn`)); const del = one('#sleeve_select .delete_sleeve_btn'); d.del.hidden = tab !== 'sleeve' || !del || del.style.display === 'none' || !list(window.custom_sleeves_arr).includes(Number(now)); if (tab === 'sleeve') d.rm.hidden = true;
      }
      if (tab === 'links') {
        const nodes = all(`${P} .social .social_btn`).filter(n => n.id !== 'add_social_btn'), ls = nodes.map(n => `${data(n, 'site')}=${data(n, 'link')}`).join('|');
        if (ls !== socialSig) { socialSig = ls; d.linkRows.replaceChildren(...(nodes.length ? nodes.map(n => { const site = String(data(n, 'site') || ''), r = el('div', 'sa-person'), word = (site === 'twitter' ? 'X' : site.replace(/_/g, ' ')).replace(/^./, c => c.toUpperCase()); r.append(el('b', '', word), el('span', 'sa-mlink', String(data(n, 'link') || '')), btn('Change', () => press(n), 'sa-plainb'), btn('Remove', () => { try { $q(n)?.trigger('contextmenu'); } catch (error) { warn(error); } }, 'sa-plainb')); return r; }) : [el('p', 'sa-hint', 'No link yet: Discord, YouTube, Master Duel and others.')])); }
      }
    }
    return { title: 'My profile', build, update, enter() { start = null; gridSig = thumbSig = ''; socialSig = null; cells = new Map(); if (d.sentAt) d.sentAt = 0; if (tab === 'sleeve') call('createSleeves'); } };
  })();

  // ---- Lists, records, rankings, messages, settings ------------------------------------------------------------
  // A page with a title, tabs to its neighbours, and rows read from DuelingBook's own rows (its buttons pressed).
  const PEOPLE_TABS = [['friends', 'Friends', 'gotoFriends'], ['friend_requests', 'Requests', 'gotoFriendRequests'], ['followed_users', 'Followed', 'gotoFollowedUsers'], ['blocked_users', 'Blocked', 'gotoBlockedUsers'], ['browse_users', 'Browse', 'gotoBrowseUsers'], ['rankings', 'Rankings', 'gotoRankings']];
  function listPage(name, { title, tabs, tools, read, row, empty }) {
    let box = null, body = null, head = null, nodes = new WeakMap(), query = '';
    return pages[name] = {
      title,
      build() {
        box = el('div', 'sa-list'); head = el('div', 'sa-lhead'); body = el('div', 'sa-rows');
        if (tabs) { const t = el('div', 'sa-ltabs'); for (const [id, text, fn] of tabs) if (typeof window[fn] === 'function') { const b = btn(text, () => { if (id !== name) go(fn); }, `sa-tab${id === name ? ' sa-on' : ''}`); t.append(b); } box.append(t); }
        const h = el('h2', '', title); head.append(h, ...(tools?.() || []));
        if (name !== 'rankings') { const find = el('input', 'sa-in'); find.placeholder = 'Find a name'; find.setAttribute('aria-label', 'Find a name'); find.addEventListener('keydown', e => e.stopPropagation()); find.addEventListener('input', () => { query = find.value.trim().toLowerCase(); this.update(); }); head.append(find); }
        box.append(head, body); box.find = head.querySelector('input.sa-in');
        return box;
      },
      enter() { query = ''; if (box?.find) box.find.value = ''; box?.querySelector('.sa-rows')?.scrollTo?.(0, 0); },
      update() {
        const found = read().map(n => n?.[0] || n).filter(n => n?.nodeType === 1), out = []; let heads = 0;
        for (const n of found) { let r = nodes.get(n); if (!r) { r = row(n); if (!r) continue; nodes.set(n, r); } r.sa_sync?.(); if (r.sa_head) heads++; if (!query || r.sa_name.toLowerCase().includes(query)) out.push(r); }
        setText(one('h2', head), `${title}${found.length > heads ? ` · ${found.length - heads}` : ''}`);
        if (!out.length) { if (!body.sa_empty) body.sa_empty = el('p', 'sa-hint', ''); setText(body.sa_empty, query ? 'Nobody by that name.' : empty); out.push(body.sa_empty); }
        setChildren(body, out);
      }
    };
  }
  // DuelingBook puts its rows in the page as its own list scrolls (taken out of item_arr): those there, then those still to come.
  const loaded = (name, sel) => { const rows = list(window.item_arr).map(n => n?.[0] || n).filter(n => n?.nodeType === 1 && n.matches(sel)), here = all(`#${name} .content ${sel}`); return [...here, ...rows.filter(n => !here.includes(n))]; };
  const dotOf = name => { const u = stateOf(name), d = el('span', `sa-dot${u ? (u.away ? ' sa-away' : ' sa-in') : ''}`); d.title = u ? (u.away ? 'Away' : 'Online') : 'Offline'; return d; };
  function personRow(node, actions) {
    const name = clean(one('.username_txt', node)?.textContent); if (!name) return null;
    const r = el('div', 'sa-person'), who = btn(name, () => profile(name), 'sa-name'); r.sa_name = name; who.title = 'Profile';
    r.append(face(one('.avatar', node)), dotOf(name), who);
    const date = clean(one('.date_txt', node)?.textContent); if (date) r.append(el('small', '', date));
    const acts = el('span', 'sa-row'); acts.append(btn('Message', () => openDm(name)));
    for (const [text, cls, go_] of actions) { const n = one(cls, node); if (n && n.style.display !== 'none') { const b = btn(text || clean(n.value || n.textContent), () => { if (n.style.display !== 'none' && usable(n)) press(n); }, `sa-btn${go_ ? ' sa-go' : ''}`); b.sa_n = n; acts.append(b); } }
    r.append(acts); r.sa_sync = () => { const gone = Number(node.style.opacity) > 0 && Number(node.style.opacity) < .6; r.classList.toggle('sa-gone', gone); for (const b of acts.children) if (b.sa_n) b.hidden = b.sa_n.style.display === 'none'; };
    return r;
  }
  for (const [name, title, empty] of [['friends', 'Friends', 'No friend yet.'], ['followed_users', 'Followed', 'You follow nobody yet.'], ['blocked_users', 'Blocked', 'Nobody is blocked.']])
    listPage(name, { title, tabs: PEOPLE_TABS, empty, read: () => loaded(name, '.friend_item2'), row: n => personRow(n, [['', '.unfollow_btn']]) });
  listPage('friend_requests', { title: 'Friend requests', tabs: PEOPLE_TABS, empty: 'No request.', read: () => loaded('friend_requests', '.friend_request'), row: n => personRow(n, [['Accept', '.accept_btn', true], ['Deny', '.deny_btn'], ['Revoke', '.revoke_btn']]),
    tools: () => { const which = field('#friend_requests .received_cb'); which.title = 'Received or sent'; return [which, proxy('Accept all', '#friend_requests .accept_all_btn', 'sa-btn', { follow: true })]; } });
  // ---- Browse, comments, tournaments ---------------------------------------------------------------------------
  pages.browse_users = (() => {
    const P = '#browse_users'; let box = null, d = {}, rows = new WeakMap();
    // DuelingBook's round buttons, as one choice.
    function radios(items, title) {
      const seg = el('div', 'sa-seg sa-bseg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', title);
      for (const [cls, text] of items) { const b = btn(text, () => { const n = one(`${P} .${cls}`); if (!n || locked()) return; try { $q(n)?.checked?.(true); } catch {} n.checked = true; press(n); changed(n); sync(); }, 'sa-segb'); b.dataset.cls = cls; seg.append(b); }
      const sync = () => { for (const b of seg.children) b.classList.toggle('sa-on', !!one(`${P} .${b.dataset.cls}`)?.checked); }; seg.sync = sync; mirrors.add(seg); sync(); return seg;
    }
    const pair = (text, a, b) => { const w = el('div', 'sa-bpair'), low = field(`${P} .${a}`, { placeholder: 'From', enter: search }), high = field(`${P} .${b}`, { placeholder: 'To', enter: search }); w.append(el('span', 'sa-fl', text), low, high); return w; };
    function search() { press(one(`${P} .search_btn`)); }
    function build() {
      box = el('div', 'sa-browse'); const aside = el('aside', 'sa-bfilters'), main = el('div', 'sa-bmain'), tabs = el('div', 'sa-ltabs');
      for (const [id, text, fn] of PEOPLE_TABS) if (typeof window[fn] === 'function') tabs.append(btn(text, () => { if (id !== 'browse_users') go(fn); }, `sa-tab${id === 'browse_users' ? ' sa-on' : ''}`));
      const go_ = btn('Search', search, 'sa-btn sa-go'); go_.prepend(icon('search'));
      const check = (cls, label_) => { const f = field(`${P} .${cls}`, { label: label_ }), sync = f.sync; f.sync = () => { sync(); const n = one(`${P} .${cls}`); f.hidden = !n || n.style.display === 'none'; }; f.sync(); return f; };
      const more = el('details', 'sa-moref'), sum = el('summary', '', 'More options'); more.append(sum,
        pair('Experience', 'rep_lower_txt', 'rep_upper_txt'), field(`${P} .location_txt`, { label: 'Location', enter: search }), field(`${P} .language_txt`, { label: 'Language', enter: search }),
        field(`${P} .social_cb`, { label: 'Social media' }), field(`${P} .distance_cb`, { label: 'Distance' }), proxy('Update my location', `${P} .update_location_btn`, 'sa-plainb'),
        el('span', 'sa-fl', 'Gender'), radios([['all_genders_rb', 'All'], ['male_rb', 'Male'], ['female_rb', 'Female']], 'Gender'), el('span', 'sa-fl', 'Orientation'), radios([['all_orientations_rb', 'All'], ['straight_rb', 'Straight'], ['gay_rb', 'Gay'], ['bi_rb', 'Bi']], 'Orientation'), check('pics_cb', 'With a picture of their own'), check('following_cb', 'Following'), check('friends_cb', 'Friends'));
      more.open = keep.get('browsemore') === '1'; more.addEventListener('toggle', () => keep.set('browsemore', more.open ? '1' : '0'));
      aside.append(field(`${P} .username_txt`, { label: 'Name', placeholder: 'Part of a name', enter: search }), check('online_cb', 'Online now only'), el('span', 'sa-fl', 'Rating in'), radios([['matches_rb', 'Matches'], ['singles_rb', 'Singles']], 'Rating in'), pair('Rating', 'rating_lower_txt', 'rating_upper_txt'),
        field(`${P} .last_seen_cb`, { label: 'Last seen', empty: 'Any time' }), field(`${P} .order_cb`, { label: 'Order' }), more, go_);
      d.head = el('h2', '', 'Browse'); d.grid = el('div', 'sa-bgrid'); d.none = el('p', 'sa-hint', 'Nobody found.'); const lead = el('div', 'sa-lhead'); lead.append(d.head); main.append(tabs, lead, d.none, d.grid); box.append(aside, main); return box;
    }
    function card(n) {
      let c = rows.get(n); if (c) return c; const name = clean(one('.username_txt', n)?.textContent); if (!name) return null;
      const lines = [...(one('.desc_txt', n)?.childNodes || [])].map(x => clean(x.textContent)).filter(Boolean), rating = lines.shift() || '';
      c = btn('', () => profile(name), 'sa-bcard'); const tx = el('span', 'sa-btx'); tx.append(el('b', '', name), el('span', '', rating.replace('/', ' / '))); for (const l of lines) tx.append(el('small', '', l)); c.append(face(one('.avatar', n)), dotOf(name), tx); rows.set(n, c); return c;
    }
    function update() {
      // The rows of the list; the pictures of those not yet scrolled to are asked for by DuelingBook as it scrolls.
      const nodes = list(window.item_arr).map(n => n?.[0] || n).filter(n => n?.nodeType === 1 && n.matches('.browse_item')), there = all(`${P} .content .browse_item`), cards = [...there, ...nodes.filter(n => !there.includes(n))].map(card).filter(Boolean);
      setChildren(d.grid, cards); setText(d.head, `Browse${cards.length ? ` · ${cards.length}` : ''}`); d.none.hidden = !!cards.length || locked();
    }
    return { title: 'Browse', build, update };
  })();
  listPage('comments', { title: 'Comments', empty: 'No comment.', read: () => {
      const c = one('#comments .content'); for (let n = 0; n < 6 && c && $q(c) && list(window.comments_data).length; n++) { const before = all('#comments .comment').length; try { $q(c).scrollTop?.($q(c).scrollMax?.() ?? 0); $q(c).trigger('scroll'); } catch { break; } if (all('#comments .comment').length === before) break; }
      return all('#comments .content .comment');
    }, tools: () => { const which = field('#comments .received_cb', { say: text => text.replace(/^./, x => x.toUpperCase()) }); which.title = 'Received or sent'; return [which]; },
    row: n => {
      const kid = cls => [...n.children].find(c => c.classList.contains(cls)), from = clean(kid('username_txt')?.textContent), to = String(data(n, 'receiver_username') || ''), r = el('div', 'sa-comment'); r.sa_name = `${from} ${to}`;
      const head = el('div', 'sa-chead'), text = el('div', 'sa-ctext'), acts = el('div', 'sa-cacts'); head.append(face(kid('avatar')), btn(from, () => profile(from), 'sa-name'));
      if (to && to !== window.username) { head.append(el('small', '', 'to'), btn(to, () => profile(to), 'sa-name')); } head.append(el('small', '', clean(kid('date_txt')?.textContent)), acts); richText(kid('comment_txt') || el('i'), text);
      for (const [cls, word] of [['delete_btn', 'Delete'], ['accept_btn', 'Accept']]) { const b = kid(cls); if (b) acts.append(btn(word, () => press(b), 'sa-plainb')); }
      r.append(head, text); return r;
    } });
  // The list is ours; an open tournament, making one and the banlists are DuelingBook's own screens, recoloured.
  pages.tournaments = (() => {
    const P = '#tournaments'; let box = null, d = {}, rows = new WeakMap(), query = '';
    const when = () => !window.tourney_data && !window.selectedTourney && !['#create_tourney', '#my_banlists', '#accept_members_bg'].some(x => { const n = one(x); return n && displayed(n); });
    function build() {
      box = el('div', 'sa-list'); const head = el('div', 'sa-lhead'), find = el('input', 'sa-in'); d.h = el('h2', '', 'Tournaments'); find.placeholder = 'Find a tournament'; find.setAttribute('aria-label', 'Find a tournament'); find.addEventListener('keydown', e => e.stopPropagation()); find.addEventListener('input', () => { query = find.value.trim().toLowerCase(); update(); });
      const period = field(`${P} .period_sel`, { say: t => t.replace(/^./, x => x.toUpperCase()) }); period.title = 'Current or past';
      const make = proxy('Create a tournament', `${P} .create_tourney_btn`, 'sa-btn sa-go'); make.prepend(icon('plus'));
      head.append(d.h, find, period, make); d.body = el('div', 'sa-rows sa-trows'); box.append(head, d.body); return box;
    }
    function row(n) {
      let r = rows.get(n); if (r) return r; const t = cls => clean(one(`.${cls}`, n)?.textContent), name = t('name_txt'); if (!name) return null;
      r = el('div', 'sa-tourney'); r.sa_name = `${name} ${t('hosted_by_txt')} ${t('desc_txt')}`.toLowerCase();
      const pic = el('span', 'sa-tpic'), shown_ = String(one('.avatar .image', n)?.getAttribute('src') || '');
      const safe = !/loading\./.test(shown_) ? window.DBLiteRules?.pageImage?.(shown_) : null;
      if (safe) { const img = el('img'); img.alt = ''; img.loading = 'lazy'; img.addEventListener('error', () => img.remove()); img.src = safe; pic.append(img); } else pic.append(icon('trophy'));
      const tx = el('div', 'sa-ttx'), lead = el('div', 'sa-tlead'), b = btn(name, () => press(one('.name_txt', n)), 'sa-name'), by = el('small', '', t('hosted_by_txt')), desc = el('div', 'sa-tdesc'); lead.append(b, by); richText(one('.desc_txt', n) || el('i'), desc); desc.addEventListener('click', event => { if (!event.target.closest('a')) desc.classList.toggle('sa-on'); }); tx.append(lead, desc);
      const side = el('div', 'sa-tside'); r.sa_parts = { date: el('small'), members: el('span'), state: el('b') }; side.append(r.sa_parts.state, r.sa_parts.members, r.sa_parts.date); const open = btn('Open', () => press(one('.name_txt', n)), 'sa-btn'); r.append(pic, tx, side, open); rows.set(n, r); return r;
    }
    function update() {
      const nodes = all(`${P} .content .tourney`), out = [];
      for (const n of nodes) { const r = row(n); if (!r) continue; const p = r.sa_parts, t = cls => clean(one(`.${cls}`, n)?.textContent); setText(p.date, t('date_txt')); setText(p.members, t('members_txt')); setText(p.state, t('progress_txt')); p.state.dataset.s = /progress/i.test(p.state.textContent) ? 'on' : ''; r.classList.toggle('sa-gone', n.classList.contains('ended')); if (!query || r.sa_name.includes(query)) out.push(r); }
      setText(d.h, `Tournaments${nodes.length ? ` · ${nodes.length}` : ''}`);
      if (out.length) setChildren(d.body, out); else if (!one('.sa-hint', d.body)) d.body.replaceChildren(el('p', 'sa-hint', 'No tournament for this choice.'));
    }
    return { title: 'Tournaments', build, update, when };
  })();

  // Replays: the player's duel records, each with its replay, and a box for a replay's address or number.
  listPage('duel_records', { title: 'Duel records', empty: 'No record for this choice.', read: () => list(window.duel_records_arr),
    tools: () => {
      const type = field('#duel_records .type_cb', { empty: 'All duels' }), period = field('#duel_records .period_cb'), form = el('form', 'sa-open'), input = el('input'), b = el('button', 'sa-btn', 'Open replay'); type.title = 'Which duels'; period.title = 'When';
      input.placeholder = 'Replay link or number'; input.setAttribute('aria-label', 'Replay link or number'); input.addEventListener('keydown', e => e.stopPropagation()); b.type = 'submit'; form.append(input, b);
      form.addEventListener('submit', e => {
        e.preventDefault(); const said = input.value.trim(), id = /^[0-9]+(?:-[0-9]+)?$/.test(said) ? said : /[?&]id=([0-9]+(?:-[0-9]+)?)/.exec(said)?.[1];
        if (!id) { toast('Paste a replay link, or its number.'); return; }
        const extra = ['game', 'match'].map(key => { const v = new RegExp(`[?&]${key}=([0-9]+)`).exec(said)?.[1]; return v ? `&${key}=${v}` : ''; }).join(''), notes = /#n=[\w.~-]+$/.exec(said)?.[0] || '';
        window.open(`${location.origin}/replay?id=${id}${extra}${notes}`, '_blank', 'noopener');
      });
      return [type, period, field('#duel_records .username_txt', { placeholder: 'Username, Enter', follow: true, enter: () => call('loadDuelRecords') }), field('#duel_records .search_txt', { placeholder: 'Search, Enter', follow: true, enter: () => call('loadDuelRecords') }), form];
    },
    row: n => {
      const name = clean(one('.username_txt', n)?.textContent); if (!name) return null;
      const t = cls => clean(one(cls, n)?.textContent), result = t('.result_txt'), r = el('div', 'sa-person sa-record'); r.sa_name = name; r.dataset.result = result.toLowerCase();
      const who = btn(name, () => profile(data(n, 'username') || name), 'sa-name'), link = one('.replay_btn a', n), points = t('.points_txt');
      r.append(el('b', 'sa-res', result || '–'), face(one('.avatar', n)), who, el('small', '', t('.rating_txt')), el('small', '', t('.rules_txt')), el('span', 'sa-pts', points), el('small', '', t('.new_rating_txt') ? `→ ${t('.new_rating_txt')}` : ''), el('small', 'sa-date', t('.date_txt')));
      if (link && /^https:/.test(link.href)) { const a = el('a', 'sa-btn', 'Replay'); a.href = link.href; a.target = '_blank'; a.rel = 'noopener'; a.prepend(icon('replays')); r.append(a); }
      return r;
    } });
  listPage('rankings', { title: 'Rankings', tabs: PEOPLE_TABS, empty: 'No ranking for this choice.', read: () => all('#rankings .content .ranking_item'),
    tools: () => {
      const seg = el('div', 'sa-seg');
      for (const [id, text] of [['by_rating', 'Rating'], ['by_wins', 'Wins'], ['by_experience', 'Experience'], ['by_total_experience', 'Total']]) { const b = btn(text, () => press(doc.getElementById(`${id}_btn`)), 'sa-segb'); b.sync = () => b.classList.toggle('sa-on', displayed(doc.getElementById(`${id}_btn_activated`))); mirrors.add(b); seg.append(b); }
      const ms = el('div', 'sa-seg');
      for (const [cls, text] of [['.matches_rb', 'Matches'], ['.singles_rb', 'Singles']]) { const b = btn(text, () => { const n = one(`#rankings ${cls}`); if (!n || n.checked) return; n.checked = true; press(n); changed(n); }, 'sa-segb'); b.sync = () => b.classList.toggle('sa-on', !!one(`#rankings ${cls}`)?.checked); mirrors.add(b); ms.append(b); }
      return [field('#rankings .format_cb'), field('#rankings .period_cb'), ms, seg];
    },
    row: n => {
      const name = clean(one('.username_txt', n)?.textContent); if (!name) return null;
      const r = el('div', 'sa-person sa-rank'); r.sa_name = name; const rank = el('b', 'sa-res', ''), who = btn(name, () => profile(name), 'sa-name'); r.append(rank, who);
      for (let i = 1; i < 6; i++) { const text = clean(one(`.item${i}_txt`, n)?.textContent); if (text) r.append(el('small', 'sa-cell', text)); }
      r.sa_sync = () => setText(rank, clean(one('.rank_txt', n)?.textContent)); r.sa_sync(); if (name === 'Username') { r.classList.add('sa-rankhead'); r.sa_head = true; who.disabled = true; } r.classList.toggle('sa-mineduel', name === window.username);
      return r;
    } });
  pages.all_messages = (() => {
    let box = null, left = null, thread = null, sig = '', nodes = new WeakMap(), head = null, form = null;
    const who = () => String(window.clickedMessageUsername || '');
    return { title: 'Messages',
      build() {
        box = el('div', 'sa-mail'); const side = el('aside', 'sa-homel'), main = el('main', 'sa-main'), tools = el('div', 'sa-feedh');
        side.append(field('#all_messages .filter_users_txt', { placeholder: 'Find a player' }), field('#all_messages .search_messages_txt', { placeholder: 'Search in messages, Enter', enter: () => call('loadMessages') })); left = el('div', 'sa-plist'); side.append(left);
        head = btn('', () => { if (who()) profile(who()); }, 'sa-name'); head.title = 'Profile'; tools.append(head, field('#all_messages .filter_messages_txt', { placeholder: 'Filter this conversation' }), field('#all_messages .timestamps_cb', { label: 'Times' }));
        thread = el('div', 'sa-msgs sa-thread'); form = chatForm('Message', text => { const sent = !!who() && sendDm(who(), text); if (sent) window.awaiting_message = true; return sent; });
        main.append(tools, thread, form); box.append(side, main); return box;
      },
      enter() { sig = ''; },
      update() {
        const rows = list(window.message_items).map(n => n?.[0] || n).filter(n => n?.nodeType === 1 && clean(one('.username_txt', n)?.textContent).toLowerCase().includes((one('#all_messages .filter_users_txt')?.value || '').trim().toLowerCase())).map(n => {
          let r = nodes.get(n); if (!r) { const name = clean(one('.username_txt', n)?.textContent); r = btn('', () => press(one('.avatar', n)), 'sa-pr'); r.sa_name = name; r.append(face(one('.avatar', n)), el('span', 'sa-nm', name), el('i', '', clean(one('.date_txt', n)?.textContent))); nodes.set(n, r); }
          r.classList.toggle('sa-on', r.sa_name === who()); return r;
        });
        if (rows.length) setChildren(left, rows); else if (!one('.sa-hint', left)) left.replaceChildren(el('p', 'sa-hint', 'No conversation yet.'));
        setText(head, who() || 'Choose a conversation'); form.hidden = !who();
        const out = one('#all_messages .cout_txt'), now = out ? `${who()}§${out.textContent.length}§${out.textContent.slice(-300)}` : '';
        if (now === sig) return; sig = now;
        const end = nearEnd(thread) || !thread.childElementCount; thread.replaceChildren(); if (out) richText(out, thread); if (end) thread.scrollTop = thread.scrollHeight;
      } };
  })();
  // Settings: DuelingBook's own groups, only those it shows.
  pages.settings = (() => {
    const GROUPS = [
      ['preferences', 'Preferences', 'settings', [['.auto_cb', 'Close notifications on their own'], ['.nsfw_cb', 'Always show NSFW content'], ['.play_cb', 'Always play profile songs']]],
      ['animation', 'Animation and pictures', 'card', [['.animation_cb', 'Animation'], ['.resolution_cb', 'Card artworks']]],
      ['messages', 'Messages', 'messages', [['.allow_messages_from_cb', 'Allow messages from'], ['.offline_cb', 'Allow offline messages']]],
      ['profile_comments', 'Profile comments', 'messages', [['.allow_comments_from_cb', 'Allow comments from'], ['.approval_cb', 'Require approval']]],
      ['duel_stats', 'Duel stats', 'chart', [['.show_losses_cb', 'Show losses and draws on your profile']]],
      ['about_me', 'About you', 'profile', [['.gender_cb', 'Gender'], ['.orientation_cb', 'Orientation'], ['.languages_txt', 'Languages'], ['.location_cb', 'Show location'], ['.distance_cb', 'Show distance']]],
      ['social_media', 'Social media', 'link', [['.social_cb', 'Site'], ['.url_txt', 'Username']]],
      ['profile_song', 'Profile song', 'sound', [['.url_txt', 'Song address'], ['.name_txt', 'Name'], ['.artist_txt', 'Artist']]],
      ['account', 'Account', 'lock', []],
    ];
    const cards = [];
    return { title: 'Settings',
      build() {
        const box = el('div', 'sa-list'), head = el('div', 'sa-lhead'), grid = el('div', 'sa-sets'), mine = el('section', 'sa-card'), h = el('h3');
        head.append(el('h2', '', 'Settings')); h.append(icon('spark'), el('span', '', 'Spellspeed'));
        mine.append(h, btn('Customize', customize, 'sa-btn sa-go')); grid.append(mine);
        for (const [cls, title, pic, fields] of GROUPS) {
          const sel = `#settings .${cls}`; if (!one(sel)) continue;
          const c = el('section', 'sa-card'), t = el('h3'); t.append(icon(pic), el('span', '', title)); c.append(t);
          for (const [f, text] of fields) if (one(`${sel} ${f}`)) c.append(field(`${sel} ${f}`, { label: text, empty: 'Not said' }));
          const row = el('div', 'sa-row');
          for (const [b, text, danger] of [['.remove_btn', 'Remove', true], ['.save_btn', 'Save', false], ['.logout_btn', 'End all sessions', true]]) if (one(`${sel} ${b}`)) row.append(proxy(text, `${sel} ${b}`, `sa-btn${danger ? ' sa-danger' : ' sa-go'}`));
          if (cls === 'account') row.append(btn('Change password', () => go('gotoChangePassword')));
          c.append(row); c.sa_native = sel; cards.push(c); grid.append(c);
        }
        box.append(head, grid); return box;
      },
      update() { for (const c of cards) { const n = one(c.sa_native); c.hidden = !n || n.style.display === 'none' || getComputedStyle(n).display === 'none'; } } };
  })();

  // ---- The shell -----------------------------------------------------------------------------------------------
  function buildShell() {
    const style = el('style'); style.id = 'dblite-app-css'; style.textContent = scope(CSS) + NATIVE + DECK_CSS + FRONT_CSS; doc.head.append(style);
    root_ = el('div', 'sa'); root_.id = 'dblite-app';
    const bar = el('header', 'sa-bar'), brand = btn('', () => go('gotoMainMenu'), 'sa-brand'), nav = el('nav', 'sa-nav'), ctx = el('div', 'sa-ctx'), right = el('div', 'sa-right');
    brand.append(icon('spark'), el('span', '', 'Spellspeed')); brand.title = 'Home';
    for (const [key, text, , fn] of PLACES) { const b = btn('', () => { if (PLACES.find(p => p[0] === key)[2][0] !== label()) go(fn); }, 'sa-place'); b.dataset.place = key; b.title = text; b.setAttribute('aria-label', text); b.append(icon(key), el('span', '', text), el('i')); nav.append(b); }
    const people = btn('', () => openPanel(social.panel && social.panel !== 'dms' && social.panel !== 'dm' ? '' : 'people'), 'sa-place'); people.dataset.social = 'people'; people.append(icon('online'), el('span', '', 'Online')); people.title = 'Everyone online, messages and the public chat';
    const me = btn('', (event, b) => meMenu(b), 'sa-place sa-me'); me.title = 'Player menu'; me.append(el('span', '', ''), icon('more'));
    right.append(people, me); bar.append(brand, nav, ctx, right);
    const page = el('div', 'sa-page'), col = el('aside', 'sa-col'), veil = el('div', 'sa-veil'), toastNode = el('div', 'sa-toast'), load = el('div', 'sa-load'); col.hidden = true; toastNode.hidden = true; load.hidden = true; load.append(el('span', 'sa-spin')); const notes = el('div', 'sa-notes');
    root_.append(page, veil, col, bar, load, notes, toastNode); doc.body.append(root_);
    parts = { bar, nav, ctx, people, me, page, col, veil, toast: toastNode, load, notes, built: new Map() };
    doc.addEventListener('pointerdown', event => { if (layer && !layer.contains(event.target) && !layer.sa?.contains?.(event.target)) closeMenu(); }, true);
    root_.addEventListener('keydown', event => { if (event.key === 'Escape' && layer) { event.stopPropagation(); closeMenu(); } });
    // DuelingBook listens for keys and wheel on the page: ours stay here.
    for (const type of ['keyup', 'keypress', 'wheel', 'contextmenu']) root_.addEventListener(type, event => event.stopPropagation());
  }
  function meMenu(anchor) {
    const range = one('#dblite-vfx-volume input[type=range]'), items = [{ title: window.username || '' }];
    const places = placeItems().map(([id, text, pic, fn]) => ({ id, icon: pic, text, tag: badge(id), run: () => go(fn) })), of = ids => places.filter(x => ids.includes(x.id));
    const top = ['tourneys_btn', 'rankings_btn', 'custom_cards_btn'], people = ['friend_requests_btn', 'friends_btn', 'following_btn', 'blocked_btn', 'comments_btn', 'profile_btn'], staff = places.filter(x => ![...top, ...people, 'password_btn'].includes(x.id));
    items.push({ icon: 'home', text: 'Home', run: () => go('gotoMainMenu') }, { icon: 'profile', text: 'My profile', run: () => go('gotoMyProfile') }, ...of(top));
    if (of(people).length) items.push({ icon: 'people', text: 'Friends and lists', tag: badge('friend_requests_btn'), sub: of(people) });
    if (staff.length) items.push({ icon: 'more', text: 'Staff', sub: staff });
    items.push({ icon: 'link', text: 'DuelingBook', sub: [{ icon: 'link', text: 'Rules', run: () => call('openRules') }, { icon: 'link', text: 'Forum', run: () => call('openForum') }, { icon: 'link', text: 'Discord', run: () => press(doc.getElementById('discord_menu_btn')) }, ...of(['password_btn'])] });
    items.push({ title: 'Spellspeed' }, { icon: 'spark', text: 'Customize', run: customize });
    if (range) { const wrap = el('label', 'sa-vol'), r = el('input'); r.type = 'range'; r.min = range.min; r.max = range.max; r.value = range.value; r.setAttribute('aria-label', 'Sound effects'); r.addEventListener('input', () => { range.value = r.value; range.dispatchEvent(new Event('input', { bubbles: true })); range.dispatchEvent(new Event('change', { bubbles: true })); }); wrap.append(icon('sound'), el('span', '', 'Sounds'), r); items.push({ node: wrap }); }
    const mute = doc.getElementById('mute_btn'), calls = doc.getElementById('tools_btn'), shot = doc.getElementById('screenshot_btn');
    if (mute) items.push({ icon: 'sound', text: 'Mute DuelingBook, or not', run: () => press(mute) });
    if (shot && !root.classList.contains('dblite-hide-screenshot')) items.push({ icon: 'eye', text: 'Screenshot', run: () => press(shot) });
    if (calls && displayed(calls)) items.push({ icon: 'lock', text: 'Calls', run: () => press(calls) });
    if (!window.DBLiteScreens) items.push({ icon: 'card', text: 'DuelingBook’s screens', run: () => setOff(true) });
    items.push({ icon: 'out', text: 'Log out to the front page', danger: true, run: () => go('mainExitE') });
    menu(anchor, items, 'sa-long');
  }
  function customize() {
    if (window.DBLiteScreens) window.DBLiteScreens.show();
    else if (window.DBLiteAppearance?.on()) window.DBLiteAppearance.show();
    else window.postMessage({ type: 'DBLITE_OPEN_OPTIONS' }, location.origin);
  }
  function setOff(value) { screenChoice = value ? '1' : '0'; keep.set('off', screenChoice); closeMenu(); armFallback(); tick(true); window.DBLiteAppLayout?.(); }
  const pageSwitchAllowed = name => wide() && !!doc.getElementById('frames') && !OUT.has(name) && !DUEL.test(name) && !window.replay && !window.DBLiteRules?.duelOn?.(window);
  let viewButton = null;
  function pageSwitch(name, visible) {
    if (!pageSwitchAllowed(name)) { if (viewButton && !viewButton.hidden) viewButton.hidden = true; return; }
    if (!viewButton) {
      const style = el('style');
      style.textContent = `
        #dblite-app-return{display:inline-flex!important;align-items:center;align-self:center;justify-content:center;min-height:30px;padding:4px 9px!important;border:1px solid var(--ssp-line,var(--line2,#53617a))!important;border-radius:6px!important;background:var(--ssp-panel,var(--panel2,#192033))!important;color:var(--ssp-text,var(--ink,#e5eaf4))!important;font:600 13px/1.2 "Segoe UI",sans-serif!important;white-space:nowrap;cursor:pointer}
        #dblite-app-return[hidden]{display:none!important}
        body>#dblite-app-return{position:fixed;top:max(5px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:2147482999}
        #dblite-app-return:hover,#dblite-app-return:focus-visible{border-color:var(--ssp-accent,var(--gold2,#ffcf6b))!important}
        #dblite-app-return:focus-visible{outline:2px solid var(--ssp-accent,var(--gold2,#ffcf6b));outline-offset:2px}
      `; doc.head.append(style);
      viewButton = btn('', () => {
        if (!pageSwitchAllowed(label()) || locked()) return;
        if (window.DBLiteScreens) window.DBLiteScreens.show('navigation');
        else { setOff(active()); viewButton.focus({ preventScroll: true }); }
      }, 'sa-return');
      viewButton.id = 'dblite-app-return';
    }
    const text = window.DBLiteScreens ? 'Customize' : visible ? 'Use DuelingBook' : 'Use Spellspeed', target = visible ? parts.me.parentElement : doc.body;
    if (viewButton.parentElement !== target) target.insertBefore(viewButton, visible ? parts.me : null);
    if (viewButton.hidden) viewButton.hidden = false;
    if (viewButton.textContent !== text) { setText(viewButton, text); viewButton.title = window.DBLiteScreens ? 'Customize the duel screen and general navigation' : text + '’s page layout'; }
  }
  function barState() {
    if (!parts) return;
    for (const b of parts.nav.children) {
      const place = PLACES.find(p => p[0] === b.dataset.place), on = place[2].includes(label()); b.classList.toggle('sa-on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
    const unread = dmCells().filter(dmUnread).length, count = online().length, req = badge('friend_requests_btn');
    setText(one('[data-place=messages] i', parts.nav), unread ? String(unread) : ''); setText(one('[data-place=people] i', parts.nav), req);
    setText(one('span', parts.people), count ? `Online ${count}` : 'Online'); parts.people.classList.toggle('sa-on', !!social.panel);
    setText(one('span', parts.me), window.username || 'Menu');
    if (social.unread >= 0 && unread > social.unread && !['dm', 'dms'].includes(social.panel)) toast(`Message from ${dmCells().filter(dmUnread).map(dmName).join(', ')}`);
    social.unread = unread;
  }
  // A chat window DuelingBook opens (a profile's Message, a notice) opens here instead.
  function chats() {
    for (const [id, panel] of [['private_chat', 'dm'], ['public_chat', 'public'], ['online_users', 'people']]) {
      const node = doc.getElementById(id); if (!node || node.style.display === 'none' || !displayed(node)) continue;
      node.style.display = 'none'; social.hid.add(node);
      if (panel === 'dm') { const name = dmName(one('#private_chat .users .cell.selected') || el('i')); if (name) { social.who = name; openPanel('dm'); } else openPanel('dms'); }
      else openPanel(panel);
    }
  }
  let panelAt = 0;
  // DuelingBook's small notices, told here.
  function notices() {
    const here = all('#notifications>*').filter(node => displayed(node) && !node.querySelector('.zoom') && clean(node.textContent)), sig = here.map(node => clean(node.textContent)).join('|');
    if (sig === parts.noteSig && here.length === parts.notes.childElementCount) return;
    parts.noteSig = sig;
    parts.notes.replaceChildren(...here.map(node => {
      const box = el('div', 'sa-notice'), text = btn(clean(node.textContent), () => press([...node.querySelectorAll('[class*=txt],a,span')].find(n => clean(n.textContent)) || node), 'sa-name'), close = one('.close_btn,.exit_btn,[class*=close]', node);
      box.append(text); if (close) { const x = btn('×', () => press(close), 'sa-x'); x.title = 'Close'; box.append(x); }
      return box;
    }));
  }
  function loading() {
    const dim = displayed(doc.getElementById('dim')) && !dialogNode();
    if (!dim) parts.dimAt = 0;
    else if (!parts.dimAt) { parts.dimAt = Date.now(); setTimeout(() => soon('dialogs'), 225); }
    parts.load.hidden = !(dim && Date.now() - parts.dimAt > 220);
  }


  // ---- Deck Constructor ----------------------------------------------------------------------------------------
  // DuelingBook's deck and Spellspeed's search stay the engine and keep their nodes: the search's fields move into a
  // Filters sheet, one box writes the field it names (Name, Card text, Describe), what is filtered shows as chips, and
  // the deck's counts and tools are drawn beside it in the stage's own coordinates. Off with the rest of the screens.
  const deckUi = { ui: null, root: null, scope: keep.get('deckscope', 'name'), sig: '' };
  const DECK = 'deck_constructor', inDeck = () => current === DECK && root.classList.contains('dblite-app-on');
  const fire = (n, type) => n.dispatchEvent(new Event(type, { bubbles: true }));
  const quiet = node => { for (const type of ['input', 'change', 'click', 'mousedown', 'mouseup', 'wheel']) node.addEventListener(type, event => event.stopPropagation()); return node; };
  const scopes = () => { const u = deckUi.ui, rows = all('.dblite-search-text', u); return { name: ['Name', one('input', rows[0]), one('select', rows[0])], text: ['Card text', one('input', rows[1]), one('select', rows[1])], describe: ['Describe', one('.dblite-describe-line>input', u), null] }; };
  const HINT = { name: 'Type a card name', text: 'Type words from the card text', describe: 'Say what it does: level 4 tuner that searches…' };
  function buildDeck(u, host) {
    // One mount at a time: the controls made before (DuelingBook rebuilt its search) give back their page listeners, observers and
    // pending frame, and the new chip row is filled at once (Codex audit #15, #16: the old listeners stayed; chips stayed empty).
    deckUi.mount?.abort(); const mount = deckUi.mount = new AbortController(), signal = mount.signal; deckUi.sig = '';
    const find = quiet(el('div', 'sa-find')), bar_ = el('div', 'sa-qbar'), scope = el('select', 'sa-scope'), q = el('input', 'sa-q'), mode = el('select', 'sa-mode'), filters = btn('Filters', () => sheet(), 'sa-fbtn');
    q.type = 'search'; q.autocomplete = 'off'; q.spellcheck = false; scope.title = 'Where to look'; mode.title = 'Exact: the whole text. Separate: terms split with *, all of them must be there.';
    for (const [key, text] of [['name', 'Name'], ['text', 'Card text'], ['describe', 'Describe']]) { const o = el('option', '', text); o.value = key; scope.append(o); }
    for (const [key, text] of [['exact', 'Exact'], ['all', 'Separate *']]) { const o = el('option', '', text); o.value = key; mode.append(o); }
    scope.addEventListener('change', () => { deckUi.scope = scope.value; keep.set('deckscope', scope.value); syncDeck(true); q.focus(); });
    // Name / Card text / Describe in the screens' own menu, as large as the labels around it (user, 2026-11-27: the browser's own
    // list is drawn at the page's unscaled size, 11 px at 1584 px wide and smaller on larger screens). Arrow keys still change it.
    const scopeMenu = () => menu(scope, [['name', 'Name', 'card'], ['text', 'Card text', 'search'], ['describe', 'Describe', 'spark']].map(([value, text, pic]) => ({ icon: pic, text, on: scope.value === value,
      run: () => { if (scope.value !== value) { scope.value = value; scope.dispatchEvent(new Event('change', { bubbles: true })); } else q.focus(); } })), 'sa-scopemenu');
    scope.addEventListener('mousedown', event => { if (event.button !== 0) return; event.preventDefault(); scope.focus({ preventScroll: true }); scopeMenu(); });
    scope.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ' || event.key === 'F4' || event.altKey && /^Arrow(?:Down|Up)$/.test(event.key)) { event.preventDefault(); scopeMenu(); } });
    let composing = false; q.addEventListener('compositionstart', () => { composing = true; });
    q.addEventListener('input', event => { const n = scopes()[deckUi.scope][1]; if (n && !composing && !event.isComposing && n.value !== q.value) { n.value = q.value; fire(n, 'input'); } });
    q.addEventListener('compositionend', () => { composing = false; const n = scopes()[deckUi.scope][1]; if (n && n.value !== q.value) { n.value = q.value; fire(n, 'input'); } }); deckUi.composing = () => composing;
    q.addEventListener('keydown', event => { if (composing || event.isComposing) { event.stopPropagation(); return; } if (event.key === 'Escape' && q.value) { event.preventDefault(); q.value = ''; fire(q, 'input'); } });
    mode.addEventListener('change', () => { const n = scopes()[deckUi.scope][2]; if (n) { n.value = mode.value; fire(n, 'change'); } });
    filters.setAttribute('aria-expanded', 'false'); filters.prepend(icon('filter')); filters.append(el('i'));
    // Clear beside Filters (user, 2026-11-27): every search field and filter, as the sheet's Clear all.
    const wipe = btn('Clear', () => clearAll(), 'sa-clear'); wipe.title = 'Clear all search fields and filters'; wipe.setAttribute('aria-label', wipe.title);
    const well = el('label', 'sa-well'); well.append(icon('search'), q); bar_.append(scope, well, filters, wipe);
    const row = el('div', 'sa-qrow'), kinds = el('div', 'sa-kinds'), chips = el('div', 'sa-fchips'), lab = btn('Summon Lab', () => { sheet(false); press(one('.dblite-lab-open', u)); }, 'sa-labbtn');
    lab.title = one('.dblite-lab-open', u)?.title || '';
    for (const name of ['Monster', 'Spell', 'Trap']) { const b = btn(name, () => kindBox(name)?.click(), 'sa-kind'); b.dataset.kind = name; b.title = `${name}s only. Again: none of them. Once more: all cards.`; kinds.append(b); }
    const right = el('div', 'sa-kinds'); right.append(mode, lab); row.append(kinds, right);
    find.append(bar_, row, chips); u.prepend(find);
    const done = quiet(el('div', 'sa-sheetend')), clear = btn('Clear all', clearAll, 'sa-plain'), close = btn('Done', () => { sheet(false); filters.focus(); }, 'sa-plain sa-strong');
    done.append(clear, close); const fields = one('.dblite-builder-fields', u); fields.append(done);
    doc.addEventListener('pointerdown', event => { if (u.classList.contains('sa-sheet') && !event.target.closest?.('.dblite-builder-fields,.sa-find')) sheet(false); }, { capture: true, signal });
    fields.addEventListener('keydown', event => { if (event.key === 'Escape' && u.classList.contains('sa-sheet')) { event.preventDefault(); sheet(false); filters.focus(); } });
    const rail = quiet(el('div', 'sa-rail')), side = el('div', 'sa-zone'), extra = el('div', 'sa-zone'), tools = quiet(el('div', 'sa-tools'));
    const count = (key, label_, sel) => { const n = el('div', `sa-count sa-c-${key}`); n.append(el('b'), el('span', '', label_)); n.sa_read = () => one(`.deck_bg ${sel}`, host)?.textContent.trim() || '0'; return n; };
    const total = count('main', 'Main', '.total_txt'), kinds_ = [count('mon', 'Monster', '.total_effect_txt'), count('spell', 'Spell', '.total_spell_txt'), count('trap', 'Trap', '.total_trap_txt')];
    const points = btn('', () => press(one('.deck_bg>.points', host)), 'sa-count sa-points'); points.append(el('b'), el('span', '', 'Points')); points.title = 'Genesys points: show them on the cards, or not'; points.sa_read = () => /\d+/.exec(one('.deck_bg>.points', host)?.textContent || '')?.[0] || '0';
    const act = (name, title, find_) => { const b = btn('', () => press(typeof find_ === 'function' ? find_() : one(find_, host)), 'sa-ract'); b.append(icon(name)); b.title = title; b.setAttribute('aria-label', title); return b; };
    const undo = act('undo', 'Undo', '.dblite-deck-undo'), rest = btn('', (event, b) => menu(b, [
      { icon: 'shuffle', text: 'Shuffle the order', run: () => press(one('.deck_bg>.info_btn', host)) },
      { icon: 'token', text: 'Token picture', run: () => press(one('.deck_bg>.token_btn', host)) },
      displayed(one('.deck_bg>.skill_btn', host)) && { icon: 'star', text: 'Skill', run: () => press(one('.deck_bg>.skill_btn', host)) },
      displayed(one('.deck_bg>.locked_btn', host)) ? { icon: 'lock', text: 'Make this deck private…', run: () => press(one('.deck_bg>.locked_btn', host)) } : { icon: 'lock', text: 'Make this deck public…', run: () => press(one('.deck_bg>.unlocked_btn', host)) },
    ]), 'sa-ract');
    rest.append(icon('more')); rest.title = 'Shuffle, token picture, privacy'; rest.setAttribute('aria-label', rest.title);
    rail.append(total, ...kinds_, points, el('span', 'sa-gap'), undo, act('sort', 'Sort the deck', '.deck_bg>.sort_btn'), rest);
    side.append(el('b'), el('span', '', 'Side')); extra.append(el('b'), el('span', '', 'Extra'));
    const tool = (text, sel, pic, title) => { let was = false; const open = () => one(sel, host)?.getAttribute('aria-expanded') === 'true', b = btn('', () => { if (was && !open()) { was = false; return; } press(one(sel, host)); }, 'sa-tool'); b.dataset.for = sel.split(/[.>]/).pop(); window.addEventListener('pointerdown', event => { if (b.contains(event.target)) was = open(); }, { capture: true, signal }); b.append(icon(pic), el('span', '', text)); b.title = title || one(sel, host)?.title || text; b.sa_sel = sel; return b; };
    const solo = tool('Solo', '.dblite-solo-launch>button', 'duel', 'Save this deck if needed and play it in Solo'), chat = tool('Chat', '.dblite-deck-chat-button', 'messages'), setup = '.dblite-solo-launch>.dblite-solo-gear:not([class*="-button"])';
    tools.append(solo, tool('Odds', '.dblite-odds-button', 'chart'), tool('Siding', '.dblite-siding-button', 'swap'), tool('History', '.dblite-history-button', 'clock'), chat,
      btn('', (event, b) => menu(b, [
        { icon: 'settings', text: 'What Solo starts with', run: () => press(one(setup, host)) }, { icon: 'size', text: 'Size of the card and its text', run: () => press(one('.dblite-overview-button', host)) },
        one('.dbetter-guide-button', host) && { icon: 'info', text: clean(one('.dbetter-guide-button', host).textContent).replace(/^[^\p{L}]+/u, ''), run: () => press(one('.dbetter-guide-button', host)) },
      ]), 'sa-tool'));
    tools.lastChild.append(icon('more'), el('span', '', 'More'));
    host.append(rail, side, extra, tools);
    // Counts, chips and Undo follow at once, not on the next tick.
    let asked = 0; const ask = () => { if (!asked && !signal.aborted) asked = requestAnimationFrame(() => { asked = 0; try { syncDeck(); } catch (error) { warn(error); } }); };
    for (const type of ['input', 'change', 'click']) u.addEventListener(type, ask, { signal });
    const watching = [];
    if (typeof MutationObserver === 'function') for (const sel of ['.total_txt', '.total_effect_txt', '.total_spell_txt', '.total_trap_txt']) { const n = one(`.deck_bg ${sel}`, host); if (n) { const o = new MutationObserver(ask); o.observe(n, { childList: true, characterData: true, subtree: true }); watching.push(o); } }
    for (const b of kinds.children) b.addEventListener('click', ask);
    host.addEventListener('mouseup', () => setTimeout(ask, 30), { signal });
    signal.addEventListener('abort', () => { for (const o of watching) o.disconnect(); if (asked) { cancelAnimationFrame(asked); asked = 0; } });
    Object.assign(deckUi, { find, q, scopeBox: scope, mode, filters, chips, kinds, rail, side, extra, tools, undo, solo, total, kinds_, points });
  }
  function clearAll() { const u = deckUi.ui; press(all('.dblite-builder-actions>button', u)[1]); for (const n of all('.dblite-builder-more>label>select', u)) if (n.selectedIndex > 0) { n.selectedIndex = 0; fire(n, 'change'); } syncDeck(true); }
  function kindBox(name) { const d = all('.dblite-filter-grid details.dblite-filter', deckUi.ui).find(n => clean(one('summary>span', n)?.textContent) === 'Card'); return d && all('.dblite-options label', d).find(l => clean(l.textContent) === name)?.querySelector('input'); }
  function sheet(open = !deckUi.ui.classList.contains('sa-sheet')) {
    const u = deckUi.ui; if (!u) return;
    u.classList.toggle('sa-sheet', open); deckUi.filters.setAttribute('aria-expanded', String(open));
    if (open) press(one('.dblite-lab:not([hidden]) .dblite-lab-back', u)); else for (const d of all('details.dblite-filter', u)) d.open = false;
  }
  // What the search is filtered by, read from its own fields: [text, take it out, more buttons].
  function filtersOn() {
    const u = deckUi.ui, out = [], s = scopes();
    for (const key of ['name', 'text', 'describe']) if (key !== deckUi.scope && s[key][1]?.value.trim()) out.push([`${s[key][0]}: ${s[key][1].value.trim()}`, () => { s[key][1].value = ''; fire(s[key][1], 'input'); }, () => { deckUi.scope = key; keep.set('deckscope', key); syncDeck(true); }]);
    for (const rowEl of all('.dblite-fetch-filter:not([hidden]),.dblite-lab-filter:not([hidden])', u)) {
      const x = one('[class*=-clear]', rowEl), text = clean(one('.dblite-fetch-label', rowEl)?.textContent).replace(/^⤺\s*/, ''); if (!text) continue;
      const gear = one('.dblite-access-gear', rowEl), edit = one('.dblite-lab-edit', rowEl), back = one('.dblite-fetch-removed', rowEl);
      const stepBtns = all('.dblite-starter-steps:not([hidden]) button', rowEl), stepNow = Math.max(0, stepBtns.findIndex(n => n.getAttribute('aria-pressed') === 'true'));
      out.push([text, () => press(x), null, [stepBtns.length && [`Steps: ${clean(stepBtns[stepNow].textContent)}`, () => press(stepBtns[(stepNow + 1) % stepBtns.length]), 'Starter steps inside your deck: click for the next limit (2, 3, 4)'], gear && !gear.hidden && ['What counts', () => { sheet(true); press(gear); }], edit && !edit.hidden && ['Edit', () => press(edit)], back && !back.hidden && [back.textContent, () => press(back), back.title]].filter(Boolean)]);
    }
    for (const c of all('.dblite-describe-chip', u)) { const x = one('button', c); out.push([clean([...c.childNodes].filter(n => n !== x).map(n => n.textContent).join('')), x ? () => { const now = all('.dblite-describe-chip', u).find(m => clean(m.textContent) === clean(c.textContent)); press(one('button', now || c)); } : null]); }
    for (const d of all('details.dblite-filter', u)) {
      const name = clean(one('summary>span', d)?.textContent), on = all('input', d).filter(n => n.checked || n.dataset.exclude); if (!on.length) continue;
      const rest = name === 'Card' ? on.filter(n => !/^(?:Monster|Spell|Trap)$/.test(clean(n.parentElement.textContent))) : on; if (!rest.length) continue;
      const word = n => clean(n.parentElement.textContent), yes = rest.filter(n => !n.dataset.exclude).map(word), no = rest.filter(n => n.dataset.exclude).map(word);
      out.push([`${name}: ${[yes.join(', '), no.length ? `not ${no.join(', ')}` : ''].filter(Boolean).join('; ')}`, () => { for (const n of rest) { n.checked = false; delete n.dataset.exclude; fire(n, 'change'); } }]);
    }
    const phrase = one('.dblite-builder-fields>input[type=hidden]', u); if (phrase?.value) out.push(['Condition from the card text', () => { phrase.value = ''; fire(phrase, 'change'); }]);
    for (const r of all('.dblite-range', u)) {
      const [a, b] = all('input', r), low = a?.value.trim(), high = b?.value.trim(); if (!low && !high || r.hidden) continue;
      out.push([`${clean([...r.childNodes].filter(n => n.tagName !== 'INPUT').map(n => n.textContent).join(' '))} ${low === high ? low : !low ? `≤ ${high}` : !high ? `≥ ${low}` : `${low}–${high}`}`, () => { a.value = b.value = ''; fire(a, 'input'); }]);
    }
    const ticks = all('.dblite-checks input', u).filter(n => n.checked || n.dataset.exclude), gen = one('.dblite-builder-points:not([hidden])>label:first-child input', u);
    for (const n of gen?.checked ? [...ticks, gen] : ticks) out.push([clean(n.parentElement.textContent), () => { n.checked = false; delete n.dataset.exclude; fire(n, 'change'); }]);
    for (const n of all('.dblite-stat-relation select,.dblite-builder-more>label>select', u)) if (n.selectedIndex > 0 && !/comparison/i.test(n.getAttribute('aria-label') || '')) out.push([n.selectedOptions[0].textContent + (/expression/i.test(n.getAttribute('aria-label') || '') ? ` ${one('.dblite-stat-relation select[aria-label*=comparison]', u)?.selectedOptions[0]?.textContent || ''} ${one('.dblite-stat-relation input', u)?.value || ''}` : ''), () => { n.selectedIndex = 0; fire(n, 'change'); }]);
    return out;
  }
  function syncDeck(now = false) {
    const host = doc.getElementById(DECK), u = host && one('.dblite-builder-search', host);
    if (!inDeck() || !u || u.hidden) { if (deckUi.ui?.classList.contains('sa-sheet')) sheet(false); if (!inDeck()) host?.classList.remove('sa-deckon'); return; }
    if (deckUi.ui !== u || !deckUi.find?.isConnected || !deckUi.rail?.isConnected) { for (const n of [deckUi.find, deckUi.rail, deckUi.side, deckUi.extra, deckUi.tools]) n?.remove(); deckUi.ui = u; deckUi.root = host; buildDeck(u, host); }
    if (!host.classList.contains('sa-deckon')) host.classList.add('sa-deckon');
    const under = displayed(doc.getElementById('token_select')); if (host.classList.contains('sa-under') !== under) host.classList.toggle('sa-under', under);
    const d = deckUi, s = scopes(), [, n, m] = s[d.scope] || s.name, scale = Number(window.contentScale) || 1;
    const unit = `${(Math.max(0.92, Math.min(1.35, innerWidth / 1650)) / scale).toFixed(4)}px`; if (host.style.getPropertyValue('--sa-u') !== unit) host.style.setProperty('--sa-u', unit);
    if (d.scopeBox.value !== d.scope) d.scopeBox.value = d.scope;
    if (n && d.q.value !== n.value && !d.composing?.() && !d.q.matches(':focus:-webkit-autofill')) d.q.value = n.value;
    if (d.q.placeholder !== HINT[d.scope]) { d.q.placeholder = HINT[d.scope]; d.q.setAttribute('aria-label', HINT[d.scope]); }
    if (d.mode.hidden !== !m) d.mode.hidden = !m; if (m && d.mode.value !== m.value) d.mode.value = m.value;
    for (const b of d.kinds.children) { const box = kindBox(b.dataset.kind), state = box?.dataset.exclude ? 'not' : box?.checked ? 'on' : ''; if (b.dataset.state !== state) b.dataset.state = state; }
    const on = filtersOn(), sig = JSON.stringify([s.describe[1]?.value, on.map(([text, , , more]) => [text, (more || []).map(x => x[0])])]);
    if (now || sig !== d.sig) {
      d.sig = sig;
      d.chips.replaceChildren(...on.map(([text, out, edit, more]) => {
        const c = el('span', 'sa-fchip'), name = edit ? btn(text, edit, 'sa-plain') : el('span', '', text); c.title = text; c.append(name);
        for (const [word, run, title] of more || []) { const b = btn(word, run, 'sa-plain sa-more'); if (title) b.title = title; c.append(b); }
        if (out) { const x = btn('×', out, 'sa-cx'); x.title = `Take out “${text}”`; x.setAttribute('aria-label', x.title); c.append(x); }
        return c;
      }));
      if (on.length > 1) d.chips.append(btn('Clear all', clearAll, 'sa-plain'));
      setText(one('i', d.filters), on.length ? String(on.length) : '');
    }
    const lab = !!one('.dblite-lab:not([hidden])', u); if (u.classList.contains('sa-lab') !== lab) u.classList.toggle('sa-lab', lab);
    for (const c of [d.total, ...d.kinds_, d.points]) setText(one('b', c), c.sa_read());
    // The points are a toggle (user, 2026-11-27: it read as one more count): on while DuelingBook shows them on the cards.
    const shows = String(!!window.ShowingPoints), tip = shows === 'true' ? 'Genesys points: shown on the cards (click to hide them)' : 'Genesys points: hidden (click to show them on the cards)';
    if (d.points.getAttribute('aria-pressed') !== shows) d.points.setAttribute('aria-pressed', shows);
    if (d.points.title !== tip) d.points.title = tip;
    const at = (node, box, place) => { const css = box ? place(box) : null; for (const [k, v] of Object.entries(css || {})) if (node.style[k] !== v) node.style[k] = v; if (node.hidden !== !box) node.hidden = !box; };
    const stage = host.getBoundingClientRect(), rel = sel => { const b = one(sel, host); if (!b || !displayed(b)) return null; const r = b.getBoundingClientRect(), k = v => Math.round(v / scale * 100) / 100; return r.width ? { x: k(r.left - stage.left), y: k(r.top - stage.top), w: k(r.width), h: k(r.height) } : null; };
    const main = rel('.deck_bg'), px = v => `${v}px`;
    at(d.rail, main, b => ({ left: px(b.x), top: px(b.y), width: px(Math.round(b.w * .071)), height: px(b.h) }));
    for (const [node, sel, arr, max] of [[d.side, '.side_bg', 'side_filled_arr', 15], [d.extra, '.extra_bg', 'extra_filled_arr', 15]]) { const box = rel(sel); at(node, main && box, b => ({ left: px(main.x), top: px(b.y), width: px(Math.round(main.w * .071)), height: px(b.h) })); const c = list(window[arr]).length; setText(one('b', node), String(c)); node.classList.toggle('sa-over', c > max); }
    const guide = one('.dblite-solo-launch', host), txt = one('#preview_txt', host), left = txt && parseFloat(getComputedStyle(txt).left) || 3, width = txt && parseFloat(getComputedStyle(txt).width) || 200;
    at(d.tools, guide ? {} : null, () => ({ left: px(left), top: px(536), width: px(Math.max(190, width)), height: px(96) }));
    const native = one('.dblite-deck-undo', host); if (native) { const no = native.disabled || native.hidden, t = native.title || 'Undo'; if (d.undo.disabled !== no) d.undo.disabled = no; if (d.undo.title !== t) d.undo.title = t; }
    const soloB = one('.dblite-solo-launch>button', host); if (soloB && d.solo.disabled !== soloB.disabled) d.solo.disabled = soloB.disabled;
    const h = Math.round(u.offsetHeight); if (h !== d.height) { d.height = h; window.DBETTERConstructor?.resize?.(); }
  }
  window.DBLiteAppDeck = { gridTop: () => inDeck() && deckUi.ui && !deckUi.ui.hidden && deckUi.find?.isConnected ? 4 + Math.round(deckUi.ui.offsetHeight) + 6 : 0 };
  const DECK_CSS = `
  html:not(.dblite-app-on) #deck_constructor :is(.sa-find,.sa-rail,.sa-zone,.sa-tools,.sa-sheetend){display:none!important}
  & :is(.sa-find,.sa-rail,.sa-zone,.sa-tools) [hidden],& :is(.sa-rail,.sa-zone,.sa-tools)[hidden]{display:none!important}
  & :is(.sa-find,.sa-rail,.sa-zone,.sa-tools,.sa-sheetend),& :is(.sa-find,.sa-rail,.sa-zone,.sa-tools,.sa-sheetend) *{font-family:Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif!important;letter-spacing:normal!important;text-shadow:none!important;box-sizing:border-box}
  & :is(.sa-rail,.sa-zone,.sa-tools) *{position:static!important;float:none!important;transform:none!important}
  & :is(.sa-find,.sa-rail,.sa-tools,.sa-sheetend) button{cursor:pointer;margin:0!important;box-shadow:none!important;min-width:0;width:auto!important;white-space:nowrap}
  & .sa-ico{width:calc(var(--sa-u)*17)!important;height:calc(var(--sa-u)*17)!important;flex:none;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
  &.sa-under :is(.sa-rail,.sa-zone,.sa-tools,.dblite-builder-search){visibility:hidden!important}
  html.dblite-app-on #token_select>.background{box-shadow:0 0 0 3000px #000!important}html.dblite-app-on #token_select>.background_inner>.background{background:#141a30!important;opacity:1!important;filter:none!important;border-radius:8px!important;border:1px solid #3d4a78!important}
  html.dblite-app-on #token_select :is(div,span){font-family:Bahnschrift,"Segoe UI",system-ui,sans-serif!important}
  html.dblite-app-on #token_select .background_inner{background:transparent!important}
  /* DuelingBook shows its ad slots in the margins beside its centred stage; here the stage fills them, so a slot (empty ones too) lay over the card text and took the clicks of Access and Starters. */
  html.dblite-app-on :is(#mes1,#mes2,#mes3,#mes4){visibility:hidden!important;pointer-events:none!important}html.dblite-app-on :is(#mes1,#mes2,#mes3,#mes4) *{visibility:hidden!important;pointer-events:none!important}
  /* the search */
  &.dblite-constructor .dblite-builder-search{height:auto!important;padding:calc(var(--sa-u)*10)!important;display:flex;flex-wrap:wrap;align-items:center;gap:calc(var(--sa-u)*6) calc(var(--sa-u)*10);background:transparent!important;box-shadow:none!important;border:0!important;z-index:6!important}
  & .dblite-builder-search[hidden]{display:none!important}
  & .dblite-results-bg{visibility:hidden!important}
  & .dblite-builder-search>.dblite-builder-actions{display:none!important}
  & .sa-find{flex:0 0 100%;min-width:0;display:flex;flex-direction:column;gap:calc(var(--sa-u)*8)}
  & .sa-qbar,& .sa-qrow,& .sa-fchips{display:flex;align-items:center;gap:calc(var(--sa-u)*8)}
  & .sa-qbar{flex-wrap:wrap}
  & .sa-well{flex:1 1 calc(var(--sa-u)*170);min-width:0;display:flex;align-items:center;gap:calc(var(--sa-u)*9);height:calc(var(--sa-u)*42);padding:0 calc(var(--sa-u)*12);background:#070a15;border:1px solid #4a588c;border-radius:calc(var(--sa-u)*6);box-shadow:inset 0 calc(var(--sa-u)*2) calc(var(--sa-u)*5) #0008;color:#8592b8;cursor:text;box-sizing:border-box}
  & .sa-well:hover{border-color:#6d7cb5}& .sa-well:focus-within{border-color:#ffbe3d;box-shadow:0 0 0 calc(var(--sa-u)*2) #ffbe3d40;color:#ffcf6b}
  & .dblite-builder-search .sa-well>.sa-q{flex:1 1 auto!important;min-width:0!important;width:auto!important;height:calc(var(--sa-u)*38)!important;min-height:0!important;padding:0!important;border:0!important;outline:0!important;box-shadow:none!important;background:transparent!important;color:#f2f5fb!important;caret-color:#ffcf6b;font-size:calc(var(--sa-u)*16)!important;font-weight:400!important;cursor:text!important}
  & .dblite-builder-search .sa-well>.sa-q::placeholder{color:#66719a!important;opacity:1!important;font-weight:400!important}
  & .dblite-builder-search .sa-qbar>:is(select,button){height:calc(var(--sa-u)*42)!important;min-height:0!important;width:auto!important;flex:none;border:0!important;border-radius:calc(var(--sa-u)*6)!important;background-color:#1a2240!important;color:#c3cbe0!important;font-size:calc(var(--sa-u)*14)!important;padding:0 calc(var(--sa-u)*12)!important;cursor:pointer}& .dblite-builder-search .sa-qbar>.sa-scope{appearance:none;-webkit-appearance:none;padding-right:calc(var(--sa-u)*30)!important;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%2394a0bf' stroke-width='1.6'/%3E%3C/svg%3E")!important;background-repeat:no-repeat!important;background-position:right calc(var(--sa-u)*11) center!important}
  & .dblite-builder-search .sa-qbar>:is(select,button):hover{background-color:#26305a!important;color:#fff!important}
  & .dblite-builder-search .sa-qbar>:is(select,button):focus-visible{box-shadow:0 0 0 calc(var(--sa-u)*2) #ffbe3d80!important}
  & .dblite-builder-search .sa-qbar>.sa-fbtn{display:flex;align-items:center;gap:calc(var(--sa-u)*6)}
  & .dblite-builder-search .sa-fbtn[aria-expanded=true]{color:#ffcf6b!important}& .sa-fbtn i{font-style:normal;color:#ffcf6b}
  & .dblite-builder-search .dblite-builder-fields input::placeholder,& .dblite-lab input::placeholder{color:#66719a!important;opacity:1!important;font-weight:400!important}& .dblite-builder-fields input:not([type=checkbox]){cursor:text}
  & .sa-qrow{justify-content:space-between;flex-wrap:wrap}& .dblite-builder-search>.dblite-builder-pager{flex-wrap:wrap;min-width:0}
  & .sa-kinds{display:flex;align-items:center}& .dblite-builder-search .sa-mode{height:calc(var(--sa-u)*28)!important;min-height:0!important;width:auto!important;border:0!important;border-radius:calc(var(--sa-u)*5)!important;background-color:#1a2240!important;color:#94a0bf!important;font-size:calc(var(--sa-u)*14)!important}
  & .dblite-builder-search :is(.sa-kind,.sa-labbtn,.sa-plain,.sa-cx){height:auto!important;min-height:0!important;border:0!important;background:none!important;font-size:calc(var(--sa-u)*14)!important;color:#94a0bf!important;padding:calc(var(--sa-u)*3) calc(var(--sa-u)*8)!important;border-radius:calc(var(--sa-u)*4)!important;width:auto!important}
  & .dblite-builder-search :is(.sa-kind,.sa-labbtn,.sa-plain,.sa-cx):hover{color:#fff!important}
  & .dblite-builder-search .sa-kind[data-state=on]{color:#ffcf6b!important;background:#26305a!important}& .dblite-builder-search .sa-kind[data-state=not]{text-decoration:line-through;color:#ff8f7d!important}
  & .dblite-builder-search .sa-labbtn{color:#dfe5f2!important}
  & .dblite-builder-search{--dblite-recent-w:calc(var(--sa-u)*104)}& .dblite-history-back{--dblite-recent-w:calc(var(--sa-u)*24)}& .dblite-builder-search{--dblite-recent-h:calc(var(--sa-u)*28);--dblite-recent-f:calc(var(--sa-u)*14)}& .dblite-builder-search>.dblite-builder-pager{align-items:center!important}& .dblite-builder-more>label{gap:0!important;margin:0 0 calc(var(--sa-u)*8)!important}
  & .sa-fchips{flex-wrap:wrap;gap:calc(var(--sa-u)*6);max-height:calc(var(--sa-u)*62);overflow-y:auto;scrollbar-width:thin}& .sa-fchips:empty{display:none}
  & .sa-fchip{display:flex;align-items:center;max-width:100%;background:#1a2240;border-radius:calc(var(--sa-u)*4);padding-left:calc(var(--sa-u)*8);font-size:calc(var(--sa-u)*13);line-height:1.2;color:#dfe5f2}
  & .sa-fchip>:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}& .dblite-builder-search .sa-fchip .sa-plain{font-size:calc(var(--sa-u)*13)!important;color:#dfe5f2!important;padding-left:0!important}& .dblite-builder-search .sa-fchip .sa-more{color:#8fb4ff!important;padding-left:calc(var(--sa-u)*8)!important}
  & .dblite-builder-search>.dblite-builder-heading{order:2;flex:0 0 auto;height:auto!important;align-items:center!important;gap:calc(var(--sa-u)*6)}
  & .dblite-builder-search>.dblite-builder-pager{order:3;flex:1 1 calc(var(--sa-u)*250);gap:calc(var(--sa-u)*6)}
  & .dblite-builder-search>:is(.dblite-builder-heading,.dblite-builder-pager) :is(button,select){height:calc(var(--sa-u)*28)!important;min-height:0!important;border:0!important;background-color:transparent!important;color:#94a0bf!important;font-size:calc(var(--sa-u)*14)!important;width:auto!important;padding:0 calc(var(--sa-u)*6)!important}
  & .dblite-builder-search>:is(.dblite-builder-heading,.dblite-builder-pager) :is(button,select):hover{color:#fff!important}
  & .dblite-builder-search>:is(.dblite-builder-heading,.dblite-builder-pager)>label{width:auto!important;margin:0!important;flex:none}
  & .dblite-builder-search .dblite-builder-heading>label{font-size:0!important}& .dblite-builder-search>.dblite-builder-pager>output{font-size:calc(var(--sa-u)*14)!important;line-height:1.2!important;color:#94a0bf;text-align:right}
  & .dblite-builder-search select option{background:#141a30;color:#dfe5f2}
  /* the pager (user, 2026-11-27): the count on its own, the page arrows big and right beside "page / pages" */
  & .dblite-builder-search>.dblite-builder-pager>output{display:contents!important}
  & .dblite-builder-pager .dblite-pager-count{order:-1;margin-right:auto;font-size:calc(var(--sa-u)*14);color:#94a0bf;white-space:nowrap}& .dblite-builder-pager .dblite-pager-sep{display:none}
  & .dblite-builder-pager .dblite-pager-page{font-size:calc(var(--sa-u)*14);color:#c3cbe0;font-variant-numeric:tabular-nums;white-space:nowrap;min-width:calc(var(--sa-u)*44);text-align:center}
  & .dblite-builder-search>.dblite-builder-pager>button:is(:first-child,:nth-child(3)){min-width:calc(var(--sa-u)*31)!important;height:calc(var(--sa-u)*31)!important;font-size:calc(var(--sa-u)*24)!important;line-height:1!important;padding:0 calc(var(--sa-u)*4)!important;border-radius:calc(var(--sa-u)*5)!important;color:#dfe5f2!important}
  & .dblite-builder-search>.dblite-builder-pager>button:is(:first-child,:nth-child(3)):hover:not(:disabled){background-color:#1a2240!important}& .dblite-builder-search>.dblite-builder-pager>button:disabled{opacity:.35;cursor:default}
  /* the Filters sheet */
  & .dblite-builder-search:not(.sa-sheet)>.dblite-builder-fields{display:none!important}
  & .dblite-builder-search.sa-sheet>.dblite-builder-fields{position:absolute!important;left:calc(var(--sa-u)*10);right:calc(var(--sa-u)*10);top:calc(var(--sa-u)*58);z-index:40;height:auto!important;max-height:calc(618px - var(--sa-u)*58);overflow:hidden auto!important;scrollbar-width:thin;padding:calc(var(--sa-u)*16)!important;background:#141a30;border:1px solid #3d4a78;border-radius:calc(var(--sa-u)*8);box-shadow:0 calc(var(--sa-u)*18) calc(var(--sa-u)*48) #000b}
  & .dblite-builder-fields>:is(.dblite-search-text,.dblite-fetch-filter,.dblite-lab-filter){display:none!important}
  & .dblite-builder-more>summary{font-size:calc(var(--sa-u)*14)!important;color:#94a0bf;padding:calc(var(--sa-u)*4) 0 calc(var(--sa-u)*12)!important}& .dblite-builder-more>summary:hover{color:#fff}& .dblite-checks[aria-label]::before{content:attr(aria-label);color:#94a0bf}
  & .dblite-builder-more>.dblite-describe,& .dblite-builder-more>.dblite-lab-open{display:none!important}
  & .dblite-builder-search .dblite-filter-grid{grid-template-columns:repeat(auto-fill,minmax(calc(var(--sa-u)*150),1fr))!important;gap:calc(var(--sa-u)*8)!important;margin:0 0 calc(var(--sa-u)*14)!important}
  & .dblite-filter{border:0!important;border-radius:calc(var(--sa-u)*5)!important;background:#1a2240!important}
  & .dblite-filter>summary{height:calc(var(--sa-u)*32)!important;padding:0 calc(var(--sa-u)*10)!important;font-size:calc(var(--sa-u)*14)!important}
  & .dblite-filter-count{font-size:calc(var(--sa-u)*12)!important;line-height:1.4!important}
  & .dblite-builder-search .dblite-filter>.dblite-options{top:auto!important;left:0!important;right:0!important;margin-top:calc(var(--sa-u)*4)!important;grid-template-columns:repeat(auto-fill,minmax(calc(var(--sa-u)*130),1fr))!important;max-height:calc(var(--sa-u)*300)!important;background:#1a2240!important;border:1px solid #3d4a78!important;box-shadow:0 calc(var(--sa-u)*12) calc(var(--sa-u)*30) #000b!important;padding:calc(var(--sa-u)*8)!important}
  & .dblite-options label{font-size:calc(var(--sa-u)*13)!important;line-height:1.2!important;padding:calc(var(--sa-u)*5)!important}
  & .dblite-stat-grid{grid-template-columns:repeat(auto-fit,minmax(calc(var(--sa-u)*132),1fr))!important;gap:calc(var(--sa-u)*12)!important;margin-bottom:calc(var(--sa-u)*14)}
  & .dblite-range{font-size:calc(var(--sa-u)*13)!important;color:#94a0bf;gap:calc(var(--sa-u)*4)!important}
  & .dblite-builder-fields :is(input:not([type=checkbox]),select){height:calc(var(--sa-u)*32)!important;min-height:0!important;font-size:calc(var(--sa-u)*14)!important;padding:0 calc(var(--sa-u)*8)!important;background-color:#0a0e1c!important;border-color:#252e50!important}
  & .dblite-builder-fields button:not(.sa-plain){height:calc(var(--sa-u)*32)!important;font-size:calc(var(--sa-u)*14)!important}
  & .dblite-builder-more{padding:0!important;display:block}& .dblite-checks{gap:calc(var(--sa-u)*14)!important;font-size:calc(var(--sa-u)*14)!important;padding:0 0 calc(var(--sa-u)*12)!important}& .dblite-builder-points{font-size:calc(var(--sa-u)*14)!important;padding:0 0 calc(var(--sa-u)*14)!important}
  & .dblite-builder-search .dblite-builder-fields input[type=checkbox]{width:calc(var(--sa-u)*15)!important;height:calc(var(--sa-u)*15)!important;min-height:0!important;margin-right:calc(var(--sa-u)*6)!important}
  & .dblite-stat-relation{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(calc(var(--sa-u)*132),1fr));gap:calc(var(--sa-u)*8)!important;margin-bottom:calc(var(--sa-u)*12)}& .dblite-stat-relation>label,& .dblite-builder-more>label{font-size:0!important}
  & .dblite-access-options:not([hidden]){font-size:calc(var(--sa-u)*14)!important;margin-bottom:calc(var(--sa-u)*14)}
  & .sa-sheetend{display:flex;justify-content:flex-end;gap:calc(var(--sa-u)*8);margin-top:calc(var(--sa-u)*12)}& .dblite-builder-search .sa-strong{color:#ffcf6b!important}
  & .dblite-builder-search.sa-lab>.sa-find{display:none}& .dblite-builder-search.sa-lab{background:#141a30!important}& .dblite-builder-search.sa-lab>.dblite-lab{flex:0 0 100%;min-width:0;height:auto!important;max-height:calc(var(--sa-u)*380)}& .dblite-lab :is(input:not([type=checkbox]),select,button){height:calc(var(--sa-u)*30)!important;min-height:0!important;font-size:calc(var(--sa-u)*13.500)!important}& .dblite-lab,& .dblite-lab :is(p,span,label,strong,summary){font-size:calc(var(--sa-u)*13.500)!important;line-height:1.3!important}
  /* the deck */
  & :is(.deck_bg,.side_bg,.extra_bg){background:transparent!important;border-color:transparent!important;box-shadow:none!important}
  & .deck_bg>:is(.total_bg,.total_effect_bg,.total_spell_bg,.total_trap_bg,.points,.token_btn,.sort_btn,.info_btn,.locked_btn,.unlocked_btn,.skill_btn,.deck_lbl,.dblite-deck-undo),& :is(.side_lbl,.extra_lbl){visibility:hidden!important}
  & .deck_bg>:is(.total_bg,.total_effect_bg,.total_spell_bg,.total_trap_bg,.points) *{visibility:hidden!important}
  & :is(.side_bg,.extra_bg){border-top:1px solid #252e50!important;border-radius:0!important}
  & :is(.deck_slot,.side_slot,.extra_slot) .content{background:#ffffff06!important;box-shadow:inset 0 0 0 1px #2b3661!important;border-radius:3px!important}
  & :is(.side_mask,.extra_mask){background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 44 62' preserveAspectRatio='none'%3E%3Crect x='3.500' y='1.500' width='37' height='58' rx='2' fill='%23ffffff' fill-opacity='.024' stroke='%232b3661' vector-effect='non-scaling-stroke'/%3E%3C/svg%3E") 0 0/calc(100%/15) 100% repeat-x!important}
  & :is(.sa-rail,.sa-zone){position:absolute;z-index:4;display:flex;flex-direction:column;align-items:center;color:#94a0bf}
  & .sa-rail{gap:calc(var(--sa-u)*12);padding:calc(var(--sa-u)*6) 0}
  & :is(.sa-count,.sa-zone){display:flex;flex-direction:column;align-items:center;background:none!important;border:0!important;padding:0!important;font-size:calc(var(--sa-u)*11)!important;line-height:1.15;color:#94a0bf!important}
  & .sa-zone{justify-content:center}& :is(.sa-count,.sa-zone) b{font-size:calc(var(--sa-u)*17);font-weight:600;color:#dfe5f2;font-variant-numeric:tabular-nums}
  & .sa-c-main b{font-size:calc(var(--sa-u)*26)}& .sa-c-mon b{color:#e2a56b}& .sa-c-spell b{color:#5fc9a8}& .sa-c-trap b{color:#d58ac0}& .sa-zone.sa-over b{color:#ff8f7d}
  & .sa-points:hover b{color:#fff}& .sa-gap{flex:1}
  & .sa-rail .sa-points{max-width:100%;border:1px solid #4a588c!important;border-radius:calc(var(--sa-u)*999)!important;padding:calc(var(--sa-u)*4) calc(var(--sa-u)*7)!important;cursor:pointer;gap:calc(var(--sa-u)*1)}
  & .sa-rail .sa-points[aria-pressed=true]{background:#ffbe3d2e!important;border-color:#ffbe3d!important;color:#ffcf6b!important}& .sa-rail .sa-points[aria-pressed=true] b{color:#ffcf6b}
  & .sa-rail .sa-points[aria-pressed=false]{border-style:dashed!important;color:#7f8ab0!important}& .sa-rail .sa-points[aria-pressed=false] b{color:#8f99bd}
  & .sa-rail .sa-points:hover{border-color:#ffcf6b!important}
  & .sa-rail .sa-ract{width:calc(var(--sa-u)*34)!important;flex:none;height:calc(var(--sa-u)*34)!important;display:flex;align-items:center;justify-content:center;border:0!important;background:none!important;color:#94a0bf!important;padding:0!important;border-radius:calc(var(--sa-u)*5)!important}
  & .sa-rail .sa-ract{margin-bottom:calc(var(--sa-u)*-8)!important}& .sa-ract:hover:not(:disabled){background:#1a2240!important;color:#fff!important}& .sa-ract:disabled{opacity:.35;cursor:default}
  /* the card read, and the deck's tools under it */
  &.dblite-solo-ready:not(.dblite-overview-sized) #preview_txt{height:calc(328px - var(--sa-u)*97)!important}
  & #preview_txt{box-shadow:none!important;background:transparent!important;border-radius:0!important}
  & :is(.dblite-solo-launch>button,.dbetter-guide-button){visibility:hidden!important}
  & .sa-tools{position:absolute;z-index:4;display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1fr);grid-auto-rows:calc(var(--sa-u)*31);align-content:end}
  /* Its buttons sit at its bottom: the empty part above them lay over the last line of the card text, "⤺ Access · Starters · Ideas", and took its clicks (user, 2026-11-27: "some cards I can click, some I can't"). */
  & .sa-tools{pointer-events:none}& .sa-tools>*{pointer-events:auto}
  & .sa-tool{display:flex;align-items:center;gap:calc(var(--sa-u)*7);border:0!important;background:none!important;color:#c3cbe0!important;font-size:calc(var(--sa-u)*13.500)!important;padding:0 calc(var(--sa-u)*5)!important;border-radius:calc(var(--sa-u)*5)!important;text-align:left;overflow:hidden}
  & .sa-tools>.sa-tool{width:100%!important}& .sa-tool:hover:not(:disabled){background:#1a2240!important;color:#fff!important}& .sa-tool:first-child{color:#ffcf6b!important}& .sa-tool:disabled{opacity:.4}
  `.replace(/&/g, 'html.dblite-app-on:not(.sa-x) #deck_constructor.sa-deckon');


  /* The front page: DuelingBook's own nodes and its own sign-in form, quieter. */
  const FRONT_CSS = `
  & #yugioh_logo,& .brionac_hidden{display:none!important}
  & #brionac_large{opacity:.13!important;filter:saturate(.35) brightness(.8)!important}
  & #db_logo{translate:0 -70px;filter:drop-shadow(0 8px 24px #000a)}
  & #login_box>div>.background{background:#141a30!important;border:1px solid #2b3661!important;border-radius:9px!important;opacity:1!important;box-shadow:0 18px 50px #0008!important}
  & #login_box :is(span,div,input){font-family:Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif!important}
  & #login_box :is(.username_lbl,.password_lbl,.email_lbl,.desc_txt,.remember_lbl,#logged_in_as_lbl){color:#94a0bf!important}
  & #login_box #logged_in .username_txt{color:#ffcf6b!important}
  & #login_box :is(.register_btn:not(input),.forgot_password_btn,.back_btn,.logout_btn,.switch_account_btn){color:#8fb4ff!important;text-decoration:none!important}& #login_box :is(.register_btn:not(input),.forgot_password_btn,.back_btn,.logout_btn,.switch_account_btn):hover{color:#fff!important}
  & #login_box .textinput,& #login_box input:is(.username_txt,.password_txt,.email_txt){background:#070a15!important;border:1px solid #4a588c!important;border-radius:5px!important;box-shadow:none!important;color:#f2f5fb!important;outline:0!important}
  & #login_box input:is(.username_txt,.password_txt,.email_txt):focus{border-color:#ffbe3d!important;box-shadow:0 0 0 2px #ffbe3d40!important}
  & #login_box .button{background:#1a2240!important;border:1px solid #3d4a78!important;border-radius:5px!important;color:#dfe5f2!important;box-shadow:none!important}& #login_box .button:hover{background:#26305a!important}
  & #login_box .button.proxy:not(:has(+.google)){background:#2a5f47!important;border-color:#3f8a68!important;color:#fff!important}
  html.dblite-app-out:not(.sa-x):not(.sa-y):not(.sa-z) #front_page #bulletin_txt,html.dblite-app-out:not(.sa-x):not(.sa-y):not(.sa-z) #front_page #bulletin_txt{background:#0f1426cc!important;border:0!important;border-left:2px solid #2b3661!important;border-radius:0!important;color:#c3cbe0!important;box-shadow:none!important;padding-left:12px!important;box-sizing:border-box!important}
  & #bulletin_txt :is(span,b,font,u,a,i){font-family:Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif!important;color:#c3cbe0!important}& #bulletin_txt b,& #bulletin_txt b font{color:#ffcf6b!important}& #bulletin_txt :is(u,a,u font){color:#8fb4ff!important}
  html.dblite-app-out #welcome_buttons span{font-family:Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif!important;color:#94a0bf!important;font-weight:400!important;text-shadow:none!important}html.dblite-app-out #welcome_buttons span:hover{color:#fff!important}
  html.dblite-app-out .privacy_policy a{color:#6d7899!important}
  & #bulletin_txt *{background-color:transparent!important}
  & #duel_btn img{opacity:0!important}& #duel_btn::after{content:"Enter";position:absolute;left:4%;top:31%;width:72%;height:38%;display:flex;align-items:center;justify-content:center;border-radius:9px;background:#2a5f47;border:1px solid #3f8a68;color:#fff;font:600 26px Bahnschrift,"Segoe UI",system-ui,sans-serif;pointer-events:none}& #duel_btn:hover::after{background:#337556}
  html.dblite-app-out :is(#privacy_policy,#privacy_btn,a[href*=privacy]){color:#6d7899!important}
  `.replace(/&/g, 'html.dblite-app-out #front_page');
  // The Deck Constructor's controls in the bar.
  const ctxFor = {
    deck_constructor() {
      const out = [], pick = field('#decklist_cb'); pick.classList.add('sa-deckpick'); pick.title = 'Open a deck';
      const save = proxy('Save', '#save_btn', 'sa-btn sa-go'); save.prepend(icon('save'));
      const extra = btn('Deck', (event, b) => menu(b, [
        ['plus', 'New deck', '#new_btn'], ['pen', 'Rename', '#rename_btn'], ['save', 'Save as…', '#save_as_btn'], ['star', 'Set as default', '#deck_constructor .default_btn'], ['up', 'Import', '#import_btn'], ['down', 'Export', '#export_btn'], ['out', 'Clear the cards', '#clear_btn'], null, ['trash', 'Delete deck', '#delete_btn', true],
      ].map(entry => { if (!entry) return { node: el('div', 'sa-line') }; const [pic, text, sel, danger] = entry, n = one(sel); return n && { icon: pic, text: sel === '#clear_btn' && /undo/i.test(n.value) ? 'Undo clear' : text, off: !usable(n), danger: !!danger, run: () => press(n) }; })));
      extra.append(el('span', 'sa-caret', '▾')); extra.title = 'New, rename, import, export and the rest';
      out.push(pick, save, extra);
      return out;
    }
  };

  function enter(name, kind) {
    const before = current; current = name; currentKind = kind;
    closeMenu();
    root.dataset.saScreen = name; root.dataset.saKind = kind;
    parts.ctx.replaceChildren(...(ctxFor[name]?.() || []));
    if (kind === 'own') {
      let built = parts.built.get(name);
      if (!built) { built = pages[name].build(); built.classList.add('sa-view'); built.dataset.view = name; parts.built.set(name, built); }
      if (built.parentNode !== parts.page || parts.page.children.length !== 1) parts.page.replaceChildren(built);
      if (before && before !== name) { built.classList.remove('sa-enter'); void built.offsetWidth; built.classList.add('sa-enter'); }
      pages[name].enter?.();
    } else parts.page.replaceChildren();
    if (social.panel === 'dm') openPanel('dms');
    window.DBLiteAppLayout?.();
  }
  function tick(force = false, groups = null) {
    if (!doc.body || !window.document || doc.hidden) return;
    const on = active(), name = label(), kind = on ? kindOf(name) : 'off';
    if (on && !parts) buildShell();
    const visible = kind === 'own' || kind === 'native';
    pageSwitch(name, visible);
    if (!parts) return;
    if (!on) { endTrip(); for (const node of social.hid) node.style.display = 'block'; social.hid.clear(); }
    // The deck builder's dark rules need the Night class, whatever the theme; the Classic theme gets its own back outside.
    if (visible && !root.classList.contains('dbetter-night')) { root.classList.add('dbetter-night'); parts.themeNight = true; } else if (!visible && parts.themeNight) { if (root.dataset.dbetterTheme === 'classic') root.classList.remove('dbetter-night'); parts.themeNight = false; }
    root.classList.toggle('dblite-app-on', visible); root.classList.toggle('dblite-app-out', kind === 'out');
    if (root_.hidden === visible) root_.hidden = !visible;
    if (!visible) { observeMirrors(); if (deckUi.ui) syncDeck(); if (current) { current = ''; currentKind = kind; delete root.dataset.saScreen; delete root.dataset.saKind; parts.ctx.replaceChildren(); window.DBLiteAppLayout?.(); } currentKind = kind; updateDialog(); return; }
    const entering = name !== current || kind !== currentKind;
    if (entering) enter(name, kind);
    if (entering || force) observeMirrors(name);
    const needs = group => force || entering || !groups || groups.has(group);
    if (social.panel && parts.col.hidden) openPanel(social.panel === 'dm' ? 'dms' : social.panel);
    if (needs('screen')) {
      if (kind === 'own') { try { pages[name].update(); } catch (error) { warn(error); } }
      syncMirrors();
      if (name === DECK || entering && deckUi.ui) { try { syncDeck(); } catch (error) { warn(error); } }
    }
    if (needs('social')) {
      barState(); chats();
      if (groups?.has('social') || Date.now() - panelAt > 700) { panelAt = Date.now(); fillPanel(); }
    }
    if (needs('dialogs')) { updateDialog(); loading(); }
    if (needs('notices')) notices();
  }
  // From a duel you watch to a player's profile: DuelingBook shows its bare board until the profile answers. Covered until then.
  let cover = null;
  doc.addEventListener('dblite-leaving', event => {
    if (!active() || cover || !DUEL.test(label())) return;
    const at = Date.now();
    cover = el('div', 'sa-cover', `Opening ${event.detail?.name || 'the'}${event.detail?.name ? '’s' : ''} profile…`);
    cover.style.cssText = 'position:fixed;inset:0;z-index:2147483640;display:flex;align-items:center;justify-content:center;background:#0f1426;color:#94a0bf;font:16px Bahnschrift,"Segoe UI",system-ui,sans-serif';
    doc.body.append(cover);
    const timer = setInterval(() => {
      const age = Date.now() - at;
      if (age < 12000 && active() && !/^profile_viewer/.test(label()) && !(age > 400 && (dialogNode() || !displayed(doc.getElementById('dim'))))) return;
      clearInterval(timer); try { tick(true); } finally { cover.remove(); cover = null; }
    }, 30);
  });
  const dirtyMirrors = new Set();
  function soon(group = 'all') {
    if (doc.hidden) return;
    dirtyMirrors.add(group);
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const groups = new Set(dirtyMirrors); dirtyMirrors.clear();
      tick(groups.has('all'), groups);
    });
  }
  const mirrorTargets = new Map();
  const mirrorObserver = new MutationObserver(records => {
    for (const { target } of records) {
      for (let node = target; node; node = node.parentNode) {
        const group = mirrorTargets.get(node);
        if (group) { soon(group); break; }
      }
    }
  });
  function observeMirrors(name) {
    const targets = new Map();
    if (name) {
      const add = (selector, group) => { for (const node of all(selector)) targets.set(node, group); };
      if (name === 'duel_room') add('#duel_room', 'screen');
      add('#private_chat,#public_chat,#online_users', 'social');
      add(`${BOXES},#dim`, 'dialogs');
      add('#notifications', 'notices');
    }
    if (targets.size === mirrorTargets.size && [...targets.keys()].every(node => mirrorTargets.has(node))) return;
    mirrorObserver.disconnect(); mirrorTargets.clear();
    for (const [node, group] of targets) {
      mirrorTargets.set(node, group);
      mirrorObserver.observe(node, { subtree: true, childList: true, characterData: true, attributes: true,
        attributeFilter: ['class', 'style', 'hidden', 'disabled', 'selected', 'checked'] });
    }
  }

  window.DBLiteAppRight = () => root.classList.contains('dblite-app-on') && currentKind === 'native' && parts && !parts.col.hidden ? Math.round(parts.col.getBoundingClientRect().width) || 0 : 0;
  // Room for the bar: read by content.js's layout (the stage sits under it on DuelingBook's own screens).
  window.DBLiteAppInset = () => root.classList.contains('dblite-app-on') ? (innerWidth >= 2000 ? 56 : 48) : 0;
  const realCall = { __profile: openProfile };
  function goCall(fn, args) { return realCall[fn] ? realCall[fn](...args) : call(fn, ...args); }

  // The shell's rules carry its id, so DuelingBook's stylesheet and the Night theme never win over them.
  function scope(css) {
    return css.replace(/(^|[}\n])(\s*)(\.sa(?:-|[ >:\[*])[^{}@\n]*)\{/g, (m, a, gap, sel) => {
      const out = []; let depth = 0, part = '';
      for (const ch of sel) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && !depth) { out.push(part); part = ''; } else part += ch; }
      out.push(part);
      return `${a}${gap}${out.map(x => x.trim()).map(x => /^\.sa-return/.test(x) ? x : /^\.sa(?![-\w])/.test(x) ? x.replace('.sa', '#dblite-app') : /^\.sa-(?:with-col|moving) /.test(x) ? `#dblite-app${x}` : `#dblite-app ${x}`).join(',')}{`;
    });
  }
  const CSS = `
  .sa{--bg:#0f1426;--panel:#141a30;--panel2:#1a2240;--line:#252e50;--line2:#3d4a78;--ink:#dfe5f2;--dim:#94a0bf;--faint:#6d7899;--gold:#ffbe3d;--gold2:#ffcf6b;--red:#f2604e;--green:#56c98a;--bar:48px;--col:min(320px,26vw);
    --fs:clamp(13px,.5vw + 6.500px,18px);position:fixed;inset:0;z-index:2147483000;pointer-events:none;color:var(--ink);font:var(--fs)/1.35 Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:normal;text-align:left;user-select:none;-webkit-user-select:none}
  .sa *{box-sizing:border-box}
  @media (min-width:2000px){#dblite-app{--bar:56px}}
  .sa[hidden],.sa [hidden],.sa-return[hidden]{display:none!important}
  .sa>*{pointer-events:auto}
  .sa button,.sa input,.sa select,.sa textarea{font-family:inherit;letter-spacing:normal;margin:0;text-shadow:none}
  .sa-ico{width:1.25em;height:1.25em;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;opacity:.85}
  .sa-bar{position:absolute;left:0;right:0;top:0;height:var(--bar);display:flex;align-items:center;gap:14px;padding:0 14px;background:#0c1020;border-bottom:1px solid var(--line);z-index:4}
  .sa-bar button,.sa-col button,.sa-x{cursor:pointer}
  .sa-brand{display:flex;align-items:center;gap:8px;background:none!important;border:0!important;color:var(--gold2)!important;font-size:calc(var(--fs) + 2px)!important;font-weight:600;padding:4px 6px!important;border-radius:6px;white-space:nowrap}
  .sa-brand:hover{color:#fff!important}
  .sa-nav,.sa-right{display:flex;align-items:stretch;gap:2px;height:100%}
  .sa-right{margin-left:auto}
  .sa-place{position:relative;display:flex;align-items:center;gap:7px;padding:0 12px!important;background:none!important;border:0!important;border-radius:0!important;color:var(--dim)!important;font-size:var(--fs)!important;white-space:nowrap;opacity:1!important;transition:color .12s}
  .sa-place::after{content:"";position:absolute;left:12px;right:12px;bottom:0;height:2px;border-radius:2px 2px 0 0;background:var(--gold);scale:0 1;transition:scale .16s}
  .sa-place:hover{color:var(--ink)!important}.sa-place.sa-on{color:var(--gold2)!important}.sa-place.sa-on::after{scale:1 1}
  .sa-place i{font-style:normal;font-size:.8em;line-height:1;padding:3px 6px;border-radius:9px;background:var(--red);color:#fff}.sa-place i:empty{display:none}
  .sa-me span{max-width:13ch;overflow:hidden;text-overflow:ellipsis}
  .sa-ctx{display:flex;align-items:center;gap:8px;min-width:0;margin-left:10px}.sa-ctx:empty{display:none}
  .sa-ctx::before{content:"";width:1px;height:22px;background:var(--line2);margin-right:6px}
  .sa-page{position:absolute;inset:var(--bar) 0 0 0;background:var(--bg);display:none;min-width:0}
  html[data-sa-kind=own] #dblite-app .sa-page{display:block}
  .sa-with-col .sa-page{right:var(--col)}
  .sa-view{position:absolute;inset:0;min-width:0;min-height:0}
  .sa-enter{animation:sa-enter .18s ease-out}
  @keyframes sa-enter{from{opacity:0;transform:translateY(6px)}}
  .sa-veil{position:absolute;inset:var(--bar) 0 0 0;background:var(--bg);display:none!important;z-index:2}.sa-moving .sa-veil{display:block!important}
  .sa-col{position:absolute;top:var(--bar);right:0;bottom:0;width:var(--col);display:flex;flex-direction:column;gap:8px;padding:8px 12px 12px;background:#0c1020;border-left:1px solid var(--line);z-index:3}
  html[data-sa-kind=native] #dblite-app .sa-col{box-shadow:-18px 0 40px #0009}
  .sa-tabs{display:flex;gap:2px;border-bottom:1px solid var(--line)}
  .sa-tab{background:none!important;border:0!important;border-bottom:2px solid transparent!important;border-radius:0!important;color:var(--dim)!important;padding:7px 8px!important;font-size:.95em!important;white-space:nowrap}
  .sa-tab.sa-on{color:var(--gold2)!important;border-bottom-color:var(--gold)!important}.sa-tab:hover{color:var(--ink)!important}
  .sa-x{background:none!important;border:0!important;color:var(--dim)!important;font-size:1.2em!important;line-height:1;padding:4px 8px!important;border-radius:4px;min-width:0;cursor:pointer}.sa-x:hover{color:var(--gold2)!important}.sa-tabs .sa-x{margin-left:auto}
  .sa-plist,.sa-msgs{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#3d4a78 transparent}
  .sa-msgs{line-height:1.42;user-select:text;-webkit-user-select:text}
  .sa-msgs p{margin:0 0 5px;overflow-wrap:anywhere}.sa-msgs p b{color:#ff8f7d;font-weight:600;cursor:pointer}.sa-msgs p.sa-mine b{color:var(--gold);cursor:default}.sa-msgs p.sa-note{color:var(--faint)}
  .sa-gt{position:sticky;top:0;background:#0c1020;color:var(--faint);font-size:.82em;padding:8px 6px 4px}
  .sa-pr{display:flex;align-items:center;gap:9px;width:100%;background:none!important;border:0!important;border-radius:5px!important;color:var(--ink)!important;font-size:var(--fs)!important;text-align:left;padding:6px 6px!important}
  .sa-pr:hover{background:#ffffff0f!important}.sa-nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sa-pr i{font-style:normal;font-size:.8em;color:var(--faint)}.sa-pr.sa-unread .sa-nm{color:var(--gold2);font-weight:600}
  .sa-dot{width:8px;height:8px;border-radius:50%;background:#56617f;flex:none}.sa-dot.sa-in{background:var(--green)}.sa-dot.sa-away{background:#d6a23e}
  .sa-phead{display:flex;align-items:center;gap:6px}
  .sa-name{background:none!important;border:0!important;color:var(--ink)!important;font-size:var(--fs)!important;font-weight:600;padding:4px!important;text-align:left;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer}.sa-name:hover{color:var(--gold2)!important}
  .sa-hint{color:var(--faint);margin:6px;font-size:.95em}
  .sa-chat{display:flex;gap:6px;align-items:flex-end}.sa-chat textarea{flex:1;min-width:0;resize:none;height:38px;padding:8px 10px}
  .sa :is(input:not([type=checkbox]):not([type=range]),select,textarea){background-color:#0a0e1c!important;border:1px solid var(--line2)!important;border-radius:5px!important;color:var(--ink)!important;font-size:var(--fs)!important;box-shadow:none!important;outline:none;opacity:1!important}
  .sa :is(input:not([type=checkbox]):not([type=range]),select){height:calc(var(--fs)*2 + 8px)!important;min-height:0!important;padding:0 9px!important;width:100%}
  .sa .sa-field select,.sa select.sa-sel{appearance:none;-webkit-appearance:none;padding-right:26px!important;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%2394a0bf' stroke-width='1.6'/%3E%3C/svg%3E")!important;background-repeat:no-repeat!important;background-position:right 9px center!important;cursor:pointer;text-overflow:ellipsis}
  /* A chooser is a raised button; a text box is a well. */
  .sa :is(.sa-field,.sa-ctx,.sa-form,.sa-dlg,.sa-card,.sa-lhead) select:not(.sa-none):not(.sa-none2):not(.sa-none3){background-color:var(--panel2)!important;border-color:transparent!important}.sa :is(.sa-field,.sa-ctx,.sa-dlg,.sa-card,.sa-lhead) select:hover:not(:disabled):not(.sa-none):not(.sa-none2){background-color:#26305a!important}
  .sa select option,.sa select optgroup{background:#141a30;color:#dfe5f2}
  .sa :is(input,select,textarea):focus-visible{border-color:var(--gold)!important}
  .sa :is(input,select):disabled{opacity:.45!important;cursor:default}
  .sa input::placeholder,.sa textarea::placeholder{color:#66719a!important;opacity:1!important;font-weight:400!important}.sa :is(input:not([type=checkbox]):not([type=range]),textarea){cursor:text}.sa :is(input:not([type=checkbox]):not([type=range]),textarea):hover:not(:disabled){border-color:#6d7cb5!important}.sa :is(input:not([type=checkbox]):not([type=range]),textarea):focus{box-shadow:0 0 0 2px #ffbe3d40!important;border-color:var(--gold)!important}
  .sa input[type=checkbox]{appearance:none;-webkit-appearance:none;width:18px!important;height:18px!important;flex:none;border:1px solid var(--line2)!important;border-radius:4px;background:#0a0e1c!important;cursor:pointer;position:relative;opacity:1!important}
  .sa input[type=checkbox]:checked{background:var(--gold)!important;border-color:var(--gold)!important}.sa input[type=checkbox]:checked::after{content:"";position:absolute;left:5px;top:1px;width:5px;height:10px;border:solid #1a1405;border-width:0 2px 2px 0;rotate:45deg}
  .sa input[type=checkbox]:disabled{opacity:.4!important}
  .sa-field{display:flex;flex-direction:column;gap:3px;min-width:0}.sa-field.sa-check{flex-direction:row;align-items:center;gap:8px;cursor:pointer}.sa-fl{color:var(--dim);font-size:.86em}.sa-check .sa-fl{color:var(--ink);font-size:.95em}
  .sa-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;background:#1a2240!important;border:1px solid var(--line2)!important;color:var(--ink)!important;border-radius:6px!important;padding:0 13px!important;min-height:calc(var(--fs)*2 + 8px);font-size:var(--fs)!important;white-space:nowrap;cursor:pointer;opacity:1!important;transition:background .12s,border-color .12s}
  .sa-dlg .sa-btn:focus-visible{outline-color:#dfe5f2!important}
  .sa-btn:hover:not(:disabled){background:#26305a!important;border-color:#6576b4!important}.sa-btn:active:not(:disabled){translate:0 1px}.sa-btn:disabled{opacity:.4!important;cursor:default}
  .sa-btn.sa-go{background:#2c5f47!important;border-color:#4fa97a!important;color:#eafff2!important}.sa-btn.sa-go:hover:not(:disabled){background:#3a7a5b!important}
  .sa-btn.sa-danger{border-color:#8a4038!important;color:#ffb3a8!important}.sa-btn.sa-danger:hover:not(:disabled){background:#4a2320!important}
  .sa-btn.sa-big{flex:1;min-height:calc(var(--fs)*2 + 14px);font-weight:600}
  .sa :is(button,summary):focus-visible{outline:2px solid var(--gold)!important;outline-offset:1px}
  .sa-caret{font-size:.8em;opacity:.8}
  .sa-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  .sa-menu{position:absolute;z-index:9;min-width:220px;max-height:calc(100vh - 70px);overflow-y:auto;padding:6px;border-radius:9px;background:var(--panel);box-shadow:0 18px 50px #000c,0 0 0 1px var(--line2);scrollbar-width:thin}
  .sa-mi{display:flex;align-items:center;gap:10px;width:100%;background:none!important;border:0!important;border-radius:5px!important;color:var(--ink)!important;font-size:var(--fs)!important;text-align:left;padding:7px 9px!important;cursor:pointer}
  .sa-mi:hover:not(:disabled),.sa-mi:focus-visible{background:#26305a!important}.sa-mi:disabled{opacity:.4;cursor:default}.sa-mi.sa-on{color:var(--gold2)!important}.sa-mi.sa-danger{color:#ffb3a8!important}.sa-mi span{flex:1}.sa-mi i{font-style:normal;background:var(--red);border-radius:9px;padding:1px 7px;font-size:.8em}
  .sa-mi .sa-chev{flex:none;color:var(--faint);transition:rotate .12s}.sa-mi[aria-expanded=true] .sa-chev{rotate:90deg}.sa-mi.sa-kid{padding-left:34px!important}
  .sa-line{height:1px;background:var(--line);margin:5px 4px}
  .sa-mt{color:var(--faint);font-size:.82em;padding:8px 9px 3px}.sa-mt:empty{display:none}
  .sa-vol{display:flex;align-items:center;gap:10px;padding:7px 9px}.sa-vol input{flex:1;min-width:0;accent-color:var(--gold)}
  .sa-wideform{padding:14px;width:min(460px,90vw)}.sa-filters{display:grid;grid-template-columns:1fr 1fr;gap:10px}
  .sa-toast{position:absolute;left:50%;bottom:26px;translate:-50% 0;z-index:12;padding:11px 18px;border-radius:8px;background:var(--panel2);box-shadow:0 12px 36px #000b,0 0 0 1px var(--line2);max-width:70vw;animation:sa-enter .18s ease-out}
  .sa-notes{position:absolute;right:18px;bottom:18px;z-index:10;display:flex;flex-direction:column;gap:8px;width:min(340px,80vw)}.sa-with-col .sa-notes{right:calc(var(--col) + 18px)}.sa-notice{display:flex;align-items:flex-start;gap:6px;padding:9px 12px;border-radius:8px;background:var(--panel2);box-shadow:0 12px 36px #000b,0 0 0 1px var(--line2);animation:sa-enter .18s ease-out}.sa-notice .sa-name{white-space:normal;font-weight:400;margin-right:auto}.sa-notes:empty{display:none}
  .sa-load{position:absolute;right:calc(50% - 22px);top:calc(var(--bar) + 14px);z-index:11;padding:8px;border-radius:50%;background:#0c1020e6;box-shadow:0 0 0 1px var(--line);pointer-events:none}
  .sa-spin{display:block;width:28px;height:28px;border-radius:50%;border:3px solid #ffffff22;border-top-color:var(--gold);animation:sa-spin .8s linear infinite}@keyframes sa-spin{to{rotate:360deg}}
  .sa-modal{position:absolute;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;background:#050813b8;animation:sa-fade .12s}
  @keyframes sa-fade{from{opacity:0}}
  .sa-dlg{width:min(460px,92vw);max-height:80vh;overflow:auto;display:flex;flex-direction:column;gap:14px;padding:22px;border-radius:12px;background:var(--panel);box-shadow:0 22px 60px #000d,0 0 0 1px var(--line2);font-size:calc(var(--fs) + 1px)}
  .sa-dlg h2{margin:0;font-size:1.3em;color:var(--gold2);font-weight:600}.sa-dlg p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text}.sa-dlg .sa-row{justify-content:flex-end}.sa-dlg .sa-btn{min-width:84px}
  .sa-choices{max-height:46vh;overflow-y:auto}
  /* Home */
  .sa-home{display:grid;grid-template-columns:clamp(220px,16vw,320px) minmax(0,1fr) clamp(260px,20vw,400px);grid-template-rows:minmax(0,1fr);gap:18px;padding:18px}.sa-home.sa-noaside{grid-template-columns:clamp(220px,16vw,320px) minmax(0,1fr)}.sa-noaside .sa-homer{display:none}
  .sa-homel,.sa-homer{display:flex;flex-direction:column;gap:10px;overflow-y:auto;min-height:0;scrollbar-width:thin;scrollbar-color:#3d4a78 transparent}
  .sa-tile{display:grid;grid-template-columns:auto 1fr;align-items:center;gap:1px 13px;text-align:left;background:var(--panel)!important;border:1px solid var(--line)!important;border-radius:10px!important;color:var(--ink)!important;padding:12px 15px!important;cursor:pointer;transition:background .12s,border-color .12s}
  .sa-tile:hover{background:#1c2547!important;border-color:#6576b4!important}.sa-tile .sa-ico{grid-row:1/3;width:1.9em;height:1.9em;color:var(--gold);stroke-width:1.5}.sa-tile b{font-weight:600;font-size:calc(var(--fs) + 2px)}.sa-tile small{color:var(--dim);font-size:calc(var(--fs)*.9)}
  .sa-homem{display:flex;flex-direction:column;gap:12px;min-height:0;min-width:0;max-width:980px;width:100%;justify-self:center}
  .sa-feedh{display:flex;align-items:center;gap:12px}.sa-feedh h2{margin:0 auto 0 0;font-size:calc(var(--fs) + 6px);font-weight:600;color:#f2f5fb}.sa-feedh .sa-field{width:200px}
  .sa-post{display:flex;gap:8px;align-items:stretch}.sa-post textarea{flex:1;min-width:0;resize:vertical;padding:9px 11px;min-height:calc(var(--fs)*2 + 26px)}.sa-replyf{margin:8px 0 2px}
  .sa-feed{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:9px;scrollbar-width:thin;scrollbar-color:#3d4a78 transparent;padding-right:4px}
  .sa-st{display:flex;gap:12px;flex:none;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:12px 14px;content-visibility:auto;contain-intrinsic-size:auto 110px}.sa-replies .sa-st{background:none;border:0;border-radius:0;padding:8px 0 0}
  .sa-replies:not(:empty){margin-top:8px;padding-left:12px;border-left:2px solid var(--line)}
  .sa-face{position:relative;flex:none;width:calc(var(--fs)*3);height:calc(var(--fs)*3);border-radius:50%;overflow:hidden;background:#26305a;color:var(--dim);display:flex;align-items:center;justify-content:center;font-size:1.2em}.sa-face img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.sa-replies .sa-face{width:calc(var(--fs)*2.2);height:calc(var(--fs)*2.2);font-size:1em}
  .sa-stb{flex:1;min-width:0}.sa-sth{display:flex;align-items:baseline;gap:9px}.sa-sth .sa-name{padding:0!important}.sa-sth time{color:var(--faint);font-size:.88em;margin-left:auto;white-space:nowrap}.sa-role{font-style:normal;font-size:.82em;color:var(--gold2)}
  .sa-stt{overflow-wrap:anywhere;user-select:text;-webkit-user-select:text;line-height:1.45;margin-top:2px}.sa-a{color:#8fb4ff!important}.sa-simg{display:block;max-width:100%;max-height:320px;border-radius:6px;margin:6px 0}.sa-spoil{background:#26305a;color:transparent;border-radius:3px;cursor:pointer}.sa-spoil.sa-on{color:inherit}
  .sa-alink{background:none!important;border:0!important;padding:0!important;font:inherit;text-decoration:underline;cursor:pointer}
  .sa-sta{display:flex;align-items:center;gap:2px;margin:5px 0 0 -8px}.sa-act{display:inline-flex;align-items:center;gap:5px;background:none!important;border:0!important;border-radius:5px!important;color:var(--dim)!important;font-size:calc(var(--fs)*.92)!important;padding:3px 8px!important;cursor:pointer}.sa-act:hover{background:#ffffff0f!important;color:var(--ink)!important}.sa-act.sa-on{color:#ff8f7d!important}.sa-act.sa-danger:hover{color:#ffb3a8!important}
  .sa-li{display:flex;flex-direction:column;gap:1px;text-align:left;background:none!important;border:0!important;border-radius:6px!important;color:var(--ink)!important;padding:6px 8px!important;margin:0 -8px!important;cursor:pointer;font-size:var(--fs)!important;text-decoration:none!important}.sa-li:hover{background:#ffffff0f!important}.sa-li b{font-weight:600}.sa-li small{color:var(--dim);font-size:.88em}
  @media (max-width:1250px){.sa-home{grid-template-columns:200px minmax(0,1fr)}.sa-homer{display:none}}
  /* A player's profile */
  .sa-profile{display:grid;grid-template-columns:clamp(240px,20vw,360px) minmax(0,1fr);grid-template-rows:minmax(0,1fr);gap:28px;padding:20px max(20px,calc((100% - 1500px)/2))}
  .sa-pleft{display:flex;flex-direction:column;gap:12px;min-height:0;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#3d4a78 transparent}
  .sa-ppic{position:relative;flex:none;aspect-ratio:1;border-radius:8px;overflow:hidden;background:#141a30;display:flex;align-items:center;justify-content:center}.sa-ppic::before{content:attr(data-letter);position:absolute;color:#3d4a78;font-size:6em}.sa-ppic img{position:relative;width:100%;height:100%;object-fit:cover}
  .sa-pturn{position:absolute!important;top:0;bottom:0;width:44px;border:0!important;background:none!important;color:#fff!important;font-size:2em!important;opacity:0!important;transition:opacity .12s}.sa-pturn:nth-of-type(1){left:0}.sa-pturn:nth-of-type(2){right:0}.sa-ppic:hover .sa-pturn:not(:disabled){opacity:.85!important;background:#0008!important}.sa-pnsfw{position:absolute;bottom:10px}
  .sa-pleft h2{margin:0;font-size:calc(var(--fs) + 10px);font-weight:600;color:#f2f5fb;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text}
  .sa-pstate{color:var(--dim);margin-top:-8px}.sa-pstate[data-s=online]{color:var(--green)}.sa-pstate[data-s=away]{color:#d6a23e}.sa-pstate[data-s=bad]{color:#ff8f7d}
  .sa-pfacts{display:flex;flex-direction:column;gap:4px;color:var(--dim)}.sa-pfacts>div{display:flex;justify-content:space-between;gap:10px}.sa-pfacts b{font-weight:400;color:var(--ink);text-align:right}
  .sa-pacts{display:flex;flex-direction:column;gap:6px}.sa-pacts .sa-btn,.sa-psong{display:flex;align-items:center;justify-content:flex-start!important;gap:9px;width:100%;text-align:left}.sa-psocial{display:flex;flex-wrap:wrap;gap:4px 12px}
  .sa-plainb{background:none!important;border:0!important;padding:2px 0!important;color:#8fb4ff!important;font-size:var(--fs)!important;cursor:pointer;text-decoration:none;text-align:left}.sa-plainb:hover{color:#fff!important}
  .sa-pmain{display:flex;flex-direction:column;gap:14px;min-width:0;min-height:0}.sa-ptop{display:flex;align-items:center;gap:12px;flex:none}.sa-ptop .sa-ltabs{flex:1}.sa-pfind{position:relative;display:flex;align-items:center;color:#8592b8}.sa-pfind>svg{position:absolute;left:10px;pointer-events:none}.sa-pfind input{width:220px!important;padding-left:34px!important}
  .sa-pscroll{flex:1;min-height:0;overflow-y:auto;display:grid;grid-template-columns:minmax(0,1fr) clamp(220px,24%,320px);grid-auto-rows:max-content;gap:26px 34px;align-content:start;padding-right:10px;scrollbar-width:thin;scrollbar-color:#3d4a78 transparent}
  .sa-profile .sa-card{background:none;border:0;padding:0;margin:0;box-shadow:none}.sa-profile .sa-card>h3{margin:0 0 6px!important;padding:0!important;font-size:calc(var(--fs) + 2px);font-weight:600;color:#f2f5fb}
  .sa-pstats{grid-column:1}.sa-pfriends{grid-column:2;grid-row:1/span 2}.sa-ppage,.sa-pcomments{grid-column:1}
  .sa-profile[data-tab=comments] :is(.sa-pstats,.sa-ppage,.sa-pfriends),.sa-profile[data-tab=friends] :is(.sa-pstats,.sa-ppage,.sa-pcomments){display:none!important}.sa-profile[data-tab=friends] .sa-pfriends,.sa-profile[data-tab=comments] .sa-pcomments{grid-column:1/-1;grid-row:1}
  .sa-ptable{display:grid;grid-template-columns:minmax(130px,1.4fr) repeat(var(--cols),minmax(60px,1fr));user-select:text;-webkit-user-select:text}.sa-ptable>*{padding:7px 8px!important;text-align:right!important;border-bottom:1px solid var(--line)!important;border-radius:0!important}.sa-ptable>.sa-pf{text-align:left!important;padding-left:0!important}.sa-pf small{color:var(--dim);margin-left:7px;font-size:.9em}.sa-ph{color:var(--dim);font-size:.9em}.sa-pr1{color:var(--gold2)}.sa-ptable .sa-known{color:var(--ink)!important}.sa-ptable>.sa-hint{grid-column:1/-1;text-align:left!important}
  .sa-pbody{line-height:1.5;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text;max-width:80ch}.sa-pbody img{max-width:100%;height:auto;border-radius:6px}
  .sa-fgrid{display:grid;grid-template-columns:1fr;gap:0}.sa-profile[data-tab=friends] .sa-fgrid{grid-template-columns:repeat(auto-fill,minmax(190px,1fr))}
  .sa-pcomments .sa-post{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px}.sa-pcomments .sa-post textarea{flex:1;min-width:200px;resize:none}.sa-pcomments .sa-post .sa-go{align-self:flex-end}.sa-pcomments .sa-post>.sa-plainb{flex:0 0 100%}
  .sa-comment{padding:10px 0;border-top:1px solid var(--line)}.sa-comment .sa-face{width:calc(var(--fs)*2);height:calc(var(--fs)*2);font-size:1em}.sa-chead{display:flex;align-items:center;gap:9px}.sa-chead small{color:var(--dim)}.sa-cacts{display:flex;gap:10px;margin-left:auto}.sa-cacts .sa-plainb:not(.sa-like){color:var(--dim)!important}.sa-cacts .sa-plainb:hover{color:#fff!important}.sa-ctext{margin:5px 0 0 calc(var(--fs)*2 + 9px);line-height:1.45;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text}.sa-cacts .sa-like{color:var(--dim)!important}.sa-cacts .sa-like.sa-on{color:var(--gold2)!important}.sa-cacts .sa-like.sa-on path{fill:currentColor}
  /* My profile */
  .sa-mine .sa-ptop .sa-ltabs{flex:1}.sa-unsaved{color:var(--gold2);white-space:nowrap}
  .sa-psleeveb{display:flex;align-items:center;gap:12px;background:none!important;border:0!important;padding:4px 0!important;color:var(--dim)!important;font-size:var(--fs)!important;cursor:pointer}.sa-psleeveb:hover{color:#fff!important}.sa-psleeve{width:64px;border-radius:3px}
  .sa-mscroll{flex:1;min-height:0;overflow-y:auto;padding-right:10px;scrollbar-width:thin;scrollbar-color:#3d4a78 transparent;display:flex;flex-direction:column}
  .sa-mpane{display:none;min-height:0}.sa-mine[data-tab=about] [data-pane=about]{display:flex;flex-direction:column;gap:10px;flex:1}.sa-mine:is([data-tab=pic],[data-tab=sleeve]) [data-pane=grid]{display:block}.sa-mine[data-tab=links] [data-pane=links]{display:block}
  .sa-mine .sa-mtext{flex:1;min-height:200px;resize:none;padding:14px 16px;line-height:1.5}
  .sa-mcells{display:grid;gap:8px;padding:4px}.sa-mpic{grid-template-columns:repeat(auto-fill,minmax(clamp(72px,5.400vw,120px),1fr))}.sa-msleeve{grid-template-columns:repeat(auto-fill,minmax(clamp(64px,4.800vw,108px),1fr))}
  .sa-mown{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:10px}.sa-mown .sa-mcells{grid-template-columns:repeat(6,90px);flex:0 0 100%}.sa-mown:not(:has(>:not([hidden]))){display:none}
  .sa-pick{position:relative;display:block;padding:0!important;border:0!important;border-radius:5px!important;overflow:hidden;background:#141a30!important;cursor:pointer;min-width:0}.sa-pick img{display:block;width:100%;height:100%;object-fit:cover}.sa-pick-pic{aspect-ratio:1}.sa-pick-sleeve{aspect-ratio:59/86}
  .sa-pick:hover:not(:disabled):not(.sa-on){box-shadow:0 0 0 2px #6d7cb5!important}.sa-pick.sa-on{box-shadow:0 0 0 3px var(--gold)!important}.sa-pick.sa-locked{cursor:default;opacity:1!important}.sa-pick.sa-locked img{opacity:.22}.sa-pick span{position:absolute;inset:auto 0 0;padding:4px 2px;text-align:center;background:#0c1020d9;color:#c3cbe0;font-size:.85em}.sa-mscroll{padding-bottom:14px}
  .sa-mlinks{display:flex;flex-direction:column;gap:6px;margin-bottom:14px}.sa-mlinks .sa-person b{min-width:120px}.sa-mlink{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--dim)}
  /* Browse, tournaments */
  .sa-browse{display:grid;grid-template-columns:clamp(220px,18vw,320px) minmax(0,1fr);grid-template-rows:minmax(0,1fr);gap:28px;padding:16px max(18px,calc((100% - 1500px)/2))}
  .sa-bfilters{display:flex;flex-direction:column;gap:10px;min-height:0;overflow-y:auto;padding-right:6px;scrollbar-width:thin;scrollbar-color:#3d4a78 transparent}.sa-bfilters .sa-moref{display:block}.sa-bfilters .sa-moref>*{margin-top:8px}.sa-bfilters .sa-go{flex:none;margin-top:4px}.sa-bseg{display:flex}.sa-bseg .sa-segb{flex:1;padding:5px 6px!important;justify-content:center}
  .sa-bpair{display:grid;grid-template-columns:1fr 1fr;gap:4px 6px}.sa-bpair>.sa-fl{grid-column:1/-1}
  .sa-bmain{display:flex;flex-direction:column;gap:12px;min-width:0;min-height:0}.sa-bgrid{flex:1;min-height:0;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));grid-auto-rows:max-content;gap:6px 14px;align-content:start;scrollbar-width:thin;scrollbar-color:#3d4a78 transparent}
  .sa-bcard{position:relative;display:flex;align-items:flex-start;gap:11px;text-align:left;background:none!important;border:0!important;border-radius:6px!important;padding:9px 10px!important;color:var(--ink)!important;font-size:var(--fs)!important;min-width:0;content-visibility:auto;contain-intrinsic-size:auto 74px}.sa-bcard:hover{background:#ffffff0d!important}.sa-bcard .sa-face{width:calc(var(--fs)*3);height:calc(var(--fs)*3);flex:none}.sa-bcard .sa-dot{position:absolute;left:calc(var(--fs)*3 + 2px);top:calc(var(--fs)*3 + 1px);box-shadow:0 0 0 2px var(--bg)}.sa-btx{display:flex;flex-direction:column;min-width:0}.sa-btx b{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sa-btx span{color:var(--gold2)}.sa-btx small{color:var(--dim);font-size:.9em}
  .sa-trows{gap:0!important}.sa-tourney{display:grid;grid-template-columns:64px minmax(0,1fr) auto auto;gap:16px;align-items:start;padding:14px 4px;border-bottom:1px solid var(--line)}.sa-tpic{width:64px;height:64px;border-radius:7px;overflow:hidden;background:var(--panel);display:flex;align-items:center;justify-content:center;color:var(--line2)}.sa-tpic img{width:100%;height:100%;object-fit:cover}.sa-tlead{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}.sa-tlead .sa-name{white-space:normal;padding:0!important;font-size:calc(var(--fs) + 2px)!important}.sa-tourney small{color:var(--dim)}
  .sa-tdesc{margin-top:4px;color:#c3cbe0;line-height:1.45;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;cursor:pointer;max-width:92ch}.sa-tdesc.sa-on{display:block;cursor:auto}.sa-tside{display:flex;flex-direction:column;align-items:flex-end;gap:3px;text-align:right;min-width:150px}.sa-tside b{font-weight:400;color:var(--dim)}.sa-tside b[data-s=on]{color:var(--green)}
  /* Lists, records, rankings, messages, settings */
  .sa-list{display:flex;flex-direction:column;gap:12px;padding:16px max(18px,calc((100% - 1300px)/2))}
  .sa-ltabs{display:flex;gap:4px;border-bottom:1px solid var(--line)}
  .sa-lhead{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.sa-lhead h2{margin:0 auto 0 0;font-size:calc(var(--fs) + 6px);font-weight:600;color:#f2f5fb}.sa-lhead .sa-field{width:180px}.sa-lhead>.sa-in{width:200px!important}
  .sa-rows{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:6px;scrollbar-width:thin;scrollbar-color:#3d4a78 transparent;padding-right:4px}
  .sa-person{display:flex;align-items:center;gap:12px;flex:none;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:7px 13px;content-visibility:auto;contain-intrinsic-size:auto 54px}.sa-person:hover{border-color:var(--line2)}
  .sa-person .sa-name{margin-right:auto}.sa-person small{color:var(--dim);font-size:.9em;white-space:nowrap}.sa-person .sa-face{width:calc(var(--fs)*2.4);height:calc(var(--fs)*2.4);font-size:1em}.sa-gone{opacity:.4}
  .sa-res{min-width:3.4em;color:var(--dim)}.sa-record[data-result=win] .sa-res{color:var(--green)}.sa-record[data-result=lose] .sa-res{color:#ff8f7d}.sa-pts{min-width:3em;text-align:right}.sa-date{min-width:9em;text-align:right}.sa-record a{text-decoration:none}
  .sa-record>small:not(.sa-date){min-width:6em}.sa-cell{min-width:7em;text-align:right}
  .sa-rankhead{position:sticky;top:0;z-index:1;background:var(--panel2)}.sa-rankhead .sa-name{color:var(--dim)!important;font-weight:400}
  .sa-open{display:flex;gap:6px}.sa-open input{width:200px!important}
  .sa-mail{display:grid;grid-template-columns:clamp(240px,22vw,380px) minmax(0,1fr);grid-template-rows:minmax(0,1fr);gap:18px;padding:16px}.sa-mail .sa-homel{overflow:hidden}.sa-mail .sa-face{width:calc(var(--fs)*2.2);height:calc(var(--fs)*2.2);font-size:1em}.sa-pr.sa-on{background:#26305a!important}
  .sa-mail .sa-feedh .sa-name{margin-right:auto;font-size:calc(var(--fs) + 4px)!important}.sa-mail .sa-feedh .sa-check{width:auto}
  .sa-thread{background:#0c1020;border:1px solid var(--line);border-radius:9px;padding:14px 16px;white-space:normal}.sa-thread b{color:var(--gold2)}
  .sa-sets{flex:1;min-height:0;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px;align-content:start;align-items:start;scrollbar-width:thin;scrollbar-color:#3d4a78 transparent}
  /* Duel Room */
  .sa-room{display:grid;grid-template-columns:clamp(280px,21vw,400px) minmax(0,1fr);grid-template-rows:minmax(0,1fr);gap:16px;padding:16px}
  .sa-side{display:flex;flex-direction:column;gap:12px;overflow-y:auto;min-height:0;scrollbar-width:thin;scrollbar-color:#3d4a78 transparent;padding-right:2px}
  .sa-card{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:13px 14px;display:flex;flex-direction:column;gap:11px;flex:none}
  .sa-card h3{margin:0;display:flex;align-items:center;gap:8px;font-size:1.06em;font-weight:600;color:#f2f5fb}.sa-card h3 .sa-ico{color:var(--gold)}
  .sa-two{display:grid;grid-template-columns:1fr 1fr;gap:9px 10px}.sa-pool .sa-two .sa-field:first-child{grid-column:1/-1}
  .sa-checks{display:grid;grid-template-columns:1fr 1fr;gap:9px 10px;margin-top:11px}
  .sa-moref summary{cursor:pointer;color:var(--dim);font-size:.95em;padding:2px 0;list-style-position:inside}.sa-moref summary:hover{color:var(--gold2)}.sa-moref .sa-two{margin-top:9px}
  .sa-wait{border-color:#8d6f2a;background:#1d1c2c}.sa-wait.sa-ready{border-color:var(--green);animation:sa-glow 1.2s ease-in-out infinite alternate}@keyframes sa-glow{to{box-shadow:0 0 0 3px #56c98a44}}
  .sa-joins{display:flex;flex-direction:column;gap:7px;max-height:40vh;overflow-y:auto}.sa-join{display:flex;align-items:center;gap:6px;background:#0f1426;border-radius:7px;padding:7px 8px}.sa-join .sa-name{flex:1}
  .sa-dots::after{content:"";animation:sa-dots 1.5s steps(4,end) infinite}@keyframes sa-dots{0%{content:""}25%{content:"."}50%{content:".."}75%{content:"..."}}
  .sa-main{display:flex;flex-direction:column;gap:12px;min-width:0;min-height:0}
  .sa-filter{display:flex;gap:10px;align-items:center}.sa-filter .sa-field{flex:0 1 220px}
  .sa-seg{display:flex;background:#0a0e1c;border:1px solid var(--line2);border-radius:7px;overflow:hidden;flex:none}
  .sa-segb{display:flex;align-items:center;gap:7px;background:none!important;border:0!important;border-radius:0!important;color:var(--dim)!important;font-size:var(--fs)!important;padding:0 16px!important;height:calc(var(--fs)*2 + 6px);cursor:pointer}.sa-segb.sa-on{background:#26305a!important;color:var(--gold2)!important}
  .sa-chips{display:flex;flex-wrap:wrap;gap:6px}
  .sa-chip{display:flex;align-items:center;gap:7px;background:none!important;border:1px solid var(--line)!important;border-radius:16px!important;color:var(--ink)!important;font-size:.95em!important;padding:4px 12px!important;cursor:pointer}.sa-chip:hover{border-color:var(--fc)!important}.sa-chip.sa-on{border-color:var(--fc)!important;background:color-mix(in srgb,var(--fc) 18%,transparent)!important}.sa-chip.sa-none{color:#8b96b8!important}.sa-chip i{font-style:normal;color:var(--dim)}.sa-chip i:empty{display:none}
  .sa-cd{width:9px;height:9px;border-radius:50%;background:var(--fc)}.sa-none .sa-cd{opacity:.5}
  .sa-board{flex:1;min-height:0;display:grid;grid-template-rows:minmax(0,1fr);grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:12px;overflow:hidden}
  .sa-lane{display:flex;flex-direction:column;gap:12px;min-height:0;min-width:0;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#3d4a78 transparent}
  .sa-board.sa-few{grid-auto-columns:minmax(0,560px)}
  .sa-fcol{flex:0 1 auto;min-height:min(150px,30%);display:flex;flex-direction:column;min-width:0;background:#121830;border:1px solid var(--line);border-top:2px solid var(--fc);border-radius:9px}
  .sa-fcol header{min-height:calc(var(--fs)*2 + 16px);display:flex;align-items:center;gap:8px;padding:9px 13px;border-bottom:1px solid var(--line)}.sa-fcol header b{color:var(--fc);font-weight:600}.sa-fcol header i{font-style:normal;color:var(--dim);margin-right:auto}
  .sa-flist{flex:1;min-height:0;overflow-y:auto;padding:7px;display:flex;flex-direction:column;gap:6px;scrollbar-width:thin;scrollbar-color:#3d4a78 transparent}
  .sa-fcol.sa-off .sa-flist{opacity:.5}
  .sa-duel{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:3px 10px;flex:none;width:100%;text-align:left;background:#1a2240!important;border:1px solid transparent!important;border-radius:7px!important;color:var(--ink)!important;padding:8px 11px!important;cursor:pointer;font-size:var(--fs)!important;opacity:1!important;transition:background .1s,border-color .1s}
  .sa-duel:hover:not(:disabled){background:#232d56!important;border-color:var(--fc)!important}.sa-duel:disabled{cursor:default}
  .sa-dh{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;min-width:0}.sa-who{display:inline-flex;align-items:baseline;gap:7px;min-width:0}.sa-who b{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sa-who small{color:var(--dim);font-size:.88em;white-space:nowrap}.sa-who em{font-style:normal;color:var(--faint)}.sa-vs{font-style:normal;color:var(--faint);font-size:.85em}
  .sa-dn{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#b9c3dc;font-size:.93em}
  .sa-tags{display:flex;gap:5px;align-items:center;justify-self:end;color:var(--dim);font-size:.82em}.sa-tags i{font-style:normal;border:1px solid var(--line2);border-radius:4px;padding:1px 6px;white-space:nowrap}.sa-tags .sa-match{border-color:#6b7dc0;color:#b7c6ff}.sa-tags .sa-good{border-color:#4fa97a;color:#9be3bd}.sa-tags .sa-bad{border-color:#8a4038;color:#ff9c8e}.sa-tags .sa-lock{border:0;padding:0;color:var(--gold2);display:flex}
  .sa-friend .sa-who:first-child b{color:var(--gold2)}.sa-mineduel{box-shadow:inset 3px 0 var(--gold)!important}.sa-nowatch{opacity:.55!important}
  .sa-emptyb{grid-column:1/-1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:var(--faint);min-width:0;width:100%;box-sizing:border-box;padding:0 12px}.sa-emptyb .sa-ico{width:46px;height:46px;stroke-width:1}
  .sa-emptyb p{margin:0;max-width:100%;text-align:center;white-space:normal;overflow-wrap:anywhere}
  .sa-ctx .sa-deckpick{width:clamp(140px,15vw,280px)}
  @media (max-width:1340px){.sa-bar{gap:8px}.sa-place{padding:0 8px!important}.sa-place[data-place] .sa-ico,.sa-brand span{display:none}}
  @media (prefers-reduced-motion:reduce){.sa *,.sa{animation:none!important;transition:none!important}}
  /* The Android app (html.dbetter-app, always landscape; a phone is about 870 x 400 CSS px): the app's corner settings button sits at
     the bar's left (app-loader.js). Under 1000 px the bar keeps to one line: Online and your name show as their icons only, and the
     Deck Constructor's tools as their names only. */
  html.dbetter-app #dblite-app .sa-bar{padding-left:46px}
  html.dbetter-app.dblite-app-on #deck_constructor .dblite-deck-more{display:none!important}
  html.dbetter-app.dbetter-cutout-right #dblite-app .sa-bar{padding-left:14px;padding-right:46px}
  @media (max-width:1000px){
  html.dbetter-app #dblite-app .sa-bar{gap:6px}
  html.dbetter-app #dblite-app .sa-place{padding:0 5px!important}
  html.dbetter-app #dblite-app .sa-ctx{margin-left:2px;gap:6px}
  html.dbetter-app #dblite-app .sa-right>.sa-place>span{display:none}
  html.dbetter-app.dblite-app-on #deck_constructor.sa-deckon .sa-tool .sa-ico{display:none!important}
  }
  @media (max-width:1080px){
  #dblite-app .sa-right>.sa-place>span{display:none}
  #dblite-app .sa-bar{gap:6px}
  #dblite-app .sa-place{padding-inline:5px!important}
  #dblite-app .sa-ctx{margin-left:2px;gap:6px}
  }
  @media (max-width:820px){
  #dblite-app .sa-nav [data-place] .sa-ico{display:block}
  #dblite-app .sa-nav [data-place]:not(.sa-on)>span{display:none}
  }
  @media (max-width:700px){
  #dblite-app .sa-nav [data-place].sa-on>span,#dblite-app .sa-ctx .sa-ico,#dblite-app .sa-ctx .sa-caret,#dblite-app .sa-ctx::before{display:none}
  #dblite-app .sa-ctx .sa-btn{padding-inline:5px!important}
  }
  `;

  const NATIVE = `
  html.dblite-app-on[data-dbetter-theme]:not(.dblite-dbuddy-theme){color-scheme:dark;--ssp-box:#0a0e1c;--ssp-box-text:#dfe5f2;--ssp-box-line:#3d4a78;--ssp-box-caret:#ffbe3d;--ssp-box-placeholder:#6d7899;--ssp-box-selected:#26305a;--ssp-box-selected-text:#f2f5fb;--ssp-scenery:#0f1426;--ssp-section-main:#141a30;--ssp-section-side:#122334;--ssp-section-extra:#211a3a;--ssp-ground:#0f1426;--ssp-panel:#141a30;--ssp-panel-2:#1a2240;--ssp-line:#3d4a78;--ssp-text:#dfe5f2;--ssp-muted:#94a0bf;--ssp-accent:#ffbe3d;--ssp-on-accent:#1a1405;--ssp-you:#f2604e;--ssp-opponent:#6f9bff;--ssp-section-main-line:#8fa0d8;--ssp-section-extra-line:#b79aee;--ssp-input:#0a0e1c;--ssp-field:var(--ssp-input);--ssp-native-242c2e:var(--ssp-panel);--ssp-native-e8f0ed:var(--ssp-text);--ssp-native-59716b:var(--ssp-line);--ssp-native-78998f:var(--ssp-line);--ssp-native-294c44:var(--ssp-panel);--ssp-native-35444d:var(--ssp-panel);--ssp-native-eef9f4:var(--ssp-text);--ssp-native-71998b:var(--ssp-line);--ssp-native-c3d7cf:var(--ssp-text);--ssp-native-293436:var(--ssp-panel-2);--ssp-native-405650:var(--ssp-line);--ssp-native-263032:var(--ssp-panel-2);--ssp-native-374d47:var(--ssp-panel-2);--ssp-native-3b5b50:var(--ssp-input);--ssp-native-8bb7a6:var(--ssp-line);--ssp-native-9ed1ff:#9ed1ff;--ssp-native-a5e2b4:#a5e2b4;--ssp-native-cbd3dc:#cbd3dc;--ssp-native-f0d38e:#f0d38e;--ssp-native-d5bbf3:#d5bbf3;--ssp-native-3e534c:var(--ssp-panel);--ssp-native-91b5a7:var(--ssp-panel);--ssp-native-2b3234:var(--ssp-input);--ssp-native-e6eeea:var(--ssp-text);--ssp-native-667973:var(--ssp-line);--ssp-native-c4dbd0:var(--ssp-accent);--ssp-native-819d90:var(--ssp-line);--ssp-native-afbeb7:var(--ssp-text);--ssp-native-40564e:var(--ssp-input);--ssp-native-95b9a7:var(--ssp-line);--ssp-native-f0f6f3:var(--ssp-text);--ssp-native-98bfae:var(--ssp-accent);--ssp-native-70857c:var(--ssp-panel);--ssp-native-303638:var(--ssp-panel);--ssp-native-36433e:var(--ssp-input);--ssp-native-6d8478:var(--ssp-line);--ssp-native-4a6458:var(--ssp-input);--ssp-native-aac6b7:var(--ssp-line);--ssp-native-547d9e:var(--ssp-panel-2);--ssp-native-86bac6:var(--ssp-panel-2);--ssp-native-9acdd6:var(--ssp-text);--ssp-native-57926f:var(--ssp-panel);--ssp-native-99b68a:var(--ssp-panel);--ssp-native-b6d3a5:var(--ssp-text);--ssp-native-b87d65:var(--ssp-panel);--ssp-native-ba7793:var(--ssp-panel);--ssp-native-dfa990:var(--ssp-text);--ssp-native-8b7fae:var(--ssp-panel);--ssp-native-b18abd:var(--ssp-panel);--ssp-native-c2abd6:var(--ssp-text);--ssp-native-8bb7cd:#8bb7cd;--ssp-native-29383e:#29383e;--ssp-native-98bba3:#98bba3;--ssp-native-2c3d35:#2c3d35;--ssp-native-cba08e:#cba08e;--ssp-native-40362f:#40362f;--ssp-native-b7a3ca:#b7a3ca;--ssp-native-383142:#383142;--ssp-native-c9bd88:#c9bd88;--ssp-native-3d3a2c:#3d3a2c;--ssp-native-a9b991:#a9b991;--ssp-native-343e30:#343e30;--ssp-native-cba587:#cba587;--ssp-native-40362e:#40362e;--ssp-native-b5bec3:#b5bec3;--ssp-native-34393c:#34393c;--ssp-native-c39cab:#c39cab;--ssp-native-403039:#403039;--ssp-native-25312d:var(--ssp-panel);--ssp-native-e3ebe6:var(--ssp-text);--ssp-native-abc1b5:var(--ssp-panel-2);--ssp-native-151c22:var(--ssp-ground);--ssp-native-dce5e8:var(--ssp-text);--ssp-native-6b878b:var(--ssp-line);--ssp-native-202c32:var(--ssp-line);--ssp-native-282835:#282835;--ssp-native-565168:#565168;--ssp-native-23343e:#23343e;--ssp-native-496477:#496477;--ssp-native-373029:#373029;--ssp-native-77634d:#77634d;--ssp-native-c4b9df:#c4b9df;--ssp-native-a9cce2:#a9cce2;--ssp-native-e0c09b:#e0c09b;--ssp-native-48525f:var(--ssp-line);--ssp-native-20272e:var(--ssp-line);--ssp-native-303742:var(--ssp-panel);--ssp-native-4c5361:var(--ssp-line);--ssp-native-6b7881:var(--ssp-line);--ssp-native-253337:var(--ssp-panel);--ssp-native-4e6869:var(--ssp-line);--ssp-native-cedcdd:var(--ssp-text);--ssp-native-a8cebf:var(--ssp-text);--ssp-native-343e48:var(--ssp-panel);--ssp-native-626d79:var(--ssp-line);--ssp-native-e1e7ed:var(--ssp-text);--ssp-native-40372d:#40372d;--ssp-native-ddbe93:#ddbe93;--ssp-native-7b6851:#7b6851;--ssp-native-293d35:#293d35;--ssp-native-a1d3b8:#a1d3b8;--ssp-native-557b68:#557b68;--ssp-native-3e3040:#3e3040;--ssp-native-d7afd8:#d7afd8;--ssp-native-785d7b:#785d7b;--ssp-native-2e3c43:var(--ssp-input);--ssp-native-596d74:var(--ssp-line);--ssp-native-e2ebed:var(--ssp-text);--ssp-native-3b5057:var(--ssp-input);--ssp-native-91b8ad:var(--ssp-line);--ssp-native-31524a:var(--ssp-panel-2);--ssp-native-739b87:var(--ssp-line);--ssp-native-242f36:var(--ssp-panel);--ssp-native-4b646d:var(--ssp-line);--ssp-native-7da99e:var(--ssp-line);--ssp-native-2a3941:var(--ssp-panel);--ssp-native-222d34:var(--ssp-panel);--ssp-native-e0ebee:var(--ssp-text);--ssp-native-324b50:var(--ssp-panel-2);--ssp-native-9fc8b9:var(--ssp-line);--ssp-native-29413e:var(--ssp-panel);--ssp-native-b9d4d1:var(--ssp-text);--ssp-native-a5c9df:var(--ssp-text);--ssp-native-653b46:var(--ssp-panel);--ssp-native-442d37:var(--ssp-panel);--ssp-native-a36a78:var(--ssp-line);--ssp-native-e8a0ab:var(--ssp-line);--ssp-native-774653:var(--ssp-panel-2);--ssp-native-f0b1bb:var(--ssp-line);--ssp-native-ffe0e5:var(--ssp-text);--ssp-native-26343e:var(--ssp-panel);--ssp-native-edf2f5:var(--ssp-text);--ssp-native-789caa:var(--ssp-line);--ssp-native-647b86:var(--ssp-line);--ssp-native-303c48:var(--ssp-panel);--ssp-native-202e38:var(--ssp-panel);--ssp-native-536c79:var(--ssp-line);--ssp-native-425864:var(--ssp-line);--ssp-native-c7e8de:var(--ssp-text);--ssp-native-b1c2cd:var(--ssp-text);--ssp-native-c0d8e4:var(--ssp-text);--ssp-native-9cdcf5:var(--ssp-text);--ssp-native-ffb6bf:var(--ssp-text);--ssp-native-303d43:var(--ssp-panel-2);--ssp-native-27333a:var(--ssp-panel-2);--ssp-native-52636c:var(--ssp-line);--ssp-native-81949d:var(--ssp-line);--ssp-native-ecebe3:var(--ssp-text);--ssp-native-b4c0c5:var(--ssp-muted);--ssp-native-b8c4ca:var(--ssp-text);--ssp-native-9bc3b5:var(--ssp-panel-2);--ssp-native-9cceb2:var(--ssp-text);--ssp-native-e1a7c8:var(--ssp-text);--ssp-native-c3b0e4:var(--ssp-text);--ssp-native-87cddc:var(--ssp-text);--ssp-native-c7d69a:var(--ssp-text);--ssp-native-dfb184:var(--ssp-text);--ssp-native-d6dce0:var(--ssp-text);--ssp-native-9ca9b5:var(--ssp-text);}
  html.dblite-app-on,html.dblite-app-on body{background:#0f1426!important;background-image:none!important}
  html.dblite-app-on :is(#circuit_board,#circuit_cover,#greenlines,#content>#dark,#welcome_buttons,#chat_buttons,#mute_btn,#cross,#screenshot_btn,#dblite-vfx-volume,#tooltips>:not(:is(#token_tooltip,#sort_tooltip,#randomize_tooltip,#lock_tooltip,#skill_tooltip,#points_tooltip))){visibility:hidden!important;pointer-events:none!important}
  html.dblite-app-on :is(#online_users,#public_chat,#private_chat,#action_list){visibility:hidden!important;pointer-events:none!important}
  html.dblite-app-on :is(#online_users,#public_chat,#private_chat,#mute_btn,#dblite-vfx-volume,#chat_buttons) *{visibility:hidden!important;pointer-events:none!important}
  html.dblite-app-on :is(#msg,#link,#confirm,#confirm2,#input,#combo,#dim){opacity:0!important}
  html.dblite-app-on #notifications{opacity:0!important;pointer-events:none!important}
  html.dblite-app-on body>#black{background:#0f1426!important}
  html.dblite-app-on.dblite-app-on #content{background:none!important}
  /* Every DuelingBook screen: one face, one set of colours. */
  html.dblite-app-on:not(.dblite-dbuddy-theme) #frames>:not(#deck_constructor,#duel,#custom_cards) :is(span,div,input,select,textarea,td,th,a,b,i):not(.cardfront *,.sa *){font-family:Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif!important;text-shadow:none!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #frames :is(.title_txt,.title1):not(#search .title_txt,.sa *){color:#ffcf6b!important;-webkit-text-fill-color:#ffcf6b;letter-spacing:0!important;font-weight:600!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #content :is(.button.proxy,input[type=submit],input[type=button]):not(.dblite-deck-control,.sa *){background:#1a2240!important;border:1px solid #3d4a78!important;border-radius:5px!important;color:#dfe5f2!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #content :is(.button.proxy,input[type=submit],input[type=button]):not(.dblite-deck-control,.sa *):hover{background:#26305a!important;border-color:#6576b4!important}
  /* Deck Constructor */
  html.dblite-app-on #deck_constructor{background:none!important}
  html.dblite-app-on #deck_constructor>.dblite-deck-control{visibility:hidden!important;pointer-events:none!important}
  html.dblite-app-on #deck_constructor>.dblite-solo-launch{top:612px!important;height:22px!important}
  html.dblite-app-on #deck_constructor>.dblite-solo-launch button{height:22px!important;border-radius:5px!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor :is(.deck_bg,.side_bg,.extra_bg){border-radius:8px!important;box-shadow:inset 0 0 0 1px #252e50!important;border-color:transparent!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor .deck_bg{background:#141a30!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor .side_bg{background:#122334!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor .extra_bg{background:#211a3a!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor :is(.deck_lbl,.side_lbl,.extra_lbl){font-family:Bahnschrift,"DIN Alternate","Segoe UI",sans-serif!important;font-weight:400!important;opacity:.75}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor .deck_lbl{color:#8fa0d8!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor .side_lbl{color:#6fb7ff!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor .extra_lbl{color:#b79aee!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor :is(.deck_slot,.side_slot,.extra_slot){border-color:transparent!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor :is(.deck_slot,.side_slot,.extra_slot) .content{background:#0f142680!important;border:0!important;border-radius:3px;box-shadow:inset 0 0 0 1px #252e5099!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor .deck_bg :is(.total_bg,.total_effect_bg,.total_spell_bg,.total_trap_bg){background:#0f1426!important;border:1px solid #252e50!important;border-radius:6px!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor .deck_bg :is(.total_txt,.total_effect_txt,.total_spell_txt,.total_trap_txt){font-family:Bahnschrift,"Segoe UI",sans-serif!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor :is(.dblite-builder-search,.dblite-results-bg){background:#141a30!important;border:0!important;box-shadow:inset 0 0 0 1px #252e50!important;border-radius:8px!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor .dblite-builder-search,html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor .dblite-builder-search *{font-family:Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor #preview_txt{background:#141a30!important;color:#dfe5f2!important;border:0!important;box-shadow:inset 0 0 0 1px #252e50!important;border-radius:8px!important;font-family:Bahnschrift,"Segoe UI",system-ui,sans-serif!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor :is(.dblite-solo-launch button,.dbetter-guide-button){background:#1a2240!important;border-color:#3d4a78!important;color:#dfe5f2!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor :is(.dblite-solo-launch button,.dbetter-guide-button):hover{background:#26305a!important;color:#ffcf6b!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor :is(.deck_slot,.side_slot,.extra_slot){background:transparent!important}
  html.dblite-app-on #deck_constructor.dblite-solo-ready #preview_txt{height:264px!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor .deck_bg>:is(.token_btn,.sort_btn,.info_btn,.locked_btn,.unlocked_btn,.points)>img{filter:saturate(.55) brightness(.92)}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #deck_constructor .dblite-deck-undo{background:#1a2240!important;color:#dfe5f2!important;box-shadow:0 0 0 1px #3d4a78}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #settings :is(.about_me,.profile_comments,.messages,.profile_song,.duel_stats,.social_media,.preferences,.animation,.account),html.dblite-app-on:not(.dblite-dbuddy-theme) :is(#change_password .change_password,#confirm_email .confirm_email){background:#141a30!important;border:1px solid #252e50!important;border-radius:10px!important;box-shadow:none!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #change_password>img{opacity:.12}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #browse{background:#141a30!important;border:1px solid #252e50!important;border-radius:10px!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #rankings :is(#by_rating_btn,#by_wins_btn,#by_experience_btn,#by_total_experience_btn,#by_rating_btn_activated,#by_wins_btn_activated,#by_experience_btn_activated,#by_total_experience_btn_activated){background:#1a2240!important;color:#dfe5f2!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #rankings :is([id$=_activated]){background:#2c3870!important;color:#ffcf6b!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #rankings .content{background:#141a30!important;color:#dfe5f2!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #rankings .content *{color:#dfe5f2!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #frames :is(#sleeve_select,.subscreen,#upload_card,#edit_card,#tournaments)>.background{background:#141a30!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #frames :is(#my_profile,#tournaments,#tournament_locator,#custom_cards) .background:not(.cardfront *,.duelbutton *,.sleeve *,.button *,.combobox *){background-color:#141a30!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #frames .os-scrollbar-handle{background:#3d4a78!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #frames .os-scrollbar-track{background:#ffffff0d!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #frames :is(#my_profile,#profile_viewer,#tournament_locator) :is([class*=kristen],.username_lbl,.profile_lbl){color:#ffcf6b!important}
  html.dblite-app-on:not(.dblite-dbuddy-theme) #frames a{color:#8fb4ff!important}
  html.dblite-app-out,html.dblite-app-out body{background:#0f1426!important}
  html.dblite-app-out :is(#circuit_board,#circuit_cover,#greenlines){visibility:hidden!important}
  `;

  window.DBLiteApp = { setPages: value => setOff(value === 'db'), pages, kindOf, go, tick, openPanel, openDm, state: () => ({ current, kind: currentKind, trip }), OUT, DUEL };
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'DBLITE_SETTINGS') return;
    config = { ...config, ...event.data.settings, ownDuelView: event.data.settings?.ownDuelView === true };
    armFallback(); tick(true);
  });
  window.addEventListener('resize', () => { armFallback(); soon(); });
  let fallback = null;
  function armFallback() {
    const enabled = !doc.hidden && screensOn() && wide();
    if (enabled && fallback === null) {
      // DuelingBook also changes jQuery data and form properties without DOM mutations.
      fallback = setInterval(() => {
        if (!parts || current || kindOf(label()) !== currentKind) soon();
      }, 1000);
    } else if (!enabled && fallback !== null) {
      clearInterval(fallback); fallback = null;
    }
  }
  // The screen changes in DuelingBook's goto: the frames' own display tells it at once, without wrapping anything.
  const frames = doc.getElementById('frames');
  if (frames) {
    const observeScreens = () => {
      screenObserver.observe(frames, { childList: true, attributes: true, attributeFilter: ['style'] });
      for (const child of frames.children) screenObserver.observe(child, { attributes: true, attributeFilter: ['style'] });
    };
    const screenObserver = new MutationObserver(records => {
      if (records.some(record => record.type === 'childList')) { screenObserver.disconnect(); observeScreens(); }
      const needsSwitch = pageSwitchAllowed(label()) !== Boolean(viewButton && !viewButton.hidden);
      if (needsSwitch || active() && (label() !== current || !parts)) soon();
    });
    observeScreens();
  }
  document.addEventListener('visibilitychange', () => {
    armFallback();
    if (doc.hidden) observeMirrors(); else soon();
  });
  window.addEventListener('storage', event => {
    if (event.key !== 'dblite-app-off' && event.key !== null) return;
    screenChoice = keep.get('off'); armFallback(); tick(true);
  });
  armFallback();
  tick(true);
})();
