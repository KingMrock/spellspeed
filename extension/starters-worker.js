/* Spellspeed, GPL-3.0-only. Dedicated worker. Each copy has a stable slot within this deck. */
(() => {
  'use strict';
  const r = globalThis.starterReader;
  const field = zone => zone === 'summoned' || zone === 'normal' || zone === 'field';
  const monster = card => card.card_type === 'Monster';
  const nameOf = (text, names) => text.replace(/§(\d+)§/g, (_, n) => names[n]);
  const unmask = (card, text) => nameOf(text, r.cardClauses(card).names);
  const fromDeck = card => r.extraDeckMonster(card) ? 'extra' : 'deck';
  const compare = (a, b) => Number(!!a.chance) - Number(!!b.chance) || a.rank - b.rank;
  const noEffects = /\b(?:its|their) effects (?:are|is) negated\b|\bnegate (?:its|their) effects\b|\bwith (?:its|their) effects negated\b/i;

  // Only accept words accounted for by the matcher or by a source, destination or choice
  // handled below. An unknown qualifier on an otherwise recognizable card is still an obligation.
  function understood(text, cards) {
    let rest = text.replace(/"§\d+§"/g, ' ')
      .replace(/\b(?:a|an|one|1) of the (?:Fusion|Synchro) Materials whose name is (?:specifically )?(?:mentioned|listed) on that (?:monster|card)\b/gi, ' ')
      .replace(/\b(?:whose|with the) (?:same )?Rank as this card's (?:original )?Level\b/gi, ' ')
      .replace(/\b(?:from|in|of) (?:your|the) (?:face-up |Main |Extra )?(?:Deck|hand|field|GY|Graveyard|banishment)\b/gi, ' ')
      .replace(/\bto (?:your|the) (?:hand|GY|Graveyard|field)\b/gi, ' ')
      .replace(/\b(?:face-up|face-down) (?:Attack|Defense) Position\b|\b(?:Attack|Defense) Position\b/gi, ' ')
      .replace(/\b(?:Level|Rank|Link(?: Rating)?)\s*[- ]?\d+(?: or (?:lower|higher|less|more))?\b/gi, ' ')
      .replace(/\b(?:up to )?\d+ (?:ATK|DEF)\b/gi, ' ')
      .replace(/\b(?:add|special summon|send|set|place|banish|destroy|take|directly|either|that mentions?|mentions?|ignoring (?:its|their) Summoning conditions|except|and either)\b/gi, ' ')
      .replace(/\b(?:cards?|monsters?|spells?|traps?|Tuners?|tokens?|Level|ATK|DEF|hand|Deck|field|GY|Graveyard|banishment|Face-up|face-down|in|it|them|or|and|of|to|with|an?|one|up to|1|non)\b/gi, ' ')
      .replace(/\b(?:Normal|Effect|Ritual|Fusion|Synchro|Xyz|Link|Pendulum|Equip|Continuous|Quick-Play|Counter|FLIP|Flip|Gemini|Spirit|Toon|Union|LIGHT|DARK|EARTH|WATER|FIRE|WIND|DIVINE)\b/g, ' ');
    for (const type of new Set(cards.filter(monster).map(c => c.type).filter(Boolean))) rest = rest.replaceAll(type, '');
    return !rest.replace(/[\s,()/&-]/g, '');
  }

  // Consume the entire cost. Unknown quantities, conjunctions and destinations have no transition.
  function payment(card, cost, cards) {
    const text = cost.trim().replace(/^(?:you can|you may)\s+/i, '');
    if (!text) return [];
    const parts = text.split(/,\s*|\s+and\s+(?=pay|detach|tribute|discard|banish|send|reveal)/i), result = [];
    for (const part of parts) {
      let match;
      if ((match = /^pay (\d+|half your) (?:LP|Life Points)$/i.exec(part))) result.push({ lp: match[1] });
      else if ((match = /^detach (\d+) (?:Xyz )?materials? from this card$/i.exec(part))) result.push({ detach: +match[1] });
      else if ((match = /^(discard|tribute|banish|send|reveal) this card(?: from (?:your|the) (hand|GY|graveyard|field))?(?: to the (?:GY|graveyard))?$/i.exec(part))) {
        result.push({ self: true, verb: match[1].toLowerCase(), from: match[2]?.toLowerCase() });
      } else if ((match = /^(send|banish|reveal|tribute) (\d+|a|an|one) (.+?) (from your (?:Main |Extra )?Deck|in your Extra Deck|you control)(?: to the (?:GY|Graveyard))?$/i.exec(part))) {
        const [, verb, n, description, place] = match;
        if (/\b(?:except|other|with|different|face-up|whose)\b/i.test(description)) return null;
        const generic = /^(card|monster|spell|trap)s?$/i.exec(description);
        const kind = r.fetchPhrase(description, r.cardClauses(card).names, '', true);
        if (!kind && !generic || !understood(description, cards)) return null;
        const ids = cards.filter(c => generic ? generic[1].toLowerCase() === 'card' || c.card_type.toLowerCase() === generic[1].toLowerCase()
          : r.fetchRank(c, kind, true) < Infinity).map(c => c.id);
        result.push({ ids, count: Number(n) || 1, zone: /control/i.test(place) ? 'field' : /extra/i.test(place) ? 'extra' : 'deck', verb: verb.toLowerCase() });
      } else return null;
    }
    return result;
  }

  // Access can recognize a target in one clause of a larger effect. Prove the selected resolution
  // separately. Unmodeled mandatory operations must never silently disappear between handoffs.
  function compileEffect(card, target, phrase, cards, extra) {
    const effect = phrase.effect;
    if (!effect || phrase.dependent || phrase.copiedRitual || phrase.extraFaceUp || phrase.procedure) return null;
    let body = effect.own || effect.text;
    if (effect.own && /\b(?:pay|send|discard|tribute|detach|remove|banish|target)\b/i.test(effect.text.slice(0, -effect.own.length))) return null;
    if (body.includes(':')) body = body.slice(body.indexOf(':') + 1);
    else if (effect.condition && body.startsWith(effect.condition)) body = body.slice(effect.condition.length).replace(/^,\s*/, '');
    const halves = body.split(';');
    if (halves.length > 2) return null;
    const costs = payment(card, halves.length === 2 ? halves[0] : '', cards);
    if (!costs) return null;
    if (halves.length === 2 && phrase.clause && !halves[1].includes(phrase.clause)) return null;
    if (r.cardClauses(card).effects.some(e => e !== effect && e.text.startsWith(effect.text + ' '))) return null;
    const printed = unmask(card, effect.text);
    let resolution = halves.at(-1).trim().replace(/^(?:you can|you may)\s+/i, '');
    // A listed material needs an actual revealable Extra Deck card in this state.
    if (phrase.listed) {
      const eligible = r.listedBy(target).filter(c => cards.includes(c) && String(c.monster_color).includes(phrase.listed.frame) &&
        (!phrase.listed.by || r.fetchRank(c, phrase.listed.by) < Infinity));
      if (!eligible.length) return null;
      costs.push({ ids: eligible.map(c => c.id), count: 1, zone: 'extra', verb: 'reveal' });
      resolution = resolution.replace(/^reveal 1 [^;]+? in your Extra Deck and /i, '');
    }
    const blocked = r.forbidsStep(target, phrase) || noEffects.test(printed);
    const lock = resolution.match(/, (?:also |but )?you cannot Special Summon(?: monsters)? from the Extra Deck(?: for the rest of this turn)?,? except (.+?)(?:,? (the turn you activate this (?:card|effect)))?$/i);
    if (lock && !understood(lock[1], cards)) return null;
    if (lock) resolution = resolution.slice(0, lock.index);
    const locks = !!lock;
    if (extra) resolution = resolution.replace(/,? (?:and if you do, )?attach this card to (?:it|that monster) as material/i, '')
      .replace(/\s*\(?this is treated as an? \w+ Summon\)?/i, '');
    // These clauses affect attacks or the End Phase; all successor plays here are in the Main Phase.
    let endDestruction = false;
    if (/, but it cannot attack, also it is destroyed during the End Phase\s*$/i.test(resolution)) {
      resolution = resolution.replace(/, but it cannot attack, also it is destroyed during the End Phase\s*$/i, '');
      endDestruction = true;
    }
    const excavate = /^excavate the top (\d+) cards of your Deck, (?:and if you do, )?(?:you can )?add 1 excavated (.+?) to your hand, also place the rest on the bottom of your Deck$/i.exec(resolution);
    if (excavate) resolution = 'add 1 ' + excavate[2] + ' from your Deck to your hand';
    const discard = /,?\s+(?:(?:and if you do,? |then |and )discard) (?:1|one) card$/i;
    const discardAfter = discard.test(resolution);
    resolution = resolution.replace(discard, '').replace(/,?\s+(?:then |and )?you can (?:equip|destroy|add|draw) .+$/i, '');
    // The optional parts above can be declined. A later compulsory operation cannot.
    if (/\b(?:then|also|and if you do|by (?:banishing|sending)|equal to|different name|declare|unless|for each|instead|your opponent chooses|depending on)\b|,\s*and (?!either\b)|\band (?:discard|send|destroy|tribute|draw|banish|pay|attach|reveal|add \d|Special Summon \d)\b/i.test(resolution)) return null;
    if (!/^(?:add|special summon|send|set|place|banish|destroy|take|excavate|look at)\b/i.test(resolution)) return null;
    if (/\b(?:add|summon|send|set|place|banish|destroy|take) (?:[2-9]\d*|two|three|both|all)\b|\band (?:1|one) (?!of\b)/i.test(resolution)) return null;
    if (phrase.action === 'set' && monster(target) && /\bSpell (?:&|and) Trap Zone\b/i.test(printed)) return null;
    if (!understood(resolution, cards) || /\bexcept (?!for "§|"§)/i.test(resolution)) return null;
    const place = phrase.destroy ? 'destroyed' : phrase.action === 'summon' && /in face-down Defense Position/i.test(printed) && !/or face-down Defense Position/i.test(printed) ? 'set' : r.PLACE[phrase.action];
    const rank = r.fetchRank(target, phrase);
    if (!Number.isFinite(rank) || !place) return null;
    const limits = card.effect || '';
    const shared = r.onlyOneEffect(card) || /only activate 1 "[^"]+" per turn/i.test(limits);
    const opt = shared ? card.name : /only use (?:each|this|the following).*once per turn/i.test(limits)
      ? card.name + '|' + printed : '';
    const barred = /\byou cannot (Normal Summon\/Set or Special Summon|Special Summon|Normal Summon|Summon)(?: other)? monsters?\b[^.,]*?\bthe turn you activate this (?:card|effect)\b(?!,?\s*except)/i.exec(limits)?.[1] || '';
    return { card, target, phrase, printed, costs, barred, retroactive: !!lock?.[2], place, rank, blocked, locks, discardAfter, opt, endDestruction, excavate: Number(excavate?.[1] || 0),
      kind: extra?.summon || phrase.summon, attach: !!extra?.material, extra: !!extra,
      final: r.accessActions[fromDeck(target) === 'extra' ? 'extra' : 'main'].has(phrase.action),
      chance: r.chanceOf(effect), late: /End Phase/i.test(effect.condition) };
  }

  function prepare({ cards, main, extra, actions }) {
    globalThis.Cards = cards;
    for (const deck of ['main', 'extra']) r.setAccessActions(actions[deck], deck);
    const byId = new Map(cards.map(c => [c.id, c]));
    const slots = [...main, ...extra].map(id => byId.get(id));
    const moves = new Map(), back = new Map();
    function add(move) {
      moves.get(move.card.id).push(move);
      back.get(move.target.id).add(move.card.id);
    }
    for (const card of cards) { moves.set(card.id, []); back.set(card.id, new Set()); }
    for (const card of cards) for (const target of cards) {
      const specials = r.extraDeckMonster(target) ? r.lineSummons(card, target) : [];
      for (const phrase of new Set([...r.accessPhrases(card, target, r.bridgeActions(target)), ...specials.map(s => s.phrase)])) {
        const special = specials.find(s => s.phrase === phrase);
        if (!special && !r.summonsAlone(phrase, target)) continue;
        const move = compileEffect(card, target, phrase, cards, special);
        if (move) add(move);
      }
    }
    // A procedure and the body the opener searches/summons for it fit in one handoff, as in the
    // two-step catalog. Try actual field materials at use time, including survivors of earlier steps.
    for (const target of cards.filter(r.extraDeckMonster)) {
      const kind = /Xyz|Synchro|Link/.exec(target.monster_color)?.[0].toLowerCase();
      const recipeText = r.materialLine(target);
      if (!kind || !/"/.test(recipeText)) continue;
      // Summon Lab also has hypothetical materials (equipped, face-down, in another zone).
      // This search can certify only its face-up bodies and their printed characteristics.
      const descriptors = recipeText.replace(/"[^"]+"/g, '').replace(/\d+\+?|\+|\bincluding\b|\bor more\b/gi, '');
      if (!understood(descriptors, cards)) continue;
      const base = r.materialRecipe(target);
      if (!base) continue;
      // Alternative procedures carry additional timing and cost text that the material matcher skips.
      const recipes = [base].filter(recipe => !recipe.procedure);
      const eligible = cards.filter(c => monster(c) && !/cannot be used as|can only be used as|if this card is used as/i.test(c.effect) && recipes.some(recipe => r.assignMaterials(recipe, [c], false)));
      const pairs = new Set();
      const signature = materials => materials.map(c => c.id).sort().join(',');
      for (let i = 0; i < eligible.length; i++) {
        for (const materials of [[eligible[i]], ...eligible.slice(i).map(b => [eligible[i], b])]) {
          if (recipes.some(recipe => r.materialTotalsFit(recipe, materials, true) && r.assignMaterials(recipe, materials, true))) pairs.add(signature(materials));
        }
      }
      for (const card of cards) {
        const helpers = moves.get(card.id).filter(m => !m.procedure && eligible.includes(m.target) && ['hand', 'summoned'].includes(m.place));
        if (eligible.includes(card) || helpers.length) add({ card, target, kind, pairs, helpers, procedure: true, rank: 0, chance: '', final: false });
      }
    }
    for (const ways of moves.values()) ways.sort(compare);
    return { byId, slots, main, moves, back };
  }

  // Positions are immutable between branches. Attached cards name their host slot. The active
  // handoff carries its summon provenance and trigger, so two identical prints can have different histories.
  function canonical(state, slots) {
    const piece = i => [slots[i].id, state.zones[i], state.zones.flatMap((z, j) => z === '@' + i ? [slots[j].id] : []).sort()];
    return JSON.stringify([piece(state.active), state.zones.flatMap((z, i) => z[0] === '@' || i === state.active ? [] : [piece(i)]).sort(),
      state.kind, state.normal, state.noSpecial, state.summoned, state.late, state.mainOnly, state.lp, state.blocked, state.genericOK, state.used, state.locks, !!state.chances.length]);
  }
  function initial(index, active, expired) {
    const zones = index.slots.map(fromDeck);
    zones[active] = 'hand';
    return { zones, active, expired, normal: true, noSpecial: false, summoned: [], late: false, kind: '', lp: 8000, blocked: false, genericOK: false,
      used: [], locks: [], steps: [], chances: [] };
  }
  function spend(zones, slot, verb) {
    if (verb === 'reveal') return;
    zones[slot] = verb === 'banish' ? 'banished' : 'gy';
    for (let i = 0; i < zones.length; i++) if (zones[i] === '@' + slot) zones[i] = 'gy';
  }
  function* pay(index, state, costs, paid = [], n = 0) {
    if (state.expired()) return;
    if (n === costs.length) { yield { state, paid }; return; }
    const cost = costs[n], source = state.active;
    if (cost.lp) {
      const amount = cost.lp === 'half your' ? Math.floor(state.lp / 2) : Number(cost.lp);
      if (amount < state.lp) yield* pay(index, { ...state, lp: state.lp - amount }, costs, [...paid, { lp: amount }], n + 1);
      return;
    }
    const count = cost.detach || cost.count || 1;
    const choices = state.zones.flatMap((z, i) => {
      if (cost.self) {
        if (i !== source || cost.verb === 'send' && ['gy', 'destroyed'].includes(z) || cost.verb === 'banish' && z === 'banished' || cost.verb === 'discard' && z !== 'hand' || cost.verb === 'tribute' && !field(z)) return [];
        const from = cost.from === 'graveyard' ? 'gy' : cost.from;
        return !from || (from === 'field' ? field(z) : from === z) ? [i] : [];
      }
      if (cost.detach) return z === '@' + source ? [i] : [];
      return (cost.zone === 'field' ? field(z) : z === cost.zone) && cost.ids.includes(index.slots[i].id) ? [i] : [];
    });
    function* select(start, selected) {
      if (selected.length === count) {
        const zones = state.zones.slice(), receipts = selected.map(i => ({ id: index.slots[i].id, copy: i, from: zones[i], verb: cost.verb || 'detach' }));
        for (const i of selected) spend(zones, i, cost.verb);
        yield* pay(index, { ...state, zones }, costs, [...paid, ...receipts], n + 1);
        return;
      }
      const seen = new Set();
      for (let k = start; k <= choices.length - count + selected.length; k++) {
        if (state.expired()) return;
        const i = choices[k], attachments = state.zones.flatMap((z, j) => z === '@' + i ? [index.slots[j].id] : []);
        const key = [index.slots[i].id, state.zones[i], i === source, ...attachments.sort()].join('/');
        if (!seen.has(key)) { seen.add(key); yield* select(k + 1, [...selected, i]); }
      }
    }
    yield* select(0, []);
  }
  function allows(index, state, target) {
    return !state.noSpecial && (!r.extraDeckMonster(target) || state.locks.every(id => r.allowsSummon(index.byId.get(id), target)));
  }
  // The pair reader can reach a monster's field effect by an implicit self-Summon. Prove that
  // setup separately before moving this copy or reserving a printed once-per-turn effect.
  function selfSetup(card, place, others) {
    if (!r.selfSummon(card)[place]) return null;
    for (const e of new Set(r.cardClauses(card).effects)) {
      const text = e.text.replace(/^if you control no monsters,? /i, '');
      if (text !== e.text && others.length) continue;
      const zone = place === 'gy' ? '(?:GY|Graveyard)' : 'hand';
      const summon = new RegExp('^(?:(?:you can )?Special Summon this card \\(from your ' + zone + '\\)|' +
        '(?:you can )?Special Summon this card from your ' + zone + '|if this card is in your ' + zone + ': (?:you can )?Special Summon (?:it|this card))$', 'i');
      if (summon.test(text)) return { text: unmask(card, e.text), key: /only use .*once per turn/i.test(card.effect) ? card.name + '|' + unmask(card, e.text) : '' };
    }
    return null;
  }
  function* effect(index, state, move) {
    const source = state.active, place = state.zones[source], { card, target, phrase } = move;
    if (move.excavate && state.zones.filter(z => z === 'deck').length < move.excavate) return;
    if (card.type === 'Equip' && !monster(card) && ['hand', 'set'].includes(place)) return;
    if (state.blocked || move.opt && state.used.includes(move.opt)) return;
    const lateOK = /^(?:if|when)\b|\(Quick Effect\)/i.test(phrase.effect.condition) && !/Main Phase/i.test(phrase.effect.condition) || card.type === 'Quick-Play' && place === 'hand';
    if (state.late && !lateOK || state.mainOnly && move.late) return;
    const others = index.slots.filter((c, i) => i !== source && monster(c) && field(state.zones[i]));
    if (/\byou control no cards/i.test(phrase.effect.condition) && state.zones.some(field)) return;
    const materials = index.slots.filter((_, i) => state.zones[i] === '@' + source);
    const usable = at => {
      for (const material of materials.length ? materials : [null]) {
        const use = r.effectUse(card, phrase, at, state.kind, state.normal && !state.late, material, others);
        if (use) return use;
      }
      return null;
    };
    const origin = place, use = usable(place);
    if (!use) {
      // A Normal Spell may first resolve to the GY. Bind the draw to a real copy; a
      // particular draw is a chance witness, and that copy cannot then be searched.
      if (place !== 'hand' || !r.resolvesToGY(card) || !usable('gy')) return;
      const activation = [...new Set(r.cardClauses(card).effects)].find(e => !e.pendulum && !/^\(|^You can only\b/i.test(e.text));
      if (!/^draw 1 card$/i.test(activation?.text || '')) return;
      const seen = new Set();
      for (let i = 0; i < index.slots.length; i++) {
        if (state.zones[i] !== 'deck' || seen.has(index.slots[i].id)) continue;
        seen.add(index.slots[i].id);
        const zones = state.zones.slice(); zones[i] = 'hand'; zones[source] = 'gy';
        const chances = [...state.chances, 'if you draw ' + index.slots[i].name];
        for (const s of effect(index, { ...state, zones, chances }, move)) {
          Object.assign(s.steps.at(-1), { setup: 'Activate and draw', drawnCopy: i });
          yield s;
        }
      }
      return;
    }
    if (/\bthis card is added to (?:your|the) hand\b/i.test(phrase.effect.condition) && !state.steps.length) return;
    const needs = phrase.where || r.effectNeeds(card, phrase.effect);
    const selfSummoned = !use.normal && monster(card) && ['hand', 'gy'].includes(origin) && !needs.includes(origin) && !use.destroyed;
    const self = selfSummoned && selfSetup(card, origin, others);
    if (selfSummoned && (!self || !allows(index, state, card) || self.key && state.used.includes(self.key))) return;
    if (use.destroyed === 'self') {
      // The verified self-destruction must consume just this copy. A separate unbound
      // cost or a mandatory follow-up in the setup effect cannot be silently skipped.
      const setup = use.setupEffect?.text || '';
      if (!/^(?:you can )?(?:destroy this card|target 1 monster you control; destroy it)(?:, also, during your Main Phase this turn, you can Normal Summon .+ in addition to your Normal Summon\/Set)?$/i.test(setup)) return;
    }
    if (move.place === 'summoned' && (!allows(index, state, target) || move.locks && r.extraDeckMonster(target) && !r.allowsSummon(card, target))) return;
    const barNormal = /normal|^summon$/i.test(move.barred), barSpecial = /special|^summon$/i.test(move.barred);
    if (barNormal && (!state.normal || use.normal) || barSpecial && (state.summoned.length || selfSummoned)) return;
    if (move.retroactive && state.summoned.some(id => {
      const previous = index.byId.get(id);
      return r.extraDeckMonster(previous) && !r.allowsSummon(card, previous);
    })) return;
    const zones = state.zones.slice();
    zones[source] = use.destroyed === 'self' ? 'gy' : use.normal ? 'normal' : selfSummoned ? 'summoned' : origin;
    if (!monster(card) && ['set', 'hand'].includes(origin) && !needs.includes('hand')) zones[source] = 'field';
    const setup = use.destroyed === 'self' ? 'destroy self' : use.normal ? 'Normal Summon' : selfSummoned ? 'Special Summon' : '';
    const used = self?.key ? [...state.used, self.key].sort() : state.used;
    if (use.destroyed === 'self') spend(zones, source, 'destroy');
    const summoned = new Set(state.summoned);
    if (selfSummoned) summoned.add(card.id);
    if (move.place === 'summoned') summoned.add(target.id);
    const ready = { ...state, zones, used, normal: state.normal && !use.normal && !barNormal,
      summoned: [...summoned].sort(), noSpecial: state.noSpecial || barSpecial };
    for (const { state: after, paid } of pay(index, ready, move.costs)) {
      const dest = index.slots.findIndex((c, i) => c.id === target.id && after.zones[i] === fromDeck(target));
      if (dest < 0) continue;
      const next = after.zones.slice();
      next[dest] = move.place;
      if (move.attach) next[source] = '@' + dest;
      else if (!monster(card) && next[source] === 'field' && !['Continuous', 'Field', 'Equip'].includes(card.type)) next[source] = 'gy';
      if (!monster(card) && card.type === 'Field' && next[source] === 'field') {
        for (let i = 0; i < next.length; i++) if (i !== source && next[i] === 'field' && index.slots[i].type === 'Field') next[i] = 'gy';
      }
      const discards = move.discardAfter ? next.flatMap((z, i) => z === 'hand' && i !== dest ? [i] : []) : [null];
      for (const discard of discards) {
        const resolved = next.slice(), costs = [...paid];
        if (discard !== null) { spend(resolved, discard, 'discard'); costs.push({ id: index.slots[discard].id, copy: discard, from: 'hand', verb: 'discard' }); }
        const step = { sourceId: card.id, sourceCopy: source, from: origin, targetId: target.id, targetCopy: dest, destination: move.place,
          action: phrase.action, effect: move.printed, setup, normalSummon: !!use.normal, setupEffect: self?.text || use.setupEffect && unmask(card, use.setupEffect.text), paidCosts: costs, materials: move.attach ? [source] : [], kind: move.kind };
        yield { ...after, zones: resolved, active: dest, kind: move.kind, blocked: move.blocked,
          genericOK: move.extra || move.place === 'destroyed', mainOnly: state.mainOnly || move.endDestruction, late: state.late || move.late,
          locks: move.locks ? [...new Set([...state.locks, card.id])].sort() : state.locks,
          used: move.opt ? [...after.used, move.opt].sort() : after.used, steps: [...state.steps, step],
          chances: move.chance ? [...state.chances, move.chance] : state.chances };
      }
    }
  }
  function* procedure(index, state, move) {
    if (state.late || !allows(index, state, move.target)) return;
    function* summon(s, helper) {
      const a = s.active, zones = s.zones.slice(), activeCard = index.slots[a];
      let normal = s.normal, setup = '';
      if (zones[a] === 'hand' && normal && r.normalSummonable(activeCard)) { zones[a] = 'normal'; normal = false; setup = 'Normal Summon'; }
      if (!field(zones[a]) || !monster(activeCard)) return;
      const dest = index.slots.findIndex((c, i) => c === move.target && zones[i] === 'extra');
      if (dest < 0 || !allows(index, s, move.target)) return;
      const choices = [[a], ...zones.flatMap((z, i) => i !== a && field(z) && monster(index.slots[i]) ? [[a, i]] : [])];
      for (const used of choices) {
        if (!move.pairs.has(used.map(i => index.slots[i].id).sort().join(','))) continue;
        const next = zones.slice();
        for (const i of used) { spend(next, i, 'material'); if (move.kind === 'xyz') next[i] = '@' + dest; }
        next[dest] = 'summoned';
        const step = { sourceId: move.card.id, sourceCopy: state.active, from: state.zones[state.active], targetId: move.target.id, targetCopy: dest,
          destination: 'summoned', action: 'material', kind: move.kind, setup, helper, materials: used, paidCosts: helper?.paidCosts || [] };
        yield { ...s, zones: next, active: dest, normal, summoned: [...new Set([...s.summoned, move.target.id])].sort(), kind: move.kind, blocked: false, genericOK: false,
          steps: [...state.steps, step] };
      }
    }
    yield* summon(state, null);
    for (const helper of move.helpers) for (const s of effect(index, state, helper)) yield* summon(s, s.steps.at(-1));
  }

  function search(index, targetId, requestedDepth, deadline, publish = () => {}, now = Date.now) {
    const result = { targetId, requestedDepth, completedDepth: 0, partial: true, lines: [] };
    const distances = new Map([[targetId, 0]]), queue = [targetId];
    for (const id of queue) for (const before of index.back.get(id) || []) {
      if (!distances.has(before)) { distances.set(before, distances.get(id) + 1); queue.push(before); }
    }
    const openers = new Map(), witnesses = new Map();
    for (let i = 0; i < index.main.length; i++) {
      const card = index.slots[i];
      if (card.name === index.byId.get(targetId)?.name || card.rush || card.card_type === 'Skill' || openers.has(card.id) || !distances.has(card.id)) continue;
      openers.set(card.id, { frontier: [initial(index, i, () => now() >= deadline)], seen: new Set() });
    }
    function snapshot() {
      result.lines = [...witnesses.values()].sort((a, b) => Number(a.certainty === 'chance') - Number(b.certainty === 'chance') || a.depth - b.depth);
      return result;
    }
    for (let depth = 1; depth <= requestedDepth; depth++) {
      for (const [starterId, opener] of openers) {
        const next = [];
        for (const state of opener.frontier) {
          const ways = index.moves.get(index.slots[state.active].id);
          const ordered = ways.filter(m => (distances.get(m.target.id) ?? Infinity) <= requestedDepth - depth)
            .sort((a, b) => Number(!!a.chance) - Number(!!b.chance) || distances.get(a.target.id) - distances.get(b.target.id) || a.rank - b.rank);
          for (const move of ordered) {
            if (now() >= deadline) return snapshot();
            const final = move.target.id === targetId;
            if (final && (!move.final || depth === 1 && move.late)) continue;
            // Preserve the catalog's generic last-bridge rule at two steps.
            if (final && depth === 2 && move.rank >= 3 && !state.genericOK && !move.phrase.where?.some(n => n.startsWith('destroyed')) &&
                !r.effectNeeds(move.card, move.phrase.effect).some(n => n.startsWith('destroyed'))) continue;
            for (const s of move.procedure ? procedure(index, state, move) : effect(index, state, move)) {
              if (now() >= deadline) return snapshot();
              if (final) {
                const certainty = s.chances.length ? 'chance' : 'sure', key = starterId + '/' + certainty;
                if (!witnesses.has(key)) witnesses.set(key, { starterId, depth, certainty, chanceConditions: s.chances, steps: s.steps });
              } else if (depth < requestedDepth) {
                const key = canonical(s, index.slots);
                if (!opener.seen.has(key)) { opener.seen.add(key); next.push(s); }
              }
            }
          }
        }
        opener.frontier = next.sort((a, b) => Number(!!a.chances.length) - Number(!!b.chances.length));
      }
      if (now() >= deadline) return snapshot();
      result.completedDepth = depth; result.partial = depth < requestedDepth;
      if (result.partial) publish(snapshot());
    }
    return snapshot();
  }

  let index;
  globalThis.onmessage = ({ data }) => {
    if (data.type === 'prepare') {
      index = prepare(data.deck);
      postMessage({ type: 'ready', key: data.key });
    } else if (data.type === 'search') {
      const send = (result, done) => postMessage({ type: 'result', token: data.token, result, done });
      send(search(index, data.targetId, data.depth, data.deadline, result => send(result, false)), true);
    }
  };
})();
