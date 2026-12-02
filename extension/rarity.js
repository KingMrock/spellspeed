// Card finishes: Spellspeed's own way of dressing a card (user, 2026-11-27), shared by the duel view (space.js) and the Deck
// Constructor's preview (constructor.js). A finish is three parts, mixed and matched: the Art (plain, foil, prismatic, pale), the Card
// (plain, full-card foil, textured) and the Title (white as printed, gold, silver, rainbow); five presets of our own name the usual
// mixes. Its look is CSS on a card element and its face; the full-card foil's borders are drawn here once and kept as a local blob.
// Nothing here is sent anywhere. The real Yu-Gi-Oh! rarities stored by earlier builds are read as the closest finish (FROM_RARITY).
// Design: docs/spellspeed-themes.md, *Card finishes*.
(() => {
  'use strict';
  if (window.DBLiteRarity) return;
  const PARTS = {
    art: { plain: 'Plain', foil: 'Foil', prismatic: 'Prismatic', pale: 'Pale' },
    card: { plain: 'Plain', full: 'Full foil', textured: 'Textured' },
    title: { white: 'White', gold: 'Gold', silver: 'Silver', rainbow: 'Rainbow' },
  };
  const PLAIN = { art: 'plain', card: 'plain', title: 'white' };
  // The presets, in their order in the pickers: [art, card, title].
  const PRESETS = { plain: ['plain', 'plain', 'white'], shine: ['foil', 'plain', 'silver'], gilded: ['plain', 'full', 'gold'], prism: ['prismatic', 'plain', 'rainbow'], phantom: ['pale', 'plain', 'silver'] };
  const PRESET_NAMES = { plain: 'Plain', shine: 'Shine', gilded: 'Gilded', prism: 'Prism', phantom: 'Phantom' };
  // What earlier builds stored: the real rarities (2026-11-26) and, before them, the night's own finishes and older aliases. Read
  // only, as the finish closest to the look each had; never written again.
  const LEGACY = { plain: 'common', off: 'common', mixed: 'common', foil: 'super', etched: 'ultimate', frost: 'ghost', galaxy: 'starlight', neon: 'common', ink: 'common', collectors: 'collector', quarter: 'secret', platinum: 'gold', holo: 'super', prism: 'prismatic' };
  const FROM_RARITY = { common: 'plain', rare: 'plain.plain.silver', super: 'foil.plain.white', ultra: 'foil.plain.gold', secret: 'prism', prismatic: 'prism', ghost: 'phantom', gold: 'gilded', starlight: 'plain.textured.rainbow', ultimate: 'plain.textured.white', collector: 'shine' };
  const key3 = (art, card, title) => `${art}.${card}.${title}`;
  const PRESET_OF = new Map(Object.entries(PRESETS).map(([id, p]) => [key3(...p), id]));
  // The one reading of a stored or chosen value: a preset's id, or "art.card.title" for a mix no preset names; null for anything else.
  // A bare word is a preset or an earlier build's id (old ones first: "foil", "gold", "prism" meant rarities); parts only count as a
  // whole three-part value. Idempotent: what it gives, it gives back.
  function finishId(value) {
    if (typeof value !== 'string' || value.length > 40) return null;
    if (Object.hasOwn(PRESETS, value) && !Object.hasOwn(FROM_RARITY, value) && !Object.hasOwn(LEGACY, value)) return value;
    const old = Object.hasOwn(LEGACY, value) ? LEGACY[value] : value;
    if (Object.hasOwn(FROM_RARITY, old)) return FROM_RARITY[old];
    if (Object.hasOwn(PRESETS, value)) return value;
    const p = value.split('.');
    if (p.length !== 3 || !Object.hasOwn(PARTS.art, p[0]) || !Object.hasOwn(PARTS.card, p[1]) || !Object.hasOwn(PARTS.title, p[2])) return null;
    return PRESET_OF.get(value) || value;
  }
  function parts(id) {
    const f = finishId(id);
    if (!f) return { ...PLAIN };
    const [art, card, title] = Object.hasOwn(PRESETS, f) ? PRESETS[f] : f.split('.');
    return { art, card, title };
  }
  const compose = ({ art = 'plain', card = 'plain', title = 'white' } = {}) => finishId(key3(art, card, title));
  const isPlain = id => { const p = parts(id); return p.art === 'plain' && p.card === 'plain' && p.title === 'white'; };
  // Its name in the pickers: a preset's own, else Custom; `describe` says what a mix is made of.
  const label = id => { const f = finishId(id); return f && Object.hasOwn(PRESET_NAMES, f) ? PRESET_NAMES[f] : f ? 'Custom' : 'Plain'; };
  function describe(id) {
    const p = parts(id), out = [];
    if (p.art !== 'plain') out.push(`${PARTS.art[p.art]} art`);
    if (p.card !== 'plain') out.push(`${PARTS.card[p.card]} card`);
    if (p.title !== 'white') out.push(`${PARTS.title[p.title]} title`);
    return out.join(' · ') || 'As printed';
  }
  // A representative colour, for small marks elsewhere (the Deck Constructor's pips).
  const PRESET_COLOURS = { plain: '#9aa3b2', shine: '#8fd3ff', gilded: '#e0a93c', prism: '#b48cff', phantom: '#cfeffa' };
  const PART_COLOURS = { title: { gold: '#e3b341', silver: '#c9d1dc', rainbow: '#ff8fd6' }, card: { full: '#e0a93c', textured: '#c39bff' }, art: { foil: '#7fd0ff', prismatic: '#b48cff', pale: '#cfeffa' } };
  function colour(id) {
    const f = finishId(id); if (!f) return PRESET_COLOURS.plain;
    if (Object.hasOwn(PRESET_COLOURS, f)) return PRESET_COLOURS[f];
    const p = parts(f); return PART_COLOURS.title[p.title] || PART_COLOURS.card[p.card] || PART_COLOURS.art[p.art] || PRESET_COLOURS.plain;
  }
  const presets = () => Object.keys(PRESETS).map(id => ({ id, label: PRESET_NAMES[id], colour: PRESET_COLOURS[id] }));
  // In the duel view (.dblite-own) and on any element of class sp-rare-stage (the Deck Constructor's preview); also on a card's
  // stand-in of class sp-rare-card (the duel view's dragged copy and flying cards, children of the page: trial 2, 2026-11-28, a finish was
  // lost while a card moved). The Art lies on the face's ::before (in the art window), the Card on a layer of its own over the face
  // (.sp-sheet), the Title on the printed name. Same specificity as before (:is takes its most specific choice).
  const C = ':is(:is(.dblite-own,.sp-rare-stage) .od-card,.sp-rare-card)';
  const CSS = `
  ${C}[data-rare]{--sp-light-pos:calc(var(--mx,var(--sp-light-x,35%)) * .7 + var(--sp-light-x,35%) * .3) calc(var(--my,var(--sp-light-y,30%)) * .7 + var(--sp-light-y,30%) * .3);--sp-rim-width:1px;--sp-px:max(1px,calc(var(--cw,80px) / 70))}
  :is(.dblite-own,.sp-rare-stage) :is(.od-hand,.od-opphand)>.od-card[data-rare]{--sp-px:max(1px,calc(var(--hw,80px) / 70))}
  .dblite-own[data-space] .od-cell>.od-card[data-rare]{--sp-rim-width:3px;--sp-px:max(3px,calc(var(--cw,80px) * 3 / 70))}
  ${C}[data-rare]>:is(.face,.art)::before{content:"";position:absolute;pointer-events:none;z-index:1;inset:var(--sp-inset,0);border-radius:inherit;background:var(--sp-plate,none);background-size:var(--sp-grain,240% 240%);background-position:var(--sp-light-pos);mix-blend-mode:var(--sp-blend,screen);box-shadow:var(--sp-finish-edge,none)}
  ${C}[data-rare]>:is(.face,.art)::after{content:"";position:absolute;inset:0;z-index:1;border-radius:inherit;pointer-events:none;box-shadow:var(--sp-rim,none)}
  /* Each part readable at 70 px (docs/spellspeed-polish-round.md #10), subtle and physical: its texture fine (1-2 px lines, 3-6 px
     cells) and faint at rest, brought out where the light falls (pointer and camera), with no loop of its own. The art window:
     x .119 y .182 w .762 h .522. */
  ${C}[data-rare]{--sp-spectrum:linear-gradient(115deg,#ff5f6d,#ffc371 17%,#f9f871 30%,#6bffb8 45%,#5ac8fa 60%,#8f7bff 75%,#ff6ad5 90%,#ff5f6d)}
  /* Art, foil: the artwork in holofoil, its colours where the light falls. */
  ${C}[data-sp-art=foil]{--sp-inset:var(--sp-art,18.2% 11.9% 29.6%);--sp-grain:240% 240%;--sp-plate:linear-gradient(115deg,#ff5f6da6,#ffc371a6 17%,#f9f871a6 30%,#6bffb8a6 45%,#5ac8faa6 60%,#8f7bffa6 75%,#ff6ad5a6 90%,#ff5f6da6)}
  /* Art, prismatic: fine diagonal lines on the artwork that catch each colour of the light. */
  ${C}[data-sp-art=prismatic]{--sp-inset:var(--sp-art,18.2% 11.9% 29.6%);--sp-grain:auto,240% 240%;--sp-plate:repeating-linear-gradient(135deg,#ffffffb3 0 var(--sp-px),#0000 var(--sp-px) calc(var(--sp-px) * 2.5)),linear-gradient(115deg,#ff5f6d99,#ffc37199 17%,#f9f87199 30%,#6bffb899 45%,#5ac8fa99 60%,#8f7bff99 75%,#ff6ad599 90%,#ff5f6d99)}
  ${C}:is([data-sp-art=foil],[data-sp-art=prismatic])>:is(.face,.art)::before{-webkit-mask:linear-gradient(115deg,#0000002e 26%,#000 46% 54%,#0000002e 74%) var(--sp-light-pos)/250% 250% no-repeat;mask:linear-gradient(115deg,#0000002e 26%,#000 46% 54%,#0000002e 74%) var(--sp-light-pos)/250% 250% no-repeat}
  /* Art, pale: the artwork a pale silver hologram, the figure still readable. */
  ${C}[data-sp-art=pale]{--sp-inset:var(--sp-art,18.2% 11.9% 29.6%);--sp-blend:normal;--sp-grain:240% 240%;--sp-plate:linear-gradient(120deg,#ffffff00 15%,#eef6ff59 40%,#ffffff00 65%)}
  ${C}[data-sp-art=pale]>:is(.face,.art)::before{backdrop-filter:grayscale(.9) brightness(1.3) contrast(.85) hue-rotate(175deg) sepia(.08)}
  /* A Pendulum: its art is wider and stops above its scale box (y 745 of 1185); what lies on the art stays there, and the full-card
     foil's borders follow its boxes. */
  html ${C}[data-rare]:has(>.face .pendulum_front:not([style*="display: none"])){--sp-art:17.7% 6.5% 37.1% 6.5%;--sp-pic:17.7% 6.5% 22.6% 6.5%;--sp-lines:var(--sp-gold-pendulum-lines,none)}
  /* The Card's own layer, over the whole face. */
  ${C} .sp-sheet{position:absolute;inset:0;z-index:1;pointer-events:none;border-radius:inherit}
  ${C} .sp-sheet::before,${C} .sp-sheet::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none}
  /* Card, full foil: the card's borders in gold foil (its edge, the art box, the name and text boxes), and a gold reflection sweeping
     along them with the light. */
  ${C}[data-sp-card=full]:not(:has(>.face .pendulum_front:not([style*="display: none"]))){--sp-lines:var(--sp-gold-lines)}
  ${C}[data-sp-card=full] .sp-sheet::after{background:var(--sp-lines,none) 0 0/100% 100% no-repeat}
  ${C}[data-sp-card=full] .sp-sheet::before{background:linear-gradient(115deg,#0000 30%,#fff7d6 47% 53%,#0000 70%);background-size:250% 250%;background-position:var(--sp-light-pos);mix-blend-mode:screen;-webkit-mask:var(--sp-lines,none) 0 0/100% 100% no-repeat;mask:var(--sp-lines,none) 0 0/100% 100% no-repeat}
  /* Card, textured: very fine vertical rainbow lines over the card down to its text box, seen only where the light falls. */
  ${C}[data-sp-card=textured] .sp-sheet::before{background:linear-gradient(115deg,#ff5f6d40,#ffc37140 17%,#f9f87140 30%,#6bffb840 45%,#5ac8fa40 60%,#8f7bff40 75%,#ff6ad540 90%,#ff5f6d40);background-size:240% 240%;background-position:var(--sp-light-pos);mix-blend-mode:screen;-webkit-mask:repeating-linear-gradient(90deg,#000 0 calc(var(--sp-px) * .3),#0000 calc(var(--sp-px) * .3) calc(var(--sp-px) * 1.1)),linear-gradient(115deg,#00000014 26%,#000 46% 54%,#00000014 74%) var(--sp-light-pos)/250% 250% no-repeat,linear-gradient(#000 72.4%,#0000 72.4%);-webkit-mask-composite:source-in,source-in;mask:repeating-linear-gradient(90deg,#000 0 calc(var(--sp-px) * .3),#0000 calc(var(--sp-px) * .3) calc(var(--sp-px) * 1.1)),linear-gradient(115deg,#00000014 26%,#000 46% 54%,#00000014 74%) var(--sp-light-pos)/250% 250% no-repeat,linear-gradient(#000 72.4%,#0000 72.4%);mask-composite:intersect,intersect}
  /* Title: silver, gold or rainbow foil on the name (white: as printed). A pale art's silver is paler, a full foil's gold warmer. */
  ${C}[data-sp-title=silver]{--sp-name:linear-gradient(110deg,#6f7886,#f4f7fb 22%,#9aa5b4 40%,#ffffff 58%,#7c8695 78%,#e9eef4)}
  ${C}[data-sp-title=silver][data-sp-art=pale]{--sp-name:linear-gradient(110deg,#8d9aa8,#fff 30%,#c7d2de 52%,#fff 72%,#8d9aa8)}
  ${C}[data-sp-title=gold]{--sp-name:linear-gradient(110deg,#8f6212,#ffd75e 20%,#fff3b8 36%,#c58a1c 54%,#ffe07a 74%,#9a6a14)}
  ${C}[data-sp-title=gold][data-sp-card=full]{--sp-name:linear-gradient(108deg,#a86a1c,#ffe7a2 25%,#f6ba53 45%,#fff3c4 62%,#c98a2a 82%,#ffe7a2)}
  ${C}[data-sp-title=gold][data-sp-card=full]>.nm{color:#ffe7a2!important}
  ${C}[data-sp-title=rainbow]{--sp-name:var(--sp-spectrum)}
  ${C} .sp-foil-name,${C} .sp-foil-title::after{-webkit-text-stroke:calc(var(--sp-px,1px) * .3) #0000006b;background-image:var(--sp-name);background-size:190% 100%;background-position:var(--sp-light-pos);-webkit-background-clip:text;background-clip:text;color:transparent!important}
  /* A printed name stays as DuelingBook fits it (squeezed by scaleX in a narrower box): its foil is a copy laid over it, as wide as the text. */
  ${C} .sp-foil-title{color:transparent!important}${C} .sp-foil-title::after{content:attr(data-sp-name);position:absolute;left:0;top:0;width:max-content;white-space:nowrap;pointer-events:none}
  ${C} .sp-foil-name-copy{position:absolute;z-index:2;pointer-events:none;left:6%;right:16%;top:4%;height:8%;overflow:hidden;padding:0 1%;display:flex;align-items:center}
  ${C} .sp-foil-stencil{inset:0;height:auto;padding:0;background-image:var(--sp-name);background-size:190% 100%;background-position:var(--sp-light-pos);-webkit-mask:var(--sp-name-mask) 0 0/100% 100%;mask:var(--sp-name-mask) 0 0/100% 100%}
  ${C} .sp-foil-name-copy>span{font:700 calc(var(--sp-name-size,10px) * .92 * var(--sp-fit,1))/1.05 Georgia,serif;white-space:nowrap}
  .dblite-own[data-space] .od-cell>.od-card>.face .sp-foil-name-copy>span{font-size:calc(var(--sp-name-size) * 3 * .92 * var(--sp-fit,1))}
  html.dblite-low-power ${C}[data-rare]{--sp-light-pos:50% 50%}
  html.dblite-low-power ${C}:is([data-sp-art=foil],[data-sp-art=prismatic],[data-sp-art=pale])>:is(.face,.art)::before{background:linear-gradient(115deg,#c8e9ff14 23%,#f7f5ff55 48%,#eadbff19 73%);mix-blend-mode:normal;-webkit-mask:none;mask:none;backdrop-filter:none}
  html.dblite-low-power ${C}:is([data-sp-card=full],[data-sp-card=textured]) .sp-sheet::before{background:linear-gradient(115deg,#0000 28%,#fff5dc33 49%,#0000 70%);mix-blend-mode:normal;-webkit-mask:none;mask:none}
  html.dblite-low-power ${C}[data-rare]>:is(.face,.art)::after{box-shadow:none}
  /* A single inspected print can keep a moving highlight in lighter effects. The board keeps its static finish. */
  html.dblite-low-power .sp-rare-stage>.od-card[data-rare]{--sp-light-pos:var(--mx,50%) var(--my,45%)}
  html.dblite-low-power .sp-rare-stage>.od-card:is([data-sp-art=foil],[data-sp-art=prismatic],[data-sp-art=pale])>.face::before{background-image:linear-gradient(112deg,transparent 28%,#a7d6ef38 39%,#fff5d6a6 49%,#d4adf34a 58%,transparent 72%);background-size:230% 170%;background-position:var(--sp-light-pos)}
  html.dblite-low-power .sp-rare-stage>.od-card:is([data-sp-card=full],[data-sp-card=textured]) .sp-sheet::before{background-size:230% 170%;background-position:var(--sp-light-pos)}
  `;
  let style = null;
  function install() { if (style?.isConnected) return; style = document.createElement('style'); style.id = 'dblite-rarity'; style.textContent = CSS; document.head.append(style); }

  // The full-card foil's borders, drawn once for all cards (a normal card's and a Pendulum's) and kept as local blobs. A bake that
  // gave nothing (no canvas) is not kept, so a later dressing tries again.
  const baked = new Map(), canvasBlob = c => new Promise(done => c.toBlob(done, 'image/png'));
  function bake(key, make) {
    if (!baked.has(key)) {
      const job = Promise.resolve().then(make).then(blob => { if (!blob) return ''; const bakedURL = URL.createObjectURL(blob); return `url("${bakedURL}")`; }).catch(() => '');
      baked.set(key, job);
      job.then(value => { if (!value && baked.get(key) === job) baked.delete(key); });
    }
    return baked.get(key);
  }
  function borders(kind) {
    const W = 813, H = 1185, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); if (!g) return null;
    const grad = g.createLinearGradient(0, 0, W, H), stops = ['#8a5a12', '#ffe9a8', '#c98f2a', '#fff4cc', '#a66e1a', '#f3cf7a'];
    stops.forEach((colour, i) => grad.addColorStop(i / (stops.length - 1), colour));
    g.strokeStyle = grad;
    // The card's edge, the name box, then a normal card's art and text boxes, or a Pendulum's art, scale and text boxes.
    const boxes = kind === 'gold-pendulum' ? [[53, 210, 707, 535, 8], [40, 745, 733, 165, 6], [55, 912, 703, 200, 6]] : [[97, 216, 618, 618, 8], [60, 862, 693, 262, 6]];
    for (const [x, y, w, h, lw] of [[9, 9, W - 18, H - 18, 13], [58, 54, 697, 78, 5], ...boxes]) { g.lineWidth = lw; g.strokeRect(x, y, w, h); }
    return canvasBlob(c);
  }
  function dress(card, p) {
    if (p.card === 'full') for (const kind of ['gold', 'gold-pendulum']) {
      const key = `--sp-${kind}-lines`, root = card.closest('.dblite-own,.sp-rare-stage') || document.documentElement;
      if (!root.style.getPropertyValue(key)) bake(kind, () => borders(kind)).then(value => { if (value) root.style.setProperty(key, value); });
    }
  }
  const ATTRS = { art: 'spArt', card: 'spCard', title: 'spTitle' };
  // Dresses a card element in a finish: `card` holds the face (`.face` or `.art`) as a direct child; `id` '' or a finish (any value
  // finishId reads). Returns what to take off again (strip). The name is foiled on DuelingBook's own printed title, or on a copy over a
  // picture face; the Card part is a layer of its own in the face.
  function decorate(card, id, { face = card.querySelector(':scope>.face:not(.old),:scope>.art'), name = card.getAttribute('aria-label') || '' } = {}) {
    const f = id ? finishId(id) : null, look = { face, name, id: f && !isPlain(f) ? f : '' };
    for (const k of Object.values(ATTRS)) delete card.dataset[k];
    if (!look.id || !face) { delete card.dataset.rare; return look; }
    const p = parts(f);
    card.dataset.rare = f;
    for (const [part, k] of Object.entries(ATTRS)) if (p[part] !== PLAIN[part]) card.dataset[k] = p[part];
    dress(card, p);
    if (p.card !== 'plain') { const sheet = document.createElement('span'); sheet.className = 'sp-sheet'; sheet.setAttribute('aria-hidden', 'true'); face.append(sheet); look.sheet = sheet; }
    if (p.title === 'white') return look;
    const title = [...face.querySelectorAll('.cardfront div,.cardfront span')].find(n => n.children.length === 0 && n.textContent.trim().toLowerCase() === name.toLowerCase());
    if (title) { title.dataset.spName = title.textContent; title.classList.add('sp-foil-title'); look.title = title; }
    else if (face.querySelector('canvas')?.foilNameMask) {
      const ink = document.createElement('span'); ink.className = 'sp-foil-name-copy sp-foil-stencil'; ink.setAttribute('aria-hidden', 'true');
      ink.style.setProperty('--sp-name-mask', face.querySelector('canvas').foilNameMask());
      face.append(ink); look.copy = ink;
    } else if (face.querySelector('canvas')) {
      const copy = document.createElement('span'), ink = document.createElement('span');
      copy.className = 'sp-foil-name-copy'; copy.setAttribute('aria-hidden', 'true');
      // The whole name, never cut: a long one is set smaller.
      ink.className = 'sp-foil-name'; ink.textContent = name; copy.style.setProperty('--sp-fit', Math.min(1, 24 / Math.max(1, name.length)).toFixed(3));
      copy.append(ink); face.append(copy); look.copy = copy;
    }
    return look;
  }
  // Still in place: what decorate added is all there (a face redrawn in place loses its layers).
  const intact = look => !!look && (!look.copy || look.copy.isConnected) && (!look.sheet || look.sheet.isConnected);
  function strip(card, before) {
    if (before?.title) { before.title.classList.remove('sp-foil-title'); delete before.title.dataset.spName; }
    before?.copy?.remove(); before?.sheet?.remove();
    const face = before?.face || card.querySelector(':scope>.face,:scope>.art');
    face?.querySelector('.sp-foil-name-copy')?.remove();
    face?.querySelector('.sp-sheet')?.remove();
    face?.querySelector('.sp-foil-title')?.classList.remove('sp-foil-title');
  }
  window.DBLiteRarity = { PARTS, PRESETS: PRESET_NAMES, LEGACY, FROM_RARITY, finishId, rarityId: finishId, parts, compose, isPlain, label, describe, colour, presets, install, decorate, strip, intact, css: CSS };
})();
