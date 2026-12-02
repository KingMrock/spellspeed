/* Spellspeed, GPL-3.0-only. See NOTICE.txt.
 * Export → Neuron (Konami): the steps on Konami's Card Database, injected by background.js with neuron-fill.js into the tab
 * the player sent the deck from, only into https://www.db.yugioh-card.com/yugiohdb/ (top page) and member_deck.action pages,
 * only for 15 minutes after Continue (another Card Database page gets this file alone, for stop()). Same steps as Card Editor's Neuron screen (NeuronFlow in Neuron.kt), forward only, one
 * shot: START (top page) → SIGN_IN (the player signs in on Konami's own page) → LIST (My Deck) → ADD (the add-deck link,
 * loaded once: it creates a new, empty deck) → EDIT (that deck's edit form) → FILLED (fill() once) → DONE. Anything
 * unexpected → FAILED, which stops everything (no retry). Each automatic load comes 1 s after a page finished loading, from
 * inside the page (as a followed link). Spellspeed never presses Save; the player checks the deck and saves it.
 * The background keeps the state between pages (it persists the state before the next page is loaded) and only calls
 * run(), go() and stop(); the decisions are here. Defines window.SpellspeedNeuronDrive in the injected scripts' world only.
 * Also loadable in Node for the tests (module.exports = { initial, decide, filled, wants, isProbePage, editDno, TEXT }).
 */
