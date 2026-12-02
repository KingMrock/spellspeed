/* Spellspeed, GPL-3.0-only. Say which effect (user, 2026-11-24). When a player declares a card, the card text is split
 * into its effects (effects.js) and the declaring player picks the one they use. The pick goes out as an ordinary duel
 * chat line, "[Effect 2] Ash Blossom & Joyous Spring: negate the activation", readable by players without Spellspeed;
 * Spellspeed reads it back to note the effect in the action history. Once-per-turn effects are marked used on the card
 * until DuelingBook's End turn / Start turn / Reset game echo. Nothing here changes a play: the declaration is sent at
 * once, as before, and the picker comes after it (a hand trap is never held up).
 * workbench.js creates it with the helpers it already has; the own duel view can later read state() and split(). */
(() => {
  'use strict';
  window.SpellspeedDeclare = { create };
  const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  const circled = n => CIRCLED[n - 1] || `(${n})`;
  const TAG = /^\[Effect (\d{1,2})([A-Z]?)\] ([\s\S]+)$/;
  const markOf = effect => circled(effect.n) + (effect.part || ''); // ①, or ①A for one choice inside effect ①
  // What the picker must not cover: DuelingBook's and Spellspeed's duel controls, the chat and the action histories; then cards.
  const CONTROLS = '#duel :is(.phase,#end_turn,#die_btn,#coin_btn,.token_btn,#minus_btn,#counter_btn,#good_btn,#think_btn,#life_txt,.lifepoints,button,input,.button,.cin_txt,.cout_txt),.dblite-action-history,.dblite-tools,.dblite-duel-tools,.dblite-sort-hand,#chats .chat';
  const CARDS = '#duel .card > .content,.dblite-fan-card';
  const PAIR_MS = 10000, PICK_MS = 25000;
  // targetLocation zones → where the effect is used from (effects.js locations).
  const PLACES = { Hand: 'hand', 'Monster Zone': 'field', 'Extra Monster Zone': 'field', 'S/T zone': 'field', 'Field Zone': 'field',
    'Pendulum Zone': 'pendulum', Graveyard: 'gy', Banished: 'banished', 'Extra Deck': 'extra', Deck: 'deck' };

  function create(api) {
    const rules = window.DBLiteRules, E = () => window.SpellspeedEffects;
    const used = new Map(); // tracker key → { n, name, username, label }
    const splits = new Map(); // card text → split
    let context = '', picker = null;
    const pendingDeclares = new Map(), pendingChats = new Map(); // username → { … , at }
    const badges = new Set();
    // A monster put from the hand or the GY into a Spell & Trap Zone only to show it ("Placed … from hand to S-1", then
    // declared there): its effect is used from where it was. Not a Pendulum Monster, nor one whose text puts it there.
    const shown = new Map(); // card id → the place it was taken from
    const BECOMES_ST = /Spell & Trap Zone|(?:this card|\bit\b)[^.]{0,60}(?:Continuous (?:Spell|Trap)|Equip Spell)|equip (?:this card|it\b)/i;
    const FROM = { hand: 'hand', gy: 'gy', graveyard: 'gy', banished: 'banished' }, LEAVES = /^(?:Move|SS |OL |To |Banish|Attach|Overlay|Set |Normal Summon|Activate|Change control|Return)/;
    function notePlace(d) {
      if (d?.id == null || typeof d.id === 'object') return;
      const line = String([].concat(d.log || [])[0]?.public_log || ''), from = d.play === 'To ST' && FROM[/["”] from (\w+)/.exec(line)?.[1]?.toLowerCase()];
      if (from) shown.set(String(d.id), from); else if (LEAVES.test(d.play || '')) shown.delete(String(d.id));
    }
    const showing = (card, data) => shown.has(String(card.data('id'))) && data?.card_type === 'Monster' && !data.pendulum && !BECOMES_ST.test(data.effect);
    // The same copy announced again at once (declared in the hand, then again where it was put): one use, not two.
    const AGAIN_MS = 60000;
    const copies = card => [card?.data?.('id'), ...[].concat(card?.data?.('prev_ids') || [])].filter(id => id != null).map(String);
    function use(key, card, effect, name, username) {
      const old = used.get(key), ids = copies(card);
      const seen = old?.seen || [], mine = seen.find(s => s.ids.some(id => ids.includes(id))), now = Date.now();
      if (mine && now - mine.at < AGAIN_MS) { mine.ids = [...new Set([...mine.ids, ...ids])]; return false; }
      used.set(key, { count: (old?.count || 0) + 1, kind: effect.opt?.kind || '', n: effect.n, part: effect.part || '', name, username, label: shortLabel(effect), seen: [...seen.filter(s => s !== mine), { ids, at: now }] });
      return !!old;
    }
    const on = () => (api.config().declareEffects === true || api.config().effectGuess === true) && !!E();
    const me = () => window.player1?.username;
    const players = () => [window.player1, window.player2].filter(Boolean);
    const contextKey = () => [window.duelId, me(), window.player2?.username, !!window.replay, !!window.duelist].join('|');
    function checkContext() {
      const key = contextKey();
      if (key !== context) { context = key; reset(); closePicker(); pendingDeclares.clear(); pendingChats.clear(); }
    }
    function reset() { used.clear(); shown.clear(); refreshBadges(); }

    function front(card) { const f = card?.data?.('cardfront'); return f?.data ? f : null; }
    function cardData(card) {
      const f = front(card); if (!f || f.data('initialized') === false || !f.data('name')) return null;
      return { name: f.data('name'), effect: f.data('effect') || '', pendulum_effect: f.data('pendulum_effect') || '', card_type: f.data('card_type'),
        type: f.data('type'), monster_color: f.data('monster_color'), pendulum: f.data('pendulum') ? 1 : 0 };
    }
    function split(data) {
      if (!data) return null;
      const key = [data.name, data.effect, data.pendulum_effect, data.card_type, data.type, data.monster_color].join('\u0001');
      if (!splits.has(key)) {
        let result = null;
        try { result = E().split(data); } catch (error) { console.warn('Spellspeed effects:', data.name, error); }
        splits.set(key, result); if (splits.size > 400) splits.delete(splits.keys().next().value);
      }
      return splits.get(key);
    }
    function placeOf(card, data) {
      const location = api.targetLocation(card); if (!location) return '';
      if (location.zone === 'S/T zone' && showing(card, data)) return shown.get(String(card.data('id')));
      // A Pendulum Monster face-up in a Spell & Trap Zone is in a Pendulum Zone (Master Rule 4 layout).
      if (location.zone === 'S/T zone' && data?.pendulum && data.card_type === 'Monster') return 'pendulum';
      return PLACES[location.zone] || '';
    }
    // The effects a declaration can mean, from where the card is. A Spell or Trap declared from the hand is its activation.
    // matched: false when nothing fits the place and every activated effect is offered (then none is marked used by itself).
    function candidates(card, data, parts) {
      const offer = E().choices || E().declarable;
      const all = offer(parts), place = placeOf(card, data);
      let list = place ? offer(parts, place) : all;
      if (!list.length && place === 'hand' && data.card_type !== 'Monster') list = offer(parts, 'field');
      // Only shown (for another card's effect): nothing of it is used there.
      if (!list.length && showing(card, data)) return { list: [], matched: true };
      return list.length ? { list, matched: true } : { list: all, matched: false };
    }
    function trackKey(username, card, data, effect) {
      if (!effect?.opt) return null;
      const key = E().optKey(data, effect); if (!key) return null;
      // Hard once-per-turn is per name; a soft one is per copy (DuelingBook's id of this card in the duel).
      return `${username}|${effect.opt.kind === 'hard' || effect.opt.kind === 'duel' ? key : `${card.data('id')}|${key}`}`;
    }
    // What the effect does, as a short line: its action without "You can", up to the first sentence end, cut at 64 characters.
    function shortLabel(effect) {
      let text = String(effect?.action || effect?.text || '').replace(/\s+/g, ' ').replace(/^●\s*/, '').replace(/^(?:you can|you may|then)\s+/i, '').trim();
      text = text.split(/(?<=[a-z0-9)"])\.\s|\s●/i)[0].replace(/\.$/, '');
      if (!text) return String(E().label(effect, 64)).replace(/^\S+\s*/, '');
      return text.length > 64 ? `${text.slice(0, 63).trimEnd()}…` : text;
    }
    const PLACE_WORDS = { hand: 'from the hand', gy: 'in the GY', banished: 'banished', pendulum: 'Pendulum Zone', field: 'on the field', extra: 'Extra Deck', deck: 'Deck' };
    // The picker's second line: Quick Effect, where it is used, once per turn.
    const detailOf = (effect, usedNow) => [effect.quick && 'Quick', (effect.locations || []).map(place => PLACE_WORDS[place]).filter(Boolean).join(' / '),
      usedNow ? 'used this turn' : optWord(effect)].filter(Boolean).join(' · ');
    const optWord = effect => effect?.opt ? { hard: 'once per turn', soft: 'once per turn (soft)', chain: 'once per Chain', duel: 'once per Duel' }[effect.opt.kind] || '' : '';

    // A declaration seen by everyone (workbench.declareReceived): snapshot { card, data, location }, node: its history entry.
    function declared(snapshot, node) {
      checkContext();
      if (!on() || window.DBETTERRebuilding || !rules.duelOn() || !snapshot?.card) return;
      const username = snapshot.data?.username, data = cardData(snapshot.card), parts = split(data);
      if (!username || !parts?.effects?.length) return;
      const { list, matched } = candidates(snapshot.card, data, parts);
      const entry = { username, card: snapshot.card, data, parts, list, node, at: Date.now() };
      if (!list.length) return;
      if (list.length === 1 && matched) { apply(entry, list[0]); return; }
      // Without the picker, choices inside one effect that share its limit still are that effect.
      if (api.config().declareEffects !== true && matched && list.every(e => e.part && e.n === list[0].n && !(e.opt && e.opt.group !== list[0].opt?.group))) { applyNumber(entry, list[0].n); return; }
      if (api.config().declareEffects !== true) return; // Guess which effect: the own duel view reads it from the plays around it
      if (username === me() && window.duelist && !window.replay) { openPicker(entry); return; }
      // Someone else's declaration: the chat line may come before or after it.
      const chat = pendingChats.get(username);
      if (chat && Date.now() - chat.at < PAIR_MS && matches(chat, data)) { pendingChats.delete(username); applyNumber(entry, chat.n, chat.part); }
      else pendingDeclares.set(username, entry);
    }
    // Every effect and every option of one, as the picker names them.
    const entries = parts => parts.effects.flatMap(effect => [effect, ...(effect.options || []).map(o => E().optionOf(effect, o))]);
    const matches = (chat, data) => !!data && (chat.rest === data.name || chat.rest.startsWith(`${data.name}:`));
    function applyNumber(entry, n, part = '') { const effect = entries(entry.parts).find(e => e.n === n && (e.part || '') === part) || entry.parts.effects.find(e => e.n === n); if (effect) apply(entry, effect); }
    function apply(entry, effect) {
      const key = trackKey(entry.username, entry.card, entry.data, effect), again = key && use(key, entry.card, effect, entry.data.name, entry.username);
      annotate(entry.node, effect, again);
      const word = optWord(effect);
      document.dispatchEvent(new CustomEvent('dblite-effect-said', { detail: { id: entry.card.data('id'), name: entry.data.name, n: markOf(effect), label: shortLabel(effect), word: word && again ? `${word}, used again` : word } }));
      refreshBadges();
    }
    function annotate(node, effect, again) {
      if (!node?.isConnected && !node?.parentNode) return;
      node.querySelector('.dblite-effect-said')?.remove();
      const said = api.element('div', 'dblite-effect-said');
      said.append(api.element('b', '', `${markOf(effect)} `), document.createTextNode(shortLabel(effect)));
      const word = optWord(effect);
      if (word) said.append(api.element('span', 'dblite-effect-opt', again ? ` · ${word}, used again` : ` · ${word}`));
      said.title = effect.text;
      node.append(said);
      // The entry grew: keep the newest entry in view, as appendHistory does.
      const list = node.closest?.('.dblite-history-list');
      if (list && list.scrollHeight - list.clientHeight - list.scrollTop < node.offsetHeight + 24) list.scrollTop = list.scrollHeight;
      node.title =`${node.title} · ${markOf(effect)} ${effect.text}`;
    }

    // The duel chat line. Ordinary chat, so players without Spellspeed read it too.
    function say(entry, effect) {
      if (typeof window.Send !== 'function') return;
      const label = shortLabel(effect);
      const message = `[Effect ${effect.n}${effect.part || ''}] ${entry.data.name}: ${label}`.slice(0, 140);
      try { window.Send({ action: 'Duel', play: 'Duel message', message, html: 0 }); } catch (error) { console.warn('Spellspeed effects:', error); }
    }
    function chatReceived(data) {
      checkContext();
      if (!on() || data?.html || typeof data?.message !== 'string') return;
      const match = data.message.match(TAG); if (!match) return;
      const username = data.username;
      // A duelist's own lines were applied when picked; a watcher reads both players' lines.
      if (!username || window.duelist && username === me() || !players().some(p => p.username === username)) return;
      const chat = { n: Number(match[1]), part: match[2], rest: match[3].trim(), at: Date.now() };
      const entry = pendingDeclares.get(username);
      if (entry && Date.now() - entry.at < PAIR_MS && matches(chat, entry.data)) { pendingDeclares.delete(username); applyNumber(entry, chat.n, chat.part); }
      else pendingChats.set(username, chat);
    }

    function closePicker() { if (picker) { picker.node.remove(); clearTimeout(picker.timer); picker = null; } }
    function openPicker(entry) {
      closePicker();
      const node = api.isolate(api.element('section', 'dblite-panel dblite-effect-pick'));
      node.setAttribute('role', 'dialog'); node.setAttribute('aria-label', `Which effect of ${entry.data.name}?`);
      const head = api.element('header', 'dblite-effect-pick-head');
      head.append(document.createTextNode('Which effect? '), api.element('b', '', entry.data.name));
      node.append(head);
      const choose = effect => { closePicker(); say(entry, effect); apply(entry, effect); };
      entry.list.forEach((effect, i) => {
        const key = trackKey(entry.username, entry.card, entry.data, effect);
        const row = api.element('button', 'dblite-effect-pick-row'); row.type = 'button'; row.title = effect.text;
        row.append(api.element('b', 'dblite-effect-pick-n', markOf(effect)), api.element('span', 'dblite-effect-pick-text', shortLabel(effect)));
        const detail = detailOf(effect, key && used.has(key));
        if (detail) row.append(api.element('small', 'dblite-effect-pick-opt', detail));
        if (key && used.has(key)) row.classList.add('dblite-effect-used');
        if (i < 9) row.dataset.key = String(i + 1);
        row.onclick = () => choose(effect);
        node.append(row);
      });
      const skip = api.element('button', 'dblite-effect-pick-skip', 'Don’t say'); skip.type = 'button'; skip.onclick = closePicker;
      node.append(skip);
      node.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); closePicker(); return; }
        const row = node.querySelector(`.dblite-effect-pick-row[data-key="${event.key}"]`);
        if (row) { event.preventDefault(); row.click(); }
      });
      document.body.append(node);
      picker = { node, entry, timer: setTimeout(closePicker, PICK_MS) };
      // Like Spellspeed's hover menus, it does not take the keyboard: shortcut keys keep working (1–9 work once clicked into).
      position();
    }
    function position() {
      if (!picker || document.hidden) return;
      const anchor = api.declareAnchor(picker.entry.card), rect = anchor?.getBoundingClientRect?.();
      const box = picker.node.getBoundingClientRect(), width = box.width || 260, height = box.height || 120;
      const maxLeft = Math.max(8, innerWidth - width - 8), maxTop = Math.max(8, innerHeight - height - 8);
      const near = rect && rect.width ? rect : { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 2, bottom: innerHeight / 2, width: 0, height: 0 };
      const cx = near.left + near.width / 2, cy = near.top + near.height / 2;
      // Nothing to press may be hidden under it, then as few cards as possible, then the nearest spot (above the card first).
      const boxes = selector => [...document.querySelectorAll(selector)].filter(node => !picker.node.contains(node)).map(node => node.getBoundingClientRect()).filter(r => r.width && r.height && r.width < innerWidth * .6);
      const controls = boxes(CONTROLS), cards = boxes(CARDS).filter(r => r.bottom > 0 && r.top < innerHeight);
      const bounds = [innerWidth, innerHeight, width, height, controls.length, cards.length,
        ...[near, ...controls, ...cards].flatMap(r => [r.left, r.top, r.right, r.bottom])].join('|');
      if (picker.bounds === bounds) return;
      picker.bounds = bounds;
      const spots = [[cx - width / 2, near.top - height - 8], [near.right + 8, cy - height / 2], [near.left - width - 8, cy - height / 2], [cx - width / 2, near.bottom + 8]];
      for (let x = 8; x <= maxLeft; x += 24) for (let y = 8; y <= maxTop; y += 24) spots.push([x, y]);
      const hidden = (list, x, y) => list.reduce((sum, r) => sum + Math.max(0, Math.min(x + width, r.right) - Math.max(x, r.left)) * Math.max(0, Math.min(y + height, r.bottom) - Math.max(y, r.top)), 0);
      let best = null;
      spots.forEach(([x, y], i) => {
        const left = Math.max(8, Math.min(x, maxLeft)), top = Math.max(8, Math.min(y, maxTop));
        const dx = Math.max(near.left - left - width, left - near.right, 0), dy = Math.max(near.top - top - height, top - near.bottom, 0);
        const cost = hidden(controls, left, top) * 100 + hidden(cards, left, top) * .5 + hidden([near], left, top) * 2 + Math.hypot(dx, dy) * 20 + Math.abs(left + width / 2 - cx) * .5 + (i && 1);
        if (!best || cost < best.cost) best = { left, top, cost };
      });
      picker.node.style.left = `${Math.round(best.left)}px`;
      picker.node.style.top = `${Math.round(best.top)}px`;
    }

    // Used once-per-turn effects on the cards whose identity the viewer sees (no badges on hidden or Set cards).
    function usedOn(card, p) {
      const data = cardData(card), parts = data && split(data); if (!parts) return [];
      // An option with the limit of its whole effect is the same entry as the effect.
      const seen = new Set();
      return entries(parts).filter(effect => { const key = trackKey(p.username, card, data, effect); if (!key || !used.has(key) || seen.has(key)) return false; seen.add(key); return true; });
    }
    function refreshBadges() {
      if (document.hidden) return;
      const keep = new Set();
      if (on() && used.size && rules.duelOn() && !window.DBETTERRebuilding) {
        for (const p of players()) {
          for (const card of p.all_cards_arr || []) {
            if (card.data('fake_card')) continue;
            const location = api.targetLocation(card); if (!location || !PLACES[location.zone] || ['Deck', 'Extra Deck'].includes(location.zone)) continue;
            const own = p === window.player1;
            if (location.zone === 'Hand' ? !(own && window.duelist) && !card.data('face_up') : card.data('face_down')) continue;
            const list = usedOn(card, p); if (!list.length) continue;
            const anchor = api.declareAnchor(card); if (!anchor) continue;
            let badge = anchor.querySelector(':scope > .dblite-opt-badge');
            if (!badge) { badge = api.element('span', 'dblite-opt-badge'); badge.setAttribute('role', 'img'); anchor.append(badge); }
            const text = list.map(markOf).join('');
            if (badge.dataset.text !== text) {
              badge.dataset.text = text; badge.textContent = `${text} used`;
              badge.setAttribute('aria-label', `Used this turn: ${list.map(effect => `${markOf(effect)} ${shortLabel(effect)}`).join('; ')}`);
              badge.title = badge.getAttribute('aria-label');
            }
            // The card layer is scaled (and rotated in defense): keep the badge about 10 px on screen.
            const tile = anchor.classList.contains('dblite-fan-card'), rect = anchor.getBoundingClientRect(), base = tile ? anchor.offsetWidth || 100 : parseFloat(getComputedStyle(anchor).width) || 400;
            const scale = Math.max(.05, (rect.width || base) / base);
            const size = `${1 / scale}px`;
            if (badge.style.getPropertyValue('--dblite-opt-px') !== size) badge.style.setProperty('--dblite-opt-px', size);
            keep.add(badge);
          }
        }
      }
      for (const badge of badges) if (!keep.has(badge)) badge.remove();
      badges.clear(); for (const badge of keep) badges.add(badge);
    }
    function turnEcho(data) {
      checkContext(); notePlace(data);
      if (['End turn', 'Start turn'].includes(data?.play)) { for (const key of [...used.keys()]) if (used.get(key).kind !== 'duel') used.delete(key); pendingDeclares.clear(); pendingChats.clear(); closePicker(); refreshBadges(); }
      else if (data?.play === 'Reset game') { reset(); closePicker(); }
      queueRefresh();
    }

    // DuelingBook's echoes: duelResponse2 (turns, resets) and duelChatPrint (chat lines). Wrapped in the hook chain.
    const hooks = new Map();
    function hook(name, after) {
      const original = window[name];
      if (typeof original !== 'function' || rules.hasHook(original, hooks.get(name))) return;
      const wrapped = function (...args) {
        const result = original.apply(this, args);
        try { after(...args); } catch (error) { console.warn('Spellspeed effects:', error); }
        return result;
      };
      rules.markHook(wrapped, original); hooks.set(name, wrapped); Reflect.set(window, name, wrapped);
    }
    let frame = null;
    function refresh() {
      if (!window.document || document.hidden || window.DBETTERRebuilding) return;
      if (picker && (Date.now() - picker.entry.at > PICK_MS || !rules.duelOn() || !api.targetLocation(picker.entry.card))) closePicker();
      position();
      if (used.size || badges.size) refreshBadges();
    }
    function queueRefresh() {
      if (frame !== null || document.hidden || window.DBETTERRebuilding || !(picker || badges.size || used.size && rules.duelOn())) return;
      frame = requestAnimationFrame(() => { frame = null; refresh(); });
    }
    function update() {
      if (document.hidden || window.DBETTERRebuilding || !(on() || picker || badges.size || used.size)) return;
      hook('duelResponse2', (user, data) => turnEcho(data));
      hook('duelChatPrint', chatReceived);
      checkContext();
      queueRefresh();
    }
    window.addEventListener('resize', queueRefresh);
    window.addEventListener('scroll', queueRefresh, true);
    document.addEventListener('visibilitychange', update);
    // A native animation can finish, or card data can change, without another receipt.
    setInterval(update, 1000); update();
    const style = api.element('style'); style.textContent = css(); document.head.append(style);
    // For the own duel view and tests: what was used this turn, and the split of a card.
    const state = () => [...used.entries()].map(([key, value]) => ({ key, ...value }));
    // Own duel view: each used effect of a card with how many times it was used, and whether the limit is this copy's only.
    const usesOn = (card, p) => usedOn(card, p).map(effect => { const u = used.get(trackKey(p.username, card, cardData(card), effect)); const whole = split(cardData(card))?.effects.find(e => e.n === effect.n), parts = whole?.options?.some(o => o.opt) ? whole.options.map(o => o.key).join('') : ''; return { n: effect.n, part: effect.part || '', parts, count: u?.count || 1, kind: u?.kind || '', label: u?.label || '' }; });
    const guessed = (card, username, n, part = '') => { checkContext(); const data = cardData(card), parts = data && split(data), effect = parts && entries(parts).find(e => e.n === n && (e.part || '') === part); if (!on() || api.config().declareEffects === true || !effect) return; const key = trackKey(username, card, data, effect); if (key) use(key, card, effect, data.name, username); refreshBadges(); };
    return { declared, chatReceived, turnEcho, update, state, guessed, usedOn, usesOn, circled, split: card => split(cardData(card)), closePicker };
  }
  function css() {
    return `
    :root .dblite-panel.dblite-effect-pick{right:auto;max-height:calc(100vh - 16px);overflow:hidden auto;position:fixed;z-index:2147483600;box-sizing:border-box;width:280px;max-width:calc(100vw - 16px);display:flex;flex-direction:column;gap:3px;padding:7px;border:1px solid var(--ssp-line,#5556);border-top:3px solid var(--ssp-accent,#6aa9ff);border-radius:9px;background:var(--ssp-panel,#1d2230);color:var(--ssp-text,#eef);font:12px/1.35 'Segoe UI',Arial,sans-serif;box-shadow:0 6px 22px #0006;text-align:left}
    :root .dblite-panel.dblite-effect-pick *{box-sizing:border-box}
    :root .dblite-panel.dblite-effect-pick .dblite-effect-pick-head{display:block;padding:0 2px 3px;color:var(--ssp-muted,#aab);font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    :root .dblite-panel.dblite-effect-pick .dblite-effect-pick-head b{color:var(--ssp-text,#eef)}
    :root .dblite-panel.dblite-effect-pick .dblite-effect-pick-row{display:grid;grid-template-columns:minmax(18px,max-content) minmax(0,1fr);column-gap:5px;align-items:baseline;width:100%;margin:0;padding:4px 6px;border:1px solid var(--ssp-line,#5556);border-radius:6px;background:var(--ssp-panel-2,#262c3c);color:var(--ssp-text,#eef);font:12px/1.3 'Segoe UI',Arial,sans-serif;text-align:left;cursor:pointer;box-shadow:none;text-shadow:none}
    :root .dblite-panel.dblite-effect-pick .dblite-effect-pick-row:is(:hover,:focus-visible){border-color:var(--ssp-accent,#6aa9ff);outline:none}
    :root .dblite-panel.dblite-effect-pick .dblite-effect-pick-n{font-weight:800;color:var(--ssp-accent,#6aa9ff)}
    :root .dblite-panel.dblite-effect-pick .dblite-effect-pick-opt{grid-column:2;color:var(--ssp-muted,#aab);font-size:10px}
    .dblite-effect-used{opacity:.62}.dblite-effect-used .dblite-effect-pick-opt{color:#e9a23b}
    :root .dblite-panel.dblite-effect-pick .dblite-effect-pick-skip{align-self:flex-end;margin:2px 0 0;padding:1px 8px;border:0;border-radius:5px;background:none;color:var(--ssp-muted,#aab);font:11px 'Segoe UI',Arial,sans-serif;cursor:pointer;box-shadow:none}
    :root .dblite-panel.dblite-effect-pick .dblite-effect-pick-skip:is(:hover,:focus-visible){color:var(--ssp-text,#eef);text-decoration:underline}
    .dblite-action-history .dblite-effect-said{display:block;padding:0 0 1px;color:var(--ssp-text);font-size:10px;line-height:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .dblite-action-history .dblite-effect-said>*{display:inline!important;white-space:nowrap!important}
    .dblite-action-history .dblite-effect-said b{color:var(--dblite-target-color)}
    .dblite-action-history .dblite-effect-opt{color:var(--ssp-muted)}
    .dblite-opt-badge{position:absolute!important;left:50%;top:calc(4 * var(--dblite-opt-px,1px));translate:-50% 0;z-index:5;pointer-events:none;padding:0 calc(4 * var(--dblite-opt-px,1px));border-radius:calc(4 * var(--dblite-opt-px,1px));background:#000c;color:#ffd36b;font:700 calc(10 * var(--dblite-opt-px,1px))/1.3 'Segoe UI',Arial,sans-serif;white-space:nowrap;box-shadow:0 0 0 calc(1 * var(--dblite-opt-px,1px)) #ffd36b88}
    `;
  }
})();
