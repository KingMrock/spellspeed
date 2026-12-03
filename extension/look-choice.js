/* Spellspeed, GPL-3.0-only. See NOTICE.txt. The 0.9.5 look choice (user, 2026-12-01): every player, after a fresh install
 * or an update, sees a short video of the new duel view in the page and chooses a look. An update opens no tab (Chrome
 * updates in the background, possibly mid-duel), so the card waits for a page outside duels, replays and DuelingBook's
 * own boxes. The loader passes the duel view setting as saved, the card's record (DBLiteRules.lookChoiceNext) and the
 * video's address, and saves what this page tells it (DBLITE_LOOK_CHOICE). */
(() => {
  'use strict';
  if (window.SpellspeedLookChoice) return;
  const R = window.DBLiteRules;
  if (!R?.lookChoiceNext) return;
  const script = document.currentScript;
  const given = (() => { try { return JSON.parse(script?.dataset.settings || '{}') || {}; } catch { return {}; } })();
  const html = document.documentElement;
  let record = given.record && typeof given.record === 'object' ? given.record : null;
  let done = R.lookAnswered(record), open = null, timer = 0;
  const started = performance.now();
  // When the tab came to the front (a tab loaded in the background waits there like at its start).
  let inFront = started;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) inFront = performance.now(); });
  const shown = () => (record?.version === R.lookChoice.version && Number.isInteger(record.shown) && record.shown > 0 ? record.shown : 0);
  const tell = message => window.postMessage({ type: 'DBLITE_LOOK_CHOICE', ...message }, location.origin);

  // Really on screen: in the document, not under display: none or visibility: hidden, with a size (M'boss, 2026-12-01: a #dim or a box
  // that exists but is hidden or empty must not hold the card back).
  const displayed = node => {
    if (!node?.isConnected || !node.getClientRects().length) return false;
    const box = node.getBoundingClientRect();
    if (!(box.width > 0 && box.height > 0)) return false;
    for (let n = node; n && n.nodeType === 1; n = n.parentElement) { const css = getComputedStyle(n); if (css.display === 'none' || css.visibility === 'hidden') return false; }
    return true;
  };
  // Duels, Rock-Paper-Scissors, first or second, siding (app.js DUEL), spectating, replays: never there.
  const DUEL = /^(?:duel(?:_(?!room|records).*)?|rps.*|tp_start.*|siding|duel)$/;
  const BOXES = '#msg,#link,#confirm,#confirm2,#input,#combo';
  const replayPage = /^\/replay(?:\.php)?\/?$/.test(location.pathname);
  function blocked() {
    if (replayPage || window.replay || R.duelOn?.(window)) return true;
    if (DUEL.test(typeof window.currentLabel === 'string' ? window.currentLabel : '')) return true;
    if (displayed(document.getElementById('duel'))) return true;
    // A DuelingBook box in use, its loading cover, Spellspeed's own first-launch cards, the showcase.
    if ([...document.querySelectorAll(BOXES)].some(displayed)) return true;
    const dim = document.getElementById('dim');
    if (displayed(dim) && getComputedStyle(dim).pointerEvents !== 'none') return true;
    if (document.querySelector('.dbetter-tour-welcome,.dbetter-guide-coach,.dbetter-guide-strip') || html.dataset.spShowcase) return true;
    return false;
  }

  function answer(choice) {
    if (done) return;
    done = true; record = R.lookChoiceNext(record, { op: 'choose', choice }) || record;
    // The look itself is the page's (db-layout.js reads it when the duel view starts): DuelingBook's look, or none for Spellspeed's.
    try { if (choice === 'duelingbook') localStorage.setItem('dblite-own-layout', 'db'); else if (choice === 'spellspeed') localStorage.removeItem('dblite-own-layout'); } catch {}
    tell({ op: 'choose', choice });
    close();
    // A look applies at once (M'boss, 2026-12-01): the duel view is read when a page loads, so one reload as the showcase does, once
    // the loader says the choice is saved (DBLITE_LOOK_CHOICE_SAVED), or after 400 ms. Not now changes nothing on screen: no reload.
    if (choice === 'duelingbook' || choice === 'spellspeed') {
      let gone = false;
      const go = () => { if (gone) return; gone = true; removeEventListener('message', saved); clearTimeout(wait); api.reload(); };
      const saved = event => { if (event.source === window && event.data?.type === 'DBLITE_LOOK_CHOICE_SAVED') go(); };
      addEventListener('message', saved);
      const wait = setTimeout(go, 400);
    }
  }
  // Esc, × or the backdrop: nothing answered, and not again on this page (the next page load asks again); after the last
  // showing it counts as Not now.
  let rest = false;
  function dismiss() {
    rest = true; close();
    if (shown() >= R.lookChoice.shows) answer('later');
  }
  function close() {
    if (!open) return;
    const { root, player, keys, before } = open;
    open = null;
    try { player.pause(); } catch {}
    try { player.removeAttribute('src'); player.load?.(); } catch {}
    window.removeEventListener('keydown', keys, true);
    root.remove();
    try { if (before?.isConnected) before.focus({ preventScroll: true }); } catch {}
  }

  // Only the packaged clip: the extension's own address (Chrome, Firefox) or the app's assets, fixed name.
  const video = typeof given.video === 'string' && /^(?:(?:chrome|moz)-extension:\/\/[a-z0-9-]+|https:\/\/appassets\.androidplatform\.net\/dbetter)\/intro-095\.mp4$/.test(given.video) ? given.video : '';
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function show() {
    record = R.lookChoiceNext(record, { op: 'shown' }) || record;
    tell({ op: 'shown' });
    style();
    const root = element('div', 'ssp-look-choice');
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'ssp-look-choice-title');
    const card = element('div', 'ssp-lc-card');
    const head = element('div', 'ssp-lc-head'), title = element('h2', '', 'A new duel view'); title.id = 'ssp-look-choice-title';
    const shut = element('button', 'ssp-lc-close', '×'); shut.type = 'button'; shut.setAttribute('aria-label', 'Close'); shut.addEventListener('click', dismiss);
    head.append(title, element('small', '', 'Spellspeed 0.9.5'), shut);
    const frame = element('div', 'ssp-lc-frame'), player = element('video', 'ssp-lc-video');
    // Muted, so it may play at once; a missing or broken file hides the video, the choice stays.
    player.muted = true; player.defaultMuted = true; player.autoplay = true; player.controls = true; player.playsInline = true;
    for (const name of ['muted', 'autoplay', 'controls', 'playsinline']) player.setAttribute(name, '');
    player.preload = 'auto';
    player.addEventListener('error', () => { frame.hidden = true; });
    frame.append(player);
    if (video) player.src = video; else frame.hidden = true;
    const choices = element('div', 'ssp-lc-choices');
    for (const [choice, label, words] of [
      // The three duel tables of Customize → Duel screen → Duel table, in its order (user, 2026-12-02). 'not-now' stays the stored
      // answer of the third (DuelingBook's own duel screen, the view off), named Previous Spellspeed: it still has Spellspeed's tools.
      ['spellspeed', 'Spellspeed (recommended)', 'Spellspeed’s own table, 2D or 3D.'],
      ['duelingbook', 'DuelingBook (rebuilt)', 'Looks like DuelingBook, runs on Spellspeed’s new engine.'],
      ['not-now', 'Previous Spellspeed', 'DuelingBook’s own duel screen with Spellspeed’s tools, as before 0.9.5.']]) {
      const option = element('button', 'ssp-lc-choice'); option.type = 'button'; option.dataset.choice = choice;
      option.append(element('strong', '', label), element('span', '', words));
      option.addEventListener('click', () => answer(choice));
      choices.append(option);
    }
    card.append(head, frame, choices, element('p', 'ssp-lc-foot', html.classList.contains('dbetter-app')
      ? 'You can change this any time in Customize.' : 'You can change this any time in Customize or from the toolbar button.'));
    root.append(card);
    // The page's own handlers (DuelingBook's, Spellspeed's drag and shortcuts) never see the card's pointer events.
    for (const type of ['mousedown', 'pointerdown', 'touchstart', 'mouseup', 'pointerup', 'touchend', 'wheel']) root.addEventListener(type, event => event.stopPropagation());
    root.addEventListener('click', event => { event.stopPropagation(); if (event.target === root) dismiss(); });
    const focusable = () => [...card.querySelectorAll('button,video[controls]')].filter(node => !node.closest('[hidden]'));
    const keys = event => {
      // Every key is the card's while it is open: no shortcut of DuelingBook's or Spellspeed's under it.
      event.stopPropagation();
      if (event.key === 'Escape') { event.preventDefault(); dismiss(); return; }
      if (event.key === 'Tab') {
        const list = focusable(), at = list.indexOf(document.activeElement);
        if (!list.length) return;
        event.preventDefault();
        // The next one that takes the focus (a video's controls may not, depending on the browser).
        for (let step = 1, from = at < 0 ? (event.shiftKey ? 0 : list.length - 1) : at; step <= list.length; step++) {
          list[(from + (event.shiftKey ? list.length - step : step)) % list.length].focus({ preventScroll: true });
          if (document.activeElement !== list[at]) break;
        }
        return;
      }
      if (event.key === 'Enter' && document.activeElement?.tagName === 'BUTTON' && card.contains(document.activeElement)) { event.preventDefault(); document.activeElement.click(); }
    };
    window.addEventListener('keydown', keys, true);
    open = { root, player, keys, before: document.activeElement };
    (document.body || html).append(root);
    choices.querySelector('button')?.focus({ preventScroll: true });
    if (video && typeof player.play === 'function') { try { Promise.resolve(player.play()).catch(() => {}); } catch {} }
  }

  function tick() {
    if (done) { clearInterval(timer); return; }
    // After the tour's welcome card has had its turn (it opens from 1.5 s, once the tab is in front).
    if (open || rest || document.hidden || !document.body || performance.now() - started < 2500 || performance.now() - inFront < 1500) return;
    // The new view switched on already: nothing to ask. Shown as often as it may be: Not now.
    if (given.ownDuelView === true) { answer('already'); return; }
    if (shown() >= R.lookChoice.shows) { answer('later'); return; }
    if (!blocked()) show();
  }

  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    // Answered or shown in another tab.
    if (data?.type === 'DBLITE_LOOK_CHOICE_STATE') {
      const next = data.record && typeof data.record === 'object' ? data.record : null;
      if (next?.version === R.lookChoice.version && (Number.isInteger(next.shown) && next.shown > shown() || R.lookAnswered(next))) record = { ...next };
      if (R.lookAnswered(next) && !done) { done = true; close(); }
    }
    // The duel view switched on elsewhere (the toolbar button, the settings) before the card showed.
    if (data?.type === 'DBLITE_SETTINGS' && data.settings?.ownDuelView === true && !open && !done) given.ownDuelView = true;
  });

  let sheet = null;
  function style() {
    if (sheet?.isConnected) return;
    sheet = element('style'); sheet.id = 'ssp-look-choice-style';
    // Above everything: DBuddy's host (2147483000), Spellspeed's tour (2147483643) and own view.
    sheet.textContent = `
      .ssp-look-choice{position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;box-sizing:border-box;padding:16px;background:#000a;font:14px/1.45 system-ui,'Segoe UI',Arial,sans-serif;color:var(--ssp-text,#e6eeea);text-align:left;overflow:auto}
      .ssp-look-choice *{box-sizing:border-box}
      .ssp-look-choice [hidden]{display:none!important}
      .ssp-lc-card{width:min(760px,100%);max-height:100%;overflow:auto;padding:18px 20px 14px;border-radius:14px;background:var(--ssp-panel,#242c2e);border:1px solid var(--ssp-line,#3a4548);box-shadow:0 16px 48px #000b}
      .ssp-lc-head{display:flex;align-items:baseline;gap:10px;margin:0 0 12px}
      .ssp-lc-head h2{margin:0;font-size:21px;line-height:1.2;color:inherit}
      .ssp-lc-head small{flex:1;color:var(--ssp-muted,#a3b2b8);font-size:12.5px}
      .ssp-look-choice button{font:inherit;color:inherit;cursor:pointer}
      .ssp-lc-close{align-self:flex-start;flex:none;width:32px;height:32px;margin:-6px -8px 0 0;padding:0;border:0;border-radius:8px;background:none;font-size:22px!important;line-height:30px;color:var(--ssp-muted,#a3b2b8)!important}
      .ssp-lc-close:hover,.ssp-lc-close:focus-visible{background:var(--ssp-input,#1b2224);color:var(--ssp-text,#e6eeea)!important;outline:none}
      .ssp-lc-frame{width:min(100%,720px,max(240px,calc((100vh - 280px) * 16 / 9)));aspect-ratio:16/9;margin:0 auto 14px;border-radius:10px;overflow:hidden;background:#000}
      .ssp-lc-video{display:block;width:100%;height:100%;object-fit:contain;background:#000}
      .ssp-lc-choices{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.ssp-lc-choice[data-choice="spellspeed"]{border-color:var(--ssp-accent,#4ba3bb)}
      .ssp-lc-choice{display:flex;flex-direction:column;align-items:flex-start;gap:4px;min-height:84px;padding:14px 16px;text-align:left;border-radius:10px;background:var(--ssp-input,#1b2224);border:1px solid var(--ssp-line,#3a4548)}
      .ssp-lc-choice strong{font-size:17px}
      .ssp-lc-choice span,.ssp-lc-later span{font-size:13px;color:var(--ssp-muted,#a3b2b8)}
      .ssp-lc-choice:hover,.ssp-lc-choice:focus-visible{border-color:var(--ssp-accent,#4ba3bb);box-shadow:inset 0 0 0 1px var(--ssp-accent,#4ba3bb);outline:none}
      .ssp-lc-later{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 8px;margin:10px 0 0;padding:6px 8px;border:0;border-radius:8px;background:none;text-align:left}
      .ssp-lc-later strong{font-weight:600;text-decoration:underline;text-underline-offset:3px}
      .ssp-lc-later:hover,.ssp-lc-later:focus-visible{background:var(--ssp-input,#1b2224);outline:none}
      .ssp-lc-foot{margin:8px 0 0;font-size:12px;color:var(--ssp-muted,#a3b2b8)}
      @media (max-height:500px){.ssp-look-choice{padding:8px}.ssp-lc-card{padding:10px 16px 8px}.ssp-lc-head{margin-bottom:6px}.ssp-lc-frame{margin-bottom:8px}.ssp-lc-choice{min-height:0;padding:9px 14px}.ssp-lc-later{margin-top:4px}.ssp-lc-foot{margin-top:4px}}
      @media (max-width:760px){.ssp-lc-choices{grid-template-columns:1fr}}@media (max-width:520px){.ssp-look-choice{padding:10px}.ssp-lc-card{padding:14px 14px 12px}.ssp-lc-choices{grid-template-columns:1fr}.ssp-lc-choice{min-height:0}}
    `;
    (document.head || html).append(sheet);
  }

  timer = setInterval(tick, 500);
  const api = window.SpellspeedLookChoice = { tick, state: () => ({ open: !!open, done, shown: shown(), record }), reload: () => location.replace(location.href) };
})();
