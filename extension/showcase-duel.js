// Spellspeed - GPL-3.0-only
// The first-launch showcase's written duel and its scenes (docs/spellspeed-onboarding-showcase.md, A2-A3, A7): a recording in
// DuelingBook's replay format, played by the own view's replay path with no server, and the plan of each final choice. Pure data and
// functions: no page needed (tests/lite/showcase.test.cjs).
(function (root) {
  'use strict';
  // Cards with a cut-out mask in the local pack (cut-*.bin, 2026-11-26), DuelingBook's own numbers (its pictures are low-res/<id>.jpg).
  // Fields of a DuelingBook card record; the text is the card's own.
  const M = (id, name, color, attribute, level, atk, def, type, effect, extra = {}) => ({ id, name, card_type: 'Monster', monster_color: color, attribute, level, atk: String(atk), def: String(def), type, effect, ...extra });
  const S = (id, name, kind, type, effect) => ({ id, name, card_type: kind, monster_color: '', attribute: '', level: 0, atk: '0', def: '0', type, effect });
  const DEFS = {
    celtic: M(639, 'Celtic Guardian', 'Normal', 'EARTH', 4, 1400, 1200, 'Warrior', 'An elf who learned to wield a sword, he baffles enemies with lightning-swift attacks.'),
    pot: S(3346, 'Pot of Greed', 'Spell', 'Normal', 'Draw 2 cards.'),
    cyber: M(856, 'Cyber Dragon', 'Effect', 'LIGHT', 5, 2100, 1600, 'Machine', 'If only your opponent controls a monster, you can Special Summon this card (from your hand).', { is_effect: 1 }),
    mst: S(3043, 'Mystical Space Typhoon', 'Spell', 'Quick-Play', 'Target 1 Spell/Trap on the field; destroy that target.'),
    skull: M(4951, 'Summoned Skull', 'Normal', 'DARK', 6, 2500, 1200, 'Fiend', 'A fiend with dark powers for confusing the enemy. Among the Fiend-Type monsters, this monster boasts considerable force.'),
    blueeyes: M(513, 'Blue-Eyes White Dragon', 'Normal', 'LIGHT', 8, 3000, 2500, 'Dragon', 'This legendary dragon is a powerful engine of destruction. Virtually invincible, very few have faced this awesome creature and lived to tell the tale.'),
    dm: M(1001, 'Dark Magician', 'Normal', 'DARK', 7, 2500, 2100, 'Spellcaster', 'The ultimate wizard in terms of attack and defense.'),
    junk: M(2349, 'Junk Synchron', 'Effect', 'DARK', 3, 1300, 500, 'Warrior', 'When this card is Normal Summoned: You can target 1 Level 2 or lower monster in your GY; Special Summon it in Defense Position, but negate its effects.', { ability: 'Tuner', is_effect: 1 }),
    ash: M(8504, 'Ash Blossom & Joyous Spring', 'Effect', 'FIRE', 3, 0, 1800, 'Zombie', 'When a card or effect is activated that includes any of these effects (Quick Effect): You can discard this card; negate that effect.', { ability: 'Tuner', is_effect: 1 }),
    stardust: M(4032, 'Stardust Dragon', 'Synchro', 'WIND', 8, 2500, 2000, 'Dragon', '1 Tuner + 1+ non-Tuner monsters\nWhen a card or effect is activated that would destroy a card(s) on the field (Quick Effect): You can Tribute this card; negate the activation, and if you do, destroy it.', { is_effect: 1 }),
    utopia: M(5095, 'Number 39: Utopia', 'Xyz', 'LIGHT', 4, 2500, 2000, 'Warrior', '2 Level 4 monsters\nWhen a monster declares an attack: You can detach 1 material from this card; negate the attack.', { is_effect: 1 }),
    garnet: M(1777, 'Gem-Knight Garnet', 'Normal', 'EARTH', 4, 1900, 0, 'Pyro', 'The Gem-Knight Warrior who carries the Garnet Soul. His Flaming Iron Fist crushes all enemies.'),
    mirror: S(2909, 'Mirror Force', 'Trap', 'Normal', "When an opponent's monster declares an attack: Destroy all your opponent's Attack Position monsters."),
    redeyes: M(3514, 'Red-Eyes Black Dragon', 'Normal', 'DARK', 7, 2400, 2000, 'Dragon', 'A ferocious dragon with a deadly attack.'),
    harpie: M(2095, 'Harpie Lady', 'Normal', 'WIND', 4, 1300, 1400, 'Winged Beast', 'This human-shaped animal with wings is beautiful to watch but deadly in battle.'),
    bls: M(423, 'Black Luster Soldier', 'Ritual', 'EARTH', 8, 3000, 2500, 'Warrior', 'You can Ritual Summon this card with "Black Luster Ritual".')
  };
  // DuelingBook's whole card record, as a replay carries it.
  function record(def) {
    const effect = def.is_effect ?? (def.card_type === 'Monster' && !['Normal'].includes(def.monster_color) ? 1 : 0);
    return { ability: '', arrows: '', custom: 0, flip: 0, ocg: 1, ocg_limit: 3, pendulum: 0, pendulum_effect: '', pic: '1', rush: 0, scale: 0,
      serial_number: '', tcg: 1, tcg_limit: 3, treated_as: def.name, ...def, is_effect: effect };
  }
  const R = Object.fromEntries(Object.entries(DEFS).map(([k, v]) => [k, record(v)]));
  const ME = 'You', OPP = 'Rival';
  // Piles by id: You 1-15 (Extra 16-17), Rival 101-115 (Extra 116-117). The opening hands are ids 1-5 and 101-105.
  const HAND = { me: ['celtic', 'pot', 'cyber', 'mst', 'skull'], opp: ['garnet', 'mirror', 'redeyes', 'harpie', 'mst'] };
  const ID = { celtic: 1, pot: 2, cyber: 3, mst: 4, skull: 5, blueeyes: 6, dm: 7, ash: 8, junk: 9, stardust: 16, garnet: 101, mirror: 102, redeyes: 103, harpie: 104, oppMst: 105, bls: 106 };

  // The plays, each under the scene that shows it.
  function plays() {
    const out = [], at = { t: 4 };
    const add = (scene, play, username = ME, props = {}) => { at.t += 1; out.push({ scene, play: { action: 'Duel', play, username, seconds: at.t, ...props } }); };
    const log = text => ({ log: { public_log: text, type: 'duel' } });
    add('curtain', 'Pick first', ME, { cards: [...HAND.me.map(k => R[k]), ...HAND.opp.map(k => R[k])], order: [ME, OPP] });
    // Act 1: the familiar table.
    add('table', 'Enter M1', ME, log('Entered Main Phase 1'));
    add('drag', 'Normal Summon', ME, { id: ID.celtic, zone: 'M-3', ...log('Normal Summoned "Celtic Guardian" in M-3') });
    add('menu', 'Activate ST', ME, { id: ID.pot, zone: 'S-3', card: R.pot, ...log('Activated "Pot of Greed" in S-3') });
    add('menu', 'Draw card', ME, { id: ID.blueeyes, card: R.blueeyes, ...log('Drew a card') });
    add('menu', 'Draw card', ME, { id: ID.dm, card: R.dm, ...log('Drew a card') });
    add('menu', 'To GY', ME, { id: ID.pot, ...log('Sent "Pot of Greed" from S-3 to GY') });
    add('piles', 'To hand', ME, { id: ID.junk, card: R.junk, ...log('Added "Junk Synchron" from Deck to hand') });
    add('log', 'Set ST', ME, { id: ID.mst, zone: 'S-2', ...log('Set a card in S-2') });
    add('log', 'Thinking', OPP, log('Thinking'));
    add('log', 'Good', OPP, log('Signaled OK'));
    add('log', 'Duel message', OPP, { message: 'gl hf', log: { public_log: '"gl hf"', type: 'chat', username: OPP } });
    add('log', 'End turn', ME, log('Ended turn'));
    // The Rival's turn, played during the bridge.
    add('bridge', 'Start turn', OPP, log('Entered Draw Phase'));
    add('bridge', 'Draw card', OPP, { id: ID.bls, card: R.bls, ...log('Drew a card') });
    add('bridge', 'Enter M1', OPP, log('Entered Main Phase 1'));
    add('bridge', 'Normal Summon', OPP, { id: ID.garnet, zone: 'M-3', ...log('Normal Summoned "Gem-Knight Garnet" in M-3') });
    add('bridge', 'Set ST', OPP, { id: ID.mirror, zone: 'S-3', ...log('Set a card in S-3') });
    add('bridge', 'End turn', OPP, log('Ended turn'));
    // Act 2: what is new.
    add('own', 'Start turn', ME, log('Entered Draw Phase'));
    add('own', 'Draw card', ME, { id: ID.ash, card: R.ash, ...log('Drew a card') });
    add('own', 'Enter M1', ME, log('Entered Main Phase 1'));
    add('own', 'Activate ST', ME, { id: ID.mst, zone: 'S-2', card: R.mst, ...log('Activated "Mystical Space Typhoon" in S-2') });
    add('own', 'Target card', ME, { id: ID.mirror, ...log('Pointed at a card in S-3') });
    add('own', 'To GY', OPP, { id: ID.mirror, card: R.mirror, ...log('Sent "Mirror Force" from S-3 to GY') });
    add('own', 'To GY', ME, { id: ID.mst, ...log('Sent "Mystical Space Typhoon" from S-2 to GY') });
    add('own', 'Normal Summon', ME, { id: ID.junk, zone: 'M-2', ...log('Normal Summoned "Junk Synchron" in M-2') });
    add('rise', 'SS ATK', ME, { id: ID.cyber, zone: 'M-4', ...log('Special Summoned "Cyber Dragon" in M-4') });
    add('rise', 'To GY', ME, { id: ID.junk, ...log('Sent "Junk Synchron" from M-2 to GY') });
    add('rise', 'To GY', ME, { id: ID.cyber, ...log('Sent "Cyber Dragon" from M-4 to GY') });
    add('rise', 'SS ATK', ME, { id: ID.stardust, zone: 'M-2', card: R.stardust, ...log('Special Summoned "Stardust Dragon" from Extra Deck in M-2') });
    add('tips', 'To GY', ME, { id: ID.celtic, ...log('Sent "Celtic Guardian" from M-3 to GY') });
    add('tips', 'Normal Summon', ME, { id: ID.skull, zone: 'M-3', ...log('Normal Summoned "Summoned Skull" in M-3') });
    add('tips', 'Enter BP', ME, log('Entered Battle Phase'));
    add('strike', 'Attack', ME, { attacking_id: ID.stardust, attacked_id: ID.garnet, ...log('Attacked "Gem-Knight Garnet" in M-3 with "Stardust Dragon" in M-2') });
    add('strike', 'Life points', OPP, { life: 7400, amount: -600, points: 600, word: 'decreased', ...log('Lost 600 LP') });
    add('strike', 'To GY', OPP, { id: ID.garnet, ...log('Sent "Gem-Knight Garnet" from M-3 to GY') });
    add('strike', 'Attack directly', ME, { id: ID.skull, ...log('Attacked directly with "Summoned Skull" in M-3') });
    add('strike', 'Life points', OPP, { life: 4900, amount: -2500, points: 2500, word: 'decreased', ...log('Lost 2500 LP') });
    add('end', 'Duel message', OPP, { message: 'gg', log: { public_log: '"gg"', type: 'chat', username: OPP } });
    add('end', 'Duel message', ME, { message: 'gg wp', log: { public_log: '"gg wp"', type: 'chat', username: ME } });
    return out;
  }
  function recording() {
    const deck = (start, n) => Array.from({ length: n }, (_, i) => start + i);
    return { id: 0, version: 17, format: 'au', links: true, rated: false, tag_duel: false, showcase: true,
      player1: { username: ME, start: 1, main_total: 15, extra_total: 2, main: deck(1, 15), extra: [16, 17], sleeve: '1.jpg' },
      player2: { username: OPP, start: 101, main_total: 15, extra_total: 2, main: deck(101, 15), extra: [116, 117], sleeve: '1.jpg' },
      plays: plays().map(p => p.play) };
  }

  // The storyboard (A3). `level` is the show level tried in that scene, `book` the sample book stage, `camera` the 3D table's moves
  // ({ to, ms, hold }), `ms` how long the scene lasts at least. Positions come from the plays above: a scene plays from its first play
  // to its last, one step at a time; a scene with no play of its own rests on the position where the previous one ended.
  const SCENES = [
    { id: 'curtain', act: 0, ms: 2500, caption: 'One minute. No account needed. Esc skips.', level: 'calm', book: true },
    { id: 'table', act: 1, ms: 4000, caption: 'Same table. Same places.', level: 'calm', book: true },
    { id: 'drag', act: 1, ms: 5000, caption: 'Drag a card onto a zone.', level: 'calm', book: true },
    { id: 'menu', act: 1, ms: 5000, caption: 'Click to read. Right-click to act.', level: 'calm', book: true },
    { id: 'piles', act: 1, ms: 5000, caption: 'Open a pile. Take what you need.', level: 'calm', book: true },
    { id: 'log', act: 1, ms: 3500, caption: 'Signals, chat and the log, where they were.', level: 'calm', book: true },
    { id: 'bridge', act: 1, ms: 2500, caption: 'Now, what is new.', level: 'calm', book: false },
    { id: 'own', act: 2, ms: 5000, caption: "Spellspeed's own table.", level: 'calm', book: false },
    { id: 'rise', act: 2, ms: 6000, caption: 'Monsters rise from their cards.', level: 'vivid', book: false },
    { id: 'tips', act: 2, ms: 9000, caption: 'The 3D table.', level: 'full', book: false,
      camera: [{ to: { tilt: 24, yaw: 0, zoom: 1 }, ms: 900, hold: 900 }, { to: { yaw: -28 }, ms: 2600 }, { to: { yaw: 18 }, ms: 3400 }] },
    { id: 'strike', act: 2, ms: 7000, caption: 'Full show.', level: 'full', book: false,
      camera: [{ to: { tilt: 30, yaw: 8, zoom: 1.45, py: 0.06 }, ms: 800, hold: 2600 }, { to: { tilt: 24, yaw: 0, zoom: 1, px: 0, py: 0 }, ms: 900 }] },
    { id: 'rarity', act: 2, ms: 5000, caption: 'Give any card its rarity.', level: 'full', book: false, rarities: ['ultra', 'secret', 'starlight'],
      camera: [{ to: { tilt: 18, yaw: -6, zoom: 1.7, px: 0.08, py: -0.02 }, ms: 900, hold: 3600 }] },
    { id: 'watcher', act: 2, ms: 5000, caption: 'The Watcher keeps the notes.', level: 'full', book: false, camera: [{ to: { tilt: 24, yaw: 0, zoom: 1, px: 0, py: 0 }, ms: 900 }] },
    { id: 'end', act: 2, ms: 4000, caption: 'Which one do you keep?', level: 'full', book: false, camera: [{ to: { tilt: 12, yaw: 0, zoom: 0.92 }, ms: 1200 }] }
  ];
  function scenes() {
    const list = plays(), out = [];
    let last = 0;
    for (const s of SCENES) {
      const mine = list.map((p, i) => (p.scene === s.id ? i : -1)).filter(i => i >= 0);
      const from = mine.length ? mine[0] : last, to = mine.length ? mine[mine.length - 1] + 1 : last;
      out.push({ ...s, from, to, steps: mine.length });
      last = to;
    }
    return out;
  }
  // Where each scene rests, for the stills of reduced motion, a small window or no WebGL (A5).
  const stills = () => scenes().map(s => ({ id: s.id, pos: s.to, caption: s.caption }));

  // The 3D table of Full show while it is tried (A3 scene 8: walnut, the hourglass, a die and a coin), never saved.
  const FULL_TABLE = Object.freeze({ on: true, seeded: true, table: 'walnut', tilt: 24, yaw: 0, zoom: 1, px: 0, py: 0, moves: 'full', rarity: 'common',
    props: [{ kind: 'hourglass', x: -1.13, y: 0.52 }, { kind: 'dice', x: 1.13, y: 0.32 }, { kind: 'coins', x: 1.13, y: 0.71 }] });
  const LEVELS = ['calm', 'vivid', 'full'];
  // Which levels the choice offers for a layout: show levels are the Spellspeed look's (M'boss, 2026-11-28: the DuelingBook look goes
  // with DuelingBook's animations, under which a show level does nothing); Full show also needs WebGL (cast.js tableless()).
  const levelsFor = (layout, webgl = true) => (layout === 'spellspeed' ? LEVELS.filter(l => l !== 'full' || webgl) : []);
  // What the final choice writes (A7). `message` goes to the settings through DBLiteRules.tourPatch; `layout` is the page's
  // dblite-own-layout ('db' or none), `level` the show level, `table` the 3D table to switch on (Full show only). Classic: DuelingBook as it
  // was, the duel view off and nothing else of the view.
  function choicePlan(choice = {}) {
    if (choice.classic === true) return { message: { type: 'DBLITE_TOUR', seen: 'showcase', view: 'classic' }, layout: null, level: null, table: null };
    const layout = choice.layout === 'spellspeed' ? 'spellspeed' : 'book', allowed = levelsFor(layout, choice.webgl !== false);
    // The DuelingBook look: its own animations, no show level written. The Spellspeed look: the level chosen.
    const level = layout === 'book' ? null : allowed.includes(choice.level) ? choice.level : 'calm';
    return { message: { type: 'DBLITE_TOUR', seen: 'showcase', view: layout }, layout: layout === 'book' ? 'db' : '', level, animations: layout === 'book' ? 'db' : null, table: level === 'full' ? { ...FULL_TABLE, props: FULL_TABLE.props.map(p => ({ ...p })) } : null };
  }
  // "Decide later": the showcase counts as seen, nothing else changes (today's default stays: duel view off).
  const laterPlan = () => ({ message: { type: 'DBLITE_TOUR', seen: 'showcase' }, layout: undefined, level: null, table: null });
  // The preselected pair: the least change.
  const FIRST_CHOICE = Object.freeze({ layout: 'book', level: 'calm' });
  // The page's own keys the showcase may write while it plays (layout, levels, table, rarities, Watcher, looks), kept and put back.
  const OWN_KEY = /^(?:dblite-|spellspeed-)/;

  const api = { DEFS: R, IDS: ID, ME, OPP, record, plays, recording, scenes, stills, SCENES, FULL_TABLE, LEVELS, levelsFor, choicePlan, laterPlan, FIRST_CHOICE, OWN_KEY };
  root.SpellspeedShowcaseDuel = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window === 'object' ? window : globalThis);
