/* Spellspeed, GPL-3.0-only. The Watcher of Spellspeed's own duel view: a calm annotator (docs/spellspeed-night-direction.md, 4).
 * It writes down what this viewer could know: effects used this turn, what still holds, what is still open, names shown from a
 * hand, your own list. Optional responses, reminders and forecasts use the same viewer-visible records.
 *
 * own-duel.js calls sync(state) once the board rests (see its watchState) and sync(null) when the board is left. Cards in the state
 * are plain copies that only name what the viewer may read. Optional fields, each section is left out without its own:
 *   state.plays   log entries in order { type, who, player, play, name, hidden, id, from, to, fx, fxWhy, n (turn), phase } and, when
 *                 known, { key, record, g: { n, part, tier, why, name, user, key }, pub } (live: DBLiteOwnDuel.entries() otherwise)
 *   state.guess   false: inferred numbers are not shown
 *   state.me.list your list as [{ name, kind }], any order; card.owner ('me'|'opp') and card.mats ([info]) go with it
 * Nothing here reads a DuelingBook object, a pile's order or a hidden card. */
(root => {
  'use strict';

  // ---------- Pure part: from a state to rows ----------
  const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳', circled = n => CIRCLED[n - 1] || `(${n})`;
  const E = () => root.SpellspeedEffects;
  const list = v => (Array.isArray(v) ? v : []);
  const typed = r => ['Monster', 'Spell', 'Trap'].includes(r?.card_type);
  // A state carries fresh copies of the records: splits are kept by the printed text.
  const splits = new Map();
  const printOf = record => [record.name, record.card_type, record.type, record.monster_color, record.effect, record.pendulum_effect || ''].join('|'), isRead = record => !typed(record) || splits.has(printOf(record));
  function split(record) {
    if (!record?.name || !typed(record) || !E()) return null;
    const key = printOf(record);
    let s = splits.get(key);
    if (s === undefined) {
      try {
        s = E().split(record);
        for (const e of s.effects) {
          // A joint hand payment names the other card between "this card" and "from your hand".
          if (!e.pendulum && /^(?:you can )?send (?:both )?this card and (?:1|one) [^,;]+? from your hand to the (?:GY|Graveyard)\b/i.test(e.cost)) e.locations = ['hand'];
          if (!e.pendulum && /^(?:if|when) this card is added to your Extra Deck face-up\b/i.test(e.condition)) e.locations = ['extra'];
        }
        s.activation = cardActivation(s, record);
      } catch { s = null; }
      splits.set(key, s);
      if (splits.size > 600) splits.delete(splits.keys().next().value);
    }
    return s;
  }
  const effectOf = (record, n) => {
    const s = split(record);
    return s?.activation?.n === n ? s.activation : s?.effects.find(e => e.n === n);
  };
  const IDLE = /^(?:Duel message|Watcher message|Good|OK|Pass$|Stop good|Thinking|Stop thinking|Stop viewing|View |Show |Shuffle |Permission |Add watcher|Remove watcher|Coin|Die)/i;
  const targetPlay = p => /^Target\b/.test(p?.play);
  function responsePosition(plays, pos) {
    while (pos > 0 && (targetPlay(plays[pos - 1]) || IDLE.test(plays[pos - 1].play))) pos--;
    return pos;
  }
  const DECLARED = /^(?:Declare$|Activate\b)/, SUMMON = /^(?:Normal Summon|Flip Summon|SS ATK|SS DEF|Special Summon|OL ATK|OL DEF)$/;
  const SPELL_TRAP_ACTIVATION = /^Activate (?:ST|Field Spell)$/;
  const specialSummon = play => /^(?:SS ATK|SS DEF|Special Summon|OL ATK|OL DEF)$/.test(play);
  const monsterActivation = action => action.play === 'Declare' && action.record?.card_type === 'Monster' &&
    /^(?:M\d|EMZ|Hand|GY|Banished|Extra Deck)$/.test(action.from);
  function cardActivation(s, record) {
    if (!['Spell', 'Trap'].includes(record.card_type)) return null;
    const printed = s.effects.find(e => e.kind === 'activation' || /^(?:if|when) you activate this card$/i.test(e.condition) ||
      /^activate this card (?:by|only|if)\b/i.test(e.text) ||
      record.type === 'Equip' && e.locations.includes('field') && /\bequip (?:it with this card|this card to)\b/i.test(e.action));
    const limit = printed?.opt || s.notes.find(t => /^You can only activate (?:1|one) [“"][^”"]+[”"] (?:once )?per (?:turn|duel)\b/i.test(t));
    return { ...printed, n: printed?.n ?? 0, text: printed?.text || record.effect || '', kind: 'activation',
      quick: record.card_type === 'Trap' || record.type === 'Quick-Play',
      handTrap: record.card_type === 'Trap' && /\bif you control no cards, you can activate this card from your hand\b/i.test(record.effect),
      opt: typeof limit === 'string' ? { kind: /per duel/i.test(limit) ? 'duel' : 'hard', group: 'activation', text: limit } : limit };
  }

  // "③ label", "≈ ② label" (a declared effect), "≈ Other Card ① …" with "(not declared)" in the reason.
  function readFx(text, why) {
    const m = /^(≈ )?(?:(.+?) )?([①-⑳]|\(\d+\))([A-Z])?(?: |$)/u.exec(String(text || ''));
    if (!m) return null;
    const at = CIRCLED.indexOf(m[3]), n = at >= 0 ? at + 1 : Number(m[3].slice(1, -1));
    return n > 0 ? { n, part: m[4] || '', name: m[2] || '', tier: / \(not declared\)/.test(why || '') ? 'derived' : m[1] ? 'likely' : 'sure', why: why || '' } : null;
  }
  // Log entries → plays with their turn, phase, card and effect use. records: name -> printed record, for cards seen in some state.
  // seen: the names this viewer sees now. fixes: what the viewer corrected, by play: an effect number, or 0 for "not this".
  function timeline(entries, { records = new Map(), said = [], fixes = new Map(), seen = null, guess = true, replay = false } = {}) {
    const out = [], told = new Set(), picks = pickOwners(list(entries), said);
    const prints = new Map(records), lastCopy = new Map();
    let turn = 0, turnUser = '', phase = '', phaseStart = -1, game = 0, last = null;
    list(entries).forEach((e, i) => {
      if (!e) return;
      if (e.game != null && e.game !== game) { game = e.game; last = null; lastCopy.clear(); }
      if (e.type === 'turn') { if (e.game == null && (Number(e.n) || 0) < turn) game++; turn = Number(e.n) || 0; turnUser = e.name || ''; phase = ''; last = null; out.push({ i, mark: 'turn', turn, turnUser, game, phase }); return; }
      if (e.type === 'phase') { phase = e.phase || ''; phaseStart = i; last = null; out.push({ i, mark: 'phase', turn, turnUser, game, phase }); return; }
      if (e.type === 'lp') { last = null; out.push({ i, play: 'Life points', user: e.player || '', who: e.who, turn, turnUser, game, phase, name: '', amount: e.amount }); return; }
      if (e.type !== 'play' || IDLE.test(e.play || '')) {
        if (last && (/^(?:Good|OK|Pass)$/i.test(e.play) || e.type === 'sig' && ['ok', 'keep', 'pass'].includes(e.kind)) &&
            (e.who ? e.who !== last.who : e.player && e.player !== last.user)) last.acknowledged = true;
        return;
      }
      const name = e.hidden || replay && !e.pub || !e.name || /^a (?:Set )?card$/.test(e.name) ? '' : e.name;
      const record = name && (e.record || prints.get(name)) || null;
      if (record && e.record) prints.set(name, record);
      const p = { i, at: e.at, pos: e.pos, play: e.play || '', user: e.player || '', who: e.who, name, record, key: e.key ?? null, id: e.id ?? null, from: e.from?.zone || '', fromWho: e.from?.who || '', to: e.to?.zone || '', toWho: e.to?.who || '', turn, turnUser, game, phase, use: null,
        // In a replay the log is written with both hands open: a name counts as shown only when the entry says so.
        pub: e.pub === true || !replay && !!name };
      if (!p.phase && e.phase) p.phase = e.phase;
      if (p.pub && name) told.add(name);
      p.use = useOf(p, e, prints, guess, picks.get(i), { last, history: out, previousCopy: lastCopy.get(p.key), phaseStart });
      // A guessed cause may name a card this viewer has not been shown (a hand, in a replay): it is not written.
      if (p.use && (!p.name || p.use.name !== p.name) && !told.has(p.use.name) && !seen?.has(p.use.name)) p.use = null;
      // The same card announced again at once is one use.
      if (p.use && p.play === 'Declare' && last?.use && last.name === p.use.name && last.user === p.user && (last.use.n === p.use.n || p.use.n == null) && DECLARED.test(last.play) && (p.key == null || last.key == null || p.key === last.key)) p.use = null;
      if (p.use) {
        p.use.fix = `${game}|${turn}|${p.pos ?? p.at ?? i}|${p.use.name}`;
        const own = fixes.get(p.use.fix);
        if (own === 0) Object.assign(p.use, { n: null, part: '', tier: 'unknown', why: '', fixed: true, none: true });
        else if (own) Object.assign(p.use, { n: own, part: '', tier: 'declared', why: 'Your correction', fixed: true });
      }
      out.push(p);
      if (!targetPlay(p)) last = p;
      if (p.key != null && !targetPlay(p)) lastCopy.set(p.key, p);
    });
    return out;
  }
  // An effect picked after a declaration (yours: the picker is the duelist's own) belongs to the last declaration of that card before it,
  // of that copy or at least of your side, and to that one only (audit-b #5: a mirror match gave your pick to the opponent's copy).
  function pickOwners(entries, said) {
    const owners = new Map();
    if (!said.length) return owners;
    const byName = new Map();
    entries.forEach((e, i) => { if (e?.type === 'play' && e.play === 'Declare' && e.name) { if (!byName.has(e.name)) byName.set(e.name, []); byName.get(e.name).push(i); } });
    for (const x of said) {
      let best = -1;
      for (const i of byName.get(x.name) || []) {
        const e = entries[i], at = e.at || 0, mine = x.id != null && e.id != null ? String(x.id) === String(e.id) : e.who !== 'opp';
        if (!owners.has(i) && mine && at <= (x.at || 0) + 1000 && (x.at || 0) - at < 15000 && (best < 0 || at >= (entries[best].at || 0))) best = i;
      }
      if (best >= 0) owners.set(best, x);
    }
    return owners;
  }
  function declarationPlace(p) {
    if (p.from === 'Pendulum' || /^S[15]$/.test(p.from) && p.record?.pendulum) return 'pendulum';
    return onField(p.from) ? 'field' : ({ Hand: 'hand', GY: 'gy', Banished: 'banished', 'Extra Deck': 'extra' })[p.from];
  }
  function summonTriggers(effects, summon) {
    const method = { 'Normal Summon': 'Normal', 'Flip Summon': 'Flip', 'OL ATK': 'Xyz', 'OL DEF': 'Xyz' }[summon.play] || 'Special';
    const methods = new Set([method.toLowerCase()]);
    if (method === 'Xyz') methods.add('special');
    if (method === 'Special' && summon.from === 'Extra Deck') methods.add(summon.record?.monster_color?.toLowerCase());
    return effects.filter(e => {
      const m = /^(?:if|when) this card is ([\w ]+) summoned(?=$|, or )/i.exec(e.condition);
      return m && m[1].toLowerCase().split(' or ').some(t => methods.has(t));
    });
  }
  const confirmedUse = u => u?.tier === 'declared' || u?.tier === 'sure';
  // A trigger that is a battle happening now ("when … declares an attack", "during damage calculation"). Not one that names another
  // phase (Silent Swordsman LV5: "During your next Standby Phase after this card inflicts battle damage"), a past or counted battle
  // (Sangenpai Bident Dragion: "If 3 or more attacks have been declared this turn"), or a second trigger beside it (", or").
  const BATTLE_EVENT = /\b(?:declares? an attack|for an attack|attacks|is attacked|battles|battle damage|damage calculation)\b/i;
  const NOT_BATTLE_ONLY = /\b(?:draw|standby|main|end) phase\b|\b(?:main phase [12]|this turn|have been|has been|had been|after|battled|attacked|inflicted|destroyed by battle)\b|,\s*or\b/i;
  const battleOnly = condition => BATTLE_EVENT.test(condition || '') && !NOT_BATTLE_ONLY.test(condition);
  function declarationEffects(s, p, { last, history, previousCopy, phaseStart }) {
    const place = declarationPlace(p);
    const samePlace = previousCopy?.game === p.game && previousCopy.to === p.from;
    const earlierWindow = samePlace && (previousCopy.turn !== p.turn || previousCopy.i < phaseStart ||
      previousCopy.phase && p.phase && previousCopy.phase !== p.phase);
    const effects = E().declarable(s, place).filter(e => {
      if (place === 'field' && p.record.card_type === 'Monster' && needsOf(e, p.record).asST !== /^S\d$/.test(p.from)) return false;
      if (p.phase && p.turnUser && !atTime(needsOf(e, p.record).timing, p.phase, p.turnUser === p.user)) return false;
      // An attack or a battle happens only in the Battle Phase (Angelechy Seneschal's ② is read as an ignition).
      if (p.phase && p.phase !== 'BP' && battleOnly(e.condition)) return false;
      if (e.n === s.activation?.n && /^(?:Continuous|Field|Equip)$/.test(p.record.type) &&
          samePlace && previousCopy !== last &&
          SPELL_TRAP_ACTIVATION.test(previousCopy.play) && !/^Banish FD$/.test(last?.play)) return false;
      if (earlierWindow && place === 'gy' && /^(?:if|when) this card is sent to (?:the |your )?(?:GY|Graveyard)\b/i.test(e.condition)) return false;
      if (/^(?:(?:if|when) this card is (?:normal|special|flip|xyz|link|synchro|fusion).*?summoned\b|if summoned this way$)/i.test(e.condition) &&
          samePlace && (earlierWindow ||
           confirmedUse(previousCopy.use) && previousCopy.use.n === e.n && previousCopy !== last ||
           SUMMON.test(previousCopy.play) && SET_ST.test(last?.play))) return false;
      // Draws and Sets are settled actions. An immediately preceding card
      // activation can instead establish (or contradict) the printed response.
      if (/^when your opponent activates\b/i.test(e.condition)) {
        if (!last && history.at(-1)?.mark || last?.acknowledged || last?.play === 'Draw card' || SUMMON.test(last?.play) ||
            SET_ST.test(last?.play) || last && DECLARED.test(last.play) && canRespond(e.condition, last, p.user, e) === false) return false;
        if (last?.play === 'To hand' && onField(last.from) && last.key != null) {
          const link = history.findLast(q => q.mark || DECLARED.test(q.play));
          if (link?.key === last.key && link.acknowledged) return false;
        }
      }
      return true;
    });
    if (effects.length < 2) return effects;
    if (last && !last.acknowledged && last.key != null && last.key === p.key && SUMMON.test(last.play)) {
      const triggers = summonTriggers(effects, last);
      if (triggers.length === 1 && effects.every(e => e === triggers[0] || e.kind === 'ignition' || e.quick)) return triggers;
    }
    // Material triggers can be ordered after another trigger of the same Fusion Summon.
    if (place === 'gy' && p.key != null && effects.some(e => /as (?:material for a fusion summon|fusion material)/i.test(e.condition))) {
      let i = history.length - 1;
      while (i >= 0 && (targetPlay(history[i]) || history[i].play === 'Declare') && !history[i].acknowledged) i--;
      const summon = history[i];
      if (summon?.from === 'Extra Deck' && summon.record?.monster_color === 'Fusion' && SUMMON.test(summon.play) && !summon.acknowledged) {
        while (--i >= 0 && history[i].to === 'GY' && history[i].from !== 'GY') {
          if (history[i].key === p.key) return effects.filter(e => e.kind !== 'ignition');
        }
      }
    }
    return effects;
  }
  function useOf(p, e, records, guess, pick, context) {
    if (!DECLARED.test(p.play)) {
      if (!guess) return null;
      const g = e.g || readFx(e.fx, e.fxWhy);
      if (!g?.n || !['derived', 'likely', 'sure'].includes(g.tier)) return null;
      const name = g.name || p.name;
      const record = g.record || (name === p.name && p.record) || records.get(name) || null;
      if (name === p.name && SUMMON.test(p.play) && !/\bspecial summon\b/i.test(effectOf(record, g.n)?.action || '')) return null;
      return name ? { n: g.n, part: g.part || '', tier: g.tier === 'sure' ? 'sure' : 'derived', why: g.why || 'Inferred from the move',
        name, user: g.user || p.user, key: g.key ?? (name === p.name ? p.key : null),
        record } : null;
    }
    if (!p.name || /^Activate/.test(p.play) && p.record?.card_type === 'Monster') return null;
    const activation = SPELL_TRAP_ACTIVATION.test(p.play) && split(p.record)?.activation;
    if (activation) return { name: p.name, user: p.user, key: p.key, record: p.record, n: activation.n,
      part: e.g?.tier === 'declared' && e.g.n === activation.n ? e.g.part || '' : '', tier: 'declared', why: '' };
    if (pick) return { name: p.name, user: p.user, key: p.key, record: p.record, n: pick.n, part: pick.part || '', tier: 'declared', why: 'Your declaration' };
    const s = split(p.record), base = { name: p.name, user: p.user, key: p.key, record: p.record, part: '', why: '' };
    let candidates;
    if (p.play === 'Declare' && s && e.g?.tier !== 'declared') {
      candidates = declarationEffects(s, p, context);
      if (candidates.length === 1) {
        const g = guess && (e.g || readFx(e.fx, e.fxWhy));
        return { ...base, n: candidates[0].n, part: g?.tier === 'sure' && g.n === candidates[0].n ? g.part || '' : '',
          tier: 'declared', why: 'Only effect matching the declaration' };
      }
    }
    if (e.g?.n && e.g.tier !== 'derived' && (guess || e.g.tier === 'declared')) {
      const name = e.g.name || p.name;
      return { n: e.g.n, part: e.g.part || '', tier: e.g.tier || 'sure', why: e.g.why || '', name, user: e.g.user || p.user, key: e.g.key ?? (name === p.name ? p.key : null), record: e.g.record || (name === p.name && p.record) || records.get(name) || null };
    }
    const fx = guess ? readFx(e.fx, e.fxWhy) : null;
    if (!p.name) return null;
    if (fx && fx.tier !== 'derived') return { ...fx, name: p.name, user: p.user, key: p.key, record: p.record };
    if (!s) return { ...base, n: null, tier: 'unknown' };
    const own = E().declarable(s);
    if (/^Activate/.test(p.play)) {
      const act = activation || own.find(x => x.kind === 'activation');
      return act ? { ...base, n: act.n, tier: 'declared' } : null;
    }
    return own.length ? { ...base, n: null, tier: 'unknown', candidates } : null;
  }

  // ----- Still holding: the effect's own clause about what a player cannot do -----
  const LIMIT = /\b(you can(?:not| only)|neither player can(?:not)?|your opponent cannot)\b/i;
  const TERMS = [
    [/\bfor the rest of (?:this|the) duel\b/i, () => ({ duel: true, label: 'this Duel' })],
    [/\bfor the rest of (?:this|the|that) turn\b(?: after this card resolves| after this effect resolves)?/i, t => ({ turn: t.n, label: 'this turn' })],
    [/\buntil (?:the )?end of your next turn\b(?: after this (?:card|effect) resolves)?/i, t => ({ turn: t.n + (t.mine ? 2 : 1), label: `until T${t.n + (t.mine ? 2 : 1)} ends` })],
    [/\buntil (?:the )?end of your opponent's (?:next )?turn\b(?: after this (?:card|effect) resolves)?/i, t => ({ turn: t.n + (t.mine ? 1 : 2), label: `until T${t.n + (t.mine ? 1 : 2)} ends` })],
    [/\buntil (?:the )?end of the next turn\b(?: after this (?:card|effect) resolves)?/i, t => ({ turn: t.n + 1, label: `until T${t.n + 1} ends` })],
    [/\buntil (?:the )?end of this turn\b(?: after this (?:card|effect) resolves)?/i, t => ({ turn: t.n, label: 'this turn' })],
    [/\b(?:during )?the turn you activate this (?:card|effect)\b/i, t => ({ turn: t.n, label: 'this turn' })],
    [/\bthis turn\b(?=[,.]|$)/i, t => ({ turn: t.n, label: 'this turn' })]
  ];
  const ANAPHORA = /\b(?:that|those|these|it|its|them|they|their|this effect|this way|the same|either effect)\b/i;
  const clauseCache = new Map();
  // Clauses of a printed text: { bound: user|other|both, text, whole, term, hand: only if activated from the hand }.
  function clauses(text) {
    const known = clauseCache.get(text);
    if (known) return known;
    const names = [], masked = String(text || '').replace(/["“][^"”\n]*["”]/g, s => `"§${names.push(s) - 1}§"`), back = s => s.replace(/"§(\d+)§"/g, (_, i) => names[i]), out = [];
    for (const whole of masked.split(/(?<=[.)])\s+(?=[A-Z"●(])|\n|(?=●)/)) {
      const lim = LIMIT.exec(whole);
      if (!lim) continue;
      const term = TERMS.findIndex(([re]) => re.test(whole));
      if (term < 0 || /\b(?:once|twice|thrice)\b[^.]*\bper (?:turn|chain|duel)\b/i.test(whole) || /\byou can only (?:use|activate) (?:1|one|each|the|this)\b/i.test(whole)) continue;
      const found = TERMS[term][0].exec(whole), first = Math.min(lim.index, found.index), head = whole.slice(0, first);
      // The clause: from the last break before its first word to the next instruction.
      const cut = Math.max(0, ...[', also ', ', also, ', '; ', ', but ', ', then ', ': ', ', and '].map(b => { const i = head.lastIndexOf(b); return i < 0 ? 0 : i + b.length; }));
      const hand = /^\s*if you activated this card from your hand,\s*$/i.test(head);
      if (!hand && (/\b(?:if|unless|when|while|after)\b/i.test(whole.slice(cut, lim.index).replace(/\bafter this (?:card|effect) resolves\b/gi, '')) || /^\s*(?:if|when|while|after)\b/i.test(whole) && !/[;:]/.test(head))) continue;
      const limEnd = lim.index + lim[0].length, stop = /, (?:also|then|and if you do|but)\b|;/i.exec(whole.slice(limEnd));
      const end = stop ? limEnd + stop.index : whole.length;
      if (found.index >= end || found.index < lim.index && /[;:]/.test(whole.slice(found.index, lim.index))) continue;
      const part = whole.slice(first, end), rest = part.replace(TERMS[term][0], ' '), said = rest.slice(Math.max(0, rest.search(LIMIT)));
      // A condition of its own, or words that point at another card: not read.
      if (/\b(?:if|unless|when|while)\b/i.test(said) || ANAPHORA.test(said.replace(/\bthis turn\b/gi, ''))) continue;
      const limit = lim[1].toLowerCase(), short = said.replace(/^(?:you|your opponent)\s+/i, '').replace(/\(\s*\)/g, '').replace(/\s+([,.;)])/g, '$1').replace(/,\s*(?=,)/g, '').replace(/\s{2,}/g, ' ').replace(/[\s,.;]+$/, '').trim();
      if (short.length < 12) continue;
      out.push({ bound: /^you can/.test(limit) ? 'user' : /^neither/.test(limit) ? 'both' : 'other', text: back(short), whole: back(whole.trim()), term, hand });
    }
    clauseCache.set(text, out);
    if (clauseCache.size > 800) clauseCache.delete(clauseCache.keys().next().value);
    return out;
  }
  const NEGATES = /\bnegate (?:that |the |its )(?:summon or )?(activation|effects?)\b/i;
  const directNegation = /^(?:you can )?negate (?:(?:that|its) (?:activation|effects?)|the (?:summon or )?activation|the effects? of that card)(?:[.,;]|$)/i;
  const incidental = p => targetPlay(p) || /^(?:Reveal|Left duel|Quit duel|Admit defeat|Offer |Call admin|Cancel call|Pause game|Resume game|Rejoin)/.test(p.play);
  function takenBack(p, q) {
    return /^Activate/.test(p.play) && /^To (?:[TB] Deck|hand)/.test(q?.play) && q.user === p.user &&
      (p.key != null && q.key != null ? p.key === q.key : p.name && p.name === q.name);
  }
  // DB has no resolution event. The first subsequent board action or phase
  // is the settlement witness used by the ledger. A return can undo the activation.
  function settlement(plays, i) {
    return plays.slice(i + 1).find(q => q.mark || !incidental(q) && !DECLARED.test(q.play));
  }
  function negation(plays, i, onActivation) {
    const source = plays[i];
    const settled = settlement(plays, i);
    if (takenBack(source, settled)) return 'negated';
    let j = i + 1;
    while (targetPlay(plays[j])) j++;
    const q = plays[j];
    if (!q || q.game !== source.game || q.user === source.user || !DECLARED.test(q.play)) return settled || onActivation ? '' : 'uncertain';
    if (takenBack(q, settled)) return '';
    const effect = q.use?.tier === 'declared' && effectOf(q.record, q.use.n);
    const verb = NEGATES.exec(effect?.action || q.record?.effect || '')?.[1]?.toLowerCase();
    if (!verb && q.record?.effect || onActivation && verb?.startsWith('effect')) return settled || onActivation ? '' : 'uncertain';
    const follows = plays.slice(j + 1).find(p => !incidental(p) &&
      !(p.user === q.user && (q.key != null && q.key === p.key && p.from === 'Hand' && p.to === 'GY' ||
        p.play === 'Life points' && /\bpay\b/i.test(effect?.cost))));
    if (follows && !DECLARED.test(follows.play) && effect && directNegation.test(effect.action) &&
        effect.optionMode !== 'choose' && canRespond(effect.condition || '', source, q.user, effect)?.clause) return 'negated';
    return 'uncertain';
  }
  // Where a Spell/Trap activation came from, as the public log shows it: 'hand', 'set', 'flip' or '' (not shown). DuelingBook logs a
  // hand activation as Activate from the Hand, or as the card put face-up (To ST) from the Hand that turn, then declared where it lies
  // (often after a first Declare still in the hand). A card Set before (Set ST, from the hand or by an effect) was activated Set,
  // whether it was turned face-up where it lies (To ST) or moved first: the card is followed back to its Set. 'flip' is a card Set
  // from the hand and turned face-up the same turn: the log cannot distinguish a legally permitted activation from a hand activation the
  // player misclicked as a Set (player, 2026-12-02), but the log cannot tell: ambiguous, never a confirmed hand activation.
  function activationSource(plays, i) {
    const p = plays[i];
    if (p.from === 'Hand') return 'hand';
    if (p.key == null || !/^(?:S\d|Field)$/.test(p.from)) return '';
    let at = p.from;
    for (let j = i - 1; j >= 0; j--) {
      const q = plays[j];
      if (q.game !== p.game) return '';
      if (q.mark || q.key !== p.key || targetPlay(q) || DECLARED.test(q.play) && q.from === at) continue;
      if (q.to !== at) return '';
      if (/^To ST/.test(q.play) && q.from === 'Hand') return q.turn === p.turn ? 'hand' : '';
      if (SET_ST.test(q.play)) return q.from === 'Hand' && q.turn === p.turn ? 'flip' : 'set';
      // The same card moved, or turned face-up where it lies, on the Spell & Trap Zones: back to where it was Set.
      if (/^(?:S\d|Field)$/.test(q.from)) { at = q.from; continue; }
      return '';
    }
    return '';
  }
  // A Trap put face-up from the hand and never declared where it lies: activated from the hand, most likely, unseen.
  function silentHandActivation(plays, i) {
    const p = plays[i];
    if (!/^To ST/.test(p.play) || p.from !== 'Hand' || !/^S\d$/.test(p.to) || p.key == null || !p.name || p.record?.card_type !== 'Trap') return false;
    for (const q of plays.slice(i + 1)) {
      if (q.game !== p.game) break;
      if (q.key !== p.key || q.mark) continue;
      if (DECLARED.test(q.play) && q.from === p.to) return false;
      if (q.from === p.to) break;
    }
    return true;
  }
  // now: { turn, turnUser, game }. The clauses that still hold, each from an effect whose number is known.
  // A hand sentence of a card Set from the hand and turned face-up the same turn is ambiguous (see activationSource): its row has
  // `ambiguous: true` and is returned only with { ambiguous: true } (the sheet shows it). Everything that acts on a lock (Still
  // open, Respond, reminders, the forecast, lockedFor) calls without it, so an ambiguous flip never silences advice as if confirmed.
  function lingering(plays, now, { ambiguous = false } = {}) {
    const out = [], seen = new Map();
    // One row per player, card name and clause: the strongest evidence wins (sure, then pending, then unsure, then ambiguous), wherever it came.
    const strength = r => r.ambiguous ? -1 : r.uncertain ? r.pending ? 1 : 0 : 2;
    const keep = row => {
      const at = seen.get(row.key);
      if (at == null) { seen.set(row.key, out.length); out.push(row); } else if (strength(row) > strength(out[at])) out[at] = row;
    };
    plays.forEach((p, i) => {
      // "If you activated this card from your hand": only the hand sentences of a Trap that was put face-up from the hand unannounced.
      if (p.game === now.game && silentHandActivation(plays, i)) {
        for (const c of clauses(p.record.effect)) {
          const term = c.hand && TERMS[c.term][1]({ n: p.turn, mine: p.turnUser === p.user }), key = `${p.user}|${p.name}|${c.text}`;
          if (!term || !term.duel && now.turn > term.turn || takenBack({ ...p, play: 'Activate ST' }, settlement(plays, i))) continue;
          keep({ key, user: p.user, bound: c.bound, name: p.name, n: null, part: '', tier: 'derived', uncertain: true, pending: false, text: c.text, whole: c.whole, label: term.label, cardKey: p.key, why: 'Put face-up from the hand, not declared', fix: '', record: p.record, play: i });
        }
      }
      const u = p.use;
      if (!u || u.n == null || !DECLARED.test(p.play) || u.tier === 'likely' || u.tier === 'unknown' || p.game !== now.game || !u.record) return;
      const s = split(u.record), effect = s?.effects.find(e => e.n === u.n);
      if (!effect) return;
      const option = u.part && effect.options?.find(o => o.key === u.part);
      // A part nobody named: only the text before the parts.
      const said = option ? `${effect.text.split('●')[0]}\n${option.text}` : effect.options?.length && effect.optionMode !== 'all' ? effect.text.split('●')[0] : effect.text;
      const own = effect.kind === 'activation' ? /\bthe turn you activate this card\b/i : E().declarable(s).length === 1 ? /\bthe turn you activate this effect\b/i : null;
      const found = [...clauses(said), ...(own ? s.notes.filter(t => own.test(t)).flatMap(clauses) : [])];
      if (!found.length) return;
      for (const c of found) {
        // Only a Spell/Trap card activation has a source to name; a Set card's activation keeps nothing, one not shown stays unsure.
        const source = c.hand ? effect.kind === 'activation' || /^Activate/.test(p.play) ? activationSource(plays, i) : 'set' : '';
        if (source === 'set') continue;
        const term = TERMS[c.term][1]({ n: p.turn, mine: p.turnUser === u.user });
        if (!term.duel && now.turn > term.turn) continue;
        const key = `${u.user}|${u.name}|${c.text}`;
        let result = negation(plays, i, /the turn you activate/i.test(c.whole)), pending = false, flip = false;
        // A hand sentence is applied when the effect resolves (KONAMI's FAQ for Dominus Purge: 処理時に適用), so a negated activation
        // or effect, or a card taken back, leaves nothing. It is sure only once a move shows that link resolved; while the link is
        // still on the chain it is pending; a chain that ended unseen leaves it unsure. Both still silence what it may bar (lockedFor).
        // Set and turned face-up the same turn: shown as unsure with its context, but not acted on (ambiguous).
        if (c.hand && result !== 'negated') {
          const end = linkOutcome(plays, i);
          flip = source === 'flip';
          pending = !flip && end === 'pending';
          result = source === 'hand' && end === 'resolved' ? '' : 'uncertain';
        }
        if (result === 'negated') continue;
        keep({ key, user: u.user, bound: c.bound, name: u.name, n: u.n, part: u.part, tier: u.tier, uncertain: result === 'uncertain', pending, ambiguous: flip, text: c.text, whole: c.whole, label: term.label, cardKey: u.key, why: flip ? 'Set from the hand and turned face-up the same turn: maybe meant from the hand' : u.why, fix: u.fix, record: u.record, play: i });
      }
    });
    return ambiguous ? out : out.filter(r => !r.ambiguous);
  }

  // A lingering clause that bars a player's monster effects, by Attribute ("cannot activate the effects of DARK, WATER, and FIRE
  // monsters"): their set, 'all', or null for any other clause. A monster whose Attribute is not known counts as barred.
  const ATTRIBUTE = '(?:LIGHT|DARK|WATER|FIRE|EARTH|WIND|DIVINE)';
  const ATTRIBUTE_LOCK = new RegExp(`^cannot activate (?:the )?effects of (${ATTRIBUTE}(?:(?:,? (?:and|or) |, )${ATTRIBUTE})*) monsters$`);
  function monsterLock(text) {
    const t = String(text || '');
    if (/^cannot activate (?:the effects of monsters|monster effects)$/i.test(t)) return 'all';
    const m = ATTRIBUTE_LOCK.exec(t);
    return m ? new Set(m[1].match(/[A-Z]+/g)) : null;
  }
  const lockedBy = (lock, card) => !!lock && card?.record?.card_type === 'Monster' &&
    (lock === 'all' || !card.record.attribute || lock.has(String(card.record.attribute).toUpperCase()));
  const boundTo = (r, name) => r.bound === 'both' || (r.bound === 'user') === (r.user === name);
  // holds: lingering rows. Whether one of them may bar this player from activating this monster's effects: a lock pending or not
  // seen resolving still keeps the Watcher from offering that activation (silent when unsure); it is only shown as unsure. An
  // ambiguous flip (Set and turned face-up the same turn) is not a lock at all: it is shown, never acted on.
  const lockedFor = (holds, name, card) => list(holds).some(r => !r.ambiguous && boundTo(r, name) && lockedBy(monsterLock(r.text), card));

  // ----- Riders: what an effect's Special Summon leaves on the monsters it brought, while they stay on the field -----
  // Read from the summon sentence after "Special Summon": "(but negate its effects)", "banish it / return them to the Extra Deck when
  // they leave the field", "cannot be used as material for an Xyz or Link Summon"; with "this card, and monsters Special Summoned by
  // this effect" the source carries the riders named after those words. A monster counts as brought only when it is Special Summoned
  // after the declaration, that turn and phase, from a place the sentence names, by a player it lets summon, fitting the sentence's
  // description (effect-cause's reading), and not right after its own player sent field monsters to the GY (a Synchro, Fusion or Link
  // Summon of its own). Each rider ends when its card leaves the field or is turned face-down; a move to the Spell & Trap Zone makes
  // it unsure. Nothing is claimed for a declaration that was negated; the source's riders are unsure until a summon shows it resolved.
  const RIDER_TEXT = [
    [/\(\s*but negate (?:its|their) effects\s*\)|\bbut (?:negate (?:its|their) effects|(?:its|their) effects are negated|(?:it has its|they have their) effects negated)\b/i, () => 'effects negated'],
    [/\b(banish|return|shuffle) (?:it|them)(?: (?:to|into) (?:the |your |their |its owner's |the owner's )?(Extra Deck|Main Deck|Deck|hand))? when (?:it|they) leaves? the field\b/i,
      m => m[1].toLowerCase() === 'banish' ? 'banished when it leaves the field' : `back to the ${m[2] || 'Deck'} when it leaves the field`],
    [/\bcannot be used as (?:material|(?:Fusion|Synchro|Xyz|Link) Materials?)(?: for (?:an? )?((?:Fusion|Synchro|Xyz|Link)(?:(?:,| or| and|, or) (?:Fusion|Synchro|Xyz|Link))* Summon))?/i,
      m => `can’t be material${m[1] ? ` for ${m[1]}s` : ''}`],
    [/\b(?:destroy (?:it|them)|(?:it is|they are) destroyed) during the End Phase\b/i, () => 'destroyed in the End Phase']
  ];
  const SELF_TOO = /\bthis card, and (?:the )?monsters? Special Summoned by this effect\b/i;
  function riderText(action) {
    const at = String(action || '').search(/\bspecial summon\b/i);
    if (at < 0) return null;
    const tail = action.slice(at), self = tail.search(SELF_TOO), out = { summoned: [], source: [] };
    for (const [re, say] of RIDER_TEXT) {
      const m = re.exec(tail);
      if (!m) continue;
      out.summoned.push(say(m));
      if (self >= 0 && m.index > self) out.source.push(say(m));
    }
    if (!out.summoned.length) return null;
    const sentence = tail.split(/[.;]/)[0], count = /^special summon (\d+|up to \d+|any number of)\b/i.exec(sentence)?.[1];
    const from = /\bfrom (?:your |their |the |each player's |your opponent's )?((?:hand|deck|gy|graveyard|extra deck|banishment)(?:(?:,? (?:and\/or |or |and )?(?:your |their )?)(?:hand|deck|gy|graveyard|extra deck|banishment))*)/i.exec(sentence)?.[1];
    const zones = { hand: 'Hand', deck: 'Deck', gy: 'GY', graveyard: 'GY', 'extra deck': 'Extra Deck', banishment: 'Banished' };
    out.from = from ? from.toLowerCase().split(/,? (?:and\/or |or |and )(?:your |their )?|, (?:your |their )?/).map(z => zones[z.trim()]).filter(Boolean) : [];
    out.self = /^special summon (?:this card|it)\b/i.test(tail) && !out.from.length;
    // "1 Level 4 or lower and 1 Level 5 or higher … monsters": every count before "from" adds up.
    const counts = [...sentence.split(/\bfrom\b/i)[0].matchAll(/(?<!\b(?:level|rank|link-|atk|def) ?)\b(\d+)\b(?! (?:or (?:lower|higher)|atk|def|lp)\b)/gi)].map(m => Number(m[1]));
    out.count = /^(?:up to|any number)/i.test(count || '') ? Infinity : counts.length ? counts.reduce((a, b) => a + b, 0) : 1;
    // Several Levels named ("1 Level 4 or lower and 1 Level 5 or higher"): the reader checks only the first, so Levels are not matched.
    out.levels = (sentence.match(/\blevel \d+/gi) || []).length > 1;
    out.each = /\b(?:each|both) players?\b/i.test(action.slice(0, at + 40));
    // "in Defense Position" / "in Attack Position": DuelingBook logs SS DEF / SS ATK.
    out.position = { attack: 'SS ATK', defense: 'SS DEF' }[/\bin (?:face-up )?(attack|defense) position\b/i.exec(sentence)?.[1]?.toLowerCase()] || '';
    return out;
  }
  // From play i on, the card stays on the field: '' (left or turned face-down), 'unsure' (moved to a Spell/Trap Zone) or 'on'.
  // A monster Special Summoned and moved at once to a Spell/Trap Zone: DuelingBook's way to place it there (Angelechy), not a summon.
  function placedAsSpell(plays, j) {
    const q = plays[j];
    for (let k = j + 1; k < plays.length; k++) {
      const r = plays[k];
      if (r.mark) return false;
      if (targetPlay(r)) continue;
      return r.key != null && r.key === q.key && r.from === q.to && /^S\d$/.test(r.to);
    }
    return false;
  }
  function stays(plays, i, key) {
    let state = 'on';
    for (const q of plays.slice(i + 1)) {
      if (q.key !== key || q.mark || targetPlay(q)) continue;
      if (q.from && q.to && onField(q.from) && !onField(q.to) || onField(q.from || q.to) && FACE_DOWN.test(q.play)) return '';
      if (/^S\d$|^Field$/.test(q.to) && q.to !== q.from) state = 'unsure';
    }
    return state;
  }
  function riders(plays, now) {
    const out = [], fits = root.SpellspeedCause?.fits;
    plays.forEach((p, i) => {
      const u = p.use;
      if (!u || u.n == null || !DECLARED.test(p.play) || !confirmedUse(u) || p.game !== now.game || !u.record) return;
      const effect = effectOf(u.record, u.n), said = riderText(effect?.action);
      if (!said || negation(plays, i, false) === 'negated') return;
      const brought = [], per = new Map();
      let moved = false, rival = false;
      for (let j = i + 1; j < plays.length; j++) {
        const q = plays[j];
        if (q.mark || q.game !== p.game || q.turn !== p.turn) break;
        // A declaration after the chain has started moving cards belongs to a later chain: its summons are not this effect's.
        if (DECLARED.test(q.play) && (moved || q.key != null && q.key === p.key)) break;
        // A Normal or Flip Summon, a monster Set or a position change by hand happens only once the chain is over.
        if (/^(?:Normal Summon|Flip Summon|Set monster|To ATK|To DEF)$/.test(q.play) && !q.use) break;
        // Another effect declared in the same chain that can Special Summon too, or take from the Extra Deck (Angelechy Bastion places
        // Shatranga, logged as a summon then a move): which effect brought a monster is not known.
        if (DECLARED.test(q.play) && q.key !== p.key && (said.each || q.user === u.user) && /\bspecial summon\b|\bextra deck\b/i.test(q.use?.n != null ? effectOf(q.use.record, q.use.n)?.action || '' : q.record?.effect || '')) rival = true;
        if (!DECLARED.test(q.play) && !targetPlay(q) && !incidental(q)) moved = true;
        if (!specialSummon(q.play) || /^OL /.test(q.play) || q.key == null || placedAsSpell(plays, j)) continue;
        if (said.each ? !q.user : q.user !== u.user) continue;
        if (said.position && q.play !== said.position) continue;
        if (said.self ? q.key !== u.key : !said.from.includes(q.from) || q.key === u.key) continue;
        if ((per.get(q.user) || 0) >= said.count) continue;
        if (q.use && (q.use.name !== u.name || q.use.n !== u.n)) continue;
        let k = j - 1;
        while (k > i && targetPlay(plays[k])) k--;
        if (plays[k] !== p && plays[k].user === q.user && plays[k].to === 'GY' && onField(plays[k].from) && /^(?:Synchro|Fusion|Link)$/.test(q.record?.monster_color)) continue;
        if (!said.self && !(fits && q.record && fits(effect, { play: q.play, player: q.user, phase: q.phase, from: causeZone(q.from), to: causeZone(q.to), cardId: q.key, name: q.name, record: said.levels ? { ...q.record, level: undefined } : q.record }, { cardId: u.key }) > 0)) continue;
        per.set(q.user, (per.get(q.user) || 0) + 1);
        brought.push({ j, unsure: rival });
      }
      const add = (j, card, facts, unsure) => {
        const on = stays(plays, j, card.key);
        if (!on || !facts.length) return;
        out.push({ key: `rider|${p.i}|${card.key}`, cardKey: card.key, name: card.name, user: card.user, source: u.name, n: u.n, record: u.record,
          facts: [...new Set(facts)], uncertain: unsure || on === 'unsure', whole: effect.text, play: j });
      };
      for (const { j, unsure } of brought) add(j, { key: plays[j].key, name: plays[j].name, user: plays[j].user }, said.summoned, unsure);
      if (said.source.length && !said.self && u.key != null) add(i, { key: u.key, name: u.name, user: u.user }, said.source, !brought.length);
    });
    return out;
  }

  // ----- Used this turn, and still open -----
  function thisTurn(plays, now) {
    const rows = new Map();
    for (const p of plays) {
      if (!p.use || p.turn !== now.turn || p.game !== now.game) continue;
      const u = p.use, key = `${u.user}|${u.name}`, row = rows.get(key) || { key, user: u.user, name: u.name, uses: [], cardKeys: [] };
      const old = row.uses.find(x => x.n === u.n && x.part === u.part && x.tier === u.tier);
      if (old) { old.count++; old.fix = u.fix; } else row.uses.push({ n: u.n, part: u.part, tier: u.tier, why: u.why, fix: u.fix, fixed: u.fixed, record: u.record, count: 1 });
      if (u.key != null && !row.cardKeys.includes(u.key)) row.cardKeys.push(u.key);
      rows.set(key, row);
    }
    return [...rows.values()];
  }
  // What is spent, and the names used without a known number.
  const partOpt = (e, part) => part && e?.options?.find(o => o.key === part)?.opt;
  const optOf = (e, part) => partOpt(e, part) || e?.opt;
  const onField = zone => /^(?:[MS]\d|EMZ|Field|Pendulum)$/.test(zone);
  const SET_ST = /^(?:Set ST|Set Field Spell(?: 2)?)$/;
  const FACE_DOWN = /^(?:Set (?:monster|ST|Field Spell)|Turn face-down)$/;
  function ledger(plays, now, checkTiming = false) {
    const spent = new Set(), copies = new Map(), unsure = new Set(), sets = new Map(), entered = new Map(), normal = new Set();
    const possibleHandUses = new Set();
    let turnSeen = false;
    for (const p of plays) {
      if (p.game !== now.game) continue;
      const today = p.turn === now.turn;
      if (today && p.mark === 'turn') turnSeen = true;
      if (today && (p.play === 'Normal Summon' || p.play === 'Set monster' && p.from === 'Hand')) normal.add(p.user);
      if (p.key != null && p.from && p.to && onField(p.from) !== onField(p.to)) {
        copies.delete(p.key);
        sets.delete(p.key);
      }
      // Set face-down where it lies: a new card for its soft limits (audit-b #6: Book of Moon, then flipped face-up that turn).
      else if (p.key != null && onField(p.from) && FACE_DOWN.test(p.play)) copies.delete(p.key);
      if (p.key != null && SET_ST.test(p.play)) sets.set(p.key, p.turn);
      if (p.key != null && SPELL_TRAP_ACTIVATION.test(p.play)) sets.delete(p.key);
      if (p.key != null && p.to && p.to !== p.from) {
        const place = p.to === 'GY' ? 'gy' : p.to === 'Banished' ? 'banished' : '';
        if (place) entered.set(p.key, { place, turn: p.turn || null });
        else entered.delete(p.key);
      }
      const u = p.use;
      // The manual SS button identifies the move, not its cause. A hand
      // summon can consume a named limit even without a separate Declare.
      if (today && p.from === 'Hand' && specialSummon(p.play) && p.record && p.name && p.user) {
        for (const e of split(p.record)?.effects || []) {
          if (e.opt?.kind === 'hard' && e.locations.includes('hand') && needsOf(e, p.record).selfSummon)
            possibleHandUses.add(`${p.user}|${p.name}|${e.opt.group}`);
        }
      }
      if (!u || u.none) continue;
      const effect = u.n == null ? null : effectOf(u.record, u.n), prefix = confirmedUse(u) ? '' : '?';
      if (checkTiming && effect?.condition && !atTime(timingOf(effect.condition), p.phase, p.user === p.turnUser)) continue;
      const unknown = !effect && !u.candidates?.length;
      if (unknown && today) unsure.add(`${u.user}|${u.name}`);
      if (unknown) unsure.add(`duel|${u.user}|${u.name}`);
      const opts = (u.candidates?.length && !effect ? u.candidates.flatMap(e => [e.opt, ...list(e.options).map(o => o.opt)]) :
        [effect?.opt, partOpt(effect, u.part)]).filter(Boolean);
      for (const opt of opts) {
        if (opt.kind === 'duel' || today && opt.kind === 'hard') spent.add(prefix + `${u.user}|${u.name}|${opt.group}`);
      }
      const soft = opts.filter(opt => opt.kind === 'soft');
      if (today && u.key == null && (unknown || soft.length)) unsure.add(`copy|${u.user}|${u.name}`);
      if (today && u.key != null && (unknown || soft.length)) {
        const used = copies.get(u.key) || new Set();
        if (unknown) used.add('?');
        for (const opt of soft) used.add(prefix + opt.group);
        copies.set(u.key, used);
      }
    }
    return { spent, copies, unsure, sets, entered, normal, turnSeen, possibleHandUses };
  }
  const isSpent = (led, user, name, key, e) => e.opt?.kind === 'soft' ? led.copies.get(key)?.has(e.opt.group) : e.opt && led.spent.has(`${user}|${name}|${e.opt.group}`);
  const uncertain = (led, user, name, key, e) => e.opt?.kind === 'soft' ? led.unsure.has(`copy|${user}|${name}`) || led.copies.get(key)?.has('?') || led.copies.get(key)?.has('?' + e.opt.group)
    : e.opt && (led.unsure.has(`${user}|${name}`) || e.opt.kind === 'duel' && led.unsure.has(`duel|${user}|${name}`) || led.spent.has(`?${user}|${name}|${e.opt.group}`));
  const PHASES = { DP: 'Draw Phase', SP: 'Standby Phase', M1: 'Main Phase 1', BP: 'Battle Phase', M2: 'Main Phase 2', EP: 'End Phase' };
  const DURING = /(?<!except )\bduring (?:each of )?(your opponent's |your |the |either player's )?(?:(draw|standby|main|battle|end) phases?(?: ([12]))?|(turn)\b)/i;
  function timingOf(head) {
    const [, owner, phase, n] = DURING.exec(head.toLowerCase()) || [];
    const phases = phase === 'main' ? n ? [`M${n}`] : ['M1', 'M2'] : phase ? [`${phase[0].toUpperCase()}P`] : null;
    return { owner, phases };
  }
  const atTime = ({ owner, phases }, phase, turnMine) =>
    (!phases || phases.includes(phase)) && (owner === "your opponent's " ? !turnMine : owner !== 'your ' || turnMine);

  // Use the last logged action as an indication of a response window. The manual duel log has no chain-resolution event.
  function canRespond(head, action, user, effect, source, player, witnesses) {
    head = head.replace(/\s*\((?:this is a )?Quick Effect\)/gi, '').replace(/^(?:once per (?:turn|chain)|during either player's turn),\s*/i, '').trim();
    if (/^(?:before|after) damage calculation\b|^at the end of the battle phase\b/i.test(head)) return false;
    if (/\bin response to\b/i.test(head)) return false; // Requires evidence of the specified chain or summon.
    if (/^(?:when|if) (?:you activate this card|this card is activated)$/i.test(head)) return true;
    if (!/^when\b/i.test(head)) return !/\bwhen\b|\bif\b.*\bactivat(?:es?|ed)\b/i.test(head);
    if (!action || action.mark || /^when (?:an? )?your opponent(?:'s)?\b/i.test(head) && action.user === user) return false;
    if (/\bactivat(?:es?|ed)\b/i.test(head) && DECLARED.test(action.play)) {
      const printed = head;
      // The attack alternative cannot describe a Declare. Keep the printed
      // location on its activation alternative (Kuriboh - Multiply!).
      head = head.replace(/, or during damage calculation when an opponent's monster attacks$/i, '');
      if (/^when (?:your opponent activates a monster effect|a monster effect is activated)\b/i.test(head) &&
          !monsterActivation(action)) return false;
      const needsGY = / and you have ["“]([^"”]+)["”] in your GY$/i.exec(head);
      if (needsGY) {
        if (!player) return null;
        if (!witnesses?.group(player.grave, '"' + needsGY[1] + '"')?.count) return false;
        head = head.slice(0, needsGY.index);
      }
      const location = /(?<=\bactivated|\bactivates (?:a monster effect|a card effect|an effect|a card or effect))(,? except)? ((?:on|in) (?:the|your opponent's|your) (?:field|hand|gy|graveyard)(?: or (?:the )?(?:hand|gy|graveyard))?)$/i.exec(head);
      if (location) {
        const zone = SPELL_TRAP_ACTIVATION.test(action.play) ? 'field' : onField(action.from) ? 'field' : action.from?.toLowerCase();
        if (!zone) return null;
        const places = location[2].toLowerCase().replace('graveyard','gy').match(/\b(?:field|hand|gy)\b/g);
        const ownerMatches = /your opponent's/i.test(location[2]) ? action.user !== user : !/your /i.test(location[2]) || action.user === user;
        if ((places.includes(zone) && ownerMatches) === Boolean(location[1])) return false;
        head = head.slice(0, location.index);
      }
      if (!typed(action.record) || !action.user) return null;
      if (/^when a card or effect is activated that includes any of these effects$/i.test(head)) {
        const announced = source || action.use?.tier === 'declared' && effectOf(action.record, action.use.n);
        return root.SpellspeedCause?.matchResponseAction(effect.text, announced, action.use?.part) ?? null;
      }
      if (/^when your opponent activates a spell\/trap card or effect\b/i.test(head) && action.record.card_type === 'Monster' && !/^(?:S\d|Pendulum|Field)$/.test(action.from)) return false;
      const match = reason => action.use ? { clause: printed, reason } : null;
      if (/^when a spell\/trap card,? or monster effect,? is activated that includes an effect that special summons a monster\(s\)$/i.test(head)) {
        const announced = source || (action.use?.tier === 'declared' && effectOf(action.record, action.use.n));
        if (announced && !/\bsummon\w*\b/i.test(announced.action || announced.text)) return false;
        return null;
      }
      if (/^when a card or effect is activated that would inflict damage to you$/i.test(head)) {
        if ((!source && action.use?.tier !== 'declared') || action.user === user) return null;
        const a = source || effectOf(action.record, action.use.n);
        if (!a?.action || a.options) return null;
        if (/^(?:you can )?inflict \d+ damage to your opponent\b/i.test(a.action)) return match('inflicts damage to you');
        return /\bdamage\b/i.test(a.action) ? null : false;
      }
      if (location && /^when (?:a (?:card )?effect is activated|your opponent activates (?:a card effect|an effect))$/i.test(head))
        return action.play === 'Declare' && match('activates an effect' + location[0].replace("your opponent's", 'their'));
      if (/^when a spell\/trap card,? or monster effect,? is activated$/i.test(head))
        return (SPELL_TRAP_ACTIVATION.test(action.play) || monsterActivation(action)) && match('activates ' + (SPELL_TRAP_ACTIVATION.test(action.play) ? 'a Spell/Trap' : 'a monster effect'));
      if (/^when a monster on the field activates its effect(?:, or when a spell\/trap that is already face-up on the field activates its effect)?$/i.test(head))
        return action.play === 'Declare' && onField(action.from) && (/^(?:M\d|EMZ)$/.test(action.from) && action.record.card_type === 'Monster' || /spell\/trap/i.test(head)) && match('activates an effect on the field');
      if (/^(?:when (?:a monster\(s\) would be summoned, or )?a spell\/trap card is activated)$/i.test(head))
        return SPELL_TRAP_ACTIVATION.test(action.play) && match('activates a Spell/Trap');
      const type = /^when (?:a|your opponent activates a) (spell|trap) card(?: is activated)?$/i.exec(head)?.[1];
      if (type) return SPELL_TRAP_ACTIVATION.test(action.play) && action.record.card_type.toLowerCase() === type.toLowerCase() && match('activates a ' + type);
      if (/^when (?:(?:a monster\(s\) would be special summoned, or )?a monster effect is activated|an opponent's monster activates its effect|your opponent activates a monster effect(?:, or an opponent's monster declares an attack)?)$/i.test(head))
        return monsterActivation(action) && (!/^when an opponent's/i.test(head) || action.user !== user) && match('activates a monster effect');
      if (/^when (?:a card or effect is activated|your opponent activates a card or effect)$/i.test(head)) return match('activates a card or effect');
      return null;
    }
    if (/\bwould\b[^:]*\bsummon/i.test(head)) return false;
    if (/^when (?:your opponent (?:special )?summons a monster|a monster(?:\(s\))? is (?:special )?summoned)$/i.test(head))
      return /special/i.test(head) ? specialSummon(action.play) : SUMMON.test(action.play);
    if (/^when an opponent's monster declares (?:a direct|an) attack$/i.test(head))
      return action.user !== user && (/direct/i.test(head) ? action.play === 'Attack directly' : /^Attack\b/.test(action.play));
    return false;
  }
  const reads = new WeakMap();
  // What a printed effect needs of its place and turn: read once per effect.
  function needsOf(effect, record) {
    let r = reads.get(effect);
    if (r) return r;
    const cond = (effect.condition || '').replace(/\((?:this is a )?Quick Effect\)/gi, '').trim();
    const head = cond || effect.text.split(/[;.]/)[0], monster = record.card_type === 'Monster';
    // "If this card is in your GY, except the turn it was sent there": the splitter reads a trigger in it.
    const rests = /^(?:during your main phase, )?if this card is in your GY, except the turn (?:it|this card) was sent (?:there|to the GY)$/i.test(cond);
    const event = /^(?:when|each time|after|before|at)\b|\b(?:is placed|changes|is sent|are sent|is destroyed|is added|is (?:normal|special|link|fusion|synchro|xyz|tribute|flip) summoned|you (?:normal|special|tribute) summon|battled|is activated)\b/i.test(cond);
    const legacyQuick = /during either player's turn/i.test(cond) && (effect.kind === 'ignition' || /\bwhen\b.*\bactivat(?:es?|ed)\b/i.test(cond));
    const permission = !cond && !effect.cost && /^you can (?:also )?(?:activate|use) (?:the |its )?effects? of\b/i.test(head);
    const handProcedure = effect.kind === 'procedure' && effect.locations.includes('hand') && /Special Summon this card \(from your hand\)/i.test(effect.text);
    r = { ok: handProcedure || effect.activated && !effect.granted && (rests || effect.kind === 'ignition' && !event && !permission || effect.kind === 'quick' || legacyQuick),
      quick: effect.quick || legacyQuick || record.card_type === 'Trap' && !effect.pendulum,
      quickIfOpp: /\bthis is a Quick Effect if your opponent controls a monster\b/i.test(effect.text),
      timing: timingOf(head), condition: cond,
      emptyField: /\bif you control no cards\b/i.test(head),
      empty: /^if (?:only your opponent controls a monster|you control no monsters)\b/i.test(head),
      needsOpponent: /^if only your opponent controls a monster\b/i.test(head),
      asST: /\b(?:is|as|treated as) an? (?:face-up )?(?:Continuous|Equip)\b|in (?:your|the|a) Spell & Trap Zone/i.test(head), equipped: /\bequipped\b/i.test(head), detach: /\bdetach\b/i.test(effect.cost || ''),
      arrived: /\bexcept (?:on |during )?the turn (?:this card|it) (?:was|is) (?:sent|banished)|\bthe turn (?:after )?this card (?:was|is) sent/i.test(effect.text),
      thisTurn: /\bthis card [^.;:]*\bthis turn\b|\bthat was\b[^.;:]*\bthis turn\b/i.test(head),
      selfSummon: monster && !/banish this card/i.test(effect.cost || '') && /\bSpecial Summon (?:this card|both|it and this)/i.test(effect.action || effect.text), moves: /\bthis card from your (?:hand|GY|Graveyard)|\(from your (?:hand|GY)/i.test(effect.text) };
    reads.set(effect, r);
    return r;
  }
  function canNormal(record, monsters, free) {
    if (record.card_type !== 'Monster' || /^(?:Fusion|Synchro|Xyz|Link|Ritual)$/i.test(record.monster_color) ||
      /\b(?:cannot be Normal Summoned|cannot Normal Summon\/Set this card|must (?:first )?be Special Summoned)\b/i.test(record.effect)) return false;
    const level = Number(record.level), tributes = level < 5 ? 0 : level < 7 ? 1 : 2;
    // A Normal Summon/Set with Tributes can free its own zone.
    return level > 0 && (tributes ? monsters >= tributes : free);
  }
  // Effects of a card that work from where it is and are not used: one row a card name and place.
  function openRows(state, plays, now, arrivals = new Map()) {
    const led = ledger(plays, now), rows = new Map(), phase = state.turn?.phase;
    if (!Object.hasOwn(PHASES, phase) || !now.turnUser) return [];
    const main = phase === 'M1' || phase === 'M2';
    const spectator = state.watching || state.replay;
    const last = plays.findLast(p => !targetPlay(p));
    const action = !last?.acknowledged && last?.turn === now.turn && (!last.phase || last.phase === phase) ? last : null;
    const announced = action && DECLARED.test(action.play) && split(action.record);
    const competing = announced && competingTrigger(state, plays.filter(p => !targetPlay(p)), action,
      confirmedUse(action.use) ? [effectOf(action.record, action.use.n)].filter(Boolean) : announced.effects);
    const witnesses = positionWitnesses(state);
    // A lock on monster effects, sure, pending or unsure, and a monster whose effects a summon negated: nothing of theirs is offered.
    const holds = lingering(plays, now), negated = new Set(riders(plays, now).filter(r => r.facts.includes('effects negated')).map(r => r.cardKey));
    for (const side of ['me', 'opp']) {
      const p = state[side];
      if (!p) continue;
      const locks = holds.filter(r => boundTo(r, p.name)).map(r => monsterLock(r.text)).filter(Boolean);
      const turnMine = now.turnUser === p.name;
      // A spectator's public board is read from each card's controller's point of view.
      // An unused Main Phase action stays listed while a chain resolves.
      const mainMine = turnMine && main && (side === 'me' || spectator);
      const occupied = player => list(player?.monsters).filter(Boolean).length;
      const monsters = occupied(p) + list(p.emz).filter(Boolean).length;
      const other = state[side === 'me' ? 'opp' : 'me'];
      const opponentMonsters = occupied(other) + list(other?.emz).filter(Boolean).length;
      const zones = state.shape?.zones || 5;
      const freeMonster = occupied(p) < zones;
      const freeSpell = list(p.spells).filter(Boolean).length < zones;
      const normal = mainMine && led.turnSeen && !led.normal.has(p.name);
      const evaluate = (card, place, slot) => {
        if (!card?.record || !card.name) return;
        const set = place === 'field' && slot === 'st' && card.faceUp === false;
        if (place !== 'hand' && card.faceUp === false && (!set || side !== 'me' || spectator)) return;
        const s = split(card.record);
        if (!s || place === 'field' && card.key != null && negated.has(card.key)) return;
        const monster = card.record.card_type === 'Monster', at = place === 'field' && slot === 'st' && monster && card.record.pendulum ? 'pendulum' : place, open = [];
        // A monster in a Spell & Trap Zone (placed as a Spell, or a Pendulum Scale) activates as a Spell: a monster lock does not bar it.
        const locked = monster && !(place === 'field' && slot === 'st') && locks.some(l => lockedBy(l, card));
        const offer = (e, response) => {
          if (!response || competing && response.clause) return;
          const available = effect => !isSpent(led, p.name, card.name, card.key, effect) &&
            !uncertain(led, p.name, card.name, card.key, effect) &&
            !led.possibleHandUses.has(`${p.name}|${card.name}|${effect.opt?.group}`);
          if (!available(e) || !publicCost(e, card, p, other, action, witnesses)) return;
          const options = e.optionMode === 'choose' ? e.options : null;
          if (options) {
            for (const o of options) if (!o.condition && available(o) && publicCost(o, card, p, other, action, witnesses)) open.push({ n: e.n, part: o.key, why: '' });
          } else open.push({ n: e.n, part: '', why: '' });
        };
        const act = s.activation;
        if (act && (place === 'hand' || set) && (!act.quick ? mainMine : set || act.handTrap || turnMine)) {
          const stamp = led.sets.get(card.key);
          const handSpell = place === 'hand' && card.record.card_type === 'Spell' &&
            (card.record.type === 'Field' ? !p.field : freeSpell);
          const handTrap = place === 'hand' && act.handTrap && !monsters && !p.field && !list(p.spells).some(Boolean);
          if ((set ? !act.quick || stamp > 0 && stamp < now.turn : handSpell || handTrap) &&
            atTime(timingOf(act.condition || ''), phase, turnMine) && (place !== 'hand' || handCondition(act, card.record, p, other, plays, now)))
            offer(act, canRespond(act.condition || '', action, p.name, act, null, p, witnesses));
        }
        if (!set) {
          for (const e of s.effects) {
            if (e.n === act?.n || locked) continue;
            const r = needsOf(e, card.record);
            if (!r.ok || !e.locations.includes(at) || !atTime(r.timing, phase, turnMine)) continue;
            if (!(r.quick || r.quickIfOpp && opponentMonsters) && !mainMine) continue;
            const hand = at === 'hand' ? handCondition(e, card.record, p, other, plays, now) : true;
            if (!hand || at !== 'hand' && r.emptyField && fieldCards(p).length) continue;
            if (r.empty && monsters || r.needsOpponent && !opponentMonsters) continue;
            if (at === 'field') {
              if (monster && (slot === 'st' ? !r.asST : r.asST)) continue;
              if (r.selfSummon && slot !== 'st' || r.moves || r.equipped && !(slot === 'st' && card.record.type === 'Equip')) continue;
            }
            if (r.detach && !(card.materials > 0) || r.thisTurn) continue;
            if (r.selfSummon && at !== 'field' && !freeMonster) continue;
            if (r.arrived) {
              const got = led.entered.get(card.key) || arrivals.get(card.key);
              if (!got || got.place !== place || got.turn == null || got.turn >= now.turn) continue;
            }
            offer(e, canRespond(r.condition, action, p.name, e, null, p, witnesses));
          }
        }
        const summon = place === 'hand' && normal && canNormal(card.record, monsters, freeMonster);
        if (!open.length && !summon) return;
        const from = set ? 'set' : place, ns = [...new Set(open.map(e => e.n))];
        const key = `${side}|${from}|${card.name}|${open.map(e => e.n + e.part + e.why).join()}|${summon}`;
        const row = rows.get(key) || { key, side, place: from, name: card.name, ns, open, summon, record: card.record, cardKeys: [] };
        row.cardKeys.push(card.key);
        rows.set(key, row);
      };
      const see = (card, place, slot) => {
        try { evaluate(card, place, slot); } catch { /* An incomplete print cannot establish an action. */ }
      };
      for (const c of [...list(p.monsters), ...list(p.emz)]) see(c, 'field', 'monster');
      for (const c of [...list(p.spells), p.field]) see(c, 'field', 'st');
      if (side === 'me' && !spectator) for (const c of list(p.hand)) see(c, 'hand');
      for (const c of list(p.grave)) see(c, 'gy');
      for (const c of list(p.banished)) see(c, 'banished');
    }
    return [...rows.values()];
  }

  // ----- Chain as declared, names shown from a hand, your list, a turn's recap -----
  // The manual board does not identify the Damage Step, optional targets or complex costs.
  // Only offer response conditions and costs for which the current position supplies a witness.
  const activationBlock = /\b(?:cannot|can't|may not|can only|neither player can)\s+(?:\w+\s+){0,3}(?:activat|respond|discard|send)|\b(?:activations?|effects?)\b[^.;]*(?:cannot be negated|are negated)|\b(?:sent to the (?:gy|graveyard)|banish(?:ed)?)\b[^.;]*\b(?:banish(?:ed)? instead|instead of (?:sending|being sent))\b/i;
  const fieldCards = p => [...list(p?.monsters), ...list(p?.emz), ...list(p?.spells), p?.field].filter(Boolean);

  // Match a complete printed noun phrase. On the field the occupied zone
  // determines whether a card is a monster, even if its printed type differs.
  const description = /^(face-up )?(?:["“]([^"”]+)["”] ?)?(?:(quick-play|continuous|field|equip|counter|normal|fusion|synchro|xyz|link|ritual|effect) )?(monster|spells?\/trap|spell|trap|card)?s?$/i;
  function publicCard(card, descriptionText) {
    if (!card || card.record && !typed(card.record)) return false;
    const monsterZone = /-(?:m\d|ll|lr)$/.test(card.zone);
    const backrow = /-(?:s\d|f)$/.test(card.zone);
    const m = description.exec(descriptionText);
    if (!m) return false;
    const [, face, name, subtype, noun] = m;
    if (!noun && !name) return false;
    if (face && !card.faceUp || (name || subtype) && (!card.faceUp || !card.record)) return false;
    if (name && !(noun ? familyMember(card, name) : currentName(card) === name)) return false;
    if (subtype && ![card.record?.type, card.record?.monster_color].some(t => typeof t === 'string' && t.toLowerCase() === subtype.toLowerCase()) &&
        !(/^effect$/i.test(subtype) && Number(card.record?.is_effect))) return false;
    if (!noun || /^card$/i.test(noun)) return true;
    if (monsterZone) return /^monster$/i.test(noun);
    if (backrow && /^monster$/i.test(noun)) return false;
    if (backrow && /^spells?\/trap$/i.test(noun)) return true;
    return card.faceUp && noun.toLowerCase().replace('spells/', 'spell/').split('/').includes(card.record?.card_type?.toLowerCase());
  }

  function currentName(card) {
    const print = String(card.record?.effect || '');
    const always = /this card's name is always treated as ["“]([^"”]+)["”]/i.exec(print);
    if (always) return always[1];
    const change = /this card's name becomes ["“]([^"”]+)["”] (?:while )?(?:it is )?(on the field(?: or in the (?:GY|graveyard))?|in the (?:GY|graveyard))(?=[.)])/i.exec(print);
    if (change && (/field/i.test(change[2]) && onBoard(card) || /GY|graveyard/i.test(change[2]) && /-grave$/.test(card.zone))) return change[1];
    return card.name;
  }
  function familyMember(card, family) {
    for (const m of String(card.record?.effect || '').matchAll(/this card is (not |always )?treated as an? ["“]([^"”]+)["”] card/gi)) {
      if (m[2] === family) return m[1]?.toLowerCase() !== 'not ';
    }
    return currentName(card)?.includes(family);
  }
  function zoneColumn(zone, shape) {
    const m = /^(me|opp)-(?:[ms]([1-5])|(ll|lr))$/.exec(zone);
    if (!m) return null;
    if (m[3]) return shape.emz && shape.zones === 5 ? (m[3] === 'll' ? 2 : 4) : null;
    const n = Number(m[2]);
    return n > shape.zones ? null : m[1] === 'me' ? n : shape.zones + 1 - n;
  }
  // Aggregate by class, subtype and printed identity. Even distinct GY queries
  // are counter lookups, independent of the number of copies in the pile.
  function positionWitnesses(state) {
    const piles = new Map();
    let quotes;
    function requestedNames() {
      if (quotes) return quotes;
      quotes = new Set();
      for (const p of [state.me, state.opp]) {
        for (const c of [...fieldCards(p), ...list(p?.grave), ...list(p?.banished), ...list(p?.hand)]) {
          if (!c?.record || !c.faceUp && (p !== state.me || state.replay || state.watching)) continue;
          for (const m of String(c.record.effect || '').matchAll(/["“]([^"”]+)["”]/g)) quotes.add(m[1]);
        }
      }
      return quotes;
    }
    function pile(cards) {
      if (piles.has(cards)) return piles.get(cards);
      const groups = new Map(), wanted = requestedNames();
      for (const c of list(cards)) {
        if (!c?.faceUp || !typed(c.record) || typeof c.name !== 'string') continue;
        const identity = currentName(c), names = new Set(['', '=' + identity]);
        // Enumerate substrings of this name, never all requested families.
        for (let i = 0; i < identity.length; i++) for (let j = i + 1; j <= identity.length; j++) {
          const part = identity.slice(i, j);
          if (wanted.has(part) && familyMember(c, part)) names.add('~' + part);
        }
        for (const m of String(c.record.effect || '').matchAll(/this card is (?:always )?treated as an? ["“]([^"”]+)["”] card/gi))
          if (wanted.has(m[1])) names.add('~' + m[1]);
        const noun = c.record.card_type.toLowerCase(), nouns = ['card', noun];
        if (noun !== 'monster') nouns.push('spell/trap');
        const types = new Set(['', ...[c.record.type, c.record.monster_color].filter(t => typeof t === 'string').map(t => t.toLowerCase())]);
        if (Number(c.record.is_effect)) types.add('effect');
        for (const name of names) for (const type of types) for (const n of nouns) {
          const key = JSON.stringify([name,type,n]);
          let group = groups.get(key);
          if (!group) groups.set(key, group = { count: 0, names: new Set() });
          group.count++; group.names.add(identity);
        }
      }
      piles.set(cards, groups);
      return groups;
    }
    function group(cards, desc, including) {
      const m = description.exec(desc), inc = including && description.exec(including);
      if (!m || !m[2] && !m[4] || including && !inc) return;
      const nameKey = x => x?.[2] ? (x[4] ? '~' : '=') + x[2] : '';
      const name = nameKey(m), sub = m[3]?.toLowerCase() || '';
      const noun = x => (x?.[4] || 'card').toLowerCase().replace('spells/', 'spell/');
      const n = noun(m), extra = noun(inc);
      if (inc && (name && nameKey(inc) && name !== nameKey(inc) ||
          sub && inc[3] && sub !== inc[3].toLowerCase() || n !== 'card' && extra !== 'card' && n !== extra)) return;
      return pile(cards).get(JSON.stringify([name || nameKey(inc), sub || inc?.[3]?.toLowerCase() || '', n === 'card' ? extra : n]));
    }
    let shape = state.shape;
    return { group, get shape() {
      // The own view's snapshot also carries the replay's actual board variant.
      return shape ||= root.DBLiteOwnDuel?.snapshot?.()?.shape || { zones: 5, emz: true };
    } };
  }

  function publicCost(effect, card, player, other, action, witnesses) {
    // Older prints may separate payment with a period or put it after "by".
    const legacy = /^(?:you can )?((?:discard|pay|tribute|detach) [^.]+)\. /i.exec(effect.action || effect.text);
    const procedure = effect.kind === 'procedure' && /\bby (.+?)(?:\.|$)/i.exec(effect.text);
    if (procedure) return false;
    const cost = (effect.cost || legacy?.[1] || '').replace(/^you can /i, '');
    if (/\bapply (?:that|the) target's effect/i.test(effect.action)) return false;
    const revive = /^(?:you can )?special summon 1 (.+?) from your GY(?:[,.]|$)/i.exec(effect.action);
    if (revive && (!witnesses.group(player.grave, revive[1])?.count || list(player.monsters).filter(Boolean).length >= witnesses.shape.zones)) return false;
    if (!cost) return true;
    const clauses = cost.split(/, (?:then )?(?=(?:target|pay|discard|send|banish|detach|tribute|return|reveal|activate)\b)/i);
    const hand = list(player.hand), inHand = /-hand$/.test(card.zone);
    let spentHand = 0, removedSelf = false, paidSelection = false, targeted = false;
    for (const clause of clauses) {
      if (targeted) return false;
      let m;
      if ((m = /^discard (\d+) cards?$/i.exec(clause))) {
        spentHand += Number(m[1]);
        if (hand.filter(Boolean).length - Number(inHand) < spentHand) return false;
      } else if ((m = /^discard (\d+) (?:other )?(.+)$/i.exec(clause))) {
        if (spentHand || hand.filter(c => c !== card && publicCard(c,m[2])).length < Number(m[1])) return false;
        spentHand = Number(m[1]);
      } else if (/^reveal this card in your hand$/i.test(clause)) {
        if (!inHand || removedSelf) return false;
      } else if (/^tribute this card$/i.test(clause)) {
        if (removedSelf || !/-(?:m\d|ll|lr)$/.test(card.zone)) return false;
        if (/to the extra monster zone/i.test(effect.action) && (!witnesses.shape.emz ||
            list(player.emz).some(c => c && c !== card) || list(other?.emz).filter(Boolean).length === 2)) return false;
        removedSelf = true;
      } else if (/^(?:discard this card|send this card from your hand(?: or field)? to the (?:GY|graveyard)|tribute this card from your hand or face-up field)$/i.test(clause)) {
        if (removedSelf || !(inHand || / or (?:face-up )?field/i.test(clause) && onBoard(card))) return false;
        removedSelf = true;
      } else if ((m = /^send (?:both )?this card and 1 (.+?) from your hand to the (?:GY|graveyard)$/i.exec(clause))) {
        if (!inHand || spentHand || removedSelf || !hand.some(c => c !== card && publicCard(c,m[1]))) return false;
        spentHand++; removedSelf = true;
      } else if (/^banish (?:this card from your (?:GY|graveyard)|it)$/i.test(clause)) {
        if (removedSelf || !/-grave$/.test(card.zone)) return false;
        removedSelf = true;
      } else if ((m = /^detach (\d+) (?:xyz )?materials? from this card$/i.exec(clause))) {
        if (paidSelection || !(card.materials >= Number(m[1]))) return false;
        paidSelection = true;
      } else if ((m = /^pay (half your|[\d,]+) LP$/i.exec(clause))) {
        if (paidSelection || !(player.lp > 0) || m[1].toLowerCase() !== 'half your' && player.lp < Number(m[1].replace(/,/g,''))) return false;
        paidSelection = true;
      } else if (/^send the same type of card \(Monster, Spell, or Trap\) from your hand to the GY$/i.test(clause)) {
        if (!typed(action?.record)) return false;
        let type = action.record.card_type;
        if (type === 'Monster' && !monsterActivation(action))
          type = SPELL_TRAP_ACTIVATION.test(action.play) && action.record.pendulum ? 'Spell' : null;
        if (spentHand || !hand.some(c => c !== card && c?.record?.card_type === type)) return false;
        spentHand++;
      } else if (/^activate 1 of these effects$/i.test(clause) && effect.options?.length) {
        if (!effect.options.some(o => !o.condition && !o.cost)) return false;
      } else {
        const target = /^target /i.test(clause);
        targeted = target;
        if (!target && (paidSelection || spentHand || removedSelf || clauses.length > 1)) return false;
        if (spentHand && /\bhand\b/i.test(clause)) return false;
        if (!selectionWitness(clause, card, player, other, witnesses, removedSelf, effect, action)) return false;
        paidSelection = true;
      }
    }
    return true;
  }
  const onBoard = c => /-(?:[ms]\d|ll|lr|f)$/.test(c.zone);
  function selectionWitness(cost, card, player, other, witnesses, removedSelf, effect, action) {
    const position = /\b(?:change|flip|turn|set)\b[^.;]*?\b(face-down|(?:face-up )?defense position|(?:face-up )?attack position)\b/i.exec(effect.action)?.[1]?.toLowerCase();
    const sameName = /\btake 1 monster with the same name from your Deck or GY\b/i.test(effect.action);
    function eligible(c) {
      if (!c || c === card && (removedSelf || effect.kind === 'activation')) return false;
      // This Spell leaves the field before the ignition can use it as a target.
      if (effect.kind === 'ignition' && c.key != null && c.key === action?.key &&
          SPELL_TRAP_ACTIVATION.test(action.play) && action.record?.card_type === 'Spell' &&
          /^(?:Normal|Quick-Play|Ritual)$/.test(action.record.type)) return false;
      if (sameName && !(c.faceUp && witnesses.group(player.grave, '"' + currentName(c) + '"')?.count)) return false;
      if (!position) return true;
      if (!c.faceUp || c.record?.card_type !== 'Monster' || !c.record.monster_color ||
          /^Link$/i.test(c.record.monster_color) || Number(c.record.is_link) ||
          /\bcannot (?:be (?:flipped|changed)|change its battle position)/i.test(c.record.effect)) return false;
      if (position === 'face-down') return !/^Token$/i.test(c.record.monster_color);
      return c.position === (position.includes('defense') ? 'atk' : 'def');
    }
    const cap = /^target (.+?) (on the field|your opponent controls|you control), up to the number of (.+?) you control$/i.exec(cost);
    if (cap) {
      const pool = /^your opponent/i.test(cap[2]) ? fieldCards(other) : /^you control/i.test(cap[2]) ? fieldCards(player) : fieldCards(player).concat(fieldCards(other));
      return fieldCards(player).some(c => publicCard(c, cap[3])) && pool.some(c => eligible(c) && publicCard(c, cap[1]));
    }
    const column = /^target (\d+) other cards? in this card's column$/i.exec(cost);
    if (column) {
      const col = zoneColumn(card.zone, witnesses.shape);
      return col != null && fieldCards(player).concat(fieldCards(other)).filter(c =>
        c !== card && eligible(c) && zoneColumn(c.zone, witnesses.shape) === col).length >= Number(column[1]);
    }
    const acrossField = /^target (\d+) (.+?) you control and (\d+) (.+?) your opponent controls$/i.exec(cost);
    if (acrossField) return fieldCards(player).filter(c => eligible(c) && publicCard(c, acrossField[2])).length >= Number(acrossField[1]) &&
      fieldCards(other).filter(c => eligible(c) && publicCard(c, acrossField[4])).length >= Number(acrossField[3]);
    // A qualified or compound public selection must be witnessed in full.
    const selection = /^(target|banish|tribute|send|return|shuffle) (up to )?(\d+|an?) (.+)$/i.exec(cost);
    if (!selection) return false;
    const [, verb, upTo, number, rest] = selection;
    const scope = /^(.*?) (?:in|from|on) (your center Main Monster Zone|your hand and\/or GY|your opponent's GY|your GY|your graveyard|your banishment|a Field Zone|the field|your field|your opponent's field)(?=$|[, ])/i.exec(rest) ||
      /^(.*?) (your opponent controls|you control)\b/i.exec(rest) ||
      /^(?:of )?(your(?: opponent's)?) banished ([^,]+?)(?=,|$)/i.exec(rest);
    let desc = rest, pool, piles, suffix = '';
    if (scope) {
      let [, phrase, where] = scope;
      if (/^your(?: opponent's)?$/i.test(phrase)) [phrase, where] = [where, phrase + ' banishment'];
      const owner = /opponent/i.test(where) ? other : player;
      desc = phrase;
      if (/center Main Monster Zone/i.test(where)) pool = list(owner?.monsters).filter(c => c?.zone?.endsWith('-m' + (witnesses.shape.zones + 1) / 2));
      else if (/hand and\/or GY/i.test(where)) piles = [owner?.grave, owner?.hand];
      else if (/Field Zone/i.test(where)) pool = [player?.field, other?.field].filter(Boolean);
      else if (/GY|graveyard/i.test(where)) piles = [owner?.grave];
      else if (/banishment/i.test(where)) piles = [owner?.banished];
      else pool = /^the field$/i.test(where) ? fieldCards(player).concat(fieldCards(other)) : fieldCards(owner);
      suffix = rest.slice(scope[0].length);
    } else {
      if (!/^(?:target|tribute)$/i.test(verb)) return false;
      pool = /^target$/i.test(verb) ? fieldCards(player).concat(fieldCards(other)) : fieldCards(player);
    }
    const count = upTo ? 1 : Number(number) || 1;
    const pair = /^(.+?) and (\d+) (.+)$/i.exec(desc);
    if (piles) {
      if (position || sameName) return false;
      const amount = (phrase, including) => piles.reduce((total, cards) => {
        const group = witnesses.group(cards, phrase, including);
        const omit = removedSelf && (cards === player.grave && /-grave$/.test(card.zone) || cards === player.hand && /-hand$/.test(card.zone)) &&
          publicCard(card, phrase) && (!including || publicCard(card, including));
        return total + Math.max(0, (group?.count || 0) - Number(omit));
      }, 0);
      if (pair) {
        return !suffix && /^(?:Spell|Trap|Monster)$/i.test(pair[1]) && /^(?:Spell|Trap|Monster)$/i.test(pair[3]) &&
          pair[1].toLowerCase() !== pair[3].toLowerCase() && amount(pair[1]) >= count && amount(pair[3]) >= Number(pair[2]);
      }
      if (amount(desc) < count) return false;
      if (/^,? with different names$/i.test(suffix))
        return piles.length === 1 && (witnesses.group(piles[0], desc)?.names.size || 0) - Number(removedSelf) >= count;
      const inc = /^, including (?:an?|1) (.+)$/i.exec(suffix);
      return inc ? amount(desc, inc[1]) > 0 : !suffix || /^(?: to the (?:GY|hand)| into the Deck)$/i.test(suffix);
    }
    pool = pool.filter(eligible);
    const matches = pool.filter(c => publicCard(c, pair ? pair[1] : desc));
    if (matches.length < count) return false;
    if (pair) {
      const second = pool.filter(c => publicCard(c, pair[3]));
      return !suffix && second.length >= Number(pair[2]) && new Set([...matches, ...second]).size >= count + Number(pair[2]);
    }
    if (!suffix || /^(?: to the (?:GY|hand)| into the Deck)$/i.test(suffix)) return true;
    if (/^,? with different names$/i.test(suffix)) return new Set(matches.filter(c => c.faceUp).map(c => c.name).filter(Boolean)).size >= count;
    const including = /^, including (?:an?|1) (.+?)( you control)?$/i.exec(suffix);
    return !!including && matches.some(c => (!including[2] || fieldCards(player).includes(c)) && publicCard(c, including[1]));
  }
  // A Declare may repeat the card activation, including after payment. A bare
  // Continuous card activation alone does not announce its Main Phase effect.
  function announcedWindow(plays, last, phase) {
    const s = split(last.record);
    if (!s || last.use?.none) return { why: 'Unidentified effect' };
    let action = last, effects, paid = 0, index = plays.length - 2;
    while (index >= 0 && plays[index].play === 'Banish FD' && plays[index].from === 'Extra Deck' &&
        plays[index].user === last.user && plays[index].game === last.game && plays[index].turn === last.turn) { paid++; index--; }
    const start = plays[index];
    const main = phase === 'M1' || phase === 'M2';
    const echo = last.play === 'Declare' && last.key != null && start?.key === last.key && start.user === last.user &&
      SPELL_TRAP_ACTIVATION.test(start.play) && start.phase === phase && start.turn === last.turn && start.game === last.game;
    if (echo && s.activation) {
      if (!s.activation.n && !start.acknowledged) return { why: 'Card activation or separate face-up effect is ambiguous' };
      if (s.activation.n && (last.use?.tier === 'declared' ? last.use.n === s.activation.n :
          !start.acknowledged && /this card is activated/i.test(s.activation.condition) ||
          !E().declarable(s).some(e => e.n !== s.activation.n && e.locations.includes('field')))) action = start;
      else if (s.activation.n && !last.use) return { why: 'Card activation or separate face-up effect is ambiguous' };
    }
    if (SPELL_TRAP_ACTIVATION.test(action.play)) {
      if (!(action.from === 'Hand' || onField(action.from))) return { why: 'Card was placed from a pile; activation is unconfirmed' };
      if (action.from === 'Hand' && (action.record.card_type === 'Trap' || action.record.type === 'Quick-Play' && last.turnUser !== last.user))
        return { why: 'Source hand activation needs additional permission' };
      if (action.record.card_type === 'Spell' && action.record.type !== 'Quick-Play' && (!main || last.turnUser !== last.user))
        return { why: 'Spell Speed 1 card outside its own Main Phase' };
      if ((action.record.card_type === 'Trap' || action.record.type === 'Quick-Play') && onField(action.from) &&
          plays.slice(0, index + (echo ? 0 : 1)).some(p => p.game === last.game && p.turn === last.turn && p.who === last.who &&
            SET_ST.test(p.play) && (p.key != null ? p.key === last.key : p.to === action.from)))
        return { why: 'Set this turn; immediate activation permission is unconfirmed' };
    }
    if (!action.use) return { why: 'Repeated declaration or unidentified link' };
    if (SPELL_TRAP_ACTIVATION.test(action.play)) effects = [s.activation].filter(Boolean);
    else if (action.use.tier === 'declared' && action.use.n != null) effects = [effectOf(last.record, action.use.n)].filter(Boolean);
    else {
      const prior = plays.at(-2);
      const zone = declarationPlace(last);
      effects = E().declarable(s).filter(e => e.locations.includes(zone) &&
        !(/^when your opponent activates\b/i.test(e.condition) && (prior?.mark || SUMMON.test(prior?.play) || prior?.play === 'To ST')) &&
        !(e.n === s.activation?.n && /^(?:Continuous|Field|Equip)$/.test(last.record.type)) &&
        !(last.record.card_type === 'Monster' && /^S\d$/.test(last.from) && !needsOf(e, last.record).asST));
    }
    if (effects.length > 1) {
      const prior = plays.at(-2);
      // A same-copy summon immediately followed by its trigger, without an
      // intervening pass, is still in the trigger window.
      if (prior?.key != null && prior.key === last.key && !prior.acknowledged && SUMMON.test(prior.play)) {
        const triggers = summonTriggers(effects, prior);
        if (triggers.length === 1 && effects.every(e => e === triggers[0] || e.kind === 'ignition' || e.quick || !e.condition && !e.cost)) effects = triggers;
      }
    }
    if (action.play === 'Declare') {
      const place = declarationPlace(action);
      effects = effects.filter(e => e.locations?.includes(place));
    }
    // A summon procedure can have a publicly checkable prerequisite. A manual
    // SS button followed by Declare does not establish that it was fulfilled.
    if (/during the turn a spell card or effect is activated/i.test(last.record.effect) &&
        !plays.some(p => p.game === last.game && p.turn === last.turn && DECLARED.test(p.play) && p.record?.card_type === 'Spell'))
      return { why: 'No prior Spell activation for the printed summon procedure' };
    if (!effects.length) return { why: 'No identified effect at ' + last.from };
    if (effects.some(e => !atTime(timingOf(e.condition || ''), phase, last.user === last.turnUser)))
      return { why: 'Source timing does not match the recorded phase or turn' };
    const pending = effects.filter(e => {
      if (!e.cost || /^activate 1 of these effects(?: \(.*\))?$/i.test(e.cost)) return false;
      const amounts = /^banish (\d+(?: or \d+)?) (?:random )?face-down cards? from your Extra Deck, face-down$/i.exec(e.cost);
      return !(echo && amounts && amounts[1].split(' or ').map(Number).includes(paid));
    });
    if (effects.some(e => /^(?:tribute|pay|discard) [^.]+\. (?:special summon|draw|destroy)\b/i.test(e.action)))
      return { why: 'Legacy payment is unconfirmed' };
    if (pending.length) return { why: 'Source cost or target selection is unconfirmed: ' + pending.map(e => e.cost).join(' / ') };
    // A repeat may refer to a resolving or spent effect even when the log called
    // it Declare. Check the prefix preceding this announcement, excluding its own echo.
    if (effects.some(e => e.opt)) {
      const ledgerBefore = ledger(plays.slice(0, echo && action !== last ? index : -1), last, true);
      if (effects.some(e => isSpent(ledgerBefore, last.user, last.name, last.key, e)))
        return { why: 'Source usage limit already spent' };
    }
    return { action, effects, actionIndex: action === last ? plays.length - 1 : index };
  }

  function responseLink(plays, index, effects) {
    let link = 1;
    while (index >= 0) {
      const current = plays[index], prior = plays[index - 1];
      // An ignition effect or a Spell Speed 1 card activation starts a chain.
      if (effects.length && effects.every(e => !e.quick && (e.kind === 'ignition' || e.kind === 'activation'))) return link;
      if (!prior || prior.mark || prior.game !== current.game || prior.turn !== current.turn) return link;
      if (!DECLARED.test(prior.play)) {
        // A movement between announcements could be payment on an open chain.
        const earlier = plays.slice(0, index).findLast(p => p.mark || DECLARED.test(p.play));
        return earlier && !earlier.mark ? null : link;
      }
      if (!prior.user || prior.acknowledged || prior.user === current.user || !effects.length ||
          !effects.every(e => e.quick || current.record?.card_type === 'Trap')) return null;
      // A different player announced a fast response before accepting the prior link.
      // Walk back to its activation too, skipping any payment and repeated Declare.
      const previous = announcedWindow(plays.slice(0, index), prior, prior.phase);
      if (previous.why) return null;
      link++;
      index = previous.actionIndex;
      effects = previous.effects;
    }
    return link;
  }

  function competingTrigger(state, plays, action, effects) {
    const triggers = effects.filter(e => !e.quick && /^(?:if|when|each time|during|at)\b/i.test(e.condition));
    if (!triggers.length) return false;
    const field = [...fieldCards(state.me), ...fieldCards(state.opp)];
    let i = plays.length - 2;
    const declared = new Set([action.key]);
    while (plays[i]?.play === 'Draw card' || plays[i]?.play === 'Declare') {
      if (plays[i].play === 'Declare' && plays[i].key != null) declared.add(plays[i].key);
      i--;
    }
    const summon = plays[i];
    // Other face-up cards can trigger on the same event, even when the manual
    // log does not identify its cause. Both sides queue before fast responses.
    const events = [/\bsummon(?:ed|s)?\b/i, /\b(?:sent|sends?)\b/i, /\bdestroy(?:ed|s)?\b/i, /\bbanish(?:ed|es)?\b/i,
      /\bdiscard(?:ed|s)?\b/i, /\badd(?:ed|s)?\b/i, /\bactivat(?:ed|es?)\b/i, /\bstandby phase\b/i, /\bend phase\b/i];
    const possible = events.filter(pattern => triggers.some(e => pattern.test(e.condition)));
    if (possible.length && field.some(c => c.faceUp && !declared.has(c.key) && split(c.record)?.effects.some(e =>
        !e.quick && /^(?:if|when|each time|during|at)\b/i.test(e.condition) &&
        (!/\bthis card (?:is|was)\b/i.test(e.condition) || c.key != null && c.key === summon?.key) &&
        (!/^you can\b/i.test(e.action) || /quick-play spell card.*is activated/i.test(e.condition)) &&
        possible.some(pattern => pattern.test(e.condition))))) return true;
    if (!summon || !SUMMON.test(summon.play) || !triggers.some(e => /summon/i.test(e.condition))) return false;
    // A summon-negation Trap can still belong to the preceding window if
    // the player has not accepted the summon in the manual log.
    if (!state.replay && !state.watching && !summon.acknowledged && state.me?.name !== action.user && list(state.me?.spells).some(c => c?.faceUp === false &&
        /\bwhen a monster\(s\) would be summoned/i.test(c.record?.effect))) return true;
    for (i--; i >= 0; i--) {
      const move = plays[i];
      if (move.from === move.to || !['GY','Extra Deck'].includes(move.to)) break;
      if (split(move.record)?.effects.some(e => e.activated && (move.to === 'GY' ?
          e.locations.includes('gy') && /\b(?:sent|discarded|tributed)\b/i.test(e.condition) :
          /\bthis card is added to your extra deck face-up\b/i.test(e.condition)))) return true;
    }
    return false;
  }

  const targetGuard = /\b(?:cannot be targeted|cannot target|may not target|cannot be affected|unaffected by|cannot be negated)\b/i;
  const summonGuard = /\b(?:cannot|can only|neither player can)\b[^.;]*\bspecial summon/i;
  function blocksResponse(text, card, action, fields, activating = false) {
    let t = String(text || '').replace(/you can only (?:use|activate) [^.]*? (?:per|each) (?:turn|duel)(?:, and cannot activate more than 1 in the same chain)?\.?/gi, '');
    t = t.replace(/you cannot activate these effects of "[^"]+" in the same chain\.?/gi, '');
    if (card.record.card_type === 'Monster' && /-hand$/.test(card.zone))
      t = t.replace(/you cannot activate the effects of special summoned monsters on the field this turn/gi, '');
    if (action.record.type !== 'Ritual')
      t = t.replace(/the activation and the activated effects of ritual spell cards cannot be negated/gi, '');
    if (!fields.some(c => c.faceUp && c.record?.card_type === 'Monster' && /-s\d$/.test(c.zone)))
      t = t.replace(/monsters with the same original name as that equipped monster cannot attack, also their effects are negated/gi, '');
    if (activating && SPELL_TRAP_ACTIVATION.test(action.play)) {
      t = t.replace(/ \((?:but )?neither player can activate their effects this turn\)/gi, '');
      if (/when this card is activated/i.test(action.record.effect))
        t = t.replace(/the activation of your cards and effects that include an effect that (\w+) summons? [^.]+? cannot be negated, also your opponent's cards and effects cannot activate when a monster is \1 summoned this way/gi, '');
    }
    if (/-hand$/.test(card.zone)) t = t.replace(/\bthat set card cannot be activated this turn\b/gi, '');
    return activationBlock.test(t);
  }

  function familyUses(plays, action, user, family) {
    let uses = 0;
    const declared = new Set();
    for (const p of plays) {
      if (p.game !== action.game || p.turn !== action.turn || p.user !== user || p.record?.card_type !== 'Monster' || !familyMember(p, family)) continue;
      if (DECLARED.test(p.play)) { uses++; declared.add(p.key); }
      else if (p.from === 'Hand' && p.to === 'GY' && !declared.delete(p.key)) uses++;
    }
    return uses;
  }
  const familyLimit = text => /you can only activate 1 other "([^"]+)" monster effect, the turn you activate this effect/i.exec(text)?.[1];
  function handCondition(effect, record, player, other, plays, now) {
    const r = needsOf(effect, record);
    if (r.emptyField && fieldCards(player).length) return false;
    const family = r.emptyField && familyLimit(record.effect);
    if (family && familyUses(plays, now, player.name, family) >= 2) return false;
    const count = /^(?:during the main phase, )?if your opponent normal or special summoned (\d+) or more monsters this turn$/i.exec(r.condition);
    if (count) {
      const moves = plays.filter(p => p.game === now.game && p.turn === now.turn);
      if (!moves.some(p => p.mark === 'turn')) return null;
      const summons = moves.filter(p => p.user === other?.name && (SUMMON.test(p.play) && p.play !== 'Flip Summon' || p.play === 'Summon Token'));
      return summons.length >= Number(count[1]);
    }
    const head = (r.condition || (effect.kind === 'procedure' ? effect.text.split(/, (?:you can|special summon)/i)[0] : ''))
      .replace(/^during (?:your|the) main phase, /i, '');
    if (/^if you control no monsters, or /i.test(head) && ![...list(player.monsters), ...list(player.emz)].some(Boolean)) return true;
    if (/^(?:if|while) (?:you control|your opponent controls) no (cards|monsters)$/i.test(head)) {
      const owner = /opponent/i.test(head) ? other : player;
      return /monsters$/i.test(head) ? ![...list(owner?.monsters), ...list(owner?.emz)].some(Boolean) : !fieldCards(owner).length;
    }
    if (/^if only your opponent controls a monster$/i.test(head))
      return ![...list(player.monsters), ...list(player.emz)].some(Boolean) && [...list(other?.monsters), ...list(other?.emz)].some(Boolean);
    if (/^(if|while) (you control|your opponent controls) /i.test(head)) {
      const m = /^(?:if|while) (you control|your opponent controls) (?:(an?|\d+)(?: or more)? )?(.+)$/i.exec(head);
      return !!m && fieldCards(/^you control$/i.test(m[1]) ? player : other)
        .filter(c => publicCard(c, m[3])).length >= (Number(m[2]) || 1);
    }
    const field = /^(?:if|while) (?:(?:an?|1) )?(.+?) is (face-up )?on (the|your|your opponent's) field$/i.exec(head);
    if (field) {
      const cards = /^the$/i.test(field[3]) ? fieldCards(player).concat(fieldCards(other)) : fieldCards(/^your$/i.test(field[3]) ? player : other);
      if (/^card that has a coin tossing effect$/i.test(field[1]))
        return cards.some(c => c.faceUp && /\btoss (?:a|\d+) coins?\b/i.test(c.record?.effect));
      return cards.some(c => publicCard(c, (field[2] || '') + field[1]));
    }
    if (/\b(?:if|while)\b/i.test(head) && !/^if (?:this card is in your hand|you activate this card|this card is activated)$/i.test(head)) return null;
    return true;
  }
  // Drawing starts after the hand effect resolves. A summon already performed
  // (including the one that triggered an on-summon effect) cannot earn a draw.
  function drawsForSummon(print, action) {
    const trigger = /each time your opponent (?:normal or )?special summons? a monster(?:\(s\))? from ([^,]+), immediately draw/i.exec(print);
    if (!trigger) return false;
    const zones = s => s.toLowerCase().replace(/\b(?:the|your|their|any) /g, '').replace(/gy\(s\)/g, 'gy').split(/ (?:and\/or|or|and) /);
    const eligible = zones(trigger[1]);
    // Keep instructions separate. A zone mentioned by a later payment or
    // restriction is not the origin of the summoned monster.
    return action.replace(/["“][^"”]*["”]/g, 'card').split(/[,.;]/).some(line => {
      const m = /^\s*(?:then |and if you do,? )?(?:you can )?special summon\b[^;,.]*?\bfrom ((?:(?:the|your|their) )?(?:extra deck|deck|hand|gy|banishment)(?: (?:and\/or|or|and) (?:(?:the|your|their) )?(?:extra deck|deck|hand|gy|banishment))*)\s*(?:\)|$|in (?:attack|defense) position\b)/i.exec(line);
      return m && zones(m[1]).every(z => eligible.includes(z));
    });
  }
  function responseEvidence(card, e, place, ctx) {
    const { state, player, action, effects, fields, holds, plays } = ctx;
    const head = needsOf(e, card.record).condition, cost = (e.cost || '').replace(/^you can /i, '');
    const result = (e.action || '').split('●')[0].trim();
    const target = fieldCards(state[action.who]).find(c => c.faceUp && c.key != null && c.key === action.key);
    const guarded = pattern => fields.some(c => c.faceUp && pattern.test(c.record?.effect)) || holds.some(r => pattern.test(r.text));
    const text = effects.map(f => {
      if (f.n === 0) return 'Spell/Trap card activation';
      if (f.optionMode === 'choose') return f.options?.find(o => o.key === action.use.part)?.action || f.text.split('●')[0].trim();
      return f.action || f.text;
    });
    const targetProtected = fields.some(c => c.faceUp && targetGuard.test((c.record?.effect || '')
      .replace(/cannot target "([^"]+)" in your monster zone/gi, (whole, name) => target?.name === name || /name becomes/i.test(target?.record?.effect) ? whole : '')
      .replace(/(?:activation and the activated effects of ritual spell cards cannot be negated)/gi, ''))) || holds.some(r => targetGuard.test(r.text));
    const agreed = reason => ({ clause: head || cost || e.text, reason, sourceClause: [...new Set(text)].join(' / ') });
    const selfSend = /^(?:discard this card|send this card from your hand(?: or field)? to the (?:GY|Graveyard))$/i.test(cost);
    const match = effects.map(f => canRespond(head, action, player.name, e, f, player, ctx.witnesses));
    if (match.every(m => m?.clause) && /^(?:negate (?:that |the |its )(?:summon or )?(?:activation|effect)|destroy that card on the field)\b/i.test(result)) {
      if (/^destroy that card/i.test(result) && target && /unaffected by|cannot be destroyed by/i.test(target.record?.effect))
        return { why: 'Source has printed protection from the response' };
      if (cost && !(place === 'hand' && selfSend) && !(/^pay half your LP$/i.test(cost) && player.lp > 0))
        return { why: 'Unconfirmed response cost: ' + cost };
      return { ...match[0], sourceClause: [...new Set(match.map((m,i) => m.sourceClause || text[i]))].join(' / ') };
    }
    const veiler = /^during your opponent's main phase$/i.test(head) && /^send this card from your hand to the GY, then target 1 effect monster your opponent controls$/i.test(cost) &&
      /^negate the effects of that face-up monster your opponent controls, until the end of this turn\.?$/i.test(result);
    const chalice = !head && /^target 1 face-up monster on the field$/i.test(cost) && /^until the end of this turn, that target gains \d+ ATK, but its effects are negated\.?$/i.test(result);
    if (veiler || chalice) {
      if (action.play !== 'Declare' || !/^(?:M\d|EMZ)$/.test(action.from) || !target || !Number(target.record?.is_effect) || targetProtected)
        return { why: 'No confirmed face-up, targetable opposing Effect Monster announcing this link' };
      return agreed('activates the effect of a face-up target');
    }
    if (match.every(m => m?.clause) && !cost && /^you can special summon this card from your hand\.?$/i.test(result)) {
      if (list(player.monsters).filter(Boolean).length >= 5 || guarded(summonGuard)) return { why: 'No confirmed free monster zone or summon permission' };
      return agreed('activates a monster effect');
    }
    if (/^during the main phase, if this card is in your hand$/i.test(head) && /^target 1 card in a field zone$/i.test(cost) &&
        /^special summon this card to your opponent's field, and if you do, destroy that card\b/i.test(result)) {
      if (!target || target !== state[action.who].field || list(state[action.who].monsters).filter(Boolean).length >= 5 || targetProtected || guarded(summonGuard))
        return { why: 'No confirmed opposing Field Zone target and free monster zone' };
      return agreed('activates a card in their Field Zone');
    }
    if (/^during your opponent's turn$/i.test(head) && /^tribute this card from your hand or face-up field$/i.test(cost) &&
        /^neither player can banish cards for the rest of this turn\.?$/i.test(result)) {
      if (!text.every(t => /\bbanish (?:\d+ |monsters? |cards? )/i.test(t)) || guarded(/\b(?:cannot|may not) (?:be )?tribut/i))
        return { why: 'No confirmed banish instruction or Tribute permission' };
      return agreed('can banish cards');
    }
    const prevention = e.optionMode === 'choose' && e.options.find(o => !o.condition && !o.cost && !o.opt &&
      /^the next (?:battle or effect |effect |battle )?damage you take this turn will become 0\.?$/i.test(o.action));
    if (prevention && !head && /^discard this card, then activate 1 of these effects$/i.test(cost))
      return { ...agreed('opens a Quick Effect window'), clause: prevention.action, fallback: true };
    const cap = familyLimit(card.record.effect);
    if (/^if you control no cards$/i.test(head) && /^discard this card$/i.test(cost) && /^apply these effects this turn\./i.test(result) && cap) {
      if (!effects.every(f => f.n !== 0 && !f.optionMode && drawsForSummon(card.record.effect, f.action)))
        return { why: 'No forthcoming summon from the draw condition’s printed zones' };
      return { ...agreed('can Special Summon from a zone named in the draw condition'), fallback: true };
    }
    if (/fusion summon.*extra deck/i.test(result)) return { why: 'Fusion target and legal materials in the Extra Deck are unconfirmed' };
    if (e.optionMode === 'choose' || e.options) return { why: 'Choice, required resources or target for the printed options is unconfirmed' };
    return { why: match.some(m => !m?.clause) ? 'Response condition has no confirmed match: ' + (head || cost || e.text) : 'Unconfirmed response cost or resolution: ' + e.text };
  }
  function responseHint(state, plays, audit) {
    const fail = why => { if (audit) audit.push(why); return null; };
    const last = plays?.findLast(p => !targetPlay(p)), phase = state.turn?.phase, now = nowOf(state, plays);
    if (!state.me || !state.opp || state.over || !last?.name || !DECLARED.test(last.play) ||
        last.acknowledged || !last.record || ![state.me.name, state.opp.name].includes(last.user) || last.turn !== now.turn || !now.turnUser || last.turnUser !== now.turnUser ||
        !Object.hasOwn(PHASES, phase) || last.phase !== phase || state.replay && last.pos !== (state.responsePos ?? state.pos))
      return fail('No current visible activation in this turn and phase');
    plays = plays.filter(p => !targetPlay(p));
    const window = announcedWindow(plays, last, phase);
    if (window.why) return fail(window.why);
    const { action, effects } = window;
    if (competingTrigger(state, plays, action, effects)) return fail('Another visible trigger may precede fast responses');
    const fields = [...fieldCards(state.me), ...fieldCards(state.opp)];
    const led = ledger(plays, now);
    if (!led.turnSeen) return fail('Turn history is missing');
    const spectator = state.watching || state.replay, side = last.user === state.opp.name ? 'me' : 'opp', player = state[side];
    if (!spectator && side !== 'me') return fail('Activation belongs to the viewer');
    const holds = lingering(plays, now).filter(r => boundTo(r, player.name));
    const options = list(player.hand).filter(c => c?.faceUp === true).map(card => ({ card, place: 'hand' }));
    if (!spectator) for (const card of list(player.spells)) if (card) options.push({ card, place: 'field' });
    let fallback = null;
    const witnesses = positionWitnesses(state);
    const context = { state, player, action, effects, fields, holds, plays, witnesses };
    function evaluate(card, place) {
      if (card.id == null || card.key == null || !card.name || card.record?.name !== card.name) return;
      const reject = why => { if (audit) audit.push({ key: card.key, why }); };
      const s = split(card.record), trap = card.record.card_type === 'Trap', set = place === 'field' && card.faceUp === false;
      if (!s || place === 'field' && !trap || set && !(led.sets.get(card.key) > 0 && led.sets.get(card.key) < now.turn)) { reject('Set age or location is unconfirmed'); return; }
      if (phase === 'BP' && !(set && card.record.type === 'Counter') || last.record.type === 'Counter' && (!set || card.record.type !== 'Counter')) { reject('Damage Step or Counter Trap speed'); return; }
      const handActivation = place === 'hand' && s.activation;
      const candidates = set || handActivation ? [s.activation] : s.effects.filter(e => e.n !== s.activation?.n);
      const blocker = fields.find(c => c.faceUp && (!c.record || blocksResponse(c.record.effect, card, action, fields, c.key != null && c.key === action.key)));
      const hold = holds.find(r => { const lock = monsterLock(r.text); return lock ? lockedBy(lock, card) : blocksResponse(r.text, card, action, fields); });
      if (blocker || hold || blocksResponse(last.record.effect, card, action, fields, true)) {
        reject('Potential visible activation restriction: ' + (blocker?.name || hold?.text || last.name)); return;
      }
      for (const e of candidates) {
        // Respond always acts on an existing link. Ignitions need an open game state.
        if (!e || !e.activated && e !== s.activation || !(e.quick || trap || needsOf(e, card.record).quick) ||
            e.granted || e.opt && !['hard','soft','duel'].includes(e.opt.kind)) { reject(e?.opt?.kind === 'chain' ? 'Once-per-chain limit and required summon materials are unconfirmed' : 'Not a confirmed fast effect'); continue; }
        if (e !== s.activation && !e.locations.includes(place)) { reject('Effect ' + e.n + ' cannot activate from ' + place); continue; }
        if (trap && place === 'hand' && (!e.handTrap || fieldCards(player).length) ||
            handActivation && !trap && (card.record.type !== 'Quick-Play' || now.turnUser !== player.name || list(player.spells).filter(Boolean).length >= 5)) {
          reject('Hand activation permission, turn or Spell/Trap zone missing'); continue;
        }
        if (isSpent(led, player.name, card.name, card.key, e) || uncertain(led, player.name, card.name, card.key, e) ||
            led.possibleHandUses.has(`${player.name}|${card.name}|${e.opt?.group}`) ||
            e.opt && plays.some(p => p.game === now.game && (e.opt.kind === 'duel' || p.turn === now.turn) && p.user === player.name &&
              p.from === 'Hand' && p.to === 'GY' && p.name === card.name && (e.opt.kind !== 'soft' || p.key === card.key))) {
          reject('Effect limit spent or uncertain'); continue;
        }
        if (!atTime(timingOf(e.condition || ''), phase, now.turnUser === player.name)) { reject('Outside printed phase or turn'); continue; }
        if (!publicCost(e, card, player, state[last.who], action, witnesses)) { reject('Printed cost or target count lacks a visible witness'); continue; }
        if (place === 'hand' && handCondition(e, card.record, player, state[last.who], plays, now) !== true) {
          reject('Printed hand condition or family limit lacks a visible witness'); continue;
        }
        if (/\b(?:only (?:activate|use)[^.]*\bif|cannot (?:use|activate)|must (?:have|control)|except during)\b/i.test(card.record.effect)) {
          reject('Additional printed restriction is unconfirmed'); continue;
        }
        const match = responseEvidence(card, e, place, context);
        if (match.why) { reject(match.why); continue; }
        const link = responseLink(plays, window.actionIndex, effects);
        const hint = { sure: true, name: card.name, key: card.key, id: card.id, n: e.n, side, link, reason: match.reason,
          condition: match.clause, sourceClause: match.sourceClause,
          evidence: match.clause + ' — ' + last.user + ': ' + last.play + ' · ' + last.name + '. ' + match.sourceClause };
        if (!match.fallback) return hint;
        fallback ||= hint;
      }
    }
    for (const { card, place } of options) {
      try {
        const hint = evaluate(card, place);
        if (hint) return hint;
      } catch { /* Continue with the remaining visible copies. */ }
    }
    return fallback;
  }
  // ----- Chain: links as declared, each closed only on a public witness -----
  // DuelingBook logs no chain and no resolution. A link is marked resolved only when a later move fits its own printed instructions
  // (effect-cause's reading, by the link's player or by either for "each player"), or when effect-cause attributes the move to that
  // very effect; a Normal Spell/Trap leaving the field closes its link without saying whether it resolved or was negated. A cost (the
  // declared card itself discarded, banished, sent or placed, LP paid, a detach, a target) says nothing, nor does a missing move or a
  // player's silence: a negation or a restriction leaves no move, so its link stays "as declared". A phase or turn change, or a new
  // declaration after a resolution step or an unexplained move, ends that chain without saying how its open links ended.
  const ONE_SHOT = /^(?:Normal|Quick-Play|Counter|Ritual)$/;
  const causeZone = z => onField(z) ? 'field' : ({ Hand: 'hand', GY: 'gy', Deck: 'deck', 'Extra Deck': 'extra', Banished: 'banished', material: 'material' })[z] || '';
  function linkCost(link, q, effect) {
    const p = link.p, cost = String(effect?.cost || '');
    if (q.user !== p.user) return false;
    if (q.play === 'Life points') return /\bpay\b/i.test(cost);
    if (q.play === 'Detach') return /\bdetach\b/i.test(cost);
    // The same copy, or, with no copy known, the same name.
    if (q.key != null || p.key != null ? q.key !== p.key : !q.name || q.name !== p.name) return false;
    // The card announced in the hand, then put face-up where it is activated.
    if (/^To ST/.test(q.play) && q.from === 'Hand') return true;
    return /\b(?:discard|banish|send|tribute|reveal|shuffle|return|place) this card\b/i.test(cost);
  }
  function linkFits(link, q, effect) {
    const u = link.p.use;
    if (q.use && q.use.name === u.name && q.use.n === u.n && q.use.user === u.user) return true;
    const fits = root.SpellspeedCause?.fits;
    if (!effect || !fits || !q.play || !q.from || !q.to) return false;
    // DuelingBook lets each player move their own cards: a card the link's effect destroys or banishes on the other side is
    // usually moved by its owner. Such a move may fit the resolving player's link (still only when it is the one link that fits).
    const theirs = q.user !== link.p.user && q.fromWho && link.p.fromWho && q.fromWho !== link.p.fromWho && onField(q.from) && !onField(q.to);
    if (q.user !== link.p.user && !theirs && !/\b(?:each|both) players?\b/i.test(effect.action)) return false;
    const record = q.pub || q.name ? q.record : null;
    return fits(effect, { play: q.play, player: theirs ? link.p.user : q.user, phase: q.phase, from: causeZone(q.from), to: causeZone(q.to), fromSlot: /^S\d$|^Field$/.test(q.from) ? 'st' : '',
      cardId: q.key, name: q.name, record }, { cardId: link.p.key }) > 0;
  }
  function chain(plays, now) {
    let start = plays.length;
    while (start > 0 && !plays[start - 1].mark && plays[start - 1].turn === now.turn && plays[start - 1].game === now.game) start--;
    const { links } = walkChain(plays, start);
    return links.length < 2 ? [] : links.map((l, i) => ({ ...l.p.use, cardKey: l.p.use.key, key: String(l.p.i), link: i + 1, state: l.state })).reverse();
  }
  // How the link a declaration opened ended: 'resolved' / 'left' (a move showed it), 'pending' (still on the chain now), 'unknown'
  // (the chain ended unseen), '' (no link). Read as chain() reads it, from the start of that turn's phase.
  function linkOutcome(plays, i) {
    let start = i;
    while (start > 0 && !plays[start - 1].mark && plays[start - 1].turn === plays[i].turn && plays[start - 1].game === plays[i].game) start--;
    const { links, byPlay } = walkChain(plays, start), l = byPlay.get(i);
    return !l ? '' : l.state || (links.includes(l) ? 'pending' : 'unknown');
  }
  // The chain declared from start: links still open at the end, and each declaration's link (a re-declaration: the link it joined).
  // A phase mark, another turn or a new chain after a resolution step closes the open links unseen ('unknown').
  function walkChain(plays, start) {
    let links = [], ended = false;
    const byPlay = new Map(), drop = () => { for (const l of links) if (!l.state) l.state = 'unknown'; links = []; };
    for (let i = start; i < plays.length; i++) {
      const q = plays[i];
      if (q.mark || q.turn !== plays[start].turn || q.game !== plays[start].game) { drop(); break; }
      if (targetPlay(q) || incidental(q)) continue;
      if (DECLARED.test(q.play)) {
        if (ended) { drop(); ended = false; }
        // The same card announced again where it was just put (a hand Trap: Declare, To ST, Declare) is the same link: only the
        // newest link, of that copy and player, with the same effect or one not known.
        const top = links.at(-1), again = q.key != null && top && !top.state && top.p.key === q.key && top.p.user === q.user &&
          (top.p.use.n == null || q.use?.n == null || top.p.use.n === q.use.n) && top;
        if (again && q.use) { again.p = q; byPlay.set(i, again); }
        else if (q.use) { links.push({ p: q, state: '' }); byPlay.set(i, links.at(-1)); }
        continue;
      }
      if (!links.length) continue;
      const open = links.filter(l => !l.state), linkEffect = l => l.p.use.n != null ? effectOf(l.p.use.record, l.p.use.n) : null;
      if (open.some(l => linkCost(l, q, linkEffect(l)))) continue;
      const left = open.find(l => l.p.key != null && l.p.key === q.key && onField(q.from) && !onField(q.to) &&
        ['Spell', 'Trap'].includes(l.p.record?.card_type) && ONE_SHOT.test(l.p.record.type));
      const fitting = specialSummon(q.play) && placedAsSpell(plays, i) ? [] : open.filter(l => linkFits(l, q, linkEffect(l)));
      if (fitting.length === 1) fitting[0].state = 'resolved';
      else if (left && !fitting.length) left.state = 'left';
      // A move no link explains: the chain is over, or resolves where this reading cannot follow. Its open links are no longer
      // shown as open (nor numbered on the cards); nothing is said about how they ended. Two links fitting one move: neither is claimed.
      else if (!fitting.length) for (const l of open) l.state = 'unknown';
      ended = true;
      if (!links.some(l => !l.state)) links = [];
    }
    return { links, byPlay };
  }
  // Names known in a hand (added, returned, revealed on public lines): one known copy goes each time a card of that name is seen
  // leaving the hand (Set, activated, Summoned, discarded, sent anywhere). A card that leaves unseen (a Set from the hand, as the
  // opponent or a spectator sees it: the face-down card is not theirs to see, so its entry has no name) takes nothing away, and every name known before it may be
  // that card ("?"). Once that Set card shows its face where it lies (activated, flipped, sent on face-up), it is matched: one known
  // copy of its name, known before it was Set, goes. Only names this viewer was shown count (a replay's open hands do not).
  const FIELD_SPOT = /^(?:[MS]\d|Field|EMZ\d?)$/;
  const fieldSpot = (who, zone) => who && FIELD_SPOT.test(zone) ? `${who}|${zone}` : '';
  function showed(state, plays, now) {
    const out = [];
    for (const side of state.watching ? ['me', 'opp'] : ['opp']) {
      const p = state[side], hand = list(p?.hand);
      if (!hand.length) continue;
      const held = [], unseen = [], spots = new Map();
      // Spend the newest eligible count first, preserving earlier evidence for Sets whose faces may be shown later.
      const take = (name, before = Infinity) => { const at = held.findLastIndex(h => h.name === name && h.at < before); if (at >= 0) held.splice(at, 1); };
      plays.forEach((q, i) => {
        if (q.mark || q.game !== now.game) return;
        const name = q.pub && q.name ? q.name : '', mineFrom = q.fromWho === side, mineTo = q.toWho === side;
        const into = q.to === 'Hand' && mineTo && q.from !== 'Hand', outOf = q.from === 'Hand' && mineFrom && q.to !== 'Hand';
        // A card Set unseen from the hand, followed where it lies until its face is shown.
        const fromSpot = fieldSpot(q.fromWho, q.from), toSpot = fieldSpot(q.toWho, q.to), lying = spots.get(fromSpot);
        if (lying) {
          spots.delete(fromSpot);
          if (name) { lying.known = true; take(name, lying.at); }
          else if (!q.to || toSpot) spots.set(toSpot || fromSpot, lying);
        } else if (toSpot && !/^Attack/.test(q.play)) spots.delete(toSpot); // another card took its place (an attack's `to` is its target)
        if (into && name && q.play !== 'Draw card') held.push({ name, turn: q.turn, how: q.from === 'Deck' ? 'added' : 'returned', at: i });
        else if (q.play === 'Reveal' && q.from === 'Hand' && mineFrom && name) { if (!held.some(h => h.name === name)) held.push({ name, turn: q.turn, how: 'revealed', at: i }); }
        else if (outOf && name) take(name);
        else if (outOf) { const gone = { at: i, known: false }; unseen.push(gone); if (toSpot) spots.set(toSpot, gone); }
      });
      // A card of it that this viewer sees in the hand needs no note.
      const seen = hand.filter(c => c?.name).map(c => c.name);
      for (const name of seen) take(name);
      const blank = hand.length - seen.length;
      if (blank > 0) held.slice(-blank).forEach((h, i) => out.push({ key: `${side}|${i}|${h.name}`, side, name: h.name, turn: h.turn, how: h.how, ...(unseen.some(u => !u.known && u.at > h.at) ? { maybe: true } : {}) }));
    }
    return out;
  }
  const KINDS = ['Monster', 'Spell', 'Trap'];
  function deckRows(state) {
    const me = state.me, names = list(me?.list), none = { rows: [], unseen: 0 };
    if (state.watching || state.replay || !names.length) return none;
    const seen = new Map(), add = c => { if (c?.name && c.owner !== 'opp') seen.set(c.name, (seen.get(c.name) || 0) + 1); for (const m of list(c?.mats)) add(m); };
    for (const c of [...me.hand, ...me.monsters, ...me.spells, me.field, ...me.emz, ...me.grave, ...me.banished]) add(c);
    const o = state.opp;
    if (o) for (const c of [...o.monsters, ...o.spells, o.field, ...o.emz]) { if (c?.owner === 'me') add(c); else for (const m of list(c?.mats)) if (m?.owner === 'me') add(m); }
    const rows = new Map();
    for (const c of names) { const r = rows.get(c.name) || { key: c.name, name: c.name, kind: c.kind || '', total: 0 }; r.total++; rows.set(c.name, r); }
    let unseen = 0;
    for (const r of rows.values()) { r.left = Math.max(0, r.total - (seen.get(r.name) || 0)); unseen += r.left; }
    // The list must account for what is out of sight, else it is another list (siding): nothing is claimed.
    if (unseen !== Number(me.deck) + list(me.banished).filter(c => c && !c.name).length) return none;
    return { unseen, rows: [...rows.values()].sort((a, b) => !a.left - !b.left || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.name.localeCompare(b.name)) };
  }
  const total = p => (p ? list(p.hand).length + [...list(p.monsters), ...list(p.spells), p.field, ...list(p.emz)].filter(Boolean).length : 0);
  // before / after: { cards, lp } of the turn player, or null.
  function recap(plays, { turn, game = 0, user }, before = null, after = null) {
    const own = plays.filter(p => !p.mark && p.turn === turn && p.game === game), mine = own.filter(p => p.user === user), used = own.filter(p => p.use?.user === user), guessed = used.filter(p => ['likely', 'derived'].includes(p.use.tier)).length;
    const summons = mine.filter(p => SUMMON.test(p.play)).length, added = mine.filter(p => /^To hand/.test(p.play) && p.from === 'Deck').length, many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const bits = [summons && many(summons, 'Summon'), used.length && `${many(used.length, 'effect')}${guessed ? ` (${guessed} ≈)` : ''}`, added && `${added} added`, before && after && before.cards !== after.cards && `cards ${before.cards} → ${after.cards}`, before && after && before.lp !== after.lp && `LP ${before.lp} → ${after.lp}`].filter(Boolean);
    return { turn, user, summons, effects: used.length, guessed, added, bits, text: [`T${turn} ${user}`, ...bits].join(' · '), list: used.map(p => ({ name: p.use.name, n: p.use.n, part: p.use.part, tier: p.use.tier })) };
  }
  const placeOf = card => {
    const zone = String(card?.zone || '').split('-')[1] || '';
    return /^(?:m\d|ll|lr)$/.test(zone) ? 'field' : /^(?:s\d|f)$/.test(zone) ? (card.record?.pendulum && card.record.card_type === 'Monster' ? 'pendulum' : 'field') : { grave: 'gy', banished: 'banished', hand: 'hand', extra: 'extra', deck: 'deck' }[zone] || '';
  };
  // The tag of each numbered effect of a card read in the panel: n -> text.
  function tags(card, state, plays, now) {
    const s = split(card?.record), out = new Map();
    if (!s || !card.name || !plays) return out;
    const user = state[card.player]?.name, led = ledger(plays, now), place = placeOf(card);
    for (const e of s.effects) {
      const gone = isSpent(led, user, card.name, card.key, e), last = gone && plays.findLast(p =>
        p.game === now.game && p.use?.tier === 'declared' && p.use.user === user && p.use.name === card.name &&
        p.use.n === e.n && (e.opt.kind !== 'soft' || p.use.key === card.key));
      const activation = e.kind === 'activation' && place === 'field' && card.faceUp !== false;
      out.set(e.n, last ? `used T${last.turn}${e.opt.kind === 'soft' ? ' by this copy' : ''}` : gone ? 'used' : !e.activated ? e.kind : activation || place && !e.locations.includes(place) && !(e.kind === 'activation' && place === 'hand') ? 'not here' : uncertain(led, user, card.name, card.key, e) ? 'spent?' : 'open');
    }
    return out;
  }

  // Everything at once: sections in their order, each with rows { key, sig, … }; a section without rows is left out.
  const PLACE = { field: '', hand: 'hand', set: 'Set', gy: 'GY', banished: 'banished' };
  const CHAIN_STATE = { resolved: 'resolved', left: 'left the field', unknown: 'outcome not shown' };
  function nowOf(state, plays) { return { turn: Number(state.turn?.n) || 0, turnUser: state.turn?.name || '', game: plays?.length ? plays.at(-1).game : 0 }; }
  function derive(state, { plays = null, arrivals = new Map() } = {}) {
    if (!state?.me) return [];
    const now = nowOf(state, plays), out = [], sideOf = user => (user === state.me.name ? 'me' : user === state.opp?.name ? 'opp' : '');
    const who = side => (side === 'both' ? 'both' : state.watching ? state[side]?.name || '' : side === 'me' ? 'you' : 'opp');
    // The cards a row is about: by the copy where it is known, else every visible card of that name on that side.
    const cardsOf = (keys, name, side) => { const known = keys.filter(k => k != null); if (known.length || !state[side]) return known; const p = state[side], found = []; for (const c of [...list(p.monsters), ...list(p.emz), ...list(p.spells), p.field, ...list(p.grave), ...list(p.banished)]) if (c?.key != null && c.name === name) found.push(c.key); return found; };
    const put = (id, title, rows, note = '') => { if (rows.length) out.push({ id, title, note, rows }); };
    // The log must have reached the turn the board shows.
    if (plays && (!plays.length || plays.at(-1).turn === now.turn)) {
      put('chain', 'Chain', chain(plays, now).map(r => ({ key: r.key, side: sideOf(r.user), lead: String(r.link), name: r.name, chips: [chip(r)], tail: [who(sideOf(r.user)), CHAIN_STATE[r.state]].filter(Boolean).join(' · '), cardKeys: cardsOf([r.cardKey], r.name, sideOf(r.user)) })), 'as declared');
      put('turn', 'This turn', thisTurn(plays, now).sort((a, b) => (a.user !== now.turnUser) - (b.user !== now.turnUser)).map(r => ({ key: r.key, side: sideOf(r.user), name: r.name, chips: r.uses.map(u => chip(u, true)), who: who(sideOf(r.user)), cardKeys: cardsOf(r.cardKeys, r.name, sideOf(r.user)) })));
      put('linger', 'Lingering', lingering(plays, now, { ambiguous: true }).map(r => {
        const side = r.bound === 'both' ? 'both' : (r.bound === 'other') === (sideOf(r.user) === 'me') ? 'opp' : 'me';
        return { key: r.key, side, name: r.name, chips: r.n == null ? [] : [chip({ ...r, tier: 'derived' })], tail: r.ambiguous ? r.label + ' · uncertain: Set from the hand and turned face-up the same turn, maybe meant from the hand' : r.pending ? r.label + ' · once it resolves' : r.uncertain ? r.label + ' · uncertain' : r.label, quote: r.text, bound: who(side), title: r.whole, cardKeys: cardsOf([r.cardKey], r.name, sideOf(r.user)) };
      }).concat(riders(plays, now).map(r => {
        // The side that holds the card now (a control change keeps its riders), else the side that summoned it.
        const side = ['me', 'opp'].find(x => [...list(state[x]?.monsters), ...list(state[x]?.emz), ...list(state[x]?.spells)].some(c => c?.key != null && c.key === r.cardKey)) || sideOf(r.user);
        return { key: r.key, side, name: r.name, chips: [], tail: `by ${r.source} ${circled(r.n)} · while on the field${r.uncertain ? ' · uncertain' : ''}`, quote: r.facts.join(' · '), bound: who(side), title: r.whole, cardKeys: [r.cardKey] };
      })));
      put('open', 'Still open here', openRows(state, plays, now, arrivals).map(r => ({
        key: r.key, side: r.side, name: r.name, chips: r.open.map(e => chip({ ...e, tier: 'open', record: r.record })),
        count: r.cardKeys.length, tail: r.summon ? 'Normal Summon / Set' : PLACE[r.place], who: who(r.side),
        cardKeys: r.cardKeys, needs: r.cardKeys
      })));
    }
    const deck = deckRows(state);
    put('deck', 'Your Deck', deck.rows.map(r => ({ key: r.key, name: r.name, pips: [r.left, r.total], kind: r.kind, cardKeys: [] })), `${deck.unseen} unseen`);
    if (plays) put('showed', state.watching ? 'Showed' : 'Opponent showed', showed(state, plays, now).map(r => ({ key: r.key, side: r.side, name: r.name, chips: [], tail: `${r.maybe ? '? ' : ''}in hand · ${r.how} T${r.turn}`, cardKeys: [] })));
    for (const s of out) for (const r of s.rows) r.sig = JSON.stringify([r.side, r.lead, r.name, r.chips, r.count, r.tail, r.who, r.quote, r.bound, r.title, r.pips, r.kind, r.cardKeys]);
    return out;
  }
  function chip(u, used = false) {
    const e = u.n != null ? effectOf(u.record, u.n) : null;
    const open = u.tier === 'open', kind = (used || open) && optOf(e, u.part)?.kind;
    // Plain sentences for the tooltip: players know "once per turn", not soft / hard.
    const scope = open ? { soft: 'Once per turn for each copy: this copy can still use it this turn', hard: 'Once per turn by name: once used, no copy can use it again this turn', duel: 'Once per Duel: once used, it can’t be used again this Duel' }[kind] :
      kind === 'soft' ? 'Used by this copy: this copy can’t use it again this turn' : kind === 'hard' ? 'Used: once per turn by name, no copy can use it again this turn' : kind === 'duel' ? 'Used: once per Duel, it can’t be used again this Duel' : '';
    return { n: u.n ?? null, part: u.part || '', tier: u.tier, soft: kind === 'soft', maybeSpent: !!(used && kind && u.tier !== 'declared'),
      limit: open && ['hard', 'duel'].includes(kind) ? kind : '',
      count: u.count || 1, fix: u.fix || '', title: [used && kind && u.tier !== 'declared' ? 'Possibly spent' : scope, e ? e.text.replace(/\s+/g, ' ').slice(0, 400) : '', u.why ? `${['likely', 'derived'].includes(u.tier) ? '≈ ' : ''}${u.why}` : ''].filter(Boolean).join('\n') };
  }
  // Where each visible card arrived and when, from one state to the next; a jump (replay, new game) forgets it.
  function track(arrivals, state, last) {
    const turn = Number(state.turn?.n) || 0, seen = new Set();
    const jump = !last || state.duel !== last.duel || state.game !== last.game || turn < last.turn || turn > last.turn + 1 || state.replay && state.pos < last.pos;
    if (jump) arrivals.clear();
    for (const side of ['me', 'opp']) for (const [place, cards] of [['gy', state[side]?.grave], ['banished', state[side]?.banished]]) for (const c of list(cards)) {
      if (c?.key == null) continue;
      seen.add(c.key);
      if (arrivals.get(c.key)?.place !== place) arrivals.set(c.key, { place, turn: jump ? null : turn });
    }
    for (const key of arrivals.keys()) if (!seen.has(key)) arrivals.delete(key);
    return { duel: state.duel, game: state.game, turn, pos: state.pos };
  }
  const eachCard = function* (s) { for (const p of [s?.me, s?.opp]) if (p) for (const c of [...list(p.monsters), ...list(p.emz), ...list(p.spells), p.field, ...list(p.hand), ...list(p.grave), ...list(p.banished), ...list(p.extraUp)]) if (c) yield c; };
  function replayHintPlays(state, entries) {
    const records = new Map([...eachCard(state)].filter(c => c.name).map(c => [c.name, c.record]));
    return entries && timeline(entries.filter(e => e.pos <= state.pos).map(e =>
      e.type === 'play' ? { ...e, g: null, fx: '' } : e), { replay: true, guess: false, records });
  }
  const logic = { split, timeline, readFx, clauses, lingering, riders, monsterLock, lockedFor, activationSource, thisTurn, openRows, responseHint, responsePosition, replayHintPlays, chain, showed, deckRows, recap, tags, derive, track, ledger, nowOf, circled, total };
  if (typeof module === 'object' && module.exports) module.exports = logic;
  if (!root.document || root.DBLiteWatch) return;

  // ---------- Drawing: one sheet in the left column (or a tab of the log, or a drawer), rows patched in place ----------
  const doc = root.document, KEY = 'dblite-watch', LEVELS = ['off', 'marks', 'sheet'], MAX = 6;
  const load = (key, or) => { try { return localStorage.getItem(key) ?? or; } catch { return or; } }, keep = (key, v) => { try { localStorage.setItem(key, v); } catch {} };
  const warn = error => { try { console.warn('Spellspeed watcher:', error); } catch {} };
  const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const safe = v => String(v).replace(/["\\]/g, '');
  const adviceKey = () => `${KEY}-advice:${root.username || ''}`;
  const advice = () => load(adviceKey(), 'off') === 'on';
  let level = LEVELS.includes(load(KEY)) ? load(KEY) : 'marks';
  let soloSheet = false, openSoloTab = false, soloHidden = false;
  const solo = () => !!state?.solo && !state.watching && !state.replay;
  const hasSheet = () => (level === 'sheet' && !(soloHidden && solo())) || soloSheet && solo();
  let folded = new Set(String(load(`${KEY}-folded`, '')).split(',').filter(Boolean)), whole = new Set(), drawer = false;
  let seenId = null, state = null, plays = null, arrivals = new Map(), last = null, records = new Map(), said = [], fixes = new Map(), turns = new Map(), sections = [], drawn = false;
  let ui = null, view = null, style = null, logTimer = 0, seenLog = null, seenPanel = null, fixing = '', pointed = [];

  const CSS = `
.od-w{--w-page:#0f1426;--w-panel:#1a2240;--w-line:#2e3960;--w-ink:#f2f5fb;--w-dim:#8693b4;--w-accent:#ffbe3d;--w-me:#ffbe3d;--w-opp:#f2604e;box-sizing:border-box;display:flex;flex-direction:column;flex:1 1 0;min-height:0;min-width:0;contain:strict;color:var(--w-ink);font:13px/22px Bahnschrift,"DIN Alternate","Segoe UI",system-ui,sans-serif;font-variant-numeric:tabular-nums}
.od-w *{box-sizing:border-box}.od-w[hidden],.od-w [hidden]{display:none!important}
.dblite-own[data-watch] .od-w{--w-me:#6cb8ff;--w-opp:#ff7b69}
.od-w button{margin:0;padding:0;border:0;background:none;box-shadow:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.od-w button:focus-visible{outline:1.5px solid var(--w-accent);outline-offset:-1.5px}
.od-w-head{flex:none;display:flex;align-items:center;gap:8px;height:26px;border-bottom:1px solid var(--w-line);color:var(--w-dim);font-size:12px}
.od-w-head label{display:flex;align-items:center;gap:3px;cursor:pointer}.od-w-head input{margin:0;accent-color:var(--w-accent)}
.od-w-head b{color:var(--w-ink);font-weight:600;font-size:13px}.od-w-head .od-w-beta{flex:none;font-style:normal;font-size:9px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;line-height:1;padding:2px 4px;border:1px solid var(--w-line);border-radius:3px;color:var(--w-dim)}.od-w-head span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.od-w-advice{position:relative;flex:none;color:var(--w-accent)}
.od-w-advice-block{flex:none}.od-w-advice-block>h3{margin:0;color:var(--w-dim);font:inherit;font-size:12px}
.od-w-advice summary{cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;list-style:none}
.od-w-advice summary::-webkit-details-marker{display:none}
.od-w-advice div{position:absolute;z-index:2;width:100%;padding:4px 6px;background:var(--w-panel);color:var(--w-ink);border:1px solid var(--w-accent);line-height:1.3}
.od-w .od-w-x{flex:none;padding:0 4px;font-size:18px;line-height:1;color:var(--w-dim)}.od-w .od-w-x:hover{color:var(--w-ink)}

.od-w-body{flex:1;min-height:0;overflow:hidden auto;overscroll-behavior:contain;scrollbar-width:thin;touch-action:pan-y;padding:2px 2px 6px 0}
.od-w-s+.od-w-s{margin-top:7px}
.od-w .od-w-h{display:flex;width:100%;align-items:baseline;gap:6px;height:22px;color:var(--w-dim);font-size:12px;font-variant-caps:all-small-caps;letter-spacing:.07em}
.od-w-h i{flex:1;font-style:normal;font-variant-caps:normal;letter-spacing:0;font-size:11px;opacity:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.od-w-h em{font-style:normal;font-size:11px;opacity:1}.od-w .od-w-h:hover{color:var(--w-ink)}
.od-w-r{position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:8px;align-items:center;min-height:22px;padding:0 2px 0 8px;border-radius:2px;cursor:default}
.od-w-r::before{content:"";position:absolute;left:0;top:3px;bottom:3px;width:2px;background:var(--w-side,transparent);opacity:.55}
.od-w-r[data-side=me]{--w-side:var(--w-me)}.od-w-r[data-side=opp]{--w-side:var(--w-opp)}.od-w-r[data-side=both]{--w-side:linear-gradient(var(--w-me) 50%,var(--w-opp) 50%)}
.od-w-r[data-keys]{cursor:pointer}.od-w-r[data-keys]:hover,.od-w-r.od-w-at{background:#ffffff0d}.od-w-r.od-w-at::before{opacity:1;top:0;bottom:0}
.od-w-n{display:flex;align-items:center;gap:5px;min-width:0}.od-w-n>b{font-weight:400;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.od-w-n>i{flex:none;font-style:normal;color:var(--w-dim);font-size:11px}
.od-w-lead{flex:none;min-width:16px;height:16px;border:1px solid var(--w-line);border-radius:2px;text-align:center;font-size:11px;line-height:14px;color:var(--w-dim)}
.od-w-t{display:flex;align-items:center;justify-content:flex-end;gap:4px;color:var(--w-dim);font-size:11px;white-space:nowrap}.od-w-t>span+.od-w-c{margin-left:3px}
.od-w-r[data-first]:not(:first-child){margin-top:4px}
.od-w-q{grid-column:1/-1;margin:-3px 0 3px;color:#c3cce0;font-size:12px;line-height:16px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
.od-w .od-w-c{flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:16px;height:16px;padding:0 4px;border-radius:8px;border:1px solid transparent;font:700 11px/14px "Segoe UI",system-ui,sans-serif;color:#080c18;background:var(--fx)}
.od-w .od-w-c[data-tier=sure]{box-shadow:0 1px 0 1px #0f1426,0 2px 0 1px var(--fx)}
.od-w .od-w-c:is([data-tier=likely],[data-tier=derived],[data-tier=open]){background:none;color:var(--fx);border-color:var(--fx)}.od-w .od-w-c[data-tier=likely]{opacity:.7}
.od-w .od-w-c:is([data-tier=derived],[data-tier=open]){border-style:dotted}
.od-w .od-w-c.od-w-soft,.dblite-own .od-used b[title*=" by this copy:"]{background:transparent;color:var(--fx);border-width:1px;border-style:dashed;border-color:var(--fx);box-shadow:none}
.od-w .od-w-c[data-tier=unknown]{background:none;color:var(--w-dim);font:400 11px/14px Bahnschrift,"Segoe UI",system-ui,sans-serif;padding:0}
.od-w .od-w-c[data-approx]{position:relative;margin-left:8px}.od-w .od-w-c[data-approx]::before{content:"≈";position:absolute;right:calc(100% + 1px);top:-1px;font-size:12px;color:var(--w-dim);font-weight:400}
.od-w .od-w-c[data-fix]{cursor:pointer}.od-w .od-w-c[data-fix]:hover{outline:1px solid var(--w-ink);outline-offset:1px}
.od-w-p{display:inline-flex;gap:3px;align-items:center}.od-w-p i{width:6px;height:6px;border-radius:50%;box-sizing:border-box;border:1.5px solid var(--w-dim)}.od-w-p i.on{border:0;background:var(--w-ink)}
.od-w-r[data-kind]{--w-side:#c98f4a}.od-w-r[data-kind=Spell]{--w-side:#2fa08c}.od-w-r[data-kind=Trap]{--w-side:#b85c9a}.od-w-r[data-left="0"] .od-w-n>b{color:var(--w-dim)}
.od-w .od-w-more{display:block;width:100%;padding-left:8px;height:20px;line-height:20px;color:var(--w-dim);font-size:12px}.od-w .od-w-more:hover{color:var(--w-ink)}
.od-w-fix{grid-column:1/-1;display:flex;flex-direction:column;margin:2px 0 4px;border-left:1px solid var(--w-line);padding-left:6px}.od-w .od-w-fix button{height:20px;line-height:20px;font-size:12px;color:#c3cce0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.od-w .od-w-fix button:hover{color:var(--w-ink);background:#ffffff0d}.od-w-fix b{color:var(--fx);margin-right:5px}
.od-w-foot{flex:none;height:20px;line-height:20px;border-top:1px solid var(--w-line);color:var(--w-dim);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.od-w-none{padding:8px;color:var(--w-dim);font-size:12px}
.od-w-new{animation:od-w-in .16s ease-out}.od-w-new::before{animation:od-w-bar 1.2s linear}@keyframes od-w-in{from{opacity:0}}@keyframes od-w-bar{0%,80%{opacity:1}}
@media (prefers-reduced-motion:reduce){.od-w-new,.od-w-new::before{animation:none}}
.dblite-own[data-mode=wide] .od-left>.od-w{zoom:var(--ui,1)}
.od-left.od-w-on>.od-insp{flex:1 1 0;min-height:0}
.od-left.od-w-on>.od-w{flex:0 0 42%;min-height:140px}
.od-log>.od-w{display:none}.od-log.od-w-tab>.od-w{display:flex}.od-log.od-w-tab>:is(.od-log-body,.od-talk,.od-typing,form.od-chat){display:none!important}.od-log.od-w-tab .od-tab:not([data-od-w]){color:#8693b4;box-shadow:none}.od-log.od-w-tab .od-tab[data-od-w]{color:#ffbe3d;box-shadow:inset 0 -1px 0 #ffbe3d}
.dblite-own>.od-w{position:fixed;left:0;top:0;bottom:0;z-index:39;padding:6px 8px;background:#0f1426f2;border-right:1px solid var(--w-line);contain:layout paint style}.dblite-own.peek>.od-w{opacity:.12;pointer-events:none}
.od-w-br{position:absolute;inset:-1px;z-index:6;pointer-events:none;--c:var(--od-w-mark,#f2f5fb);background:linear-gradient(var(--c),var(--c)) 0 0/18% 1.5px,linear-gradient(var(--c),var(--c)) 0 0/1.5px 13%,linear-gradient(var(--c),var(--c)) 100% 0/18% 1.5px,linear-gradient(var(--c),var(--c)) 100% 0/1.5px 13%,linear-gradient(var(--c),var(--c)) 0 100%/18% 1.5px,linear-gradient(var(--c),var(--c)) 0 100%/1.5px 13%,linear-gradient(var(--c),var(--c)) 100% 100%/18% 1.5px,linear-gradient(var(--c),var(--c)) 100% 100%/1.5px 13%;background-repeat:no-repeat}
.od-fxtext .dblite-fx-effect[data-od-w]{display:flow-root}
.od-fxtext .dblite-fx-effect[data-od-w]::after{content:attr(data-od-w);float:right;margin:2px 0 0 8px;color:#94a0bf;font:400 11px/1.3 Bahnschrift,"Segoe UI",system-ui,sans-serif}
.od-fxtext .dblite-fx-effect[data-od-w^=used]::after{color:#ffcf6b}.od-fxtext .dblite-fx-effect[data-od-w="not here"]::after{opacity:.55}
`;

  const own = () => root.DBLiteOwnDuel, colourOf = n => root.SpellspeedEffectText?.colourOf?.(n) || '#ffcf6b';
  // A card this viewer still sees, when it is drawn: the state may be a moment old.
  function inSight(id) {
    const o = own();
    if (!o?.findCard || !o.canSee || id == null) return id != null;
    try { const card = o.findCard(id); return !!card && o.canSee(card); } catch { return false; }
  }
  const byId = id => { for (const c of eachCard(state)) if (c.id != null && String(c.id) === String(id)) return c; return null; };
  const idsOf = keys => { const out = []; if (keys.length) for (const c of eachCard(state)) if (c.key != null && keys.includes(String(c.key)) && c.id != null) out.push(c); return out; };

  // ----- What it is told -----
  function sync(next) {
    try {
      if ((soloSheet || soloHidden) && (!next?.solo || next.watching || next.replay || seenId && next.duel !== seenId.duel)) {
        soloHidden = soloSheet = openSoloTab = drawer = false;
      }
      // A hidden board keeps no rows: the next board may carry no duel number to tell it apart (Solo, replays) (audit-b #2).
      if (!next) { state = null; plays = null; view = null; clearPoint(); hide(); blank(); drawn = false; return; }
      // The last duel and game are kept across a hidden board (sync(null)): a new duel after it clears what belonged to the
      // old one (its turn summaries carried over: Codex audit #4).
      if (seenId && (next.duel !== seenId.duel || next.game !== seenId.game)) { fixes.clear(); said = []; turns.clear(); whole.clear(); if (next.duel !== seenId.duel) records.clear(); drawn = false; blank(); }
      seenId = { duel: next.duel, game: next.game };
      last = track(arrivals, next, last);
      state = next;
      for (const c of eachCard(next)) if (c.record && c.name) records.set(c.name, c.record);
      const t = `${next.game}|${next.turn?.n}`, who = next.turn?.name === next.opp?.name ? next.opp : next.me, mark = { cards: total(who), lp: who?.lp };
      const seen = turns.get(t);
      if (seen) seen.after = mark; else turns.set(t, { user: who?.name || '', before: mark, after: mark });
      refresh();
    } catch (error) { warn(error); }
  }
  function readPlays(forHint = false) {
    const given = typeof state.plays === 'function' ? state.plays() : state.plays, entries = Array.isArray(given) ? given : state.replay ? null : own()?.entries?.() || null;
    // A replay log can annotate an earlier play using a later resolution. Read its bare
    // prefix and current visible prints for advice, including after seeking backwards.
    if (forHint && state.replay) return replayHintPlays(state, entries);
    return entries && timeline(entries, { records, said, fixes, seen: new Set([...eachCard(state)].map(c => c.name).filter(Boolean)), guess: forHint || state.guess !== false, replay: !!state.replay });
  }
  function refresh() {
    if (!state || !hasSheet()) { if (!state || ui) hide(); marks(); return; }
    marks();
    if (!mount()) return;
    if (warm()) { clearAdvice(); return; }
    plays = readPlays();
    if (ui.hidden) { clearAdvice(); ui.dirty = true; tagPanel(); return; }
    paint();
  }
  // Many cards whose text was never read (the first board, a jump): read in short slices first, then drawn.
  let warming = 0;
  function warm() {
    if (warming) return true;
    const todo = [...new Map([...eachCard(state)].filter(c => c.record && !isRead(c.record)).map(c => [c.name, c.record])).values()];
    if (todo.length < 4) return false;
    const slice = () => {
      warming = 0;
      const until = performance.now() + 1.5;
      while (todo.length && performance.now() < until) split(todo.pop());
      if (!state || !hasSheet()) return;
      if (todo.length) warming = later(slice); else refresh();
    };
    warming = later(slice);
    return true;
  }
  const later = run => setTimeout(run, 8) || 1;
  // The state was derived from what the viewer sees; each row that names a card where it lies is checked again now.
  function paint() {
    ui.dirty = false;
    if (advice()) {
      try { drawAdvice(); } catch (error) { clearAdvice(); warn(error); }
    } else clearAdvice();
    sections = derive(state, { plays, arrivals });
    for (const s of sections) s.rows = s.rows.filter(r => !r.needs || idsOf(r.needs.map(String)).some(c => inSight(c.id)));
    sections = sections.filter(s => s.rows.length);
    draw(); tagPanel();
    drawn = true;
  }

  // ----- Its place -----
  // Whether the Watcher is on screen where its button opens it: the drawer of the DuelingBook look, the left column, or the log's tab.
  function isOpen() {
    if (!hasSheet()) return false;
    if (!ui?.place) return level === 'sheet' && !soloHidden && !!doc.querySelector('.dblite-own[data-mode="wide"]:not([data-layout="db"])');
    if (ui.place === 'drawer') return drawer && !ui.node.hidden;
    if (ui.place === 'log') return !!ui.tab.closest('.od-log')?.classList.contains('od-w-tab');
    return !ui.node.hidden;
  }
  let openedLog = false;
  function openSolo() {
    if (!solo() && (!root.solo || root.replay)) return;
    const board = doc.querySelector('.dblite-own');
    if (!board) return;
    if (isOpen()) {
      soloHidden = level === 'sheet' && ui.place !== 'log' && ui.place !== 'drawer';
      soloSheet = openSoloTab = false;
      if (ui.place === 'drawer') { setDrawer(false); return; }
      ui.tab.closest('.od-log')?.classList.remove('od-w-tab');
      if (openedLog) { board.classList.remove('log-open'); openedLog = false; }
      refresh();
      own()?.redraw?.(true);
      return;
    }
    soloHidden = false; soloSheet = true;
    if (board.dataset.layout === 'db') { setDrawer(true); return; }
    if (board.dataset.mode !== 'wide') {
      openSoloTab = true;
      if (board.dataset.mode === 'phone' && !board.classList.contains('log-open')) { board.classList.add('log-open'); openedLog = true; }
    }
    refresh();
    own()?.redraw?.(true);
  }
  function setDrawer(on = !drawer) {
    const changed = drawer !== !!on;
    drawer = !!on;
    if (changed && doc.querySelector('.dblite-own[data-layout=db]')) own()?.redraw?.(true);
    refresh();
    return drawer;
  }
  function marks() {
    const r = doc.querySelector('.dblite-own');
    if (!r) return;
    if ((level !== 'off' || hasSheet()) && !style) { style = el('style'); style.id = 'dblite-watch-style'; style.textContent = CSS; doc.head.append(style); }
    if (r.classList.contains('od-w-off') !== (level === 'off')) r.classList.toggle('od-w-off', level === 'off');
  }
  function mount() {
    const r = doc.querySelector('.dblite-own');
    if (!r) return false;
    if (!ui) build();
    if (view !== r) { view = r; listen(r); }
    const place = r.dataset.layout === 'db' ? 'drawer' : r.dataset.mode === 'wide' ? 'left' : 'log', left = r.querySelector('.od-left'), log = r.querySelector('.od-log');
    const host = place === 'left' ? left : place === 'log' ? log : r;
    if (!host) return false;
    if (ui.place !== place || ui.node.parentNode !== host) {
      ui.place = place;
      if (place === 'left') host.insertBefore(ui.node, host.querySelector(':scope>.od-turn')); else if (place === 'log') host.insertBefore(ui.node, host.querySelector(':scope>.od-log-body')); else host.append(ui.node);
    }
    if (left && left.classList.contains('od-w-on') !== (place === 'left')) left.classList.toggle('od-w-on', place === 'left');
    tab(place === 'log' ? log : null);
    if (openSoloTab && place === 'log') { log.classList.add('od-w-tab'); openSoloTab = false; }
    ui.hidden = place === 'drawer' && !drawer || place === 'log' && !log.classList.contains('od-w-tab');
    const off = place === 'drawer' && !drawer;
    if (ui.node.hidden !== off) ui.node.hidden = off;
    const canClose = place === 'drawer' || place === 'left' && soloSheet && level !== 'sheet';
    if (ui.close.hidden === canClose) ui.close.hidden = !canClose;
    if (ui.adviceSwitch.hidden === solo()) ui.adviceSwitch.hidden = !solo();
    if (solo()) ui.adviceInput.checked = advice();
    watchPanel(r); colours();
    return true;
  }
  const adviceLimit = () => root.innerWidth < 1100 ? 2 : 3;
  let lastLimit = adviceLimit();
  root.addEventListener('resize', () => {
    if (adviceLimit() === lastLimit) return;
    lastLimit = adviceLimit();
    if (ui?.place && !ui.hidden && advice()) refresh();
  });
  function drawAdvice() {
    const limit = adviceLimit(), prefix = state.replay || state.guess === false ? readPlays(true) : plays;
    const hint = responseHint(state, prefix), rows = [];
    if (hint?.sure === true && inSight(hint.id)) rows.push({
      text: `Respond: ${hint.n ? circled(hint.n) + ' ' : ''}${hint.name} — their ${hint.link == null ? 'activation' : 'link ' + hint.link} ${hint.reason}`, why: hint.evidence
    });
    for (const reminder of root.DBLiteReminders?.reminders(state, prefix) || []) {
      if (reminder.sure === true && (reminder.kind === 'delayed' || inSight(reminder.id))) rows.push(reminder);
      if (rows.length === limit) break;
    }
    if (rows.length < limit) {
      const forecast = root.DBLiteForecast?.forecast(state, prefix);
      if (forecast?.sure === true) rows.push(forecast);
    }
    const list = ui.adviceRows;
    while (list.children.length > rows.length) list.lastElementChild.remove();
    rows.forEach(({ text, why }, i) => {
      let row = list.children[i];
      if (!row) {
        row = el('details', 'od-w-advice');
        row.append(el('summary'), el('div')); list.append(row);
      }
      const [line, evidence] = row.children;
      if (line.textContent === text && line.title === why) return;
      row.open = false; setText(line, text); line.title = why; setText(evidence, why);
    });
    if (ui.adviceBlock.hidden !== !rows.length) ui.adviceBlock.hidden = !rows.length;
  }
  function clearAdvice() {
    if (!ui || ui.adviceBlock.hidden) return;
    ui.adviceRows.replaceChildren(); ui.adviceBlock.hidden = true;
  }
  function blank() {
    sections = [];
    if (!ui) return;
    clearAdvice(); ui.secs.clear(); ui.body.replaceChildren(ui.none); setText(ui.when, ''); ui.foot.hidden = true;
  }
  function hide() {
    if (!ui) return;
    clearAdvice(); ui.node.remove(); ui.place = '';
    const r = doc.querySelector('.dblite-own');
    r?.querySelector('.od-left')?.classList.remove('od-w-on');
    tab(null);
    for (const n of r?.querySelectorAll('[data-od-w].dblite-fx-effect') || []) delete n.dataset.odW;
    seenPanel?.disconnect(); seenPanel = null; seenLog?.disconnect(); seenLog = null;
  }
  // The fourth tab of the log, where there is no left column.
  function tab(log) {
    const head = log?.querySelector('.od-log-head'), old = ui?.tab;
    if (!head) { if (old) { old.closest('.od-log')?.classList.remove('od-w-tab'); old.remove(); } return; }
    if (old.parentNode !== head) head.insertBefore(old, head.querySelector('.od-log-close'));
  }
  function openTab(on) { const log = ui.tab.closest('.od-log'); if (!log) return; log.classList.toggle('od-w-tab', on); refresh(); }
  let coloursOf;
  function colours() {
    const look = root.DBLiteLooks?.current?.() || null, key = look ? JSON.stringify(look.colours) : '';
    if (coloursOf === key) return;
    coloursOf = key;
    for (const k of ['page', 'panel', 'line', 'ink', 'dim', 'accent', 'me', 'opp']) { if (look?.colours?.[k]) ui.node.style.setProperty(`--w-${k}`, look.colours[k]); else ui.node.style.removeProperty(`--w-${k}`); }
  }
  function build() {
    // The DuelingBook drawer has its own close button, as the card viewer does.
    const close = el('button', 'od-w-x', '×');
    close.type = 'button'; close.title = 'Close'; close.setAttribute('aria-label', 'Close the Watcher'); close.hidden = true;
    close.addEventListener('click', event => { event.stopPropagation(); soloSheet = false; setDrawer(false); own()?.redraw?.(true); });
    const node = el('div', 'od-w'), head = el('div', 'od-w-head'), when = el('span'), body = el('div', 'od-w-body'), foot = el('div', 'od-w-foot', '≈ likely · click a number to correct'), none = el('div', 'od-w-none', 'Nothing noted yet.'), tabBtn = el('button', 'od-tab', 'Watcher');
    node.setAttribute('role', 'complementary'); node.setAttribute('aria-label', 'Watcher');
    tabBtn.type = 'button'; tabBtn.dataset.odW = '';
    tabBtn.title = 'What both players could know';
    tabBtn.addEventListener('click', event => { event.stopPropagation(); openTab(!tabBtn.closest('.od-log').classList.contains('od-w-tab')); });
    const adviceBlock = el('section', 'od-w-advice-block'), adviceRows = el('div');
    adviceBlock.hidden = true; adviceBlock.append(el('h3', '', 'Advice'), adviceRows);
    const adviceSwitch = el('label'), adviceInput = el('input');
    adviceInput.type = 'checkbox'; adviceInput.setAttribute('aria-label', 'Watcher advice');
    adviceSwitch.title = 'Show responses, effect reminders and battle forecasts';
    adviceInput.addEventListener('change', () => root.DBLiteWatch.setAdvice(adviceInput.checked));
    adviceSwitch.append(adviceInput, 'Advice');
    head.append(el('b', '', 'Watcher'), el('i', 'od-w-beta', 'Beta'), when, adviceSwitch, close); node.append(head, adviceBlock, body, foot); // Beta badge: still improving (user, 2026-12-02)
    // The sheet's own clicks are not the board's.
    for (const type of ['click', 'dblclick', 'contextmenu', 'pointerdown', 'mousedown']) node.addEventListener(type, event => event.stopPropagation());
    body.addEventListener('pointerover', event => point(event.target.closest?.('.od-w-r')));
    body.addEventListener('pointerleave', clearPoint);
    body.addEventListener('click', onClick);
    ui = { node, head, when, close, adviceSwitch, adviceInput, adviceBlock, adviceRows, body, foot, none, tab: tabBtn, place: '', hidden: false, dirty: true, secs: new Map() };
  }

  // ----- Reading a card: the card overview stays at the top of the left column and the sheet below it; nothing swaps (player,
  // 2026-11-26: the sheet appearing and going as cards were read was annoying). Rows of the card under the pointer are marked. -----
  const READ = '.od-card[data-card-id],.od-log .od-e.play,.od-insp,.od-viewer,.od-arc';
  function listen(r) {
    if (r.dataset.odW) return;
    r.dataset.odW = '1';
    r.addEventListener('pointerover', event => {
      if (!hasSheet() || !ui?.place || event.buttons) return;
      const at = event.target.closest?.(READ);
      rowsOf(at?.dataset?.cardId);
    });
    r.addEventListener('pointerleave', () => rowsOf(null));
    // Another tab of the log closes ours.
    r.addEventListener('click', event => { const t = event.target.closest?.('.od-tab[data-filter]'); if (t && ui?.tab.closest('.od-log.od-w-tab')) openTab(false); }, true);
  }
  function watchPanel(r) {
    const insp = r.querySelector('.od-insp'), listNode = r.querySelector('.od-log-list');
    if (!seenPanel && insp && root.MutationObserver) {
      seenPanel = new root.MutationObserver(() => { if (!hasSheet() || !state) return; tagPanel(); });
      seenPanel.observe(insp, { childList: true });
    }
    // A declaration moves no card, so the board is not told again: the log's new line (or the guess under it) is.
    if (!seenLog && listNode && root.MutationObserver) {
      seenLog = new root.MutationObserver(() => { clearTimeout(logTimer); logTimer = setTimeout(() => { try { if (state && !state.replay) refresh(); } catch (error) { warn(error); } }, 160); });
      seenLog.observe(listNode, { childList: true, subtree: true });
    }
  }
  // Each numbered effect of the card that is read: used T3, open, not here, continuous.
  function tagPanel() {
    if (!view || !hasSheet() || !state) return;
    for (const box of view.querySelectorAll('.od-insp .od-fxtext[data-card-id]')) {
      const card = byId(box.dataset.cardId), known = card?.record && plays && inSight(card.id) ? tags(card, state, plays, nowOf(state, plays)) : null;
      for (const node of box.querySelectorAll('.dblite-fx-effect[data-n]')) {
        const at = CIRCLED.indexOf(node.dataset.n), text = known?.get(at >= 0 ? at + 1 : Number(node.dataset.n) || 0) || '';
        if ((node.dataset.odW || '') === text) continue;
        if (text) node.dataset.odW = text; else delete node.dataset.odW;
      }
    }
  }

  // ----- Rows, keyed and patched -----
  const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  function order(parent, nodes) { let at = parent.firstChild; for (const n of nodes) { if (n === at) at = at.nextSibling; else parent.insertBefore(n, at); } while (at) { const gone = at; at = at.nextSibling; gone.remove(); } }
  function draw() {
    const t = state.turn || {};
    setText(ui.when, [t.n ? `T${t.n}` : '', t.name && (state.watching ? t.name : t.mine ? 'you' : 'opp'), PHASES[t.phase] || t.phase || ''].filter(Boolean).join(' · '));
    const nodes = [];
    for (const s of sections) {
      let sec = ui.secs.get(s.id);
      if (!sec) {
        sec = { node: el('section', 'od-w-s'), head: el('button', 'od-w-h'), title: el('span'), note: el('i'), count: el('em'), rows: el('div', 'od-w-rows'), more: el('button', 'od-w-more'), map: new Map() };
        sec.node.dataset.s = s.id; sec.head.type = sec.more.type = 'button'; sec.head.append(sec.title, sec.note, sec.count); sec.node.append(sec.head, sec.rows, sec.more);
        sec.head.addEventListener('click', () => { if (folded.has(s.id)) folded.delete(s.id); else folded.add(s.id); keep(`${KEY}-folded`, [...folded].join(',')); draw(); });
        sec.more.addEventListener('click', () => { if (whole.has(s.id)) whole.delete(s.id); else whole.add(s.id); draw(); });
        ui.secs.set(s.id, sec);
      }
      const shut = folded.has(s.id), all = whole.has(s.id) || s.rows.length === MAX + 1, count = {}, shown = all ? s.rows : s.rows.filter((r, i) => (s.id === 'turn' ? (count[r.side] = (count[r.side] || 0) + 1) <= MAX : i < MAX)), rows = shut ? [] : shown, left = s.rows.length - shown.length;
      setText(sec.title, s.title); setText(sec.note, s.note); setText(sec.count, shut ? String(s.rows.length) : '');
      const ex = shut ? 'false' : 'true';
      if (sec.head.getAttribute('aria-expanded') !== ex) sec.head.setAttribute('aria-expanded', ex);
      const keep2 = new Set();
      order(sec.rows, rows.map((r, i) => { keep2.add(r.key); return rowNode(sec, r, r.who && (i === 0 || rows[i - 1].who !== r.who) ? r.who : ''); }));
      for (const key of sec.map.keys()) if (!keep2.has(key)) sec.map.delete(key);
      const more = !shut && (left > 0 || whole.has(s.id) && s.rows.length > MAX + 1);
      if (sec.more.hidden === more) sec.more.hidden = !more;
      if (more) setText(sec.more, left > 0 ? `+ ${left} more` : 'less');
      nodes.push(sec.node);
    }
    if (!nodes.length) nodes.push(ui.none);
    order(ui.body, nodes);
    // The foot's hint only while a guessed (≈) number is on the sheet (polish #25).
    const guess = sections.some(s => s.rows.some(r => r.chips?.some(c => ['likely', 'derived'].includes(c.tier))));
    if (ui.foot.hidden === guess) ui.foot.hidden = !guess;
  }
  function rowNode(sec, r, who = '') {
    let row = sec.map.get(r.key);
    const open = r.chips?.find(c => c.fix && `${sec.node.dataset.s}|${r.key}|${c.fix}` === fixing), sig = `${r.sig}|${who}${open ? `|${fixing}` : ''}`;
    if (row?.sig === sig) return row.node;
    const fresh = !row;
    if (!row) { row = { node: el('div', 'od-w-r') }; sec.map.set(r.key, row); if (drawn) { row.node.classList.add('od-w-new'); row.node.addEventListener('animationend', event => { if (event.animationName === 'od-w-bar') row.node.classList.remove('od-w-new'); }); } }
    row.sig = sig; row.keys = r.cardKeys.map(String);
    const node = row.node, name = el('div', 'od-w-n'), set = (k, v) => { if (v == null || v === '') delete node.dataset[k]; else node.dataset[k] = v; };
    set('side', r.side); set('kind', r.kind); set('keys', row.keys.join(' ')); set('left', r.pips ? String(r.pips[0]) : '');
    node.title = r.title || '';
    if (r.lead) name.append(el('span', 'od-w-lead', r.lead));
    name.append(el('b', '', r.name));
    if (r.count > 1) name.append(el('i', '', `×${r.count}`));
    const tail = el('span', 'od-w-t'), words = [r.tail, who].filter(Boolean).join(' · ');
    if (words) tail.append(el('span', '', words));
    if (r.pips) { tail.className = 'od-w-p'; tail.textContent = ''; for (let i = 0; i < r.pips[1]; i++) tail.append(el('i', i < r.pips[0] ? 'on' : '')); tail.title = `${r.pips[0]} of ${r.pips[1]} not seen`; }
    for (const c of r.chips || []) tail.append(chipNode(c, `${sec.node.dataset.s}|${r.key}|${c.fix}`));
    node.replaceChildren(name, tail);
    set('first', who && 'y');
    if (r.quote) node.append(el('div', 'od-w-q', `${r.bound}: ${r.quote}`));
    if (open) node.append(fixNode(open));
    if (fresh) node.od = row;
    return node;
  }
  // A chip's limit in players' words; a per-copy limit needs no tag (its chip is dashed, its tooltip says it).
  const LIMIT_TAG = { hard: '1/turn', duel: '1/duel' };
  function chipNode(c, at) {
    const fixable = !!c.fix && (['sure', 'likely', 'derived', 'unknown'].includes(c.tier) || c.fixed);
    const label = c.n == null ? 'an effect' : c.n === 0 ? 'Activate' : `${c.n >= 1 && c.n <= 20 ? String.fromCharCode(0x245f + c.n) : c.n}${c.part}`; // circled, as on the cards' own text: "② 1/turn" reads apart
    const node = el(fixable ? 'button' : 'span', 'od-w-c', `${label}${c.tier === 'uncertain' || c.maybeSpent ? '?' : ''}${LIMIT_TAG[c.limit] ? ` ${LIMIT_TAG[c.limit]}` : ''}${c.count > 1 ? ` ×${c.count}` : ''}`);
    node.dataset.tier = c.tier;
    if (c.soft) node.classList.add('od-w-soft');
    if (c.n != null && (c.tier === 'likely' || c.tier === 'derived' && c.fix)) node.dataset.approx = '';
    if (c.n) node.style.setProperty('--fx', colourOf(c.n));
    if (c.title) node.title = c.title;
    if (fixable) { node.type = 'button'; node.dataset.fix = at; }
    return node;
  }
  function fixNode(c) {
    const box = el('div', 'od-w-fix'), name = c.fix.slice(c.fix.lastIndexOf('|') + 1), effects = E()?.declarable(split(records.get(name) || c.record) || { effects: [] }) || [];
    const add = (n, label) => { const b = el('button'); b.type = 'button'; if (n) { const k = el('b', '', String(n)); k.style.setProperty('--fx', colourOf(n)); b.append(k); } b.append(label); b.addEventListener('click', event => { event.stopPropagation(); fixes.set(c.fix, n); fixing = ''; refresh(); }); box.append(b); };
    for (const e of effects) add(e.n, e.action.replace(/\s+/g, ' ').slice(0, 80));
    add(0, 'Not this');
    return box;
  }
  function onClick(event) {
    const chipAt = event.target.closest?.('.od-w-c[data-fix]');
    if (chipAt) { fixing = fixing === chipAt.dataset.fix ? '' : chipAt.dataset.fix; draw(); return; }
    const row = event.target.closest?.('.od-w-r')?.od;
    if (!row?.keys.length || event.target.closest('.od-w-fix')) return;
    const card = idsOf(row.keys).find(c => inSight(c.id));
    if (card) own()?.read?.(card.id);
  }

  // ----- Two-way pointing -----
  function point(node) {
    const row = node?.od;
    if (row === pointed.row) return;
    clearPoint(); pointed.row = row || null;
    if (!row || !view) return;
    for (const c of idsOf(row.keys)) {
      if (!inSight(c.id)) continue;
      const at = view.querySelector(`.od-stage :is(.od-board,.od-hand,.od-opphand,.od-viewer,.od-arc) .od-card[data-card-id="${safe(c.id)}"]`) || view.querySelector(`.od-board [data-spot="${safe(c.zone)}"]`);
      if (at && !at.querySelector(':scope>.od-w-br')) { const b = el('i', 'od-w-br'); at.append(b); pointed.push(b); }
    }
  }
  function clearPoint() { for (const b of pointed) b.remove(); pointed = []; pointed.row = null; }
  let atCard = null;
  function rowsOf(id) {
    if (id === atCard) return;
    atCard = id ?? null;
    const key = id != null ? byId(id)?.key : null;
    for (const sec of ui?.secs.values() || []) for (const row of sec.map.values()) { const on = key != null && row.keys.includes(String(key)); if (row.node.classList.contains('od-w-at') !== on) row.node.classList.toggle('od-w-at', on); }
  }

  doc.addEventListener('dblite-effect-said', event => {
    const d = event.detail || {}, m = /^([①-⑳]|\(\d+\))([A-Z]?)/u.exec(String(d.n || ''));
    if (!m || !d.name) return;
    const at = CIRCLED.indexOf(m[1]);
    said = [...said.slice(-199), { name: d.name, n: at >= 0 ? at + 1 : Number(m[1].slice(1, -1)), part: m[2] || '', at: Date.now(), id: d.id == null ? null : String(d.id) }];
    if (state && hasSheet()) refresh();
  });
  root.DBLiteWatch = {
    logic, sync, level: () => level, hasSheet, openSolo, isOpen, advice,
    setAdvice(on) { keep(adviceKey(), on === true ? 'on' : 'off'); refresh(); },
    setLevel(next) { if (!LEVELS.includes(next)) return false; soloHidden = soloSheet = openSoloTab = false; level = next; keep(KEY, next); drawn = false; try { refresh(); } catch (error) { warn(error); } return true; },
    reset() { sync(null); seenId = null; clearTimeout(warming); warming = 0; arrivals.clear(); last = null; records.clear(); said = []; fixes.clear(); turns.clear(); whole.clear(); sections = []; drawn = false; fixing = ''; },
    // For own-duel.js: the log changed without the board; a turn's recap; the link a card has in the chain as declared; the drawer.
    refresh: () => { try { refresh(); } catch (error) { warn(error); } },
    recap(turn, game = state?.game ?? 0) { const t = turns.get(`${game}|${turn}`), p = plays || (state && readPlays()); return t && p ? recap(p, { turn, game: p.at(-1)?.game ?? 0, user: t.user }, t.before, t.after) : null; },
    chainNumber(id) { const c = plays && state ? byId(id) : null; return c?.key != null && inSight(id) ? chain(plays, nowOf(state, plays)).find(l => !l.state && String(l.cardKey) === String(c.key))?.link || 0 : 0; },
    drawer: setDrawer, drawerRequested: () => drawer,
    drawerOpen: () => drawer && ui?.place === 'drawer' && !ui.node.hidden
  };
})(globalThis);
