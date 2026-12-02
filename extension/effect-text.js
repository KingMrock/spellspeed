/* Spellspeed, GPL-3.0-only. Shows a card's text with its effects apart (SpellspeedEffects reads them).
 * The printed words stay as they are, in the same order in the page: effects are only wrapped, numbered with CSS and,
 * in the OCG-style layout, moved on screen with CSS order (limits first). Links, searches and copying keep working.
 */
(root => {
  'use strict';
  const PALETTE = ['#4fa3ff', '#f2a33a', '#5cc46b', '#d47be8', '#f0706a', '#39c2c0'];
  const colourOf = n => PALETTE[(n - 1) % PALETTE.length];
  const numberOf = mark => { const n = mark.charCodeAt(0) - 0x245f; return n >= 1 && n <= 20 ? n : 1; };
  // Summoning conditions, limits on Summoning the card, and an Extra Deck monster's materials.
  const summoning = (note, card, first) => /^(?:this card )?(?:cannot be (?:Normal|Special|Flip|Tribute|Pendulum|Fusion|Synchro|Xyz|Link) Summoned|must (?:first )?be\b.*?Summoned|can only be (?:Special|\w+) Summoned)/i.test(note)
    || /^you can only (?:Special|Link|Fusion|Synchro|Xyz|Ritual|Pendulum) Summon\b/i.test(note)
    || first && /Fusion|Synchro|Xyz|Link/.test(card.monster_color || '') && !/^you can|once per/i.test(note);
  const circled = n => n <= 20 ? String.fromCharCode(0x245f + n) : `(${n})`;
  const plain = s => s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  const squeeze = s => plain(String(s || '')).replace(/\s+/g, '');
  const OWN = '.dblite-preview-more,.dblite-preview-lab';

  function blocks(text) {
    return [...text.querySelectorAll(':scope > span,.os-viewport > span,.os_viewport > span,.os-content > span,[data-overlayscrollbars-viewport] > span')].filter(node => !node.matches(OWN));
  }
  function clear(text) {
    for (const block of blocks(text)) {
      if (!block.dataset.fx) continue;
      block.querySelectorAll('.dblite-fx-said').forEach(node => node.remove());
      for (const node of block.querySelectorAll('.dblite-fx,.dblite-fx-gap,.dblite-fx-rest,.dblite-fx-printed,.dblite-fx-part,.dblite-fx-bullet')) node.replaceWith(...node.childNodes);
      for (const node of block.querySelectorAll('b')) node.style.order = '';
      block.normalize(); delete block.dataset.fx; block.classList.remove('dblite-fx-block', 'dblite-fx-ocg', 'dblite-fx-color');
    }
  }
  // Where each effect and each limit or summoning sentence stands in the squeezed text: [from, to), never overlapping.
  function segments(hay, split) {
    const found = [], free = (from, to) => found.every(s => to <= s.from || from >= s.to);
    const place = (needle, start, extra) => {
      if (!needle) return -1;
      for (let at = hay.indexOf(needle, start); at >= 0; at = hay.indexOf(needle, at + 1)) {
        if (!free(at, at + needle.length)) continue;
        found.push({ from: at, to: at + needle.length, ...extra });
        return at + needle.length;
      }
      return -1;
    };
    for (const [list, key, textOf] of [[split.effects, 'effect', e => e.text], [split.notes, 'note', n => n]]) {
      let cursor = 0;
      for (const item of list) { const end = place(squeeze(textOf(item)), cursor, { [key]: item }); if (end >= 0) cursor = end; }
    }
    return found.sort((a, b) => a.from - b.from);
  }
  // OCG wording of a standard once-per-turn sentence, naming the effects by number; '' keeps the printed sentence.
  function limitLine(note, numbers, name) {
    const text = plain(note).replace(/\s+/g, ' ').trim(), own = `of "${plain(name)}" `, at = text.indexOf(own);
    const head = /^You can only use (.+) $/.exec(text.slice(0, Math.max(at, 0))), tail = text.slice(at + own.length).replace(/\.$/, '');
    if (!numbers || at < 0 || !head) return '';
    const list = (numbers.length > 1 ? 'effects ' : 'effect ') + [...numbers].join(' and ');
    if (/^1 of /.test(head[1])) return numbers.length > 1 && tail === 'per turn, and only once that turn' ? `You can only use 1 of effects ${[...numbers].join(' or ')} of this card’s name per turn, and only once that turn.` : '';
    if (!/^once per (?:turn|Duel)$/.test(tail)) return '';
    return `You can only use ${numbers.length > 1 ? `each of ${list}` : list} of this card’s name ${tail}.`;
  }
  // Words of ours, drawn with CSS so the page's text stays the printed one; each effect number has its effect's colour.
  function said(doc, line) {
    const box = doc.createElement('span'); box.className = 'dblite-fx-said';
    for (const part of line.split(/([①-⑳])/u)) if (part) {
      const bit = doc.createElement('span'); bit.dataset.t = part; box.append(bit);
      if (/^[①-⑳]$/u.test(part)) { bit.className = 'dblite-fx-ref'; bit.style.setProperty('--fx', colourOf(numberOf(part))); }
    }
    return box;
  }
  function wrap(doc, chars, segment, number, line, summon) {
    const first = chars[segment.from], last = chars[segment.to - 1], block = first.block, range = doc.createRange();
    if (last.block !== block) return;
    const edge = node => { while (node.parentNode !== block) node = node.parentNode; return node; };
    if (first.node.parentNode === block) range.setStart(first.node, first.at); else range.setStartBefore(edge(first.node));
    if (last.node.parentNode === block) range.setEnd(last.node, last.at + 1); else range.setEndAfter(edge(last.node));
    const node = doc.createElement('span');
    node.className = segment.effect ? 'dblite-fx dblite-fx-effect' : 'dblite-fx dblite-fx-note';
    if (summon) node.classList.add('dblite-fx-summon');
    if (segment.effect) node.dataset.n = number;
    if (segment.effect) node.style.setProperty('--fx', colourOf(segment.effect.n));
    node.append(range.extractContents()); range.insertNode(node);
    if (segment.effect?.options) wrapParts(doc, node, segment.effect.options);
    if (line) {
      const printed = doc.createElement('span'); printed.className = 'dblite-fx-printed';
      node.dataset.line = line; node.title = segment.note; printed.append(...node.childNodes); node.append(said(doc, line), printed);
    } else if (segment.note && number) { node.dataset.about = number; node.prepend(said(doc, `${number.length > 1 ? 'Effects' : 'Effect'} ${[...number].join(' and ')} · `)); }
  }
  // The choices, cases or granted effects printed inside one effect: each on its own line, with a letter (A, B…) for the
  // printed ●, which stays in the page.
  function wrapParts(doc, node, options) {
    const chars = [], walker = doc.createTreeWalker(node, 4);
    for (let at = walker.nextNode(); at; at = walker.nextNode()) for (let i = 0; i < at.data.length; i++) if (!/\s/.test(at.data[i])) chars.push({ c: at.data[i], node: at, at: i });
    const hay = plain(chars.map(x => x.c).join('')), found = [];
    let cursor = 0;
    for (const option of options) {
      const needle = squeeze(option.text), at = hay.indexOf(needle, cursor);
      if (at < 0) continue;
      found.push({ option, from: at, to: at + needle.length }); cursor = at + needle.length;
    }
    const edge = inner => { while (inner.parentNode !== node) inner = inner.parentNode; return inner; };
    for (const { option, from, to } of found.reverse()) {
      const first = chars[from], last = chars[to - 1], range = doc.createRange();
      if (first.node.parentNode === node) range.setStart(first.node, first.at); else range.setStartBefore(edge(first.node));
      if (last.node.parentNode === node) range.setEnd(last.node, last.at + 1); else range.setEndAfter(edge(last.node));
      const part = doc.createElement('span'); part.className = 'dblite-fx-part'; part.dataset.n = option.key;
      part.append(range.extractContents()); range.insertNode(part);
      const start = part.firstChild;
      if (start?.nodeType === 3 && /^●\s*/.test(start.data)) {
        const dot = doc.createElement('span'); dot.className = 'dblite-fx-bullet'; start.splitText(/^●\s*/.exec(start.data)[0].length); start.before(dot); dot.append(start);
      }
    }
    // The line breaks around the parts are hidden: each part is a line of its own.
    for (const child of [...node.childNodes]) if (blank(child) && [child.previousSibling, child.nextSibling].some(n => n?.classList?.contains('dblite-fx-part') || n?.classList?.contains('dblite-fx-gap'))) {
      const gap = doc.createElement('span'); gap.className = 'dblite-fx-gap'; child.replaceWith(gap); gap.append(child);
    }
  }
  const blank = node => node.nodeName === 'BR' || node.nodeType === 3 && !node.data.trim();
  function tidy(doc, block) {
    // Text the splitter leaves over keeps its place as a line of its own, with the links inside it. Line breaks and
    // spaces between the pieces are hidden, not removed.
    let run = [];
    const flush = () => {
      if (!run.length) return;
      const box = doc.createElement('span'); box.className = run.every(blank) ? 'dblite-fx-gap' : 'dblite-fx-rest';
      run[0].before(box); box.append(...run); run = [];
    };
    for (const child of [...block.childNodes]) if (child.nodeType === 1 && child.matches('.dblite-fx,b')) flush(); else run.push(child);
    flush();
    for (const rest of block.querySelectorAll('.dblite-fx-rest')) for (const end of [rest.firstChild, rest.lastChild]) {
      if (!end || end.nodeName !== 'BR') continue;
      const gap = doc.createElement('span'); gap.className = 'dblite-fx-gap'; end.replaceWith(gap); gap.append(end);
    }
    let seen = false;
    for (const child of block.children) if (child.matches('.dblite-fx')) seen = true; else if (child.nodeName === 'B') child.style.order = seen ? 3 : 0;
  }
  // options: { on, ocg, color }; card: the card's printed data.
  function apply(text, card, options) {
    if (!text) return false;
    const key = options.on && card?.name ? [card.name, options.ocg ? 1 : 0, options.color ? 1 : 0].join('|') : '';
    const own = blocks(text), shown = own.filter(block => block.dataset.fx);
    if (key && shown.length && shown.every(block => block.dataset.fx === key)) return true;
    if (shown.length) clear(text);
    if (!key || !root.SpellspeedEffects) return false;
    const doc = text.ownerDocument, split = root.SpellspeedEffects.split(card), chars = [];
    for (const block of own) {
      const walker = doc.createTreeWalker(block, 4);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) for (let at = 0; at < node.data.length; at++) if (!/\s/.test(node.data[at])) chars.push({ c: node.data[at], node, at, block });
    }
    const list = segments(plain(chars.map(x => x.c).join('')), split);
    if (!list.some(s => s.effect)) return false;
    // A limit says which effects it is about; a card with one effect needs no number on its limit. Two identical limits
    // (a Pendulum and a Monster Effect "this effect") each number their own half.
    const about = (note, block) => split.effects
      .filter(e => e.opt && squeeze(e.opt.text) === squeeze(note) && list.some(s => s.effect === e && chars[s.from].block === block)).map(e => circled(e.n)).join('');
    const touched = new Set(list.map(s => chars[s.from].block));
    for (const segment of list.slice().reverse()) {
      const number = segment.effect ? circled(segment.effect.n) : about(segment.note, chars[segment.from].block);
      wrap(doc, chars, segment, segment.effect || split.effects.length > 1 ? number : '', options.ocg && segment.note ? limitLine(segment.note, number, card.name) : '',
        !!segment.note && summoning(segment.note, card, segment.note === split.notes[0]));
    }
    for (const block of touched) {
      tidy(doc, block); block.dataset.fx = key;
      block.classList.add('dblite-fx-block'); block.classList.toggle('dblite-fx-ocg', !!options.ocg); block.classList.toggle('dblite-fx-color', !!options.color);
    }
    return true;
  }
  const CSS = `
    #preview_txt .dblite-fx-gap{display:none}
    #preview_txt .dblite-fx-rest{display:block}
    #preview_txt .dblite-fx{display:block;position:relative;margin:4px 0 0;padding:1px 0 1px 5px;border-left:2px solid color-mix(in srgb,currentColor 30%,transparent)}
    #preview_txt .dblite-fx-effect{padding-left:calc(5px + 1.35em);border-left-color:color-mix(in srgb,currentColor 55%,transparent)}
    #preview_txt .dblite-fx-effect::before{content:attr(data-n);position:absolute;left:4px;font-weight:700}
    #preview_txt .dblite-fx-bullet{display:none}
    #preview_txt .dblite-fx-part{display:block;position:relative;margin:2px 0 0;padding:0 0 0 1.25em}
    #preview_txt .dblite-fx-part::before{content:attr(data-n);position:absolute;left:0;font-weight:700;font-size:.9em}
    #preview_txt .dblite-fx-color .dblite-fx-part::before{color:color-mix(in srgb,var(--fx) 80%,currentColor)}
    #preview_txt .dblite-fx-note{font-size:.93em;border-left-style:dotted;color:color-mix(in srgb,currentColor 78%,transparent)}
    #preview_txt .dblite-fx-said>span::before{content:attr(data-t)}#preview_txt .dblite-fx-said>.dblite-fx-ref{font-weight:700;color:var(--ssp-text,inherit)}
    #preview_txt .dblite-fx-note[data-line]>.dblite-fx-printed{display:none}
    #preview_txt .dblite-fx .dblite-card-ref{color:inherit}
    #preview_txt .dblite-fx-color .dblite-fx-effect{border-left-color:var(--fx);color:color-mix(in srgb,var(--fx) 26%,currentColor)}
    #preview_txt .dblite-fx-color .dblite-fx-effect::before{color:color-mix(in srgb,var(--fx) 80%,currentColor)}
    #preview_txt .dblite-fx-color .dblite-fx-said>.dblite-fx-ref{color:color-mix(in srgb,var(--fx) 80%,currentColor)}
    #preview_txt .dblite-fx-color .dblite-fx-summon{--fx:#e6d62e;border-left:2px solid var(--fx);color:color-mix(in srgb,var(--fx) 34%,currentColor)}
    html #preview_txt span.dblite-fx-block.dblite-fx-ocg{display:flex!important;flex-direction:column}
    #preview_txt .dblite-fx-ocg>:is(.dblite-fx-effect,.dblite-fx-rest){order:2}
    #preview_txt .dblite-fx-ocg>.dblite-fx-note{order:1}
    #preview_txt .dblite-fx-block>b{display:block}#preview_txt .dblite-fx-block>.dblite-fx~b{margin-top:8px}
  `;
  if (root.document?.head) { const style = root.document.createElement('style'); style.id = 'dblite-effect-text-style'; style.textContent = CSS; root.document.head.append(style); }
  root.SpellspeedEffectText = { apply, clear, colourOf };
})(typeof window === 'undefined' ? globalThis : window);
