/* Spellspeed, GPL-3.0-only. Local English printed-text effect splitter.
 * split(card) returns { name, effects, notes }. Notes preserve material requirements,
 * summoning/activation permissions and separate usage limits in printed order.
 * Each effect has a 1-based n (Pendulum text first), a boolean pendulum, full printed text,
 * condition (before a timing/condition colon), cost (activation instructions before
 * a semicolon, including targets), and action. Missing condition/cost is ''.
 * kind is ignition, trigger, quick, continuous, activation, flip or procedure.
 * activated marks a chain link. quick marks printed Quick Effects and fast card activations.
 * locations are possible places of use: hand, field, gy, banished, pendulum, deck, extra.
 * opt is null or {kind, group, text}: a hard, soft, chain or duel limit, its stable
 * group within the card, and the printed sentence. A single slot favors a named
 * limit over a local limit. English text is heuristic, not a card rulings database.
 * options are the bulleted pieces printed inside one effect, or null: [{key 'A'.., text, label, action, opt, ...}], with
 * optionMode: choose (the player picks), case (a number, coin, die, type, turn or position decides), all (in sequence or
 * together) or gain (effects given to a card). An option's own limit ("but you can only use each effect ... once per
 * turn") is on the option. Bullets are effects of their own only when a limit on "the following effects" opens the list.
 * choices(result, where?) is declarable with one entry per option where the player picks one ({...effect, part: 'A'}).
 * label(effect, max) returns a bounded picker label. declarable(result, where?)
 * filters chain links. optKey(card, effect) scopes hard/duel limits by name and
 * soft/chain by instance (the caller prefixes self keys with the instance ID).
 */
