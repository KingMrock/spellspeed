/* SPDX-License-Identifier: GPL-3.0-or-later
 * Spellspeed, Export → Neuron (Konami): copied from Card Editor's web/neuron-fill.js ("Send to Neuron", its
 * docs/CONTRACTS.md). Injected by Spellspeed's background (with neuron-drive.js), or by the Android app's Neuron screen,
 * into Konami's Card Database pages (only www.db.yugioh-card.com, only the top page and member_deck.action). It defines
 * window.CardEditorNeuron = { probe, fill } and nothing else global. Pure DOM: it makes no network request, presses no
 * button, sends no event, never navigates, and reads no input but the deck form's own fields below. The user reviews the
 * filled form and presses Konami's Save button.
 *
 * Field layout and new-deck steps adapted from DawnbrandBots/deck-transfer-for-master-duel, GPL-3.0-or-later, Kevin Lu
 * (src/yugioh-card.js: loadTypedDeck's load(key), and its "Automatic import workflow").
 *
 * Also loadable in Node (module.exports = { make, NAME_FIELD, GROUPS }) for the tests: make(window) gives { probe, fill }.
 */
(function () {
  'use strict';
  const ORIGIN = 'https://www.db.yugioh-card.com';
  const FORM_PATH = '/yugiohdb/member_deck.action';
  const HOME_PATHS = ['/yugiohdb/', '/yugiohdb/index.action'];
  // Group key → field prefix, rows on the edit form (ope=2).
  const GROUPS = [['monster', 'mo', 65], ['spell', 'sp', 65], ['trap', 'tr', 65], ['extra', 'ex', 20], ['side', 'si', 20]];
  // The deck name field. Not observed yet (the extension never fills it): to be checked on the phone. When none of these
  // matches, the one text input labelled "Deck Name" (a <label for>, or its table row's <th>) is used.
  const NAME_FIELD = ['#dnm', 'input[name="dnm"]'];
  const EMPTY_IMG = 'null_null_null_null';
  const PAGES = { 4: 'list', 6: 'added', 2: 'edit', 1: 'view' };

  function make(win) {
    const doc = () => win.document;
    // An https://www.db.yugioh-card.com/yugiohdb/member_deck.action?... URL (absolute, no hash), or null.
    function formUrl(href, base) {
      let url;
      try { url = new win.URL(String(href), base); } catch { return null; }
      if (url.origin !== ORIGIN || url.pathname !== FORM_PATH || url.username || url.password) return null;
      url.hash = '';
      return url.href;
    }
    function pageOf(loc) {
      if (loc.origin !== ORIGIN) return 'other';
      if (HOME_PATHS.includes(loc.pathname)) return 'home';
      if (loc.pathname !== FORM_PATH) return 'other';
      const ope = new win.URLSearchParams(loc.search).get('ope');
      return PAGES[ope] || 'other';
    }

    // The deck links on the page (.link_value, one per deck on My Deck, seen 2026-12-01) as { href, dno }, numbered decks only.
    function deckLinks(d, base) {
      return [...d.getElementsByClassName('link_value')].map(link => {
        const href = typeof link.value === 'string' && link.value.trim() ? formUrl(link.value.trim(), base) : null;
        const dno = href ? new win.URL(href).searchParams.get('dno') : null;
        return href && /^[0-9]{1,9}$/.test(dno || '') ? { href, dno: Number(dno) } : null;
      }).filter(Boolean);
    }
    const highest = links => links.reduce((best, link) => (!best || link.dno > best.dno ? link : best), null);

    // { page, english, signedIn, next, top } (Card Editor's docs/CONTRACTS.md). top: on My Deck, the highest deck number
    // there (0 with no deck); on the page after adding, the number of the deck whose form next opens. A new deck gets a
    // number above every existing one (the add link's own dno is not it: seen 1 with decks 12-106).
    function probe() {
      const d = doc(), loc = win.location, page = pageOf(loc);
      const english = !!d.body && d.body.classList.contains('en');
      const menu = d.querySelector('a.menu_my_decks');
      const signedIn = menu ? String(menu.getAttribute('href') || '').includes('cgid=') : null;
      let next = null, top = null;
      if (page === 'home' && signedIn) next = formUrl(menu.getAttribute('href'), loc.href);
      else if (page === 'list') {
        const add = d.getElementById('deck_recipe')?.nextElementSibling;
        if (add && add.tagName === 'A' && add.getAttribute('href')) next = formUrl(add.getAttribute('href'), loc.href);
        top = highest(deckLinks(d, loc.href))?.dno ?? 0;
      } else if (page === 'added') {
        // The newest deck on the page: the one just added.
        const newest = highest(deckLinks(d, loc.href));
        const view = newest ? newest.href : null;
        if (newest) top = newest.dno;
        if (view) {
          const url = new win.URL(view);
          url.searchParams.set('request_locale', 'en');
          url.searchParams.set('ope', '2');
          url.searchParams.delete('ytkn');
          next = formUrl(url.href, loc.href);
        }
      }
      return { page, english, signedIn, next, top };
    }

    const isText = el => !!el && ((el.tagName === 'INPUT' && ['text', 'search', ''].includes(String(el.getAttribute('type') || '').toLowerCase())) || el.tagName === 'TEXTAREA');
    const isDeckName = text => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase() === 'deck name';
    // The deck name field: { field } or { reason }.
    function nameField() {
      const d = doc(), found = new Set();
      for (const selector of NAME_FIELD) for (const el of d.querySelectorAll(selector)) found.add(el);
      let list = [...found];
      if (!list.length) {
        list = [...d.querySelectorAll('input, textarea')].filter(el => {
          if (!isText(el)) return false;
          if (el.id && [...d.querySelectorAll('label')].some(label => label.htmlFor === el.id && isDeckName(label.textContent))) return true;
          const th = el.closest('tr')?.querySelector('th');
          return !!th && isDeckName(th.textContent);
        });
      }
      if (list.length > 1) return { reason: "Konami's deck form has more than one deck name field. Nothing was filled." };
      if (!list.length || !isText(list[0])) return { reason: "Spellspeed can't find the deck name field on Konami's page. Nothing was filled." };
      return { field: list[0] };
    }

    // Fills the new, empty deck's form (ope=2): { ok: true, filled: { monster, spell, trap, extra, side }, rows } or
    // { ok: false, reason }. Everything is checked before the first field is written; a refusal changes nothing.
    function fill(deck) {
      const d = doc(), at = probe();
      if (at.page !== 'edit') return { ok: false, reason: "This is not Konami's deck edit page. Nothing was filled." };
      if (!at.english) return { ok: false, reason: "Konami's page is not in English. Nothing was filled." };
      if (!deck || typeof deck !== 'object') return { ok: false, reason: 'The deck could not be read. Nothing was filled.' };
      const name = typeof deck.name === 'string' ? deck.name.trim() : '';
      if (!name) return { ok: false, reason: 'The deck has no name. Nothing was filled.' };
      let total = 0;
      for (const [key, , max] of GROUPS) {
        const rows = deck[key];
        if (!Array.isArray(rows)) return { ok: false, reason: 'The deck could not be read. Nothing was filled.' };
        if (rows.length > max) return { ok: false, reason: `Too many different cards for Konami's ${key} list (${rows.length}, at most ${max}). Nothing was filled.` };
        const seen = new Set();
        for (const row of rows) {
          const cid = String(row?.cid ?? '');
          if (!/^[0-9]{1,9}$/.test(cid) || !Number.isInteger(row.count) || row.count < 1 || row.count > 3 || typeof row.name !== 'string' || !row.name.trim())
            return { ok: false, reason: 'A card in the deck could not be read. Nothing was filled.' };
          if (seen.has(cid)) return { ok: false, reason: 'A card is listed twice in one part of the deck. Nothing was filled.' };
          seen.add(cid); total += row.count;
        }
      }
      if (!total) return { ok: false, reason: 'The deck is empty. Nothing was filled.' };
      // Every field of every row is there.
      const fields = {};
      for (const [key, p, max] of GROUPS) {
        const ids = d.getElementsByName(`${key}CardId`);
        if (ids.length < max) return { ok: false, reason: "Konami's deck form is not what Spellspeed expects. Nothing was filled." };
        const rows = [];
        for (let i = 1; i <= max; i++) {
          const row = { nm: d.getElementById(`${p}nm_${i}`), num: d.getElementById(`${p}num_${i}`), cid: ids[i - 1], img: d.getElementById(`imgs_${p}_${i}`) };
          if (!row.nm || !row.num || !row.cid || !row.img) return { ok: false, reason: "Konami's deck form is not what Spellspeed expects. Nothing was filled." };
          rows.push(row);
        }
        fields[key] = rows;
      }
      const named = nameField();
      if (named.reason) return { ok: false, reason: named.reason };
      for (const [key] of GROUPS) {
        if (fields[key].some(row => String(row.nm.value || '').trim() !== ''))
          return { ok: false, reason: 'This deck already has cards. Spellspeed only fills a new, empty deck.' };
      }
      // Write everything.
      const max = named.field.maxLength;
      named.field.value = max > 0 ? name.slice(0, max) : name;
      const filled = {};
      let written = 0;
      for (const [key] of GROUPS) {
        const rows = deck[key];
        filled[key] = 0;
        fields[key].forEach((row, i) => {
          const card = rows[i];
          if (card) {
            const cid = String(card.cid);
            row.nm.value = card.name; row.num.value = String(card.count); row.cid.value = cid; row.img.value = `${cid}_1_1_1`;
            filled[key] += card.count; written++;
          } else {
            row.nm.value = ''; row.num.value = ''; row.cid.value = ''; row.img.value = EMPTY_IMG;
          }
        });
      }
      return { ok: true, filled, rows: written };
    }

    return { probe, fill };
  }

  if (typeof window === 'object' && window && window.document) window.CardEditorNeuron = make(window);
  if (typeof module === 'object' && module && module.exports && typeof window === 'undefined') module.exports = { make, NAME_FIELD, GROUPS };
})();
