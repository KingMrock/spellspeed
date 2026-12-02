/* Spellspeed, GPL-3.0-only. Ordinary battle damage on the visible board.
 * The timeline must end at the observation, just like responseHint's timeline.
 * The line is conditional on the attacks resolving on this board. */
(root => {
  'use strict';
  const common = typeof module === 'object' && module.exports;
  const watcher = common ? require('./watch.js') : null;
  const fmt = n => n.toLocaleString('en-US');
  const number = value => {
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(String(value))) return null;
    const n = Number(String(value).replace(/,/g, ''));
    return Number.isSafeInteger(n) ? n : null;
  };
  const monsters = p => [...p.monsters, ...p.emz].filter(Boolean);
  const swing = p => /^Attack(?: directly)?$/.test(p.play);
  const declared = p => /^(?:Declare$|Activate\b|Apply effect$)/.test(p.play);
  const summon = /^(Normal Summon|Flip Summon|SS ATK|SS DEF|Special Summon|OL ATK|OL DEF|Summon Token)$/;
  const identity = (a, b) => a.key != null && b.key != null ? a.key === b.key
    : a.id != null && b.id != null ? String(a.id) === String(b.id) : null;
  const combat = /\b(?:attack(?:s|ed|ing|er)?|battl(?:e|es|ed|ing)|damage|piercing|cannot be destroyed|would be destroyed|cannot lose the duel|win the duel)\b/i;
  const stats = /\b(?:ATK|DEF)\b/i;
  const modifyStat = line => stats.test(line) && /\b(?:gains?|loses?|halve[sd]?|doubled?|becomes?|equal|increase[sd]?|decrease[sd]?|change[sd]?|switch|swap)\b/i.test(line);
  const direct = /^(?:this card )?can attack (?:your opponent )?directly$/i;
  const simpleBan = /^(?:this (?:card|monster) )?cannot (?:attack|declare an attack)$/i;
  const summonBan = /^(?:this (?:card|monster) )?cannot (?:attack|declare an attack) (?:during |on )?the turn (?:that )?(?:it|this card) (?:is|was) (?:(normal|special|flip|link|synchro|fusion|xyz|ritual) )?summoned$/i;
  const onSummonBan = /^if this card is (?:(normal|special|flip) )?summoned[:,] (?:it|this card) cannot (?:attack|declare an attack) this turn$/i;
  const afterSummonBan = /^if this card was (?:(normal|special|flip) )?summoned this turn, (?:it|this card) cannot (?:attack|declare an attack)$/i;
  const allMonsters = /^(?:this card )?can attack all (?:your opponent's monsters|monsters your opponent controls), once each$/i;
  function sentences(record, pendulum = false) {
    const printed = (record?.effect || '') + (pendulum ? '\n' + (record?.pendulum_effect || '') : '');
    return printed.replace(/<br\s*\/?\s*>/gi, '\n').replace(/["“][^"”\n]*["”]/g, '"…"')
      .split(/[.!\n]+/).map(s => s.trim()).filter(Boolean);
  }
  // "Attack Position" alone is a position, not a modification to battle.
  const affectsCombat = line => combat.test(line.replace(/\battack position\b|\(?except during the damage step\)?|effect damage|(?:cannot|would) be destroyed(?:, or banished,)? by (?:(?:your|an) opponent's )?(?:card|monster|spell|trap) effects?/gi, ''));
  const optional = line => /(?:^●?\s*|:\s*)you can (?!only\b)/i.test(line) && /[:;]/.test(line);
  const action = line => line.includes(';') ? line.slice(line.lastIndexOf(';') + 1) : line.slice(line.lastIndexOf(':') + 1);
  function fieldClauses(c, isMine, isMonster, opponents) {
    // Future optional activations are outside "if all go through". Their
    // already-declared effects are checked separately in the timeline.
    return sentences(c.record, !isMonster).filter(line => {
      if (selfBan(line) || optional(line) || isMonster && direct.test(line)) return false;
      if (/^(?:while |if )?this card is (?:in (?:your|the) (?:GY|hand)|banished)\b/i.test(line)) return false;
      if (isMonster && /^while this card is treated as a continuous spell\b/i.test(line)) return false;
      if (/^(?:once per turn, )?during (?:each |your |the )?(?:standby|end) phase:/i.test(line)) return false;
      if (isMonster && isMine && /^(?:(?:this card )?cannot be destroyed by battle(?: with [^,;:]+)?$|if .* targets this card for an attack:)/i.test(line)) return false;
      if (isMonster && (!isMine || opponents <= 1) && allMonsters.test(line)) return false;
      if (!opponents && /^●?(?:if|when) this card (?:attacks a defense position monster|destroys .* by battle|battles (?:a|an) .*monster)\b/i.test(line)) return false;
      return true;
    });
  }
  const summonClause = line => summonBan.exec(line) || onSummonBan.exec(line) || afterSummonBan.exec(line);
  const selfBan = line => simpleBan.test(line) || !!summonClause(line);
  function summonedBy(play, kind, card) {
    if (!kind) return true;
    if (kind === 'normal') return play === 'Normal Summon';
    if (kind === 'flip') return play === 'Flip Summon';
    const special = !['Normal Summon', 'Flip Summon'].includes(play);
    if (kind === 'special') return special;
    // SS ATK/DEF also covers reviving a monster. It cannot prove the method.
    return special && card.record.monster_color?.toLowerCase() === kind ? null : false;
  }
  function availability(card, today) {
    const lines = sentences(card.record);
    if (lines.some(line => simpleBan.test(line))) return false;
    const bans = lines.map(summonClause).filter(Boolean);
    let spent = false, barred = false;
    for (const p of today) {
      if ((spent || barred) && /^(?:Turn face-down|Set monster|Flip|Flip Summon)$/.test(p.play) &&
          identity(p, card) !== false) return null;
      if (!swing(p) && !summon.test(p.play)) continue;
      const same = identity(p, card);
      if (same === false) continue;
      if (same == null && (p.name && p.name !== card.name)) continue;
      if (same == null) {
        if (swing(p) || bans.length || spent) return null;
        continue;
      }
      if (swing(p)) spent = true;
      else {
        // A newly summoned copy is a fresh attacker. A flip need not have left the field.
        if (p.play !== 'Flip Summon') spent = barred = false;
        for (const match of bans) {
          const applies = summonedBy(p.play, match[1]?.toLowerCase(), card);
          if (applies == null) return null;
          barred ||= applies;
        }
      }
    }
    if (spent && lines.some(line => allMonsters.test(line))) return null;
    return !spent && !barred;
  }
  function piece(card, position, printedOK) {
    const stat = position === 'atk' ? 'atk' : 'def';
    const current = Object.hasOwn(card, stat);
    const value = number(current ? card[stat] : printedOK ? card.record?.[stat] : null);
    if (value == null || !card.name || (card.key ?? card.id) == null) return null;
    const canDirect = sentences(card.record).some(line => direct.test(line));
    return { key: card.key ?? card.id, name: card.name, position, value, printed: !current, canDirect };
  }
  // Damage to the opponent, including attacks that would hurt only the viewer.
  function battle(attacker, target) {
    if (!target) return { damage: attacker.value, clears: false };
    const difference = attacker.value - target.value;
    const attack = target.position === 'atk';
    return { damage: attack ? Math.max(0, difference) : 0,
      clears: difference > 0 || (attack && difference === 0 && attacker.value > 0) };
  }
  // Maximum attainable damage. A swing that fails to clear a target deals zero
  // to the opponent and cannot improve the remaining board. Ties in ATK can.
  function bestLine(attackers, targets) {
    const memo = new Map(), width = 1 << targets.length;
    function best(available, standing) {
      const key = available * width + standing;
      if (memo.has(key)) return memo.get(key);
      let result = { damage: 0, steps: [] };
      for (const [a, attacker] of attackers.entries()) {
        if (!(available & (1 << a))) continue;
        const rest = available ^ (1 << a);
        if (!standing || attacker.canDirect) {
          const tail = best(rest, standing), damage = attacker.value + tail.damage;
          if (!standing || damage > result.damage) result = { damage, steps: [[attacker, null], ...tail.steps] };
          if (!standing) break;
        }
        for (const [d, target] of targets.entries()) {
          if (!(standing & (1 << d))) continue;
          const hit = attacker.matchups[d];
          if (!hit.clears) continue;
          const tail = best(rest, standing ^ (1 << d)), damage = hit.damage + tail.damage;
          if (damage > result.damage) result = { damage, steps: [[attacker, target], ...tail.steps] };
        }
      }
      memo.set(key, result);
      return result;
    }
    return best((1 << attackers.length) - 1, width - 1);
  }
  function forecast(state, plays) {
    const { turn, me, opp } = state || {}, logic = watcher || root.DBLiteWatch?.logic;
    if (!logic || !Array.isArray(plays) || !me?.name || !opp?.name || state.over || turn?.mine !== true ||
        turn.name !== me.name || !(turn.n > 1) || !['M1', 'BP'].includes(turn.phase)) return null;
    if (![me, opp].every(p => [p.monsters, p.emz, p.spells].every(Array.isArray))) return null;
    if (Number.isInteger(state.pos)) {
      const future = plays.findIndex(p => p.pos > state.pos);
      if (future >= 0) plays = plays.slice(0, future);
    }
    const now = logic.nowOf(state, plays), game = plays.filter(p => p.game === now.game);
    // Live and stateOf use the log's game number. The replay UI displays it one-based.
    if (state.game != null && state.game !== now.game && !(state.replay && state.game === now.game + 1)) return null;
    const start = game.findLastIndex(p => p.mark === 'turn'), today = game.slice(start);
    if (start < 0 || today[0].turn !== now.turn || today[0].turnUser !== me.name || today.at(-1)?.phase !== turn.phase) return null;
    // A live log can begin partway through BP with a synthetic turn marker.
    if (!state.replay && !today.some(p => p.phase === 'DP') && !game.some(p => p.mark === 'turn' && p.turn < turn.n)) return null;
    if (logic.lingering(game, now).some(r => affectsCombat(r.text) &&
        (r.bound === 'both' || (r.bound === 'user' ? r.user === me.name : r.user === opp.name)))) return null;
    // DB can transiently list the same visible monster in a main and extra
    // zone. Never count that copy twice (including across controllers).
    const own = monsters(me), other = monsters(opp);
    if (own.length > 7 || other.length > 7) return null;
    const keys = [...own, ...other].filter(c => c.faceUp).map(c => c.key ?? c.id);
    if (new Set(keys).size !== keys.length) return null;
    const field = [...own, ...other, ...me.spells, me.field, ...opp.spells, opp.field].filter(Boolean);
    if (field.some(c => typeof c.faceUp !== 'boolean')) return null;
    const visible = field.filter(c => c.faceUp);
    if (visible.some(c => !c.record || typeof c.record.effect !== 'string')) return null;
    // A grant can condition a separate printed sentence on materials or
    // another effect. Do not treat such a sentence as an unconditional rule.
    if (visible.some(c => /\b(?:gains?|apply) (?:these|the following|this) effects?\b/i.test(c.record.effect) &&
        sentences(c.record).some(line => direct.test(line) || selfBan(line)))) return null;
    const usesPrintedAbility = own.some(c => c.faceUp && sentences(c.record).some(s => direct.test(s) || selfBan(s)));
    const fieldText = visible.flatMap(c => fieldClauses(c, own.includes(c), own.includes(c) || other.includes(c), other.length));
    for (const seat of [me, opp]) for (const c of [...(seat.grave || []), ...(seat.banished || [])]) {
      if (c?.faceUp !== true) continue;
      for (const line of sentences(c.record)) {
        if (/\b(?:while this card is (?:in (?:your|the) GY|banished)|(?:using|used) this card as .*material)\b/i.test(line) &&
            !optional(line)) fieldText.push(line);
      }
    }
    for (const c of visible) {
      if (c.materials > (c.mats?.length || 0)) return null;
      for (const m of c.mats || []) {
        if (m?.faceUp !== true || !m.record) return null;
        if (/\b(?:material|attached)\b/i.test(m.record.effect) &&
            sentences(m.record).some(line => affectsCombat(line) || modifyStat(line))) return null;
      }
    }
    const negatesEffects = line => /\bnegat(?:e|es|ed)\b/i.test(line) && /\beffects?\b/i.test(line);
    if (usesPrintedAbility && fieldText.some(negatesEffects)) return null;
    if (fieldText.some(affectsCombat)) return null;
    // A compulsory trigger on leaving the board can change later attacks.
    if (other.length && fieldText.some(s => /^(?:if|when) .*?(?:leaves? the field|sent .*to the GY|destroyed).*?:/i.test(s))) return null;
    // Some restrictions are attached to a monster by another effect. The
    // ledger covers player restrictions; ambiguous targets/terms stay silent.
    let edited = false;
    for (const p of game) {
      if (!declared(p)) continue;
      if (!p.record && p.turn === now.turn) return null;
      for (const line of sentences(p.record, true)) {
        if (selfBan(line)) continue;
        const result = action(line);
        if (usesPrintedAbility && negatesEffects(result)) return null;
        if (modifyStat(result) && (p.turn === now.turn || /\b(?:next turn|until the end of your opponent's turn|rest of the duel)\b/i.test(line))) edited = true;
        if (/\bskip (?:your|the|their|its) (?:next |(?:next \d+) )?battle phase/i.test(line)) return null;
        // A passive ability does not resolve because a different effect of
        // the card was declared. An immediate action (e.g. effect damage)
        // also does not change how a subsequent attack resolves.
        if (!affectsCombat(result) || !/\b(?:cannot|can only|can attack|can make|skip|prevent|takes? no|takes? half|double|piercing|gains? (?:this|the following|an additional) effect|is unaffected|battle damage .* (?:0|halved|doubled))\b/i.test(result)) continue;
        if (!/[:;]/.test(line) && !/\b(?:this turn|next|until|the turn you|rest of|this effect)\b/i.test(line)) continue;
        const ban = /\b(your opponent|you) cannot (?:attack|declare an attack)(?: this turn| for the rest of this turn)$/i.exec(line);
        if (ban && !affectsCombat(line.slice(0, ban.index)) &&
            (ban[1].toLowerCase() === 'you' ? p.user === opp.name : p.user === me.name)) continue;
        if (p.turn === now.turn || /\b(?:next turn|next battle phase|duel|as long as|while|until the end of your opponent's turn)\b/i.test(line)) return null;
      }
    }
    const set = other.filter(c => !c.faceUp).length;
    const statText = fieldText.filter(modifyStat);
    if (statText.some(line => /\b(?:LP|life points)\b/i.test(line)) || other.length && statText.length) return null;
    const printedOK = !edited && !statText.length;
    const attackers = [], targets = [];
    for (const [side, cards] of [[true, own], [false, other]]) for (const c of cards) {
      if (!c.faceUp) continue;
      if (!['atk', 'def'].includes(c.position) || c.position === 'def' && (Number(c.record.is_link) === 1 || c.record.monster_color === 'Link')) return null;
      // Main zones can echo both catalog values when the board's stat label is empty.
      // A Spell or Trap needs a visible battle stat distinguishable from that fallback.
      if (c.record.card_type !== 'Monster' && (number(c[c.position]) == null ||
          ['atk', 'def'].every(stat => number(c[stat]) === number(c.record[stat])))) return null;
      if (side && c.position === 'def') continue;
      if (side) {
        const ready = availability(c, today);
        if (ready == null) return null;
        if (!ready) continue;
      }
      const value = piece(c, c.position, printedOK && !game.some(p => p.play === 'Edit stats' && identity(p, c) !== false));
      if (!value) return null;
      if (!printedOK && value.value === number(c.record[c.position])) return null;
      (side ? attackers : targets).push(value);
    }
    const lp = number(opp.lp);
    if (!attackers.length || !lp) return null;
    // Keep the priced pairs on the snapshot. The evaluator selects a pair
    // when an attack actually happens; it never calculates with later stats.
    for (const a of attackers) a.matchups = targets.map(d => ({ target: d.key, ...battle(a, d) }));
    const line = bestLine(attackers, targets);
    if (line.damage === 0) return null;
    const prefix = turn.phase === 'M1' ? 'If you attack' : 'Attacks';
    const statLabel = p => `${p.name} (${fmt(p.value)} ${p.position.toUpperCase()}${p.printed ? ', printed' : ''})`;
    const why = line.steps.map(([a, d]) => `${statLabel(a)} → ${d ? statLabel(d) : a.canDirect && targets.length ? 'direct (can attack directly)' : 'direct'}`).join(' · ');
    if (set) return { sure: true, damage: null, lethal: false, attackers, targets,
      text: `${prefix}: damage into a set monster is unknown${line.damage >= lp ? ` · lethal if ${set === 1 ? 'it is' : 'they are'} cleared first and all attacks go through` : ''}`,
      why: `${set} face-down. If cleared before attacking: ${why} = ${fmt(line.damage)} against ${fmt(lp)} LP.` };
    const lethal = line.damage >= lp;
    // In a multi-hit finish the LP entries can distribute the remaining LP
    // differently across attacks. The visible route still establishes lethal.
    if (line.damage > lp && line.steps.every(([a, d]) => battle(a, d).damage < lp)) {
      return { sure: true, damage: null, lethal, attackers, targets,
        text: `${prefix}: lethal if all go through`,
        why: `${why}. Together these attacks exceed their ${fmt(lp)} LP.` };
    }
    return { sure: true, damage: line.damage, lethal, attackers, targets,
      text: `${prefix}: ${fmt(line.damage)}${targets.length ? '' : ' into their open field'} if all go through · ${lethal ? `their ${fmt(lp)} LP → lethal` : `${fmt(lp - line.damage)} LP left`}`,
      why: `${why} = ${fmt(line.damage)} battle damage against ${fmt(lp)} LP.` };
  }
  const api = { forecast };
  if (common) module.exports = api;
  else root.DBLiteForecast = api;
})(globalThis);
