// The 3D table of Spellspeed's duel view (user, 2026-11-25; off by default, chosen in Customize). Design: docs/spellspeed-themes.md.
// The board is the view's own, tilted by the browser (so it finds what is under the pointer by itself); the things on the table, the
// dice and the coin are drawn here in WebGL with the same camera. Everything stands still, and costs nothing, between two moves.
// Nothing here reads or sends anything of the duel: it is told which nodes of the board a play touched.
(() => {
  'use strict';
  if (window.DBLiteSpace) return;
  const KEY = 'dblite-space', RATIO = 1185 / 813, MAX_PROPS = 12, L = window.DBLiteLooks;
  const small = value => value > 0 && value <= 4;
  const SLEEVE_KEY = 'dblite-personal-sleeve';
  let sleeveImage = '';
  try { const saved = localStorage.getItem(SLEEVE_KEY); if (/^data:image\/jpeg;base64,[a-z0-9+/=]+$/i.test(saved)) sleeveImage = saved; } catch {}
  async function setSleeve(file) {
    let image = '';
    if (file) {
      if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) throw Error('Choose a PNG, JPEG or WebP under 12 MB.');
      const bitmap = await createImageBitmap(file);
      try {
        const canvas = document.createElement('canvas'); canvas.width = 354; canvas.height = 516;
        const scale = Math.max(canvas.width / bitmap.width, canvas.height / bitmap.height);
        canvas.getContext('2d').drawImage(bitmap, (354 - bitmap.width * scale) / 2, (516 - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
        image = canvas.toDataURL('image/jpeg', 0.88);
      } finally { bitmap.close(); }
    }
    if (image) localStorage.setItem(SLEEVE_KEY, image); else localStorage.removeItem(SLEEVE_KEY);
    sleeveImage = image;
    if (image) options({ sleeves:true }); else draw();
  }
  const POWER_KEY = 'dblite-lighter-effects';
  const powerChoice = v => v === 'on' || v === 'off' ? v : 'auto';
  const weak = !(navigator.hardwareConcurrency >= 8) && (small(navigator.hardwareConcurrency) || small(navigator.deviceMemory));
  let lighter = 'auto', slowTable = false;
  try { lighter = powerChoice(localStorage.getItem(POWER_KEY)); } catch {}
  const wantsLow = () => lighter === 'on' || lighter === 'auto' && (weak || slowTable);
  let low = wantsLow();
  const lowPower = () => low;
  const canvasDpr = () => low ? 1 : Math.min(2, window.devicePixelRatio || 1);
  if (low) document.documentElement.classList.add('dblite-low-power');
  const KINDS = { candle: 'Candle', crystal: 'Crystal', orb: 'Orb', hourglass: 'Hourglass', tower: 'Tower', goblet: 'Goblet', lantern: 'Lantern', coins: 'Coins', dice: 'Dice', top: 'Spinning top', spinner: 'Spinner', bell: 'Bell' };
  const TABLES = { none: 'Nothing', wood: 'Oak', walnut: 'Walnut', felt: 'Felt', leather: 'Leather', stone: 'Stone' }, FINISHES = { linen: 'Linen', gloss: 'Glossy', plain: 'Plain' };
  // The card finishes themselves, their look and how a card is dressed in one: rarity.js (shared with the Deck Constructor).
  // Each card's own finish is kept under FINISH_KEY; the rarities of earlier builds (RARITY_KEY) are only read, once, as the closest
  // finishes: never written again, so an earlier build switched back to finds its own list as it left it.
  const R = window.DBLiteRarity;
  const FINISH_KEY = 'dblite-finish-cards', RARITY_KEY = 'dblite-rarity-cards', MAX_RARITIES = 2000;
  const rarityId = R.finishId;
  const cardName = name => typeof name === 'string' && name.length <= 160 && !/[\u0000-\u001f\u007f]/u.test(name) ? name.trim() : '';
  function readRarities(json) {
    const cards = new Map();
    try {
      const data = JSON.parse(json || 'null');
      if (data && typeof data === 'object' && !Array.isArray(data)) for (const [key, value] of Object.entries(data)) {
        const name = cardName(key), id = rarityId(value);
        if (name && id) cards.set(name, id);
        if (cards.size === MAX_RARITIES) break;
      }
    } catch {}
    return cards;
  }
  // The finishes stored: ours, or else the earlier rarities read as finishes.
  const readStored = () => { const own = localStorage.getItem(FINISH_KEY); return readRarities(own !== null ? own : localStorage.getItem(RARITY_KEY)); };
  let rarityCards = new Map();
  try { rarityCards = readStored(); } catch {}
  // The presets, in the pickers' order ({ id, label, colour }); a card may also have a mix of its own ("art.card.title").
  const rarities = () => R.presets();
  const rarityOf = name => rarityCards.get(cardName(name)) ?? null;
  const rarityChanged = () => window.dispatchEvent(new Event('dblite-rarity'));
  function storeRarities() {
    try { localStorage.setItem(FINISH_KEY, JSON.stringify(Object.fromEntries(rarityCards))); } catch {}
    rarityChanged();
  }
  function setRarity(name, value) {
    name = cardName(name);
    const id = rarityId(value);
    if (!name || (value !== null && !id)) return false;
    if (rarityOf(name) === id) return true;
    if (id) {
      if (!rarityCards.has(name) && rarityCards.size >= MAX_RARITIES) return false;
      rarityCards.set(name, id);
    } else rarityCards.delete(name);
    storeRarities();
    return true;
  }
  const resetRarities = () => { if (rarityCards.size) { rarityCards.clear(); storeRarities(); } };
  // The view's motion tokens (docs/spellspeed-night-direction.md, section 2), every duration times the player's Speed.
  const T = { t1: 90, t2: 160, t3: 240, t4: 360, t5: 560, t6: 900 }, E = { out: 'cubic-bezier(.2,.8,.2,1)', in: 'cubic-bezier(.6,0,1,.7)', io: 'cubic-bezier(.4,0,.2,1)', settle: 'cubic-bezier(.22,1.1,.36,1)' };
  const speed = () => { try { return window.DBLiteCast?.speed?.() || 1; } catch { return 1; } }, travel = d => Math.max(140, Math.min(320, 110 + 0.28 * d)) * speed();
  const num = (v, min, max, or) => typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : or;
  // Everything read back or shared passes here.
  function clean(raw) {
    const v = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    return { on: v.on === true, seeded: v.seeded === true, tilt: Math.round(num(v.tilt, 0, 60, 24)), yaw: Math.round(num(v.yaw, -180, 180, 0)), zoom: num(v.zoom, 0.6, 3, 1), px: num(v.px, -1, 1, 0), py: num(v.py, -1, 1, 0), rarity: rarityId(v.rarity) || 'plain', rarityOpp: v.rarityOpp === true, sleeves: v.sleeves !== false, ...(v.sleeveGloss === true ? { sleeveGloss: true } : {}), cards: v.cards !== false, table: typeof v.table === 'string' && Object.hasOwn(TABLES, v.table) ? v.table : 'walnut', finish: typeof v.finish === 'string' && Object.hasOwn(FINISHES, v.finish) ? v.finish : 'plain', moves: ['off', 'quiet', 'full'].includes(v.moves) ? v.moves : 'full',
      props: (Array.isArray(v.props) ? v.props : []).filter(p => p && typeof p === 'object' && typeof p.kind === 'string' && Object.hasOwn(KINDS, p.kind)).slice(0, MAX_PROPS)
        .map(p => ({ kind: p.kind, x: num(p.x, -2, 2, 0.6), y: num(p.y, -0.3, 1.2, 0.5), size: num(p.size, 0.4, 2.5, 1), turn: num(p.turn, -7, 7, 0) }))
        .concat(Array.isArray(v.props) ? v.props.filter(p => p?.kind === 'duel-coin').slice(0, 1).map(p => ({ kind: p.kind, x: num(p.x, -2, 2, 0), y: num(p.y, -0.3, 1.2, 0.5) })) : []) };
  }
  let set = clean(null);
  try { set = clean(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(set)); } catch {} };
  const still = () => matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  const active = root => !!root && set.on && L?.on() && root.dataset.layout !== 'db' && root.dataset.mode !== 'phone';

  // ---------- The board ----------
  const CSS = `
  .dblite-own[data-space] .od-stage{overflow:hidden}
  .dblite-own[data-space] :is(.od-board,.sp-layer){transform-origin:50% 50%!important;transform-style:preserve-3d}
  .dblite-own[data-space].sp-turning .od-board{will-change:transform}
  .dblite-own[data-space] .od-board{position:relative;z-index:1}
  .dblite-own[data-space]>.sp-layer{position:absolute!important;z-index:2!important;pointer-events:none}
  .dblite-own[data-space] .sp-under{position:absolute;inset:0;pointer-events:none;transform:translateZ(calc(var(--pile,0px) + 1px))}
  .dblite-own[data-space] .od-card.sent~:is(.od-fstat,.od-used){opacity:0}
  .sp-layer>*{position:absolute!important;margin:0!important;pointer-events:none!important;border-radius:3px;transform-style:preserve-3d;box-shadow:0 1px 0 #d9cfb6,0 2px 0 #8d836c,0 14px 16px #0009!important;background:#1a2240 center/cover no-repeat}
  .sp-layer>.dblite-own-ghost{background-color:transparent}
  .sp-layer>.sp-slab{box-shadow:0 1px 0 #d9cfb6,0 2px 0 #8d836c,0 2px 3px #0007!important}
  .dblite-own[data-space] .od-cell.sp-busy::before,.dblite-own[data-space] .od-cell.sp-busy::after,.dblite-own[data-space] .od-cell.sp-busy>.od-card{opacity:0!important}
  .dblite-own[data-space] :is(.od-hand,.od-opphand){perspective:1200px;perspective-origin:50% 40%}
  html.dblite-sp body>.dblite-own-ghost:not(.sent){transform:perspective(800px) rotateX(calc(var(--sp-lean,0deg)*.55));box-shadow:0 1px 0 #d9cfb6,0 2px 0 #8d836c,0 22px 24px #000a!important}
  .dblite-own[data-space] .od-board::before{content:"";position:absolute;left:-170%;right:-170%;top:-190%;bottom:-190%;transform:translateZ(-5px);pointer-events:none;background:radial-gradient(ellipse 38% 36% at 50% 50%,#0000 32%,var(--sp-page) 100%),radial-gradient(ellipse 24% 22% at 50% 49%,#ffffff1c,#0000 100%),var(--sp-wood,none);background-size:auto,auto,var(--sp-tile,512px);background-color:var(--sp-wood-tone,#0000)}
  .dblite-own[data-space][data-table=plain] .od-board{background:radial-gradient(ellipse 80% 70% at 50% 45%,#ffffff12,#0000 75%),var(--sp-cloth),var(--sp-table);border-radius:8px;box-shadow:0 0 0 calc(var(--g)*1.6) var(--sp-table),0 0 0 calc(var(--g)*1.6 + 2px) var(--sp-edge),0 10px 34px 12px #0009}
  html .dblite-own[data-space] .od-board .od-cell.sp-pile{background-image:radial-gradient(calc(var(--cw,80px) * .62) calc(var(--ch,116px) * .6) at 50% 53%,rgb(0 0 0/var(--sp-pile-shade,.3)),#0000)!important}
  .dblite-own[data-space] .od-board>.sp-mat{position:absolute;inset:calc(var(--g,8px) * -1.6);border-radius:10px;pointer-events:none;display:none;transform:translateZ(0)}
  .dblite-own[data-space][data-table=plain] .od-board{outline:1px dashed #ffffff59;outline-offset:calc(var(--g,8px) * 1.6 - 6px)}
  .dblite-own[data-space] .od-board::after{content:"";position:absolute;left:calc(var(--g)*-1.6 - 1px);right:calc(var(--g)*-1.6 - 1px);top:calc(100% + var(--g)*1.6);height:5px;transform-origin:50% 0;transform:rotateX(-90deg);background:var(--sp-edge);pointer-events:none}
  .dblite-own[data-space] .od-board .od-cell{transform:translateZ(1px);transform-style:preserve-3d;isolation:auto!important}
  .dblite-own[data-space] .od-cell.thick>.od-card{translate:none}.dblite-own[data-space] .od-cell.thick>:is(.od-count,.od-dock,.od-eye){margin-top:0}
  .dblite-own[data-space] .od-cell>.od-card{transform:translate(var(--nx,0px),var(--ny,0px)) translateZ(var(--z,var(--sp-lift,2px))) rotateZ(var(--nr,0deg)) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg));transition:translate .12s,rotate .12s,opacity .12s,transform .16s ease-out;backface-visibility:visible}
  .dblite-own[data-space] .od-cell>.od-fig{transform:translateZ(var(--sp-tipz,0px));transition:transform .16s ease-out}
  .dblite-own[data-space] .od-cell:has(>.od-card>.sp-card-counter)>.od-cnt{display:none}
  .dblite-own[data-space] .od-cell>:is(.od-count,.od-fstat,.od-used,.od-dock,.od-eye){transform:translateZ(calc(var(--pile,0px) + 24px))}
  /* In perspective the browser draws each layer at its own size and stretches it: what is read is laid out three times as large. */
  .dblite-own[data-space] .od-cell>.od-card{overflow:visible!important;contain:none!important;transform-style:preserve-3d}
  .dblite-own[data-space] .od-cell>.od-card>.face{inset:auto!important;left:0!important;top:0!important;width:300%;height:300%;border-radius:9px;transform:translateZ(.2px) scale(.33333);transform-origin:0 0}
  .dblite-own[data-space] .od-cell>.od-card>.face>.cardfront{transform:scale(calc(var(--s)*3))!important;transform:scale(tan(atan2(100cqw,813px)),tan(atan2(100cqh,1185px)))!important}
  .dblite-own[data-space] .od-cell>.od-card>.face::after{background-size:auto,360px!important}
  .dblite-own[data-space] .od-cell>.od-card>:not(.face):not(.sp-relief){transform:translateZ(.6px)}
  .dblite-own[data-space] .od-cell>:is(.od-fstat,.od-count){zoom:2}
  .dblite-own[data-space] .od-cell>.od-fstat{transform:translateZ(calc(var(--pile,0px)*.5 + var(--sp-tipz,0px) + 12px)) rotateZ(var(--un,0deg)) scale(.5)!important;transform-origin:50% 100%}
  /* A pile's count stands up on the pile's top, near its corner, and faces the camera (turned back by the board's turn and tilt): lying
     flat over the pile it was seen edge-on, small and away from its pile, from a low side view (user, 2026-11-29). Its zoom (2, below)
     doubles every length of its transform: the pile's height is halved for it (it stood a whole pile's height above the pile). */
  .dblite-own[data-space] .od-cell>.od-count{transform:translateZ(calc((var(--pile,0px) + 2px) * .5)) rotateZ(var(--un,0deg)) rotateX(calc(var(--sp-tilt,0deg) * -1)) scale(calc(.5 * var(--pk,1)))!important;transform-origin:50% 100%}
  /* What is read on the mat turns back with the board: only the tilt is left. */
  .dblite-own[data-space] .od-util{rotate:var(--un,0deg)}
  /* A card has an edge, lies on the cloth, and its shadow leaves it as it is lifted. */
  .dblite-own[data-space] :is(.od-cell,.od-hand)>.od-card{border-color:#0b0a08;box-shadow:0 1px 0 #d9cfb6,0 2px 0 #8d836c,0 3px 4px #000b!important}
  .dblite-own[data-space] .od-cell>.od-card.sp-tip{box-shadow:0 1px 0 #d9cfb6,0 2px 0 #8d836c,0 16px 18px #000a!important}
  .dblite-own[data-space] .od-cell.pile>.od-card{box-shadow:0 1px 0 #d9cfb6!important}
  .dblite-own[data-space] .od-card>.face::after,.dblite-own[data-space] .od-cell.pile>.od-card:not([data-card-id])::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;background:radial-gradient(circle 90px at var(--mx,28%) var(--my,10%),rgb(255 255 255/var(--shine,.1)),#0000 100%),var(--sp-finish,none);background-size:auto,120px}
  /* Under the pointer the card is in layers: its picture stands off it, and what is printed takes the light. */
  .dblite-own[data-space=cards] .od-cell>.od-card.sp-tip{overflow:visible!important;transform-style:preserve-3d}
  .sp-relief{position:absolute;pointer-events:none;border-radius:1px;transform:translateZ(var(--h,9px)) scale(.33333);transform-origin:0 0;will-change:transform;box-shadow:0 1px 3px #0009;overflow:hidden}
  .sp-relief>canvas{display:block;width:100%;height:100%}
  .dblite-own[data-space=cards] .od-card.sp-tip>:is(.sp-relief,.face)>canvas{filter:url(#dblite-sp-relief)}
  .dblite-own[data-space] .od-card.sp-tip{--shine:var(--sp-shine,.2)}
  .dblite-own[data-space] .od-board.sp-back::after{top:auto;bottom:calc(100% + var(--g)*1.6);transform-origin:50% 100%;transform:rotateX(90deg)}
  .sp-hand,.sp-hand *{cursor:pointer!important}.sp-grab,.sp-grab *{cursor:grabbing!important}

  .sp-canvas{position:absolute!important;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:2!important}
  .dblite-own[data-space] .od-stage>:is(.od-hand,.od-opphand,.od-handtools){z-index:3}
  /* The opponent's hand over the table's surface (the board's ::before, which runs under the whole stage), under the things on it
     (the canvas comes after it): at 0 the surface covered every card of it (QA, spectating 2026-11-29: no top hand at any size). */
  .dblite-own[data-space] .od-stage>.od-opphand{z-index:2}
  .sp-stand{position:absolute;pointer-events:none;transform-origin:50% 100%;background:center/cover no-repeat;border-radius:3px;backface-visibility:hidden}
  .sp-move .sp-canvas{cursor:grab}
  .sp-viewui{position:absolute!important;left:8px;top:8px;z-index:4!important;display:flex;flex-direction:column;align-items:flex-start;gap:6px;max-width:min(320px,calc(100% - 16px));pointer-events:none;font:13px/1.35 Bahnschrift,"Segoe UI",system-ui,sans-serif}
  .sp-viewui>*{pointer-events:auto}
  .sp-viewui button{font:inherit;cursor:pointer;color:#dfe5f2;background:#0f1426e6;border:1px solid #3d4a78;border-radius:4px;padding:4px 10px;margin:0}
  .sp-viewui button:hover{border-color:#ffbe3d;color:#fff}
  .sp-hint{display:flex;align-items:flex-end;gap:8px;max-width:min(300px,55vw);padding:6px 8px;font-size:12px;color:#dfe5f2;background:#0f1426e0;border:1px solid #3d4a78;border-radius:5px;box-shadow:0 6px 18px #0008;pointer-events:none!important}
  .sp-hint>p{margin:0}.sp-hint>button{flex:none;pointer-events:auto;padding:2px 8px}
  .sp-readout{position:absolute;z-index:3;left:0;top:0;pointer-events:none;transform:translate(var(--sp-x),var(--sp-y)) translate(-50%,-100%);border-radius:5px;padding:2px 7px;background:#10141c;color:#fff5de;font:600 15px/1.25 system-ui,sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap}
  .sp-coin-chip{position:absolute;z-index:3;translate:0 -50%;rotate:var(--un,0deg);width:20px;height:20px;border-radius:50%;display:grid;place-items:center;pointer-events:none;background:radial-gradient(circle at 35% 30%,#fff3c4,#d7a640 60%,#8d6420);color:#3b2a0c;font:700 11px/1 system-ui,sans-serif;box-shadow:0 0 0 1px #0006,0 2px 4px #0008}
  .sp-readout[data-state=ended]{background:var(--sp-accent);color:#111}
  html.dblite-low-power .dblite-own[data-space] :is(.od-board,.od-card,.sp-layer>*,.sp-coin-chip,.sp-hint),html.dblite-low-power.dblite-sp body>.dblite-own-ghost:not(.sent){box-shadow:none!important}
  html.dblite-low-power .dblite-own[data-space] .od-board .od-cell.sp-pile{background-image:none!important}
  html.dblite-low-power .dblite-own[data-space=cards] .od-card.sp-tip>:is(.sp-relief,.face)>canvas{filter:none}
  html.dblite-low-power .dblite-own[data-space] .od-card>.face::after,html.dblite-low-power .dblite-own[data-space] .od-cell.pile>.od-card:not([data-card-id])::after{background:var(--sp-finish,none)}
  .sp-object-menu{position:fixed;z-index:2147483647;display:grid;gap:4px;padding:8px;min-width:150px;max-width:calc(100vw - 8px);background:#141923;color:#f5efdf;border:1px solid #596171;border-radius:6px;font:13px/1.3 system-ui,sans-serif}
  .sp-object-menu :is(button,input){font:inherit;color:inherit;background:#262e3c;border:1px solid #596171;border-radius:4px;padding:4px 6px}
  .sp-object-menu button{text-align:left;cursor:pointer}.sp-object-menu button:hover{background:#3b4659}
  .sp-object-menu label{display:flex;align-items:center;justify-content:space-between;gap:5px}.sp-object-menu input{width:5em}
  .dblite-appearance .sp-add{display:flex;flex-wrap:wrap;gap:4px 12px;padding:4px 0}.dblite-appearance .sp-add .play{padding:2px 0;color:var(--la)}.dblite-appearance .sp-add .play:hover{text-decoration:underline}`;
  const CARD_CSS = `
  .dblite-own[data-sp-sleeves] .sp-personal-back{background-image:var(--sp-back-image,var(--sp-original-back))!important}
  .dblite-own[data-sp-gloss] :is(.sp-personal-back,.od-hand>.od-card) {box-shadow:inset 1px 1px 3px #ffffff77,inset -1px -1px 2px #1118}
  .dblite-own[data-sp-gloss] .sp-personal-back{background-image:linear-gradient(112deg,transparent 15%,#ffffff24 35%,transparent 55%),var(--sp-back-image,var(--sp-original-back))!important}
  .dblite-own[data-sp-sleeves] :is(.od-hand,.od-opphand,.od-cell.pile)>.od-card{outline:max(2px,var(--sp-rim,2px)) solid var(--sp-sleeve,#293345);outline-offset:0}
  .dblite-own[data-sp-sleeves] .od-hand>.od-card{--sp-rim:calc(var(--hw,80px) * .025);--sp-sleeve:var(--sp-own-sleeve,#293345)}
  .dblite-own[data-sp-sleeves] .od-opphand>.od-card{--sp-sleeve:var(--sp-opp-sleeve,#293345)}
  .dblite-own[data-sp-sleeves] .od-cell.pile>.od-card{--sp-sleeve:color-mix(in srgb,var(--sp-pile-colour,#334362) 82%,#131720)}
  .dblite-own[data-sp-sleeves] .od-cell.pile[data-spot^="me-"]>.od-card:not([data-card-id]){--sp-sleeve:var(--sp-own-sleeve,#293345)}
  .dblite-own[data-sp-sleeves] .od-cell.pile[data-spot^="opp-"]>.od-card:not([data-card-id]){--sp-sleeve:var(--sp-opp-sleeve,#293345)}
  .dblite-own[data-sp-look] .od-cell.pile:not(.sp-pile)::before{display:none}
  .dblite-own[data-sp-look] .od-cell.sp-pile{--sp-side:color-mix(in srgb,var(--sp-pile-colour,#334362) 62%,#000);--sp-stripe:color-mix(in srgb,var(--sp-pile-colour,#334362) 70%,#fff)}
  .dblite-own[data-sp-look] .od-cell.sp-pile.thick{--sp-flat-top:var(--thick,0px)}
  .dblite-own[data-sp-look] .od-cell.sp-pile::before,.dblite-own[data-space] .od-cell.sp-pile::after{content:"";position:absolute;pointer-events:none;box-shadow:none;border-radius:0;z-index:0;inset:auto}
  .dblite-own[data-sp-look]:not([data-space]) .od-cell.sp-pile::before{left:calc(50% - var(--cw)/2 + var(--sp-flat));top:calc(50% - var(--ch)/2 + var(--sp-flat) - var(--sp-flat-top,0px));width:var(--cw);height:var(--ch);border-radius:3px;background:repeating-linear-gradient(135deg,var(--sp-side) 0 2px,var(--sp-stripe) 2px 3px);clip-path:polygon(calc(100% - var(--sp-flat)) 0,100% 0,100% 100%,0 100%,0 calc(100% - var(--sp-flat)),calc(100% - var(--sp-flat)) calc(100% - var(--sp-flat)))}
  .dblite-own[data-space] .od-cell.pile>.od-card{--z:calc(var(--pile,0px) + 1px)}
  .dblite-own[data-space] .od-cell.sp-pile::before{left:calc(50% - var(--cw)/2);bottom:calc(50% - var(--ch)/2);width:var(--cw);height:calc(var(--pile) + 1px);transform-origin:50% 100%;transform:rotateX(-90deg);background:repeating-linear-gradient(var(--sp-side) 0 var(--sp-t),var(--sp-stripe) var(--sp-t) calc(var(--sp-t) * 2)) 50% 0/100% var(--pile) no-repeat}
  .dblite-own[data-space] .od-cell.sp-pile::after{top:calc(50% - var(--ch)/2);left:calc(50% - var(--cw)/2);height:var(--ch);width:calc(var(--pile) + 1px);transform-origin:0 50%;transform:rotateY(-90deg);background:repeating-linear-gradient(270deg,var(--sp-side) 0 var(--sp-t),var(--sp-stripe) var(--sp-t) calc(var(--sp-t) * 2)) 100% 50%/var(--pile) 100% no-repeat}
  .dblite-own[data-space] .od-cell.sp-pile.sp-right::after{left:auto;right:calc(50% - var(--cw)/2);transform-origin:100% 50%;transform:rotateY(90deg);background-position:0 50%;background-image:repeating-linear-gradient(90deg,var(--sp-side) 0 var(--sp-t),var(--sp-stripe) var(--sp-t) calc(var(--sp-t) * 2))}
  .dblite-own[data-space] .od-cell.sp-pile.sp-far::before{bottom:auto;top:calc(50% - var(--ch)/2);transform-origin:50% 0;transform:rotateX(90deg);background-position:50% 100%;background-image:repeating-linear-gradient(0deg,var(--sp-side) 0 var(--sp-t),var(--sp-stripe) var(--sp-t) calc(var(--sp-t) * 2))}
  .dblite-appearance .sp-rarity-list{display:grid;gap:4px;max-height:210px;overflow:auto;min-width:0}
  .dblite-appearance .sp-rarity-entry{display:flex;justify-content:space-between;gap:6px;align-items:center;overflow-wrap:anywhere}
  `;
  let warming = false, style = null, cam = null, canvas = null, gl = null, prog = null, loc = null, dirty = 0, arranging = false;
  // Two independent idle samples on the same visible duel board. Sleep during warm-up and between samples.
  let sample = null, sampleDuel = window.duelId;
  function stopSample() {
    if (!sample) return;
    clearTimeout(sample.timer); cancelAnimationFrame(sample.frame); sample = null;
  }
  function applyPower() {
    if (low === wantsLow()) return;
    low = wantsLow();
    document.documentElement.classList.toggle('dblite-low-power', low);
    untip();
    if (foilHovered) { foilHovered.style.removeProperty('--mx'); foilHovered.style.removeProperty('--my'); foilHovered = null; }
    window.dispatchEvent(new Event('dblite-low-power'));
    if (cam) { draw(); paint(); }
  }
  function setLighterEffects(value, persist = true) {
    lighter = powerChoice(value);
    if (persist) try { localStorage.setItem(POWER_KEY, lighter); } catch {}
    applyPower(); sampleTable(); window.DBLiteAppearance?.redraw?.();
  }
  function sampleTable(cameraMoved = false) {
    if (sampleDuel !== window.duelId) {
      sampleDuel = window.duelId; slowTable = false; stopSample(); applyPower();
    }
    const board = lighter === 'auto' && !low && !document.hidden && cam && !cam.root.hidden &&
      cam.root === L?.root() && cam.board.isConnected ? cam.board : null;
    if (sample && sample.board !== board) stopSample();
    if (!board) return;
    if (sample) {
      if (cameraMoved === true || sample.camera !== cam.key) {
        sample.camera = cam.key; sample.times.length = 0; sample.last = null;
      }
      return;
    }
    const run = sample = { board, camera: cam.key, times: [], last: null, late: false, timer: 0, frame: 0 };
    const later = delay => { run.timer = setTimeout(() => { run.frame = requestAnimationFrame(tick); }, delay); };
    const tick = now => {
      sampleTable();
      if (sample !== run) return;
      const cast = window.DBLiteCast?.busy?.();
      if (cast?.rises || cast?.marks || moving.size || alive === 2 || fitting || cam.root.classList.contains('sp-turning') ||
          document.querySelector('.dblite-own-ghost,.sp-rise') ||
          cam.root.getAnimations?.({ subtree: true }).some(a => a.pending || a.playState === 'running')) {
        run.times.length = 0; run.last = null; later(1000); return;
      }
      if (run.last !== null) run.times.push(now - run.last);
      run.last = now;
      if (run.times.length < 120) { run.frame = requestAnimationFrame(tick); return; }
      run.times.sort((a, b) => a - b);
      if ((run.times[59] + run.times[60]) / 2 <= 33) return;
      if (run.late) { slowTable = true; stopSample(); applyPower(); return; }
      run.late = true; run.times.length = 0; run.last = null; later(10000);
    };
    later(8000);
  }
  document.addEventListener('visibilitychange', sampleTable);
  // Customize's sample stand is a child of <body> (looks.js): looked for among those only (a search of the whole page, DuelingBook's
  // included, took 1-2 ms of every drawing: profiled 2026-11-29).
  const standOf = () => { for (const node of document.body?.children || []) if (node.classList.contains('dblite-look-stand')) return node; return null; };
  const roots = () => [L?.root(), standOf()].filter(Boolean);
  const host = () => L?.host?.() || L?.root();
  let layer = null;
  // Over the board, with its place and its camera: what is here is in the board's own units.
  function plane() {
    if (!cam) return null;
    if (!layer?.isConnected || layer.parentElement !== cam.root) { layer?.remove(); layer = document.createElement('div'); layer.className = 'sp-layer'; layer.setAttribute('aria-hidden', 'true'); cam.root.append(layer); }
    // From the boxes kept for this layout (geometry()): a read here, after the view's writes, laid the page out again.
    const g = cam.geo?.board === cam.board && cam.geo?.stageX != null ? cam.geo : null;
    const at = `left:${g ? g.stageX + g.boardX : cam.stage.offsetLeft + cam.board.offsetLeft}px;top:${g ? g.stageY + g.boardY : cam.stage.offsetTop + cam.board.offsetTop}px;width:${cam.W}px;height:${cam.H}px`;
    if (layer.dataset.at !== at) { layer.dataset.at = at; layer.style.cssText = at; delete layer.dataset.seat; }
    if (layerSeat) seat(layer, ...layerSeat);
    return layer;
  }
  const boardOf = root => root?.querySelector('.od-stage>.od-board');
  function colours() {
    const c = L.current()?.colours || L.colours || {};
    return { table: c.table || '#1d2a55', page: c.page || '#0f1426', lines: c.line || '#2e3960', accent: c.accent || c.me || '#ffbe3d', me: c.me || '#ffbe3d', opp: c.opp || '#f2604e' };
  }
  const visibleCards = '.od-board .od-card,.od-hand .od-card,.od-opphand .od-card';
  const opponent = card => card.classList.contains('theirs') || !!card.closest('.od-opphand,[data-spot^="opp-"]');

  let cardStyle = null;
  const cardLooks = new WeakMap();
  // The finish a card of that name wears in the view ('' for none): its own, else the player's; an opponent's card only when chosen.
  // The duel view asks it for what stands in for a card while it moves (its dragged copy, a card flying to a pile).
  function finishFor(name, theirs = false) {
    if (L?.on() !== true || !cardName(name) || ['Card', 'Set card'].includes(cardName(name)) || (theirs && !set.rarityOpp)) return '';
    const finish = rarityOf(name) || set.rarity;
    return R.isPlain(finish) ? '' : finish;
  }
  function drawRarities(root, on) {
    for (const card of root.querySelectorAll(visibleCards)) {
      const face = card.querySelector(':scope>.face:not(.old),:scope>.art'), name = cardName(card.getAttribute('aria-label'));
      const visible = on && face && name && !['Card', 'Set card'].includes(name) && !card.classList.contains('down') && (set.rarityOpp || !opponent(card)) && !card.querySelector('[class*=dbte]');
      const id = visible ? finishFor(name, opponent(card)) : '';
      const before = cardLooks.get(card);
      if (before?.face === face && before.id === id && before.name === name && R.intact(before)) continue;
      // A face that has left this card (with the card on its way, or to another card) keeps its layers: they go with it (trial 2,
      // 2026-11-28: a full-foil card flew without its borders).
      R.strip(card, before?.face && before.face.parentElement !== card ? null : before);
      cardLooks.set(card, R.decorate(card, id, { face, name }));
    }
  }
  // The thickness of one sleeved card on the 3D table: a pile shows one edge line per card it holds.
  const pileLooks = new WeakMap();
  const pileT = () => Math.max(0.9, 1 / Math.max(0.05, (cam?.s || 1) * (window.devicePixelRatio || 1))); // one device pixel at the zoom, .9 px at least
  function drawPiles(root, board) {
    for (const cell of board?.querySelectorAll('.od-cell.pile') || []) {
      const card = cell.querySelector(':scope>.od-card'), n = card ? Math.max(0, Number(cell.querySelector('.od-count')?.textContent) || 1) : 0, t = +pileT().toFixed(2);
      const before = pileLooks.get(cell);
      if (before?.n !== n || before?.t !== t) {
        cell.classList.toggle('sp-pile', n > 0);
        cell.style.setProperty('--pile', `${+(n * t).toFixed(2)}px`); cell.style.setProperty('--sp-t', `${t}px`); // exactly one edge per card, counted when zoomed in
        cell.style.setProperty('--sp-pile-shade', (0.25 + 0.004 * Math.min(n, 60)).toFixed(3)); // and its contact shadow
        cell.style.setProperty('--sp-flat', `${n ? Math.min(6, Math.ceil(n / 8)) : 0}px`);
        cell.style.setProperty('--sp-n', String(n)); // the DuelingBook look stacks its piles card by card (db-layout.js)
      }
      if (card && before?.card !== card) {
        cell.style.setProperty('--sp-pile-img', card.style.backgroundImage || 'none'); // the DuelingBook look draws the stack's edge with it
        // The card's colour: its own (--frame, an inline background) at once; else its computed background, read in the next frame, not in
        // the middle of the view's redraw (a read there laid the page out again each time a card came onto a pile: traced 2026-11-29).
        const frame = card.style.getPropertyValue('--frame') || card.style.backgroundColor;
        if (frame) pileColour(root, cell, frame); else pileLater(root, cell, card);
      }
      if (before?.card !== card || before?.n !== n || before?.t !== t) pileLooks.set(cell, { card, n, t });
    }
  }
  function pileColour(root, cell, colour) {
    if (!colour) return;
    cell.style.setProperty('--sp-pile-colour', colour);
  }
  // The sleeves' rim (Customize → Sleeves): each player's own colour of the look, matte. It took the Deck's colour, which is the
  // card's dark ground under DuelingBook's sleeve picture (its own colours cannot be read: another site's picture), so the rim was
  // the colour of the page around it (user, 2026-11-29: "the sleeve button doesn't seem to do anything").
  function sleeveColours(root) {
    const c = colours();
    for (const [key, value] of [['--sp-own-sleeve', c.me], ['--sp-opp-sleeve', c.opp]]) {
      const want = `color-mix(in srgb,${value} 78%,#131720)`;
      if (root.style.getPropertyValue(key) !== want) root.style.setProperty(key, want);
    }
  }
  let pilesLater = [];
  function pileLater(root, cell, card) {
    if (!pilesLater.length) requestAnimationFrame(() => {
      const due = pilesLater; pilesLater = [];
      for (const [r, c, k] of due) if (pileLooks.get(c)?.card === k && k.isConnected) try { pileColour(r, c, getComputedStyle(k).backgroundColor); } catch {}
    });
    pilesLater.push([root, cell, card]);
  }
  function drawCardLooks(root, board, light) {
    const on = L?.on() === true;
    if (on && !cardStyle) {
      cardStyle = document.createElement('style'); cardStyle.textContent = CARD_CSS; document.head.append(cardStyle); R.install();
    }
    root.toggleAttribute('data-sp-look', on);
    root.toggleAttribute('data-sp-sleeves', on && set.sleeves);
    root.toggleAttribute('data-sp-gloss', on && set.sleeves && set.sleeveGloss === true);
    if (!light) {
      if (sleeveImage && on && set.sleeves) {
        if (root._spSleeve !== sleeveImage && /^data:image\/jpeg;base64,[a-z0-9+/=]+$/i.test(sleeveImage)) {
          root.style.setProperty('--sp-back-image', `url("${sleeveImage}")`);
        }
        root._spSleeve = sleeveImage;
      } else if (root._spSleeve) { root.style.removeProperty('--sp-back-image'); root._spSleeve = ''; }
      if (on && set.sleeves) sleeveColours(root);
    }
    if (on) {
      const x = 50 - 26 * Math.cos((set.yaw + set.tilt) * Math.PI / 180) + set.px * 8 + (set.zoom - 1) * 3;
      const y = 22 + set.tilt * 0.75 + set.py * 10;
      const setVar = (key, value) => { if (root.style.getPropertyValue(key) !== value) root.style.setProperty(key, value); };
      // Inherited by every card of the view: not while the camera is being turned (light draws), only once it rests.
      if (!light && !low) { setVar('--sp-light-x', `${x.toFixed(1)}%`); setVar('--sp-light-y', `${y.toFixed(1)}%`); }
      // DBuddy's foils on our cards (its own layers, which it draws by itself) catch the light of our camera at rest: the values its
      // layers fall back to when the pointer is not on them, set on our card, never on its elements.
      if (!light) for (const card of root.querySelectorAll('.od-card:has(> .face [class^="dbte-rarity"], > [class^="dbte-rarity"])')) {
        for (const [k, v] of [['--dbte-fx', `${x.toFixed(1)}%`], ['--dbte-fy', `${y.toFixed(1)}%`], ['--dbte-u', (x / 100).toFixed(3)], ['--dbte-v', (y / 100).toFixed(3)]]) if (card.style.getPropertyValue(k) !== v) card.style.setProperty(k, v);
      }
      setVar('--sp-rim', 'calc(var(--cw,80px) * .018)');
      setVar('--sp-name-size', 'max(7px, calc(var(--cw,80px) * .083))');
      if (!light) drawPiles(root, board);
    }
    if (!light) { drawRarities(root, on); L?.field?.draw(root); }
  }
  addEventListener('dblite-rarity', () => { for (const root of roots()) drawRarities(root, !!L?.on()); });
  // What is printed, as a relief under a light that follows the pointer (SVG filter; only on the card under the pointer).
  let light = null;
  function relief(card, x, y, size = [card.offsetWidth, card.offsetHeight]) {
    if (!light) {
      const svg = new DOMParser().parseFromString('<svg width="0" height="0" aria-hidden="true" style="position:absolute"><filter id="dblite-sp-relief" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .4 .5 .1 0 0" result="h"/><feGaussianBlur in="h" stdDeviation=".7" result="b"/><feSpecularLighting in="b" surfaceScale="3.2" specularConstant=".4" specularExponent="24" lighting-color="#fff6e0" result="s"><fePointLight x="100" y="60" z="80"/></feSpecularLighting><feComposite in="s" in2="SourceGraphic" operator="in" result="c"/><feComposite in="SourceGraphic" in2="c" operator="arithmetic" k1="0" k2=".94" k3=".5" k4="0"/></filter></svg>', 'text/html').querySelector('svg');
      light = svg.querySelector('fePointLight');
      document.body.append(svg);
    }
    const big = card.closest('.od-cell') ? 3 : 1; light.setAttribute('x', Math.round((x + 1) / 2 * size[0] * big)); light.setAttribute('y', Math.round((y + 1) / 2 * size[1] * big)); light.setAttribute('z', 80 * big);
    const face = card.querySelector(':scope>.face>canvas');
    if (card.querySelector(':scope>.sp-relief') || !face?.width || !card.closest('.od-cell')) return;
    // The picture, and the name, each a layer of its own.
    const k = face.width / 813, zoom = Math.max(1, cam?.s || 1) * canvasDpr();
    const part = (sx, sy, sw, sh, h) => {
      const c = document.createElement('canvas'), box = document.createElement('div');
      c.width = Math.max(1, Math.round(sw * Math.min(k, size[0] * zoom / 813)));
      c.height = Math.max(1, Math.round(sh * Math.min(k, size[1] * zoom / 1185)));
      c.getContext('2d')?.drawImage(face, sx * k, sy * k, sw * k, sh * k, 0, 0, c.width, c.height);
      box.className = 'sp-relief'; box.style.cssText = `left:${sx / 8.13}%;top:${sy / 11.85}%;width:${sw / 2.71}%;height:${sh / 3.95}%;--h:${h}px`;
      box.append(c); card.append(box);
    };
    // Off (user, 2026-12-02): the picture and the name lifted off the card looked wrong (a doubled reflection, the name over the
    // Watcher's notes); the print stays on the card, lit by the pointer's light. `part` stays for a later trial.
    void part;
  }
  // Called after every drawing of the view, and when its size, look or these settings change.
  function cameraTransform(P, s) {
    const zoom = s.toFixed(4);
    return `perspective(${P}px) rotateX(${set.tilt}deg) rotateZ(${set.yaw}deg) scale3d(${zoom},${zoom},${zoom})`;
  }
  function seat(node, P, s, x, y) {
    const way = cameraTransform(P, s), at = `${x}px ${y}px`;
    if (node.dataset.seat !== way + at) { node.dataset.seat = way + at; node.style.setProperty('transform', way, 'important'); node.style.setProperty('translate', at, 'important'); }
  }
  let layerSeat = null, turning = 0, turnFrame = 0;
  // While the board is turned by hand only its camera is drawn again, once a frame.
  function turn() {
    if (turnFrom === null) turnFrom = set.yaw;
    cam?.root.classList.add('sp-turning'); clearTimeout(turning); turning = setTimeout(() => { document.querySelectorAll('.sp-turning').forEach(n => n.classList.remove('sp-turning')); draw(); const turned = set.yaw !== turnFrom; turnFrom = null; if (turned) refit(); }, 160);
    turnFrame ||= requestAnimationFrame(() => { turnFrame = 0; draw(true); });
  }
  // After a turn, a zoom or a pan the whole board stays in sight, above the hand (the Deck went under the hand and the Graveyard past
  // the stage's edge on a turned table): the zoom is lowered to fit, in 240 ms; the turn is kept. Never tighter than the first view.
  // Only a turn is followed (a zoom or a pan is the player's own choice of view); a zoom that cannot make it fit is not applied.
  let fitting = 0, turnFrom = null;
  function corners() {
    const out = [[-cam.W / 2, 0], [cam.W / 2, 0], [-cam.W / 2, cam.H], [cam.W / 2, cam.H]].map(([x, y]) => toScreen(x, y));
    return { l: Math.min(...out.map(p => p[0])), r: Math.max(...out.map(p => p[0])), t: Math.min(...out.map(p => p[1])), b: Math.max(...out.map(p => p[1])) };
  }
  function refit() {
    if (!cam || fitting || !active(host())) return;
    const st = cam.stage, hand = st.querySelector(':scope>.od-hand')?.offsetHeight || 0, mine = { yaw: set.yaw, zoom: set.zoom, px: set.px, py: set.py };
    Object.assign(set, { yaw: 0, zoom: 1, px: 0, py: 0 }); draw(true); const home = corners();
    const room = { l: Math.min(12, home.l), r: Math.max(st.clientWidth - 12, home.r), t: Math.min(12, home.t), b: Math.max(st.clientHeight - hand - 12, home.b) };
    const fits = () => { const c = corners(); return c.l >= room.l - .5 && c.r <= room.r + .5 && c.t >= room.t - .5 && c.b <= room.b + .5; };
    Object.assign(set, mine); draw(true);
    // The largest zoom that fits, found in a few halvings (stepping down drew the board up to twenty times: 65-76 ms, traced).
    let to = set.zoom, ok = fits();
    if (!ok) { set.zoom = 0.6; draw(true); ok = fits(); if (ok) { let lo = 0.6, hi = mine.zoom; for (let i = 0; i < 6; i++) { const mid = (lo + hi) / 2; set.zoom = mid; draw(true); if (fits()) lo = mid; else hi = mid; } to = lo; } }
    set.zoom = mine.zoom; draw(true);
    if (!ok || to >= mine.zoom) return;
    const at = performance.now(), from = mine.zoom, go = now => {
      const f = still() ? 1 : Math.min(1, (now - at) / 240); set.zoom = from + (to - from) * ease(f); draw(true);
      if (f < 1) fitting = requestAnimationFrame(go); else { fitting = 0; draw(); save(); }
    };
    fitting = requestAnimationFrame(go);
  }
  let seenFrom = '', leanStyle = null;
  function lean(tilt) {
    const rule = `html.dblite-sp body>.dblite-own-ghost:not(.sent){--sp-lean:${tilt}deg}`;
    if (!leanStyle) { leanStyle = document.createElement('style'); leanStyle.id = 'dblite-space-lean'; document.head.append(leanStyle); }
    if (leanStyle.textContent !== rule) leanStyle.textContent = rule;
  }
  // The board's boxes, read once per layout and kept: read at each drawing, right after the view had built its board, they laid the
  // whole page out again in the middle of every redraw (3-8 ms a draw or a Summon, 26 ms opening a list: traced 2026-11-29). Read
  // again when what places them changes (the window, the view's layout numbers, classes and data, the board's cells), and when one of
  // the boxes is resized by anything else: a ResizeObserver answers after the page is laid out and before it is painted, so the board
  // is seated again there, with its new boxes, before anything is seen.
  const geos = new WeakMap(), geoSizes = new WeakMap(), geoSeen = new WeakSet();
  let geoWatch = null;
  function geoKey(root, board) {
    const s = root.style, stage = board.parentElement; let vars = '';
    for (let i = 0; i < s.length; i++) { const k = s[i]; if (k.startsWith('--') && !k.startsWith('--sp-') && !k.startsWith('--dbte')) vars += `${k}:${s.getPropertyValue(k)};`; }
    const data = Object.entries(root.dataset).filter(([k]) => k !== 'spaceOf').map(([k, v]) => `${k}=${v}`).join();
    return [innerWidth, innerHeight, root.className, data, stage?.className, board.style.left, board.style.top, board.childElementCount, vars].join('|');
  }
  function watchGeo(root, board) {
    if (typeof ResizeObserver !== 'function') return;
    geoWatch ||= new ResizeObserver(entries => {
      let moved = false;
      for (const e of entries) {
        const box = e.borderBoxSize?.[0], size = box ? `${box.inlineSize}x${box.blockSize}` : `${e.contentRect.width}x${e.contentRect.height}`;
        if (geoSizes.get(e.target) === size) continue;
        const first = !geoSizes.has(e.target); geoSizes.set(e.target, size); if (first) continue;
        moved = true; for (const r of roots()) if (r.contains(e.target)) geos.delete(r);
      }
      if (moved) { try { draw(); } catch (error) { console.warn('Spellspeed:', error); } }
    });
    const stage = board.parentElement;
    for (const node of [board, stage, ...(stage ? stage.querySelectorAll(':scope>:is(.od-hand,.od-opphand)') : [])]) if (node && !geoSeen.has(node)) { geoSeen.add(node); geoWatch.observe(node); }
  }
  function geometry(root, board) {
    const key = geoKey(root, board), was = geos.get(root);
    if (was && was.key === key && was.board === board && was.piles.every(([cell]) => cell.parentElement === board)) return was;
    // Everything this drawing reads of the page, read here at once, before it writes (each read after a write made the browser
    // restyle the whole view again: 4 times per drawing, measured on a turn of the table).
    const W = board.offsetWidth, H = board.offsetHeight, stage = board.parentElement, sb = stage.getBoundingClientRect();
    // Every cell's middle in the board's own units (place()); the stage's box on the screen (onStage()).
    const cells = new Map([...board.querySelectorAll(':scope>.od-cell')].map(cell => [cell, [cell.offsetLeft + cell.offsetWidth / 2, cell.offsetTop + cell.offsetHeight / 2]]));
    const geo = { key, board, W, H, stageW: stage.clientWidth, stageH: stage.clientHeight, boardX: board.offsetLeft, boardY: board.offsetTop, stageX: stage.offsetLeft, stageY: stage.offsetTop, cells, stageBox: { left: sb.left, top: sb.top },
      piles: [...board.querySelectorAll('.od-cell.pile')].map(cell => [cell, ...(cells.get(cell) || [cell.offsetLeft + cell.offsetWidth / 2, cell.offsetTop + cell.offsetHeight / 2])]).map(([cell, x, y]) => [cell, x - W / 2, y - H / 2]) };
    if (W && H) geos.set(root, geo); else geos.delete(root);
    watchGeo(root, board);
    return geo;
  }
  // The duel view owns the zone badge and reconciles it on every redraw. Its 3D copy belongs to the card.
  function drawCounters(board, enabled) {
    for (const badge of board?.querySelectorAll('.od-cell>.od-cnt,.od-card>.sp-card-counter') || []) {
      if (badge.classList.contains('sp-card-counter')) {
        if (!enabled || !badge.parentElement.parentElement.querySelector(':scope>.od-cnt')) badge.remove();
      } else if (enabled) {
        const card = badge.parentElement.querySelector(':scope>.od-card:not(.under,.od-under)');
        if (!card) continue;
        const copy = card.querySelector(':scope>.sp-card-counter');
        if (copy) {
          if (copy.textContent !== badge.textContent) { copy.textContent = badge.textContent; copy.title = badge.title; }
        } else {
          const counter = badge.cloneNode(true); counter.classList.add('sp-card-counter'); card.append(counter);
        }
      }
    }
  }
  function draw(light = false) {
    const now = host(), all = roots();
    let seated = false;
    for (const root of all) {
      const board = boardOf(root), want = active(root) && board ? set.cards ? 'cards' : 'on' : null;
      if (!light) drawCounters(board, !!want);
      drawCardLooks(root, board, light);
      if (!want) { board?.querySelector(':scope>.sp-mat')?.remove(); if (root.dataset.space) { delete root.dataset.space; if (board) { delete board.dataset.seat; board.style.removeProperty('transform'); board.style.removeProperty('translate'); } } continue; }
      // The mat under the board, border included: it carries the field picture (looks.js).
      if (!board.querySelector(':scope>.sp-mat')) { const mat = document.createElement('div'); mat.className = 'sp-mat'; mat.setAttribute('aria-hidden', 'true'); board.prepend(mat); }
      if (!style) { style = document.createElement('style'); style.id = 'dblite-space'; style.textContent = CSS; document.head.append(style); }
      if (root.dataset.space !== want) root.dataset.space = want;
      const geo = geometry(root, board), { W, H, stageW, stageH, boardX, boardY, piles } = geo, stage = board.parentElement, a = set.tilt * Math.PI / 180, P = Math.max(700, Math.round(H * 2 * Math.max(1, set.zoom * 0.8)));
      if (!W || !H) continue;
      if (root === now) seated = true;
      // It grows as far as its near and far edges stay in the room of the flat board; then the player's own zoom, turn and place.
      const half = H / 2, sa = Math.sin(a), ca = Math.cos(a), wide = W + 30 + (set.props.length ? W * 0.2 : 0);
      const reach = k => [half * k * ca / (1 + half * k * sa / P), half * k * ca / Math.max(0.15, 1 - half * k * sa / P), wide * k / Math.max(0.15, 1 - half * k * sa / P)];
      let fit = 0.45; while (fit < 1.4) { const [far, near, broad] = reach(fit + 0.01); if (far + near > H || broad > stageW - 20) break; fit += 0.01; }
      const [far, near] = reach(fit), s = fit * set.zoom, left = Math.round(set.px * stageW), up = Math.round((far - near) / 2 + set.py * stageH), turn = set.yaw * Math.PI / 180, cy = Math.cos(turn), sy = Math.sin(turn), c = colours();
      // On the board itself, not as inherited values: those would style every card again at each turn.
      seat(board, P, s, left, up); if (root === now) layerSeat = [P, s, left, up];
      if (!light) for (const [k, v] of Object.entries({ '--sp-table': c.table, '--sp-page': c.page, '--sp-edge': c.lines })) if (root.style.getPropertyValue(k) !== v) root.style.setProperty(k, v);
      if (!light) {
      const td = Math.tan(a).toFixed(3); if (board.style.getPropertyValue('--td') !== td) board.style.setProperty('--td', td);
      const un = `${-set.yaw}deg`; if (board.style.getPropertyValue('--un') !== un) board.style.setProperty('--un', un);
      const tilt = `${set.tilt}deg`; if (board.style.getPropertyValue('--sp-tilt') !== tilt) board.style.setProperty('--sp-tilt', tilt);
      // Cards lie higher above the mat the steeper the table, so a tipped or settling card never dips into it (seen at 60 degrees).
      const lift = `${(2 + 6 * set.tilt / 60).toFixed(1)}px`; if (board.style.getPropertyValue('--sp-lift') !== lift) board.style.setProperty('--sp-lift', lift);
      const wants = `${set.table},${set.finish},${fine()}`;
      if (root.dataset.spaceOf !== wants) {
        root.dataset.spaceOf = wants;
        const keep = (k, v) => v ?? (root.style.getPropertyValue(k) || 'none');
        for (const [k, v] of Object.entries({ '--sp-wood': set.table === 'none' ? 'none' : keep('--sp-wood', surface(set.table)), '--sp-wood-tone': TONES[set.table] || '#0000', '--sp-tile': ({ stone: '760px', leather: '230px' })[set.table] || '420px', '--sp-cloth': keep('--sp-cloth', surface('cloth')), '--sp-finish': set.finish === 'linen' ? keep('--sp-finish', surface('linen')) : 'none', '--sp-shine': set.finish === 'gloss' ? '.42' : set.finish === 'linen' ? '.2' : '0' })) root.style.setProperty(k, v);
      }
      // Laid by hand: hardly turned, each card in its own way.
      for (const card of board.querySelectorAll('.od-cell:not(.pile)>.od-card[data-card-id]')) {
        const id = card.dataset.cardId; if (card.dataset.laid === id) continue; card.dataset.laid = id;
        let h = 0; for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0;
        card.style.setProperty('--nr', `${((h % 200) / 100 - 1) * 1.1}deg`); card.style.setProperty('--nx', `${((h >>> 8) % 30) / 10 - 1.5}px`); card.style.setProperty('--ny', `${((h >>> 16) % 30) / 10 - 1.5}px`);
      }
      }
      // The piles' places read first, then their classes and counts written (reading after each write made the browser lay the page out
      // again for every pile).
      const ex = P * sa * sy / s, ey = P * sa * cy / s, cw = parseFloat(root.style.getPropertyValue('--cw')) || 80;
      for (const [cell, cx, cy0] of piles) {
        const right = ex > cx, away = ey < cy0;
        if (cell.classList.contains('sp-right') !== right) cell.classList.toggle('sp-right', right); if (cell.classList.contains('sp-far') !== away) cell.classList.toggle('sp-far', away);
        // Every pile's count as large as the others on the screen: 20 px, wherever the camera is.
        if (!light) { const X = cx * s, Y = cy0 * s, v = X * sy + Y * cy, w = (P - v * sa) / P, size = Math.max(13, cw * 0.21) + 8, pk = (20 / (size * s / w)).toFixed(3); if (cell.style.getPropertyValue('--pk') !== pk) cell.style.setProperty('--pk', pk); }
      }
      if (root === now) {
        board.classList.toggle('sp-back', cy < 0);
        const x = boardX + left, y = boardY + up, size = `${W},${H},${P},${s.toFixed(4)},${set.tilt},${set.yaw},${x},${y},${stageW},${stageH}`;
        const moved = !cam || cam.key !== size || cam.stage !== stage || cam.board !== board;
        if (duelCoin && (duelCoin.root !== root || duelCoin.duel !== window.duelId)) { duelCoin = null; dirty = 1; }
        cam = { key: size, stage, board, root, W, H, P, s, cos: ca, sin: sa, cy, sy, ox: x + W / 2, oy: y + half, unit: parseFloat(root.style.getPropertyValue('--cw')) || W / 9, geo };
        if (layer?.isConnected) seat(layer, P, s, left, up);
        if (moved || dirty || (gl && canvasHasInk && (canvas.parentElement !== stage || canvasSizeChanged(stageW, stageH)))) paint();
        viewControls();
      }
    }
    const html = document.documentElement; if (html.classList.contains('dblite-sp') !== !!active(now)) html.classList.toggle('dblite-sp', !!active(now));
    // The dragged card's lean, in a rule of its own for that card alone (set on <html>, it styled the whole page again at each turn).
    if (!light && active(now)) lean(set.tilt);
    // Seated above from its kept boxes: not read again after the writes (a host outside the roots is still read).
    if (!active(now) || !(seated || !all.includes(now) && boardOf(now)?.offsetWidth)) {
      canvas?.remove(); layer?.remove(); layer = null; cam = null; cleanReadouts(); clearTimeout(slow); slow = 0; viewUi?.remove();
      if (held) { clearTimeout(held.menu); held = null; }
      closeMenu(); hoverObject(null, -1);
    }
    const view = `${set.yaw},${set.tilt},${set.zoom},${set.px},${set.py},${light}`; if (cam && view !== seenFrom) { seenFrom = view; try { window.DBLiteCast?.turned?.(light); } catch (error) { console.warn('Spellspeed:', error); } } // optional: the table's own work goes on (review #15)

    coinChip();
    sampleTable(light);
    // The first Full show play compiled the table's shaders in its own frame (a long task): they are made while the page is idle.
    if (cam && !canvas && !warming && window.requestIdleCallback) { warming = true; requestIdleCallback(() => { warming = false; if (cam && !canvas) start(); }, { timeout: 3000 }); }
  }

  // ---------- Surfaces, made once and kept ----------
  const surfaces = new Map();
  // Twice as fine on a sharp screen or near the table.
  const fine = () => !low && ((window.devicePixelRatio || 1) >= 1.5 || set.zoom >= 1.5);
  // Built away from the page's frames (it took one task of 236-298 ms): in a worker on an OffscreenCanvas, else in idle slices of
  // 8 ms at most; kept as a PNG blob in this browser (IndexedDB), so a later visit only reads it back. Until it is there the table
  // shows its previous surface, or its plain colour, and the new one fades in over 160 ms.
  const SURFACE_VERSION = 1, TONES = { wood: '#7a5132', walnut: '#3d281b', felt: '#1c4a35', leather: '#4b2a1f', stone: '#3f4148' }, making = new Set();
  function surfaceGrid() { const grid = new Float32Array(65536); let seed = 7; for (let i = 0; i < 65536; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; grid[i] = seed / 4294967296; } return grid; }
  // The rows from..to of a tile N wide, into d (RGBA). Self-contained: it also runs in the worker.
  function surfaceRows(kind, N, d, grid, from, to) {
    const noise = (u, v, n, m = n) => { const a = Math.floor(u), b = Math.floor(v), f = u - a, g = v - b, s = f * f * (3 - 2 * f), q = g * g * (3 - 2 * g), at = (i, j) => grid[(((i % n) + n) % n) * 251 + (((j % m) + m) % m) * 17 & 65535]; return (at(a, b) * (1 - s) + at(a + 1, b) * s) * (1 - q) + (at(a, b + 1) * (1 - s) + at(a + 1, b + 1) * s) * q; };
    const layers = (px, py, n, m, k) => { let o = 0, w = 0.5, z = 0; for (let i = 0; i < k; i++) { const p = 2 ** i; o += noise(px / N * n * p, py / N * m * p, n * p, m * p) * w; z += w; w /= 2; } return o / z; };
    const mix = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);
    for (let py = from; py < to; py++) for (let px = 0; px < N; px++) {
      let c = [0, 0, 0], a = 255; const fine = noise(px, py, N);
      if (kind === 'wood' || kind === 'walnut') {
        // Four boards, each with its own tone and grain.
        const plank = Math.floor(py / N * 4), edge = Math.min(py % (N / 4), N / 4 - 1 - py % (N / 4)), grain = layers(px, py + plank * 131, 4, 64, 3), wave = Math.sin((layers(px + plank * 211, py, 3, 8, 3) * 9 + py / N * 26) * Math.PI) * 0.5 + 0.5, tone = grid[plank * 97 + 5];
        c = kind === 'wood' ? mix([96, 62, 34], [158, 112, 66], grain * 0.75 + wave * 0.25) : mix([38, 24, 17], [92, 60, 40], grain * 0.75 + wave * 0.25);
        const k = (0.86 + tone * 0.2) * (edge < 1.5 ? 0.5 : 1) * (0.95 + fine * 0.1); c = c.map(v => v * k);
      } else if (kind === 'felt') { const k = 0.78 + layers(px, py, 24, 24, 4) * 0.28 + (fine - 0.5) * 0.26; c = [24, 66, 48].map(v => v * k); }
      else if (kind === 'leather') { const l = layers(px, py, 40, 40, 2), crease = Math.abs(l - 0.5) * 2, k = 0.72 + Math.min(1, crease * 2.6) * 0.34 + (fine - 0.5) * 0.06; c = [74, 41, 30].map(v => v * k); }
      else if (kind === 'stone') { const b = layers(px, py, 5, 5, 5), vein = Math.max(0, 1 - Math.abs(layers(px + 90, py + 40, 4, 4, 4) - 0.5) * 70); c = mix([44, 46, 52], [84, 86, 92], b).map(v => v + vein * 26 + (fine - 0.5) * 10); }
      else if (kind === 'linen') { const k = (Math.sin(px / N * Math.PI * 2 * 32) + Math.sin(py / N * Math.PI * 2 * 32)) / 2 + (fine - 0.5) * 0.6; c = k > 0 ? [255, 255, 255] : [0, 0, 0]; a = Math.abs(k) * 11; }
      else { const k = ((px + py) % 4 < 2 ? 0.5 : -0.5) + (fine - 0.5) * 1.2; c = k > 0 ? [255, 255, 255] : [0, 0, 0]; a = Math.abs(k) * 15; }
      const i = (py * N + px) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = a;
    }
  }
  let surfaceDB = null;
  function surfaceStore(mode, run) {
    if (!window.indexedDB) return Promise.resolve(null);
    surfaceDB ||= new Promise((done, fail) => { const r = indexedDB.open('spellspeed-surfaces', 1); r.onupgradeneeded = () => r.result.createObjectStore('surfaces'); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
    return surfaceDB.then(db => new Promise((done, fail) => { const tx = db.transaction('surfaces', mode), q = run(tx.objectStore('surfaces')); tx.oncomplete = () => done(q.result); tx.onerror = tx.onabort = () => fail(tx.error); }));
  }
  function surfaceInWorker(kind, N) {
    if (typeof OffscreenCanvas !== 'function' || !window.Worker) return Promise.resolve(null);
    const source = `self.onmessage = async ({ data: [kind, N] }) => {
      try { const d = new Uint8ClampedArray(N * N * 4); (${surfaceRows})(kind, N, d, (${surfaceGrid})(), 0, N);
        const c = new OffscreenCanvas(N, N); c.getContext('2d').putImageData(new ImageData(d, N, N), 0, 0); self.postMessage({ blob: await c.convertToBlob({ type: 'image/png' }) });
      } catch (error) { self.postMessage({ error: String(error) }); }
    };`;
    return new Promise(done => {
      const address = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      let worker, timer;
      const finish = value => { clearTimeout(timer); worker?.terminate(); URL.revokeObjectURL(address); done(value); };
      try { worker = new Worker(address); } catch { finish(null); return; }
      worker.onmessage = event => finish(event.data?.blob || null);
      worker.onerror = event => { event.preventDefault(); finish(null); };
      timer = setTimeout(() => finish(null), 20000);
      worker.postMessage([kind, N]);
    });
  }
  async function surfaceInSlices(kind, N) {
    const grid = surfaceGrid(), d = new Uint8ClampedArray(N * N * 4), rest = () => new Promise(go => window.requestIdleCallback ? requestIdleCallback(go, { timeout: 60 }) : setTimeout(go, 0));
    for (let row = 0; row < N;) { await rest(); const end = performance.now() + 8; while (row < N && performance.now() < end) { surfaceRows(kind, N, d, grid, row, Math.min(N, row + 2)); row += 2; } }
    const cv = document.createElement('canvas'); cv.width = cv.height = N; const x = cv.getContext('2d'); if (!x) return null;
    x.putImageData(new ImageData(d, N, N), 0, 0);
    return new Promise(done => cv.toBlob(done, 'image/png'));
  }
  async function makeSurface(kind, big, id) {
    const N = (kind === 'linen' || kind === 'cloth' ? 128 : 512) * (big ? 2 : 1), key = `${id}:${SURFACE_VERSION}`;
    let blob = await surfaceStore('readonly', store => store.get(key)).catch(() => null);
    if (!(blob instanceof Blob)) {
      blob = await surfaceInWorker(kind, N) || await surfaceInSlices(kind, N);
      if (blob) surfaceStore('readwrite', store => store.put(blob, key)).catch(() => {});
    }
    if (!blob) return 'none';
    const surfaceURL = URL.createObjectURL(blob);
    return `url("${surfaceURL}")`;
  }
  // null while it is being made (the caller keeps what it shows).
  function surface(kind, big = fine()) {
    const id = `${kind}${big ? '2' : ''}`;
    if (surfaces.has(id)) return surfaces.get(id);
    if (typeof ImageData === 'undefined' || typeof Uint8ClampedArray === 'undefined') { surfaces.set(id, 'none'); return 'none'; }
    if (!making.has(id)) {
      making.add(id);
      makeSurface(kind, big, id).catch(() => 'none').then(value => { surfaces.set(id, value); making.delete(id); surfaceReady(); });
    }
    return null;
  }
  function surfaceReady() {
    for (const root of roots()) delete root.dataset.spaceOf;
    draw();
    if (!still()) try { cam?.board.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out', pseudoElement: '::before' }); } catch {}
  }

  // ---------- Meshes: position, normal, colour, gloss (below 0: gives its own light) ----------
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const meshes = new Map();
  function builder() {
    const out = [];
    const tri = (a, b, c, col, gloss, na, nb, nc) => {
      const u = b.map((v, i) => v - a[i]), v = c.map((w, i) => w - a[i]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], len = Math.hypot(...n) || 1, flat = n.map(x => x / len);
      for (const [p, q] of [[a, na], [b, nb], [c, nc]]) out.push(...p, ...(q || flat), ...col, gloss);
    };
    const quad = (a, b, c, d, col, gloss, n) => { tri(a, b, c, col, gloss, n?.[0], n?.[1], n?.[2]); tri(a, c, d, col, gloss, n?.[0], n?.[2], n?.[3]); };
    // A turned shape: [radius, height] from bottom to top.
    const lathe = (profile, col, gloss = 0.3, seg = 28, at = [0, 0, 0], hard = false) => {
      for (let i = 0; i + 1 < profile.length; i++) {
        const [r0, h0] = profile[i], [r1, h1] = profile[i + 1], dr = r1 - r0, dh = h1 - h0, len = Math.hypot(dr, dh) || 1, nz = -dr / len, nr = dh / len;
        for (let k = 0; k < seg; k++) {
          const p = [k, k + 1].map(j => j / seg * Math.PI * 2), pt = (r, h, q) => [at[0] + Math.cos(q) * r, at[1] + Math.sin(q) * r, at[2] + h], nn = q => [Math.cos(q) * nr, Math.sin(q) * nr, nz];
          quad(pt(r0, h0, p[0]), pt(r0, h0, p[1]), pt(r1, h1, p[1]), pt(r1, h1, p[0]), col, gloss, hard ? null : [nn(p[0]), nn(p[1]), nn(p[1]), nn(p[0])]);
        }
      }
    };
    const ball = (r, at, col, gloss, bottom = -1) => { const pr = []; for (let i = 0; i <= 14; i++) { const q = -Math.PI / 2 + Math.PI * i / 14; if (Math.sin(q) >= bottom) pr.push([Math.cos(q) * r, Math.sin(q) * r]); } lathe(pr, col, gloss, 24, at); };
    // A spike leaning from its foot: six sides and a point.
    const spike = (x, y, r, h, lean, way, col, gloss) => {
      const tip = [x + Math.cos(way) * lean, y + Math.sin(way) * lean, h], ring = (k, z) => Array.from({ length: 6 }, (_, i) => { const q = i / 6 * Math.PI * 2; return [x + Math.cos(way) * lean * z / h + Math.cos(q) * k, y + Math.sin(way) * lean * z / h + Math.sin(q) * k, z]; }), a = ring(r * 0.82, 0), b = ring(r, h * 0.72);
      for (let i = 0; i < 6; i++) { const j = (i + 1) % 6, light = col.map(v => Math.min(1, v * (0.82 + (i % 3) * 0.16))); quad(a[i], a[j], b[j], b[i], light, gloss); tri(b[i], b[j], tip, light, gloss); }
    };
    // A cube with rounded edges, and its pips.
    const die = (size, at, col, pip, turn = 0) => {
      const h = size / 2, r = size * 0.16, N = 8, put = (p) => { const c = p.map(v => Math.max(-h + r, Math.min(h - r, v))), d = p.map((v, i) => v - c[i]), len = Math.hypot(...d) || 1, n = d.map(v => v / len), q = c.map((v, i) => v + n[i] * r), co = Math.cos(turn), si = Math.sin(turn), spin = v => [v[0] * co - v[1] * si, v[0] * si + v[1] * co, v[2]]; return [spin(q).map((v, i) => v + at[i]), spin(n)]; };
      const faces = [[1, [0, 0, 1], [1, 0, 0]], [6, [0, 0, -1], [1, 0, 0]], [2, [0, -1, 0], [1, 0, 0]], [5, [0, 1, 0], [1, 0, 0]], [3, [1, 0, 0], [0, 1, 0]], [4, [-1, 0, 0], [0, 1, 0]]];
      const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]] };
      for (const [value, n, u] of faces) {
        const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], spot = (i, j) => put(n.map((x, k) => x * h + u[k] * (i / N * 2 - 1) * h + v[k] * (j / N * 2 - 1) * h));
        for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const q = [spot(i, j), spot(i + 1, j), spot(i + 1, j + 1), spot(i, j + 1)]; quad(...q.map(x => x[0]), col, 0.5, q.map(x => x[1])); }
        for (const [a, b] of PIPS[value]) { const mid = n.map((x, k) => x * (h + size * 0.004) + u[k] * a * h * 0.5 + v[k] * b * h * 0.5), rad = size * (value === 1 ? 0.12 : 0.085); for (let k = 0; k < 14; k++) { const [p, q] = [k, k + 1].map(m => m / 14 * Math.PI * 2), rim = t => mid.map((x, i) => x + (u[i] * Math.cos(t) + v[i] * Math.sin(t)) * rad), co = Math.cos(turn), si = Math.sin(turn), place = w => [w[0] * co - w[1] * si + at[0], w[0] * si + w[1] * co + at[1], w[2] + at[2]]; tri(place(mid), place(rim(p)), place(rim(q)), pip, 0.1); } }
      }
    };
    return { out, tri, quad, lathe, ball, spike, die };
  }
  const BRASS = [0.72, 0.53, 0.24], WOOD = [0.36, 0.22, 0.13], STONE = [0.52, 0.52, 0.55], IVORY = [0.93, 0.9, 0.82], IRON = [0.2, 0.21, 0.24];
  function medal(b) {
    const COPPER = [0.43, 0.18, 0.12], INK = [0.12, 0.075, 0.04];
    b.lathe([[0, -.043], [.37, -.043], [.42, -.024], [.42, .024], [.37, .044], [0, .044]], BRASS, .5, 48);
    b.lathe([[0, -.046], [.3, -.046]], COPPER, .5, 48);
    b.lathe([[.32, .047], [0, .047]], IVORY, .43, 48);
    const tile = (x0, y0, x1, y1, z, colour) => {
      const vertices = [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
      b.quad(...(z < 0 ? vertices.reverse() : vertices), colour, -.1);
    };
    // The two stamped letters face the viewer on their respective sides.
    tile(-.183, -.2, -.105, .2, .051, INK);
    tile(.105, -.2, .183, .2, .051, INK);
    tile(-.11, -.038, .11, .038, .051, INK);
    tile(-.19, -.2, .19, -.122, -.05, IVORY);
    tile(-.044, -.124, .044, .205, -.05, IVORY);
  }
  const SHAPES = {
    candle(b) { b.lathe([[0, 0], [0.34, 0], [0.36, 0.05], [0.3, 0.08], [0.16, 0.09], [0.14, 0.16], [0.17, 0.2]], BRASS, 0.7); b.lathe([[0.125, 0.16], [0.125, 0.78], [0.11, 0.81], [0.05, 0.79], [0, 0.79]], IVORY, 0.15); b.lathe([[0.012, 0.79], [0.012, 0.85]], IRON, 0, 8); },
    flame(b) { b.lathe([[0, 0], [0.045, 0.06], [0.04, 0.12], [0.018, 0.21], [0, 0.27]], [1, 0.78, 0.36], -1, 16); },
    lamp(b, c) { b.lathe([[0.2, 0.1], [0.2, 0.64]], [1, 0.8, 0.46].map((v, i) => v * 0.6 + c[i] * 0.4), -0.75, 6, [0, 0, 0], true); },
    dark(b) { b.lathe([[0.2, 0.1], [0.2, 0.64]], [0.2, 0.19, 0.2], 0.8, 6, [0, 0, 0], true); },
    sand(b) { b.lathe([[0, 0], [1, 0], [0.55, 0.55], [0, 1]], [0.85, 0.65, 0.37], -.1, 20); },
    stream(b) { b.lathe([[.017, 0], [.017, 1]], [.88,.7,.44], -.1, 8); },
    wine(b) { b.lathe([[0, 0], [1, 0]].reverse(), [0.42, 0.07, 0.12], 0.8, 24); b.lathe([[1, 0], [0, 0.001]], [0.42, 0.07, 0.12], 0.8, 24); },
    band(b, c) { b.lathe([[0.36, -0.02], [0.375, 0], [0.36, 0.02]], c, 0.9, 32); },
    top(b, c) { b.lathe([[0, 0], [0.05, 0.06], [0.3, 0.3], [0.33, 0.36], [0.28, 0.42], [0.1, 0.46], [0.045, 0.5], [0.045, 0.72], [0, 0.74]], WOOD, 0.6); b.lathe([[0.31, 0.32], [0.335, 0.36], [0.31, 0.39]], c, 0.9, 32); for (let i = 0; i < 4; i++) { const q = i * Math.PI / 2; b.lathe([[0.04, 0.425], [0.03, 0.45], [0, 0.455]], c, 0.6, 8, [Math.cos(q) * 0.18, Math.sin(q) * 0.18, 0]); } },
    spinner(b, c) { b.lathe([[0, 0.02], [0.16, 0.02], [0.17, 0.08], [0.16, 0.14], [0, 0.14]], IRON, 0.9, 20); b.lathe([[0.09, 0.14], [0.09, 0.17], [0, 0.18]], BRASS, 0.9, 16); for (let i = 0; i < 3; i++) { const q = i / 3 * Math.PI * 2, x = Math.cos(q) * 0.36, y = Math.sin(q) * 0.36; b.lathe([[0, 0.03], [0.19, 0.03], [0.2, 0.08], [0.19, 0.13], [0.11, 0.13], [0.1, 0.11], [0, 0.11]], c.map(v => v * 0.8), 0.7, 20, [x, y, 0]); b.lathe([[0, 0.04], [0.1, 0.04], [0.09, 0.12], [0, 0.12]], IRON, 0.9, 12, [x * 0.5, y * 0.5, 0]); } },
    bell(b) { b.lathe([[0.36, 0], [0.33, 0.04], [0.27, 0.1], [0.22, 0.26], [0.17, 0.4], [0.08, 0.47], [0, 0.48]], BRASS, 1); b.lathe([[0.03, 0.47], [0.03, 0.54], [0.07, 0.58], [0.06, 0.7], [0.02, 0.74], [0, 0.74]], WOOD, 0.5); b.ball(0.06, [0, 0, 0.04], IRON, 0.8); },
    crystal(b, c) { b.lathe([[0, 0], [0.42, 0], [0.36, 0.08], [0.12, 0.13], [0, 0.13]], STONE, 0.1, 9, [0, 0, 0], true); b.spike(0, 0, 0.16, 1.05, 0.05, 1, c, 0.9); b.spike(0.18, 0.05, 0.1, 0.68, 0.2, 0.3, c, 0.9); b.spike(-0.17, 0.06, 0.11, 0.76, 0.2, 2.8, c, 0.9); b.spike(0.02, -0.18, 0.09, 0.5, 0.17, -1.5, c, 0.9); b.spike(-0.08, 0.2, 0.08, 0.56, 0.15, 1.9, c, 0.9); },
    orb(b, c) { b.lathe([[0, 0], [0.32, 0], [0.32, 0.06], [0.2, 0.1], [0.13, 0.2], [0.2, 0.28], [0.24, 0.32], [0.2, 0.33]], BRASS, 0.7); b.ball(0.33, [0, 0, 0.6], c.map(v => v * 0.75), 1.4); },
    hourglass(b) {
      for (const z of [0, .94]) b.lathe([[0, z], [.31, z], [.33, z + .035], [.31, z + .07], [0, z + .07]], BRASS, .5);
      for (let i = 0; i < 3; i++) {
        const q = i / 3 * Math.PI * 2 + .5;
        b.lathe([[.022, .06], [.028, .5], [.022, .95]], WOOD, .35, 12, [Math.cos(q) * .28, Math.sin(q) * .28, 0]);
      }
      const glass = [[.23,.08],[.23,.20],[.18,.31],[.095,.41],[.035,.49],[.035,.52],[.095,.60],[.18,.70],[.23,.81],[.23,.93]];
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4, at = ([r, z], q) => [Math.cos(q) * r, Math.sin(q) * r, z];
        for (let j = 1; j < glass.length; j++) b.quad(at(glass[j - 1], a), at(glass[j - 1], a + .045), at(glass[j], a + .045), at(glass[j], a), [.65,.82,.86], .2);
      }
    },
    tower(b) { b.lathe([[0, 0], [0.34, 0], [0.34, 0.08], [0.27, 0.13], [0.23, 0.2], [0.2, 0.62], [0.24, 0.7], [0.3, 0.73], [0.3, 0.86], [0.22, 0.86], [0.22, 0.78], [0, 0.78]], STONE, 0.2); for (let i = 0; i < 6; i++) { const q = i / 6 * Math.PI * 2; b.lathe([[0.07, 0.86], [0.07, 0.96], [0, 0.96]], STONE, 0.2, 4, [Math.cos(q) * 0.25, Math.sin(q) * 0.25, 0], true); } },
    goblet(b) { b.lathe([[0, 0], [0.27, 0], [0.27, 0.03], [0.08, 0.1], [0.05, 0.2], [0.09, 0.27], [0.05, 0.34], [0.1, 0.42], [0.25, 0.54], [0.28, 0.72], [0.25, 0.9], [0.22, 0.9], [0.24, 0.72], [0.1, 0.5]], BRASS, 0.9); },
    lantern(b, c) { b.lathe([[0, 0], [0.3, 0], [0.3, 0.06], [0.26, 0.1]], IRON, 0.5, 6, [0, 0, 0], true); for (let i = 0; i < 6; i++) { const q = i / 6 * Math.PI * 2; b.lathe([[0.025, 0.08], [0.025, 0.66]], IRON, 0.5, 6, [Math.cos(q) * 0.26, Math.sin(q) * 0.26, 0]); } b.lathe([[0.32, 0.64], [0.3, 0.68], [0.1, 0.86], [0.06, 0.92], [0, 0.92]], IRON, 0.5, 6, [0, 0, 0], true); },
    coins(b) { [[0, 0], [0.03, -0.02], [-0.02, 0.03], [0.02, 0.02], [-0.03, -0.01]].forEach(([x, y], i) => b.lathe([[0, i * 0.075], [0.27, i * 0.075], [0.28, i * 0.075 + 0.035], [0.27, i * 0.075 + 0.07], [0.2, i * 0.075 + 0.07], [0.19, i * 0.075 + 0.06], [0, i * 0.075 + 0.06]], BRASS, 0.8, 26, [x, y, 0])); },
    die1(b) { b.die(0.36, [0, 0, 0], IVORY, [0.1, 0.1, 0.14]); }, die2(b) { b.die(0.36, [0, 0, 0], [0.5, 0.1, 0.12], IVORY); },
    thrown(b) { b.die(0.62, [0, 0, 0], IVORY, [0.1, 0.1, 0.14]); },
    coin: medal,
    chip(b, c) { b.tri([0.5, 0, 0], [-0.3, 0.45, 0], [0, 0, 0.5], c, 0.4); b.tri([-0.3, 0.45, 0], [-0.3, -0.45, 0], [0, 0, 0.5], c, 0.4); b.tri([-0.3, -0.45, 0], [0.5, 0, 0], [0, 0, 0.5], c, 0.4); b.tri([0.5, 0, 0], [-0.3, -0.45, 0], [-0.3, 0.45, 0], c, 0.4); }
  };
  // A box of one unit across and one high, standing on the table: a pile's room in the depth (paint()).
  function boxMesh() {
    if (!meshes.has('pile-box')) {
      const b = builder(), c = [0, 0, 0], at = (x, y, z) => [x - 0.5, y - 0.5, z];
      for (const [p, q, r, s] of [[[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
        [[1, 1, 0], [0, 1, 0], [0, 1, 1], [1, 1, 1]], [[0, 1, 0], [0, 0, 0], [0, 0, 1], [0, 1, 1]], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]]) b.quad(at(...p), at(...q), at(...r), at(...s), c, 0);
      const data = new Float32Array(b.out), buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      meshes.set('pile-box', { buffer, count: data.length / 10 });
    }
    return meshes.get('pile-box').buffer;
  }
  // Each pile with cards as [x, y, width, depth, height] in the board's units, from the boxes kept for this layout (no read of the page).
  function pileBoxes() {
    const out = [], w = cam.unit * 0.98, h = cam.unit * RATIO * 0.98;
    for (const [cell, x, y] of cam.geo?.piles || []) {
      if (!cell.isConnected || !cell.classList.contains('sp-pile')) continue;
      const z = (parseFloat(cell.style.getPropertyValue('--pile')) || 0) + 2;
      out.push([x, cam.H / 2 - y, w, h, z]);
    }
    return out;
  }
  function mesh(kind, tint) {
    const key = kind + tint;
    if (!meshes.has(key)) { const b = builder(); SHAPES[kind](b, hex(tint)); const data = new Float32Array(b.out), buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); meshes.set(key, { buffer, count: data.length / 10 }); }
    return meshes.get(key);
  }

  // ---------- Drawing, with the board's own camera ----------
  // Board point (x right of its middle, y up from its near edge, z above it) as CSS perspective() rotateX() rotateZ() scale() places it.
  const VERT = `attribute vec3 p,n,c;attribute float g;uniform mat3 m;uniform vec3 at,cam;uniform vec2 o,res,tr,yw;uniform float k;varying vec3 vn,vc,vp;varying float vg;varying vec2 uv;
  void main(){vec3 t=m*(p*k)+at;vec2 b=vec2(t.x,cam.z-t.y)*cam.y;float z=t.z*cam.y;vec2 r=vec2(b.x*yw.x-b.y*yw.y,b.x*yw.y+b.y*yw.x);vec3 e=vec3(r.x,r.y*tr.x-z*tr.y,r.y*tr.y+z*tr.x);float w=(cam.x-e.z)/cam.x;vec2 s=o+e.xy/w;vn=m*n;vc=c;vg=g;uv=p.xy;vp=t;
  gl_Position=vec4((s.x/res.x*2.0-1.0)*w,(1.0-s.y/res.y*2.0)*w,(0.2-e.z/9000.0)*w*0.5,w);}`;
  const FRAG = `precision mediump float;varying vec3 vn,vc,vp;varying float vg;varying vec2 uv;uniform float mode,fade;uniform vec3 eye;uniform vec2 ln;
  void main(){if(mode>1.5){float d=length(uv);float a=(1.0-smoothstep(ln.x-ln.y,ln.x+ln.y,abs(d-0.97)))*fade;gl_FragColor=vec4(vc*a,a);return;}
  if(mode>0.5){float d=length(uv);float a=(1.0-smoothstep(0.15,1.0,d))*fade;gl_FragColor=vec4(0.0,0.0,0.0,a);return;}
  vec3 n=normalize(vn);vec3 l=normalize(vec3(-0.5,-0.42,0.78));vec3 col;if(vg<0.0){col=vc*(1.0+0.25*n.z);}else{float d=max(dot(n,l),0.0);vec3 h=normalize(l+normalize(eye-vp));float s=pow(max(dot(n,h),0.0),10.0+28.0*vg)*vg*0.65;
  col=vc*(0.3+0.16*n.z+0.72*d)+vec3(1.0,0.96,0.88)*s;}gl_FragColor=vec4(col*fade,fade);}`;
  let QUAD = null;
  function start() {
    if (canvas) return !!gl;
    canvas = document.createElement('canvas'); canvas.className = 'sp-canvas'; canvas.setAttribute('aria-hidden', 'true');
    if (typeof window.WebGLRenderingContext === 'undefined') return false;
    try {
      gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, depth: true, powerPreference: 'low-power' });
      if (!gl) return false;
      const shader = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s)); return s; };
      prog = gl.createProgram(); gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog));
      loc = {}; for (const u of ['m', 'at', 'cam', 'o', 'res', 'tr', 'yw', 'k', 'mode', 'fade', 'eye', 'ln']) loc[u] = gl.getUniformLocation(prog, u); for (const a of ['p', 'n', 'c', 'g']) loc['a' + a] = gl.getAttribLocation(prog, a);
      canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); gl = null; canvasHasInk = false; meshes.clear(); canvas.remove(); });
      canvas.addEventListener('webglcontextrestored', () => { canvas = null; QUAD = null; paint(); });
    } catch (error) { console.warn('Spellspeed:', error.message); gl = null; }
    return !!gl;
  }
  const spinZ = t => [Math.cos(t), Math.sin(t), 0, -Math.sin(t), Math.cos(t), 0, 0, 0, 1]; // column by column
  const turnX = t => [1, 0, 0, 0, Math.cos(t), Math.sin(t), 0, -Math.sin(t), Math.cos(t)], turnY = t => [Math.cos(t), 0, -Math.sin(t), 0, 1, 0, Math.sin(t), 0, Math.cos(t)];
  const times = (a, b) => { const o = []; for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o.push(a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2]); return o; };
  const aboutAxis = ([x, y, z], t) => { const c = Math.cos(t), s = Math.sin(t), k = 1 - c; return [c + x * x * k, y * x * k + z * s, z * x * k - y * s, x * y * k - z * s, c + y * y * k, z * y * k + x * s, x * z * k + y * s, y * z * k - x * s, c + z * z * k]; };
  function put(m, count, matrix, at, size, mode = 0, fade = 1) {
    gl.bindBuffer(gl.ARRAY_BUFFER, m);
    for (const [a, n, o] of [['ap', 3, 0], ['an', 3, 12], ['ac', 3, 24], ['ag', 1, 36]]) if (loc[a] >= 0) { gl.enableVertexAttribArray(loc[a]); gl.vertexAttribPointer(loc[a], n, gl.FLOAT, false, 40, o); }
    gl.uniformMatrix3fv(loc.m, false, matrix); gl.uniform3fv(loc.at, at); gl.uniform1f(loc.k, size); gl.uniform1f(loc.mode, mode); gl.uniform1f(loc.fade, fade);
    gl.drawArrays(gl.TRIANGLES, 0, count);
  }
  function disc(colour) {
    QUAD ||= new Map();
    if (!QUAD.has(colour)) { const c = hex(colour), v = []; for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) v.push(x, y, 0, 0, 0, 1, ...c, 0); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW); QUAD.set(colour, b); }
    return QUAD.get(colour);
  }
  const FLAT = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const moving = new Set(); // what moves now: { things(t) → [{kind,tint,m,at,k,fade}] , marks(t), until }
  // ---------- The things, alive ----------
  let states = new Map();
  const TINTS = ['', '#7fd8ff', '#c79bff', '#8ff0b4', '#ff9bb8'];
  const st = i => { let s = states.get(i); if (!s) states.set(i, s = { lit: true, level: 2, tint: 0, faces: [1, 6], rot: [0.3, -0.5], spin: 0, yaw: 0 }); return s; };
  const diag = (a, b, c) => [a, 0, 0, 0, b, 0, 0, 0, c], ease = t => t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2, part = (now, at, ms) => at ? Math.min(1, Math.max(0, (now - at) / ms)) : 1;
  const cue = name => { try { if (set.moves !== 'off') window.DBLiteCue?.(name); } catch {} };
  let lastStep = 0, alive = 0; // 2 is settling, 1 is a running timer, 0 stands still.
  const clockOf = s => s.timer ||= { length: 60000, left: 60000, end: null, tipped: null, wake: 0 };
  const remaining = (timer, now) => timer.end === null ? timer.left : Math.max(0, timer.end - now);
  function resetTimer(s, seconds = clockOf(s).length / 1000) {
    const timer = clockOf(s);
    clearTimeout(timer.wake);
    Object.assign(timer, { length: seconds * 1000, left: seconds * 1000, end: null, tipped: null, wake: 0 });
    paint();
  }
  function toggleTimer(s) {
    const timer = clockOf(s), now = performance.now();
    endTimer(timer, now);
    if (timer.end !== null) {
      timer.left = remaining(timer, now); timer.end = null; clearTimeout(timer.wake);
    } else {
      if (timer.left === 0) resetTimer(s);
      timer.end = now + timer.left;
      const finish = () => {
        const now = performance.now(), left = remaining(timer, now);
        if (left > 0) { timer.wake = setTimeout(finish, left); return; }
        endTimer(timer, now); paint();
      };
      timer.wake = setTimeout(finish, timer.left);
    }
  }
  const inDuel = () => !cam?.root?.hidden && (typeof window.DBLiteRules?.duelOn !== 'function' || window.DBLiteRules.duelOn());
  function endTimer(timer, now) {
    if (timer.end === null || timer.end > now) return;
    clearTimeout(timer.wake);
    Object.assign(timer, { end: null, left: 0, tipped: now, wake: 0 });
    // Outside a duel (the lobby, a hidden board) the hourglass runs out silently (M'boss, 2026-11-28; audit-b #14).
    if (inDuel()) cue('counter');
  }
  const readouts = new Map();
  function readout(i, at, timer, now, accent) {
    let node = readouts.get(i);
    if (!node) {
      node = document.createElement('time'); node.className = 'sp-readout';
      node.title = 'Hourglass countdown'; readouts.set(i, node);
    }
    if (node.parentElement !== cam.stage) cam.stage.append(node);
    const [x, y] = toScreen(...at), secs = Math.ceil(remaining(timer, now) / 1000);
    const text = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
    if (node.textContent !== text) { node.textContent = text; node.dateTime = `PT${secs}S`; }
    const state = timer.end !== null ? 'running' : timer.left ? 'paused' : 'ended';
    if (node.dataset.state !== state) node.dataset.state = state;
    for (const [key, value] of [['--sp-x', `${Math.round(x)}px`], ['--sp-y', `${Math.round(y - 5)}px`], ['--sp-accent', accent]]) if (node.style.getPropertyValue(key) !== value) node.style.setProperty(key, value);
  }
  function cleanReadouts() {
    for (const [i, node] of readouts) if (!cam || set.props[i]?.kind !== 'hourglass') { node.remove(); readouts.delete(i); }
  }
  function step(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastStep) / 1000)); lastStep = now;
    set.props.forEach((p, i) => {
      const s = states.get(i); if (!s || held?.i === i) return;
      if (s.spin) { s.yaw += s.spin * dt; s.spin *= Math.exp(-(p.kind === 'spinner' ? 0.32 : p.kind === 'top' ? 0.24 : 2.2) * dt); if (Math.abs(s.spin) < (p.kind === 'top' ? 2.4 : 0.15)) { if (p.kind === 'top') s.fell = now; s.spin = 0; } }
    });
  }
  function thing(p, i, now, accent, marks) {
    const U = cam.unit, k = U * 0.8 * p.size, s = st(i), x = p.x * cam.W / 2, y = p.y * cam.H, out = [], since = ms => part(now, s.at, ms), busy = v => { alive = Math.max(alive, v); };
    if (s.spin && held?.i !== i) busy(2);
    const m = spinZ(p.turn + s.yaw);
    let z = 0;
    const put = (kind, o = {}) => out.push({ kind, tint: o.tint || accent, m: o.m || m, at: o.at || [x, y, z], k: o.k || k, shadow: o.shadow, fade: o.fade });
    // Turned about a point h above its foot.
    const about = (R, h) => { const M = times(m, R), q = h * k; return { m: M, at: [x - M[6] * q, y - M[7] * q, z + q - M[8] * q] }; };
    const shadow = 0.42 * p.size, up = h => [x + m[6] * h * k, y + m[7] * h * k, z + m[8] * h * k];
    switch (p.kind) {
      case 'hourglass': {
        const timer = clockOf(s); endTimer(timer, now);
        const running = timer.end !== null, high = remaining(timer, now) / timer.length, low = 1 - high;
        const f = timer.tipped !== null && !still() ? Math.min(1, (now - timer.tipped) / (T.t5 * speed())) : 1;
        const lean = timer.left === 0 ? Math.PI / 2 * ease(f) : 0;
        if (running) busy(1);
        if (f < 1) busy(2);
        const o = about(turnX(lean), .5); o.at[2] = z + Math.sin(lean) * .33 * k;
        put('hourglass', { ...o, shadow });
        const at = h => o.at.map((v, n) => v + o.m[n + 6] * h * k);
        const sand = (h, r, tall) => put('sand', { m: times(o.m, diag(r, r, tall)), at: at(h) });
        if (low > .001) { const g = Math.cbrt(low); sand(.075, .215 * g, .31 * g); }
        if (high > .001) { const g = Math.cbrt(high); sand(.515 + .37 * g, .215 * g, -.37 * g); }
        if (running) put('stream', { m: times(o.m, diag(1, 1, .43 - .19 * Math.cbrt(low))), at: at(.075 + .19 * Math.cbrt(low)) });
        readout(i, up(1.1 - Math.sin(lean) * .72), timer, now, accent);
        break;
      }
      case 'candle': put('candle', { shadow }); if (s.lit) put('flame', { at: up(.83) }); break;
      case 'lantern': put('lantern', { shadow }); put(s.lit ? 'lamp' : 'dark'); break;
      case 'crystal': { const f = since(900), col = TINTS[s.tint] || accent, g = f < 1 ? 1 + Math.sin(f * Math.PI) * 0.16 : 1; if (f < 1) busy(2); put('crystal', { tint: col, k: k * g, shadow }); break; }
      case 'orb': { const f = since(900), col = TINTS[s.tint] || accent; if (f < 1) { const lift = Math.sin(f * Math.PI); z += lift * k * .42; busy(2); for (const [a, b] of [[.9, 1], [-.7, -1.4]]) put('band', { tint: col, m: times(spinZ(f * Math.PI * b), turnX(a + f)), at: [x, y, z + k * .6], k: k * (.9 + lift * .35), fade: lift }); } put('orb', { tint: col, at: [x, y, z], shadow }); break; }
      case 'goblet': { const f = since(1100), lean = f < 1 ? Math.sin(f * Math.PI) : 0, o = about(turnX(lean * 0.75), 0.1); if (f < 1) busy(2); o.at[2] += lean * k * 0.35; put('goblet', { ...o, shadow }); const full3 = s.level; if (full3 > 0) { const h = 0.56 + 0.12 * full3, r0 = [0, 0.235, 0.25, 0.235][full3]; put('wine', { m: times(o.m, diag(r0, r0, 1)), at: [o.at[0] + o.m[6] * h * k, o.at[1] + o.m[7] * h * k, o.at[2] + o.m[8] * h * k] }); } break; }
      case 'tower': { const f = since(1700); let tilt = 0; if (f < 1) { busy(2); const g = f < 0.32 ? (f / 0.32) ** 2 : f < 0.42 ? 1 - Math.sin((f - 0.32) / 0.1 * Math.PI) * 0.12 : f < 0.66 ? 1 : 1 - ease((f - 0.66) / 0.34); tilt = g * Math.PI / 2; } const M = times(m, turnX(-tilt)), lift = Math.sin(tilt) * 0.34 * k; put('tower', { m: M, at: [x, y, z + lift], shadow }); break; }
      case 'bell': { const f = since(1500), w = f < 1 ? Math.sin(f * 32) * 0.5 * (1 - f) ** 1.6 : 0; if (f < 1) { busy(2); for (const d of [0, 0.22]) if (f > d) { const g = Math.min(1, (f - d) / 0.5); marks.push({ x, y, tint: accent, r: k * (0.5 + g * 1.4), fade: 0.5 * (1 - g) }); } } put('bell', { m: times(m, turnY(w)), at: [x, y, z + Math.abs(w) * k * 0.25], shadow }); break; }
      case 'top': { const fast = Math.min(1, Math.abs(s.spin) / 14), f = part(now, s.fell, 700); if (f < 1) busy(2); const upright = held?.i === i && held.mode === 'spin', lean = upright ? 0 : s.spin ? (1 - fast) * .5 : .5 + (1 - (1 - f) ** 3) * .7, way = s.spin ? now / (240 + fast * 500) : s.yaw * .3, M = times(times(spinZ(way), turnY(lean)), spinZ(p.turn + s.yaw - way)); put('top', { m: M, at: [x, y, z + Math.sin(lean) * .02 * k], shadow }); break; }
      case 'spinner': put('spinner', { shadow }); break;
      case 'coins': {
        const f = since(1250); put('coins', { shadow });
        if (!s.result) break;
        const home = coinHome(x, y, k, p.turn);
        if (f < 1) busy(2);
        const g = ease(f), flip = times(turnX((1 - f) * Math.PI * 10), coinFace(s.result));
        put('coin', { m: flip, at: [x + (home[0] - x) * g, y + (home[1] - y) * g, z + k * (.05 + .31 * (1 - f) + 5 * f * (1 - f))], k: k * .8, shadow: .22 * p.size });
        break;
      }
      case 'dice': for (const n of [0, 1]) {
        const d = s.dice?.[n], home = [x + (n ? 0.3 : -0.12) * k, y + (n ? -0.16 : 0) * k], q = k * 0.18, kind = n ? 'die2' : 'die1', rest = times(spinZ(s.rot[n]), REST[s.faces[n]]);
        if (!d || now - d.at > d.ms) { put(kind, { m: rest, at: [home[0], home[1], z + q], shadow: 0.2 * p.size }); continue; }
        busy(2); const f = (now - d.at) / d.ms, g = 1 - (1 - f) ** 2, hops = [[0, 0.42, 2.1], [0.42, 0.7, 0.8], [0.7, 0.89, 0.28], [0.89, 1, 0.06]], hop = hops.find(h => f <= h[1]) || hops[3], e = (f - hop[0]) / (hop[1] - hop[0]);
        put(kind, { m: times(aboutAxis(d.axis, (1 - f) ** 1.7 * d.turns), rest), at: [d.x + (home[0] - d.x) * g, d.y + (home[1] - d.y) * g, q + 4 * e * (1 - e) * hop[2] * U * 0.6 + (hop[0] ? 0 : (1 - e) * d.z)], shadow: 0.2 * p.size });
      } break;
      default: put(p.kind, { shadow });
    }
    return out;
  }
  // A thing was touched.
  function act(i) {
    if (i === DUEL_COIN) return;
    const p = set.props[i], s = st(i), now = performance.now(), again = ms => s.at && now - s.at < ms;
    switch (p.kind) {
      case 'hourglass': toggleTimer(s); break;
      case 'candle': s.lit = !s.lit; if (!s.lit) smoke(p); cue('switch'); break;
      case 'lantern': s.lit = !s.lit; cue('switch'); break;
      case 'crystal': s.tint = (s.tint + 1) % TINTS.length; s.at = still() ? 0 : now; chips({ x: p.x * cam.W / 2, y: p.y * cam.H }, TINTS[s.tint] || colours().accent, 8, 0.7); cue('target'); break;
      case 'orb': s.at = still() ? 0 : now; s.tint = (s.tint + 1) % TINTS.length; break;
      case 'goblet': if (again(1100)) return; s.at = still() ? 0 : now; s.level = s.level > 0 ? s.level - 1 : 3; break;
      case 'tower': if (!still() && !again(1700)) s.at = now; break;
      case 'bell': s.at = still() ? 0 : now; cue('turn_chime'); break;
      case 'top': if (!still()) { s.spin = 34; s.fell = 0; } break;
      case 'spinner': if (!still()) s.spin = num(s.spin + (s.spin < 0 ? -16 : 16), -60, 60, 0); break;
      case 'coins': if (again(1250)) return; duelCoin = null; s.at = still() ? 0 : now; s.result = Math.random() < .5 ? 'heads' : 'tails'; cue('coinflip'); break;
      case 'dice': if (!still()) throwDice(i, (Math.random() - 0.5) * 500, (Math.random() - 0.5) * 500); break;
      default: break;
    }
    paint();
  }
  function throwDice(i, vx, vy) {
    const p = set.props[i], s = st(i), now = performance.now(), x = p.x * cam.W / 2, y = p.y * cam.H;
    p.x = num(p.x + vx * 0.4 / (cam.W / 2), -1.7, 1.7, 0); p.y = num(p.y + vy * 0.4 / cam.H, -0.2, 1.1, 0.5);
    s.faces = [0, 1].map(() => 1 + Math.floor(Math.random() * 6)); s.rot = [0, 1].map(() => Math.random() * 6.28);
    const len = Math.hypot(vx, vy) || 1; s.dice = [0, 1].map(n => { const q = Math.random() - 0.5; return { at: now, ms: 1150 + n * 160 + Math.random() * 120, x, y, z: cam.unit * 0.5, axis: norm([-vy / len + q, vx / len - q, 0.2]), turns: Math.PI * (4 + n) }; });
    cue('dice'); save();
  }
  const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
  function smoke(p) { const x = p.x * cam.W / 2, y = p.y * cam.H, k = cam.unit * 0.8 * p.size; animate({ for: 1500, things: t => [0, 1, 2].map(n => { const g = Math.max(0, t - n * 0.12); return { kind: 'chip', tint: '#8a8f98', m: aboutAxis([0, 0, 1], g * 6 + n), at: [x + Math.sin(g * 7 + n) * k * 0.08, y, k * (0.95 + g * 1.5)], k: k * (0.05 + g * 0.1), fade: 0.35 * (1 - g) }; }) }); }
  let frame = 0, slow = 0, slowAt = 0, canvasHasInk = false;
  const canvasSizeChanged = (w, h, dpr = canvasDpr()) => canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr);
  function wakePaint(at) {
    if (frame || (slow && slowAt <= at)) return;
    clearTimeout(slow); slowAt = at;
    slow = setTimeout(() => { slow = 0; paint(); }, Math.max(0, at - performance.now()));
  }
  function paint() {
    dirty = 1; if (frame) return;
    clearTimeout(slow); slow = 0;
    frame = requestAnimationFrame(now => {
      frame = 0; dirty = 0;
      if (!cam || !cam.board.isConnected) return;
      // A hidden board (DuelingBook's own screen, the lobby) is not drawn; the next draw() after it comes back paints it (audit-b #14).
      if (cam.root?.hidden) { dirty = 1; return; }
      cleanReadouts();
      if (!set.props.length && !moving.size && !duelCoin && !canvas?.isConnected) return;
      const tint = colours().accent, U = cam.unit, all = [], marks = [];
      step(now); alive = 0;
      const webgl = start();
      const { stageW: W, stageH: H } = cam.geo;
      const edge = a => { const [sx, sy] = toScreen(...a.at), r = (a.k || U) * cam.s * 0.6; return Math.max(0, Math.min(1, (Math.min(sx, W - sx, sy, H - sy) - r) / 24)); };
      set.props.forEach((p, i) => { if (p.kind !== 'duel-coin') all.push(...thing(p, i, now, tint, marks).map(a => ({ ...a, fade: (a.fade ?? 1) * edge(a) }))); });
      if (duelCoin && coinGone(now)) { duelCoin = null; clearTimeout(coinTimer); }
      if (duelCoin) {
        // At rest it was placed whole on the screen: the edge fade is for things the player moves out.
        const coin = drawDuelCoin(now), life = coinLife(now); if (!(coin.rest && duelCoin.chip)) all.push({ ...coin, fade: (coin.rest ? 1 : edge(coin)) * life });
      }
      coinChip();
      let wake = alive === 1 ? 70 : Infinity, inMotion = alive === 2;
      for (const item of moving) {
        const t = (now - item.at) / item.for;
        if (t >= 1) { moving.delete(item); continue; }
        if (t < 0) { wake = Math.min(wake, item.at - now); continue; }
        inMotion = true;
        all.push(...(item.things?.(t) || [])); marks.push(...(item.marks?.(t) || []));
      }
      if (inMotion) paint(); else if (Number.isFinite(wake)) wakePaint(now + wake);
      if (!webgl || !W || !H || (!canvasHasInk && !all.length && !marks.length)) return;
      if (canvas.parentElement !== cam.stage) cam.stage.append(canvas);
      const dpr = canvasDpr();
      if (canvasSizeChanged(W, H, dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
      gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      canvasHasInk = !!(all.length || marks.length);
      if (!canvasHasInk) return;
      gl.useProgram(prog); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform3f(loc.cam, cam.P, cam.s, cam.H / 2); gl.uniform2f(loc.yw, cam.cy, cam.sy); gl.uniform2f(loc.o, cam.ox, cam.oy); gl.uniform2f(loc.res, W, H); gl.uniform2f(loc.tr, cam.cos, cam.sin); gl.uniform3f(loc.eye, cam.P * cam.sin * cam.sy / cam.s, cam.H / 2 - cam.P * cam.sin * cam.cy / cam.s, cam.P * cam.cos / cam.s);
      // The piles stand on the table: a thing behind one is hidden by it, in its depth only (no colour), so the board's own pile (the
      // page under the clear canvas) shows there (user, 2026-11-29: seen from the side, the candle was drawn over the Deck it stood
      // behind). Shadows and marks are hidden by them too; they write no depth of their own, as before.
      gl.enable(gl.DEPTH_TEST);
      const piles = pileBoxes();
      if (piles.length) { gl.depthMask(true); gl.colorMask(false, false, false, false); const box = boxMesh(); for (const [x, y, w, h, z] of piles) put(box, 36, diag(w, h, z), [x, y, 0], 1, 0, 1); gl.colorMask(true, true, true, true); }
      gl.depthMask(false);
      if (!low) for (const a of all) if (a.shadow) { const h = a.at[2] / U; put(disc('#000000'), 6, FLAT, [a.at[0] + a.at[2] * 0.3, a.at[1] - a.at[2] * 0.2, 1], U * a.shadow * (1 + h * 0.3), 1, (a.fade ?? 1) * 0.55 / (1 + h * 0.8)); }
      // Ink is a line 2 px wide as seen, with half a pixel of edge.
      for (const a of marks) { const px = Math.max(1, a.r * cam.s * dpr); if (loc.ln) gl.uniform2f(loc.ln, 1 * dpr / px, 0.5 * dpr / px); put(disc(a.tint), 6, FLAT, [a.x, a.y, 3], a.r, 2, a.fade); }
      gl.depthMask(true);
      for (const a of all) { const m = mesh(a.kind, a.tint || tint); put(m.buffer, m.count, a.m, a.at, a.k, 0, a.fade ?? 1); }
    });
  }
  function animate(item) {
    if (!cam || still()) return;
    const at = performance.now() + (item.wait || 0);
    moving.add({ at, ...item });
    if (item.wait > 0) wakePaint(at); else paint();
  }

  // ---------- Where things are ----------
  // The middle of a node of the board, in the board's own units (its layout place: the tilt is not in it).
  function place(node) {
    if (!cam || !node) return null;
    // A cell, or a card lying in the middle of its cell (not beside Xyz Materials), from the boxes kept for this layout: no read after the
    // view's writes (one laid the page out again in each Summon's redraw: traced 2026-11-29).
    const cell = node.classList?.contains('od-cell') ? node : node.parentElement?.classList.contains('od-cell') && !node.classList.contains('under') && !node.parentElement.classList.contains('stack') ? node.parentElement : null;
    const kept = cell && cam.geo?.board === cam.board && cam.geo.cells.get(cell);
    if (kept) return { x: kept[0] - cam.W / 2, y: cam.H - kept[1] };
    let x = node.offsetWidth / 2, y = node.offsetHeight / 2, n = node;
    while (n && n !== cam.board) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
    return n ? { x: x - cam.W / 2, y: cam.H - y } : null;
  }
  function toScreen(x, y, z = 0) { const X = x * cam.s, Y = (cam.H / 2 - y) * cam.s, Z = z * cam.s, u = X * cam.cy - Y * cam.sy, v = X * cam.sy + Y * cam.cy, e = v * cam.cos - Z * cam.sin, d = v * cam.sin + Z * cam.cos, w = (cam.P - d) / cam.P; return [cam.ox + u / w, cam.oy + e / w]; }
  // The point of the table (or of the plane `z` above it) under a point of the stage.
  function toTable(sx, sy, z = 0) {
    const dx = sx - cam.ox, dy = sy - cam.oy, Z = z * cam.s, v = (dy * (cam.P - Z * cam.cos) / cam.P + Z * cam.sin) / (cam.cos + dy * cam.sin / cam.P), w = (cam.P - v * cam.sin - Z * cam.cos) / cam.P, u = dx * w;
    return { x: (u * cam.cy + v * cam.sy) / cam.s, y: cam.H / 2 - (-u * cam.sy + v * cam.cy) / cam.s };
  }

  // ---------- Plays ----------
  const full = () => set.moves === 'full', moves = () => active(host()) && set.moves !== 'off' && !still();
  const cardIn = cell => cell?.querySelector(':scope>.od-card');
  const flown = new WeakSet();
  const restHeight = cell => cell.classList.contains('pile') ? (parseFloat(cell.style.getPropertyValue('--pile')) || 0) + 1 : parseFloat(cam.board.style.getPropertyValue('--sp-lift')) || 2;
  const onStage = (r, z) => { const b = cam.geo?.stageBox || cam.stage.getBoundingClientRect(); return toTable(r.left + r.width / 2 - b.left, r.top + r.height / 2 - b.top, z); };
  // Project the starting screen point onto the destination's plane. A card travels and waits at the same height as its slot.
  function path(node, from, held = false) {
    if (!moves() || !node.closest?.('.od-board')) return null;
    if (!cam) draw();
    const to = place(node), cell = node.closest('.od-cell');
    if (!to || !cell) return null;
    const a = onStage(from, restHeight(cell)), dx = a.x - to.x, dy = to.y - a.y, far = Math.hypot(dx, dy);
    if (far < 2 && !held) return null;
    flown.add(node);
    const duration = Math.round(held && far < 2 ? T.t1 * speed() : travel(far));
    const frames = [{ translate: `${dx.toFixed(1)}px ${dy.toFixed(1)}px` }, { translate: '0px 0px' }];
    for (const label of cell.querySelectorAll(':scope>.od-fstat')) label.animate?.([{ opacity: 0 }, { opacity: 0, offset: 0.75 }, { opacity: 1 }], { duration });
    if (!cell.classList.contains('pile') && far >= 2) ring(to, '#d8cdb4', cam.unit * 0.62, duration, T.t4, 0.3);
    return { frames, options: { duration, easing: E.out } };
  }
  // The pending copy stays at the chosen destination until the server supplies the card.
  function hold(ghost, key, from) {
    if (!moves()) return false;
    if (!cam) draw();
    const cell = cam?.board.querySelector(`[data-spot="${CSS_ESC(key)}"]`), to = place(cell), over = plane();
    if (!to || !over) return false;
    const w = cam.unit, h = Math.round(w * RATIO), z = restHeight(cell), a = onStage(from, z), dx = a.x - to.x, dy = to.y - a.y, play = ghost.dataset.play || '';
    const side = play === 'Set monster', down = /^(?:Set (?:monster|ST|Field Spell)|Banish FD)$/.test(play);
    const turn = side ? ` rotateZ(-90deg) scale(${parseFloat(cam.root.style.getPropertyValue('--defs')) || 0.74})` : '';
    const end = `translateZ(${z}px)${turn}`;
    const ms = travel(Math.hypot(dx, dy));
    Object.assign(ghost.style, { left: `${to.x + cam.W / 2 - w / 2}px`, top: `${cam.H - to.y - h / 2}px`, width: `${w}px`, height: `${h}px`, translate: 'none', rotate: 'none', scale: 'none', transform: end });
    over.append(ghost);
    // Going face-down into an Extra Deck or a Deck, a sleeve laid on it (own-duel.js layBack): it turns over on its way, edge-on at 35 % of
    // it, its sleeve shown from there, flat again by 70 %, and waits there as its sleeve. Turned over already (dragged over the pile): as it is.
    const laid = ghost.querySelector(':scope>.od-turnback.od-down'), back = laid?.style.opacity === '1' ? null : laid;
    if (back) {
      const way = (k, ry, more = {}) => ({ transform: `translate3d(${(dx * k).toFixed(1)}px,${(dy * k).toFixed(1)}px,${z}px)${turn} rotateY(${ry}deg)`, ...more });
      ghost.animate?.([way(1, 0), way(0.65, 90, { offset: 0.35 }), way(0.3, 0, { offset: 0.7 }), way(0, 0)], { duration: ms, easing: E.out });
      back.animate?.([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1, offset: 0.35 }, { opacity: 1 }], { duration: ms, easing: E.out, fill: 'forwards' });
    } else ghost.animate?.([{ transform: `translate3d(${dx}px,${dy}px,${z}px)` }, { transform: end }], { duration: ms, easing: E.out });
    if (down) { const dim = document.createElement('div'); dim.className = 'od-turndim'; ghost.append(dim); dim.animate?.([{ opacity: 0 }, { opacity: 0.5, offset: 0.6 }, { opacity: 0.5 }], { duration: ms, fill: 'forwards' }); }
    return true;
  }
  const CSS_ESC = key => String(key).replace(/["\\]/g, '');
  // A card that goes to a pile where none of its own is drawn: carried there and laid on it.
  function leave(ghost, from, key) {
    if (!moves() || !cam) return false;
    const cell = key && cam.board.querySelector(`[data-spot="${CSS_ESC(key)}"]`), to = place(cell), over = to && plane();
    if (!over || typeof ghost.animate !== 'function') return false;
    const w = cam.unit, h = Math.round(w * RATIO), z = restHeight(cell), a = onStage(from, z), dx = a.x - to.x, dy = to.y - a.y, far = Math.hypot(dx, dy);
    const kept = ['down', 'theirs'].filter(k => ghost.classList.contains(k)).map(k => ` ${k}`).join('');
    // The opponent's card lies their way round on the way and under the next one (user, 2026-11-29: it turned upright, a flash): turned
    // inside its own transform, after its way (the rotate property would turn the way too).
    const theirs = kept.includes('theirs');
    ghost.className = 'od-card sp-slab' + kept; ghost.style.cssText += `;left:${to.x + cam.W / 2 - w / 2}px;top:${cam.H - to.y - h / 2}px;width:${w}px;height:${h}px;rotate:none;translate:none;scale:none`;
    over.append(ghost);
    // The card that lay on top stays there until the next one lies on it, as it lay (face-down stays face-down: a banished face-down
    // top showed its face under the next one for 0.4 s, traced).
    // Going face-down into an Extra Deck or a Deck, a sleeve laid on it (own-duel.js layBack): it turns over on its way (as hold does).
    const back = ghost.querySelector(':scope>.od-turnback.od-down');
    if (far < 14) {
      if (back) back.style.opacity = '1';
      const under = document.createElement('div'); under.className = 'sp-under'; under.setAttribute('aria-hidden', 'true');
      for (const k of ['data-key', 'data-card-id', 'data-spot']) ghost.removeAttribute(k);
      ghost.className = 'od-card' + kept; ghost.style.cssText += `;left:0;top:0;transform:${theirs ? 'rotate(180deg)' : 'none'};position:relative`; under.append(ghost); cell.prepend(under); setTimeout(() => under.remove(), 420); return true;
    }
    const at = (x, y, ry = null, more = {}) => ({ transform: `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,${z}px)${theirs ? ' rotate(180deg)' : ''}${ry == null ? '' : ` rotateY(${ry}deg)`}`, ...more });
    const duration = Math.round(travel(far));
    const run = ghost.animate(back ? [at(dx, dy, 0), at(dx * 0.65, dy * 0.65, 90, { offset: 0.35 }), at(dx * 0.3, dy * 0.3, 0, { offset: 0.7 }), at(0, 0, 0)] : [at(dx, dy), at(0, 0)], { duration, easing: E.out, fill: 'forwards' });
    back?.animate?.([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1, offset: 0.35 }, { opacity: 1 }], { duration, easing: E.out, fill: 'forwards' });
    run.onfinish = () => ghost.remove(); setTimeout(() => ghost.remove(), 900);
    return true;
  }
  // A newly visible card settles in place, including when its previous position was hidden.
  function land(node) {
    if (flown.delete(node)) return;
    const cell = node?.parentElement;
    if (!moves() || !cell?.classList.contains('od-cell') || typeof node.animate !== 'function') return;
    try { node.animate([{ opacity: 0.8 }, { opacity: 1 }], { duration: T.t1 * speed(), easing: E.out }); } catch {}
  }
  // A riffle: the Deck parts, its halves lie side by side, their inner edges lift, the cards fall into each other, the halves are pushed
  // together and the pile is squared.
  function shuffle(cell) {
    if (!moves() || !cell) return false;
    draw();
    const top = cardIn(cell), to = place(cell), over = to && plane(), pile = parseFloat(cell.style.getPropertyValue('--pile')) || 0;
    if (!top || !over || typeof top.animate !== 'function') return false;
    over.querySelectorAll(`[data-of="${CSS_ESC(cell.dataset.spot)}"]`).forEach(n => n.remove());
    const N = 14, w = cam.unit, h = Math.round(w * RATIO), step = Math.max(1.4, (pile + 2) / N), total = (full() ? 800 : 480) * speed(), turn = cell.dataset.spot.startsWith('opp-') ? 'rotateZ(180deg) ' : '';
    cell.classList.add('sp-busy');
    for (let i = 0; i < N; i++) {
      const slab = top.cloneNode(true), side = i % 2 ? 1 : -1, rank = Math.floor(i / 2), go = 0.36 + i * 0.026;
      slab.className = 'od-card sp-slab'; slab.dataset.of = cell.dataset.spot; slab.removeAttribute('data-key'); slab.removeAttribute('data-card-id');
      slab.style.cssText += `;left:${to.x + cam.W / 2 - w / 2}px;top:${cam.H - to.y - h / 2}px;width:${w}px;height:${h}px;rotate:none;scale:none;translate:none`;
      const at = (x, z, ry, more) => ({ transform: `translate3d(${(x * w).toFixed(1)}px,0,${z.toFixed(1)}px) rotateY(${ry}deg) ${turn}`, ...more });
      over.append(slab);
      const run = slab.animate([at(0, i * step, 0, { easing: 'cubic-bezier(.4,0,.3,1)' }), at(side * 0.5, rank * step + 16, -side * 4, { offset: 0.16, easing: 'ease-out' }), at(side * 0.53, rank * step + 2, 0, { offset: 0.25 }),
        at(side * 0.47, rank * step + 7, -side * 15, { offset: 0.33 }), at(side * 0.47, rank * step + 7, -side * 15, { offset: go, easing: 'cubic-bezier(.5,0,1,.7)' }), at(side * 0.4, i * step + 1, -side * 1.5, { offset: go + 0.07, easing: 'linear' }),
        at(side * 0.4, i * step + 1, -side * 1.5, { offset: 0.8, easing: 'cubic-bezier(.3,0,.2,1)' }), at(0, i * step + 3, 0, { offset: 0.92, easing: 'ease-in' }), at(0, i * step, 0)], { duration: total, fill: 'both' });
      run.onfinish = () => { slab.remove(); if (i === N - 1) cell.classList.remove('sp-busy'); };
    }
    setTimeout(() => { over.querySelectorAll(`[data-of="${CSS_ESC(cell.dataset.spot)}"]`).forEach(n => n.remove()); cell.classList.remove('sp-busy'); cam?.board.querySelector(`[data-spot="${CSS_ESC(cell.dataset.spot)}"]`)?.classList.remove('sp-busy'); }, total + 120);
    if (full()) setTimeout(() => shake(1.2), total * 0.95);
    return true;
  }
  // The hand is gathered, packets of it are drawn over each other three times, and it is fanned out again. own-duel.js plays it in two
  // parts (its hand shuffle): the gather and the packets on the cards as they lay, held stacked until DuelingBook has its new order, then
  // the spread from the stack into that order (user, 2026-12-02: the new order popped in at the end). Times in ms before the speed;
  // pose(x, y, z, rz, rx): the card's own place in the stack, moved by so much (px, deg).
  function shuffleHand(hand) {
    if (!moves() || !hand) return null;
    const total = full() ? 700 : 360, h = hand.offsetHeight || 0, A = 0.8, at = (o, f) => ({ ...f, offset: o / A });
    return {
      d3: true, off: 1.5, gather: total * A, spread: total * (1 - A), first: 'cubic-bezier(.4,0,.2,1)', spreadEase: 'cubic-bezier(.2,.9,.3,1)',
      // Each packet eases up and back down onto its place; the cards not lifted stay still (their nudges and depth changes read as jitter:
      // the hand has perspective, so a depth change also moves a card). Seen live: a linear lift met a long frame as a 38 px pop.
      frames(i, pose) {
        const rest = pose(0, 0, i * 2, 0, 10), io = 'cubic-bezier(.45,0,.55,1)', frames = [at(0.22, rest)];
        for (let round = 0; round < 3; round++) {
          const t = 0.22 + round * 0.18;
          if ((i + round) % 3) continue;
          if (frames.at(-1).offset === t / A) frames.at(-1).easing = io; else frames.push(at(t, { ...rest, easing: io }));
          frames.push(at(t + 0.08, { ...pose(0, -h * 0.42, i * 2 + 24, round % 2 ? 5 : -5, 18), easing: io }), at(t + 0.17, rest));
        }
        frames.push(at(A, rest));
        return frames;
      },
      start: (i, pose) => pose(0, 0, i * 2, 0, 10)
    };
  }
  function ring(p, tint, r, wait = 0, dur = T.t4, fade = 0.8) { animate({ wait, for: dur, marks: t => [{ x: p.x, y: p.y, tint, r: r * (0.45 + 0.75 * (1 - (1 - t) ** 3)), fade: fade * (1 - t) ** 1.5 }] }); }
  // Shaken and chipped in Full show only (cast.js, when it is there).
  const strong = () => !window.DBLiteCast || window.DBLiteCast.strong();
  function chips(p, tint, n, power, wait = 0) {
    if (!strong()) return;
    const U = cam.unit, list = Array.from({ length: n }, () => { const q = Math.random() * 6.28, v = (0.4 + Math.random()) * power; return { x: Math.cos(q) * v, y: Math.sin(q) * v, z: 1 + Math.random() * 1.6, k: 0.04 + Math.random() * 0.06, axis: [Math.cos(q), Math.sin(q), 0], spin: 6 + Math.random() * 10 }; });
    animate({ wait, for: 780, things: t => list.map(c => ({ kind: 'chip', tint, m: aboutAxis(c.axis, c.spin * t), at: [p.x + c.x * U * t, p.y + c.y * U * t, Math.max(2, U * (c.z * t - 3.4 * t * t) * power)], k: U * c.k, fade: Math.min(1, (1 - t) * 3) })) });
  }
  function shake(amount) {
    const board = cam?.board;
    if (!board?.animate || !strong()) return;
    const base = cameraTransform(cam.P, cam.s), at = (x, z) => ({ transform: `${base} translate3d(${x}px,0,${z}px)` });
    board.animate([at(0, 0), at(amount, -amount), at(-amount * 0.6, amount * 0.4), at(amount * 0.3, 0), at(0, 0)], { duration: 260 * speed(), easing: E.out });
  }
  // The card's picture stands up out of the card, looks at you for a moment and is gone (without cast.js, which has figures for it).
  function rise(node, tint) {
    const cell = node.parentElement, face = node.querySelector('.face>canvas');
    if (!face?.width) return false;
    const w = node.offsetWidth, h = Math.round(w * 1.02), stand = document.createElement('div');
    stand.className = 'sp-stand'; stand.setAttribute('aria-hidden', 'true'); stand.style.cssText = `left:${(cell.offsetWidth - w) / 2}px;top:${cell.offsetHeight * 0.62 - h}px;width:${w}px;height:${h}px`;
    const c = document.createElement('canvas'), k = face.width, pixels = Math.max(1, cam?.s || 1) * canvasDpr() * 1.7;
    c.width = Math.round(Math.min(k * 0.76, w * pixels)); c.height = Math.round(Math.min(k * 0.76, h * pixels));
    c.style.cssText = 'display:block;width:100%;height:100%;border-radius:inherit'; c.getContext('2d')?.drawImage(face, k * 0.12, k * 0.265, k * 0.76, k * 0.76, 0, 0, c.width, c.height); stand.append(c);
    cell.append(stand);
    // It faces the player: standing straight up it would be seen from above.
    const up = (a, s, o) => ({ transform: `translateZ(${Math.round(8 + s * s * 34)}px) rotateZ(${a ? -set.yaw : 0}deg) rotateX(${a}deg) scale(${s})`, opacity: o }), lean = low ? 0 : -set.tilt;
    const run = stand.animate([{ ...up(0, 0.8, 0), easing: 'cubic-bezier(.2,.9,.3,1)' }, { ...up(lean, 1.5, 1), offset: 0.3 }, { ...up(lean, 1.56, 1), offset: 0.74, easing: 'ease-in' }, up(lean, 1.7, 0)], { duration: 1250, delay: 140, fill: 'both' });
    run.onfinish = () => stand.remove(); setTimeout(() => stand.remove(), 1800);
    return true;
  }
  // A Summon, seen on the node of the card that arrived. True: the view draws nothing else for it.
  function summon(node, tint, special) {
    if (!moves()) return false;
    draw();
    const cell = node.closest('.od-cell'), p = place(cell);
    if (!p) return false;
    const r = cell.offsetWidth * 0.75;
    ring(p, tint, r, 220);
    if (full()) { if (special) { ring(p, tint, r * 1.35, 310, T.t4); chips(p, tint, 8, 0.8, 230); } setTimeout(() => shake(special ? 2.5 : 1.5), 230); if (!window.DBLiteCast) rise(node, tint); }
    return true;
  }
  // What the table feels of a Summon whose show is drawn by cast.js: called as the card touches down.
  function felt(node, tint, special) {
    const p = moves() && full() && cam && cam.board.contains(node) ? place(node.closest('.od-cell')) : null;
    if (!p) return;
    shake(special ? 2.5 : 1.5); if (special) chips(p, tint, 8, 0.8);
  }
  // An attack: the attacker lifts, strikes at what it attacks and goes back.
  function attack(from, to, mine) {
    if (!moves() || !from || !to) return;
    draw();
    const a = place(from.closest('.od-cell')), cell = to.closest('.od-cell'), b = cell ? place(cell) : { x: 0, y: mine ? cam.H * 1.04 : -cam.H * 0.05 }, card = from.matches('.od-card') ? from : cardIn(from);
    if (!a || !b || !card?.animate) return;
    const dx = (b.x - a.x) * 0.82, dy = -(b.y - a.y) * 0.82, tint = mine ? colours().me : colours().opp, pose = (x, y, z, rx) => ({ translate: `${x}px ${y}px ${z}px`, transform: `translateZ(2px) rotateX(${rx}deg)` });
    const S = speed(), hit = 230 * S;
    card.animate([pose(0, 0, 0, 0), { ...pose(-dx * 0.06, -dy * 0.06, 40, 10), offset: 90 / 520, easing: E.in }, { ...pose(dx, dy, 30, -10), offset: 230 / 520, easing: E.out }, { ...pose(dx * 0.4, dy * 0.4, 30, 0), offset: 330 / 520, easing: E.out }, pose(0, 0, 0, 0)], { duration: 520 * S });
    const target = cardIn(cell);
    target?.animate?.([{ transform: 'translateZ(2px)' }, { transform: 'translateZ(20px) rotateX(14deg) rotateY(-6deg)', offset: 0.25 }, { transform: 'translateZ(2px)' }], { duration: 180 * S, delay: hit });
    ring(b, tint, cam.unit * 0.9, hit);
    if (full()) { chips(b, tint, 8, 1.15, hit); setTimeout(() => shake(3), hit); }
  }
  // ---------- The die and the coin: thrown from the player's side, they come to rest on the server's result ----------
  const REST = { 1: FLAT, 6: turnX(Math.PI), 2: turnX(-Math.PI / 2), 5: turnX(Math.PI / 2), 3: turnY(-Math.PI / 2), 4: turnY(Math.PI / 2), heads: FLAT, tails: turnX(Math.PI) };
  const DUEL_COIN = -2;
  let duelCoin = null;
  const coinFace = result => times(spinZ(set.yaw * Math.PI / 180), REST[result]);
  const coinHome = (x, y, k, angle) => [x + .63 * k * Math.cos(angle), y + .63 * k * Math.sin(angle)];
  const savedCoinSpot = () => set.props.find(p => p.kind === 'duel-coin');
  const objectAt = i => i === DUEL_COIN ? duelCoin : set.props[i];
  // The coin goes after the die's time, 3.3 s from the toss, fading over its last 0.4 s (live QA 2026-11-28: it stayed on the table
  // for minutes, across New hand). One the player holds stays until let go; the place the player chose is kept for the next toss.
  const COIN_LIFE = 3300, COIN_FADE = 400;
  let coinTimer = 0;
  const coinHeld = () => held?.i === DUEL_COIN;
  const coinGone = now => now - duelCoin.born >= COIN_LIFE && !coinHeld();
  // How much of the coin shows now (1 until its fade); a timer wakes the table for the fade, no frame is drawn while it rests.
  function coinLife(now) {
    clearTimeout(coinTimer);
    if (coinHeld()) return 1;
    const left = COIN_LIFE - (now - duelCoin.born);
    if (left > COIN_FADE || still()) { coinTimer = setTimeout(paint, Math.max(0, still() ? left : left - COIN_FADE)); return 1; }
    alive = 2; return Math.max(0, left / COIN_FADE);
  }
  function drawDuelCoin(now) {
    const { x0, y0, at, result } = duelCoin, k = cam.unit * 1.05;
    const f = at === null ? 1 : Math.min(1, (now - at) / 1500);
    if (f < 1) alive = 2;
    // At rest where the thrower's margin is now: the camera may have turned since the toss (a coin the player put down stays put).
    else if (duelCoin.seen !== cam.key) {
      duelCoin.seen = cam.key;
      // A place the player chose that this screen no longer shows (resized, zoomed) is kept for the next toss, not used now.
      if (!duelCoin.auto && !coinShows(duelCoin.x * cam.W / 2, duelCoin.y * cam.H, duelCoin.scale)) duelCoin.auto = true;
      if (duelCoin.auto) { const [mx, my, scale, fits] = coinMargin(duelCoin.mine); duelCoin.x = mx * 2 / cam.W; duelCoin.y = my / cam.H; duelCoin.scale = scale; duelCoin.chip = !fits; }
    }
    const { x, y } = duelCoin, size = k * (duelCoin.scale || 1);
    const go = 1 - (1 - f) ** 2, h = 5.4 * f * (1 - f) + .7 * (1 - f);
    return { kind: 'coin', m: times(turnX((1 - f) ** 1.45 * Math.PI * 10), coinFace(result)), at: [(x0 + (x - x0) * go) * cam.W / 2, (y0 + (y - y0) * go) * cam.H, size * (.05 + h)], k: size, shadow: .44, rest: f >= 1 };
  }
  // Where a die comes to rest: never on the phase circle, the Life Points or a card. The tools cell of the middle row, else
  // an empty Extra Monster Zone, else the mat's margin on the thrower's side.
  function restSpot(kind, mine) {
    const free = cell => cell && !cell.querySelector('.od-card,button,input,[data-act]') && !cell.textContent.trim() && place(cell);
    const jitter = () => (Math.random() - 0.5) * cam.unit * 0.3, other = kind === 'coin' ? 0.25 : -0.25;
    const p = free(cam.board.querySelector('.od-tools')) || free(cam.board.querySelector(`[data-spot="${mine ? 'me' : 'opp'}-ll"]`)) || free(cam.board.querySelector(`[data-spot="${mine ? 'me' : 'opp'}-lr"]`));
    if (p) return [p.x + other * cam.unit + jitter(), p.y + jitter()];
    // In sight: as far out as the stage shows, at the height of that player's row.
    const y = mine ? .36 : .64, side = mine ? 1 : -1, x = side * (cam.W / 2 + cam.unit * .64), edge = Math.max(32, cam.unit * cam.s * .62);
    const spots = [0, -.10, .10, -.21, .21].map(offset => {
      const [sx, sy] = toScreen(x, cam.H * (y + offset));
      return toTable(num(sx, edge, cam.stage.clientWidth - edge, sx), num(sy, edge, cam.stage.clientHeight - edge, sy));
    });
    const q = spots.find(spot => set.props.every(prop => prop.kind === 'duel-coin' ||
      Math.hypot(spot.x - prop.x * cam.W / 2, spot.y - prop.y * cam.H) > cam.unit * (.29 + .48 * prop.size))) || spots[0];
    return [q.x, q.y + jitter()];
  }
  // The coin stays after its toss, so it rests off the board: in the margin beside the thrower's row, whole on the screen (the board's
  // edge fades what is less than 24 px inside), clear of the objects on the table; never on the tools cell or any other control.
  // The whole coin is on the screen there.
  const coinShows = (x, y, scale = 1) => { const [sx, sy] = toScreen(x, y), r = cam.unit * 1.05 * scale * cam.s * .6; return Math.min(sx - r, cam.stage.clientWidth - r - sx, sy - r, cam.stage.clientHeight - r - sy) >= 0; };
  function coinMargin(mine) {
    const w = cam.stage.clientWidth, h = cam.stage.clientHeight, U = cam.unit, best = { room: -Infinity };
    const clearOfProps = (x, y) => set.props.every(p => p.kind === 'duel-coin' || Math.hypot(x - p.x * cam.W / 2, y - p.y * cam.H) > U * (.29 + .48 * p.size));
    // Nor under the hands and the buttons beside them, which lie over the table (it rested under the hand in a small window: seen).
    const box = cam.stage.getBoundingClientRect(), over = [...cam.stage.querySelectorAll(':scope>:is(.od-hand,.od-opphand)>.od-card,:scope>:not(.od-board) button,:scope>.od-actions')]
      .map(n => n.getBoundingClientRect()).filter(q => q.width).map(q => [q.left - box.left, q.top - box.top, q.right - box.left, q.bottom - box.top]);
    const covered = (sx, sy, r) => over.some(([l, t, R, b]) => Math.hypot(sx - Math.max(l, Math.min(R, sx)), sy - Math.max(t, Math.min(b, sy))) < r);
    // On a screen with no room for it whole, a smaller coin. Every place tried is off the board, so it covers no zone or control.
    const own = mine ? 1 : -1, places = scale => [
      // Beside the thrower's row, then further along that side, then in front of the thrower's edge (a tall screen), then the other side.
      ...[0, -.08, .08, -.16, .16, .26, .36, .46, .56].flatMap(o => [.75, .95, 1.2, 1.5, 1.9, 2.4].map(d => [own * (cam.W / 2 + d * scale * U), cam.H * Math.max(.05, Math.min(.95, (mine ? .3 : .7) + o))])),
      ...[.95, 1.2, 1.5, 1.9].flatMap(d => [.3, .2, .42].map(x => [own * cam.W * x, mine ? -d * scale * U : cam.H + d * scale * U])),
      ...[0, -.1, .1, -.2, .2].flatMap(o => [.75, .95, 1.2, 1.5, 1.9].map(d => [-own * (cam.W / 2 + d * scale * U), cam.H * (.5 + o)])),
    ];
    for (const scale of [1, .8, .62, .48]) {
      const r = U * 1.05 * scale * cam.s * .6 + 4;
      for (const [x, y] of places(scale)) {
        const [sx, sy] = toScreen(x, y), room = Math.min(sx - r, w - r - sx, sy - r, h - r - sy);
        if (room >= 0 && clearOfProps(x, y) && !covered(sx, sy, r)) return [x, y, scale, true];
        if (room > best.room && !covered(sx, sy, r)) Object.assign(best, { room, x, y, scale });
      }
    }
    // Nowhere off the board shows it whole (a narrow window, or zoomed in): it lands beside the thrower's Life Points and rests there
    // as a small chip with its face (coinChip), never on a zone and never out of sight.
    const p = lifeSpot(mine);
    if (p) return [p.x, p.y, .48, false];
    if (best.x === undefined) return [0, mine ? -U * .8 : cam.H + U * .8, .48, true];
    const r = U * 1.05 * best.scale * cam.s * .6, [sx, sy] = toScreen(best.x, best.y), q = toTable(num(sx, r, w - r, sx), num(sy, r, h - r, sy));
    return [q.x, q.y, best.scale, true];
  }
  const lifeOf = mine => cam?.board.querySelector(`.od-life>.lp.${mine ? 'me' : 'opp'}`);
  function lifeSpot(mine) { const n = lifeOf(mine); return n ? place(n) : null; }
  // The coin's face beside the thrower's Life Points, while the coin itself has no room to rest whole on the screen.
  let chip = null;
  function coinChip() {
    const want = duelCoin?.chip && cam && coinSettled() ? lifeOf(duelCoin.mine) : null;
    if (!want) { chip?.remove(); chip = null; return; }
    if (!chip) { chip = document.createElement('span'); chip.className = 'sp-coin-chip'; chip.setAttribute('role', 'img'); }
    const face = duelCoin.result === 'heads' ? 'H' : 'T', label = `Coin: ${faceLabel(duelCoin.result)}`;
    if (chip.textContent !== face) chip.textContent = face;
    if (chip.getAttribute('aria-label') !== label) { chip.setAttribute('aria-label', label); chip.title = label; }
    if (chip.parentElement !== want.parentElement) want.parentElement.append(chip);
    const at = `left:${want.offsetLeft + want.offsetWidth + 4}px;top:${Math.round(want.offsetTop + want.offsetHeight / 2)}px`;
    if (chip.dataset.at !== at) { chip.dataset.at = at; chip.style.cssText = at; }
  }
  function roll(kind, result, mine) {
    if (!active(host()) || (kind !== 'coin' && still()) || !Object.hasOwn(REST, result)) return false;
    if (kind === 'coin' ? !['heads', 'tails'].includes(result) : !/^[1-6]$/.test(String(result))) return false;
    draw(); if (!cam || !start()) return false;
    const U = cam.unit, x0 = (Math.random() - 0.5) * cam.W * 0.3, y0 = mine ? cam.H * 0.04 : cam.H * 0.96;
    // It shows its face for the die's time (COIN_LIFE), or until the next toss or the end of the duel (another duelId, or another view).
    if (kind === 'coin') {
      // One coin on the table at a time: with a coin stack there, the toss lands where the stack's own coin lies, and that one is put away.
      const stack = set.props.findIndex(p => p.kind === 'coins'), sp = set.props[stack], home = sp && coinHome(sp.x * cam.W / 2, sp.y * cam.H, cam.unit * .8 * sp.size, sp.turn);
      const onStack = home && coinShows(home[0], home[1], .61 * sp.size) ? { x: home[0] * 2 / cam.W, y: home[1] / cam.H, scale: .61 * sp.size } : null;
      if (onStack) st(stack).result = null;
      const saved = !onStack && savedCoinSpot() && coinShows(savedCoinSpot().x * cam.W / 2, savedCoinSpot().y * cam.H) ? savedCoinSpot() : null, [x1, y1, scale = 1, fits = true] = saved || onStack ? [] : coinMargin(mine), spot = onStack || (saved ? { x: saved.x, y: saved.y, scale: 1 } : { x: x1 * 2 / cam.W, y: y1 / cam.H, scale });
      duelCoin = { kind: 'duel-coin', ...spot, result, mine, auto: !saved && !onStack, chip: !fits, seen: cam.key, duel: window.duelId, x0: x0 * 2 / cam.W, y0: y0 / cam.H, at: still() ? null : performance.now(), born: performance.now(), root: cam.root };
      paint(); return true;
    }
    const [x1, y1] = restSpot(kind, mine);
    const q = Math.random() * .8 - .4, axis = [-Math.cos(q) * (mine ? 1 : -1), Math.sin(q), 0];
    const end = times(spinZ((Math.random() - .5) * .9), REST[result]);
    // The last hop is the lowest; it lies still from 1.5 s on.
    const HOPS = [[0, 0.4, 2.3], [0.4, 0.68, 0.85], [0.68, 0.87, 0.3], [0.87, 1, 0.07]];
    animate({ for: 3300, things: t => {
      const s = Math.min(1, t * 3300 / 1500), go = 1 - (1 - s) ** 2, hop = HOPS.find(h => s <= h[1]) || HOPS[3], f = (s - hop[0]) / (hop[1] - hop[0]), z = s >= 1 ? 0 : 4 * f * (1 - f) * hop[2] * U + (hop[0] === 0 ? (1 - f) * U * 0.8 : 0);
      const left = (1 - s) ** 1.7 * Math.PI * 5;
      return [{ kind: 'thrown', m: times(aboutAxis(axis, left), end), at: [x0 + (x1 - x0) * go, y0 + (y1 - y0) * go, .31 * U + z], k: U, shadow: 0.55, fade: Math.min(1, (1 - t) * 8) }];
    } });
    return true;
  }

  // ---------- Cards under the pointer ----------
  // The zone lifted with the tipped card is kept with it: the card may have left it meanwhile (audit-b #13).
  let tipped = null, tippedCell = null;
  function untip() { if (!tipped) return; for (const k of ['--rx', '--ry', '--z', '--mx', '--my']) tipped.style.removeProperty(k); tipped.classList.remove('sp-tip'); for (const n of tipped.querySelectorAll(':scope>.sp-relief')) n.remove(); tippedCell?.style.removeProperty('--sp-tipz'); tipped = tippedCell = null; }
  let tipAt = -Infinity, foilHovered = null;
  // Only a value that changed is written: each write restyles the card and all it holds (fb4-hover trace, 2026-11-28).
  const tipSet = (node, name, value) => { if (node.style.getPropertyValue(name) !== value) node.style.setProperty(name, value); };
  // The pointer's last position is read and written in the next animation frame, with that frame's own layout: read in the event, the
  // boxes forced a layout of their own each time the pointer crossed onto a card (fb4-hover trace, 2026-11-28).
  let tipEvent = null, tipFrame = 0;
  const tipLater = () => { tipFrame = (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : run => setTimeout(run, 16))(tipNow); };
  document.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch') return;
    tipEvent = event; if (!tipFrame) tipLater();
  }, { passive: true, capture: true });
  function tipNow() {
    tipFrame = 0; const event = tipEvent; if (!event) return;
    // At most one sample in 14 ms (a fast screen's every other frame); the last one waits for the next frame.
    const now = performance.now(); if (now - tipAt < 14) { tipLater(); return; } tipAt = now; tipEvent = null;
    // Everything read first (the foil's box, the tipped card's box and size), then written: one layout per pointer sample (audit #18).
    const root = host(), pointed = event.buttons ? null : event.target?.closest?.('.od-card');
    const foil = !low && pointed?.dataset.rare && root?.contains(pointed) ? pointed : null;
    const tilting = !!(cam && set.on && set.cards && !still());
    const card = tilting && !event.buttons ? event.target?.closest?.('.od-hand .od-card') || event.target?.closest?.('.od-board .od-cell:not(.pile)')?.querySelector(':scope>.od-card') : null;
    const tip = card && root?.contains(card) && !card.classList.contains('dragging') ? card : null;
    const bounds = foil?.getBoundingClientRect(), b = tip ? (tip === foil ? bounds : tip.getBoundingClientRect()) : null;
    const reliefOn = !low && !!tip && full() && !tip.classList.contains('down') && !tip.dataset.rare, size = tip ? [tip.offsetWidth, tip.offsetHeight] : null;
    if (foilHovered && foilHovered !== foil) { foilHovered.style.removeProperty('--mx'); foilHovered.style.removeProperty('--my'); }
    foilHovered = foil;
    if (foil && !lowPower()) {
      tipSet(foil, '--mx', `${Math.round(num((event.clientX - bounds.left) / bounds.width, 0, 1, .5) * 100)}%`);
      tipSet(foil, '--my', `${Math.round(num((event.clientY - bounds.top) / bounds.height, 0, 1, .5) * 100)}%`);
    }
    if (!tilting) return;
    if (!tip || lowPower() && !card.closest('.od-cell')) { untip(); return; }
    if (card !== tipped) { untip(); card.classList.add('sp-tip'); }
    const x = num((event.clientX - b.left) / b.width * 2 - 1, -1, 1, 0), y = num((event.clientY - b.top) / b.height * 2 - 1, -1, 1, 0), turned = card.classList.contains('theirs') ? -1 : 1, def = card.classList.contains('def');
    tipped = card;
    if (reliefOn && !lowPower()) relief(card, x, y, size);
    // Tipped to its very edge its lowest corner stays above the mat (user, 2026-11-27: cards sank into the table): lifted by as much as
    // the tip takes that corner down (half its height by the X turn, half its width by the Y turn), 10 px at least.
    const rx = -(def ? x : y) * 9 * turned, ry = (def ? -y : x) * 9 * turned, sink = size[1] / 2 * Math.sin(Math.abs(rx) * Math.PI / 180) + size[0] / 2 * Math.sin(Math.abs(ry) * Math.PI / 180);
    // Hand cards stay aligned with their sleeves. Only cards on the field gain height.
    const cell = card.parentElement?.classList.contains('od-cell') ? card.parentElement : null, up = Math.max(10, Math.ceil(sink + 3));
    tipSet(card, '--rx', `${rx.toFixed(1)}deg`); tipSet(card, '--ry', `${ry.toFixed(1)}deg`); if (cell) tipSet(card, '--z', `calc(var(--sp-lift,2px) + ${up}px)`);
    if (!low) { tipSet(card, '--mx', `${Math.round(x * 50 + 50)}%`); tipSet(card, '--my', `${Math.round(y * 50 + 50)}%`); }
    // What stands on it is lifted with it: a figure never sinks into the card under it.
    if (tippedCell && tippedCell !== cell) tippedCell.style.removeProperty('--sp-tipz');
    tippedCell = cell;
    if (cell) tipSet(cell, '--sp-tipz', `${up}px`);
  }

  // ---------- Things on the table ----------
  const actions = { candle: 'Toggle flame', crystal: 'Change colour', orb: 'Lift orb', hourglass: 'Start / pause', tower: 'Tip tower', goblet: 'Change fill', lantern: 'Toggle lantern', coins: 'Toss coin', dice: 'Roll dice', top: 'Spin', spinner: 'Spin', bell: 'Ring bell' };
  const spins = p => p.kind === 'spinner' || p.kind === 'top';
  const objectName = p => KINDS[p.kind] || 'Duel coin';
  const resultOf = i => i === DUEL_COIN ? duelCoin?.result : states.get(i)?.result;
  const faceLabel = result => result === 'heads' ? 'Heads' : 'Tails';
  const coinSettled = () => duelCoin.at === null || performance.now() - duelCoin.at >= 1500;
  const objectIds = () => [...set.props.flatMap((p, i) => p.kind === 'duel-coin' ? [] : [i]), ...(duelCoin && coinSettled() ? [DUEL_COIN] : [])];
  function thingAt(event) {
    if (!cam || !active(host())) return -1;
    // No thing on the table: the stage's box is not read (fb4-hover: a layout of its own each time the pointer left a card).
    const ids = objectIds(); if (!ids.length) return -1;
    const [x, y] = inStage(event);
    let best = -1, near = Infinity;
    const check = (i, px, py, u, height, radius) => {
      const [ax, ay] = toScreen(px, py), [tx, ty] = toScreen(px, py, height * u), half = Math.max(10, u * radius * cam.s);
      const d = Math.hypot(x - (ax + tx) / 2, y - (ay + ty) / 2);
      if (x >= Math.min(ax, tx) - half && x <= Math.max(ax, tx) + half && y >= Math.min(ay, ty) - half && y <= Math.max(ay, ty) + half * .7 && d < near) { near = d; best = i; }
    };
    for (const i of ids) {
      const p = objectAt(i), u = cam.unit * (i === DUEL_COIN ? 1.05 * (p.scale || 1) : .8 * p.size), px = p.x * cam.W / 2, py = p.y * cam.H;
      const heights = { spinner: .17, dice: .36, coins: .37, 'duel-coin': .05, hourglass: clockOfIfPresent(i)?.tipped != null ? .34 : 1.1 };
      check(i, px, py, u, heights[p.kind] ?? 1, p.kind === 'spinner' ? .58 : .42);
      if (p.kind === 'coins' && resultOf(i)) check(i, ...coinHome(px, py, u, p.turn), u, .06, .35);
    }
    return best;
  }
  const clockOfIfPresent = i => states.get(i)?.timer;
  const overOurs = event => cam && event.target?.closest?.('.od-stage') === cam.stage && !event.target.closest('.od-card,.od-btn,button,input,.od-viewer,.od-arc,.od-fan,.od-util,.pile,.sp-viewui');
  const bare = event => cam && (event.target === cam.stage || event.target === cam.board || event.target === canvas);
  let orbit = null, held = null, menu = null, moveNext = null, hovered = null, blockedClick = null;
  const inStage = event => { const b = cam.stage.getBoundingClientRect(); return [event.clientX - b.left, event.clientY - b.top]; };
  function hoverObject(target, i) {
    if (hovered && (hovered.target !== target || i === -1)) {
      const { target, title } = hovered;
      if (title === null) target.removeAttribute('title'); else target.setAttribute('title', title);
      hovered = null;
    }
    document.documentElement.classList.toggle('sp-hand', i !== -1);
    if (i === -1) return;
    hovered ||= { target, title: target.getAttribute('title') };
    const p = objectAt(i), result = resultOf(i), click = actions[p.kind];
    const hint = `${objectName(p)}${result ? ' · ' + faceLabel(result) : ''} · ${click ? 'Click: ' + click + ' · ' : ''}${spins(p) ? 'Drag to spin, Shift+drag to move' : 'Drag to move'} · Right-click for options`;
    if (target.title !== hint) target.title = hint;
  }
  function closeMenu() { menu?.remove(); menu = null; }
  function removeObject(i) {
    if (i === DUEL_COIN) {
      duelCoin = null; set.props = set.props.filter(p => p.kind !== 'duel-coin');
    } else {
      clearTimeout(clockOfIfPresent(i)?.wake);
      states.delete(i);
      for (let j = i + 1; j < set.props.length; j++) {
        if (states.has(j)) states.set(j - 1, states.get(j)); else states.delete(j - 1);
        states.delete(j);
      }
      set.props.splice(i, 1);
    }
    moveNext = null; hoverObject(null, -1); save(); paint();
  }
  function openMenu(i, x, y) {
    closeMenu();
    const p = objectAt(i), s = i === DUEL_COIN ? null : st(i);
    const box = document.createElement('div'); box.className = 'sp-object-menu';
    const title = document.createElement('strong'), result = resultOf(i);
    title.textContent = objectName(p) + (result ? ' · ' + faceLabel(result) : ''); box.append(title);
    const action = (label, run) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
      b.addEventListener('click', () => { closeMenu(); run(); }); return b;
    };
    if (p.kind === 'hourglass') {
      const timer = clockOf(s);
      box.append(action(timer.end !== null ? 'Pause' : 'Start', () => act(i)), action('Reset', () => resetTimer(s)));
      for (const seconds of [30, 60, 120, 180, 300, 600]) box.append(action(seconds < 60 ? '30 seconds' : `${seconds / 60} min`, () => resetTimer(s, seconds)));
      const form = document.createElement('form'), label = document.createElement('label'), length = document.createElement('input');
      length.type = 'number'; length.min = '10'; length.max = '3600'; length.required = true; length.value = String(timer.length / 1000);
      label.append('Custom seconds', length);
      const submit = document.createElement('button'); submit.type = 'submit'; submit.textContent = 'Set length';
      form.append(label, submit); box.append(form);
      form.addEventListener('submit', event => { event.preventDefault(); if (!length.checkValidity()) return; resetTimer(s, length.valueAsNumber); closeMenu(); });
    } else if (actions[p.kind]) box.append(action(actions[p.kind], () => act(i)));
    box.append(action('Move · drag object', () => { moveNext = i; }), action('Remove', () => removeObject(i)));
    // In the view itself: when DuelingBook's own screen takes over and the view is hidden, it goes with it (review #18).
    for (const type of ['pointerdown', 'mousedown', 'dblclick']) box.addEventListener(type, event => event.stopPropagation());
    (cam?.root || host() || document.body).append(box); menu = box;
    box.style.left = `${Math.max(4, Math.min(x, window.innerWidth - box.offsetWidth - 4))}px`;
    box.style.top = `${Math.max(4, Math.min(y, window.innerHeight - box.offsetHeight - 4))}px`;
    box.querySelector('button')?.focus({ preventScroll: true });
  }
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !menu) return;
    closeMenu(); event.stopPropagation(); event.preventDefault();
  }, true);
  window.addEventListener('contextmenu', event => {
    closeMenu();
    const i = overOurs(event) ? thingAt(event) : -1;
    if (i === -1) return;
    event.preventDefault(); event.stopPropagation(); openMenu(i, event.clientX, event.clientY);
  }, true);
  window.addEventListener('click', event => {
    if (blockedClick) {
      const { x, y, at } = blockedClick; blockedClick = null;
      if (performance.now() - at < 400 && Math.hypot(event.clientX - x, event.clientY - y) < 6 && !menu?.contains(event.target)) {
        event.stopPropagation(); event.preventDefault(); return;
      }
    }
    if (menu && !menu.contains(event.target) && !held?.long) closeMenu();
  }, true);
  window.addEventListener('pointerdown', event => {
    blockedClick = null;
    if (menu?.contains(event.target)) return;
    closeMenu();
    if (held || !cam || !active(host()) || event.button > 1 || event.target?.closest?.('.od-stage') !== cam.stage) return;
    const [sx, sy] = inStage(event), i = event.button === 0 && overOurs(event) ? thingAt(event) : -1;
    if (i !== -1) {
      event.preventDefault(); event.stopPropagation();
      const p = objectAt(i), px = p.x * cam.W / 2, py = p.y * cam.H, q = toTable(sx, sy);
      const mode = spins(p) && !event.shiftKey && moveNext !== i ? 'spin' : 'move';
      moveNext = null;
      held = { i, pointer: event.pointerId, mode, dx: px - q.x, dy: py - q.y, x0: event.clientX, y0: event.clientY, moved: false, angle: Math.hypot(q.x - px, q.y - py) > 5 ? Math.atan2(q.y - py, q.x - px) : null, trail: [[performance.now(), 0]], arc: 0 };
      if (event.pointerType === 'touch') {
        const press = held;
        press.menu = setTimeout(() => {
          if (held !== press || press.moved) return;
          press.long = true; openMenu(i, press.x0, press.y0);
        }, 500);
      }
      return;
    }
    if (bare(event)) { orbit = { pan: event.button === 1 || event.shiftKey, x: event.clientX, y: event.clientY, yaw: set.yaw, tilt: set.tilt, px: set.px, py: set.py, moved: false }; if (event.button === 1) event.preventDefault(); }
  }, true);
  window.addEventListener('pointermove', event => {
    if (held && cam && held.pointer === event.pointerId) {
      if (held.long) return;
      if (!held.moved && Math.hypot(event.clientX - held.x0, event.clientY - held.y0) < 5) return;
      event.preventDefault(); event.stopPropagation(); held.moved = true; clearTimeout(held.menu);
      document.documentElement.classList.add('sp-grab');
      const h = held, p = objectAt(h.i), q = toTable(...inStage(event)), s = h.i === DUEL_COIN ? null : st(h.i);
      if (h.i === DUEL_COIN) p.auto = false;
      if (s) { s.spin = 0; s.fell = 0; }
      if (h.mode === 'spin') {
        const x = q.x - p.x * cam.W / 2, y = q.y - p.y * cam.H;
        if (Math.hypot(x, y) >= 5) {
          const angle = Math.atan2(y, x), delta = h.angle === null ? 0 : angle - h.angle;
          const arc = Math.atan2(Math.sin(delta), Math.cos(delta));
          s.yaw += arc; h.arc += arc; h.angle = angle;
          h.trail.push([performance.now(), h.arc]); if (h.trail.length > 20) h.trail.shift();
        }
      } else {
        p.x = num((q.x + h.dx) * 2 / cam.W, -1.95, 1.95, 0);
        p.y = num((q.y + h.dy) / cam.H, -.3, 1.2, .5);
        if (s?.dice) s.dice = null;
      }
      paint(); return;
    }
    if (orbit && cam) {
      const dx = event.clientX - orbit.x, dy = event.clientY - orbit.y; if (!orbit.moved && Math.hypot(dx, dy) < 5) return;
      orbit.moved = true; document.documentElement.classList.add('sp-grab');
      if (orbit.pan) { set.px = num(orbit.px + dx / cam.stage.clientWidth, -1, 1, 0); set.py = num(orbit.py + dy / cam.stage.clientHeight, -1, 1, 0); }
      else { const way = sy => sy < cam.oy ? 1 : -1, b = cam.stage.getBoundingClientRect(); let yaw = orbit.yaw - dx * 0.28 * way(orbit.y - b.top); yaw = ((yaw + 180) % 360 + 360) % 360 - 180; set.yaw = yaw; set.tilt = num(orbit.tilt - dy * 0.14, 0, 60, 24); }
      // Full precision while dragging (rounding here made a slow drag turn in visible steps, user 2026-12-01); rounded on release.
      turn(); return;
    }
    if (event.pointerType !== 'touch' && !event.buttons) hoverObject(event.target, overOurs(event) ? thingAt(event) : -1);
  }, true);
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, event => {
    document.documentElement.classList.remove('sp-grab');
    if (held?.pointer === event.pointerId && held) {
      const h = held, p = objectAt(h.i), now = performance.now(); held = null;
      clearTimeout(h.menu); event.stopPropagation();
      if (type === 'pointerup') blockedClick = { x: event.clientX, y: event.clientY, at: now };
      if (!p) return;
      if (!h.moved) { if (type === 'pointerup' && !h.long) act(h.i); return; }
      if (h.mode === 'spin') {
        const last = h.trail[h.trail.length - 1], first = h.trail.find(q => last[0] - q[0] <= 90);
        if (type === 'pointerup' && !still() && now - last[0] < 90 && last[0] > first[0]) {
          st(h.i).spin = num((last[1] - first[1]) * 1000 / (last[0] - first[0]), -60, 60, 0);
        }
      } else {
        if (h.i === DUEL_COIN) {
          const spot = savedCoinSpot() || { kind: 'duel-coin' };
          Object.assign(spot, { x: p.x, y: p.y });
          if (!savedCoinSpot()) set.props.push(spot);
        }
        save();
      }
      lastStep = now; paint(); return;
    }
    if (orbit) {
      const o = orbit; orbit = null;
      if (o.moved) {
        if (type === 'pointerup') blockedClick = { x: event.clientX, y: event.clientY, at: performance.now() };
        if (!o.pan) {
          const yaw = Math.abs(set.yaw) < 3 ? 0 : Math.round(set.yaw * 2) / 2, tilt = Math.round(set.tilt);
          if (yaw !== set.yaw || tilt !== set.tilt) { set.yaw = yaw; set.tilt = tilt; turn(); }
        }
        save();
      }
    }
  }, true);
  window.addEventListener('wheel', event => {
    if (!cam || !active(host()) || event.ctrlKey) return;
    const hit = arranging && overOurs(event) ? thingAt(event) : -1, i = hit === DUEL_COIN ? -1 : hit;
    if (i >= 0) { event.preventDefault(); event.stopImmediatePropagation(); const p = set.props[i]; if (event.shiftKey) p.turn = (p.turn + Math.sign(event.deltaY || event.deltaX) * 0.2) % 6.28; else p.size = num(p.size * (event.deltaY < 0 ? 1.07 : 0.935), 0.4, 2.5, 1); save(); paint(); return; }
    if (!bare(event)) return;
    // The point under the pointer stays under it.
    event.preventDefault(); event.stopImmediatePropagation(); const [sx, sy] = inStage(event), before = toTable(sx, sy); set.zoom = num(set.zoom * (event.deltaY < 0 ? 1.09 : 1 / 1.09), 0.6, 3, 1); if (Math.abs(set.zoom - 1) < 0.04) set.zoom = 1; draw(true);
    if (cam && set.zoom !== 1) { const [nx, ny] = toScreen(before.x, before.y); set.px = num(set.px + (sx - nx) / cam.stage.clientWidth, -1, 1, 0); set.py = num(set.py + (sy - ny) / cam.stage.clientHeight, -1, 1, 0); }
    turn(); clearTimeout(zoomSave); zoomSave = setTimeout(() => { save(); draw(); }, 300);
  }, { passive: false, capture: true });
  let zoomSave = 0;
  // Twice on the bare table: back to the first view.
  // The whole camera back to its first view: turn, angle, zoom and pan, in 300 ms.
  function resetView() {
    const from = { ...set }, home = clean(null), at = performance.now(), go = now => { const f = still() ? 1 : Math.min(1, (now - at) / 300), e = ease(f); set.yaw = f < 1 ? Math.round((from.yaw * (1 - e)) * 2) / 2 : 0; set.tilt = Math.round(from.tilt + (home.tilt - from.tilt) * e); set.zoom = from.zoom + (1 - from.zoom) * e; set.px = from.px * (1 - e); set.py = from.py * (1 - e); if (f >= 1) Object.assign(set, { yaw: 0, tilt: home.tilt, zoom: 1, px: 0, py: 0 }); turn(); if (f < 1) requestAnimationFrame(go); else save(); };
    requestAnimationFrame(go);
  }
  // ---------- For a new player (user, 2026-11-29: "the 3D controls aren't the easiest for a new player") ----------
  // Reset view in the table's corner while the camera is away from its first view, and once, the first time the table is seen, what
  // the mouse does on it (kept as dismissed in this browser).
  const HINT_KEY = 'dblite-space-hint';
  let viewUi = null, resetButton = null, hintBox = null;
  const awayFromHome = () => { const home = clean(null); return set.yaw !== 0 || set.tilt !== home.tilt || Math.abs(set.zoom - 1) > 0.01 || Math.abs(set.px) > 0.01 || Math.abs(set.py) > 0.01; };
  const hintSeen = () => { try { return localStorage.getItem(HINT_KEY) === '1'; } catch { return true; } };
  function viewControls() {
    const stage = cam?.stage;
    if (!stage) return;
    if (!viewUi) {
      viewUi = document.createElement('div'); viewUi.className = 'sp-viewui';
      resetButton = document.createElement('button'); resetButton.type = 'button'; resetButton.className = 'sp-reset'; resetButton.textContent = 'Reset view'; resetButton.dataset.act = 'reset-view';
      resetButton.title = 'Back to the first view (a double-click on the table does it too)';
      resetButton.addEventListener('click', event => { event.stopPropagation(); resetView(); });
      viewUi.append(resetButton);
      for (const type of ['pointerdown', 'mousedown', 'dblclick', 'contextmenu']) viewUi.addEventListener(type, event => event.stopPropagation());
    }
    if (!hintBox && !hintSeen()) {
      hintBox = document.createElement('div'); hintBox.className = 'sp-hint'; hintBox.setAttribute('role', 'note');
      const text = document.createElement('p'); text.textContent = '3D table: drag it to turn it, Shift+drag (or drag with the wheel pressed) to slide it, wheel to zoom, double-click to go back to the first view.';
      const ok = document.createElement('button'); ok.type = 'button'; ok.textContent = 'Got it'; ok.dataset.act = 'hint-ok';
      ok.addEventListener('click', event => { event.stopPropagation(); try { localStorage.setItem(HINT_KEY, '1'); } catch {} hintBox?.remove(); hintBox = null; });
      hintBox.append(text, ok); viewUi.append(hintBox);
    }
    if (viewUi.parentElement !== stage) stage.append(viewUi);
    const away = awayFromHome(); if (resetButton.hidden === away) resetButton.hidden = !away;
    viewUi.hidden = resetButton.hidden && !hintBox;
  }
  // The showcase's camera (docs/spellspeed-onboarding-showcase.md A3): angle, turn, zoom and pan moved to `to` in `ms`, one light
  // redraw a frame, on whatever set is shown (the showcase tries a table, so nothing is saved); no refit, which would undo its zooms.
  // Reduced motion: at once. The main-thread time of each frame is kept for the showcase's measure (glideStats).
  let gliding = 0;
  const glideTimes = [];
  function glide(to = {}, ms = 900) {
    const from = { tilt: set.tilt, yaw: set.yaw, zoom: set.zoom, px: set.px, py: set.py }, end = { ...from };
    for (const k of Object.keys(from)) if (Number.isFinite(to[k])) end[k] = to[k];
    end.tilt = num(end.tilt, 0, 60, from.tilt); end.yaw = num(end.yaw, -180, 180, from.yaw); end.zoom = num(end.zoom, 0.6, 3, from.zoom); end.px = num(end.px, -1, 1, from.px); end.py = num(end.py, -1, 1, from.py);
    const mine = ++gliding, at = performance.now(), length = still() ? 0 : Math.max(0, ms);
    return new Promise(done => {
      const go = now => {
        if (mine !== gliding) { done(false); return; }
        const t0 = performance.now(), f = length ? Math.min(1, (now - at) / length) : 1, e = ease(f);
        for (const k of Object.keys(from)) set[k] = from[k] + (end[k] - from[k]) * e;
        try { draw(true); } catch {}
        glideTimes.push(performance.now() - t0); if (glideTimes.length > 4000) glideTimes.shift();
        if (f < 1) requestAnimationFrame(go); else { Object.assign(set, end); try { draw(); } catch {} done(true); }
      };
      requestAnimationFrame(go);
    });
  }
  const glideStats = (clear = false) => { const out = glideTimes.slice(); if (clear) glideTimes.length = 0; return out; };
  // Anywhere on the table that is not a card, a pile, an object or a control: an empty zone, the mat or the wood (it reset only on
  // the stage or the board themselves: 2 of 4 double clicks, seen live).
  const onTable = event => cam && event.target?.closest?.('.od-stage') === cam.stage && !event.target.closest('.od-card,.od-btn,button,input,select,textarea,.od-viewer,.od-arc,.od-fan,.od-util,.pile,[data-pile],.od-hand,.od-opphand,.od-actions,.sp-viewui') && thingAt(event) === -1;
  window.addEventListener('dblclick', event => { const home = clean(null); if (cam && active(host()) && onTable(event) && (set.yaw || set.zoom !== 1 || set.px || set.py || set.tilt !== home.tilt)) { event.stopPropagation(); resetView(); } }, true);

  // ---------- Its part of Customize ----------
  // A preset being tried: shown, not stored; null: back to the player's own.
  let own = null;
  const cancelTimers = table => { for (const s of table.values()) clearTimeout(s.timer?.wake); };
  function refreshTable() { closeMenu(); untip(); draw(); paint(); window.DBLiteOwnDuel?.redraw?.(true); }
  function tryTable(v) {
    if (v) {
      if (own) cancelTimers(states); else own = { set, states };
      set = clean(v); states = new Map();
    } else if (own) {
      cancelTimers(states); ({ set, states } = own); own = null;
    }
    refreshTable();
  }
  function applySettings(next, keepProps = false) {
    if (!keepProps) for (const [i, s] of states) if (JSON.stringify(set.props[i]) !== JSON.stringify(next.props[i])) {
      clearTimeout(s.timer?.wake); states.delete(i);
    }
    if (held) { clearTimeout(held.menu); held = null; document.documentElement.classList.remove('sp-grab'); }
    set = next;
  }
  // The first time the table is laid, it comes with an hourglass, a die and a coin; the other objects are one click away (#24).
  const FIRST_PROPS = [{ kind: 'hourglass', x: -1.13, y: .52 }, { kind: 'dice', x: 1.13, y: .32 }, { kind: 'coins', x: 1.13, y: .71 }];
  function change(patch, keepProps = false) {
    if (own) { cancelTimers(own.states); own = null; }
    const next = clean({ ...set, ...patch });
    if (next.on && !next.seeded) { if (!next.props.length) next.props = clean({ props: FIRST_PROPS }).props; next.seeded = true; }
    applySettings(next, keepProps);
    save(); refreshTable();
  }
  function options(patch) { set = clean({ ...set, ...patch }); if (!own) save(); draw(); }
  // Free places beside the board first.
  const PLACES = [[-1.13, 0.12], [1.13, 0.12], [-1.13, 0.52], [1.13, 0.52], [-1.13, 0.9], [1.13, 0.9], [-1.13, 0.32], [1.13, 0.32], [-1.13, 0.71], [1.13, 0.71], [-1.36, 0.8], [1.36, 0.8]];
  const propsFull = () => set.props.filter(p => p.kind !== 'duel-coin').length >= MAX_PROPS;
  function add(kind) {
    if (propsFull() || !Object.hasOwn(KINDS, kind)) return false;
    const [x, y] = PLACES.find(([x, y]) => !set.props.some(p => Math.hypot(p.x - x, (p.y - y) * 2) < 0.2)) || [0, 0.5];
    change({ on: true, props: [...set.props, { kind, x, y, size: 1, turn: 0 }] }, true); return true;
  }
  // The objects the player put on the table; the duel's own coin (DuelingBook's coin toss) is not one of them and stays.
  const placedProps = () => set.props.filter(p => p.kind !== 'duel-coin').length;
  function clearProps() {
    if (!placedProps()) return false;
    closeMenu(); moveNext = null; hoverObject(null, -1);
    change({ props: set.props.filter(p => p.kind === 'duel-coin') });
    return true;
  }
  function lookControls(box, row, choice) {
    // Every card's finish unless it has its own: the presets (a card's own mix is set from its menu).
    // A default that is a mix of its own (an earlier build's Ultra Rare, say) is offered too, so it stays chosen and reachable.
    const mix = set.rarity && !R.presets().some(p => p.id === set.rarity) ? [[set.rarity, `${R.label(set.rarity)}: ${R.describe(set.rarity)}`]] : [];
    const rare = row(box, 'Finish', choice([...R.presets().map(p => [p.id, p.label]), ...mix], v => options({ rarity: v })));
    const opp = row(box, "Opponent's cards too", choice([['', 'Off'], ['on', 'On']], v => options({ rarityOpp: v === 'on' })));
    const sleeves = row(box, 'Sleeves', choice([['on', 'On'], ['', 'Off']], v => options({ sleeves: v === 'on' })));
    const gloss = row(box, 'Sleeve shine', choice([['on', 'On'], ['', 'Off']], v => options({ sleeveGloss: v === 'on' })));
    return () => { gloss.value = set.sleeveGloss ? 'on' : ''; rare.value = set.rarity; opp.value = set.rarityOpp ? 'on' : ''; sleeves.value = set.sleeves ? 'on' : ''; };
  }
  function controls(section, row, choice, button) {
    const box = section('3D table'), on = choice([['', 'Flat'], ['on', '3D']], v => { change({ on: v === 'on' }); sync(); }); row(box, 'Board', on);
    const tilt = document.createElement('input'); tilt.type = 'range'; tilt.min = 0; tilt.max = 60; tilt.step = 1; row(box, 'Angle', tilt); tilt.addEventListener('input', () => change({ tilt: Number(tilt.value) }));
    const table = choice(Object.entries(TABLES), v => change({ table: v })); row(box, 'Laid on', table);
    const finish = choice(Object.entries(FINISHES), v => change({ finish: v })); row(box, 'Card texture', finish);
    const cards = choice([['on', 'Follow the pointer'], ['', 'Stay flat']], v => change({ cards: v === 'on' })); row(box, 'Cards', cards);
    const how = choice([['full', 'Full'], ['quiet', 'Quiet'], ['off', 'Off']], v => change({ moves: v })); if (!window.DBLiteCast) row(box, 'Moves', how);
    const things = document.createElement('div'); things.className = 'sp-add'; for (const [kind, name] of Object.entries(KINDS)) things.append(button(name, () => { add(kind); sync(); }, 'play'));
    const title = document.createElement('h4'), hint = document.createElement('div'); title.textContent = 'Table objects'; hint.className = 'hint'; hint.textContent = 'Click to use, drag to move, right-click for options. Drag the spinner or spinning top to spin it, or Shift+drag to move it. In Customize, wheel resizes and Shift+wheel turns an object.'; const view = document.createElement('div'); view.className = 'hint'; view.textContent = 'Drag the bare table to turn it. Shift+drag pans, the wheel zooms, and double-click resets the view.'; box.append(view, title, things, hint);
    // Clear the board (a player's trial, 2026-11-27): every object added goes at once. Counters on cards are not objects: they stay.
    const clearAll = button('Clear the board', () => { clearProps(); sync(); }, 'play'); clearAll.dataset.act = 'clear-table'; clearAll.title = 'Remove every object you put on the table (counters on cards stay)'; box.append(clearAll);
    const sync = () => { on.value = set.on ? 'on' : ''; tilt.value = set.tilt; cards.value = set.cards ? 'on' : ''; table.value = set.table; finish.value = set.finish; how.value = set.moves; for (const n of [tilt, table, finish, cards, how]) if (n.parentElement) n.parentElement.hidden = !set.on; for (const n of [title, things]) n.hidden = !set.on; view.hidden = !set.on; hint.hidden = !set.on || !set.props.length; for (const b of things.children) b.disabled = propsFull(); clearAll.hidden = !set.on || !placedProps(); };
    sync(); arranging = true; return sync;
  }
  addEventListener('resize', () => requestAnimationFrame(() => draw()));
  addEventListener('storage', event => {
    if (event.key === POWER_KEY || event.key === null) setLighterEffects(event.newValue, false);
    if (event.key === FINISH_KEY || event.key === RARITY_KEY || event.key === null) { try { rarityCards = readStored(); } catch {} rarityChanged(); }
    if (event.key === KEY && !own) { try { applySettings(clean(JSON.parse(event.newValue || 'null'))); } catch {} closeMenu(); draw(); paint(); }
  });
  // Who draws the cards' rarities: DBuddy when its foils are on (ours then step aside where it decorates a card), else Spellspeed.
  const rarityOwner = () => window.DBLiteRules?.dbuddy?.().foils ? 'dbuddy' : 'spellspeed';
  window.DBLiteSpace = { setSleeve, hasSleeve: () => !!sleeveImage, lowPower, lighterEffects: () => lighter, setLighterEffects, slowTable: () => slowTable, rarityOwner, draw, land, path, hold, leave, shuffle, shuffleHand, summon, felt, attack, roll, controls, lookControls, done: () => { arranging = false; }, clean, get: () => clean(set), use: v => change(clean(v)), tryTable, glide, glideStats, add, clearProps, kinds: KINDS, place, toScreen, toTable, camera: () => cam, busy: () => moving.size + (alive === 2 ? 1 : 0), rarities, rarityOf, finishFor, setRarity, rarityEntries: () => Array.from(rarityCards), resetRarities };
})();