(root => {
  'use strict';

  const extraMonster = /^(?:Fusion|Synchro|Xyz|Link)$/i;
  const usage = /^\(?you can (?:only (?:use|apply|activate|Special Summon|gain)\b|use (?:this|the|each|either|both|that)\b)[^;:]*\b(?:once (?:per|that) (?:turn|chain|duel)|per (?:turn|chain|duel))\b/i;
  const namedLimit = /^this effect of "§\d+§" can (?:only be (?:used|activated) once|be (?:used|activated) only once) per (?:turn|chain|duel)\b/i;
  const modifiers = /^(?:if you do|then|also|otherwise|after that|in addition|if summoned this way|you must .*? (?:activate|resolve) this effect|(?:your opponent cannot|neither player can(?:not)?) activate .*?in response to this|you can use this effect a number of times)\b/i;
  // A sentence that carries on the effect before it (user, 2026-11-24: Triple Tactics Thrust's "That Set card cannot be
  // activated this turn" is part of effect 1). An own condition, cost or timing (":" or ";") always starts an effect.
  const followUp = new RegExp('^(?:' + [
    '(?:that|those|these|it|its|they|their|them)\\b', '(?:if|when|while|unless) (?:that|it|they|those|you (?:do|did|call|cannot|activated|activate|use|used) (?:not|so|it|this|that)?|you cannot|you call|the result|this effect)\\b',
    'for the rest of', '(?:until|during) (?:the end|the end phase|the end of (?:the|your|that|this)) ?(?:of )?(?:this|that|the|your|your opponent\'s next) (?:next )?turn\\b', 'during (?:your|your opponent\'s|the) next\\b', 'you must also\\b',
    'this effect\\b', 'each (?:of these )?effects? can only\\b', 'this is a Quick Effect\\b', 'after (?:this effect|that|resolving|activating)\\b', 'you (?:cannot|can only) (?:use|activate) this effect\\b', 'the (?:Summoned|Special Summoned|targeted|added|Set|destroyed|returned|banished)\\b(?! card(?:\\(s\\))? this card)'
  ].join('|') + ')', 'i');
  const followsInside = /\b(?:this way|by this effect|of this effect|to activate and to resolve|(?:the turn|if) you (?:activate|use) this (?:card|effect))\b/i;
  const thisTurn = /\b(?:this turn|that turn|for the rest of (?:this|the|that)|until the end of (?:this|the|that|your next|your opponent's next) (?:turn|phase))\b/i;
  const ownTrigger = /^(?:if|when|while|once|during each|each time|you can|FLIP)\b/i;
  const oneShot = /^(?:Normal|Quick-Play|Counter|Ritual)$/i;
  // On a Normal, Quick-Play, Ritual Spell or Normal, Counter Trap only these sentences start another effect after its activation.
  const oneShotOwn = /^(?:while this card is in|(?:if|when) this (?:Set )?card (?:(?:is )?in|is|was|you control|on the field)\b(?! activated| was activated)|once per (?:turn|duel)|(?:the )?equipped (?:monster|card)|while equipped|you can banish this card)|\b(?:banish|shuffle|return) this card from your (?:GY|Graveyard)\b|\bthis card (?:is )?in your (?:GY|Graveyard)\b/i;
  function continues(card, pendulum, previous, s) {
    if (/[:;]/.test(s.replace(/\([^)]*\)/g, ''))) return false;
    if (/^equip (?:only )?to\b/i.test(previous.first.replace(listPrefix, '')) && !previous.tail) return false;
    if (/^(?:\[|None\b|The activation of your )/.test(s)) return false;
    if (followUp.test(s) || followsInside.test(s) && !/^(?:once|you can(?! only|not))\b/i.test(s)) return true;
    if (!ownTrigger.test(s) && thisTurn.test(s) && /[:;]|\byou can\b|\bthis turn\b/i.test(previous.first)) return true;
    return !pendulum && card.card_type !== 'Monster' && oneShot.test(card.type || '') && !oneShotOwn.test(s)
      && !/\bequip (?:this card|it) to\b/i.test(previous.first);
  }
  const choice = /\b(?:these|the following|the appropriate|the proper|its) effects?\b|\bgains? this effect\b/i;
  const listPrefix = /^(?:●\s*)?(?:\(\d+\)\s*|[①-⑳]\s*)?/u;
  const limitKind = s => /once per duel/i.test(s) ? 'duel' : /once per chain/i.test(s) ? 'chain' : /once per turn/i.test(s) ? 'soft' : null;

  // Bulleted lists. A limit on "the following effects" / "these effects" opens a list of separate effects, unless it only
  // limits the choices of the effect just before it ("Activate 1 of these effects. You can only use each of these ...").
  const picks = /\b(?:activate|apply|choose|use|select)s?\b[^.;:]*\b(?:1|one|either|any number|up to (?:2|two|3|three)|both)\b[^.;:]*\beffects?\b|\b(?:these|the following) effects?\b.*\b(?:1|one) of\b|\byou can (?:activate|apply) (?:these|the following) effects?\b|\bchoose the effect\b/i;
  const gains = /\bgains?\b[^.;:]*\b(?:effects?|abilit(?:y|ies))\b|\bgets? (?:these|the following) effects?|\bgets the following effect|\bwith (?:this|these|the following) effects?[.:]?$|\badd this additional effect\b|\breceives effects\b/i;
  const eachLimit = /\byou can only (?:use|activate|apply) each (?:of (?:these|the following|the above|the preceding) )?effects?\b[^.;:]*\bonce per (?:turn|duel|chain)/i;
  const ownList = /\b(?:the following|these) (?:effects|skills)\b|\beach (?:effect|of)\b/i;
  const together = /\bin sequence\b|\bapply (?:these|the following) (?:effects|skills)\b|\ball of these effects\b/i;
  // "●1 to 4: Negate": the case before the colon, when it is a short one and not a sentence of card text.
  const caseLabel = /^●\s*((?!(?:if|when|while|during|after|before|at|each|you can|target|once per)\b)[^:;.]{1,60}):\s*/i;
  function optionMode(first) {
    const s = first.replace(/\([^)]*\)/g, '');
    if (gains.test(s.trim())) return 'gain';
    if (together.test(s)) return 'all';
    if (picks.test(s) && !/\bopponent (?:chooses|can apply|selects)\b/i.test(s)) return 'choose';
    return 'case';
  }

  // Protect the complete quoted self-name first (it may itself contain quotes).
  // Keep the original quote glyphs and punctuation for every public text field.
  function maskQuotes(value, name) {
    const names = [];
    const save = s => '"§' + (names.push(s) - 1) + '§"';
    let text = String(value || '').replace(/\r\n?/g, '\n');
    if (name && /["“”]/.test(name)) {
      const escaped = name.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&').replace(/["“”]/g, '["“”]');
      text = text.replace(new RegExp('["“]' + escaped + '["”]', 'g'), save);
    }
    text = text.replace(/"[^"\n]+"|“[^”\n]+”/g, s => /^"§\d+§"$/.test(s) ? s : save(s));
    return { text, restore: s => s.replace(/"§(\d+)§"/g, (m, i) => names[i] ?? m) };
  }

  // Preserve punctuation. Periods inside parentheses and names aren't boundaries.
  function sentences(text) {
    const parts = [];
    let start = 0, previousEnd = 0, depth = 0;
    function take(end) {
      const raw = text.slice(start, end);
      const body = raw.trim();
      if (body) {
        const offset = start + raw.indexOf(body);
        parts.push({ body, gap: text.slice(previousEnd, offset) });
        previousEnd = offset + body.length;
      }
      start = end;
    }
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '(') depth++;
      if (c === ')') depth = Math.max(0, depth - 1);
      if (c === '●' || c === '\n') { take(i); continue; }
      if (depth || !/[.!?]/.test(c) && !(c === ')' && text[i - 1] === '.')) continue;
      if (i + 1 < text.length && !/\s|●/.test(text[i + 1])) continue;
      if (c === '.' && /\b(?:max|min|incl|vs|Dr|Mr|No)\.$/i.test(text.slice(Math.max(0, i - 6), i + 1))) continue;
      take(i + 1);
    }
    take(text.length);
    return parts;
  }

  function isNote(s) {
    return /^(?:(?:this card )?(?:cannot be (?:Normal|Special|Flip|Tribute|Pendulum|Fusion|Synchro|Xyz|Link) Summoned|can only be Special Summoned|must (?:first )?be .*?Summoned|cannot be used as .*?material)|you can only control|\(this card is (?:always |never |not )?treated as)\b/i.test(s)
      || /\byou can Normal Summon it .*?\bwith (?:this|the following) effects?:$/i.test(s)
      || /\bthe following effects are (?:activated|gained) in order:$/i.test(s)
      || /^you can(?:not| only (?:activate|use|Special Summon))\b[^:;]*\bthe turn you activate (?:this card|this effect)\b/i.test(s)
      || /\byou can activate this card (?:from your hand|the turn it was Set)\b/i.test(s) && !/[;:]/.test(s);
  }

  // Separate the PSCT payment/targeting instructions from resolution. Punctuation
  // in the menu of choices belongs to the menu, never to its header.
  function fields(head, tail) {
    const semi = head.indexOf(';');
    let colon = head.indexOf(':');
    // "When ...: apply ..." has a condition; "apply the appropriate effect:"
    // introduces a list. The latter colon stays in the action.
    if ((semi >= 0 && colon > semi) || (colon === head.length - 1 && tail && choice.test(head))) colon = -1;
    const bodyStart = colon + 1;
    return { condition: colon < 0 ? '' : head.slice(0, colon).trim(),
      cost: semi < 0 ? '' : head.slice(bodyStart, semi).trim(),
      action: (head.slice(semi < 0 ? bodyStart : semi + 1) + tail).trim() };
  }

  const zoneName = { hand: 'hand', field: 'field', gy: 'gy', graveyard: 'gy', banishment: 'banished', deck: 'deck', 'extra deck': 'extra' };
  function origins(s, condition, card, pendulum) {
    if (pendulum) return ['pendulum'];
    const event = condition || s.split(/[;,]/, 1)[0];
    if (/\bthis (?:[\w'-]+ ){0,5}card\b[^:;]*?\b(?:sent|discarded)\b[^:;]*?\bto (?:your |the )?(?:GY|Graveyard)\b/i.test(event))
      return /\b(?:or banished|banished or sent)\b/i.test(event) ? ['gy', 'banished'] : ['gy'];
    if (/\bthis (?:banished card|card (?:is |was )?(?:currently )?banished)\b/i.test(event)) return ['banished'];
    if (/\b(?:this card is discarded|this discarded card)\b/i.test(event)) return ['gy', 'banished'];
    if (/\bthis (?:[\w'-]+ ){0,4}card\b[^:;]*?\b(?:leaves the field|is destroyed)\b/i.test(event) && !/would be/i.test(event)) {
      const result = ['gy', 'banished'];
      if (/leaves the field/i.test(event) && !extraMonster.test(card.monster_color)) result.unshift('hand');
      if (card.pendulum) result.push('extra');
      return result;
    }
    if (/\bdiscard this card\b|this card is (?:added|returned) to (?:your |the )?hand\b/i.test(s)) return ['hand'];
    if (/\bthis card['’]s name becomes\b.*?\bon the field or in (?:your |the )?(?:GY|Graveyard)\b/i.test(s)) return ['field', 'gy'];
    const place = s.match(/\bthis card (?:is )?(?:face-(?:up|down) )?\(?(?:in|from) (?:your |the )?((?:Extra Deck|hand|field|GY|Graveyard|banishment|Deck)(?:(?:, |,? or | and\/or )(?:your |the )?(?:Extra Deck|hand|field|GY|Graveyard|banishment|Deck))*)\b/i);
    if (place) return [...new Set(place[1].match(/Extra Deck|hand|field|GY|Graveyard|banishment|Deck/gi).map(z => zoneName[z.toLowerCase()]))];
    if (/\breveal this card\b/i.test(s)) return ['hand'];
    return ['field'];
  }

  function trigger(condition) {
    if (/\bwhen\b|\bat (?:the |damage )|\bbefore damage calculation\b|\bduring (?:your |the |each |either player's |your opponent's )?(?:Standby|End|Battle) Phase/i.test(condition)) return true;
    return /\bif\b.*?\b(?:summoned|sent|added|destroyed|discarded|detached|tributed|flipped|returned|drawn|leaves|attacks|battles|inflicts|takes|declares|activates|was banished|is banished)\b/i.test(condition)
      && !/\b(?:would be|can be)\b/i.test(condition);
  }

  function classify(card, pendulum, s, f, locations, hasActivation) {
    if (/^FLIP\b/i.test(s)) return 'flip';
    if (/\((?:this is a )?Quick Effect\)/i.test(s)) return 'quick';
    const psct = !!(f.condition || f.cost);
    const timing = f.condition || s.split(',', 1)[0];
    if (!psct && /\b(?:you can Special Summon this card|this card can be Special Summoned|Special Summon this card \(from)\b/i.test(s) && !trigger(timing)) return 'procedure';
    const spellTrap = !pendulum && card.card_type !== 'Monster';
    if (spellTrap && locations.includes('field') && !hasActivation &&
      (/^(?:(?:if|when) this card is activated|activate this card by)\b/i.test(s) || /^(?:Normal|Quick-Play|Counter|Ritual)$/i.test(card.type) ||
       /^equip (?:only )?to\b/i.test(s))) return 'activation';
    const legacyTrigger = /^when\b/i.test(s) || /,\s*you (?:can|may)\b/i.test(s);
    if ((psct || legacyTrigger) && trigger(timing)) return 'trigger';
    if (psct || /^(?:once per turn, )?you can\b/i.test(s) && !/\byou can (?:only|reduce the battle damage|use .*? as |treat |target .*?instead)/i.test(s)) return 'ignition';
    return 'continuous';
  }

  function makeEffect(card, pendulum, item, n, hasActivation) {
    const first = item.first.replace(listPrefix, '');
    const f = fields(first, item.tail);
    const locations = origins(first, f.condition, card, pendulum);
    const kind = classify(card, pendulum, first, f, locations, hasActivation);
    const each = !!item.options && eachLimit.test(first);
    const limit = each ? null : limitKind(first.replace(/\(but you can only[^)]*\)/i, ''));
    const mode = item.options ? optionMode(first) : null;
    const options = !item.options ? null : item.options.map((body, i) => {
      const bare = body.replace(listPrefix, ''), named = mode !== 'choose' && caseLabel.exec(body), inner = named ? body.slice(named[0].length) : bare;
      const g = fields(inner, ''), at = origins(inner, g.condition, card, pendulum), sort = classify(card, pendulum, inner, g, at, true), own = limitKind(inner);
      return { key: String.fromCharCode(65 + i % 26), text: body, label: named ? named[1] : '', ...g, kind: sort, quick: sort === 'quick',
        activated: !['procedure', 'continuous'].includes(sort), locations: at,
        opt: each ? { kind: /per duel/i.test(first) ? 'duel' : 'hard', group: 'effect-' + n + '-' + String.fromCharCode(65 + i % 26), text: (first.match(/\(but ([^)]*)\)/i) || [])[1] || first }
          : mode === 'gain' && own ? { kind: own, group: 'effect-' + n + '-' + String.fromCharCode(65 + i % 26), text: inner } : null };
    });
    // Effects this card gives itself (Gemini, "this card gains") are used as this card's effects.
    const granted = mode === 'gain' && /\b(?:this card|it) (?:gains|gets)|^gains\b|\b(?:have it become|becomes) an Effect Monster\b|\bthis (?:monster|card) gets\b/i.test(first) && options.some(o => o.activated);
    return { n, pendulum, text: item.first + item.tail, ...f, options, optionMode: mode, granted, kind,
      quick: kind === 'quick' || kind === 'activation' && (card.card_type === 'Trap' || card.type === 'Quick-Play'),
      activated: granted || !['procedure', 'continuous'].includes(kind),
      locations: kind === 'activation' ? ['field'] : locations,
      opt: limit ? { kind: limit, group: 'effect-' + n, text: item.first } : null };
  }

  function applyLimit(note, items, effects) {
    const { s, at } = note;
    const previous = effects[at - 1];
    let targets, shared = false;
    const following = /\bfollowing\b/i.test(s) || /\bthese effects\b/i.test(s) && (at === 0 || items[at]?.bullet);
    let range = following ? effects.slice(at) : effects;
    if (following && items[at]?.bullet) {
      let end = at + 1;
      while (items[end]?.bullet) end++;
      range = effects.slice(at, end);
    } else if (!following && /\b(?:preceding|above|these effects)\b/i.test(s)) {
      let start = at;
      while (items[start - 1]?.bullet) start--;
      range = effects.slice(start === at ? 0 : start, at);
    }

    const ordinals = [...s.matchAll(/\b(\d+)(?:st|nd|rd|th)\b|\((\d+)\)|\b(first|second|third|fourth|fifth)\b/gi)];
    if (/^you can only activate (?:1\b|one\b|"§)/i.test(s)) targets = effects.filter(e => e.kind === 'activation');
    else if (/^you can only Special Summon\b/i.test(s)) {
      targets = effects.filter(e => e.kind === 'procedure' || /\bSpecial Summon (?:this card|itself)\b/i.test(e.action));
      shared = targets.length > 1;
    } else if (ordinals.length) {
      const words = ['first', 'second', 'third', 'fourth', 'fifth'];
      targets = ordinals.map(m => {
        const index = m[3] ? words.indexOf(m[3].toLowerCase()) : Number(m[1] || m[2]) - 1;
        return range[index];
      });
    } else if (/\b(?:use (?:1|one|either) .*?effects?|(?:use|activate) (?:each|both)|following effects)\b/i.test(s)) {
      shared = /\buse (?:1|one|either)\b/i.test(s);
      targets = range.filter(e => e.activated);
    } else if (following) targets = [range[0]];
    else targets = [previous];
    const kind = /per duel/i.test(s) ? 'duel' : /per chain/i.test(s) ? 'chain' : 'hard';
    for (const e of targets.filter(Boolean)) e.opt = { kind, group: shared ? 'shared-' + targets[0].n : 'effect-' + e.n, text: s };
  }

  function section(card, raw, pendulum, result) {
    const mask = maskQuotes(raw, result.name);
    let text = mask.text.trim();
    const newline = text.indexOf('\n');
    if (!pendulum && extraMonster.test(card.monster_color)) {
      // A non-effect Extra Deck monster may have only its materials line.
      const line = text.split('\n', 1)[0].trim();
      if (/^(?:\d+|one\b|two\b|three\b|"§)/i.test(line) && !/[.;:]/.test(line)) {
        result.notes.push(mask.restore(line));
        text = newline < 0 ? '' : text.slice(newline + 1);
      }
    }
    const items = [], limits = [];
    let previous, menu, inOption = false, list = false, opener = false;
    for (const { body, gap } of sentences(text)) {
      const bullet = body.startsWith('●');
      const s = body.replace(listPrefix, '');
      if (!s) continue;
      const isLimit = (usage.test(s) || namedLimit.test(s)) && !/\ba number of times\b/i.test(s);
      if (isLimit || isNote(s)) {
        result.notes.push(mask.restore(body));
        inOption = false;
        if (isLimit && bullet === false) {
          const inner = previous && opener && (previous.options || picks.test(previous.first));
          if (inner && eachLimit.test(s) && !previous.options) { previous.first += gap + body; result.notes.pop(); opener = true; continue; }
          list = ownList.test(s) && !/\b(?:preceding|above)\b/i.test(s) && !(inner && !/following/i.test(s)) && !previous?.options;
        }
        if (isLimit) {
          limits.push({ s, at: items.length });
          if (/\b(?:following|these) effects\b/i.test(s)) menu = null;
        }
        continue;
      }
      if (bullet && list !== true && previous && !previous.bullet) menu = menu || previous;
      if (menu && list !== true && (bullet || inOption && !gap.includes('\n'))) {
        // A limit printed between the effect and its bullets keeps its own place; the bullets are still that effect's.
        menu.tail += (menu.broken ? '\n' : gap) + body;
        menu.options = menu.options || [];
        if (bullet) menu.options.push(body); else menu.options[menu.options.length - 1] += gap + body;
        inOption = true; opener = false;
        continue;
      }
      inOption = false;
      const flip = previous && /^FLIP\b/i.test(previous.first) && !/^(?:you can|if|when|once|during|while|FLIP)\b/i.test(s) && !s.includes(':');
      if (!bullet && previous && (flip || continues(card, pendulum, previous, s) ||modifiers.test(s) || /^\(/.test(s) && !/^\((?:Quick Effect|\d+)\)/i.test(body))) {
        previous.tail += gap + body;
        continue;
      }
      if (!bullet) list = false;
      opener = !bullet;
      previous = { first: body, tail: '', bullet };
      items.push(previous);
      menu = !bullet && (choice.test(s) || /[:;]$/.test(s)) ? previous : null;
    }
    const effects = [];
    let hasActivation = false;
    for (const item of items) {
      const e = makeEffect(card, pendulum, item, result.effects.length + effects.length + 1, hasActivation);
      if (e.kind === 'activation') hasActivation = true;
      effects.push(e);
    }
    for (const limit of limits) applyLimit(limit, items, effects);
    for (const e of effects) {
      for (const key of ['text', 'condition', 'cost', 'action']) e[key] = mask.restore(e[key]);
      for (const o of e.options || []) { for (const key of ['text', 'label', 'condition', 'cost', 'action']) o[key] = mask.restore(o[key]); if (o.opt) o.opt.text = mask.restore(o.opt.text); }
      if (e.opt) e.opt.text = mask.restore(e.opt.text);
      result.effects.push(e);
    }
  }

  function split(card) {
    card = card || {};
    const result = { name: String(card.name || ''), effects: [], notes: [] };
    if (card.pendulum_effect) section(card, card.pendulum_effect, true, result);
    if (card.effect && !(card.card_type === 'Monster' && /^(?:Normal|Token)$/i.test(card.monster_color))) section(card, card.effect, false, result);
    return result;
  }

  function declarable(result, where) {
    return result.effects.filter(e => e.activated && (where == null || e.locations.includes(where)));
  }

  // What a player can say they use: an effect, or one option of it where the player picks (or uses a granted one).
  function choices(result, where) {
    return declarable(result, where).flatMap(effect => {
      const own = effect.optionMode === 'choose' ? effect.options : effect.granted ? effect.options.filter(o => o.activated) : null;
      return own && own.length ? own.map(o => optionOf(effect, o)) : [effect];
    });
  }
  const optionOf = (effect, o) => ({ ...effect, part: o.key, text: o.text, action: effect.granted ? o.action : o.text.replace(listPrefix, ''), quick: effect.quick || o.quick, opt: o.opt || effect.opt });

  function optKey(card, effect) {
    if (!effect?.opt) return null;
    return ['soft', 'chain'].includes(effect.opt.kind) ? 'self|' + effect.n + (effect.part && effect.granted ? effect.part : '') : 'name:' + (card?.name ?? '') + '|' + effect.opt.group;
  }

  function label(effect, max = 48) {
    const n = effect.n;
    const number = n > 0 && n <= 20 ? String.fromCodePoint(0x245f + n) : String(n);
    const markers = [...(effect.quick ? ['Quick'] : []), ...effect.locations.map(z => z === 'gy' ? 'GY' : z)];
    const masked = maskQuotes(effect.action);
    const clause = masked.text.replace(/^●\s*/, '').split(/[;\n]|[.!?](?:\s|$)|,\s*(?:and if you do|also|then)\b/i)[0];
    const text = number + ' ' + markers.join(' · ') + ': ' + masked.restore(clause).replace(/\s+/g, ' ').trim();
    const chars = Array.from(text);
    return chars.length <= max ? text : max <= 0 ? '' : chars.slice(0, max - 1).join('').trimEnd() + '…';
  }

  const api = { split, label, declarable, choices, optionOf, optKey };
  root.SpellspeedEffects = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(globalThis);
