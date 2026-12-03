/* Spellspeed, GPL-3.0-only. Printed triggers in the Watcher's current, viewer-visible timeline prefix. */
(root => {
  'use strict';
  const common = typeof module === 'object' && module.exports;
  if (common) require('./effects.js');
  const watch = common ? require('./watch.js') : null;
  const summon = /^(Normal Summon|Special Summon|SS ATK|SS DEF|OL ATK|OL DEF)$/;
  const monsterZone = /^(?:M[1-5]|EMZ)$/;
  const announce = /^(?:Declare|Activate ST|Activate Field Spell)$/;
  const main = phase => phase === 'M1' || phase === 'M2';
  const other = side => side === 'me' ? 'opp' : 'me';
  const visible = c => c?.faceUp === true && c.key != null && c.id != null && c.name && c.record?.name === c.name;
  const same = (p, c) => p?.key != null && p.key === c.key && p.name === c.name;
  const arrived = p => p?.to === 'GY' && p.from && p.from !== 'GY' && /^(?:To GY(?: 2)?|Mill|Detach)$/.test(p.play);
  const field = p => [...p.monsters || [], ...p.emz || [], ...p.spells || [], p.field].filter(Boolean);

  // Only accept a whole timing head. Suffixes often contain the actual
  // restriction ("as material", "by card effect", "except the turn ...").
  const onEvent = /^(if|when) this card is (sent to the (?:GY|Graveyard)|banished|(normal or special|normal|special) summoned)$/i;
  const inPhase = /^(?:once per turn, )?during (the|your|your opponent's) (Standby|End) Phase(?:, if (.+))?$/i;
  function phasePlace(condition, side, turn, today, c, player, state, ledger) {
    if (/^during the next Standby Phase after this card was sent to the GY$/i.test(condition)) {
      const last = ledger.entered.get(c.key);
      return turn.phase === 'SP' && last?.place === 'gy' && last.turn === turn.n-1 ? 'gy' : '';
    }
    const m = inPhase.exec(condition);
    if (!m || turn.phase !== (m[2].toLowerCase() === 'end' ? 'EP' : 'SP') ||
        m[1].toLowerCase() !== 'the' && (m[1].toLowerCase() === 'your') !== (turn.side === side)) return '';
    if (!m[3]) return 'field';
    const head = m[3];
    if (/^a face-up card is in a Field Zone and this card is in your GY$/i.test(head) &&
        [state.me.field,state.opp.field].some(visible)) return 'gy';
    if (/^you have a Normal Monster in your field or GY$/i.test(head) &&
        [...player.monsters || [],...player.emz || [],...player.grave || []].some(t => visible(t) && t.record.monster_color === 'Normal')) return 'gy';
    if (/^this card is (?:in (?:the|your) GY|banished)$/i.test(head)) return /banished$/i.test(head) ? 'banished' : 'gy';
    if (/^this card is in the GY because it was sent there this turn$/i.test(head)) {
      const move = today.findLast(p => p.key === c.key && p.from && p.from !== p.to);
      return same(move, c) && arrived(move) && move.toWho === side ? 'gy' : '';
    }
    if (/^a Fusion Monster(?:\(s\))? was sent to your GY this turn$/i.test(head) &&
        today.some(p => arrived(p) && p.toWho === side && p.name && p.record?.name === p.name &&
          p.record.card_type === 'Monster' && p.record.monster_color === 'Fusion')) return 'gy';
    return '';
  }
  function eventPlace(condition, p) {
    const m = onEvent.exec(condition.replace(/ \(except during the Damage Step\)$/i,''));
    if (!m || !p) return '';
    if (m[3]) return summon.test(p.play) && monsterZone.test(p.to) && p.from && p.from !== p.to &&
      (m[3].includes(' or ') || (m[3].toLowerCase() === 'normal') === (p.play === 'Normal Summon')) ? 'field' : '';
    if (/^banished$/i.test(m[2])) return /^Banish(?: 2)?$/.test(p.play) && p.to === 'Banished' && p.from && p.from !== p.to ? 'banished' : '';
    return arrived(p) ? 'gy' : '';
  }

  function availableLimit(ledger, user, c, e, fullGame) {
    const opt = e.opt;
    if (!opt) return true;
    const id = user + '|' + c.name;
    if (opt.kind === 'soft') {
      const uses = ledger.copies.get(c.key);
      return !ledger.unsure.has('copy|' + id) && !uses?.has('?') && !uses?.has(opt.group) && !uses?.has('?' + opt.group);
    }
    if (opt.kind !== 'hard' && !(opt.kind === 'duel' && fullGame && !ledger.unsure.has('duel|' + id))) return false;
    return !ledger.unsure.has(id) && !ledger.spent.has(id + '|' + opt.group) && !ledger.spent.has('?' + id + '|' + opt.group);
  }
  // A positive mark must not depend on resolving an unfamiliar prohibition.
  const lock = /\b(?:(?:cannot|can only|may not|neither player can|no player can) (?:be |also |use or )?(?:activat\w*|use|draw|add|be added|banish\w*|send|return\w*|gain)\b|(?:effects?|activations?) (?:of [^.;:]+? )?(?:are|is) negated|negate (?:all |the )?(?:monster |spell |trap )?effects?\b|banished instead)/i;
  function restricted(text) {
    return lock.test(String(text || '')
      .replace(/you can only (?:use|activate) [^.;:]+? (?:once |one |1 )?per (?:turn|duel|chain)\b/gi, '')
      .replace(/you cannot activate these effects of "[^"]+" in the same chain|you can only gain this effect once per turn/gi,''));
  }
  function fieldRestriction(c, W, newChain) {
    if (!visible(c)) return true;
    const print = W.split(c.record);
    if (!print) return true;
    const blocks = t => restricted(t) && !(newChain && /^(?:While this card is treated as a Continuous Spell, )?each player can only activate 1 card or effect per Chain\.$/i.test(t));
    return print.notes.some(blocks) || print.effects.some(e => !e.pendulum && !e.activated && blocks(e.text));
  }
  // Watcher tracks hand-only attribute locks by activation origin and resolution.
  const handLockClause = /if you activated this card from your hand, you cannot activate the effects of (?:LIGHT|DARK|EARTH|WATER|FIRE|WIND)\b[^.]*? monsters for the rest of this Duel\.?/gi;
  function pastRestriction(p, W) {
    if (!announce.test(p.play)) return false;
    if (!p.name || p.record?.name !== p.name) return true;
    const used = printedUse(p,W);
    const clauses = used?.action ? [used.action, ...(W.split(p.record)?.notes || [])] : [p.record.effect];
    return clauses.some(s => String(s || '').replace(handLockClause, '').split(/\.\s+/).some(t =>
      restricted(t + '.') && /this turn|(?:rest|end) of|until|while|effects? (?:are|is) negated/i.test(t)));
  }
  function activationCap(fields, today, side, card) {
    if (card.record.card_type !== 'Monster') return false;
    for (const f of fields) {
      if (!visible(f)) continue;
      const m = /\b(your opponent|each player|you) can only (?:attempt to )?activate (?:up to )?(\d+) monster effects? per turn/i.exec(f.record.effect);
      if (!m || m[1].toLowerCase() === 'your opponent' && f.player === side || m[1].toLowerCase() === 'you' && f.player !== side) continue;
      if (/while this card is treated as a Continuous Spell, /i.test(f.record.effect.slice(0,m.index)) && /-(?:ll|lr|m\d)$/.test(f.zone)) continue;
      // Include unexplained moves as possible unannounced uses. If this
      // upper bound is below the cap, a slot is still established.
      if (today.filter(p=>!p.mark && (!p.who || p.who === side)).length >= Number(m[2])) return true;
    }
    return false;
  }
  function earlierLock(p, side, record) {
    // Some abbreviated records contain only the lock, with no numbered effect for Watcher to resolve.
    const printed = p.record.effect;
    const text = p.from === 'Hand' && !printed.replace(handLockClause, '').trim() ? printed : printed.replace(handLockClause, '');
    if (!/rest of (?:this|the) duel|next turn/i.test(text)) return false;
    const attributeLock = /(?:if you activated this card from your hand, )?you cannot activate the effects of ((?:(?:LIGHT|DARK|EARTH|WATER|FIRE|WIND)(?:, |,? and | or )?)+) monsters for the rest of this Duel\./i.exec(text);
    if (attributeLock && !/rest of (?:this|the) duel|next turn/i.test(text.replace(attributeLock[0],''))) {
      return (!['me','opp'].includes(p.who) || p.who === side) && record.card_type === 'Monster' &&
        (!record.attribute || attributeLock[1].includes(record.attribute));
    }
    return true;
  }
  const optional = e => /^you (?:can|may)\b/i.test(e.cost || e.action);
  const bare = s => (s || '').replace(/^you (?:can|may) /i, '').replace(/\.$/, '');
  function eligibleAction(e, state, side, c, place, history = []) {
    const p = state[side], action = bare(e.action), cost = bare(e.cost);
    if (/^activate this effect$/i.test(e.cost) && /^each player can Special Summon\b/i.test(action)) return 'Mandatory activation; each player chooses whether to summon';
    if (cost && !/^activate this effect$/i.test(cost)) {
      const onField = /^target 1 (face-up )?(monster|card) (your opponent controls|on the field)$/i.exec(cost);
      if (onField && /^(?:banish it(?: until the next Standby Phase)?|return it to the hand|destroy it)$/i.test(action)) {
        const their = field(state[other(side)]);
        const all = /opponent/i.test(onField[3]) ? their : their.concat(field(p));
        const verb = /^banish/i.test(action) ? 'banished' : /^destroy/i.test(action) ? 'destroyed' : 'returned';
        const guard = new RegExp('cannot be targeted|cannot target|may not target|cannot be '+verb+'|unaffected by','i');
        const allField = [...their,...field(p)];
        const t = all.find(t => (visible(t) || !onField[1] && t.faceUp === false && onField[2].toLowerCase() === 'card') &&
          (onField[2].toLowerCase() === 'card' || /-(?:ll|lr|m\d)$/.test(t.zone)) &&
          !allField.some(f => visible(f) && guard.test(f === t ? f.record.effect : String(f.record.effect || '')
            .replace(/(?:^|[.\n]\s*)(?:this card is )?unaffected by [^,.;]+/gi,'')
            .replace(/(?:this card cannot be (?:targeted|destroyed|banished)|cannot target this card)\b/gi,''))));
        return t ? t.faceUp ? 'Face-up target: ' + t.name : 'A Set card on the field' : '';
      }
      const target = /^target 1 (?:"([^"]+)" )?(Spell\/Trap|Spell|Trap|monster|card) in (your|your opponent's) GY$/i.exec(cost);
      if (!target || !/^(?:add it to your hand|banish it|shuffle it into the Deck)$/i.test(action)) return '';
      if ([...field(state.me),...field(state.opp)].some(t => visible(t) && /(?:cannot target|cannot be targeted|may not target)/i.test(t.record.effect))) return '';
      const candidates = state[target[3].toLowerCase() === 'your' ? side : other(side)].grave || [];
      const legal = candidates.find(t => visible(t) && (!target[1] || t.name.includes(target[1])) &&
        typeMatches(target[2], t) && !/cannot be|cannot target|unaffected/i.test(t.record.effect || '') &&
        (!/^add/i.test(action) || target[3].toLowerCase() === 'your' && !extraCard(t)));
      return legal ? cost + ' (' + legal.name + ')' : '';
    }
    const draw = /^draw (\d+) cards?(?:, then you can destroy the monster your opponent controls with the highest ATK \(your choice, if tied\))?$/i.exec(action);
    if (draw && p.deck >= Number(draw[1])) return 'Draw ' + draw[1] + ' with ' + p.deck + ' in Deck';
    const mill = /^send the top (\d+) cards? of (your|either player's) Deck to the GY$/i.exec(action);
    if (mill) {
      const size = mill[2].toLowerCase() === 'your' ? p.deck : Math.max(p.deck, state[other(side)].deck);
      return size >= Number(mill[1]) ? size + ' in Deck' : '';
    }
    if (/^add this card (?:from (?:the|your) GY )?to your hand$/i.test(action))
      return place === 'gy' && !extraCard(c) ? c.name + ' in the GY' : '';
    if (/^Special Summon this card(?: from your GY| in Defense Position)?(?:, but banish it when it leaves the field)?$/i.test(action)) {
      const forbid = /(?:cannot|can only|neither player can|may not) (?:be )?(?:special summon|summon)|must (?:first )?be .*Summoned|cannot use .*monster zone|negate .*summon|(?:only|up to) \d+ monsters?|cannot control|can only control/i;
      const locks = [...field(state.me),...field(state.opp)].some(t => visible(t) && forbid.test(t.record.effect)) ||
        history.some(q => announce.test(q.play) && (!q.record || forbid.test(q.record.effect)));
      return place === 'gy' && c.record.card_type === 'Monster' && !extraCard(c) && c.record.monster_color !== 'Ritual' &&
        !forbid.test(c.record.effect) && Array.isArray(p.monsters) && p.monsters.filter(Boolean).length < 5 && !locks ? 'In the GY with an open Main Monster Zone' : '';
    }
    if (/^(?:shuffle this card into the Deck|destroy this card)$/i.test(action)) return place === 'field' ? 'Face-up on the field' : '';
    if (/^(?:take \d+ damage|gain \d+ LP(?:, and if you do, your opponent pays \d+ LP)?|inflict \d+ damage to your opponent)$/i.test(action)) return action;
    const damage = /^each player takes damage equal to the number of (Fusion|Synchro|Xyz|Link|Ritual) Monsters on the field x (\d+)$/i.exec(action);
    if (damage) {
      const count = [p,state[other(side)]].flatMap(s=>[...s.monsters || [],...s.emz || []]).filter(t=>visible(t) &&
        t.record.monster_color?.toLowerCase() === damage[1].toLowerCase()).length;
      return count ? count + ' × ' + damage[2] + ' = ' + (count * Number(damage[2])) : '';
    }
    if (/^detach 1 material from this card or take \d+ damage$/i.test(action) && Number.isInteger(c.materials))
      return c.materials + ' materials attached';
    if (/^attach the top card of your opponent's Deck to this card$/i.test(action) && c.record.monster_color === 'Xyz' && state[other(side)].deck > 0) return state[other(side)].deck + ' in opposing Deck';
    const placeBack = /^place 1 (?:of your )?non-(\w+) "([^"]+)" monsters? (from your hand or GY|that is banished or in your GY),? in your Spell & Trap Zone as a face-up Continuous Trap$/i.exec(action);
    if (placeBack && Array.isArray(p.spells) && p.spells.filter(Boolean).length < 5) {
      const pool = [...p.grave || [],...(/banished/i.test(placeBack[3]) ? p.banished || [] : [])];
      const t = pool.find(t => visible(t) && t.record.card_type === 'Monster' && t.record.monster_color &&
        t.record.monster_color !== placeBack[1] && t.name.includes(placeBack[2]));
      return t ? t.name + ' and an open Spell & Trap Zone' : '';
    }
    if (/^shuffle up to \d+ cards from any GY\(s\) and\/or banishment into the Deck$/i.test(action)) {
      const t = [p,state[other(side)]].flatMap(seat=>[...seat.grave || [],...seat.banished || []]).find(visible);
      return t ? t.name + ' in a public pile' : '';
    }
    const add = /^add 1 (?:(?:"([^"]+)"|(\w+)) )?(monster|Spell\/Trap|Spell|Trap|card) from your (Deck or GY|GY|Deck or banishment|Deck) to your hand(?:, except (?:"([^"]+)"|a Level (\d+) monster))?$/i.exec(action);
    if (add) {
      const banished = /banishment/i.test(add[4]);
      const fits = t => !extraCard(t) && typeMatches(add[3], t) &&
        (!add[1] || t.name.includes(add[1])) && (!add[2] || t.record.type === add[2]) && t.name !== add[5] &&
        (!add[6] || Number(t.record.level) > 0 && Number(t.record.level) !== Number(add[6]));
      if (add[4].toLowerCase() === 'deck') {
        // Membership only. A publicly returned GY card is still in the Deck
        // until a card may have left it. Never inspect a deck list or position.
        const q = history.findLast(q => q.game === history.at(-1)?.game && (q.from === 'Deck' && (!q.fromWho || q.fromWho === side) ||
          q.to === 'Deck' && q.toWho === side || /^(?:Draw card|Mill|Attach top card from Deck)/.test(q.play) ||
          !q.mark && !q.from && !q.to && !/^(?:Life points|Attack directly)$/.test(q.play)));
        return q?.from === 'GY' && q.to === 'Deck' && q.toWho === side && q.key != null && q.name && q.record?.name === q.name &&
          /^To [BT] Deck$/.test(q.play) && fits(q) && p.deck > 0 ? q.name + ' publicly returned from GY with no subsequent Deck exit' : '';
      }
      const found = (p[banished ? 'banished' : 'grave'] || []).find(t => visible(t) && fits(t));
      return found ? found.name + (banished ? ' banished face-up' : ' in the GY') : '';
    }
    return '';
  }
  function typeMatches(type, card) {
    return /^card$/i.test(type) || type.toLowerCase().split('/').includes(card.record.card_type?.toLowerCase());
  }
  const extraCard = c => /^(?:Fusion|Synchro|Xyz|Link)$/i.test(c.record?.monster_color);
  function printedUse(p, W) {
    if (!p?.name || !announce.test(p.play) || p.record?.name !== p.name || p.use?.name !== p.name ||
        p.use.tier !== 'declared' || p.use.none) return null;
    const split = W.split(p.record);
    if (p.play !== 'Declare' && split?.activation?.n === p.use.n) return split.activation;
    return split?.effects.find(e => e.n === p.use.n && !e.options);
  }

  // A send can be a cost or material, and a summon can be only half a
  // resolution. Recognize standalone summons and single, terminal movements.
  function openBefore(history) {
    for (let i = history.length - 1; i >= 0; i--) {
      const p = history[i];
      if (p.mark || p.play === 'Normal Summon' || /^Set (?:ST|monster)$/.test(p.play)) return true;
      if (announce.test(p.play)) return false;
      if (arrived(p) && p.from === 'Deck' && p.name) {
        const source = history[i-1], W = watch || root.DBLiteWatch?.logic;
        if (source?.play === 'Declare' && monsterZone.test(source.from) && source.user === p.user && source.user === source.turnUser) {
          const fieldEffects = W.split(source.record)?.effects.filter(e=>e.activated && e.locations.includes('field'));
          const used = printedUse(source,W) || (fieldEffects?.length === 1 && fieldEffects[0]);
          const family = /^you can send 1 "([^"]+)" (card|monster|Spell|Trap) from your Deck to the GY\.$/i.exec(used?.action);
          if (used?.kind === 'ignition' && !used.cost && !used.options && family && p.record?.name === p.name &&
              p.name.includes(family[1]) && typeMatches(family[2],p)) return true;
        }
      }
      if (arrived(p) && /^S\d$/.test(p.from) && p.record?.card_type === 'Spell' && /^(?:Normal|Ritual)$/.test(p.record.type)) {
        const links = history.slice(0, i).filter(q => announce.test(q.play));
        const source = links.at(-1);
        if (same(source,p) && source.play === 'Activate ST' && source.user === source.turnUser && main(source.phase)) return true;
      }
    }
    return false;
  }
  function terminal(event, history, W) {
    const prev = history.at(-1);
    if (summon.test(event.play) && event.from === 'Extra Deck' && event.to === 'EMZ' && arrived(prev) && monsterZone.test(prev.from)) {
      const source = history.at(-2);
      if (source?.play === 'Declare' && same(prev,source) && source.user === event.user && source.from === prev.from &&
          openBefore(history.slice(0,-2))) {
        const effects = W.split(source.record)?.effects.filter(e=>e.activated && e.locations.includes('field'));
        const used = printedUse(source,W) || (effects?.length === 1 && effects[0]);
        const family = /^Special Summon 1 "([^"]+)" monster from your Extra Deck to the Extra Monster Zone\.$/i.exec(used?.action);
        if (family && /^you can Tribute this card$/i.test(used.cost) && event.name?.includes(family[1])) return true;
      }
    }
    if (main(event.phase) && event.play === 'Normal Summon' && event.user === event.turnUser &&
        event.from === 'Hand' && (openBefore(history) || !history.some(p => announce.test(p.play) &&
          (!p.record || /(?:normal|tribute) summon/i.test(p.record.effect))))) return true;
    if (main(event.phase) && summon.test(event.play) && event.user === event.turnUser && event.from === 'Extra Deck' &&
        /^(?:Link|Synchro|Xyz)$/.test(event.record?.monster_color) && openBefore(history)) return true;
    // A named Ritual Spell and the recorded Tributes/banishes can establish
    // which step of the resolution the Ritual Summon represents.
    if (summon.test(event.play) && main(event.phase) && event.from === 'Hand' && event.record?.monster_color === 'Ritual') {
      const i = history.findLastIndex(p => p.play === 'Activate ST');
      const source = history[i], payments = history.slice(i+1);
      if (source?.record?.type === 'Ritual' && source.user === event.user && source.user === event.turnUser &&
          payments.length && payments.every(p => p.who === event.who && p.record?.card_type === 'Monster' &&
            (arrived(p) && p.from === 'Hand' || p.play === 'Banish' && p.from === 'GY')) &&
          (payments.reduce((sum,p) => sum + Number(p.record.level),0) >= Number(event.record.level) ||
           payments.length === 1 && new RegExp('(?:^|\\. )If you Ritual Summon exactly 1 Level ' + Number(event.record.level) +
             ' Ritual Monster with a card effect that requires use of monsters, this card can be used as the entire Tribute\\.(?:$| )','i').test(payments[0].record.effect))) {
        const ritual = /^This card can be used to Ritual Summon ("[^"]+"(?: or "[^"]+")*)\. You must also Tribute monsters from your hand or field, and\/or banish monsters from your GY, whose total Levels equal or exceed its Level\.(?: If this card is in your GY:|$)/i.exec(source.record.effect);
        if (ritual && ritual[1].split(' or ').includes('"'+event.name+'"')) return true;
      }
    }
    const used = printedUse(prev, W);
    if (!used || prev.user !== event.user || !openBefore(history.slice(0, -1)) || used.cost || used.options) return false;
    const action = bare(used.action);
    if (arrived(event)) {
      if (event.from === 'Deck' && /^(?:send the top card of your Deck to the GY|send 1 card from your Deck to the GY)$/i.test(action)) return true;
      if (event.from === 'Hand' && /^(?:discard 1 card|send 1 card from your hand to the GY)$/i.test(action)) return true;
    }
    if (event.to === 'Banished' && event.from === 'GY' && /^banish 1 card from your GY$/i.test(action)) return true;
    if (!summon.test(event.play)) return false;
    const ss = /^Special Summon (this card|1 monster) from your (hand|GY)\.?$/i.exec(action);
    return !!ss && event.from.toLowerCase() === ss[2].toLowerCase() && (ss[1] !== 'this card' || same(prev, event));
  }
  // DB can implement one instruction with several drags. A monster staged in
  // its owner's zone on the way to a Spell Zone was never the summoned copy.
  // Recognize only the two printed destinations and both actual public copies.
  function placedSummon(recent, state, W) {
    const last = recent.at(-1);
    if (!/^(?:Move|To GY|To ST|SS ATK|SS DEF)$/.test(last.play)) return null;
    const i = recent.findLastIndex(p => p.play === 'Activate ST');
    const source = recent[i];
    if (!source || !main(source.phase) || source.user !== source.turnUser || source.record?.type !== 'Normal' ||
        !['me','opp'].includes(source.who)) return null;
    const e = printedUse(source,W);
    const m = /^choose 2 "([^"]+)" monsters in your Extra Deck, [^.;:]+?, Special Summon 1 of them in your opponent's Main Monster Zone, and place the other in your Spell & Trap Zone as a face-up Continuous Spell\.$/i.exec(e?.action);
    if (!m) return null;
    const moving = new Map(), summons = new Map();
    for (const p of recent.slice(i+1)) {
      if (p.play === 'Target card' || p.play === 'Declare' && same(p,source) && !moving.size) continue;
      if (/^To (?:ATK|DEF)$/.test(p.play) && moving.has(p.key) && p.from === p.to && p.toWho === moving.get(p.key).toWho) continue;
      if (moving.size && arrived(p) && same(p,source) && p.from === source.to) continue;
      // Responses to this Normal Spell precede its resolution. An unrelated
      // hand discard before either placement cannot be one of its two cards.
      if (!moving.size && p.from === 'Hand' && arrived(p) && p.record?.name === p.name &&
          !/negate|cannot (?:activate|Special Summon)|place .*Spell & Trap Zone/i.test(p.record.effect)) continue;
      if (p.who !== source.who || !p.name?.includes(m[1]) || p.key == null) return null;
      if (p.from === 'Extra Deck' && p.fromWho === source.who && /^(?:SS ATK|SS DEF|To ST)$/.test(p.play)) {
        if (moving.has(p.key)) return null;
        if (summon.test(p.play)) summons.set(p.key,p);
      } else if (p.play !== 'Move' || !moving.has(p.key) || moving.get(p.key).to !== p.from) return null;
      moving.set(p.key,p);
    }
    if (moving.size !== 2) return null;
    const end = [...moving.values()], receiver = other(source.who);
    const body = end.find(p => p.toWho === receiver && /^M[1-5]$/.test(p.to));
    const back = end.find(p => p.toWho === source.who && /^S[1-5]$/.test(p.to));
    if (!body || !back || !summons.has(body.key) ||
        !state[receiver].monsters?.some(c=>visible(c) && same(body,c)) ||
        !state[source.who].spells?.some(c=>visible(c) && same(back,c))) return null;
    return { ...summons.get(body.key), toWho:receiver, to:body.to };
  }
  // The retired Ritual Spell is the end of the activation even when the
  // players moved the summoned monster before dragging the Tributes.
  function ritualCleanup(recent, W) {
    const retired = recent.at(-1);
    if (!arrived(retired) || retired.record?.type !== 'Ritual' || !/^S[1-5]$/.test(retired.from)) return null;
    const i = recent.findLastIndex(p => p.play === 'Activate ST' && same(p,retired));
    if (i < 0) return null;
    const steps = recent.slice(i+1,-1).filter(p => !(p.play === 'Declare' && same(p,retired)));
    const summoned = steps.filter(p => summon.test(p.play));
    if (summoned.length !== 1) return null;
    const event = summoned[0];
    if (event.record?.monster_color !== 'Ritual') return null;
    if (!terminal(event,[recent[i],...steps.filter(p=>p !== event)],W)) return null;
    return [event,...steps.filter(arrived)];
  }
  // A single Normal Spell at chain link one has finished when its own
  // effect's transfers are on the board and that spell is sent to the GY.
  // Conditions beginning "If" can now see the whole resolution, including
  // a material sent before the Fusion Summon. Never use this for "When".
  function spellCleanup(recent, W) {
    const retired = recent.at(-1);
    if (!arrived(retired) || retired.record?.type !== 'Normal' || retired.record.card_type !== 'Spell' ||
        !main(retired.phase) || !/^S[1-5]$/.test(retired.from)) return null;
    const i = recent.findLastIndex(p => p.play === 'Activate ST' && same(p,retired));
    if (i < 0 || recent[i].user !== retired.turnUser || recent[i].to !== retired.from) return null;
    const e = printedUse(recent[i],W);
    if (!e?.action || e.options || e.cost) return null;
    const steps = recent.slice(i+1,-1).filter(p => !(p.play === 'Declare' && same(p,retired)));
    if (!steps.length || steps.some(p=>p.who !== retired.who || !p.name || p.key == null)) return null;
    const body = bare(e.action);
    if (/^send (?:1 [^.;:]+|the top card) from your (?:Extra )?Deck to the GY$|^send the top card of your Deck to the GY$/i.test(body) &&
        steps.length === 1 && arrived(steps[0]) && steps[0].from === (/Extra Deck/i.test(body) ? 'Extra Deck' : 'Deck')) return [...steps,retired];
    if (!/^Fusion Summon 1 (?:"[^"]+" )?Fusion Monster from your Extra Deck, using monsters from (?:your hand or field|either field)\.?$/i.test(body)) return null;
    const summoned = steps.filter(p=>summon.test(p.play));
    if (summoned.length !== 1 || summoned[0].from !== 'Extra Deck' || summoned[0].record?.monster_color !== 'Fusion' ||
        steps.length < 3 || !steps.every(p=>p === summoned[0] || arrived(p) && (p.from === 'Hand' || monsterZone.test(p.from)))) return null;
    return [...steps,retired];
  }
  // A third, unrelated play cannot certify missed timing. Bind the specific
  // event AND the next action to one announced effect's sequential instructions.
  function sequential(history, W) {
    const [source, event, next] = history.slice(-3);
    if (!source || !event || !next || !openBefore(history.slice(0, -3)) || source.user !== event.user ||
        event.user !== next.user || next.play !== 'Draw card' || next.from !== 'Deck' || next.to !== 'Hand') return null;
    const e = printedUse(source, W);
    if (!e || e.cost || e.options) return null;
    const m = /^(send 1 card from your hand to the GY|discard 1 card|Special Summon 1 monster from your GY), then draw 1 card$/i.exec(bare(e.action));
    if (!m || !(arrived(event) && event.from === 'Hand' && !/^special/i.test(m[1]) ||
        summon.test(event.play) && event.from === 'GY' && /^special/i.test(m[1]))) return null;
    return { event, clause: e.action };
  }
  function row(c, e, kind, evidence, when, window, side) {
    const short = kind === 'delayed' ? e.action.split(/during the End Phase of this turn, /i).at(-1) : bare(e.action);
    const first = short.split(/[,.;]/)[0].trim();
    let detail = first && first.length <= 58 && !/^(?:it|add it|banish it|shuffle it|return it|destroy it)\b/i.test(first) ? first[0].toLowerCase()+first.slice(1) : '';
    const printed = e.text.replace(/\s+/g, ' ');
    if (side === 'opp') {
      // Translate once so "your opponent's Deck" becomes "your Deck". Keep names literal.
      const pronouns = { "your opponent's": 'your', 'your opponent': 'you', your: 'their', you: 'they' };
      detail = detail.replace(/["“][^"”]*["”]|\b(?:your opponent(?:['’]s)?|your|you)\b/gi,
        word => pronouns[word.toLowerCase().replace('’', "'")] ?? word);
    }
    const label = kind === 'timing' ? 'may have missed timing' : kind === 'mandatory' ? 'mandatory effect' : kind === 'delayed' ? 'End Phase effect' : 'optional effect';
    return { sure: true, id: c.id, key: c.key, name: c.name, n: e.n, side, kind, window: window.i,
      text: (side === 'opp' ? 'Watch for ' : '') + c.name + ' — ' + label + (detail && kind !== 'timing' ? ' (' + detail + ')' : ''),
      why: [side === 'opp' ? printed + " (their card's text)" : printed, evidence].filter(Boolean).join(' · '), until: when };
  }
  const phaseEnd = 'Until used, the phase ends, or the log no longer establishes an open window';
  const eventEnd = 'Until used or the next game action or phase';
  // Phase triggers need not be taken together. After a different copy's
  // uncontested, declared self-recovery has finished, the phase is open again.
  function phaseAtRest(recent, W) {
    if (recent[0]?.mark !== 'phase' || !['EP','SP'].includes(recent[0].phase)) return false;
    for (let i=1;i<recent.length;i+=2) {
      const source = recent[i], finish = recent[i+1];
      if (source.play !== 'Declare' || source.from !== 'GY' || finish?.play !== 'To hand' ||
          finish.from !== 'GY' || finish.to !== 'Hand' || !same(source,finish) || source.who !== finish.who) return false;
      const print = printedUse(source,W);
      if (!print || !inPhase.test(print.condition) || print.cost || !/^add this card (?:from (?:the|your) GY )?to your hand$/i.test(bare(print.action))) return false;
    }
    return true;
  }
  // Floating effects survive their source. A declaration alone cannot certify
  // resolution. Require the exact immediate instruction to have happened too.
  function delayed(today, state, W) {
    const rows = [];
    for (let i = 0; i < today.length - 1; i++) {
      const source = today[i], next = today[i + 1];
      if (source.who !== 'me' || source.user !== state.me.name || source.key == null || source.id == null ||
          source.phase === 'EP' || !announce.test(source.play) || !openBefore(today.slice(0, i))) continue;
      const e = printedUse(source, W);
      if (!e || e.options || next.turn !== source.turn) continue;
      const later = /^during the End Phase of this turn, (.+)\.$/i.exec(e.action);
      if (later && /^you can activate this effect$/i.test(e.cost) && source.acknowledged && next.mark === 'phase' &&
          source.play === 'Declare' && same(today[i-1],source) && eventPlace(e.condition,today[i-1]) === 'field' &&
          terminal(today[i-1],today.slice(0,i-1),W) &&
          !today.slice(i+1).some(p => p.record && monsterZone.test(p.from) && restricted(p.record.effect))) {
        const proof = eligibleAction({ action:later[1],cost:'' },state,'me',source,'field');
        if (proof) rows.push(row(source,e,'delayed','Opponent acknowledged the summon trigger; the phase advanced · '+proof,phaseEnd,source,'me'));
      }
      if (e.cost || next.phase !== source.phase) continue;
      const clause = /^(.+?)\. During the End Phase of this turn, (.+)\.$/i.exec(e.action);
      if (!clause) continue;
      const drew = next.user === source.user && next.play === 'Draw card' && next.from === 'Deck' && next.to === 'Hand' &&
        /^(?:you can )?draw (?:1 card|until you have \d+ cards in your hand(?:, also for the rest of this turn after this card resolves, your opponent takes no damage)?)$/i.test(clause[1]);
      const turned = /^change all face-up monsters on the field to face-down Defense Position$/i.test(clause[1]) &&
        /^(?:Set monster|Turn face-down)$/.test(next.play) && monsterZone.test(next.from) && next.from === next.to;
      if (!drew && !turned) continue;
      let proof = '';
      if (/^send your entire hand to the GY$/i.test(clause[2]) && state.me.hand?.length) proof = state.me.hand.length + ' in hand';
      else if (/^change as many face-down Defense Position monsters your opponent controls as possible to face-up Defense Position, then your opponent draws cards equal to the number of monsters changed face-up by this effect$/i.test(clause[2]) &&
          [...state.opp.monsters || [],...state.opp.emz || []].some(c => c?.faceUp === false && c.position === 'def')) proof = 'Opposing face-down Defense Position monster';
      else if (/^(?:draw \d+ cards?|take \d+ damage|gain \d+ LP|inflict \d+ damage to your opponent)$/i.test(clause[2]))
        proof = eligibleAction({ action: clause[2], cost: '' }, state, 'me', source, '');
      if (proof) rows.push(row(source, e, 'delayed', (drew ? 'Draw observed' : 'Monster turned face-down') + ' this turn · ' + proof, phaseEnd, source, 'me'));
    }
    return rows;
  }
  function reminders(state, plays) {
    const W = watch || root.DBLiteWatch?.logic;
    if (!W || !state?.me || !state.opp || state.over || !Array.isArray(plays)) return [];
    const turn = state.turn, last = plays.at(-1);
    if (!state.replay && state.game != null && last && state.game !== last.game) return [];
    if (!turn?.n || !last || turn.n !== last.turn || !turn.name || turn.name !== last.turnUser ||
        !['M1','M2','EP','SP','DP'].includes(turn.phase) || last.phase !== turn.phase) return [];
    const side = turn.name === state.me.name ? 'me' : turn.name === state.opp.name ? 'opp' : '';
    if (!side || state.me.name === state.opp.name) return [];
    if (last.mark && (last.mark !== 'phase' || !['EP','SP'].includes(last.phase))) return [];
    if (last.mark !== 'phase' && !(summon.test(last.play) || arrived(last) || /^(?:Banish(?: 2)?|Draw card|Move|To ST|To hand)$/.test(last.play))) return [];
    if (!last.mark && state.replay && last.pos !== (state.responsePos ?? state.pos)) return [];
    const now = W.nowOf(state, plays);
    const today = plays.filter(p => p.game === now.game && p.turn === now.turn);
    const recent = today.slice(today.findLastIndex(p => p.mark === 'phase'));
    const phase = phaseAtRest(recent,W);
    if (!today.some(p => p.mark === 'turn') || phase && today.filter(p => p.mark === 'phase' && p.phase === last.phase).length !== 1) return [];
    const fields = [...field(state.me), ...field(state.opp)];
    const placed = !phase && placedSummon(recent,state,W);
    const older = plays.filter(p => p.game === now.game && p.turn < now.turn && announce.test(p.play) &&
      (/rest of (?:this|the) duel/i.test(p.record?.effect) || p.turn === now.turn-1 && /next turn/i.test(p.record?.effect)) && restricted(p.record?.effect));
    // A lock on monster effects by Attribute (Dominus) binds one player's matching monsters only: it is applied card by card below.
    const holds = W.lingering(plays,now), locked = (name, c) => typeof W.lockedFor === 'function' && W.lockedFor(holds, name, c);
    if (fields.some(c => c.faceUp !== false && fieldRestriction(c, W, !!placed)) || today.some(p => pastRestriction(p,W)) ||
        holds.some(r => !W.monsterLock?.(r.text) && restricted(r.text))) return [];
    if (!recent[0]?.mark) return [];
    const note = last.play === 'Draw card' && sequential(recent, W);
    const ritual = !phase && ritualCleanup(recent,W);
    const settled = !phase && !ritual && spellCleanup(recent,W);
    const events = ritual || settled || [note ? note.event : placed || last];
    if (!phase && !note && !placed && !ritual && !settled && !terminal(last, recent.slice(0, -1), W)) return [];
    const ledger = W.ledger(plays, now);
    const rows = phase && last.phase === 'EP' ? delayed(today, state, W).filter(r => {
      const source = today.find(p=>p.i === r.window);
      return !older.some(p=>earlierLock(p,r.side,source.record));
    }) : [];
    for (const who of ['me','opp']) {
      const p = state[who];
      const places = [['field',field(p)], ['gy',p.grave || []], ['banished',p.banished || []]];
      for (const [place,cards] of places) for (const c of cards) {
        if (!visible(c)) continue;
        const event = phase ? recent[0] : events.find(p => same(p,c) && p.toWho === who);
        if (!event) continue;
        if (activationCap(fields,today,who,c) || older.some(p=>earlierLock(p,who,c.record))) continue;
        if (!(place === 'field' && /-(?:s\d|f)$/.test(c.zone)) && locked(p.name, c)) continue;
        const print = W.split(c.record);
        for (const e of print?.effects || []) {
          if (!e.condition || e.options || e.pendulum || place === 'field' &&
              (c.record.card_type === 'Monster') !== /-(?:m\d|ll|lr)$/.test(c.zone)) continue;
          const expected = phase ? phasePlace(e.condition, who, { ...turn, side }, today, c, p, state, ledger) : eventPlace(e.condition, event);
          if (expected !== place || !availableLimit(ledger, p.name, c, e, plays.some(q => q.game === now.game && q.turn === 1 && q.mark === 'turn'))) continue;
          // A manual player may have applied the first trigger without a
          // Declare entry. Its repeated, name-limited window is uncertain.
          if (!phase && e.opt?.kind === 'hard' && today.some(q => q.i < event.i && q.name === c.name &&
              (q.toWho === who || q.who === who) && eventPlace(e.condition,q))) continue;
          if (phase && !e.locations.includes(place)) continue;
          if ((settled || ritual && event !== ritual[0]) && /^when /i.test(e.condition)) continue;
          const missed = note && /^when /i.test(e.condition) && optional(e);
          const proof = eligibleAction(e, state, who, c, place,plays);
          if (!proof) continue;
          rows.push(row(c, e, missed ? 'timing' : optional(e) ? 'optional' : 'mandatory',
            note ? note.clause + ' · the draw followed · ' + proof : proof, phase ? phaseEnd : eventEnd, event, who));
        }
      }
    }
    const priority = { mandatory: 0, delayed: 1, optional: 2, timing: 3 };
    return rows.sort((a,b) => priority[a.kind] - priority[b.kind] || Number(a.side === 'opp') - Number(b.side === 'opp') ||
      String(a.key).localeCompare(String(b.key)) || a.n - b.n).slice(0, 2);
  }
  const api = { reminders };
  if (common) module.exports = api;
  else root.DBLiteReminders = api;
})(globalThis);
