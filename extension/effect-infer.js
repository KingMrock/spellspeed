/* Spellspeed, GPL-3.0-only. Optional English printed-text Declare inference.
 * context(events, i) accepts one chronological event per server play. play uses
 * DB play names. player is the actor, cardId a stable instance ID (not a print
 * ID), name the printed name, record the moved card's optional printed record.
 * from/to are zones before/after: hand, field, gy, banished, pendulum, deck,
 * extra or material. Supply the current zone even on a stationary Declare.
 * fromSlot/slot can distinguish monster and st within field. controller is
 * the affected card's controller before the play. Optional game, turn,
 * turnPlayer, phase (DP/SP/M1/BP/M2/EP) describe this position. A prior
 * Declare/Activate may have n when its effect was independently confirmed.
 * Missing facts give no evidence. Pass a prefix live, or the expanded list
 * later. There is no clock, chat input, inference history or mutable duel state.
 * inferPart(effect, ctx) names the part (A, B...) of an effect whose player picks one.
 * infer(split, ctx) returns n=null on abstention.
 * ranked scores are relative
 * evidence weights, not probabilities. why explains the best candidate or tie.
 */
(root => {
  'use strict';
  const declared = /^(?:Declare$|Activate\b)/;
  const boundary = /^(?:Start turn|End turn|Pick first|Enter |Admit defeat|Siding|Back to RPS|Begin next duel|Reset game|Quit duel|Left duel)/;
  const idle = /^(?:Duel message$|Good$|Stop good$|Thinking$|Stop viewing$|View |Shuffle |Add watcher$|Remove watcher$|Permission )/;
  const same = (a, b) => a.cardId != null && a.cardId === b.cardId;
  const different = (a, b) => a != null && b != null && a !== b;
  function context(events, i) {
    const d = events[i] || {};
    const before = [], after = [], used = [], usedParts = [];
    let recent = true;
    let onlyMonster = false, possibleOther = false;
    for (let j = i-1; j >= 0; j--) {
      const e = events[j];
      if (e.play === 'Pick first' && d.turn === 1 && !different(d.game,e.game))
        onlyMonster = !possibleOther && d.slot === 'monster' && d.player != null && d.controller === d.player;
      if (different(d.turn, e.turn) || different(d.game, e.game) ||
        /^(?:Start turn|Pick first|Begin next duel|Reset game|Siding)$/.test(e.play)) break;
      if (idle.test(e.play)) continue;
      // With a complete opening, if only this copy has ever occupied a monster
      // zone there is no opposing monster to target. Missing zones are inconclusive.
      if (!same(d,e) && (e.slot === 'monster' || e.fromSlot === 'monster' ||
        e.to === 'field' && !e.slot || /^(?:Normal Summon|SS |Set monster|Summon Token|OL |To M\b)/i.test(e.play)))
        possibleOther = true;
      if (declared.test(e.play) && e.player === d.player && e.name === d.name && Number.isInteger(e.n)) { used.push(e.n); if (e.part && !(same(d, e) && /^Activate/.test(e.play))) usedParts.push(e.n + e.part); }
      if (boundary.test(e.play)) recent = false;
      if (recent && before.length < 7) before.push(e);
    }
    // Chat does not consume the window. Other idle plays can separate two
    // unrelated actions even when neither player starts a new chain.
    let plays = 0;
    for (let j = i+1; j < events.length && plays < 24 && after.length < 7; j++) {
      const e = events[j];
      if (e.play === 'Duel message') continue;
      plays++;
      // The Spell or Trap just activated, announced again: the same use.
      if (/^Activate/.test(d.play) && e.play === 'Declare' && same(d,e)) continue;
      if (declared.test(e.play) || boundary.test(e.play) || different(d.turn,e.turn) || different(d.game,e.game)) break;
      if (!idle.test(e.play)) after.push(e);
    }
    // The last play that put this copy where it is, however long ago (the window above may not reach it).
    let placed = null, fieldMove = null;
    for (let j = i-1; j >= 0 && !placed; j--) {
      const e = events[j];
      if (different(d.game, e.game) || /^(?:Begin next duel|Reset game)$/.test(e.play)) break;
      if (!same(d,e)) continue;
      if (!fieldMove && e.to === 'field' && (e.from !== e.to || /^(?:Change control|Move|To M|To ST)$/.test(e.play))) fieldMove = e;
      if (e.from !== e.to || different(e.fromSlot, e.slot)) placed = e;
    }
    return { declaration: d, before, after, used, usedParts, placed, fieldMove, onlyMonster };
  }

  const summoned = /^(?:Normal Summon|Flip Summon|SS ATK|SS DEF|Special Summon|OL ATK|OL DEF)$/;
  const zoneWords = /extra deck|graveyard|gy|banishment|hand|deck|field/g;
  const zoneAliases = { 'extra deck':'extra', graveyard:'gy', banishment:'banished' };
  const phaseNames = { main: ['M1','M2'], standby: ['SP'], end: ['EP'], battle: ['BP'], draw: ['DP'] };
  const profiles = new WeakMap();
  function profile(e) {
    if (profiles.has(e)) return profiles.get(e);
    const cond = e.condition.toLowerCase(), cost = e.cost.toLowerCase(), action = e.action.toLowerCase();
    const locations = new Set(e.locations);
    const selfSummon = /special summon (?:this card|itself)\b/.test(action);
    const onSummon = /\bthis card is (?:normal or special |normal |special |flip |fusion |link |xyz |synchro |ritual |pendulum )?summoned\b/.test(cond);
    // "This card is Special Summoned from the GY" triggers on the field.
    if (onSummon) { locations.clear(); locations.add('field'); }
    if (selfSummon && /special summon this card \(?from your hand/.test(action)) locations.add('hand');
    if (/this card is added to your extra deck/.test(cond)) { locations.clear(); locations.add('extra'); }
    if (/this card is tributed/.test(cond)) { locations.clear(); locations.add('gy'); locations.add('banished'); }
    const payment = /discard this card|send this card from|including this card/.test(cost) ? 'gy' :
      /banish (?:this card|it\b)/.test(cost) ? 'banished' :
      /tribute this card/.test(cost) ? 'tribute' : /reveal this card/.test(cost) ? 'reveal' : '';
    if (/discard this card|reveal this card|from your hand to the gy, including this card/.test(cost)) locations.add('hand');
    if (payment === 'banished' && /from your gy/.test(cost) && !/from your hand/.test(cost)) locations.add('gy');
    const st = /this card is (?:placed in the spell & trap zone|(?:treated as )?a continuous (?:trap|spell)|equipped to a monster)/.test(cond);
    const phases = [], excludedPhases = [];
    for (const m of cond.matchAll(/\b(?:(except) (?:during |in )?(?:the |your )?)?(main|standby|end|battle|draw) phase/g))
      (m[1] ? excludedPhases : phases).push(...phaseNames[m[2]]);
    const p = { cond, cost, action, locations, onSummon, selfSummon, payment, st, phases, excludedPhases };
    profiles.set(e,p);
    return p;
  }
  function pays(p, m) {
    if (!m) return false;
    if (p.payment === 'reveal') return m.play === 'Reveal' && m.from === 'hand';
    if (!m.from || m.from === m.to) return false;
    if (p.payment === 'tribute') return m.from === 'field' && ['gy','banished'].includes(m.to);
    if (!p.payment || m.to !== p.payment) return false;
    if (/discard this card/.test(p.cost)) return m.from === 'hand';
    return p.locations.has(m.from);
  }
  function summonMatches(p, m) {
    if (!m || !summoned.test(m.play) && !(m.play === 'Move' && m.fromSlot === 'st' && m.slot === 'monster')) return false;
    if (/this card is normal summoned/.test(p.cond)) return m.play === 'Normal Summon';
    if (/this card is special summoned/.test(p.cond) && m.play === 'Normal Summon') return false;
    if (/this card is (?:link|fusion|synchro|xyz) summoned/.test(p.cond) && m.from !== 'extra') return false;
    if (/summoned from the gy/.test(p.cond) && m.from !== 'gy') return false;
    return true;
  }
  // Relate the moved print to the instruction describing that move. A match
  // in a restriction ("except ...", "for the rest of ...") is not a target.
  function sourceMatch(instruction, from) {
    if (!from) return 0;
    const places = instruction.match(/\bfrom (?:your |the |either )?((?:extra deck|graveyard|gy|banishment|hand|deck|field)\b(?:(?:,? (?:and\/or |and |or )?(?:your |the )?)(?:extra deck|graveyard|gy|banishment|hand|deck|field)\b)*)/);
    if (!places) return 0;
    return places[1].match(zoneWords).some(z => (zoneAliases[z] || z) === from) ? 2 : -2;
  }
  function printMatch(text, m) {
    const r = m.record || {}, name = (m.name || r.name || '').toLowerCase();
    const clause = text.split(/,\s*(?:except|also for the rest|then|and if you do)|\bfor the rest of\b/)[0];
    for (const [,q] of clause.matchAll(/["“]([^"”]+)["”]/g)) {
      if (name.includes(q) || clause.includes('mentions') && r.effect?.toLowerCase().includes(q)) return 4;
    }
    const words = clause.replace(/["“][^"”]+["”]/g,'');
    const types = [r.type, r.attribute, r.monster_color, r.card_type === 'Monster' ? '' : r.card_type];
    const tokens = words.split(/[^a-z-]+/);
    if (types.some(t => t && tokens.includes(t.toLowerCase()))) return 4;
    const level = words.match(/level (\d+)( or (?:lower|higher))?/);
    return level && r.level > 0 && (level[2] === ' or lower' ? r.level <= +level[1] :
      level[2] === ' or higher' ? r.level >= +level[1] : +r.level === +level[1]) ? 4 : 0;
  }
  function outcome(p, m, d) {
    const a = p.action, c = p.cost, t = m.play, own = d.player != null && m.player === d.player;
    const moved = m.from && m.to && m.from !== m.to;
    if (!own) {
      if (d.player == null || m.player == null) return 0;
      if (t === 'Life points' && /inflict .*damage/.test(a)) return 4;
      return moved && m.from === 'field' && m.to === 'gy' && /destroy/.test(a) && /opponent/.test(a+' '+c) ? 4 : 0;
    }
    if (t === 'Target card' && /\btarget\b/.test(c)) {
      if (/opponent controls/.test(c) && m.controller === d.player && !/you control/.test(c)) return 0;
      return 3 + printMatch(c,m);
    }
    if (t === 'Draw card') return /\bdraw\b/.test(a) ? 6 : 0;
    if (t === 'Summon Token' && /\btoken/.test(a)) return 8;
    if (t === 'Life points' && /\b(?:lp|life points|damage)\b/.test(c+' '+a)) return 4;
    if (t === 'Edit stats' && /\b(?:atk|def)\b/.test(a)) return 4;
    if (/^(?:Add|Remove) counter$/.test(t) && /counter/.test(a+' '+c)) return 5;
    if ((t === 'Change control' || t === 'Move') && /(?:give|take|switch) control/.test(a)) return 4;
    if (t === 'Normal Summon' && /normal summon\b/.test(a)) return 6;
    if (summoned.test(t) && t !== 'Normal Summon' && /(?:special|fusion|synchro|xyz|link|ritual) summon\b/.test(a)) {
      if (p.selfSummon && same(d,m)) return 8;
      if (p.selfSummon && !same(d,m) && !/summon (?:1|one)/.test(a)) return 0;
      const method = a.match(/\b(fusion|synchro|xyz|link|ritual) summon\b/);
      if (method && m.record?.monster_color?.toLowerCase() === method[1]) return 8;
      const instruction = a.slice(a.search(/\b(?:special|fusion|synchro|xyz|link|ritual) summon\b/));
      return 4 + sourceMatch(instruction,m.from) + printMatch(instruction,m);
    }
    if (moved && m.to === 'hand' && /\b(?:add|return)\b/.test(a) && /\bhand\b/.test(a)) {
      const instruction = a.slice(a.search(/\b(?:add|return)\b/));
      return 4 + sourceMatch(instruction,m.from) + printMatch(instruction,m);
    }
    if ((/^Set /.test(t) || m.slot === 'st' && moved) && /\b(?:set|place|equip)\b/.test(a))
      return 5 + printMatch(a,m);
    if (moved && m.to === 'gy') {
      if (m.from === 'deck' && /\b(?:send|mill)\b/.test(a+' '+c) && /deck/.test(a+' '+c)) return 6 + printMatch(a,m);
      if (m.from === 'hand' && /discard/.test(c)) return 4;
      if (/destroy/.test(a) && m.from === 'field' && different(m.controller,d.player)) return 5;
      if (/fusion summon/.test(a) && /material|using monsters/.test(a) && ['hand','field'].includes(m.from)) return 3;
      if (/\b(?:send|tribute)\b/.test(a+' '+c)) return 3;
    }
    if (moved && m.to === 'banished' && /\bbanish\b/.test(a+' '+c)) return 4 + printMatch(a,m);
    if (moved && ['deck','extra'].includes(m.to) && /\b(?:shuffle|place|return)\b/.test(a) && /\bdeck\b/.test(a)) return 5;
    if (t === 'Detach' && /detach/.test(c+' '+a)) return 5;
    return 0;
  }
  function infer(split, ctx) {
    const { declaration: d, before, after, used, placed } = ctx;
    let zone = d.to || d.from; const rows = [];
    const preceding = before.slice(0,4);
    const lastLink = preceding.find(m => declared.test(m.play));
    const ownHistory = [];
    for (const m of before) {
      if (same(d,m) && declared.test(m.play) && m.play === 'Declare') break;
      if (same(d,m)) ownHistory.push(m);
    }
    const change = ownHistory.find(m => m.from !== m.to || m.fromSlot !== m.slot || summoned.test(m.play) || /^Activate|^Move$/.test(m.play));
    // A monster put from the hand or the GY into a Spell & Trap Zone only to show it: its effect is used from where it was.
    if (placed && placed.play === 'To ST' && d.slot === 'st' && ['hand','gy','banished'].includes(placed.from) &&
      d.record && d.record.card_type === 'Monster' && !d.record.pendulum && !split.effects.some(e => profile(e).st)) zone = placed.from;
    const linkIndex = preceding.findIndex(m => declared.test(m.play));
    const early = linkIndex < 0 ? preceding : preceding.slice(0,linkIndex);
    // Players sometimes click Declare in the hand, summon, then click the
    // same card on the field to finish announcing the very same effect.
    const lastOwnLink = before.find(m => declared.test(m.play));
    const repeatedSummon = same(d,lastOwnLink || {}) && lastOwnLink.to === 'hand' &&
      change?.from === 'hand' && summoned.test(change.play) && before.indexOf(change) < before.indexOf(lastOwnLink);
    for (const e of split.effects) {
      if (!e.activated) continue;
      const p = profile(e), reasons = [];
      let score = 0;
      const add = (value, why) => { score += value; if (value > 0) reasons.push(why); };
      const payment = m => same(d,m) && !different(m.player,d.player) && pays(p,m);
      const paidBefore = early.some(payment);
      const paidAfter = after.slice(0,4).some(payment);
      let fits = p.locations.has(zone);
      if (repeatedSummon && p.selfSummon && p.locations.has('hand')) fits = true;
      if (zone === 'field' && d.slot === 'st' && d.record?.pendulum && e.pendulum) fits = true;
      if (fits && d.record?.card_type === 'Monster' && zone === 'field' && d.slot === 'st' && !e.pendulum && !p.st) fits = false;
      if (p.st && d.slot === 'monster') fits = false;
      if (zone) add(fits || paidBefore ? 4 : -5,'location');
      if (paidBefore || paidAfter) add(7,'own '+p.payment+' cost');
      if (p.st && d.slot === 'st') add(4,'in Spell & Trap Zone');
      if (ctx.onlyMonster && /^(?:you can )?target 1 (?:face-up )?monster (?:your opponent|they) controls?\b/.test(p.cost))
        score -= 10;
      if (/^Activate\b/.test(d.play) && /^(?:if|when) this card is activated\b/.test(p.cond))
        add(9,'on card activation');
      if (p.onSummon && summonMatches(p,change)) {
        const method = /this card is (?:link|xyz|synchro|fusion) summoned/.test(p.cond);
        add(method && change === before[0] ? 7 : 5,'just summoned');
      }
      if (/control of this (?:face-up )?card changes/.test(p.cond) && ctx.fieldMove) {
        if (ctx.fieldMove.from && ctx.fieldMove.from !== 'field') score -= 5;
        else if (before.includes(ctx.fieldMove) && different(ctx.fieldMove.controller,d.controller)) add(5,'changed control');
      }
      if (p.onSummon && placed && different(placed.turn,d.turn)) score -= 5;
      if (change && change.to === zone) {
        if (zone === 'gy' && /this (?:\w+ )*card (?:is |was )?(?:sent|destroyed|tributed|discarded)/.test(p.cond)) add(3,'moved to GY');
        if (zone === 'banished' && /this card is banished/.test(p.cond)) add(4,'just banished');
        if (zone === 'hand' && change.play !== 'Draw card' && /this card is added to your hand/.test(p.cond)) add(5,'added to hand');
        if (zone === 'extra' && /added to your extra deck/.test(p.cond)) add(5,'added to Extra Deck');
        if (/as .*material/.test(p.cond) && zone === 'gy' && before.some(m=>m.from === 'extra' && summoned.test(m.play))) add(3,'material for summon');
        if (/^Activate/.test(change.play) && (e.kind === 'activation' || /this card is activated/.test(p.cond))) add(4,'card activation');
      }
      if (p.phases.length && d.phase) add(p.phases.includes(d.phase) ? 2 : -4,'phase');
      if (p.excludedPhases.includes(d.phase)) score -= 5;
      if (different(d.turnPlayer,d.player)) {
        if (/during your (?:main|battle) phase/.test(p.cond)) score -= 4;
        if (e.quick || /during your opponent.s turn/.test(p.cond)) add(2,'opponent turn');
      } else if (d.turnPlayer != null && /during your opponent.s turn/.test(p.cond)) score -= 4;
      if (lastLink && different(lastLink.player,d.player) && /(?:when|if).*activat/.test(p.cond))
        add(/negate/.test(p.action) ? 5 : 3,'opposing activation');
      if (e.opt?.kind === 'hard' && used.some(n => split.effects.find(x=>x.n===n)?.opt?.group === e.opt.group)) score -= 5;
      let best = 0, evidence;
      for (const m of after) {
        // A self payment has already contributed. Count only one resolution
        // observation to avoid inflating scores for repetitive clicks.
        if (same(d,m) && pays(p,m)) continue;
        const v = outcome(p,m,d);
        if (v > best) { best = v; evidence = m.play; }
      }
      if (best) add(best,'followed by '+evidence);
      rows.push({n:e.n, score, reasons, fits:fits || paidBefore, support:best || paidBefore || paidAfter});
    }
    rows.sort((a,b)=>b.score-a.score || a.n-b.n);
    const ranked = rows.map(({n,score})=>({n,score}));
    if (!rows.length) return { n:null, confidence:'unknown', why:'No activated effects', ranked };
    const [top, next] = rows, gap = next ? top.score-next.score : Infinity;
    let confidence = 'unknown';
    if (gap >= 8 && top.score >= 9 && (top.fits || !zone)) confidence = 'sure';
    else if (gap >= 4 && top.score >= 4 && (top.fits || !zone || top.support)) confidence = 'likely';
    else if (!next && !zone) confidence = 'likely';
    const why = top.reasons.join(', ') || 'single activated effect';
    return { n:confidence === 'unknown' ? null : top.n, confidence,
      why:confidence === 'unknown' ? 'Insufficient separation or support' : why, ranked };
  }
  // Which part of an effect whose player picks one, from what followed. part=null on abstention.
  function inferPart(effect, ctx) {
    const { declaration: d, after, usedParts = [] } = ctx, none = { part:null, confidence:'unknown', why:'' };
    if (effect?.optionMode !== 'choose' || !effect.options?.length) return none;
    const cost = effect.cost.toLowerCase();
    const rows = effect.options.map(o => {
      const p = profile(o);
      let best = 0, why = '';
      for (const m of after) {
        // The card's own way to the GY, and what the shared cost moves, say nothing about the part.
        if (same(d,m) && !(p.selfSummon && summoned.test(m.play))) continue;
        if (/discard|send/.test(cost) && m.from === 'hand' && m.to === 'gy') continue;
        let v = outcome(p,m,d);
        // A card destroyed is sent to the GY by its controller, whoever that is.
        if (!v && m.from === 'field' && m.to === 'gy' && /\bdestroy/.test(p.action)) v = 4;
        if (v > best) { best = v; why = 'followed by ' + m.play; }
      }
      const impossible = !!o.opt && o.opt.kind !== 'soft' && usedParts.includes(effect.n + o.key);
      return { part:o.key, score:best, why, impossible };
    });
    const free = rows.filter(r => !r.impossible).sort((a,b) => b.score - a.score);
    const [top,next] = free;
    if (!top || rows.some(r => r.impossible && r.score > top.score)) return none;
    const gap = next ? top.score - next.score : Infinity;
    if (top.score >= 4 && gap >= 4) return { part:top.part, confidence:'sure', why:top.why };
    if (top.score >= 4 && gap >= 2) return { part:top.part, confidence:'likely', why:top.why };
    if (!next && rows.length > 1) return { part:top.part, confidence:'likely', why:'the only part left' };
    return none;
  }
  const api = { context, infer, inferPart };
  root.SpellspeedInfer = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(globalThis);
