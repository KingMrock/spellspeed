/* Spellspeed, GPL-3.0-only. See NOTICE.txt.
 * neuron.html, Export → Neuron (Konami): opened by the background beside the deck builder's tab. Shows the warning about
 * Konami's terms (until "Don't show this again") and the cards Konami has no id for, then on Continue asks for access to
 * Konami's Card Database and lets the background open it in this tab (background.js, neuron-drive.js). The deck comes from
 * the background, bound to this tab, never from the address. */
(() => {
  'use strict';
  const api = globalThis.browser || chrome;
  const ORIGINS = ['https://www.db.yugioh-card.com/*'];
  const WARNED = 'neuronWarned';
  const $ = id => document.getElementById(id);
  let busy = false;
  const fail = text => { busy = false; $('continue').disabled = false; $('error').textContent = text; $('error').hidden = false; };
  async function go() {
    const answer = await api.runtime.sendMessage({ type: 'SPELLSPEED_NEURON_GO' }).catch(() => null);
    if (!answer?.ok) fail(answer?.error || "Spellspeed couldn't open Konami's Card Database.");
  }
  function cards(deck) {
    let count = 0;
    for (const key of ['monster', 'spell', 'trap', 'extra', 'side']) for (const row of deck?.[key] || []) count += row.count;
    return count;
  }
  async function start() {
    const data = await api.runtime.sendMessage({ type: 'SPELLSPEED_NEURON_PAGE' }).catch(() => null);
    $('loading').hidden = true;
    if (!data?.ok) { $('expired').hidden = false; return; }
    const warned = (await api.storage.local.get(WARNED).catch(() => ({})))[WARNED] === true;
    const missing = Array.isArray(data.missing) ? data.missing : [];
    const total = cards(data.deck);
    $('deck-line').textContent = `${data.deck.name} · ${total} ${total === 1 ? 'card' : 'cards'}`;
    $('deck-line').hidden = false;
    $('warning').hidden = warned;
    $('dismiss-row').hidden = warned;
    if (missing.length) {
      for (const card of missing) { const item = document.createElement('li'); item.textContent = card.count > 1 ? `${card.name} ×${card.count}` : card.name; $('missing-list').append(item); }
      $('missing').hidden = false;
    }
    // Every run needs the player's own Continue here, also once the warning is dismissed (a page script on DuelingBook can ask for this page).
    $('ask').hidden = false;
    $('continue').focus();
  }
  $('continue').addEventListener('click', event => {
    if (busy || !event.isTrusted) return;
    // First, in the click itself: browsers only show the access prompt for a user's gesture.
    const asked = api.permissions.request({ origins: ORIGINS });
    busy = true; $('continue').disabled = true; $('error').hidden = true;
    if ($('dismiss').checked) Promise.resolve(api.storage.local.set({ [WARNED]: true })).catch(() => {});
    Promise.resolve(asked).then(granted => granted ? go() : fail("Without access to Konami's Card Database, Spellspeed can't fill the deck. Nothing was sent."),
      () => fail("Spellspeed couldn't ask for access to Konami's Card Database."));
  });
  $('cancel').addEventListener('click', () => {
    Promise.resolve(api.runtime.sendMessage({ type: 'SPELLSPEED_NEURON_CANCEL' })).catch(() => window.close());
  });
  start().catch(() => { $('loading').hidden = true; $('expired').hidden = false; });
})();