(function () {
  'use strict';
  const ORIGIN = 'https://www.db.yugioh-card.com';
  const FORM_PATH = '/yugiohdb/member_deck.action';
  const TOP_PATHS = ['/yugiohdb/', '/yugiohdb/index.action'];
  // The status bar's words (M'boss's copy, 2026-12-01).
  const TEXT = Object.freeze({
    signIn: 'Spellspeed: sign in, and the deck will be filled in.',
    opening: 'Spellspeed: opening My Deck…',
    done: 'Spellspeed: deck filled. Check it, then press Save.',
    prefix: 'Spellspeed: ',
  });
  const LEFT_DECK = 'An empty new deck may be left in My Deck.';
  const STEP_NAME = { START: 'start', SIGN_IN: 'sign-in', LIST: 'My Deck', ADD: 'new deck', EDIT: 'deck form', FILLED: 'deck form', DONE: 'done', FAILED: 'stopped' };
  const PROBED = ['START', 'SIGN_IN', 'LIST', 'ADD', 'EDIT'];

  const parse = href => { try { return new URL(String(href)); } catch { return null; } };
  // Exactly https://www.db.yugioh-card.com<path> with no user, password or port.
  const dbPage = (href, paths) => {
    const url = parse(href);
    return !!url && url.protocol === 'https:' && url.origin === ORIGIN && !url.username && !url.password && !url.port && paths.includes(url.pathname);
  };
  const isFormPage = href => dbPage(href, [FORM_PATH]);
  const isProbePage = href => isFormPage(href) || dbPage(href, TOP_PATHS);
  const editDno = href => { const url = isFormPage(href) ? parse(href) : null; return url?.searchParams.get('dno') || null; };
  const param = (href, key) => (isFormPage(href) ? parse(href)?.searchParams.get(key) : null) || null;
  // The links each step may open (checked before the page is opened): My Deck's list (ope=4), the add-deck link, the new
  // deck's edit form (ope=2). The add-deck link ("Add a Deck" after #deck_recipe, seen on the desktop site 2026-12-01) is
  // ope=6 with the same account (cgid), a one-time token (ytkn) and a dno that is not the new deck's (1 with decks 12-106).
  const listLink = href => param(href, 'ope') === '4' && !!param(href, 'cgid');
  const addLink = (href, cgid) => !!cgid && param(href, 'cgid') === cgid && param(href, 'ope') === '6' && /^[0-9]{1,6}$/.test(param(href, 'dno') || '');
  const editLink = (href, cgid) => param(href, 'ope') === '2' && !!param(href, 'dno') && (!cgid || param(href, 'cgid') === cgid);

  const initial = () => ({ step: 'START', deckCreated: false, dno: null, cgid: null, actedOn: null, status: '' });
  const finished = flow => flow.step === 'DONE' || flow.step === 'FAILED';
  const wants = (flow, href) => !!flow && PROBED.includes(flow.step) && isProbePage(href) && href !== flow.actedOn;
  function fail(flow, reason) {
    if (finished(flow)) return flow;
    return { ...flow, step: 'FAILED', status: TEXT.prefix + (flow.deckCreated ? `${reason} ${LEFT_DECK}` : reason) };
  }
  const unexpected = flow => fail(flow, `Konami's page is not what Spellspeed expects (${STEP_NAME[flow.step]}). Nothing was filled.`);
  const expired = flow => fail(flow, 'The 15 minutes for this deck are over. Nothing was filled.');

  // One probed page: { flow, action } with action { load: url }, { fill: true } or null. Pure.
  function decide(flow, href, probe) {
    if (!wants(flow, href)) return { flow, action: null };
    if (!probe || typeof probe !== 'object') return { flow: unexpected(flow), action: null };
    const next = typeof probe.next === 'string' && isFormPage(probe.next) ? probe.next : null;
    const toList = () => next && listLink(next)
      ? { flow: { ...flow, step: 'LIST', cgid: param(next, 'cgid'), actedOn: href, status: TEXT.opening }, action: { load: next } }
      : { flow: unexpected(flow), action: null };
    const toAdd = () => {
      // The account is the one of the My Deck list shown; never a second deck.
      const cgid = flow.cgid || param(href, 'cgid');
      // The highest deck number on My Deck before adding: the new deck's is above it.
      if (!Number.isInteger(probe.top) || probe.top < 0) return { flow: unexpected(flow), action: null };
      if (!next || flow.deckCreated || !addLink(next, cgid) || (flow.cgid && param(href, 'cgid') && param(href, 'cgid') !== flow.cgid)) return { flow: unexpected(flow), action: null };
      return { flow: { ...flow, step: 'ADD', cgid, top: probe.top, deckCreated: true, actedOn: href, status: TEXT.opening }, action: { load: next } };
    };
    switch (flow.step) {
      case 'START':
        if (probe.page !== 'home' || !probe.english || probe.signedIn == null) return { flow: unexpected(flow), action: null };
        if (probe.signedIn) return toList();
        return { flow: { ...flow, step: 'SIGN_IN', status: TEXT.signIn }, action: null };
      case 'SIGN_IN':
        if (probe.signedIn !== true) return { flow: { ...flow, status: TEXT.signIn }, action: null };
        if (probe.page === 'home') return probe.english ? toList() : { flow: unexpected(flow), action: null };
        if (probe.page === 'list') return probe.english ? toAdd() : { flow: unexpected(flow), action: null };
        return { flow, action: null };
      case 'LIST':
        return probe.page === 'list' && probe.english ? toAdd() : { flow: unexpected(flow), action: null };
      case 'ADD': {
        const dno = editDno(next);
        // Only a deck numbered above every deck My Deck showed before adding: the one just added.
        if (probe.page !== 'added' || !probe.english || !next || !dno || !editLink(next, flow.cgid) || !Number.isInteger(flow.top) || !/^[0-9]{1,9}$/.test(dno) || Number(dno) <= flow.top)
          return { flow: unexpected(flow), action: null };
        return { flow: { ...flow, step: 'EDIT', dno, actedOn: href, status: TEXT.opening }, action: { load: next } };
      }
      case 'EDIT':
        if (probe.page !== 'edit' || !probe.english || !flow.dno || editDno(href) !== flow.dno || (flow.cgid && param(href, 'cgid') && param(href, 'cgid') !== flow.cgid))
          return { flow: unexpected(flow), action: null };
        return { flow: { ...flow, step: 'FILLED', actedOn: href, status: TEXT.opening }, action: { fill: true } };
      default:
        return { flow, action: null };
    }
  }
  // fill(deck)'s answer. Pure.
  function filled(flow, result) {
    if (flow.step !== 'FILLED') return flow;
    if (!result || result.ok !== true) {
      const reason = typeof result?.reason === 'string' && result.reason.trim() ? result.reason.trim().slice(0, 300) : "Spellspeed could not fill Konami's form. Nothing was filled.";
      return fail(flow, reason);
    }
    return { ...flow, step: 'DONE', status: TEXT.done };
  }

  // In the page. A small fixed bar at the top of Konami's page; text only.
  function bar(win, text) {
    const d = win.document;
    if (!text || !d.body) return;
    let node = d.getElementById('spellspeed-neuron-bar');
    if (!node) {
      node = d.createElement('div'); node.id = 'spellspeed-neuron-bar'; node.setAttribute('role', 'status');
      node.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:2147483647;box-sizing:border-box;padding:8px 14px;' +
        'background:#1d352e;color:#ecfaf4;border-bottom:1px solid #73998d;font:600 14px/1.35 system-ui,sans-serif;text-align:left';
      d.body.append(node);
    }
    node.textContent = text;
  }
  const inTime = until => typeof until === 'number' && Date.now() <= until;
  // The page the background saw finished loading (expected): probe, decide, fill when it is the step, show the status.
  // → { flow, load } (load: the next page, which the background asks go() to open once it has saved flow).
  function run(win, flow, deck, expected, until) {
    const href = win.location.href;
    // Another page than the one the background saw (it changed meanwhile): nothing.
    if (href !== expected || !wants(flow, href)) return { flow, load: null };
    if (!inTime(until)) { const out = expired(flow); bar(win, out.status); return { flow: out, load: null }; }
    let probe = null;
    try { probe = win.CardEditorNeuron?.probe() || null; } catch { probe = null; }
    let { flow: next, action } = decide(flow, href, probe);
    if (action?.fill) {
      let result = null;
      // Only into the edit form of the deck this run created, and only in time.
      if (!inTime(until)) next = expired(next);
      else {
        if (editDno(win.location.href) === next.dno) try { result = win.CardEditorNeuron.fill(deck); } catch { result = null; }
        next = filled(next, result);
      }
      action = null;
    }
    bar(win, next.status);
    return { flow: next, load: action?.load || null };
  }
  // The next page, 1 s after this one finished loading, only if the tab still shows the page the step was taken on and the
  // run's 15 minutes are not over.
  function go(win, to, from, until) {
    if (!isFormPage(to) || !inTime(until)) return false;
    win.setTimeout(() => { if (win.location.href === from && inTime(until)) win.location.assign(to); }, 1000);
    return true;
  }
  // A page the run did not expect, once My Deck was asked for: the run ends here and the bar says so. → the flow.
  function stop(win, flow, expected) {
    if (win.location.href !== expected || !flow || finished(flow)) return flow;
    const out = unexpected(flow);
    bar(win, out.status);
    return out;
  }

  if (typeof window === 'object' && window && window.document) {
    window.SpellspeedNeuronDrive = Object.freeze({
      run: (flow, deck, expected, until) => run(window, flow, deck, expected, until),
      go: (to, from, until) => go(window, to, from, until),
      stop: (flow, expected) => stop(window, flow, expected),
    });
  }
  if (typeof module === 'object' && module && module.exports && typeof window === 'undefined') {
    module.exports = { initial, decide, filled, wants, finished, isProbePage, isFormPage, editDno, run, go, stop, bar, TEXT };
  }
})();
