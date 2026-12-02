(function () {
  'use strict';

  if (window.DBLiteDbMirror) return;

  const contentIds = new Set([
    'circuit_board', 'circuit_cover', 'greenlines', 'chats', 'chat_buttons', 'online_btn', 'chat_btn',
    'private_btn', 'screenshot_btn', 'mute_btn'
  ]);
  const denied = '.card,.cards,#card_menu,#view,#selection,#siding,script,style,iframe';
  const deniedDuelContent = '#counters,#hidden_spots,#select_zones,#spark,#numbers,'
    + '#red_stream,#blue_stream,#sword,#coin,#die,#shine,.target';
  const specialIds = new Set(['field', 'duel_content']);
  const mouseEvents = [
    'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu',
    'mouseover', 'mouseout', 'pointerdown', 'pointerup', 'wheel'
  ];
  const keyEvents = ['keydown', 'keypress', 'keyup', 'input'];
  const scrollAxes = ['scrollTop', 'scrollLeft'];
  const pressable = 'input,button,select,.button,[id$="_btn"]';
  const rootOptions = { attributes: true, attributeOldValue: false, characterData: true, childList: true, subtree: true };
  let active;
  let cssKey;
  let cssText = '';

  const escapeToken = /\\(?:[a-f0-9]{1,6}(?:\r\n|[ \t\n\f\r])?|[^\n\f\r])/iy;
  const cssIdent = /(?:[-_a-z0-9\u0080-\uffff]|\\(?:[a-f0-9]{1,6}(?:\r\n|[ \t\n\f\r])?|[^\n\f\r]))+/iy;

  // A visitor receives only unescaped tokens outside strings and attribute selectors.
  function scanSelector(selector, visit) {
    let quote = '';
    let brackets = 0;
    let parentheses = 0;
    for (let index = 0; index < selector.length; index++) {
      const char = selector[index];
      if (char === '\\') {
        escapeToken.lastIndex = index;
        index = (escapeToken.exec(selector) ? escapeToken.lastIndex : index + 2) - 1;
      } else if (quote) {
        if (char === quote) quote = '';
      } else if (char === '"' || char === "'") {
        quote = char;
      } else if (char === '/' && selector[index + 1] === '*') {
        const end = selector.indexOf('*/', index + 2);
        index = end < 0 ? selector.length : end + 1;
      } else if (char === '[') {
        brackets++;
      } else if (char === ']') {
        brackets--;
      } else if (!brackets) {
        if (char === '(') parentheses++;
        else if (char === ')') parentheses--;
        else index = visit(char, index, parentheses) ?? index;
      }
    }
  }

  function quotedIdent(ident) {
    return ident.replace(/\\(?:([a-f0-9]{1,6})(?:\r\n|[ \t\n\f\r])?|([^\n\f\r]))/gi,
      (_, hex, literal) => {
        if (literal !== undefined) return literal;
        const code = parseInt(hex, 16);
        if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\ufffd';
        return String.fromCodePoint(code);
      })
      .replace(/["\\]/g, '\\$&')
      .replace(/[\x00-\x1f\x7f]/g, char => '\\' + char.charCodeAt(0).toString(16) + ' ');
  }

  function rewriteSelector(selector) {
    let rewritten = '';
    let start = 0;
    scanSelector(selector, (char, index) => {
      if (char !== '#') return;
      cssIdent.lastIndex = index + 1;
      const match = cssIdent.exec(selector);
      if (!match) return;
      rewritten += selector.slice(start, index) + '[data-db-id="' + quotedIdent(match[0]) + '"]:not(#dbm-never)';
      start = cssIdent.lastIndex;
      return start - 1;
    });
    return rewritten + selector.slice(start);
  }

  function rewriteSelectorList(selector) {
    const kept = [];
    let start = 0;
    function addPart(end) {
      const part = selector.slice(start, end).trim();
      if (part.includes('#')) {
        const rewritten = rewriteSelector(part);
        if (rewritten !== part) kept.push(rewritten);
      }
      start = end + 1;
    }
    scanSelector(selector, (char, index, parentheses) => {
      if (char === ',' && !parentheses) addPart(index);
    });
    addPart(selector.length);
    return kept.join(', ');
  }

  function cssRulesText(rules, only = null) {
    const parts = [];
    for (const rule of rules) {
      switch (rule.type) {
        case window.CSSRule.STYLE_RULE: {
          if (!rule.selectorText.includes('#') || only && !only.test(rule.selectorText)) break;
          const selectors = rewriteSelectorList(rule.selectorText);
          if (selectors) parts.push(selectors + ' { ' + rule.style.cssText + ' }');
          break;
        }
        case window.CSSRule.MEDIA_RULE:
        case window.CSSRule.SUPPORTS_RULE: {
          const inner = cssRulesText(rule.cssRules, only);
          if (inner) {
            const prefix = rule.type === window.CSSRule.MEDIA_RULE ? '@media ' : '@supports ';
            parts.push(prefix + rule.conditionText + ' {\n' + inner + '\n}');
          }
          break;
        }
      }
    }
    return parts.join('\n');
  }

  function css() {
    const sheets = [];
    let own = '';
    const dbte = new Set(Array.from(document.querySelectorAll('style[id^="dbte-"]'), node => node.sheet));
    for (const sheet of document.styleSheets) {
      // Spellspeed's own rules for the card text (its links and its effects set apart, user 2026-11-28) come in too, re-scoped.
      // DBuddy's theme and foil styles (style#dbte-…; its rules name DuelingBook's ids, as `html #…`) dress our copies as they dress
      // DuelingBook's own screen (user, 2026-11-28: DBuddy compatibility in this look).
      if (!sheet.href) { try { own += dbte.has(sheet) ?cssRulesText(sheet.cssRules) : cssRulesText(sheet.cssRules, /#preview_txt\b(?:[^,()]|\([^()]*\))*\(?\.dblite-/); } catch {} continue; }
      try {
        const host = new URL(sheet.href, document.baseURI).hostname;
        if (host !== 'duelingbook.com' && !host.endsWith('.duelingbook.com')) continue;
        const rules = sheet.cssRules;
        if (rules) sheets.push({ href: sheet.href, rules });
      } catch {
        // Cross-origin sheets can be applied by the page and still hide their rules.
      }
    }
    const key = JSON.stringify(sheets.map(({ href, rules }) => [href, rules.length]));
    if (key !== cssKey) {
      cssKey = key;
      cssText = sheets.map(({ rules }) => cssRulesText(rules)).filter(Boolean).join('\n');
    }
    return own ? `${cssText}\n${own}` : cssText;
  }

  function allowed(state, parent, node) {
    if (parent === state.duel && node.nodeType !== 1) return false;
    if (parent.id === 'field' && (node.nodeType !== 1 || node.id !== 'field_content')) return false;
    if (node.nodeType !== 1) return true;
    if (inText(parent)) return !node.matches('script,style,iframe');
    // Spellspeed's own nodes stay out (a Spellspeed id, or only Spellspeed's classes); DuelingBook's nodes that Spellspeed tagged with a
    // class of its own come in, without that class (filteredClass).
    const tokens = (node.getAttribute('class') || '').match(/[^\t\n\f\r ]+/g) || [];
    const ours = /dblite|dbetter/.test(node.id) || tokens.length > 0 && tokens.every(token => /^(dblite|dbetter|sa-)/.test(token));
    return !ours && !node.matches(denied)
      && !(parent.id === 'duel_content' && node.matches(deniedDuelContent))
      // DuelingBook's floating windows come in (duel log, private and watchers' chat), but not the busy lists of everyone online
      // and the public chat, which change all the time.
      && !(parent.id === 'chats' && node.matches('#online_users,#public_chat'));
  }

  function writeAttribute(copy, name, value) {
    if (copy.getAttribute(name) === value) return;
    if (value === null) copy.removeAttribute(name);
    else copy.setAttribute(name, value);
  }

  // The card text (#preview_txt) is copied whole: Spellspeed's links and effect parts in it are what the player clicks (their clicks
  // reach the originals, where Spellspeed listens; user, 2026-11-28).
  const inText = node => !!node?.closest?.('#preview_txt');
  function filteredClass(original) {
    const classes = original.getAttribute('class');
    if (classes === null || inText(original.parentNode)) return classes;
    const tokens = classes.match(/[^\t\n\f\r ]+/g) || [];
    return tokens.some(token => /^(dblite|dbetter|sa-)/.test(token))
      ? tokens.filter(token => !/^(dblite|dbetter|sa-)/.test(token)).join(' ')
      : classes;
  }

  function syncAttribute(original, copy, name, namespace = null) {
    if (namespace) {
      const attr = original.getAttributeNodeNS(namespace, name);
      const current = copy.getAttributeNodeNS(namespace, name);
      if (!attr && current) copy.removeAttributeNS(namespace, name);
      else if (attr && (attr.name !== current?.name || attr.value !== current?.value)) {
        copy.setAttributeNS(namespace, attr.name, attr.value);
      }
    } else if (name === 'id' || name === 'data-db-id') {
      writeAttribute(copy, 'id', null);
      writeAttribute(copy, 'data-db-id', original.getAttribute('id') ?? original.getAttribute('data-db-id'));
    } else if (name === 'for' || name === 'data-db-for') {
      writeAttribute(copy, 'for', null);
      writeAttribute(copy, 'data-db-for', original.getAttribute('for') ?? original.getAttribute('data-db-for'));
    } else if (name === 'class') {
      writeAttribute(copy, name, filteredClass(original));
    } else {
      const value = /^(?:on|name$|autofocus$)/i.test(name) ? null : original.getAttribute(name);
      writeAttribute(copy, name, value);
    }
  }

  function isTextControl(node) {
    return node.localName === 'input' || node.localName === 'textarea';
  }

  function trackScroll(state, original) {
    const style = original.style;
    if (original.hasAttribute('data-overlayscrollbars-viewport') || original.localName === 'textarea'
        || (style && /\b(?:auto|scroll|overlay|hidden)\b/.test([style.overflow, style.overflowX, style.overflowY].join(' ')))) {
      if (!state.scrollPositions.has(original)) { state.scrollPositions.set(original, {}); queueScroll(state, original); }
    } else {
      state.scrollPositions.delete(original);
    }
  }

  // Scroll positions follow the originals' own scroll events, read once a frame after paint, never on the hover path (a hover's flush
  // used to read every scroller: ~3 ms a hover, trace 2026-11-28). A new scroller is read once; a copy not laid out yet tries again.
  function queueScroll(state, original) {
    state.scrollQueue.set(original, 8);
    if (!state.scrollFrame) state.scrollFrame = (window.requestAnimationFrame || setTimeout)(() => syncScroll(state));
  }

  function syncScroll(state, all = false) {
    if (!all) state.scrollFrame = 0;
    if (state !== active) return;
    const queue = all ? [...state.scrollPositions.keys()].map(original => [original, 8]) : [...state.scrollQueue];
    if (!all) state.scrollQueue.clear();
    for (const [original, tries] of queue) {
      const copy = state.copies.get(original), previous = state.scrollPositions.get(original);
      if (!copy || !previous) continue;
      let done = true;
      for (const axis of scrollAxes) {
        const value = original[axis];
        if (previous[axis] === value) continue; // the original has not moved: the copy keeps its own (preserved scrolling)
        if (copy[axis] !== value) copy[axis] = value;
        // Not yet laid out (or shorter than the original): try again next frame.
        if (copy[axis] === value) previous[axis] = value; else done = false;
      }
      if (!done && tries > 1) state.scrollQueue.set(original, tries - 1);
    }
    if (state.scrollQueue.size && !state.scrollFrame) state.scrollFrame = (window.requestAnimationFrame || setTimeout)(() => syncScroll(state));
  }

  // A pressable's visibility is read again only when it, or an element around it, changes class, style or hidden, when it is new, or
  // when the page's own classes or style sheets change (Spellspeed's rules hide some by DuelingBook's ids); not on every flush.
  function notePressable(state, original) {
    state.pressables.add(original);
    state.dirtyPress.add(original);
    for (let up = original.parentNode; up && up !== document; up = up.parentNode) {
      if (state.pressAround.has(up)) break;
      state.pressAround.add(up);
    }
  }

  function pressChanged(state, target) {
    if (state.pressables.has(target)) state.dirtyPress.add(target);
    if (!state.pressAround.has(target)) return;
    for (const original of state.pressables) if (target.contains(original)) state.dirtyPress.add(original);
  }

  function pair(state, original, copy) {
    state.copies.set(original, copy);
    state.originals.set(copy, original);
    state.nodes++;
  }

  function watchRoot(state, original) {
    const observer = new MutationObserver(records => enqueue(state, records, original));
    state.roots.set(original, observer);
    observer.observe(original, rootOptions);
  }

  function copyTree(state, original) {
    const existing = state.copies.get(original);
    if (existing) return existing;
    const copy = original.cloneNode(false);
    pair(state, original, copy);
    if (original.nodeType !== 1) return copy;
    for (const attr of original.attributes) syncAttribute(original, copy, attr.localName, attr.namespaceURI);
    if (isTextControl(original)) state.controls.add(original);
    // Buttons Spellspeed's own rules hide on DuelingBook's screen (Reset Deck in a deck-builder Solo): those rules name DuelingBook's ids,
    // which the copies don't carry, so the copy follows whether the original shows (user, 2026-11-28: a blank clickable spot in Solo).
    if (original.matches(pressable)) notePressable(state, original);
    trackScroll(state, original);
    for (const child of original.childNodes) {
      if (allowed(state, original, child)) copy.appendChild(copyTree(state, child));
    }
    // #field and #duel_content also hold DuelingBook's cards, whose tweens write styles every frame: their kept children are watched one
    // by one instead of the whole subtree (Codex review #8).
    if (original.parentNode === state.duel && !specialIds.has(original.id) || original.parentNode === state.content || state.specialParents.has(original.parentNode)) watchRoot(state, original);
    return copy;
  }

  function forgetTree(state, copy) {
    for (const child of copy.childNodes) forgetTree(state, child);
    const original = state.originals.get(copy);
    if (!original) return;
    state.copies.delete(original);
    state.originals.delete(copy);
    state.controls.delete(original);
    state.pressables.delete(original);
    state.dirtyPress.delete(original);
    state.scrollPositions.delete(original);
    state.scrollQueue.delete(original);
    const observer = state.roots.get(original);
    if (observer) {
      observer.disconnect();
      state.roots.delete(original);
    }
    state.nodes--;
  }

  function noteChild(changes, parent, child) {
    let children = changes.get(parent);
    if (!children) changes.set(parent, children = new Set());
    children.add(child);
  }

  function syncChildren(state, changes) {
    // Unpair removals first so a move between separate roots can be cloned at its destination.
    for (const [parent, children] of changes) {
      const parentCopy = state.copies.get(parent);
      if (!parentCopy) continue;
      for (const child of children) {
        const copy = state.copies.get(child);
        if (copy?.parentNode === parentCopy && (child.parentNode !== parent || !allowed(state, parent, child))) {
          forgetTree(state, copy);
          copy.remove();
        }
      }
    }

    for (const [parent, children] of changes) {
      const parentCopy = state.copies.get(parent);
      if (!parentCopy) continue;
      const present = [...children].filter(child => child.parentNode === parent && allowed(state, parent, child));
      // Process moved and new siblings right to left, using the final DOM order.
      present.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) ? 1 : -1);
      for (const child of present) {
        const copy = copyTree(state, child);
        let next = null;
        for (let sibling = child.nextSibling; sibling; sibling = sibling.nextSibling) {
          const siblingCopy = state.copies.get(sibling);
          if (siblingCopy?.parentNode === parentCopy) {
            next = siblingCopy;
            break;
          }
        }
        if (copy.parentNode !== parentCopy || copy.nextSibling !== next) parentCopy.insertBefore(copy, next);
      }
    }
  }

  function enqueue(state, records, root) {
    if (state !== active) return;
    for (const record of records) {
      const target = record.target;
      if (record.type === 'childList') {
        if (target === root && state.specialParents.has(target)) continue;
        if (!state.copies.has(target)) continue;
        const removed = Array.prototype.some.call(record.removedNodes, node => state.copies.has(node));
        if (!removed && !Array.prototype.some.call(record.addedNodes, node =>
          node.parentNode === target && allowed(state, target, node))) continue;
      } else if (!state.copies.has(target)) {
        // Only a denied root whose class or ID now makes it eligible can enter the mirror.
        if (record.type !== 'attributes' || !/^(id|class)$/.test(record.attributeName)
            || !state.copies.has(target.parentNode) || !allowed(state, target.parentNode, target)) continue;
      }
      state.pending.push(record);
    }
    if (state.pending.length && !state.scheduled) {
      state.scheduled = true;
      queueMicrotask(() => {
        if (state === active && state.scheduled) flush();
      });
    }
  }

  function flush() {
    const state = active;
    if (!state) return;
    enqueue(state, state.structure.takeRecords());
    for (const [root, observer] of state.roots) enqueue(state, observer.takeRecords(), root);
    const records = state.pending;
    state.pending = [];
    state.scheduled = false;
    state.records += records.length;

    const children = new Map();
    for (const record of records) {
      const { target, type, attributeName } = record;
      if (type === 'childList') {
        for (const node of record.removedNodes) {
          if (state.copies.has(node)) noteChild(children, target, node);
        }
        for (const node of record.addedNodes) {
          if (node.parentNode === target && allowed(state, target, node)) noteChild(children, target, node);
        }
      } else if (type === 'attributes' && target !== state.duel && /^(id|class)$/.test(attributeName)) {
        const parent = target.parentNode;
        if (parent !== state.content && state.copies.has(parent)
            && state.copies.has(target) !== allowed(state, parent, target)) noteChild(children, parent, target);
        if (attributeName === 'id') {
          const copy = state.copies.get(target);
          const previousId = copy?.getAttribute('data-db-id');
          if (copy && target.id !== previousId && (specialIds.has(target.id) || specialIds.has(previousId))) {
            for (const node of target.childNodes) noteChild(children, target, node);
          }
        }
      }
    }
    syncChildren(state, children);
    if (state.controls.size) queueMicrotask(syncControls);
    for (const record of records) {
      const { target, type, attributeName, attributeNamespace } = record;
      const copy = state.copies.get(target);
      if (!copy) continue;
      if (type === 'characterData' && copy.data !== target.data) copy.data = target.data;
      if (type !== 'attributes') continue;
      if (target === state.duel && attributeName !== 'class') continue;
      syncAttribute(target, copy, attributeName, attributeNamespace);
      if (attributeName === 'style' || attributeName === 'data-overlayscrollbars-viewport') trackScroll(state, target);
      if (attributeName === 'style' || attributeName === 'class' || attributeName === 'hidden') pressChanged(state, target);
    }
    if (state.dirtyPress.size) queueMicrotask(() => refresh(false));
  }

  function syncValue(from, to) {
    if (to.type === 'file') return;
    const value = from.value;
    if (to.value !== value) to.value = value;
  }

  // Text fields and checkboxes: their values change without a mutation (typing), and reading them costs no layout.
  function syncControls() {
    const state = active;
    if (!state) return;
    const focused = document.activeElement;
    for (const original of state.controls) {
      const copy = state.copies.get(original);
      if (copy !== focused) syncValue(original, copy);
      if (original.localName === 'input' && copy.checked !== original.checked) copy.checked = original.checked;
    }
  }

  // refresh(): everything; refresh() from a flush: only the pressables whose visibility may have changed (see notePressable).
  function refresh(all = true) {
    const state = active;
    if (!state) return;
    syncControls();
    if (all === true) for (const original of state.pressables) state.dirtyPress.add(original);
    if (state.dirtyPress.size) {
      // All reads first, then the writes (no layout between them; Codex review #9).
      const flips = [];
      for (const original of state.dirtyPress) {
        const copy = state.copies.get(original);
        if (!copy) continue;
        const off = getComputedStyle(original).display === 'none';
        if (copy.hasAttribute('data-dbm-off') !== off) flips.push([copy, off]);
      }
      state.dirtyPress.clear();
      for (const [copy, off] of flips) copy.toggleAttribute('data-dbm-off', off);
    }
    if (all === true) syncScroll(state, true);
  }

  function mirrorAncestor(state, node) {
    for (let current = node; current; current = current.parentNode) {
      if (state.originals.has(current)) return current;
    }
  }

  function originalOf(node) {
    return active?.originals.get(mirrorAncestor(active, node));
  }

  function copyOf(node) {
    return active?.copies.get(node);
  }

  function dispatch(state, original, sourceEvent, event) {
    state.forwarded++;
    // Marked, so Spellspeed's own window listeners take the player's key or click once, not again from the copy (Codex review #3).
    try { Object.defineProperty(event, 'dbliteForwarded', { value: true }); } catch {}
    if (!original.dispatchEvent(event)) sourceEvent.preventDefault();
  }

  function mappedPoint(event, copy, original) {
    const from = copy.getBoundingClientRect();
    const to = original.getBoundingClientRect();
    if (!to.width || !to.height) return { clientX: 0, clientY: 0 };
    if (!from.width || !from.height) return { clientX: to.left + to.width / 2, clientY: to.top + to.height / 2 };
    return {
      clientX: to.left + (event.clientX - from.left) / from.width * to.width,
      clientY: to.top + (event.clientY - from.top) / from.height * to.height
    };
  }

  function forwardMouse(state, event, copy, original) {
    const init = {
      bubbles: event.bubbles, cancelable: event.cancelable, composed: event.composed,
      view: window, detail: event.detail, button: event.button, buttons: event.buttons,
      ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, altKey: event.altKey, metaKey: event.metaKey,
      relatedTarget: originalOf(event.relatedTarget) || null,
      ...mappedPoint(event, copy, original)
    };
    if (event.type === 'wheel') {
      Object.assign(init, { deltaX: event.deltaX, deltaY: event.deltaY, deltaZ: event.deltaZ, deltaMode: event.deltaMode });
    }
    if (event.type.startsWith('pointer')) {
      for (const key of ['pointerId', 'width', 'height', 'pressure', 'tangentialPressure',
        'tiltX', 'tiltY', 'twist', 'pointerType', 'isPrimary']) init[key] = event[key];
    }
    dispatch(state, original, event, new event.constructor(event.type, init));
    if (event.type === 'mouseover' || event.type === 'mouseout') {
      const type = event.type === 'mouseover' ? 'mouseenter' : 'mouseleave';
      const hover = new event.constructor(type, { ...init, bubbles: false, cancelable: false });
      dispatch(state, original, event, hover);
    }
  }

  function forwardKey(state, event, copy, original) {
    if (!isTextControl(copy) || copy.type === 'checkbox') return;
    if (event.type === 'input') {
      syncValue(copy, original);
      dispatch(state, original, event, new Event('input', { bubbles: true }));
      return;
    }
    const enter = event.key === 'Enter' || event.keyCode === 13;
    if (enter && event.type === 'keydown') syncValue(copy, original);
    const copyValue = copy.value;
    const originalValue = original.value;
    const forwarded = new KeyboardEvent(event.type, {
      key: event.key, code: event.code, repeat: event.repeat, location: event.location,
      ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, altKey: event.altKey, metaKey: event.metaKey,
      bubbles: event.bubbles, cancelable: event.cancelable, composed: event.composed
    });
    for (const key of ['keyCode', 'which', 'charCode']) {
      Object.defineProperty(forwarded, key, { value: event[key] });
    }
    // DuelingBook sends its chat and Life Points on Enter by the focused element (Codex review #1): the original has the focus for that moment.
    if (enter && event.type === 'keydown' && typeof original.focus === 'function') {
      original.focus({ preventScroll: true });
      try { dispatch(state, original, event, forwarded); } finally { copy.focus({ preventScroll: true }); }
    } else dispatch(state, original, event, forwarded);
    if (enter) queueMicrotask(() => {
      if (state !== active) return;
      // Enter can clear the chat without a mutation. Preserve any newer edit in the focused copy.
      if (state.copies.get(original) === copy && document.activeElement === copy
          && copy.value === copyValue && original.value !== originalValue) syncValue(original, copy);
      refresh();
    });
  }

  function listen(state, add) {
    const method = add ? 'addEventListener' : 'removeEventListener';
    for (const type of mouseEvents) state.host[method](type, state.onMouse, { capture: true, passive: false });
    for (const type of keyEvents) state.host[method](type, state.onKey, true);
    document[method]('scroll', state.onScroll, { capture: true, passive: true });
  }

  function start(host, options = {}) {
    if (active) {
      if (active.host !== host) {
        listen(active, false);
        active.host = host;
        active.skip = options.skip;
        host.appendChild(active.stage);
        listen(active, true);
      }
      return active.stage;
    }

    const content = document.getElementById('content');
    const duel = document.getElementById('duel');
    if (!content || !duel) return null;
    const stage = document.createElement('div');
    stage.className = 'dbm-stage';
    stage.dataset.dbId = 'content';
    Object.assign(stage.style, { left: '0px', top: '0px', width: '1024px', height: '640px', transformOrigin: '0 0' });
    // DuelingBook's own #content rule sets position:relative !important.
    stage.style.setProperty('position', 'absolute', 'important');
    const duelCopy = document.createElement('div');
    duelCopy.dataset.dbId = 'duel';
    writeAttribute(duelCopy, 'class', filteredClass(duel));

    const state = {
      host, stage, content, duel, skip: options.skip,
      copies: new WeakMap(), originals: new WeakMap(), roots: new Map(), specialParents: new WeakSet(),
      controls: new Set(), pressables: new Set(), scrollPositions: new Map(), pending: [], scheduled: false,
      dirtyPress: new Set(), pressAround: new WeakSet(), scrollQueue: new Map(), scrollFrame: 0,
      nodes: 0, records: 0, forwarded: 0
    };
    active = state;
    pair(state, content, stage);
    pair(state, duel, duelCopy);
    state.structure = new MutationObserver(records => enqueue(state, records));
    state.structure.observe(duel, { attributes: true, attributeFilter: ['class'], childList: true });
    for (const child of duel.children) {
      if (specialIds.has(child.id)) {
        state.specialParents.add(child);
        // Their own attributes too: DuelingBook's initTPStart sets #field to pointer-events none for the first-or-second choice and the duel
        // sets it back to auto; a copy left at none kept the
        // die, coin, token, Life Points and the rest under it unclickable (two-account test, 2026-11-29).
        state.structure.observe(child, { childList: true, attributes: true });
      }
    }
    for (const child of duel.children) {
      if (allowed(state, duel, child)) duelCopy.appendChild(copyTree(state, child));
    }
    for (const child of content.children) {
      if (child === duel) stage.appendChild(duelCopy);
      else if (contentIds.has(child.id) && allowed(state, content, child)) stage.appendChild(copyTree(state, child));
    }
    if (!duelCopy.parentNode) stage.appendChild(duelCopy);

    state.onMouse = event => {
      const copy = mirrorAncestor(state, event.target);
      if (copy && !state.skip?.(event)) forwardMouse(state, event, copy, state.originals.get(copy));
    };
    state.onKey = event => {
      const original = state.originals.get(event.target);
      if (original && !state.skip?.(event)) forwardKey(state, event, event.target, original);
    };
    state.style = document.createElement('style');
    state.style.id = 'dblite-db-mirror';
    const restyle = () => { state.restyling = 0; const text = `${css()}\n[data-dbm-off]{display:none!important}`; if (state.style.textContent !== text) state.style.textContent = text; };
    restyle();
    document.head.appendChild(state.style);
    // DBuddy switches its theme live (its style#dbte-… elements come, go or change): our copies follow, once a frame at most.
    const dbuddy = node => /^dbte-/.test((node?.nodeType === 1 ? node : node?.parentNode)?.id || '');
    state.headWatch = new MutationObserver(records => {
      if (state.restyling || !records.some(r => dbuddy(r.target) || [...r.addedNodes, ...r.removedNodes].some(dbuddy))) return;
      state.restyling = (window.requestAnimationFrame || setTimeout)(restyle);
    });
    state.headWatch.observe(document.head, { childList: true, subtree: true, characterData: true });
    // The page's classes and style sheets decide some pressables' visibility: when they change, all are read again, once a frame at most.
    state.pageWatch = new MutationObserver(() => {
      if (state.pageFrame) return;
      state.pageFrame = (window.requestAnimationFrame || setTimeout)(() => { state.pageFrame = 0; if (state === active) { for (const o of state.pressables) state.dirtyPress.add(o); refresh(false); } });
    });
    state.pageWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    // The body's and #content's classes too (audit A #12: a body class hid Quit, its copy stayed pressable).
    for (const node of [document.body, content]) if (node) state.pageWatch.observe(node, { attributes: true, attributeFilter: ['class'] });
    state.pageWatch.observe(document.head, { childList: true, subtree: true, characterData: true });
    state.onScroll = event => { if (state.scrollPositions.has(event.target)) queueScroll(state, event.target); };
    host.appendChild(stage);
    listen(state, true);
    refresh();
    return stage;
  }

  function stop() {
    const state = active;
    if (!state) return;
    active = undefined;
    state.structure.disconnect();
    state.headWatch?.disconnect(); if (state.restyling) window.cancelAnimationFrame?.(state.restyling);
    state.pageWatch?.disconnect();
    for (const frame of [state.pageFrame, state.scrollFrame]) if (frame) (window.cancelAnimationFrame || clearTimeout)(frame);
    for (const observer of state.roots.values()) observer.disconnect();
    listen(state, false);
    state.stage.remove();
    state.style.remove();
  }

  function place(x, y, k) {
    if (!active) return;
    // Scaled with zoom, not a transform: a transform would make the copies one layer, and DuelingBook's later parts (Choose Zones,
    // buttons, Life Points, avatars) paint over its cards, so the look lifts them over ours (db-layout.js). A zoomed element's own
    // left and top are in its zoomed units.
    const style = active.stage.style, zoom = String(k), left = x / k + 'px', top = y / k + 'px';
    if (style.zoom !== zoom) style.zoom = zoom;
    if (style.left !== left) style.left = left;
    if (style.top !== top) style.top = top;
  }

  function stats() {
    return active
      ? { nodes: active.nodes, roots: active.roots.size, records: active.records, forwarded: active.forwarded }
      : { nodes: 0, roots: 0, records: 0, forwarded: 0 };
  }

  window.DBLiteDbMirror = { start, stop, place, refresh, flush, css, rewriteSelector, originalOf, copyOf, stats };
})();
