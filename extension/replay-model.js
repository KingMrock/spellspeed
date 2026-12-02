// Spellspeed — GPL-3.0-only
// Reconstruct DuelingBook replay positions from the recording, without a page or server.
(function (root) {
  'use strict';

  const empty = Object.freeze([]);
  const five = value => Array(5).fill(value);
  const badPlay = Symbol('incomplete play');
  function need(condition) {
    if (!condition) throw badPlay;
  }
  const idOK = id => Number.isSafeInteger(id) && id >= 0;
  // Last explicit signal per seat. Replay positions have no animation clock.
  const signals = () => [{ thinking: false, ok: false }, { thinking: false, ok: false }];
  const blankCard = (key, name, down) => ({
    key, front: null, name: null, num: null, owner: name, controller: name,
    down, up: null, faceUp: null, def: false, mats: empty, counters: 0, cur: null
  });
  const zoneArrays = ['m', 's', 'hand', 'deck', 'extra', 'grave', 'banished'];
  const slots = ['field', 'pl', 'pr', 'skill'];

  function deal(data, game, names, lp) {
    const cards = {};
    const players = names.map((name, i) => {
      const info = data['player' + (i + 1)] || {};
      const deck = [], extra = [];
      let next = info.start ?? (i ? Object.keys(cards).length + 1 : 1);
      for (const [key, pile] of [['main', deck], ['extra', extra]]) {
        const total = info[key + '_total'] ?? info[key]?.length ?? 0;
        const count = Number.isSafeInteger(total) && total >= 0 ? total : 0;
        for (let j = 0; j < count; j++, next++) {
          const id = info.start == null && idOK(info[key]?.[j]) ? info[key][j] : next;
          pile.push(id);
          cards[id] = blankCard(game + ':' + id, name, key === 'extra' ? true : null);
        }
      }
      return { name, lp, deck, extra, hand: empty, grave: empty, banished: empty,
        m: five(null), s: five(null), stats: five(''), field: null, pl: null, pr: null };
    });
    return { cards, players, linkLeft: null, linkRight: null, game, signals: signals() };
  }

  // Between games the player-selection screen still reads shared zones through
  // recycled card objects. Their IDs now identify cards in the *new* deal.
  // Keep allocation order separate from card identity and from current pile order.
  class RecycledCards {
    constructor(initial) {
      this.available = 0;
      this.registerDeal(initial);
    }
    registerDeal(s) {
      this.keys = s.players.map(p => [...p.deck, ...p.extra].map(id => s.cards[id].key));
    }
    transition(old, s) {
      const live = new Set(Object.values(old.cards).map(c => c.key));
      const recycled = this.keys.flat().filter(key => live.has(key));
      const ids = s.players.flatMap(p => [...p.deck, ...p.extra]);
      for (const zone of ['linkLeft', 'linkRight']) {
        const id = old[zone];
        if (id == null) continue;
        const index = recycled.indexOf(old.cards[id]?.key);
        s[zone] = index < 0 ? id : ids[this.available + index] ?? id;
      }
      this.available = Math.max(0, this.available + recycled.length - ids.length);
      this.registerDeal(s);
    }
    add(i, key) {
      this.available = Math.max(0, this.available - 1);
      this.keys[i].push(key);
    }
  }

  // A position owns only its edits. An invalid play discards the entire draft, even
  // if an earlier part of that play (for example a move preceding a shuffle) succeeded.
  class Draft {
    constructor(previous, play, json) {
      this.base = previous;
      this.state = { ...previous, pos: previous.pos + 1, play: play?.play };
      this.json = json;
    }
    player(i) {
      const s = this.state;
      need(s.players[i]);
      if (s.players === this.base.players) s.players = s.players.slice();
      if (s.players[i] === this.base.players[i]) s.players[i] = { ...s.players[i] };
      return s.players[i];
    }
    setPile(i, zone, pile) {
      const old = this.state.players[i][zone];
      if (old.length !== pile.length || old.some((id, j) => id !== pile[j])) this.player(i)[zone] = pile;
    }
    table() {
      if (this.state.cards === this.base.cards) this.state.cards = { ...this.base.cards };
      return this.state.cards;
    }
    patch(id, values) {
      const c = this.state.cards[id];
      need(c);
      if ('up' in values) values.faceUp = values.up;
      if (Object.keys(values).some(k => c[k] !== values[k])) this.table()[id] = { ...c, ...values };
    }
    front(id, record, replace = false) {
      if (record && typeof record === 'object' &&
          (replace || !this.state.cards[id].front || this.state.cards[id].num !== record.id)) {
        this.patch(id, { front: record, name: record.name ?? null, num: record.id ?? null });
      }
    }
    location(id) {
      need(idOK(id) && this.state.cards[id]);
      for (const [i, p] of this.state.players.entries()) {
        for (const z of zoneArrays) {
          const j = p[z].indexOf(id);
          if (j >= 0) return { i, z, j };
        }
        for (const z of slots) if (p[z] === id) return { i, z };
      }
      for (const z of ['linkLeft', 'linkRight']) if (this.state[z] === id) return { z };
      for (const [host, c] of Object.entries(this.state.cards)) {
        if (c.mats.includes(id)) return { z: 'mats', host };
      }
      throw badPlay;
    }
    zone(i, type, name) {
      if (/^(Left|Right) (EMZ|Extra Monster Zone)$/.test(name)) {
        return { z: name.startsWith('Left') === (i === 0) ? 'linkLeft' : 'linkRight' };
      }
      if (name === 'F-1' || name === 'F-2') return { i: name === 'F-2' ? 1 - i : i, z: 'field' };
      if (name) {
        const match = /^([MS])(2?)-([1-5])$/.exec(name);
        need(match);
        return { i: match[2] ? 1 - i : i, z: match[1].toLowerCase(), j: Number(match[3]) - 1 };
      }
      const order = boardVariant(this.json) >= 3 || this.json.duel_links ? [1, 2, 0] : [2, 3, 1, 4, 0];
      const j = order.find(n => this.state.players[i][type][n] == null);
      need(j !== undefined);
      return { i, z: type, j };
    }
    place(loc, id) {
      if (loc.i == null) this.state[loc.z] = id;
      else if (loc.j == null) this.player(loc.i)[loc.z] = id;
      else {
        const pile = this.state.players[loc.i][loc.z].slice();
        pile[loc.j] = id;
        this.setPile(loc.i, loc.z, pile);
      }
    }
    insert(i, z, id, top = false) {
      const pile = this.state.players[i][z];
      this.player(i)[z] = top ? [id, ...pile] : [...pile, id];
    }
    owner(id) {
      return this.state.players.findIndex(p => p.name === this.state.cards[id].owner);
    }
    control(id, i) {
      this.patch(id, { controller: this.state.players[i].name });
    }
    release(id) {
      for (const mat of this.state.cards[id].mats) {
        const i = this.owner(mat);
        this.insert(i, 'grave', mat, true);
        this.control(mat, i);
      }
      this.patch(id, { mats: empty });
    }
    remove(id, loc, preserve = false) {
      const { i, z, j, host } = loc;
      if (z === 'mats') {
        this.patch(host, { mats: this.state.cards[host].mats.filter(k => k !== id) });
      } else if (isField(z)) {
        this.place(loc, null);
        this.control(id, this.owner(id));
        if (!preserve) {
          this.release(id);
          this.patch(id, { def: false, down: false, counters: 0, cur: null });
        }
      } else {
        const pile = this.state.players[i][z].slice();
        pile.splice(j, 1);
        this.player(i)[z] = pile;
        if (z === 'hand' || z === 'deck') this.patch(id, { up: false });
        if (z === 'banished' && !preserve) this.patch(id, { down: false });
      }
    }
    shuffle(i, zone, ids, prev, renumber = true) {
      const old = this.state.players[i][zone];
      need(Array.isArray(ids) && ids.length === old.length && ids.every(idOK) && new Set(ids).size === ids.length);
      let source = old;
      if (!renumber || (!prev && this.json.version < 13)) source = ids;
      else if (prev) {
        need(Array.isArray(prev) && prev.length === ids.length && new Set(prev).size === prev.length);
        const remaining = old.filter(id => !prev.includes(id));
        source = prev.map(id => old.includes(id) ? id : remaining.shift());
      }
      const before = this.state.cards;
      const next = ids.map((id, j) => {
        const card = before[source[j]];
        need(card && old.includes(source[j]) && (!before[id] || old.includes(id)));
        const owner = this.state.players[i].name;
        return card.owner === owner ? card : { ...card, owner };
      });
      if (source.some((id, j) => id !== ids[j] || next[j] !== before[id])) {
        const table = this.table();
        for (const id of old) delete table[id];
        ids.forEach((id, j) => { table[id] = next[j]; });
      }
      this.setPile(i, zone, ids.slice());
    }
    refreshStats() {
      for (const [i, p] of this.state.players.entries()) {
        const labels = p.m.map(id => {
          if (id == null) return '';
          const c = this.state.cards[id], f = c.front;
          const atk = c.cur?.atk ?? f?.atk ?? 0;
          return String(atk) + (f?.monster_color === 'Link' ? '' : '/' + (c.cur?.def ?? f?.def ?? 0));
        });
        this.setPile(i, 'stats', labels);
      }
    }
  }
  function isField(z) {
    return z === 'm' || z === 's' || slots.includes(z) || z === 'linkLeft' || z === 'linkRight';
  }

  // Some handlers temporarily remove an object and return it to exactly the
  // same place (e.g. revealing the last hand card). Share the final values too.
  function share(old, value) {
    if (old === value || !old || !value || typeof value !== 'object' ||
        typeof old !== 'object' || Object.isFrozen(value)) return value;
    if (Array.isArray(value) && value.length !== old.length) return value;
    if (value.key !== old.key) return value;
    const keys = Object.keys(value);
    let same = keys.length === Object.keys(old).length;
    for (const k of keys) {
      if (value[k] !== old[k] && k !== 'front') value[k] = share(old[k], value[k]);
      if (value[k] !== old[k]) same = false;
    }
    return same ? old : value;
  }

  // Older dispatcher spellings (all untested in the v17 corpus) use the same moves.
  const aliases = new Map();
  function aliasesFor(type, names) {
    for (const name of names.split('|')) aliases.set(name, type);
  }
  aliasesFor('Reveal', 'Reveal card from hand|Reveal card from deck|Reveal from Extra');
  aliasesFor('To hand', 'To hand from deck|To hand from field|To hand from grave|To hand from Extra|To hand from banished');
  aliasesFor('To GY', "To grave from deck|To grave from field|To grave from hand|To Grave from Extra|To grave from banished|To grave from opponent's banished");
  for (const side of ['ATK', 'DEF']) {
    aliasesFor('SS ' + side, ['hand', 'deck', 'Extra', 'grave', 'banished', "opponent's grave", "opponent's banished"].map(z => 'SS ' + side + ' from ' + z).join('|'));
    aliases.set('OL ' + side + ' from Extra', 'OL ' + side);
  }
  aliasesFor('Banish', "Banish B|Banish from deck|Banish top card of deck|Banish from field|Banish from hand|Banish Xyz Material|Banish from Extra|Banish from grave|Banish from opponent's grave");
  aliasesFor('Banish FD', 'Banish top card of deck FD|Banish FD from deck|Banish from field FD|Banish from hand FD|Banish from Extra FD|Banish from grave FD');
  aliasesFor('To ED', 'To Extra from field|To Extra from grave|To Extra from banished');
  aliasesFor('To ED FU', 'To Extra FU from field|To Extra FU from grave|To Extra FU from banished');
  aliasesFor('To T Deck', 'To top of deck from field|To top of deck from hand|To top of deck from Extra|To top of deck from grave|To top of deck from banished');
  aliasesFor('To T Deck FU', 'To top of deck FU from field');
  aliasesFor('To T Deck 2', "To top of opponent's deck from opponent's deck");
  aliasesFor('To T Deck 2 FU', "To top of opponent's deck from field|To Deck 2 FU");
  aliasesFor('To B Deck', 'To bottom of deck from field|To bottom of deck from hand|To bottom of deck from grave');
  aliasesFor('Summon Token', 'Summon token');
  aliasesFor('Flip', 'Flip monster');
  aliasesFor('Activate ST', 'Activate Spell|Activate Spell from hand');
  aliasesFor('To ST', 'To ST from deck|To ST from hand|To ST from grave');
  aliasesFor('Set monster', 'Set monster from hand');
  aliasesFor('Set ST', 'Set ST from deck|Set ST from hand|Set monster to ST from hand');
  aliasesFor('Activate Field Spell', 'Activate Field Spell from hand');
  aliasesFor('Set Field Spell', 'Set Field Spell from hand|Set Field Spell from deck');
  aliasesFor('Set Field Spell 2', "Set Field Spell from deck to opponent's field");
  for (const side of ['Left', 'Right']) {
    const name = 'Activate Pendulum ' + side;
    aliasesFor(name, name + ' from field|' + name + ' from hand');
  }
  aliasesFor('Turn top card face-up', 'Turn top card of deck face-up');

  const ignored = new Set(['Swap cards', 'Countdown', 'RPS']);
  const general = new Set([
    'Call admin', 'Cancel call', 'Admit defeat', 'Quit duel', 'Offer draw', 'Revoke draw', 'Accept draw',
    'Offer rematch', 'Revoke rematch', 'Game loss', 'Match loss', 'Loss', 'Cancel game', 'Accept rematch',
    'Siding', 'Begin next duel', 'Back to RPS', 'Add watcher', 'Remove watcher', 'Duel message', 'Watcher message',
    'Show deck', 'Left duel', 'Rejoin duel', 'Resume game', 'Message', 'Thinking', 'Permission event',
    'Good', 'Stop good', 'Done siding'
  ]);
  const passive = new Set([
    'Add watcher', 'Remove watcher', 'Left duel', 'Rejoin duel', 'Duel message', 'Edit duel message',
    'Watcher message', 'Message', 'Typing', 'Frozen', 'Beginner', 'Done siding', 'Resume siding', 'Reset deck',
    'Remove skill', 'Swap skill', 'Preview Skillback', 'Pause game', 'Resume game', 'Call admin', 'Cancel call',
    'Offer draw', 'Revoke draw', 'Offer rematch', 'Revoke rematch', 'Accept rematch', 'Permission event',
    'Permission granted', 'Permission denied', 'View deck', 'View GY', 'View GY 2', 'View ED', 'View ED 2',
    'View Banished', 'View Banished 2', 'View materials', 'View Graveyard', 'View Extra Deck',
    "View Opponent's Banished", "View Opponent's Graveyard", "View Opponent's Public Extra Deck",
    'Stop viewing', 'Pick 2 cards', 'Pick 3 cards', 'Pick 4 cards', 'Pick 5 cards', 'Show hand', 'Show deck',
    'Show ED', 'Show Extra Deck', 'Die', 'Coin', 'Attack', 'Attack directly', 'Target card'
  ]);
  // A known board action received while siding is discarded even if its card ID
  // no longer exists. Keep genuinely unknown input available to the timeline caller.
  const boardActions = new Set([
    'Reset game', 'Shuffle deck', 'Shuffle hand', 'Start turn', 'End turn', 'Enter DP', 'Enter SP', 'Enter M1',
    'Enter BP', 'Enter M2', 'Enter EP', 'Add counter', 'Remove counter', 'Life points', 'Reveal', 'Move',
    'Overlay', 'Attach', 'Detach', 'Draw card', 'To hand', 'To hand 2', 'To B Deck', 'To B Deck 2', 'To T Deck',
    'To T Deck 2', 'To T Deck FU', 'To T Deck 2 FU', 'To GY', 'Mill', 'Banish', 'Banish FD', 'To ED', 'To ED FU',
    'Normal Summon', 'SS ATK', 'SS DEF', 'OL ATK', 'OL DEF', 'Summon Token', 'Remove Token', 'Flip',
    'Flip Summon', 'To ATK', 'To DEF', 'Activate ST', 'To ST', 'Set monster', 'Set ST', 'Activate Field Spell',
    'Activate Field Spell 2', 'Set Field Spell', 'Set Field Spell 2', 'Activate Pendulum Left', 'Activate Pendulum Right',
    'Activate Skill', 'Set Skill', 'Change control', 'Add random card from deck to hand', 'Turn top card face-up',
    'Flip deck', 'Flip deck back', 'Cynet Storm', 'Exchange cards', 'Attach top card from Deck 2', 'New card',
    'Flip decks', 'Flip decks back', 'Turn face-down', 'Add proxy', 'Declare', 'Apply effect', 'Stay revealed',
    'Stop revealing', 'Edit stats', 'Initialize cards', 'Swap', 'Pick first', 'Siding with cards'
  ]);

  function nextTop(d, i, record) {
    const top = d.state.players[i].deck[0];
    if (record && top != null) {
      d.front(top, record);
      d.patch(top, { up: true });
    }
  }
  function stack(d, i, p, type) {
    const topAttach = type === 'Attach top card from Deck 2';
    const id = topAttach ? p.end_id : p.start_id;
    const host = topAttach ? p.start_id : p.end_id;
    const a = d.location(id), b = d.location(host);
    need(id !== host && isField(b.z));
    const s = d.state;
    if (type === 'Attach' || topAttach) {
      d.remove(id, a);
      d.front(id, p.card);
      if (!topAttach) d.patch(id, { down: false });
      d.patch(host, { mats: [...s.cards[host].mats, id] });
      d.patch(id, { controller: s.cards[host].controller });
    } else {
      d.remove(id, a, type === 'Overlay');
      const mats = [...s.cards[id].mats, host, ...s.cards[host].mats];
      d.patch(host, { mats: empty });
      d.remove(host, b);
      d.place(b, id);
      d.control(id, i);
      d.patch(id, { mats });
      if (type !== 'Overlay') {
        d.front(id, p.card);
        d.patch(id, { down: false, def: type === 'OL DEF' });
      }
      for (const mat of mats) d.control(mat, i);
    }
  }

  function cardPlay(d, i, p, type) {
    const s = d.state, player = s.players[i];
    let id = p.id;
    const top = player.deck[0];
    if (type === 'Turn top card face-up' || (p.play.startsWith('Banish top card') && id == null)) id = top;
    if (type === 'Activate Skill' || type === 'Set Skill') id = player.skill;
    if (type === 'Summon Token' || type === 'New card' || type === 'Add proxy') {
      need(idOK(id) && !s.cards[id]);
      d.table()[id] = blankCard(s.game + ':' + id + '@' + s.pos, player.name, null);
      d.front(id, p.card);
      if (type === 'Add proxy') {
        d.patch(id, { down: true });
        d.insert(i, 'extra', id);
      } else if (type === 'New card') {
        d.insert(i, 'deck', id);
        if (p.zone === 'S-2' || p.zone === 'Field Spell') {
          cardPlay(d, i, p, p.zone === 'Field Spell' ? 'Activate Field Spell' : p.face_down ? 'Set ST' : 'Activate ST');
        } else {
          d.remove(id, d.location(id));
          d.player(i).skill = id;
          d.patch(id, { down: !p.face_up });
        }
      } else {
        const loc = d.zone(i, 'm', p.zone);
        d.place(loc, id);
        d.control(id, loc.i ?? i);
        d.front(id, Object.freeze({ name: 'Token', card_type: 'Monster', monster_color: 'Token',
          atk: d.json.rated ? null : '0', def: d.json.rated ? null : '0' }));
        d.patch(id, { token: true, tokenId: p.token == null ? null : String(p.token), down: false, def: true });
      }
      return;
    }
    if (type === 'Mill' || type === 'Draw card') {
      need(idOK(id) && top != null);
      d.remove(top, { i, j: 0, z: 'deck' });
      if (id !== top) {
        need(!s.cards[id]);
        const c = s.cards[top], table = d.table();
        delete table[top];
        table[id] = c;
      }
      d.front(id, p.card);
      if (type === 'Mill') d.control(id, d.owner(id));
      d.insert(type === 'Mill' ? d.owner(id) : i, type === 'Mill' ? 'grave' : 'hand', id, type === 'Mill');
      nextTop(d, i, p.deck?.[0]);
      return;
    }
    const loc = d.location(id), c = s.cards[id], field = isField(loc.z);
    const owner = d.owner(id);
    const remove = keep => d.remove(id, loc, keep);
    const reveal = () => d.front(id, p.card);
    const toZone = (type, who = i) => {
      const dest = d.zone(who, type, p.zone);
      d.place(dest, id);
      d.control(id, dest.i ?? who);
    };
    switch (type) {
      case 'Swap':
        need(p.card);
        d.front(id, p.card, true);
        break;
      case 'Declare': case 'Apply effect':
        reveal();
        break;
      case 'Add counter': case 'Remove counter':
        need(Number.isFinite(p.total));
        d.patch(id, { counters: p.total });
        break;
      case 'Edit stats': {
        need(p.atk != null && p.def != null);
        const stat = x => Number.isFinite(Number(x)) ? Number(x) : x;
        d.patch(id, { cur: { atk: stat(p.atk), def: stat(p.def) } });
        break;
      }
      case 'Remove Token':
        remove();
        delete d.table()[id];
        break;
      case 'Reveal':
        if (loc.z === 'extra' || loc.z === 'deck') {
          remove();
          d.insert(i, loc.z, id, loc.z === 'deck' || !c.down);
          if (loc.z === 'extra') d.patch(id, { down: !!c.down });
          reveal();
          break;
        }
        need(loc.z === 'hand');
        // A hand reveal returns the card and can supply a fresh set of hand IDs.
      case 'Exchange cards': case 'To hand': case 'To hand 2': case 'Add random card from deck to hand': {
        const who = type === 'To hand 2' ? 1 - i : field ? owner : i;
        remove();
        if (!field || type === 'To hand 2') reveal();
        if (field || type === 'Exchange cards' || type === 'To hand 2') d.control(id, who);
        d.insert(who, 'hand', id);
        if (p.shuffle === true || (p.hand && p.shuffle !== false)) d.shuffle(who, 'hand', p.hand, p.prev);
        break;
      }
      case 'To GY': case 'Banish': case 'Banish FD': case 'Detach': case 'Cynet Storm':
        remove();
        if (type !== 'Detach') {
          reveal();
          d.patch(id, { down: type === 'Banish FD' });
        }
        d.control(id, owner);
        d.insert(owner, type === 'To GY' || type === 'Detach' ? 'grave' : 'banished', id, true);
        if (type === 'Cynet Storm') d.shuffle(i, 'extra', p.deck, null, false);
        else nextTop(d, i, p.deck?.[0]);
        break;
      case 'To ED': case 'To ED FU':
        remove();
        reveal();
        d.patch(id, { down: type === 'To ED' });
        d.insert(owner, 'extra', id, type !== 'To ED');
        break;
      case 'To T Deck': case 'To T Deck 2': case 'To T Deck FU': case 'To T Deck 2 FU':
      case 'To B Deck': case 'To B Deck 2': {
        const who = type.includes('2') ? 1 - i : owner;
        remove(!field);
        if (c.down) d.patch(id, { down: false });
        if (type.endsWith('FU')) d.patch(id, { up: true });
        if (!field && loc.z !== 'hand' && !c.down && !p.discreet && !type.includes('2')) reveal();
        d.control(id, who);
        d.insert(who, 'deck', id, type.startsWith('To T'));
        break;
      }
      case 'Normal Summon': case 'SS ATK': case 'SS DEF': case 'Set monster': {
        if (!field || type !== 'Set monster') {
          remove();
          toZone('m');
        }
        reveal();
        const set = type === 'Set monster';
        d.patch(id, { def: set || type === 'SS DEF' && p.position !== 'Attack',
          down: set || p.position === 'Set' || p.position === 'FD Defense' });
        if (set) d.patch(id, { counters: 0, cur: null });
        break;
      }
      case 'Move': case 'Change control': {
        if (type === 'Move') need(p.zone);
        remove(true);
        const monster = type === 'Change control' || /^(M|Left |Right )/.test(p.zone);
        toZone(monster ? 'm' : 's', type === 'Change control' && !p.zone?.includes('2-') ? 1 - i : i);
        reveal();
        if (!monster) {
          d.release(id);
          d.patch(id, { def: false, cur: null });
        } else {
          if (c.down) d.patch(id, { def: true });
          for (const mat of c.mats) d.patch(mat, { controller: s.cards[id].controller });
        }
        break;
      }
      case 'To ST': case 'Set ST': case 'Activate ST':
        if (!field) remove();
        if (!field || type === 'To ST') toZone('s');
        reveal();
        if (type !== 'Set ST') d.patch(id, { def: false });
        d.patch(id, { down: type === 'Set ST' });
        break;
      case 'Activate Field Spell': case 'Activate Field Spell 2': case 'Set Field Spell': case 'Set Field Spell 2': {
        const who = type.endsWith('2') ? 1 - i : i;
        if (!field || type.endsWith('2')) remove();
        reveal();
        d.player(who).field = id;
        d.control(id, who);
        d.patch(id, { down: type.startsWith('Set') });
        break;
      }
      case 'Activate Pendulum Left': case 'Activate Pendulum Right': {
        remove();
        reveal();
        const left = type.endsWith('Left');
        d.place(d.json.links ? { i, z: 's', j: left ? 0 : 4 } : { i, z: left ? 'pl' : 'pr' }, id);
        break;
      }
      case 'Flip': case 'Flip Summon': case 'To ATK': case 'To DEF':
        reveal();
        d.patch(id, { def: type === 'Flip' || type === 'To DEF', down: type === 'To DEF' && !!p.face_down });
        break;
      case 'Turn top card face-up': case 'Stay revealed': case 'Stop revealing':
        reveal();
        d.patch(id, { up: type !== 'Stop revealing' });
        break;
      case 'Turn face-down': case 'Set Skill': case 'Activate Skill':
        reveal();
        d.patch(id, { down: type !== 'Activate Skill' });
        if (type === 'Turn face-down') d.patch(id, { counters: 0 });
        break;
      default: throw badPlay;
    }
  }

  // Outside the corpus: Reset game, both Flip deck(s) families, New card, Add proxy,
  // Initialize cards, Swap, Change control, Exchange cards, Cynet Storm, skill actions,
  // Apply effect, Stay revealed, Stop revealing, Turn top card face-up, Turn face-down,
  // face-up deck returns, Activate Field Spell 2, older aliases above, and admin/draw actions.
  function startLP(json) {
    if (['su', 'sr'].includes(json.format)) return json.tag_duel ? 6000 : 4000;
    return json.tag_duel && json.id >= 9943145 ? 16000 : 8000;
  }
  function boardVariant(json) {
    if (json.rush || ['ru', 'rr'].includes(json.format)) return 4;
    if (['su', 'sr'].includes(json.format)) return 3;
    if (json.links) return 2;
    return ['er', 'eu', 'gr', 'gu', 'yr', 'yu'].includes(json.format) ? 1 : 0;
  }
  function readScore(text) {
    const m = /\((\d+)-(\d+)-(\d+)\)/.exec(text);
    return m && m.slice(1).map(Number);
  }
  function resetDeck(d, i, p, roster) {
    const s = d.state;
    const ids = new Map(Object.entries(s.cards).map(([id, c]) => [c.key, Number(id)]));
    let moved = false;
    for (const key of roster) {
      const id = ids.get(key);
      if (id == null) continue;
      const c = s.cards[id];
      const loc = d.location(id);
      const color = c.front?.monster_color;
      const extra = ['Fusion', 'Synchro', 'Xyz', 'Link'].includes(color) || color === 'Ritual' && c.front.rush;
      if (loc.i === i && (loc.z === 'deck' || loc.z === 'extra' && (!c.front || extra))) {
        d.patch(id, { down: loc.z === 'extra', up: false });
        continue;
      }
      d.remove(id, loc);
      if (c.token || c.front?.card_type === 'Skill') delete d.table()[id];
      else {
        d.control(id, i);
        const toExtra = extra || p.extra?.includes(id);
        d.insert(i, toExtra ? 'extra' : 'deck', id);
        if (toExtra) d.patch(id, { down: true });
        moved = true;
      }
    }
    if (moved && s.players[i].deck.length) {
      d.shuffle(i, 'deck', p.deck, p.prev);
      for (const id of s.players[i].deck) d.patch(id, { up: false });
      nextTop(d, i, p.card);
    }
  }
  // Some recordings include card fronts with a private view. A reference_id
  // identifies the physical card; full pile views otherwise use their displayed order.
  function viewedFronts(d, p, i) {
    const type = p.play;
    const who = type.startsWith('View') && (type.endsWith(' 2') || type.includes("Opponent's")) ? 1 - i : i;
    let pile;
    if (/deck/i.test(type) && !/extra/i.test(type) || type.startsWith('Pick ')) pile = 'deck';
    else if (/Extra Deck|\bED\b/.test(type)) pile = 'extra';
    else if (type === 'Show hand') pile = 'hand';
    else if (/GY|Graveyard/.test(type)) pile = 'grave';
    else if (type.includes('Banished')) pile = 'banished';
    const ids = d.state.players[who]?.[pile];
    for (const [j, f] of p.deck.entries()) {
      if (!f || typeof f !== 'object') continue;
      const id = f.reference_id ?? ids?.[j];
      if (idOK(id) && d.state.cards[id]) d.front(id, f);
    }
  }
  function apply(d, p, recycled) {
    const s = d.state, type = aliases.get(p?.play) || p?.play;
    need(typeof type === 'string');
    if (p.owner && idOK(p.id)) {
      need(s.players.some(player => player.name === p.owner));
      d.patch(p.id, { owner: p.owner });
    }
    const i = s.players.findIndex(player => p.username != null && player.name === p.username);
    if (passive.has(type)) {
      if (Array.isArray(p.deck) && /^(View |Show |Pick )/.test(type)) {
        need(i >= 0);
        viewedFronts(d, p, i);
      }
      return;
    }
    if (type === 'Begin next duel' || type === 'Back to RPS') {
      for (const info of [p.player1, p.player2]) {
        need(info && idOK(info.start) && idOK(info.main_total) && idOK(info.extra_total));
      }
      Object.assign(s, deal(p, s.game + 1, s.players.map(v => v.name), startLP(d.json)));
      s.stage = type === 'Back to RPS' ? 'rps' : 'first';
      s.label = boardVariant(d.json) ? 'tp_start2' : 'tp_start';
      s.score = readScore(p.score) ?? s.score;
      // The first-player screen retains the last board's shared zone references
      // and stat labels. The opening deal clears them when entering the duel.
      for (let n = 0; n < 2; n++) s.players[n].stats = d.base.players[n].stats;
      return;
    }
    if (type === 'Siding' || type === 'Siding with cards') {
      s.stage = 'siding';
      s.label = 'siding';
      s.score = readScore(p.message) ?? s.score;
      return;
    }
    if (['Admit defeat', 'Quit duel', 'Loss', 'Game loss', 'Match loss', 'Accept draw', 'Cancel game'].includes(type)) {
      s.stage = 'over';
      if (i >= 0 && ['Admit defeat', 'Quit duel', 'Game loss'].includes(type) && d.base.stage === 'duel') {
        s.score = s.score.slice();
        s.score[1 - i]++;
      } else if (type === 'Accept draw') s.score = [s.score[0], s.score[1], s.score[2] + 1];
      return;
    }
    if (type === 'Initialize cards') {
      need(Array.isArray(p.deck));
      for (const row of p.deck) {
        need(row && s.cards[row.id] && row.data);
        if (!s.cards[row.id].front) d.front(row.id, row.data);
      }
      return;
    }
    need(i >= 0);
    if (type === 'Pick first') {
      need(Array.isArray(p.cards));
      const solo = d.json.format === 'so';
      const count = solo ? p.cards.length : d.json.version === 10 && d.json.id >= 9753710 ? 5 :
        d.json.version <= 1 ? 5 : Math.ceil(p.cards.length / 2);
      for (let n = 0; n < (solo ? 1 : 2); n++) {
        const deck = s.players[n].deck;
        const hand = deck.slice(0, count);
        d.setPile(n, 'hand', hand);
        d.setPile(n, 'deck', deck.slice(count));
        hand.forEach((id, j) => {
          d.patch(id, { up: false });
          d.front(id, p.cards[n * count + j]);
        });
      }
      Object.assign(s, { turn: 1, phase: 'DP', turnPlayer: p.username, stage: 'duel',
        linkLeft: null, linkRight: null, label: 'duel_start' + (boardVariant(d.json) || '') });
    } else if (type === 'Start turn') {
      s.turn++;
      s.turnPlayer = p.username;
      s.phase = 'DP';
    } else if (type === 'End turn') s.phase = '';
    else if (/^Enter (DP|SP|M1|BP|M2|EP)$/.test(type)) s.phase = type.slice(6);
    else if (type === 'Life points') {
      need(Number.isFinite(p.life));
      if (s.players[i].lp !== Math.max(0, p.life)) d.player(i).lp = Math.max(0, p.life);
    } else if (['Good', 'Thinking', 'Stop good'].includes(type)) {
      const sig = { thinking: type === 'Thinking' || type === 'Stop good' && s.signals[i].thinking, ok: type === 'Good' };
      if (Object.keys(sig).some(k => sig[k] !== s.signals[i][k])) {
        s.signals = s.signals.slice();
        s.signals[i] = sig;
      }
    } else if (type === 'Shuffle deck' || type === 'Shuffle hand') {
      const zone = type === 'Shuffle deck' ? 'deck' : 'hand';
      d.shuffle(i, zone, p[zone], p.prev);
      if (zone === 'deck') {
        for (const id of s.players[i].deck) d.patch(id, { up: false });
        nextTop(d, i, p.card);
      }
    } else if (type === 'Reset game') resetDeck(d, i, p, recycled.keys[i]);
    else if (type === 'Flip deck' || type === 'Flip deck back') {
      d.shuffle(i, 'deck', p.ids, null, false);
      const faceUp = !s.players[i].deckFaceUp;
      d.player(i).deckFaceUp = faceUp;
      for (const id of s.players[i].deck) d.patch(id, { up: false });
      const top = s.players[i].deck[0];
      if (p.deck?.[0] && top != null) {
        d.front(top, p.deck[0]);
        d.patch(top, { up: !faceUp });
      }
    } else if (type === 'Flip decks' || type === 'Flip decks back') {
      for (let n = 0; n < 2; n++) {
        const prefix = 'player' + (n + 1);
        d.shuffle(n, 'deck', p[prefix + '_ids'], null, false);
        d.player(n).deckFaceUp = type === 'Flip decks';
        if (type === 'Flip decks') s.players[n].deck.forEach((id, j) => {
          if (!s.cards[id].front) d.front(id, p[prefix + '_deck']?.[j]);
        });
      }
    } else if (['Attach', 'Overlay', 'OL ATK', 'OL DEF', 'Attach top card from Deck 2'].includes(type)) stack(d, i, p, type);
    else cardPlay(d, i, p, type);
    if (s.cards !== d.base.cards || s.players !== d.base.players) d.refreshStats();
  }

  // Freeze model-owned objects only. Printed records and plays belong to the caller.
  function seal(s) {
    if (!Object.isFrozen(s.players)) {
      for (const p of s.players) if (!Object.isFrozen(p)) {
        for (const k of [...zoneArrays, 'stats']) Object.freeze(p[k]);
        Object.freeze(p);
      }
      Object.freeze(s.players);
    }
    if (!Object.isFrozen(s.cards)) {
      for (const c of Object.values(s.cards)) if (!Object.isFrozen(c)) {
        Object.freeze(c.mats);
        if (c.cur) Object.freeze(c.cur);
        Object.freeze(c);
      }
      Object.freeze(s.cards);
    }
    if (!Object.isFrozen(s.signals)) {
      s.signals.forEach(Object.freeze);
      Object.freeze(s.signals);
    }
    Object.freeze(s.score);
    return Object.freeze(s);
  }
  function build(json) {
    json = json && typeof json === 'object' ? json : {};
    const players = [json.player1?.username ?? null, json.player2?.username ?? null];
    const initial = { ...deal(json, 0, players, startLP(json)), pos: 0, turn: 0, phase: undefined,
      turnPlayer: players[0], stage: json.format === 'so' ? 'rps' : 'first',
      label: json.format === 'so' ? 'rps_start' : boardVariant(json) ? 'tp_start2' : 'tp_start', score: [0, 0, 0] };
    const states = [seal(initial)], plays = [], unknown = [];
    const recycled = new RecycledCards(initial);
    for (const play of Array.isArray(json.plays) ? json.plays : []) {
      const type = play?.play, prev = states[states.length - 1];
      if (ignored.has(type)) continue;
      // timerE discards non-general siding events before adding to previous_plays.
      if (prev.stage === 'siding' && !general.has(type) &&
          (passive.has(type) || boardActions.has(type) || aliases.has(type))) continue;
      if (!plays.length && type === 'Begin next duel') continue;
      const d = new Draft(prev, play, json);
      try {
        apply(d, play, recycled);
        if (prev.play === 'Begin next duel' || prev.play === 'Back to RPS') d.refreshStats();
        if (d.state.game !== prev.game) recycled.transition(prev, d.state);
        else if (['Summon Token', 'Summon token', 'New card', 'Add proxy'].includes(type)) {
          recycled.add(players.indexOf(play.username), d.state.cards[play.id].key);
        }
        if (prev.game === d.state.game) {
          d.state.players = share(prev.players, d.state.players);
          d.state.cards = share(prev.cards, d.state.cards);
        }
        states.push(seal(d.state));
      } catch (err) {
        if (err !== badPlay) throw err;
        unknown.push({ index: plays.length, play: type ?? null });
        states.push(Object.freeze({ ...prev, pos: prev.pos + 1, play: type }));
      }
      // A broken entry (null) keeps its position as an empty play: every reader of plays[i] can read .play (audit, 2026-11-28).
      plays.push(play && typeof play === 'object' ? play : Object.freeze({ play: null }));
    }
    return { players, plays, states, unknown };
  }

  const api = { build };
  root.SpellspeedReplayModel = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window === 'object' ? window : globalThis);
